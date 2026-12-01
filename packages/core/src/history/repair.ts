/**
 * One-time repair of saved chats (1 Dec 2026, plan 2026-12-01-compression,
 * step 7; his yes).
 *
 * Chats saved before steps 3 and 4 can hold a tool result of millions of
 * characters — an Unreal capture as PNG-in-JSON (5,159,225), a glob
 * (735,626) — re-sent on every turn and enough to defeat compression. Each
 * saved tool result is given the same treatment a new one now gets: pictures
 * carried as text are saved out as image files (their path left in the text),
 * and anything still over 60,000 characters keeps its start and end, with the
 * full text saved for Ava to read in parts.
 *
 * Once only (a marker file in the history folder). Every changed chat is first
 * copied to a backup folder beside the history folder. Each chat is read,
 * repaired and written under the same lock the apps save with.
 */
import { readFile, writeFile, readdir, rename, unlink, mkdir, copyFile, access } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import type { Message } from '../core/types.js';
import type { ConversationRecord } from './storage.js';
import { extractInlineImages } from '../agent/inline-images.js';
import { capToolOutput, defaultToolOutputDir } from '../agent/tool-output-cap.js';
import { logger } from '../core/logger.js';

export const REPAIR_MARKER = '.repaired-2026-12-01-compression';
export const REPAIR_BACKUP_DIR = 'history-backup-2026-12-01';

/** Tools whose output is the person's own file text: never rewritten for pictures. */
const READS_FILES = new Set(['file_read', 'grep']);

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };

export interface RepairStats { chats: number; repaired: number; results: number; pictures: number; charsBefore: number; charsAfter: number }

/**
 * The record with its oversized tool results repaired, or null when nothing in
 * it needed it. Pictures and full outputs are written under `outputDir`.
 */
export async function repairRecord(
  record: ConversationRecord,
  outputDir: string,
): Promise<{ record: ConversationRecord; results: number; pictures: number } | null> {
  const toolNames = new Map<string, string>();
  for (const m of record.messages) {
    const calls = (m as { tool_calls?: Array<{ id: string; function?: { name?: string } }> }).tool_calls;
    for (const c of calls ?? []) if (c?.id && c.function?.name) toolNames.set(c.id, c.function.name);
  }

  let results = 0;
  let pictures = 0;
  const fix = async (m: Message): Promise<Message> => {
    if (m.role !== 'tool' || typeof m.content !== 'string') return m;
    // Already cut (by the agent since step 3, or by an earlier repair): never twice.
    if (m.content.includes(' characters cut here')) return m;
    const name = toolNames.get((m as { tool_call_id?: string }).tool_call_id ?? '') ?? 'tool';
    let text = m.content;
    if (!READS_FILES.has(name)) {
      const found = extractInlineImages(text, (n) => `\u0000PICTURE${n}\u0000`);
      if (found.images.length) {
        await mkdir(outputDir, { recursive: true });
        text = found.text;
        for (let i = 0; i < found.images.length; i++) {
          const img = found.images[i];
          const file = join(outputDir, `${record.id}-${(m as { tool_call_id?: string }).tool_call_id ?? 'tool'}-picture-${i + 1}.${EXT[img.mimeType] ?? 'png'}`);
          await writeFile(file, Buffer.from(img.data, 'base64'));
          text = text.replace(`\u0000PICTURE${i + 1}\u0000`, `[picture from this result, saved at "${file}"]`);
          pictures++;
        }
      }
    }
    text = capToolOutput(text, name, outputDir, undefined, {}).output;
    if (text === m.content) return m;
    results++;
    return { ...m, content: text } as Message;
  };

  const messages: Message[] = [];
  for (const m of record.messages) messages.push(await fix(m));
  if (!results) return null;
  return { record: { ...record, messages }, results, pictures };
}

async function exists(p: string): Promise<boolean> {
  try { await access(p); return true; } catch { return false; }
}

/**
 * Repair every saved chat in `historyDir`, once. Safe to call on every start:
 * the marker makes every call after the first a no-op.
 */
export async function repairSavedChats(historyDir: string, outputDir = defaultToolOutputDir()): Promise<RepairStats | null> {
  const marker = join(historyDir, REPAIR_MARKER);
  if (await exists(marker)) return null;
  const backupDir = join(dirname(historyDir), REPAIR_BACKUP_DIR);
  const stats: RepairStats = { chats: 0, repaired: 0, results: 0, pictures: 0, charsBefore: 0, charsAfter: 0 };
  let files: string[] = [];
  try { files = (await readdir(historyDir)).filter((f) => f.endsWith('.json') && !f.startsWith('.')); } catch { return null; }
  const { withLock } = await import('../core/file-lock.js');

  for (const f of files) {
    const path = join(historyDir, f);
    try {
      await withLock(path, async () => {
        const raw = await readFile(path, 'utf-8');
        const record = JSON.parse(raw) as ConversationRecord;
        if (!Array.isArray(record?.messages)) return;
        stats.chats++;
        const out = await repairRecord(record, outputDir);
        if (!out) return;
        await mkdir(backupDir, { recursive: true });
        if (!(await exists(join(backupDir, f)))) await copyFile(path, join(backupDir, f));
        const data = JSON.stringify(out.record, null, 2);
        const tmp = join(historyDir, `.${f}.repair.tmp`);
        await writeFile(tmp, data, 'utf-8');
        try { await rename(tmp, path); } catch (err) { await unlink(tmp).catch(() => {}); throw err; }
        stats.repaired++;
        stats.results += out.results;
        stats.pictures += out.pictures;
        stats.charsBefore += raw.length;
        stats.charsAfter += data.length;
      });
    } catch (err) {
      // One unreadable chat is left exactly as it was; the rest carry on.
      logger.warn(`[history] repair skipped ${f}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  await writeFile(marker, JSON.stringify({ at: new Date().toISOString(), ...stats }, null, 2), 'utf-8').catch(() => {});
  if (stats.repaired) {
    logger.warn(`[history] repaired ${stats.repaired} of ${stats.chats} saved chats: ${stats.results} oversized tool results, ${stats.pictures} pictures saved out, ${Math.round(stats.charsBefore / 1e6)} MB → ${Math.round(stats.charsAfter / 1e6)} MB; originals in ${backupDir}`);
  }
  return stats;
}
