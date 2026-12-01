/**
 * No single tool result can flood the conversation (1 Dec 2026, plan
 * 2026-12-01-compression, step 3).
 *
 * One Unreal capture came back as 5,159,225 characters and one glob as
 * 735,626; each sat in the chat and was re-sent on every later turn. Above the
 * cap, the chat keeps the start and the end with a line saying what was cut,
 * and the FULL output is saved under ~/.ava/tool-outputs/ for Ava to read in
 * parts (file_read with offset/limit, or grep). Every tool goes through this,
 * MCP tools included.
 */
import { mkdirSync, writeFileSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { AVA_HOME } from '../core/constants.js';

/** Where over-long outputs are saved. Tests never write to the real ~/.ava. */
export function defaultToolOutputDir(): string {
  return process.env.VITEST ? join(tmpdir(), 'ava-test-tool-outputs') : join(AVA_HOME, 'tool-outputs');
}

/** Decided 1 Dec 2026: the most of one tool result the chat keeps. */
export const TOOL_OUTPUT_MAX_CHARS = 60_000;

/** Saved outputs older than this are removed (chats reopened later than that get a "not found"). */
const KEEP_DAYS = 30;

/** Tools whose output is already a file on disk: nothing new to save, only a range to ask for. */
const READS_A_FILE = new Set(['file_read']);

let prunedThisProcess = false;

function prune(dir: string): void {
  if (prunedThisProcess) return;
  prunedThisProcess = true;
  const cutoff = Date.now() - KEEP_DAYS * 86_400_000;
  try {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      try { if (statSync(p).mtimeMs < cutoff) unlinkSync(p); } catch { /* one file — carry on */ }
    }
  } catch { /* no folder yet */ }
}

function safeName(toolName: string): string {
  return toolName.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60) || 'tool';
}

/**
 * The output as the chat should hold it. Under the cap it is returned
 * unchanged. Over it: head (70%) and tail (30%) kept, the middle replaced by a
 * line naming the saved file, its size in lines, and how to read it.
 */
export function capToolOutput(
  output: string,
  toolName: string,
  dir: string,
  max = TOOL_OUTPUT_MAX_CHARS,
  args?: Record<string, unknown>,
): { output: string; savedTo?: string } {
  if (typeof output !== 'string' || output.length <= max) return { output };

  const head = Math.floor(max * 0.7);
  const tail = max - head;
  const cut = output.length - head - tail;
  let note: string;
  let savedTo: string | undefined;

  if (READS_A_FILE.has(toolName)) {
    const path = typeof args?.file_path === 'string' ? ` "${args.file_path}"` : '';
    note = `[… ${cut.toLocaleString('en-US')} characters cut here: this read was too long to keep whole in the chat. Read a smaller range of${path || ' the file'} with offset and limit, or grep it …]`;
  } else {
    try {
      mkdirSync(dir, { recursive: true });
      prune(dir);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      savedTo = join(dir, `${stamp}-${safeName(toolName)}.txt`);
      writeFileSync(savedTo, output, 'utf8');
    } catch {
      savedTo = undefined;
    }
    const lines = output.split('\n').length;
    note = savedTo
      ? `[… ${cut.toLocaleString('en-US')} characters cut here — this ${toolName} output was ${output.length.toLocaleString('en-US')} characters, too long to keep whole in the chat. The FULL output (${lines.toLocaleString('en-US')} lines) is saved at "${savedTo}". Read the parts you need with file_read (offset and limit) or grep it; do not read it all at once …]`
      : `[… ${cut.toLocaleString('en-US')} characters cut here — this ${toolName} output was ${output.length.toLocaleString('en-US')} characters, too long to keep whole in the chat, and it could not be saved. Ask for a narrower result if you need the middle …]`;
  }

  return { output: `${output.slice(0, head)}\n\n${note}\n\n${output.slice(-tail)}`, savedTo };
}
