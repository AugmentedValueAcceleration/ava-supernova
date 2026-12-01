import { readFile, writeFile, rename, readdir, mkdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { HISTORY_DIR } from '../core/constants.js';
import { repairSavedChats } from './repair.js';
import type { Message } from '../core/types.js';
import type { Compaction } from '../agent/conversation.js';
import { deriveConversationTitle, isJunkTitle, deriveConversationSurface, type ConversationSurface } from './conversation-title.js';

export interface ConversationRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  title: string;
  messages: Message[];
  pinned?: boolean;
  projectPath?: string;
  /** The model's compaction boundary — see Conversation. Absent on older records. */
  compaction?: Compaction;
  /**
   * When each message was said, epoch ms, in `messages` order (30 Nov 2026);
   * null where it is not known. Absent on records saved before then.
   */
  times?: (number | null)[];
}

/**
 * The saved time of each message in a record, by message object — so a loader
 * that filters or replaces some messages still finds the rest's times.
 */
export function recordMessageTimes(record: { messages: Message[]; times?: (number | null)[] }): Map<Message, number> {
  const out = new Map<Message, number>();
  const times = Array.isArray(record.times) ? record.times : [];
  record.messages.forEach((m, i) => {
    const at = times[i];
    if (typeof at === 'number' && Number.isFinite(at)) out.set(m, at);
  });
  return out;
}

/** A conversation as it appears in the list — no messages, plus the room it
 *  belongs to (derived, not stored, so it works on every existing transcript). */
export interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
  pinned?: boolean;
  projectPath?: string;
  surface: ConversationSurface;
}

/** Default max conversations to keep before pruning oldest. */
const MAX_HISTORY = 100;

export class HistoryStorage {
  /**
   * Directory holding the `{id}.json` transcripts. Defaults to the global
   * `~/.ava/history` (CLI, anonymous local). The extension passes an
   * account-scoped dir (`~/.ava/users/<id>/history`) so signed-in users'
   * conversations are isolated AND land where the scoped export reads them.
   */
  private readonly dir: string;

  constructor(historyDir: string = HISTORY_DIR) {
    this.dir = historyDir;
  }

  /**
   * The one-time repair of oversized saved chats (1 Dec 2026), started by
   * init. Every read and write waits for it, so no chat is opened with its old
   * 5 MB tool result and then saved straight back over the repair.
   */
  private repairing: Promise<unknown> = Promise.resolve();
  private repairStarted = false;
  private async ready(): Promise<void> {
    await this.repairing.catch(() => {});
  }

  async init(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    // Clean up orphaned temp files from interrupted writes
    try {
      const files = await readdir(this.dir);
      for (const file of files) {
        if (file.endsWith('.tmp')) {
          await unlink(join(this.dir, file)).catch(() => {});
        }
      }
    } catch { /* directory might not exist yet */ }
    // Never the real ~/.ava/history from a test run.
    // Started once per storage: list() calls init() on every use.
    if (!this.repairStarted && !(process.env.VITEST && this.dir === HISTORY_DIR)) {
      this.repairStarted = true;
      this.repairing = repairSavedChats(this.dir);
    }
  }

  async save(record: ConversationRecord): Promise<void> {
    await this.ready();
    const path = join(this.dir, `${record.id}.json`);
    const tmpPath = join(this.dir, `.${record.id}.tmp`);
    const data = JSON.stringify(record, null, 2);

    // Atomic write with lock — prevents concurrent corruption
    const { withLock } = await import('../core/file-lock.js');
    await withLock(path, async () => {
      await writeFile(tmpPath, data, 'utf-8');
      try {
        await rename(tmpPath, path);
      } catch (err) {
        await unlink(tmpPath).catch(() => {});
        throw err;
      }
    });
  }

  /** Validate that parsed JSON has the required ConversationRecord shape. */
  private isValidRecord(value: unknown): value is ConversationRecord {
    return (
      typeof value === 'object' &&
      value !== null &&
      typeof (value as Record<string, unknown>).id === 'string' &&
      Array.isArray((value as Record<string, unknown>).messages)
    );
  }

  async load(id: string): Promise<ConversationRecord | null> {
    await this.ready();
    const path = join(this.dir, `${id}.json`);
    try {
      const raw = await readFile(path, 'utf-8');
      const parsed = JSON.parse(raw);
      if (!this.isValidRecord(parsed)) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  async list(): Promise<ConversationSummary[]> {
    await this.init();
    await this.ready();
    const files = await readdir(this.dir);
    const summaries: ConversationSummary[] = [];

    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      try {
        const raw = await readFile(join(this.dir, file), 'utf-8');
        const record = JSON.parse(raw);
        if (!this.isValidRecord(record)) continue;
        summaries.push({
          id: record.id,
          // Repair junk titles on READ. Records written before the title
          // derivation was fixed are named after host machinery — a mode/room
          // preamble or an internal primer — and a conversation you never reopen
          // would keep that name forever. We already have the full record parsed
          // here, so re-deriving costs nothing. A genuine title (including a
          // manual rename) is left exactly as it is.
          title: isJunkTitle(record.title)
            ? deriveConversationTitle(record.messages)
            : record.title,
          updatedAt: record.updatedAt,
          pinned: record.pinned,
          projectPath: record.projectPath,
          // Which room this came from. Derived from the scaffold tag already in
          // the transcript, so it needs no schema change and works on every
          // conversation ever saved — the record itself is untouched.
          surface: deriveConversationSurface(record.messages),
        });
      } catch {
        // skip corrupt files
      }
    }

    return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async delete(id: string): Promise<boolean> {
    await this.ready();
    const path = join(this.dir, `${id}.json`);
    try {
      await unlink(path);
      return true;
    } catch {
      return false;
    }
  }

  /** Remove oldest unpinned conversations when count exceeds maxHistory. */
  async prune(maxHistory: number = MAX_HISTORY): Promise<number> {
    const all = await this.list();
    // Never prune pinned conversations
    const unpinned = all.filter((entry) => !entry.pinned);
    if (unpinned.length <= maxHistory) return 0;

    // list() is sorted newest-first, so slice from maxHistory onwards
    const toDelete = unpinned.slice(maxHistory);
    let deleted = 0;
    for (const entry of toDelete) {
      if (await this.delete(entry.id)) deleted++;
    }
    return deleted;
  }
}
