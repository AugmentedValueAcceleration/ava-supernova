/**
 * Which animations each model in the Library holds (Blender animation plan,
 * Phase 2, 17 Dec 2026): name and length, read from the model's own .glb, so
 * models made before this, uploads, and steps gone back to are all right.
 *
 * Kept on the model's entry as `clips`, with the .glb's time as `clipsAt`: a
 * file is read once, and again only when it changes. The extension, the IDE
 * and browse_library all read the same list.
 */

import { open, stat } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { metadataFile } from '../tools/blender/paths.js';
import { readLibraryIndex, updateLibraryIndex, type LibraryEntry } from './library-index.js';

export interface LibraryClip { name: string; seconds: number }

const GLB = 0x46546c67, JSON_CHUNK = 0x4e4f534a;
const MOST_JSON = 64 * 1024 * 1024;

/** The clips in a .glb. Only its header is read, so a big model costs no more than a small one. [] when it can't be read. */
export async function readGlbClips(file: string): Promise<LibraryClip[]> {
  let handle;
  try {
    handle = await open(file, 'r');
    const head = Buffer.alloc(20);
    await handle.read(head, 0, 20, 0);
    const length = head.readUInt32LE(12);
    if (head.readUInt32LE(0) !== GLB || head.readUInt32LE(16) !== JSON_CHUNK || length > MOST_JSON) return [];
    const body = Buffer.alloc(length);
    await handle.read(body, 0, length, 20);
    const doc = JSON.parse(body.toString('utf-8')) as {
      animations?: Array<{ name?: string; samplers?: Array<{ input?: number }> }>;
      accessors?: Array<{ min?: number[]; max?: number[] }>;
    };
    const found = new Map<string, number>();
    (doc.animations ?? []).forEach((a, i) => {
      let from = Infinity, to = 0;
      for (const s of a.samplers ?? []) {
        const times = doc.accessors?.[s.input ?? -1];
        from = Math.min(from, Number(times?.min?.[0] ?? 0));
        to = Math.max(to, Number(times?.max?.[0] ?? 0));
      }
      const seconds = Math.round(Math.max(0, to - from) * 100) / 100;
      const name = String(a.name || `Animation ${i + 1}`).slice(0, 120);
      if (seconds > 0) found.set(name, Math.max(found.get(name) ?? 0, seconds));
    });
    return [...found].map(([name, seconds]) => ({ name, seconds }));
  } catch { return []; } finally { await handle?.close().catch(() => {}); }
}

/** The .glb's path, only when it is inside the creative folder: the list can be edited by hand. */
function glbOf(root: string, entry: LibraryEntry): string | null {
  if (entry.kind !== 'model' || typeof entry.glb !== 'string') return null;
  const file = resolve(join(root, entry.glb));
  return file.toLowerCase().startsWith((resolve(root) + sep).toLowerCase()) ? file : null;
}

/** Bring every model's clips up to date. True when something changed (the list was written). */
export async function refreshLibraryClips(file = metadataFile()): Promise<boolean> {
  const root = dirname(file);
  const fresh = new Map<string, { clips: LibraryClip[]; clipsAt: number }>();
  for (const entry of (await readLibraryIndex(file)) ?? []) {
    const glb = glbOf(root, entry);
    if (!glb || !entry.id) continue;
    const at = Math.floor((await stat(glb).catch(() => null))?.mtimeMs ?? 0);
    if (entry.clipsAt !== at) fresh.set(String(entry.id), { clips: at ? await readGlbClips(glb) : [], clipsAt: at });
  }
  if (!fresh.size) return false;
  await updateLibraryIndex((items) => {
    for (const item of items) Object.assign(item, fresh.get(String(item.id)) ?? {});
    return items;
  }, file);
  return true;
}

/** "Open 0.7 s, Close 0.6 s" */
export const clipsLine = (clips: LibraryClip[]): string => clips.map((c) => `${c.name} ${+c.seconds.toFixed(1)} s`).join(', ');
