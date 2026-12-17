/**
 * Which animations each model in the Library holds (Blender animation plan,
 * Phase 2, 17 Dec 2026): name and length, read from the model's own .glb, so
 * models made before this, uploads, and steps gone back to are all right.
 *
 * Kept on the model's entry as `clips`, with the .glb's time as `clipsAt`: a
 * file is read once, and again only when it changes. The extension, the IDE
 * and browse_library all read the same list.
 */

import { open, readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { metadataFile, modelsDir } from '../tools/blender/paths.js';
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

/** Bring every model's clips up to date, and let go of the cards of animations
 *  whose model is gone. True when something changed (the list was written). */
export async function refreshLibraryClips(file = metadataFile()): Promise<boolean> {
  const root = dirname(file);
  const fresh = new Map<string, { clips: LibraryClip[]; clipsAt: number }>();
  const entries = (await readLibraryIndex(file)) ?? [];
  for (const entry of entries) {
    const glb = glbOf(root, entry);
    if (!glb || !entry.id) continue;
    const at = Math.floor((await stat(glb).catch(() => null))?.mtimeMs ?? 0);
    if (entry.clipsAt !== at) fresh.set(String(entry.id), { clips: at ? await readGlbClips(glb) : [], clipsAt: at });
  }
  const ids = new Set(entries.map((e) => String(e.id)));
  const orphaned = entries.some((e) => e.kind === 'animation' && !ids.has(String(e.of)));
  if (!fresh.size && !orphaned) return false;
  await updateLibraryIndex((items) => {
    const have = new Set(items.map((i) => String(i.id)));
    for (const item of items) Object.assign(item, fresh.get(String(item.id)) ?? {});
    return items.filter((i) => i.kind !== 'animation' || have.has(String(i.of)));
  }, file);
  return true;
}

// ── Animations that stand on their own ──────────────────────────────────────
// A clip on a game skeleton plays on any character on that skeleton, so it has
// a Library card of its own (agreed 16 Dec 2026). Blender writes what each card
// says, and its moving picture, into the model's anims/ folder; this turns them
// into entries: one per clip, `anim_<slug>__<clip>`, with `of` naming the model.

export interface AnimationCard { name: string; seconds: number; loop: boolean; skeleton: string | null; travel_m: number; preview: string | null; fbx: string | null; from?: string | null }

/** The cards Blender wrote for a model, or [] when there are none. */
export async function readAnimationCards(slug: string): Promise<AnimationCard[]> {
  try {
    const got = JSON.parse(await readFile(join(modelsDir(), slug, 'anims', 'cards.json'), 'utf-8')) as { cards?: AnimationCard[] };
    return Array.isArray(got.cards) ? got.cards.filter((c) => c && typeof c.name === 'string') : [];
  } catch { return []; }
}

const cardId = (slug: string, name: string) => `anim_${slug}__${name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'clip'}`;

/** Make the model's animation cards match what Blender last wrote. */
export async function syncAnimationCards(slug: string, modelName: string, file = metadataFile()): Promise<void> {
  const cards = await readAnimationCards(slug);
  const folder = join(modelsDir(), slug);
  const now = new Date().toISOString();
  const made = await Promise.all(cards.map(async (c) => {
    const preview = c.preview ? join(folder, c.preview) : null;
    const size = preview ? (await stat(preview).catch(() => null))?.size : undefined;
    return { c, preview: size ? preview : null, size };
  }));
  const of = `model_${slug}`;
  await updateLibraryIndex((items) => {
    const want = new Map(made.map((m) => [cardId(slug, m.c.name), m]));
    const before = new Map(items.filter((i) => i.kind === 'animation' && i.of === of).map((i) => [String(i.id), i]));
    if (!want.size && !before.size) return null;
    const kept = items.filter((i) => !(i.kind === 'animation' && i.of === of));
    const model = kept.find((i) => i.id === of);
    if (model) model.clipCards = cards.map((c) => c.name);
    const fresh: LibraryEntry[] = [...want].map(([id, { c, preview, size }]) => {
      const old = before.get(id);
      return {
        ...(old ?? {}),
        id,
        kind: 'animation',
        designType: 'animation',
        // The card's still from the clip, or the model's own picture until there is one.
        path: preview ? `blender/${slug}/${c.preview}` : `blender/${slug}/preview.png`,
        absolutePath: preview ?? join(folder, 'preview.png'),
        // Cards made before 17 Dec had a moving picture (.webm/.mp4).
        hasMovie: !!preview && /\.(webm|mp4)$/i.test(preview),
        // The model's own picture, shown on the card until the moving one plays, and if it cannot.
        poster: `blender/${slug}/preview.png`,
        of,
        ofTitle: modelName,
        glb: `blender/${slug}/${slug}.glb`,
        clip: c.name,
        seconds: c.seconds,
        loop: !!c.loop,
        skeleton: c.skeleton,
        travelM: c.travel_m || 0,
        fbx: c.fbx ? `blender/${slug}/${c.fbx}` : undefined,
        // A clip made elsewhere (Kimodo, motion capture) and brought onto the model: the file it came from.
        cameFrom: c.from || undefined,
        // A name they gave it stays; otherwise it is the clip's own.
        title: old && old.title && old.title !== old.clip ? old.title : c.name,
        prompt: c.from ? `${c.name}, brought from ${c.from} onto ${modelName}` : `${c.name}, made on ${modelName}`,
        createdAt: (old?.createdAt as string | undefined) ?? now,
        updatedAt: now,
        bytes: size ?? 0,
      } as LibraryEntry;
    });
    return [...fresh, ...kept];
  }, file);
}

/** "Open 0.7 s, Close 0.6 s" */
export const clipsLine = (clips: LibraryClip[]): string => clips.map((c) => `${c.name} ${+c.seconds.toFixed(1)} s`).join(', ');
