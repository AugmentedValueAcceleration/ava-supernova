/**
 * The Library's list (creative/metadata.json): one safe way to change it.
 *
 * Blender, GIMP, uploads, renames, deletes, the extension and the IDE all
 * change this file. Each used to read it, treat "can't read it" as "it's
 * empty", and write it straight back, so one bad read turned a whole Library
 * into a single entry (found in the Blender room review, 16 Dec 2026).
 *
 * The rules here:
 *  - one writer at a time, across programs (a lock file);
 *  - the new list is written beside the old one and swapped in, so a reader
 *    never meets half a file;
 *  - the list as it was is kept as metadata.json.bak;
 *  - a list that can't be read is NEVER replaced by a guess. The backup is
 *    used if it is good, and the damaged file is kept beside it. With no good
 *    backup the change is refused and says so.
 */

import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { withLock } from '../core/file-lock.js';
import { metadataFile } from '../tools/blender/paths.js';

export type LibraryEntry = Record<string, unknown> & { id?: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function parse(file: string): Promise<LibraryEntry[] | null> {
  try {
    const parsed = JSON.parse(await readFile(file, 'utf-8'));
    return Array.isArray(parsed) ? parsed : null;
  } catch { return null; }
}

/** The list, [] when there is none yet, or null when it is there but can't be read. */
export async function readLibraryIndex(file = metadataFile()): Promise<LibraryEntry[] | null> {
  for (let i = 0; i < 4; i++) {
    if (!existsSync(file)) return [];
    const items = await parse(file);
    if (items) return items;
    await sleep(60); // another program may be part-way through writing it
  }
  return null;
}

/** Swap a finished file into place. Windows refuses for a moment while someone reads the old one. */
async function swap(tmp: string, file: string): Promise<void> {
  for (let i = 0; ; i++) {
    try { await rename(tmp, file); return; } catch (err) {
      if (i >= 20) { await rm(tmp, { force: true }).catch(() => {}); throw err; }
      await sleep(50);
    }
  }
}

/**
 * Change the list. `change` gets the entries and returns the new ones, or
 * null to leave the file alone. Throws when the list can't be read or written.
 */
export async function updateLibraryIndex(
  change: (items: LibraryEntry[]) => LibraryEntry[] | null | Promise<LibraryEntry[] | null>,
  file = metadataFile(),
): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await withLock(file, async () => {
    const backup = `${file}.bak`;
    let items = await readLibraryIndex(file);
    const healthy = items !== null;
    if (!items) {
      items = await parse(backup);
      if (!items) throw new Error(`The Library's list (${file}) can't be read, so it was left alone.`);
      await copyFile(file, `${file}.damaged-${Date.now()}`);
    }
    const next = await change(items);
    if (!next && healthy) return;
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, JSON.stringify(next ?? items, null, 2), 'utf-8');
    if (healthy && existsSync(file)) await copyFile(file, backup);
    await swap(tmp, file);
  });
}

/** Put an entry at the top, replacing any with the same id. `make` gets the one it replaces. */
export async function putLibraryEntry(id: string, make: (existing?: LibraryEntry) => LibraryEntry): Promise<void> {
  await updateLibraryIndex((items) => [make(items.find((i) => i.id === id)), ...items.filter((i) => i.id !== id)]);
}

/** Remove entries by id. A model's animation cards go with it; a card on its
 *  own is never removed, as its files are the model's and its next save would
 *  bring it back (core's syncAnimationCards). */
export async function removeLibraryEntries(ids: Iterable<string>, file = metadataFile()): Promise<void> {
  const asked = new Set(ids);
  await updateLibraryIndex((items) => {
    const gone = new Set(items.filter((i) => asked.has(String(i.id)) && i.kind !== 'animation').map((i) => String(i.id)));
    const drop = (i: LibraryEntry) => gone.has(String(i.id)) || (typeof i.of === 'string' && gone.has(i.of));
    return items.some(drop) ? items.filter((i) => !drop(i)) : null;
  }, file);
}

/** Change only the title. False when there is no such entry. */
export async function renameLibraryEntry(id: string, title: string, file = metadataFile()): Promise<boolean> {
  let found = false;
  await updateLibraryIndex((items) => {
    const entry = items.find((i) => i.id === id);
    if (!entry) return null;
    found = true;
    entry.title = title;
    return items;
  }, file);
  return found;
}

/**
 * The same changes by name, for the IDE: its window can't import this, so it
 * asks the sidecar (or a one-off job when no sidecar is running).
 */
export async function libraryIndexOp(op: string, args: Record<string, unknown>): Promise<{ changed: boolean }> {
  if (op === 'put') {
    const item = args.item as LibraryEntry | undefined;
    if (!item?.id) throw new Error('Nothing to save: the item has no id.');
    await putLibraryEntry(String(item.id), () => item);
    return { changed: true };
  }
  if (op === 'remove') {
    await removeLibraryEntries((Array.isArray(args.ids) ? args.ids : []).map(String));
    return { changed: true };
  }
  if (op === 'rename') return { changed: await renameLibraryEntry(String(args.id ?? ''), String(args.title ?? '')) };
  throw new Error(`Unknown Library change: ${op}`);
}
