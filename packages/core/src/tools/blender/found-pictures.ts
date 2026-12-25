/**
 * Pictures Ava finds (brief plan, Phase 2, 18 Dec 2026).
 *
 * Until now her references were words: web_search returns titles and snippets,
 * so a kick was built from written descriptions of a kick. This finds REAL
 * pictures — Wikimedia Commons and Openverse (free, no key), and Brave Image
 * Search when their own Brave key's plan includes it — and keeps a handful in
 * the model's references/found/, apart from their own art, each with its
 * source, author and licence.
 *
 * Found pictures are for looking. A script can use one only to build against
 * (ava_bring_in(..., as_guide=True)); to go INTO the model it has to come in
 * through their own "Add your art", which is their say-so.
 *
 * Downloads are untrusted: only real pictures (checked by their first bytes,
 * not their name), small, within a time limit, and never opened as anything
 * but a picture.
 */

import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Tool, ToolExecutionContext, ToolResult, ToolRiskLevel } from '../types.js';
import type { FunctionSchema } from '../../providers/types.js';
import { appendMaking, avaContext, beforeChange } from '../making-record.js';
import { imagesDir, modelsDir, modelSlug } from './paths.js';

/** Whose pictures: a 3D model's (Blender) or an image's (GIMP, plan G2, 19 Dec 2026). */
export type FoundRoom = 'blender' | 'gimp';
const roomDir = (room: FoundRoom) => (room === 'gimp' ? imagesDir() : modelsDir());

export const FOUND_DIR = 'found';
const CREDITS = 'found.json';
/** Kept per model, so the card stays a handful and she chooses. */
export const MAX_FOUND = 12;
const MAX_BYTES = 3 * 1024 * 1024;
const TIME_LIMIT = 15_000;
// A plain client name, as Wikimedia asks of automated clients; nothing about the person.
const HEADERS = { 'User-Agent': 'AvaSupernova/1.0 (https://avasupernova.com)', Accept: 'application/json' };

export interface FoundPicture {
  /** Relative to references/found/. */
  file: string;
  title: string;
  /** Where it was found: Wikimedia Commons, Openverse (and its provider), Brave. */
  source: string;
  /** The page it comes from, for the credit. */
  page: string;
  author: string;
  /** e.g. "CC BY-SA 4.0", "Public domain"; "unknown" means look only. */
  licence: string;
  /** What she searched for. */
  query: string;
  at: string;
}

interface Candidate { title: string; source: string; page: string; author: string; licence: string; picture: string }

type Fetch = typeof fetch;
const strip = (s: unknown) => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim();

function within(signal?: AbortSignal): AbortSignal {
  const t = AbortSignal.timeout(TIME_LIMIT);
  return signal ? AbortSignal.any([signal, t]) : t;
}

async function json(f: Fetch, url: string, headers: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
  const res = await f(url, { headers, signal: within(signal) });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

/** Commons' search is often "too busy" for a moment: one more try after a short wait. */
async function fromCommons(f: Fetch, query: string, n: number, signal?: AbortSignal): Promise<Candidate[]> {
  try {
    return await commonsOnce(f, query, n, signal);
  } catch (err) {
    if (signal?.aborted || !/busy|429|503/.test(String((err as Error)?.message))) throw err;
    await new Promise((ok) => setTimeout(ok, 1500));
    return commonsOnce(f, query, n, signal);
  }
}

async function commonsOnce(f: Fetch, query: string, n: number, signal?: AbortSignal): Promise<Candidate[]> {
  const url = 'https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({
    action: 'query', format: 'json', generator: 'search', gsrsearch: query, gsrnamespace: '6', gsrlimit: String(n),
    prop: 'imageinfo', iiprop: 'url|mime|extmetadata', iiurlwidth: '800',
  });
  const data = await json(f, url, HEADERS, signal) as { error?: { code?: string }; query?: { pages?: Record<string, { title?: string; index?: number; imageinfo?: Array<Record<string, unknown>> }> } };
  if (data.error) throw new Error(data.error.code || 'error');
  const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return pages.flatMap((p) => {
    const i = p.imageinfo?.[0];
    const meta = (i?.extmetadata ?? {}) as Record<string, { value?: unknown }>;
    const picture = String(i?.thumburl ?? '');
    if (!picture || !/^image\//.test(String(i?.mime ?? ''))) return [];
    return [{
      title: strip(meta.ObjectName?.value) || String(p.title ?? '').replace(/^File:/, '').replace(/\.\w+$/, ''),
      source: 'Wikimedia Commons', page: String(i?.descriptionurl ?? ''),
      author: strip(meta.Artist?.value) || 'unknown', licence: strip(meta.LicenseShortName?.value) || 'unknown', picture,
    }];
  });
}

