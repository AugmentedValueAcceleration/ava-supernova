/**
 * Unreal's panel picks up the VS Code / Ava IDE chat (plan
 * 2026-12-13-unreal-chat-handoff).
 *
 * Why: his finding, 13 Dec, building in Unreal with Ava. In a C++ project the
 * work happens in the extension or the IDE, where the whole project is open
 * and every tool is there. The Assistant panel inside Unreal earns its place
 * on the Blueprints derived from those classes. A new panel chat started
 * blank, so he had to explain the plan again; memory didn't help, because it
 * keeps facts, not the plan talked through an hour before.
 *
 * His decision (13 Dec): AUTOMATIC. A new panel chat on an Unreal project
 * picks up the most recent VS Code / IDE chat on the same project, and the
 * panel says which one (in code, not left to the model) so a wrong pick is
 * seen at once.
 *
 * Every surface saves chats in one place (~/.ava/history), each with its
 * project folder. Panel chats have ids starting "ava-"; the extension's and
 * the IDE's are UUIDs. Never throws: no chat, no Unreal project or a failed
 * summary all mean the chat starts as it did before.
 */

import { existsSync, readdirSync, statSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { AVA_HOME, HISTORY_DIR } from '../core/constants.js';
import type { ModelDefinition } from '../core/types.js';
import { getTextContent } from '../core/types.js';
import { HistoryStorage, type ConversationRecord } from '../history/storage.js';
import { getLanguageName, getLocale } from '../i18n/index.js';
import { transcriptOf } from '../memory-v4/consolidate.js';
import type { Provider } from '../providers/types.js';
import { containsCredentials } from '../tools/security.js';

/** How old a chat can be and still be picked up. Older plans have usually moved on. */
export const HANDOFF_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** The most of a chat the summary reads (the END is kept: that is where it landed). */
const HANDOFF_TRANSCRIPT_CHARS = 60_000;
/** How long the panel waits for the summary before starting without it. */
export const HANDOFF_TIMEOUT_MS = 45_000;

const DEFAULT_CACHE_DIR = join(AVA_HOME, 'unreal-panel', 'handoff');
const SAFE_ID = /^[\w-]{1,80}$/;

const hasUproject = (dir: string): boolean => {
  try {
    return readdirSync(dir).some((f) => f.toLowerCase().endsWith('.uproject'));
  } catch {
    return false;
  }
};

/**
 * The Unreal project folder (the one holding the .uproject) for a path: the
 * path itself, one folder inside it (a repo with the game in a subfolder), or
 * up to three folders above it. Undefined when it isn't an Unreal project.
 */
export function unrealProjectDir(path: string | undefined): string | undefined {
  if (!path) return undefined;
  const start = resolve(path);
  if (hasUproject(start)) return start;
  try {
    const inner = readdirSync(start)
      .map((f) => join(start, f))
      .filter((p) => { try { return statSync(p).isDirectory() && hasUproject(p); } catch { return false; } });
    if (inner.length === 1) return inner[0];
  } catch { /* not a folder */ }
  let dir = start;
  for (let i = 0; i < 3; i++) {
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
    if (hasUproject(dir)) return dir;
  }
  return undefined;
}

/** Paths compared as Windows does: case, slashes and a trailing slash don't matter. */
const samePath = (a: string, b: string) => {
  const n = (p: string) => resolve(p).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return n(a) === n(b);
};

export interface HandoffChat {
  id: string;
  title: string;
  updatedAt: string;
  /** Messages in it when it was read: a chat that has grown gets a new summary. */
  messageCount: number;
  record: ConversationRecord;
}

/**
 * The chat to pick up for a panel chat opened on `projectPath`: the newest
 * VS Code / IDE chat (not a panel chat, not a room) on the same Unreal
 * project, updated in the last 7 days. Undefined when there is none.
 */
export async function findHandoffChat(
  projectPath: string,
  opts: { historyDir?: string; now?: number } = {},
): Promise<HandoffChat | undefined> {
  try {
    const project = unrealProjectDir(projectPath);
    if (!project) return undefined;
    const storage = new HistoryStorage(opts.historyDir ?? HISTORY_DIR);
    const now = opts.now ?? Date.now();
    for (const c of await storage.list()) {
      if (c.id.startsWith('ava-') || c.surface !== 'main' || !c.projectPath) continue;
      const at = Date.parse(c.updatedAt);
      if (!Number.isFinite(at) || now - at > HANDOFF_MAX_AGE_MS) continue;
      const theirs = unrealProjectDir(c.projectPath);
      if (!theirs || !samePath(theirs, project)) continue;
      const record = await storage.load(c.id);
      if (!record) continue;
      // A chat with nothing he said in it has no plan to carry over.
      if (!record.messages.some((m) => m.role === 'user' && getTextContent(m.content).trim())) continue;
      return { id: c.id, title: c.title, updatedAt: c.updatedAt, messageCount: record.messages.length, record };
    }
  } catch { /* never in the way of the chat */ }
  return undefined;
}

const SYSTEM = `You hand a piece of work over from one Ava chat to another. Ava (an AI partner) and one person have been working on an Unreal Engine project in VS Code or the Ava IDE: code, C++ classes, files and plans. They are now opening Unreal Editor's Assistant panel to carry on there with Ava, mostly on the Blueprints built on that work. Write what the Ava in the panel needs to carry on without them explaining it again.

Use these headings, in this order, and leave out any that would be empty:
## The plan
## Done so far
(C++ classes, files, assets, settings made or changed, with their real names and paths)
## Left to do in Unreal
(Blueprints to create or change, and what each one needs: parent class, components, variables, events)
## Their decisions
(what they chose, and why when they said)
## Open questions

Plain words and short lines, at most about 500 words. Use the real names (classes, files, functions, assets, folders). Only what the conversation shows: never guess or fill a gap. Where a later message changed an earlier plan, give the later one. Leave out chit-chat, errors that were fixed, and keys, tokens or passwords.`;

/** The reply's text, from either response shape a provider gives. */
function replyText(response: unknown): string {
  const r = response as { choices?: Array<{ message?: { content?: unknown } }>; content?: unknown };
  const c = r.choices?.[0]?.message?.content;
  return typeof c === 'string' ? c : typeof r.content === 'string' ? r.content : '';
}

/** A thinking model's scratchpad, if it wrote one into the answer, is not part of the summary. */
const stripThinking = (s: string) => s.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

/**
 * The summary of a chat for the panel, made once per chat and size: a chat
 * that has grown since gets a new one. Undefined when it can't be made.
 */
export async function handoffSummary(
  chat: HandoffChat,
  model: { provider: Provider; model: ModelDefinition },
  opts: { cacheDir?: string; signal?: AbortSignal } = {},
): Promise<string | undefined> {
  const dir = opts.cacheDir ?? DEFAULT_CACHE_DIR;
  const file = SAFE_ID.test(chat.id) ? join(dir, `${chat.id}-${chat.messageCount}.json`) : undefined;
  if (file && existsSync(file)) {
    try {
      const cached = JSON.parse(await readFile(file, 'utf8')) as { summary?: unknown };
      if (typeof cached.summary === 'string' && cached.summary.trim()) return cached.summary;
    } catch { /* made again below */ }
  }

  const transcript = transcriptOf(chat.record.messages, HANDOFF_TRANSCRIPT_CHARS);
  if (!transcript.trim()) return undefined;
  const earlier = chat.record.compaction?.systemNote?.trim();
  const project = chat.record.projectPath ? basename(chat.record.projectPath) : 'their project';
  const user = [
    `Project: ${project}. Chat: "${chat.title}", last message ${chat.updatedAt}.`,
    `Write it in ${getLocale() === 'en' ? 'English' : getLanguageName(getLocale())} (the app's language), whatever language the chat is in.`,
    ...(earlier ? ['', 'The earlier part of the chat, already summarised:', earlier] : []),
    '',
    'The conversation (oldest first; a long chat keeps its end):',
    transcript,
  ].join('\n');

  try {
    const response = await model.provider.createCompletion({
      model: model.model.id,
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }],
      temperature: 0.2,
      max_tokens: 4000,
      // A summary is reading, not reasoning: the panel is waiting on it.
      enable_thinking: false,
      stream: false,
    }, opts.signal);
    const summary = stripThinking(replyText(response));
    if (!summary || containsCredentials(summary)) return undefined;
    if (file) {
      try {
        await mkdir(dir, { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        await writeFile(tmp, JSON.stringify({ chatId: chat.id, title: chat.title, at: new Date().toISOString(), summary }), 'utf8');
        await rename(tmp, file);
      } catch { /* the summary still works without the copy */ }
    }
    return summary;
  } catch {
    return undefined;
  }
}

/** What the panel keeps about a picked-up chat, beside its own record. */
export interface PanelHandoff {
  chatId: string;
  title: string;
  updatedAt: string;
  summary: string;
}

/** The part of her system prompt that carries the picked-up chat. */
export function handoffPromptSection(h: PanelHandoff): string {
  return `
## Picked up from VS Code / the Ava IDE
Before this chat, they worked on this project with you in VS Code or the Ava IDE, in the chat "${h.title}" (last message ${h.updatedAt}). This is a summary of it, so you carry on from the same plan without them explaining it again:

${h.summary}

- It is where things stood then. The editor is the truth now: check the live project with Unreal's tools before you rely on a class, an asset or a Blueprint it names.
- The panel has told them which chat you picked up. If they say it's the wrong one, it no longer applies.
`;
}