async function fromOpenverse(f: Fetch, query: string, n: number, signal?: AbortSignal): Promise<Candidate[]> {
  const url = 'https://api.openverse.org/v1/images/?' + new URLSearchParams({ q: query, page_size: String(n), mature: 'false' });
  const data = await json(f, url, HEADERS, signal) as { results?: Array<Record<string, unknown>> };
  return (data.results ?? []).flatMap((r) => {
    const picture = String(r.thumbnail ?? '');
    if (!picture) return [];
    const lic = String(r.license ?? '');
    const licence = !lic ? 'unknown' : lic === 'cc0' ? 'CC0' : lic === 'pdm' ? 'Public domain' : `CC ${lic.toUpperCase()}${r.license_version ? ` ${r.license_version}` : ''}`;
    return [{
      title: strip(r.title) || 'untitled', source: `Openverse (${String(r.source ?? r.provider ?? 'web')})`,
      page: String(r.foreign_landing_url ?? r.url ?? ''), author: strip(r.creator) || 'unknown', licence, picture,
    }];
  });
}

/** Only on their own key, and only if their plan includes images (else Brave answers 400). */
async function fromBrave(f: Fetch, key: string, query: string, n: number, signal?: AbortSignal): Promise<Candidate[]> {
  const url = 'https://api.search.brave.com/res/v1/images/search?' + new URLSearchParams({ q: query, count: String(n), safesearch: 'strict' });
  const data = await json(f, url, { Accept: 'application/json', 'X-Subscription-Token': key }, signal) as { results?: Array<Record<string, unknown>> };
  return (data.results ?? []).flatMap((r) => {
    const picture = String((r.thumbnail as { src?: unknown } | undefined)?.src ?? '');
    if (!picture) return [];
    // Brave does not say who made it or under what licence: for looking only.
    return [{ title: strip(r.title) || 'untitled', source: `Brave (${String(r.source ?? 'web')})`, page: String(r.url ?? ''), author: 'unknown', licence: 'unknown', picture }];
  });
}

/** What the first bytes say it is; null when it is not a picture we keep. */
export function pictureType(bytes: Uint8Array): 'png' | 'jpg' | 'webp' | null {
  const b = bytes;
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'webp';
  return null;
}

async function download(f: Fetch, url: string, signal?: AbortSignal): Promise<{ bytes: Buffer; type: 'png' | 'jpg' | 'webp' } | null> {
  if (!/^https:\/\//i.test(url)) return null;
  const res = await f(url, { headers: { 'User-Agent': HEADERS['User-Agent'] }, signal: within(signal) }).catch(() => null);
  if (!res?.ok || !res.body) return null;
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > MAX_BYTES) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
    if (done || !value) break;
    size += value.length;
    if (size > MAX_BYTES) { await reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks);
  const type = pictureType(bytes);
  return type ? { bytes, type } : null;
}

const foundHome = (slug: string, room: FoundRoom = 'blender') => join(roomDir(room), slug, 'references', FOUND_DIR);

/** The pictures she found for a model (or a GIMP work), with their credits, oldest first. */
export async function readFoundPictures(slug: string, room: FoundRoom = 'blender'): Promise<FoundPicture[]> {
  const raw = await readFile(join(foundHome(slug, room), CREDITS), 'utf-8').catch(() => '');
  let list: unknown;
  try { list = raw ? JSON.parse(raw) : []; } catch { list = []; }
  return (Array.isArray(list) ? list as FoundPicture[] : []).filter((p) => p && typeof p.file === 'string' && /^[\w.-]+$/.test(p.file) && existsSync(join(foundHome(slug, room), p.file)));
}

async function writeCredits(slug: string, list: FoundPicture[], room: FoundRoom): Promise<void> {
  await mkdir(foundHome(slug, room), { recursive: true });
  await writeFile(join(foundHome(slug, room), CREDITS), JSON.stringify(list, null, 2), 'utf-8');
}

/** Their ✕ on the card, or hers when one is wrong. */
export async function removeFoundPicture(slug: string, file: string, by: 'person' | 'ava' = 'person', context?: ToolExecutionContext, room: FoundRoom = 'blender'): Promise<boolean> {
  if (modelSlug(slug) !== slug) return false;
  const list = await readFoundPictures(slug, room);
  const hit = list.find((p) => p.file === file);
  if (!hit) return false;
  await rm(join(foundHome(slug, room), hit.file), { force: true });
  await writeCredits(slug, list.filter((p) => p !== hit), room);
  const work = join(roomDir(room), slug);
  await beforeChange(work, room);
  await appendMaking(work, { event: 'found_removed', by, ...(by === 'ava' ? avaContext(context) : {}), tool: room, file: `references/${FOUND_DIR}/${hit.file}` });
  return true;
}

export interface FindResult { added: FoundPicture[]; images: Array<{ data: string; mime: string }>; failed: string[] }

/**
 * Search every source at once, take turns between them so one site does not
 * fill the set, and keep the first `count` that really are pictures.
 */
export async function findPictures(
  slug: string, query: string, count: number,
  opts: { braveKey?: string; signal?: AbortSignal; fetch?: Fetch; room?: FoundRoom } = {},
): Promise<FindResult> {
  const room = opts.room ?? 'blender';
  const f = opts.fetch ?? fetch;
  const ask = Math.min(count * 2, 20);
  const sources: Array<[string, Promise<Candidate[]>]> = [
    ['Wikimedia Commons', fromCommons(f, query, ask, opts.signal)],
    ['Openverse', fromOpenverse(f, query, ask, opts.signal)],
    ...(opts.braveKey ? [['Brave images', fromBrave(f, opts.braveKey, query, ask, opts.signal)] as [string, Promise<Candidate[]>]] : []),
  ];
  const failed: string[] = [];
  const lists = await Promise.all(sources.map(([name, p]) => p.catch(() => { failed.push(name); return [] as Candidate[]; })));

  const have = await readFoundPictures(slug, room);
  const seen = new Set(have.map((p) => p.page).filter(Boolean));
  const queue: Candidate[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) {
    for (const l of lists) if (l[i] && !seen.has(l[i].page || l[i].picture)) { seen.add(l[i].page || l[i].picture); queue.push(l[i]); }
  }

  await mkdir(foundHome(slug, room), { recursive: true });
  const added: FoundPicture[] = [];
  const images: FindResult['images'] = [];
  let n = have.reduce((m, p) => Math.max(m, Number.parseInt(p.file, 10) || 0), 0);
  for (const c of queue) {
    if (added.length >= count || opts.signal?.aborted) break;
    const got = await download(f, c.picture, opts.signal);
    if (!got) continue;
    const file = `${String(++n).padStart(2, '0')}-${modelSlug(c.title).slice(0, 40) || 'picture'}.${got.type}`;
    await writeFile(join(foundHome(slug, room), file), got.bytes);
    added.push({ file, title: c.title, source: c.source, page: c.page, author: c.author, licence: c.licence, query, at: new Date().toISOString() });
    images.push({ data: got.bytes.toString('base64'), mime: got.type === 'jpg' ? 'image/jpeg' : `image/${got.type}` });
  }
  if (added.length) await writeCredits(slug, [...have, ...added], room);
  return { added, images, failed };
}

// ── design_find_references ───────────────────────────────────────────────────

export class DesignFindReferencesTool implements Tool {
  readonly name = 'design_find_references';
  readonly description = 'Find real reference pictures for a 3D model or a GIMP image, with their credits, and see them.';
  // Saves small pictures into the work's references/found/; makes and changes nothing in the work.
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;
  readonly schema: FunctionSchema = {
    name: 'design_find_references',
    description:
      'Find REAL pictures to work from — photos of the object, of real people\'s proportions and costume, of a pose or a move — from Wikimedia Commons and Openverse (and Brave images on their own key). ' +
      'Use it while you research, after they have told you what they want to see and before you propose the brief, and again whenever you need to see how something really looks. ' +
      'The pictures are saved with the model, with their source, author and licence, shown on the card as "Pictures Ava found", and you SEE them here: say in one line each what it shows and what you take from it. ' +
      'Search like a picture library: short and concrete ("oak barrel", "roundhouse kick sequence", "Victorian street lamp"). ' +
      'Their own art (Add your art) always outranks these. Found pictures are for looking: in a build only ava_bring_in(..., as_guide=True); never into the model itself unless they add it with Add your art. ' +
      'In GIMP (room "gimp"): look for how this kind of thing is done well ("fantasy game rune icon", "art deco poster", "flat badge logo"); compare against one with ava_show(image, on="references/found/<file>"); never ava_place it into the work. ' +
      '`remove` takes one off (one that is wrong or misleading).',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The model\'s (or the GIMP work\'s) name, the same one the brief uses.' },
        room: { type: 'string', enum: ['blender', 'gimp'], description: 'Whose pictures: "blender" for a 3D model (the default), "gimp" for an image or set in GIMP.' },
        query: { type: 'string', description: 'What to look for, in a few concrete words.' },
        count: { type: 'number', description: 'How many to keep, 1–6 (default 4).' },
        remove: { type: 'string', description: 'Instead of searching: the file of a found picture to take off, e.g. "03-oak-barrel.jpg".' },
      },
      required: ['name'],
    },
  };

  async execute(args: Record<string, unknown>, context?: ToolExecutionContext): Promise<ToolResult> {
    const name = String(args.name ?? '').trim();
    const slug = modelSlug(name);
    if (!slug) return { success: false, output: 'Missing `name` — the model\'s name.' };
    // Named, or the room whose work has this name (a GIMP work with no model of the same name).
    const room: FoundRoom = args.room === 'gimp' || args.room === 'blender' ? args.room
      : existsSync(join(imagesDir(), slug)) && !existsSync(join(modelsDir(), slug)) ? 'gimp' : 'blender';
    const what = room === 'gimp' ? 'image' : 'model';

    const remove = String(args.remove ?? '').trim().replace(/\\/g, '/').replace(/^.*found\//, '');
    if (remove) {
      return await removeFoundPicture(slug, remove, 'ava', context, room)
        ? { success: true, output: `Took ${remove} off the pictures for "${name}".` }
        : { success: false, output: `There is no found picture "${remove}" for "${name}".` };
    }

    const query = String(args.query ?? '').trim().slice(0, 120);
    if (!query) return { success: false, output: 'Say what to look for in `query`, in a few concrete words.' };
    const have = await readFoundPictures(slug, room);
    const space = MAX_FOUND - have.length;
    if (space <= 0) {
      return { success: false, output: `"${name}" already has ${MAX_FOUND} pictures you found. Take off the ones that help least (remove) before finding more: ${have.map((p) => p.file).join(', ')}.` };
    }
    const count = Math.min(Math.max(Math.round(Number(args.count) || 4), 1), 6, space);
    const getKey = context?.sharedState?.getProviderKey as ((p: string) => string | undefined) | undefined;
    const braveKey = getKey?.('brave')?.trim() || undefined;

    await mkdir(join(roomDir(room), slug), { recursive: true });
    const got = await findPictures(slug, query, count, { braveKey, signal: context?.signal, room });
    const down = got.failed.length ? ` (${got.failed.join(' and ')} could not be reached this time)` : '';
    if (!got.added.length && got.failed.length >= (braveKey ? 3 : 2)) {
      return { success: true, output: `The picture searches are busy right now${down}. Different words won't help, so don't search again for this piece: go on without found pictures, say so in one short line, and don't describe a picture you haven't seen. They can still add their own with Add your art.` };
    }
    if (!got.added.length) {
      return { success: true, output: `No pictures came back for "${query}"${down}. Try other words — shorter, more concrete — or ask them for one of their own with Add your art. Don't describe a picture you haven't seen.` };
    }

    const work = join(roomDir(room), slug);
    await beforeChange(work, room);
    const who = avaContext(context);
    for (const p of got.added) {
      await appendMaking(work, {
        event: 'found_reference', by: 'ava', ai: who.ai, ask: who.ask, tool: room, file: `references/${FOUND_DIR}/${p.file}`,
        query, source: p.source, page: p.page, author: p.author, licence: p.licence, use: `looked at, not used in the ${what}`,
      });
    }
    const lines = got.added.map((p, i) => `${i + 1}. ${p.file} — "${p.title}", ${p.author}, ${p.licence}, ${p.source}`);
    return {
      success: true,
      output:
        `Found ${got.added.length} for "${query}"${down}, now on the card under "Pictures Ava found", in this order:\n${lines.join('\n')}\n` +
        (room === 'gimp'
          ? 'LOOK at each one. Say in one line each what it shows and what you take from it for this image (silhouette, how it reads small, palette, layout, type). '
          : 'LOOK at each one. Say in one line each what it shows and what you take from it for this model (shape, proportions, construction, a pose). ') +
        `If one is wrong or misleading, take it off with remove. They are for looking: nothing from them goes into the ${what} unless they add it with Add your art.`,
      metadata: {
        model: slug,
        base64_image: got.images[0].data, mime_type: got.images[0].mime,
        ...(got.images.length > 1 ? { more_images: got.images.slice(1).map((i) => i.data), more_mime_types: got.images.slice(1).map((i) => i.mime) } : {}),
      },
    };
  }
}
