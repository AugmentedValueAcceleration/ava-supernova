/**
 * Design Studio 2D — Ava makes images in GIMP with no window.
 *
 * The same shape as design_build_model (his call, 1 Nov 2026: GIMP is Phase 4,
 * the same pattern as Blender). A piece of work lives in its own folder under
 * ~/.ava/creative/gimp/<name>/: one layered .xcf per image, a PNG of each, and
 * anything exported at exact sizes in exports/. A set is several images in one
 * folder. Saved work is reopened, including what the person changed by hand in
 * GIMP; a run that fails saves nothing; the last 5 versions of each image are
 * kept; the brief is agreed on the card first.
 *
 * Generation is an aid here, never the maker (his direction, 3 Nov 2026): an
 * image from Open Canvas can be brought in as a layer with ava_place, and the
 * work stays in layers the person owns.
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile, readFile, readdir, stat, rm, cp, copyFile } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import type { Tool, ToolResult, ToolExecutionContext, ToolRiskLevel } from '../types.js';
import type { FunctionSchema } from '../../providers/types.js';
import type { GenerationManager } from '../generation-manager.js';
import { designRunRefusal, recordDesignRun } from '../design-checkin.js';
import { imagesDir, modelSlug } from '../blender/paths.js';
import { putLibraryEntry } from '../../creative/library-index.js';
import { kitForProject, kitForScripts, kitPieceStates } from '../../brand/brand-kits.js';
import { briefStore, type BriefRecord } from '../brief-store.js';
import { notTheirWords, quotesThem, theirWords } from '../blender/model-brief.js';
import { madeUpFacts } from './made-up-facts.js';
import { readFoundPictures, type FoundPicture } from '../blender/found-pictures.js';
import { appendMaking, avaContext, beforeChange, fontLicences, sourcesNow, type MakingAi, libraryOrigin } from '../making-record.js';
import { fileLinkedWork } from '../../creative/library-folders.js';
import { findGimp, gimpMissingMessage } from './find-gimp.js';
import { ourFontsForRunner, withOurFonts } from './our-fonts.js';
import { GIMP_RUNNER_PY } from './runner-py.js';
import { iconSizeOf, logoPieceOf, logoSetsIn, uiControlsIn, uiScaleOf, uiStateOf } from '../../creative/icon-sizes.js';

const DEFAULT_TIMEOUT_S = 180;
const MAX_TIMEOUT_S = 600;
const MAX_OUTPUT = 400_000;

// ── The brief ────────────────────────────────────────────────────────────────

export const IMAGE_BRIEF_FIELDS: Array<[string, string, string]> = [
  // Theirs, first (brief plan, GIMP G1, 19 Dec 2026). Ava can quote it; she cannot write it.
  ['picture', 'What you want to see', 'THEIR description, in THEIR words, quoted word for word from what they said in the chat (several pieces may be joined with " … "). Never yours, never a summary: it is checked against what they said'],
  ['what', 'What it is', 'e.g. "the stat icons for a sci-fi character screen". For buttons, panels and screens say whether it is for a game, an app or a website'],
  ['where', 'Where it is used', 'e.g. "the stat panel, on a dark teal UI, read at a glance". For game UI name the engine, for an app or website what it is built with, if they have said'],
  ['style', 'Style', 'the look — and why it suits where it lives'],
  ['sizes', 'Exact sizes', 'pixel sizes and formats, written like "64×64 and 128×128 PNG, transparent" (or "opaque"). Every finished file is measured against it. A logo is "SVG and PNG, 2048 px on the long side, transparent; favicon 512, 192, 180, 48, 32 and 16 px PNG and ICO"'],
  ['set', 'The set', 'how many, and each item by name — or "just this one". For controls, the states each one needs'],
  ['palette', 'Palette', 'the colours, as hex, taken from what it sits beside'],
  ['references', 'References', 'what you found that shows how this kind of thing is done well'],
  ['aid', 'How it is made', 'drawn in GIMP with shapes (free, sharp at any size), or art painted by the picture maker on their own key: say how many pictures, and why that way suits this piece'],
  ['purpose', 'Purpose', 'their own project, or for sale'],
];

/**
 * Inspired by, never copied (plan 2026-12-25, 6g): only on briefs where they named
 * something to take after. The first is THEIRS, like the picture: what it is and what
 * they like in it. She can quote it; she cannot decide it for them.
 */
export const INSPIRED_BRIEF_FIELDS: Array<[string, string, string]> = [
  ['inspired_by', 'What you like in it', 'ONLY when they want this to take after an app, a website, a game, a picture or a style they love (old posters, a film, a decade). THEIR words, quoted word for word: what it is, what they like in it, and anything they do not want from it. Never your own idea of what is good about it'],
  ['style_reading', 'How that style works', 'with inspired_by: how the parts THEY like are done, from the pictures you looked at (shape, depth, line weight, colour use, space, lettering, how busy it is). Plain words. Mention nothing else in it as if they had asked for it'],
  ['made_yours', 'What makes it yours', 'with inspired_by: what is different here, so nobody could mistake it for the original: their own colours, shapes, ornaments, icons and words'],
];
const ALL_BRIEF_KEYS = [...IMAGE_BRIEF_FIELDS, ...INSPIRED_BRIEF_FIELDS].map(([k]) => k);

/** The brief as the card shows it: the inspiration comes after their picture, and only when there is one. */
export function imageBriefFields(brief: ImageBrief): Array<{ key: string; label: string; value: string }> {
  const as = (f: Array<[string, string, string]>) => f.map(([key, label]) => ({ key, label, value: String(brief[key] ?? '') }));
  const [picture, ...rest] = as(IMAGE_BRIEF_FIELDS);
  const inspired = as(INSPIRED_BRIEF_FIELDS);
  return [picture, ...(inspired.some((f) => f.value) ? inspired : []), ...rest];
}

export interface ImageBrief extends BriefRecord {
  [field: string]: unknown;
  /** The pictures of the inspiration she looked at, inside the work. Empty when there were none to see. */
  inspiredPictures?: string[];
  /** Where "what you want to see" came from: quoted from the chat, or typed by them on the card. */
  pictureFrom?: 'chat' | 'card';
}

const store = briefStore<ImageBrief>(imagesDir, () => ALL_BRIEF_KEYS, 'gimp');
export const readImageBrief = store.read;
export const agreeImageBrief = store.agree;
/** His edits on the card. A picture typed there is theirs by definition. */
export async function saveImageBriefEdits(slug: string, fields: Record<string, string | undefined>): Promise<ImageBrief | null> {
  const was = String((await readImageBrief(slug))?.picture ?? '');
  const brief = await store.saveEdits(slug, fields);
  if (brief && String(brief.picture ?? '') !== was) { brief.pictureFrom = 'card'; await store.write(slug, brief); }
  return brief;
}

// ── Measured after every build (brief plan, GIMP G3, 19 Dec 2026) ──────────

const FORMATS = ['png', 'jpg', 'webp', 'avif', 'gif', 'ico', 'svg', 'pdf', 'psd'] as const;
/** What can hold see-through pixels. */
const CLEAR_FORMATS = new Set(['png', 'webp', 'avif', 'gif', 'ico', 'svg', 'psd']);

export interface ImageMeasures { sizes: Array<[number, number]>; formats: string[]; transparent?: boolean; /** "2048 px on the long side": any shape, that long. */ long?: number[] }

/** The brief's "Exact sizes", read: the pixel sizes, the file types, and whether the background is see-through. */
export function parseImageSizes(text: string | undefined): ImageMeasures {
  const low = String(text ?? '').toLowerCase();
  const sizes: Array<[number, number]> = [];
  for (const m of low.matchAll(/(\d{1,5})\s*(?:px\s*)?[×x*]\s*(\d{1,5})/g)) sizes.push([Number(m[1]), Number(m[2])]);
  for (const m of low.matchAll(/(\d{1,5})\s*(?:px|pixels?)?\s*square/g)) sizes.push([Number(m[1]), Number(m[1])]);
  // Icons are named by one number: "favicon-32.png", "512px".
  const square = (n: number) => { if (n >= 16 && !sizes.some(([w, h]) => w === n && h === n)) sizes.push([n, n]); };
  for (const m of low.matchAll(/[a-z][-_ ](\d{2,4})\.(?:png|jpe?g|webp|avif|gif)\b/g)) square(Number(m[1]));
  for (const m of low.matchAll(/(?<![\d×x*.]\s*)\b(\d{2,4})\s*px\b(?!\s*(?:[×x*]|square|wide|tall|high|border|line|stroke|padding|margin|radius|corner))/g)) square(Number(m[1]));
  // An icon's sizes as a list: "1024, 512, 256, 128, 64, 32 and 16 px PNG". What is inside an .ico is not a size of its own.
  for (const m of low.matchAll(/(?<![\d×x*.-]\s*)\b((?:\d{2,4}(?:\s*px)?\s*(?:,\s*and\b|,|\/|&|\+|and\b)\s*)+\d{2,4})\s*(?:px\b(?!\s*(?:border|line|stroke|padding|margin|radius|corner))|(?:square|transparent|png|webp)\b)/g)) {
    if (/\bico\b[^.;+]*$/.test(low.slice(0, m.index))) continue;
    for (const n of m[1].matchAll(/\d{2,4}/g)) square(Number(n[0]));
  }
  const long = [...low.matchAll(/(\d{2,5})\s*(?:px|pixels?)?\s*(?:on|along|at)\s+(?:the|its|their)\s+(?:long(?:er|est)?|wid(?:er|est))\s+(?:side|edge)/g)].map((m) => Number(m[1]));
  for (const n of long) { const at = sizes.findIndex(([w, h]) => w === n && h === n); if (at >= 0) sizes.splice(at, 1); }
  const formats = FORMATS.filter((t) => new RegExp(`\\b${t === 'jpg' ? 'jpe?g' : t}\\b`).test(low));
  // "Opaque artwork, transparent background" asks for see-through: "opaque" there is the
  // drawing. Read as solid, it failed eight right files, twice (26 Dec 2026).
  const wish = low.replace(/\b(?:no|not|never|without)\s+(?:an?\s+|any\s+)?(?:solid|opaque|filled)\b(?:\s+back(?:ground|drop))?/g, ' transparent ');
  const solid = /\b(?:no|not|without)\s+(?:any\s+)?(?:transparen|see-through|alpha)|\b(?:opaque|solid)\s+(?:\S+\s+)?back(?:ground|drop)|back(?:ground|drop)\s+(?:is\s+)?(?:opaque|solid)/.test(wish);
  const clear = /transparen|see-through|alpha/.test(wish);
  const transparent = solid ? false : clear ? (/\bopaque\b/.test(wish) && formats.some((t) => !CLEAR_FORMATS.has(t)) ? undefined : true)
    : /\bopaque\b/.test(wish) ? false : undefined;
  return { sizes, formats, ...(transparent === undefined ? {} : { transparent }), ...(long.length ? { long } : {}) };
}

/** Why "Exact sizes" cannot be measured, said plainly; null when it can. */
export function imageSizesProblem(text: string): string | null {
  const m = parseImageSizes(text);
  if (m.formats.length && (m.sizes.length || m.long || m.formats.every((f) => f === 'svg' || f === 'pdf'))) return null;
  return `"Exact sizes" cannot be measured as written: it needs ${m.sizes.length || m.long ? '' : 'the pixel sizes (e.g. 64×64)'}${!m.sizes.length && !m.long && !m.formats.length ? ' and ' : ''}${m.formats.length ? '' : 'the file type (PNG, JPG, WebP, SVG …)'}. Write it like "64×64 and 128×128 PNG, transparent".`;
}

/** A finished file as GIMP measured it after the run. */
export interface FinalFacts { file: string; type: string; w?: number; h?: number; sizes?: Array<[number, number]>; sheet?: boolean; alpha?: boolean; clear_corners?: number; error?: string;
  /** Part of a UI set: its size is said at 1x. `packed` is the set's one sheet, whose size is whatever fits. */
  ui?: boolean; packed?: boolean;
  /** A whole screen: how many times real size it is drawn. */
  scale?: number }

/** What she is told after a build: each new final against the brief's exact sizes. Empty when there is nothing to measure. */
export function imageSizesReport(brief: ImageBrief | null | undefined, facts: FinalFacts[] | undefined): string {
  if (!brief || !facts?.length) return '';
  const setFacts = facts.filter((f) => f.ui);
  facts = facts.filter((f) => !f.ui);
  const want = parseImageSizes(brief.sizes as string | undefined);
  if (!want.sizes.length && !want.long && !want.formats.length && want.transparent === undefined) return '';
  const said = (w: number, h: number) => `${w}×${h}`;
  let missed = 0;
  // An icon's set carries every size on purpose: its extra sizes and its .ico are not
  // misses, but a size the brief asks for and the set lacks is.
  const families = new Map<string, Set<number>>();
  for (const f of facts) {
    const s = iconSizeOf(f.file);
    if (s?.size && f.w === s.size && f.h === s.size) families.set(s.base, (families.get(s.base) ?? new Set()).add(s.size));
  }
  const setOf = (file: string) => { const s = iconSizeOf(file); const got = s && families.get(s.base); return got && got.size >= 3 ? got : null; };
  // A logo set is thirty files of a few shapes: one line when they are right. Its SVGs
  // fit any size, so only a long side the brief names is held against its PNGs.
  const logos = new Set(logoSetsIn(facts.map((f) => f.file)));
  const inLogo = (file: string) => { const p = logoPieceOf(file); return !!p && logos.has(p.set); };
  const rightLogos = new Map<string, number>();
  // A control's states are a dozen files of one size: one line when they are right.
  const controls = new Set(uiControlsIn(facts.map((f) => f.file)));
  const rightStates = new Map<string, { n: number; good: string }>();
  const lines = facts.flatMap((f) => {
    if (f.error) return `${f.file}: could not be measured (${f.error}).`;
    const bad: string[] = []; const good: string[] = [];
    const inSet = setOf(f.file);
    if (inSet && f.type === 'ico') good.push('ICO, for Windows');
    else if (want.formats.length) (want.formats.includes(f.type) ? good : bad).push(want.formats.includes(f.type) ? f.type.toUpperCase() : `it is ${f.type.toUpperCase()}, the brief says ${want.formats.map((t) => t.toUpperCase()).join(' or ')}`);
    const sizes = f.sizes ?? (f.w && f.h ? [[f.w, f.h] as [number, number]] : []);
    if ((want.sizes.length || want.long) && sizes.length && f.type !== 'ico') {
      const ok = !!inSet || (inLogo(f.file) && !want.long) || sizes.every(([w, h]) => want.long?.includes(Math.max(w, h)) || want.sizes.some(([a, b]) => (a === w && b === h) || (!!f.scale && a * f.scale === w && b * f.scale === h)));
      const what = `${f.sheet ? 'each cell ' : ''}${sizes.map(([w, h]) => said(w, h)).join(', ')}${f.scale && f.scale > 1 ? ` (${said(sizes[0][0] / f.scale, sizes[0][1] / f.scale)} at ${f.scale}x)` : ''}`;
      (ok ? good : bad).push(ok ? what : `${what}, the brief says ${[...want.sizes.map(([w, h]) => said(w, h)), ...(want.long ?? []).map((n) => `${n} px on the long side`)].join(' or ')}`);
    }
    if (want.transparent === true) {
      if (!CLEAR_FORMATS.has(f.type)) bad.push(`${f.type.toUpperCase()} cannot be see-through, and the brief asks for a transparent background`);
      else if (f.alpha === false) bad.push('it has no transparency at all, and the brief asks for it');
      else if (f.clear_corners !== undefined && f.clear_corners === 0) bad.push('its corners are solid, so the background is not see-through as the brief asks');
      else if (f.clear_corners !== undefined) good.push('see-through background');
    } else if (want.transparent === false && f.clear_corners) bad.push(`${f.clear_corners} of its corners are see-through, and the brief asks for a solid background`);
    if (bad.length) missed++;
    else if (inLogo(f.file)) { const s = logoPieceOf(f.file)!.set; rightLogos.set(s, (rightLogos.get(s) ?? 0) + 1); return []; }
    const ui = bad.length ? null : uiStateOf(f.file);
    if (ui && controls.has(ui.control)) { rightStates.set(ui.control, { n: (rightStates.get(ui.control)?.n ?? 0) + 1, good: good.join(', ') }); return []; }
    return `${f.file}: ${bad.length ? `MISSES — ${bad.join('; ')}${good.length ? ` (right: ${good.join(', ')})` : ''}` : `right — ${good.join(', ') || 'nothing to measure'}`}.`;
  });
  for (const [control, { n, good }] of rightStates) lines.unshift(`${control}: ${n} state files, all right${good ? ` — ${good}` : ''}.`);
  for (const [set, n] of rightLogos) lines.unshift(`${set}: the logo set, ${n} files, all right.`);
  // A UI set is every piece, state and scale: one line a piece. Its pictures carry clear
  // space for a focus ring or a glow, so a size unlike the brief's is said, not called a miss.
  const pieces = new Map<string, FinalFacts[]>();
  for (const f of setFacts) {
    const drawn = /^(.*?)(?:-blank)?\.svg$/i.exec(f.file)?.[1];
    const base = uiStateOf(f.file)?.control ?? drawn ?? uiScaleOf(f.file).base;
    pieces.set(base, [...(pieces.get(base) ?? []), f]);
  }
  for (const [base, got] of pieces) {
    const broken = got.filter((f) => f.error);
    const solid = want.transparent === true && got.some((f) => f.alpha === false);
    if (broken.length || solid) { missed++; lines.push(`${base}: MISSES — ${broken.length ? `${broken.map((f) => f.file).join(', ')} could not be measured (${broken[0].error})` : 'it has no transparency at all, and the brief asks for it'}.`); continue; }
    const one = got.find((f) => f.w && f.h && f.type === 'png');
    const named = one && want.sizes.some(([a, b]) => a === one.w && b === one.h);
    lines.push(got.some((f) => f.packed) ? `${base}: the packed sheet, ${got.length === 1 ? 'one scale' : `${got.length} scales`}.`
      : `${base}: ${got.length} files${one ? `, the picture is ${said(one.w!, one.h!)} at real size${want.sizes.length && !named ? ' *' : ''}` : ''}.`);
  }
  if (lines.some((l) => l.endsWith(' *.'))) lines.push('* These sizes take in the clear space round the piece, so check the piece itself against the brief.');
  const made = (w: number, h: number) => facts.some((f) => f.w === w && f.h === h);
  for (const [base, got] of families) {
    if (got.size < 3 || logos.size) continue; // beside a logo set, a size it lacks is the logo's: said below
    const lacks = want.sizes.filter(([w, h]) => w === h && !got.has(w) && !made(w, h)).map(([w]) => w);
    if (lacks.length) { missed++; lines.push(`${base}: MISSES — the brief also asks for ${lacks.map((n) => said(n, n)).join(', ')}, and this set has none. Give ava_icon_set those sizes too.`); }
  }
  if (logos.size) {
    const lacks = want.sizes.filter(([w, h]) => !made(w, h));
    if (lacks.length) { missed++; lines.push(`The brief also asks for ${lacks.map(([w, h]) => said(w, h)).join(', ')}, and the logo set has none that size: make it with ava_final(image, "name.png", size=(w, h)), or say why the SVG covers it.`); }
  }
  return `MEASURED AGAINST THE AGREED BRIEF'S EXACT SIZES (core does this for every new final):\n${lines.map((l) => `- ${l}`).join('\n')}` +
    (missed ? '\nFIX THE MISSES BEFORE YOU SHOW THEM: make the final again at the agreed size, type or background; it is measured again. If the brief is what is wrong, say so plainly and why, and propose the change.' : '');
}

export const formatImageBrief = (b: ImageBrief) =>
  imageBriefFields(b).map(({ key, label, value }) => key === 'picture'
    ? `What they want to see (THEIR words, what everything serves): ${value || 'not given yet — ask them, in their own words, before the next step'}`
    : key === 'inspired_by' ? `Inspired by (THEIR words; take these things and nothing else from it): ${value || '—'}`
    : `${label}: ${value || '—'}`).join('\n');

export interface ImageOption { label: string; file: string; note?: string }
export interface ImageOptions {
  question: string;
  options: ImageOption[];
  status: 'waiting' | 'picked';
  picked?: number;
  proposedAt: string;
}

export interface ImageWorkSummary {
  slug: string; name: string; brief: ImageBrief | null; built: boolean; updatedAt: string;
  /** Versions waiting on the stage for them to choose between. */
  options: ImageOptions | null;
  /** Their own art, in references/, for her to test against. */
  references: string[];
  /** Pictures Ava found, in references/found/, with their credits (plan G2). */
  found: FoundPicture[];
  /** The finished files. Everything else in the folder is working material. */
  finals: string[];
  /** Every step so far, oldest first, so they can look back and return to one. */
  history: ImageStep[];
  /** The separate designs in this work, leaving out her tests, by image name. */
  versions: string[];
  /** The one they chose as the main design. */
  main: string | null;
}

/** One step of the work, saved so they can return to it. */
export interface ImageStep { number: number; label: string; at: string; preview: string | null }

const IMAGE_FILE = /\.(png|jpe?g|webp)$/i;
/** What can be a final (13 Dec 2026: SVG and PDF too; 14 Dec: GIF, ICO, PSD,
 *  AVIF) and what can be shown as an option to pick by eye (a PDF or PSD can't). */
const FINAL_FILE = /\.(png|jpe?g|webp|svg|pdf|gif|ico|psd|avif)$/i;
const OPTION_FILE = /\.(png|jpe?g|webp|svg|gif|ico|avif)$/i;
const MAX_ART_BYTES = 50 * 1024 * 1024;

/** A work makes dozens of tests and comparisons on the way to a few finished
 *  files. This list is what counts as the work, wherever it is offered. */
export async function readImageFinals(slug: string): Promise<string[]> {
  try {
    const parsed = JSON.parse(await readFile(join(imagesDir(), slug, 'finals.json'), 'utf-8'));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((f): f is string => typeof f === 'string' && existsSync(join(imagesDir(), slug, f)));
  } catch { return []; }
}

/** The UI sets finished in a work, by name (ui-sets.json, written by ava_ui_set). */
export async function readUiSets(slug: string): Promise<Record<string, { use: string; pieces: string[] }>> {
  try {
    const parsed = JSON.parse(await readFile(join(imagesDir(), slug, 'ui-sets.json'), 'utf-8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

const writeFinals = (slug: string, files: string[]) =>
  writeFile(join(imagesDir(), slug, 'finals.json'), JSON.stringify(files, null, 2), 'utf-8');

/** Their click on the stage: this file isn't final after all. */
export async function removeImageFinal(slug: string, file: string | string[]): Promise<void> {
  if (modelSlug(slug) !== slug) return;
  const finals = await readImageFinals(slug);
  // An icon's sizes are one tile, so one click takes them all off.
  const off = [file].flat().filter((f) => finals.includes(f));
  if (!off.length) return;
  await writeFinals(slug, finals.filter((f) => !off.includes(f)));
  const dir = join(imagesDir(), slug);
  await beforeChange(dir, 'gimp');
  for (const f of off) await appendMaking(dir, { event: 'final_removed', by: 'person', tool: 'gimp', file: f });
}

/** Who did something that more than one hand can do: her tool, or their button. */
export type Actor = { by: 'ava'; ai: MakingAi | null; ask: string | null } | { by: 'person' };
const PERSON: Actor = { by: 'person' };

export async function readImageOptions(slug: string): Promise<ImageOptions | null> {
  try { return JSON.parse(await readFile(join(imagesDir(), slug, 'options.json'), 'utf-8')) as ImageOptions; }
  catch { return null; }
}

/** Their click on the stage. Only they choose: her tool can only ask. */
export async function pickImageOption(slug: string, index: number): Promise<ImageOption | null> {
  if (modelSlug(slug) !== slug) return null;
  const current = await readImageOptions(slug);
  const option = current?.status === 'waiting' ? current.options[index] : undefined;
  if (!current || !option) return null;
  await writeFile(join(imagesDir(), slug, 'options.json'), JSON.stringify({ ...current, status: 'picked', picked: index }, null, 2), 'utf-8');
  const dir = join(imagesDir(), slug);
  await beforeChange(dir, 'gimp');
  await appendMaking(dir, { event: 'option_picked', by: 'person', tool: 'gimp', question: current.question, label: option.label, file: option.file });
  return option;
}

async function listImageReferences(slug: string): Promise<string[]> {
  return (await readdir(join(imagesDir(), slug, 'references')).catch(() => [] as string[])).filter((f) => IMAGE_FILE.test(f)).sort();
}

/** A file they picked themselves in the Add your art dialog, copied into the
 *  work so her scripts can reach it. Her own tools have no way to do this. */
export async function addImageReference(slug: string, source: string): Promise<{ ok: true; file: string } | { ok: false; error: string }> {
  if (modelSlug(slug) !== slug || !existsSync(join(imagesDir(), slug))) return { ok: false, error: 'That work could not be found.' };
  if (!IMAGE_FILE.test(source)) return { ok: false, error: 'Use a PNG, JPEG or WebP image.' };
  const size = (await stat(source).catch(() => null))?.size;
  if (size === undefined) return { ok: false, error: 'That file could not be read.' };
  if (size > MAX_ART_BYTES) return { ok: false, error: 'That image is over 50 MB.' };
  const dir = join(imagesDir(), slug, 'references');
  await mkdir(dir, { recursive: true });
  const base = (basename(source).replace(/[^\w.-]+/g, '-').replace(/^[.-]+/, '')) || 'art.png';
  await copyFile(source, join(dir, base));
  const work = join(imagesDir(), slug);
  await beforeChange(work, 'gimp');
  await appendMaking(work, { event: 'brought_in', by: 'person', tool: 'gimp', file: `references/${base}`, original: basename(source), ...(await libraryOrigin(source)) });
  return { ok: true, file: `references/${base}` };
}

// ── History ──────────────────────────────────────────────────────────────────
// Each step saves over the same .xcf, so without this "I preferred it before"
// means redoing it by hand. After every run the images and preview are copied to
// history/<number>/. Going back copies them home and counts as a step itself, so
// nothing later is lost and they can go forward again. Exports and finals are
// separate files and stay as they are. Since 14 Dec 2026 a step also keeps each
// design's picture, which design was the main one, and the options on the stage
// (state.json), so going back shows the work as it really was then; older steps
// without it leave those as they are now.

const HISTORY_KEEP = 20;
const historyFile = (slug: string) => join(imagesDir(), slug, 'history.json');
const stepFolder = (slug: string, number: number) => join(imagesDir(), slug, 'history', String(number));

export async function readImageHistory(slug: string): Promise<ImageStep[]> {
  try {
    const parsed = JSON.parse(await readFile(historyFile(slug), 'utf-8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

const imagesIn = async (dir: string) =>
  (await readdir(dir, { withFileTypes: true }).catch(() => [])).filter((e) => e.isFile() && e.name.endsWith('.xcf')).map((e) => e.name);

export async function recordImageStep(slug: string, label: string): Promise<ImageStep | null> {
  const dir = join(imagesDir(), slug);
  const images = await imagesIn(dir);
  if (images.length === 0) return null;
  const steps = await readImageHistory(slug);
  const number = (steps.at(-1)?.number ?? 0) + 1;
  const folder = stepFolder(slug, number);
  await mkdir(folder, { recursive: true });
  for (const file of images) {
    await copyFile(join(dir, file), join(folder, file));
    const png = file.slice(0, -4) + '.png';
    if (existsSync(join(dir, png))) await copyFile(join(dir, png), join(folder, png));
  }
  const hasPreview = existsSync(join(dir, 'preview.png'));
  if (hasPreview) await copyFile(join(dir, 'preview.png'), join(folder, 'preview.png'));
  const state: StepState = { main: await readImageMain(slug), options: await readImageOptions(slug) };
  await writeFile(join(folder, 'state.json'), JSON.stringify(state, null, 2), 'utf-8');
  const step: ImageStep = {
    number, label: label.trim().slice(0, 80) || `Step ${number}`, at: new Date().toISOString(),
    preview: hasPreview ? `history/${number}/preview.png` : null,
  };
  steps.push(step);
  while (steps.length > HISTORY_KEEP) {
    const oldest = steps.shift()!;
    await rm(stepFolder(slug, oldest.number), { recursive: true, force: true });
  }
  await writeFile(historyFile(slug), JSON.stringify(steps, null, 2), 'utf-8');
  return step;
}

interface StepState { main: string | null; options: ImageOptions | null }

async function readStepState(folder: string): Promise<StepState | null> {
  try {
    const s = JSON.parse(await readFile(join(folder, 'state.json'), 'utf-8')) as StepState;
    return s && typeof s === 'object' ? { main: typeof s.main === 'string' ? s.main : null, options: s.options ?? null } : null;
  } catch { return null; }
}

/** Put the work back as it was at a step. Null if there is no such step. */
export async function restoreImageStep(slug: string, number: number, who: Actor = PERSON): Promise<ImageStep | null> {
  const step = (await readImageHistory(slug)).find((s) => s.number === number);
  if (!step) return null;
  const dir = join(imagesDir(), slug);
  const folder = stepFolder(slug, number);
  const saved = await imagesIn(folder);
  if (saved.length === 0) return null;
  await beforeChange(dir, 'gimp');
  const state = await readStepState(folder);
  for (const file of await imagesIn(dir)) {
    if (saved.includes(file)) continue;
    await rm(join(dir, file), { force: true });
    // A design that did not exist then goes from the stage too (its picture),
    // when the step knows what was there.
    if (state) await rm(join(dir, file.slice(0, -4) + '.png'), { force: true });
  }
  for (const file of saved) {
    await copyFile(join(folder, file), join(dir, file));
    const png = file.slice(0, -4) + '.png';
    if (existsSync(join(folder, png))) await copyFile(join(folder, png), join(dir, png));
  }
  if (existsSync(join(folder, 'preview.png'))) await copyFile(join(folder, 'preview.png'), join(dir, 'preview.png'));
  if (state) {
    if (state.main) await writeFile(mainFile(slug), JSON.stringify(state.main), 'utf-8');
    else await rm(mainFile(slug), { force: true });
    // Options come back only if every picture in them still exists.
    const options = state.options?.options.every((o) => existsSync(join(dir, o.file))) ? state.options : null;
    if (options) await writeFile(join(dir, 'options.json'), JSON.stringify(options, null, 2), 'utf-8');
    else await rm(join(dir, 'options.json'), { force: true });
  }
  await recordImageStep(slug, `Back to step ${number}`);
  await appendMaking(dir, { ...who, event: 'restored', tool: 'gimp', step: number, label: step.label, sources: await sourcesNow(dir, 'gimp') });
  return step;
}

// ── Versions ─────────────────────────────────────────────────────────────────
// When she makes several designs, what happens to each is theirs to decide, by
// clicking the design itself: on a sheet of unlabelled pictures, "the one on the
// right" meant a different file to her than it did to them, and the wrong one
// went into the kit.

const TEST_IMAGE = /^(test|compare|comparison|thumb|proof|tmp|temp|scratch|draft|check|trial)([-_ ]|$)/i;
const mainFile = (slug: string) => join(imagesDir(), slug, 'main.json');

export async function listImageVersions(slug: string): Promise<string[]> {
  const dir = join(imagesDir(), slug);
  return (await imagesIn(dir)).map((f) => f.slice(0, -4)).filter((n) => !TEST_IMAGE.test(n) && existsSync(join(dir, `${n}.png`))).sort();
}

export async function readImageMain(slug: string): Promise<string | null> {
  try {
    const name = JSON.parse(await readFile(mainFile(slug), 'utf-8'));
    return typeof name === 'string' && (await listImageVersions(slug)).includes(name) ? name : null;
  } catch { return null; }
}

/** Their choice of main design. It goes on the stage and stays there. */
export async function chooseImageMain(slug: string, name: string): Promise<boolean> {
  if (!(await listImageVersions(slug)).includes(name)) return false;
  const dir = join(imagesDir(), slug);
  await writeFile(mainFile(slug), JSON.stringify(name), 'utf-8');
  await beforeChange(dir, 'gimp');
  await appendMaking(dir, { event: 'main_chosen', by: 'person', tool: 'gimp', name });
  if (!(await readImageFinals(slug)).length) await copyFile(join(dir, `${name}.png`), join(dir, 'preview.png'));
  return true;
}

/**
 * Keep a design for later: it becomes its own piece of work, with the same brief,
 * so it shows in the Library and can be opened and carried on with. It leaves
 * this work, so what is left here is what they're deciding between.
 */
export async function keepImageVersion(slug: string, name: string): Promise<string | null> {
  if (!(await listImageVersions(slug)).includes(name)) return null;
  const title = name.replace(/[-_]+/g, ' ').trim();
  let kept = title;
  for (let n = 2; existsSync(join(imagesDir(), modelSlug(kept))); n++) kept = `${title} ${n}`;
  const to = modelSlug(kept);
  const from = join(imagesDir(), slug);
  const dir = join(imagesDir(), to);
  await beforeChange(from, 'gimp');
  await mkdir(dir, { recursive: true });
  // The kept design was made the same way as the work it leaves, up to here.
  if (existsSync(join(from, 'making.jsonl'))) await copyFile(join(from, 'making.jsonl'), join(dir, 'making.jsonl'));
  await copyFile(join(from, `${name}.xcf`), join(dir, `${name}.xcf`));
  await copyFile(join(from, `${name}.png`), join(dir, `${name}.png`));
  await copyFile(join(from, `${name}.png`), join(dir, 'preview.png'));
  await writeFile(join(dir, 'finals.json'), JSON.stringify([`${name}.png`]), 'utf-8');
  const brief = await readImageBrief(slug);
  if (brief) await store.write(to, { ...brief, name: kept });
  await upsertLibraryEntry({ slug: to, name: kept, files: [`${name}.xcf`, `${name}.png`, 'preview.png'], gimpVersion: (await findGimp().catch(() => null))?.version ?? '', imageCount: 1 });
  await removeVersionFiles(slug, name);
  await appendMaking(dir, {
    event: 'copied_from', by: 'person', tool: 'gimp', from: (await readImageBrief(slug))?.name ?? slug, version: name,
    note: 'Kept as its own work. The lines above belong to the work it came from.', sources: await sourcesNow(dir, 'gimp'),
  });
  await appendMaking(from, { event: 'version_kept', by: 'person', tool: 'gimp', name, to: kept, sources: await sourcesNow(from, 'gimp') });
  return kept;
}

export async function deleteImageVersion(slug: string, name: string): Promise<boolean> {
  if (!(await listImageVersions(slug)).includes(name)) return false;
  const dir = join(imagesDir(), slug);
  await beforeChange(dir, 'gimp');
  await removeVersionFiles(slug, name);
  await appendMaking(dir, { event: 'version_deleted', by: 'person', tool: 'gimp', name, sources: await sourcesNow(dir, 'gimp') });
  return true;
}

async function removeVersionFiles(slug: string, name: string): Promise<void> {
  const dir = join(imagesDir(), slug);
  const wasMain = (await readImageMain(slug)) === name;
  await rm(join(dir, `${name}.xcf`), { force: true });
  await rm(join(dir, `${name}.png`), { force: true });
  if (wasMain) await rm(mainFile(slug), { force: true });
}

/** Every piece of work — including one with a brief and nothing made yet. */
export async function listImageWork(): Promise<ImageWorkSummary[]> {
  const out: ImageWorkSummary[] = [];
  for (const e of await readdir(imagesDir(), { withFileTypes: true }).catch(() => [])) {
    if (!e.isDirectory()) continue;
    const dir = join(imagesDir(), e.name);
    const brief = await readImageBrief(e.name);
    const preview = join(dir, 'preview.png');
    const built = existsSync(preview);
    const mtime = (await stat(built ? preview : dir).catch(() => null))?.mtime ?? new Date(0);
    const briefTime = brief?.agreedAt || brief?.proposedAt;
    const updatedAt = briefTime && new Date(briefTime) > mtime ? briefTime : mtime.toISOString();
    const options = await readImageOptions(e.name);
    out.push({
      slug: e.name, name: brief?.name || e.name, brief, built, updatedAt,
      options: options?.status === 'waiting' ? options : null,
      references: await listImageReferences(e.name),
      found: await readFoundPictures(e.name, 'gimp'),
      finals: await readImageFinals(e.name),
      history: await readImageHistory(e.name),
      versions: await listImageVersions(e.name),
      main: await readImageMain(e.name),
    });
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export class DesignProposeImageBriefTool implements Tool {
  readonly name = 'design_propose_image_brief';
  readonly description =
    'Propose the brief for an image or a set in GIMP, built around what THEY want to see, in their own words, for them to question and agree BEFORE anything is made.';
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_propose_image_brief',
    description:
      'Put the BRIEF for an image or set on the card in the room, before anything is made. FIRST THEIR PICTURE: what they want to see, in their own words. ' +
      'Until they have told you, do not call this: ask them, in one or two plain questions (how it looks, how it should feel, what matters most about it), and wait for their answer. ' +
      '"picture" is quoted word for word from what they said and is checked against it; it is refused if it is yours. ' +
      'If they named something to take after, a style as much as an app or a game, fill inspired_by, style_reading, made_yours and inspired_pictures too. ' +
      'Then research, and propose YOUR point of view on every other field with your reasoning, all of it serving their picture — never hand the technical questions back to them. ' +
      'They question it, may edit it on the card, and agree it there; design_build_image will not run until they have. Call again with the full brief when the discussion changes it; a changed brief has to be agreed again. You cannot agree it yourself.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The name of the work, e.g. "Stat Icons". The same name is used for design_build_image.' },
        ...Object.fromEntries(IMAGE_BRIEF_FIELDS.map(([k, label, hint]) => [k, { type: 'string', description: `${label} — ${hint}.` }])),
        ...Object.fromEntries(INSPIRED_BRIEF_FIELDS.map(([k, label, hint]) => [k, { type: 'string', description: `${label} — ${hint}.` }])),
        inspired_pictures: { type: 'array', items: { type: 'string' }, description: 'With inspired_by: the pictures of it you LOOKED at, e.g. ["references/their-screenshot.png", "references/found/02-menu.jpg"]. Your finished work is put beside them. An empty list only when there is nothing to see and they said to go on without one; the card then says you worked from their description.' },
        reasoning: { type: 'string', description: 'Why this brief: what you found, what you weighed and rejected. This is the part they learn from.' },
      },
      required: ['name', ...IMAGE_BRIEF_FIELDS.map(([k]) => k), 'reasoning'],
    },
  };

  async execute(args: Record<string, unknown>, context?: ToolExecutionContext): Promise<ToolResult> {
    const str = (k: string) => (typeof args[k] === 'string' ? (args[k] as string).trim() : '');
    const name = str('name');
    const slug = modelSlug(name);
    if (!slug) return { success: false, output: 'Missing `name` — the name of the work.' };
    // Theirs first, and enforced: no brief is proposed on a picture they never gave.
    const picture = str('picture');
    const theirs = picture ? quotesThem(picture, context) : false;
    if (!picture || theirs === false) {
      return {
        success: false,
        output: notTheirWords(picture, context, 'how it looks, how it should feel, what matters most about it'),
      };
    }
    const missing = IMAGE_BRIEF_FIELDS.filter(([k]) => !str(k)).map(([, label]) => label);
    if (!str('reasoning')) missing.push('your reasoning');
    if (missing.length) return { success: false, output: `The brief is missing: ${missing.join(', ')}. A hole here is filled by guesswork when it is made.` };
    const unmeasurable = imageSizesProblem(str('sizes'));
    if (unmeasurable) return { success: false, output: `Nothing is proposed: ${unmeasurable}` };

    const before = await readImageBrief(slug);
    const inspired = await this.inspiration(slug, args, before, context);
    if ('refuse' in inspired) return { success: false, output: `Nothing is proposed: ${inspired.refuse}` };

    if (context?.sharedState) openWork.set(context.sharedState as object, name);
    const wasAgreed = before?.status === 'agreed';
    await store.propose(slug, {
      name,
      ...Object.fromEntries(IMAGE_BRIEF_FIELDS.map(([k]) => [k, str(k)])),
      ...inspired,
      pictureFrom: 'chat',
      reasoning: str('reasoning'),
      status: 'proposed',
      proposedAt: new Date().toISOString(),
    } as ImageBrief, context);
    return {
      success: true,
      output: `Brief for "${name}" is on the card${wasAgreed ? ' — it changed, so it needs agreeing again before the next step' : ''}. Talk them through your reasoning and how it serves what they described, change it where they have a point. Every finished file is measured against "Exact sizes", and a miss comes back to you. They agree it on the card; nothing is made until they do.`,
      metadata: { work: slug },
    };
  }

  /** What they want it to take after: their words, what she saw, and what makes it theirs. */
  private async inspiration(slug: string, args: Record<string, unknown>, before: ImageBrief | null, context?: ToolExecutionContext): Promise<{ refuse: string } | Record<string, unknown>> {
    const [by, reading, yours] = INSPIRED_BRIEF_FIELDS.map(([k]) => (typeof args[k] === 'string' ? (args[k] as string).trim() : ''));
    if (/^none\.?$/i.test(by)) return {};
    if (!by && !reading && !yours) {
      return before?.inspired_by
        ? { refuse: `the last brief takes after something they named ("${String(before.inspired_by).slice(0, 200)}"), and this one drops it. Send inspired_by, style_reading, made_yours and inspired_pictures again, or inspired_by="none" if they no longer want it.` }
        : {};
    }
    // What they typed on the card is theirs too.
    if (!by || (by !== before?.inspired_by && quotesThem(by, context) === false)) {
      return { refuse: 'what they like in it has to be THEIR words, quoted word for word from this chat. Ask them, in one plain question, what they like about it and whether there is anything they don\'t want from it, then wait. If they aren\'t sure, name two or three things that stand out in it and let them choose, then quote their answer.' };
    }
    if (!reading || !yours) return { refuse: `${!reading ? 'say how the parts they like are done (style_reading)' : 'say what makes this one theirs (made_yours)'}, so they can agree it before anything is drawn.` };
    if (!Array.isArray(args.inspired_pictures)) return { refuse: 'you have to have SEEN what they named. Look for it (design_find_references), or ask them to add a screenshot with Add your art, then name the pictures in inspired_pictures. Never describe it from memory.' };
    const root = resolve(imagesDir(), slug);
    const pictures = [...new Set(args.inspired_pictures.map((p) => String(p).replace(/\\/g, '/').replace(/^\.\//, '')).filter(Boolean))];
    const wrong = pictures.filter((p) => !p.startsWith('references/') || !resolve(root, p).startsWith(join(root, 'references') + sep) || !IMAGE_FILE.test(p) || !existsSync(resolve(root, p)));
    if (wrong.length) {
      const have = [...(await listImageReferences(slug)).map((f) => `references/${f}`), ...(await readFoundPictures(slug, 'gimp')).map((p) => `references/found/${p.file}`)];
      return { refuse: `there is no picture at ${wrong.join(', ')}. ${have.length ? `This work has: ${have.join(', ')}.` : 'This work has no pictures yet: look for some, or ask them for a screenshot with Add your art.'}` };
    }
    return {
      inspired_by: by, made_yours: yours, inspiredPictures: pictures,
      style_reading: pictures.length || /^From your description/.test(reading) ? reading : `From your description, not from seeing it: ${reading}`,
    };
  }
}

// ── The script check ─────────────────────────────────────────────────────────

const SCRIPT_RULES: Array<{ re: RegExp; why: string }> = [
  { re: /\bsubprocess\b|\bos\.(system|popen|exec\w*|spawn\w*|startfile|kill)\b/, why: 'it starts other programs' },
  { re: /\b(socket|urllib|requests|http\.client|ftplib|smtplib)\b/, why: 'it uses the network' },
  { re: /\b(ctypes|cffi|winreg|_winapi|msvcrt)\b|_introspection_module|GIRepository|\bgi\._gi\b/, why: 'it reaches native code or the registry' },
  { re: /\bGimp\.(file_save|quit)\b/, why: 'it saves or closes GIMP itself — the tool saves your images after your script; use ava_export for exact sizes' },
  { re: /\bexpanduser\b|Path\.home\b|\bos\.environ\b|\bgetenv\b/, why: 'it builds a path outside the work\'s folder' },
  { re: /["'](?:[A-Za-z]:[\\/]|\\\\|~[\\/]|\/(?:Users|home|etc|tmp|var|Applications|mnt|opt)\b)/, why: 'it contains an absolute path — build every path from ASSET_DIR' },
  { re: /\.\.[\\/]/, why: 'it climbs out of the folder with ".." — build every path from ASSET_DIR' },
];

export function checkGimpScript(script: string): string | null {
  for (const rule of SCRIPT_RULES) {
    const m = rule.re.exec(script);
    if (m) return `The script was not run: ${rule.why} (found "${m[0]}"). Scripts here only make the image and write inside its own folder.`;
  }
  return null;
}

// GIMP 3.2 deprecated the colour calls that change pixels for good; each has an
// editable filter instead (3.2 release notes). Not refused: she gets a note.
const DEPRECATED_COLOUR = /\.(brightness_contrast|color_balance|colorize_hsl|curves_explicit|curves_spline|desaturate|hue_saturation|levels|posterize|invert|threshold)\(/;
const DEPRECATED_AS_FILTER: Record<string, string> = {
  brightness_contrast: 'gimp:brightness-contrast', color_balance: 'gimp:color-balance', colorize_hsl: 'gimp:colorize',
  curves_explicit: 'gimp:curves', curves_spline: 'gimp:curves', desaturate: 'gimp:desaturate', hue_saturation: 'gimp:hue-saturation',
  levels: 'gimp:levels', posterize: 'gimp:posterize', invert: 'gegl:invert-gamma', threshold: 'gimp:threshold',
};

// ── What a GIMP 2 habit means in GIMP 3 ─────────────────────────────────────
// A traceback says what broke, not what to write instead. Each of these cost a
// run on the first logo (4 Nov 2026).
const API_HINTS: Array<[RegExp, string]> = [
  [/select_(ellipse|rectangle)\(\) takes exactly/, 'GIMP 3 takes separate numbers, not a tuple: image.select_ellipse(op, x, y, w, h). Easier: ava_fill(layer, dict(ellipse=(x,y,w,h)), "#hex").'],
  [/has no attribute 'select_all'/, 'Select all is Gimp.Selection.all(image), on Gimp.Selection, not on the image.'],
  [/has no attribute 'ADD_EXCLUDE'/, 'ChannelOps is only ADD, SUBTRACT, REPLACE, INTERSECT. To cut a shape out, use ava_cut(layer, shape).'],
  [/'Layer' object has no attribute 'name'/, 'Use layer.get_name() and layer.set_name("...").'],
  [/has no attribute 'width'|has no attribute 'height'/, 'Use image.get_width() and image.get_height(); the same on a layer.'],
  [/has no attribute 'layers'/, 'Use image.get_layers().'],
  [/has no attribute 'duplicate'/, 'To copy a layer: ava_copy_layer(layer, "name"). Between images: ava_copy_layer(layer, into=other).'],
  [/to wrong image/, 'A layer belongs to its image. Move one across with ava_copy_layer(layer, into=other), or derive it in place with ava_merged(image, layers, "name").'],
  [/has no attribute '(lower_layer|raise_layer|reorder_layer|lower|raise)'/, 'To change the order: ava_move(layer, to="top"), to="bottom", above=other or below=other.'],
  [/'Layer' object has no attribute 'remove'/, 'To delete a layer: ava_remove(layer).'],
  [/'Layer' object has no attribute 'get_layers'/, 'A layer has no layers of its own. image.get_layers() lists them, top first, and they are not nested unless you made a group.'],
  [/has no attribute 'children'/, "What is in a group: group.get_children()."],
  [/has no attribute 'get_children'/, 'Use image.get_layers().'],
  [/has no attribute 'get_app'|has no attribute 'get_images'|'NoneType' object has no attribute 'get_layer/, 'Each run is a brand new GIMP with nothing open. Reach saved work with ava_image("name"); print(ava_images()) lists it.'],
  [/'NoneType' object has no attribute/, 'ava_find gives None when there is no layer by that name; the report of your last run lists the real names.'],
  [/flatten an image without any visible layer|Nothing is visible in this image/, 'Every layer is hidden there. Check set_visible on your copy; at least one must be on.'],
  [/get_pixel|getv\(\)|get_components/, 'To read a colour, ava_pixel(image, x, y) gives the "#RRGGBB" you would really see. get_pixel reads one layer, in that layer\'s own coordinates and linear colour, which is rarely what you want.'],
  [/'\w*Layer' object has no attribute 'translate'/, 'Move a layer with layer.set_offsets(x, y), where x, y is its new top left corner.'],
  [/too many values to unpack/, 'Several GIMP calls also return a success flag: ok, x, y = layer.get_offsets(). To set text round a curve, ava_curved_text does the whole job.'],
  [/not enough values to unpack|tuple index out of range|list index out of range/, 'If this was curve or offset maths, there is a helper: ava_curved_text for text round a circle, ava_stem for a tapering line, ava_leaf for a leaf or petal.'],
  [/name '(ava_\w+)' is not defined/, 'There is no helper by that name. design_api_lookup(tool="gimp", query="ava") lists them all, with an example of each.'],
  [/ava_\w+\(\) (got an unexpected keyword|missing \d+ required|takes )/, 'design_api_lookup(tool="gimp", query="that helper\'s name") shows exactly what it takes, with a working example.'],
  [/instances of a subclass Color/, 'Make a colour with Gegl.Color.new("#3FE8FF").'],
  [/Unsupported|No such property|property .* not found|object has no property/i, 'That filter does not have that setting. Look up the GEGL operation\'s property names for this version; dashes in names become underscores in ava_filter.'],
];

export function gimpApiHint(error: string): string | null {
  const hit = API_HINTS.find(([re]) => re.test(error));
  return hit ? hit[1] : null;
}

// ── Library entry (one asset, one folder) ────────────────────────────────────

async function folderBytes(dir: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) total += await folderBytes(p);
    else total += (await stat(p).catch(() => ({ size: 0 }))).size;
  }
  return total;
}

async function upsertLibraryEntry(m: { slug: string; name: string; description?: string; files: string[]; gimpVersion: string; imageCount: number }): Promise<void> {
  const id = `gimp_${m.slug}`;
  const folder = join(imagesDir(), m.slug);
  const now = new Date().toISOString();
  const bytes = await folderBytes(folder);
  await putLibraryEntry(id, (existing) => ({
    ...(existing ?? {}),
    id, kind: 'gimp', designType: 'gimp',
    path: `gimp/${m.slug}/preview.png`,
    absolutePath: join(folder, 'preview.png'),
    folder: `gimp/${m.slug}`,
    absoluteFolder: folder,
    files: m.files,
    imageCount: m.imageCount,
    prompt: m.description ?? (existing?.prompt as string | undefined) ?? '',
    title: m.name,
    gimpVersion: m.gimpVersion,
    createdAt: (existing?.createdAt as string | undefined) ?? now,
    updatedAt: now,
    bytes,
  }));
}

// ── Running GIMP ─────────────────────────────────────────────────────────────

interface RunnerResult {
  ok: boolean; files: string[]; warnings: string[]; error?: string; seconds?: number;
  images: Array<{ name: string; width: number; height: number; layers: number }>;
  report?: string[]; looks?: Array<{ file: string; label: string }>; newFinals?: string[]; words?: string[]; beside?: boolean; finalFacts?: FinalFacts[];
  fonts?: Record<string, string[]>;
  /** Fonts she brought, in words they could retype, that this computer doesn't have. */
  ourFonts?: string[]; placed?: string[]; kit_logos?: string[];
  /** The run's files were put in place (the work changed). */
  committed?: boolean;
  /** Saving stopped while files were being put in place: some changed, some did not. */
  partial?: boolean;
}

function runGimp(exe: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, timeoutMs: number, signal?: AbortSignal):
  Promise<{ out: string; timedOut: boolean; aborted: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(exe, args, { cwd, env, windowsHide: true });
    let out = '', timedOut = false, aborted = false;
    const take = (d: Buffer) => { if (out.length < MAX_OUTPUT) out += d; };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
    const onAbort = () => { aborted = true; child.kill(); };
    signal?.addEventListener('abort', onAbort, { once: true });
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve({ out, timedOut, aborted });
    };
    child.on('close', done);
    child.on('error', (err) => { out += String(err); done(); });
  });
}

/** Her own print() lines, without GIMP's start-up chatter. */
export function scriptOutput(out: string): string {
  const noise = /^(INFO:|GIMP-Message|GIMP-Warning|A new version|It is recommended|batch command|Welcome to GIMP|@@AVA_RESULT@@|Procedure 'python-fu-eval' returned|Stopping at failing batch command|\s*$|\(.*:\d+\): )/;
  // GIMP says this every time the batch Python ends, on a good run too. It is
  // not a crash, and reading it as one sent her after problems that weren't
  // there. A real crash names another plug-in, and that line stays.
  const ending = /gimp_wire_read\(\): unexpected EOF|Plug-in crashed: "python-eval|python-eval\.py\)\s*$|The dying plug-in may have messed up|GeglBuffer|EEEEeEeek/;
  return out.split(/\r?\n/).filter((l) => !noise.test(l) && !ending.test(l)).slice(-30).join('\n').slice(-3000);
}

// ── design_build_image ───────────────────────────────────────────────────────

/** A script refused only for its work's name or brief, kept so it is never written twice. */
const heldScripts = new WeakMap<object, string>();
/** The work she last built or briefed in this chat: a script sent without a name is for that one. */
const openWork = new WeakMap<object, string>();

export class DesignBuildImageTool implements Tool {
  readonly name = 'design_build_image';
  readonly description =
    'Make or change an image or a set in GIMP with no window: run your Python on it, save the layered source, export it and see a preview. Free — GIMP runs on their own computer.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_build_image',
    description:
      'NEEDS AN AGREED BRIEF: until they agree one for this work, the run is refused, so do not write a script before then; propose it with design_propose_image_brief. ' +
      'Run YOUR GIMP 3 Python on a piece of work and get back a preview image. Gimp, Gegl, Gio and ASSET_DIR are predefined, plus these helpers: ' +
      'ava_image(name, width, height) opens that image — its saved .xcf, INCLUDING anything the person changed by hand in GIMP — or makes a new transparent one the first time. A SET is several names in the same work. ' +
      'ava_layer(image, name, fill="#hex", mode="multiply", opacity=60) adds a layer; ava_mode(layer, "screen", opacity=80) changes how any layer or group blends (normal, multiply, screen, overlay, soft light, hard light, add, darken, lighten, difference, dodge, burn, colour, hue, saturation, luminosity; "pass through" for groups). ava_place(image, path, name) brings a file in as a layer (a Blender render, a generated reference; path relative to ASSET_DIR). ' +
      'EFFECTS STAY EDITABLE: ava_filter(layer, "gegl:dropshadow", x=0.0, y=6.0, radius=14.0, name="Shadow") puts a live, named effect on the layer, saved in the .xcf; the person can change it in GIMP. ' +
      'Next run, ava_effect(ava_find(img, "Logo"), "Shadow", radius=6.0) changes only that setting, ava_effect_off / ava_effect_on / ava_effect_remove(layer, "Shadow") switch or remove it, ava_effects(layer) lists them. apply=True bakes an effect in, only when a next step needs those pixels. ' +
      'COLOUR changes are effects too, so they stay editable: gimp:hue-saturation, gimp:levels, gimp:curves, gimp:brightness-contrast, gimp:colorize, gimp:color-balance, gimp:desaturate. Never the old layer.hue_saturation()/levels()/desaturate() calls: GIMP 3.2 deprecated them and they bake in. design_api_lookup("filters") lists every effect. ava_export(image, "name-64.png", size=(64, 64)) writes an exact size into exports/. FILE TYPES: .png, .jpg, .webp and .avif (quality=0-100 or lossless=True), .gif (one frame; transparency is on or off), .ico (several sizes in one file: sizes=(16, 32, 48, 256)), .psd (layered for Photoshop users; text becomes pixels and effects are baked in there), .svg and .pdf. ' +
      'GAME WORK: ava_pixel_art(image, palette=16 or "kit" or ["#hex", ...], dither=False) makes an image pixel art for good, saved in the .xcf: hard edges for fills, strokes and text, whole-pixel scaling on export (use whole multiples, e.g. 16 to 64), and every export, final and look held to the palette while the .xcf keeps full colour; vector shapes are refused there. ava_sheet(frames, "walk.png", cols=4, padding=1, cell=(w, h), final=False) packs frames into one sprite sheet plus a .json map beside it (the TexturePacker hash layout Phaser, PixiJS, Godot and Unity importers read); frames are image names, images or files in order, or ONE image whose visible layers are the frames, bottom layer first. ' +
      'DRAWING — use these, they are the verified GIMP 3.2 calls: ava_fill(layer, shape, "#hex") and ava_cut(layer, shape) (real transparency, for negative space). A shape is a flat point list [x1,y1,x2,y2,...], dict(rect=(x,y,w,h), radius=12), dict(ellipse=(x,y,w,h)), or dict(svg="M 10 10 C 40 0, 60 0, 90 10 Z") for SMOOTH CURVES; several shapes in a tuple act together. A layer (or its name) is a shape too: its own outline. ava_gradient(layer, shape, "#top", "#bottom", y0, y1) fills top to bottom; line=(x0, y0, x1, y1) runs it in any direction, and radial=True with line=(cx, cy, x, y) spreads it from a centre. ava_stroke(layer, shape_or_layer, "#hex", width=4, join="round") paints an outline along a shape or around a layer\'s art. ' +
      'MASKS hide without erasing, and the person can repaint them in GIMP: ava_mask(layer, show=shape) shows only that part, hide=shape hides it, fade=(x0, y0, x1, y1) fades it out in any direction (radial=True from a centre), soft=8 softens the edge; they combine, and work on text, vector shapes and groups, which stay editable. Calling it again starts afresh; ava_mask_remove(layer) takes it off. Use a mask rather than ava_cut whenever it might change. ' +
      'VECTOR SHAPES: ava_shape(image, shape, fill="#hex", stroke="#hex" or None, width=4.0, name="Badge") makes the same shapes (or an SVG path as it is, "M 10 10 C ... Z") as a vector layer: sharp at any size, editable in GIMP, a real shape in an SVG. ava_shape_style(layer, fill=, stroke=, width=) changes it later. Pixel tools (ava_fill, ava_cut, ava_gradient, ava_stroke, apply=True) refuse a vector shape, because they would turn it into pixels. Inside ONE shape, where parts overlap becomes a HOLE: to join overlapping pieces, make each its own ava_shape and group them. ' +
      'NEVER WORK OUT CURVES BY HAND, these do it and stay sharp vectors: ava_curved_text(image, "WORDS", centre=(x, y), radius=400, font="...", size=96, colour="#hex", side="top"|"bottom", spacing=0.0, fit=150) sets text round a circle, radius to the middle of the capitals; ava_stem(image, "M 100 400 C 120 300, 200 200, 320 180" or points to pass through, width=(24, 4), fill="#hex", name="Stem") is a line that tapers or swells, for stems, tendrils and curls; ava_leaf(image, base=(x, y), tip=(x, y), width=40, bend=0, fill="#hex", name="Leaf") is a leaf, petal or simple flame. ' +
      'Choose VECTOR (ava_shape) for logos, icons, UI shapes and anything for the web or print at many sizes; choose PIXELS (ava_layer + ava_fill) for textures, painted light, glows and soft looks. SVG and PDF: ava_export / ava_final(image, "logo.svg") keep shapes as shapes. In an SVG, text becomes letter outlines, so it looks the same everywhere with no font needed (the .xcf keeps the editable text); a PDF keeps real text with its font inside. Any painted layer, any layer with an effect or a mask, and any group with an effect or a mask goes into an SVG or PDF as a picture of how it looks, and the run warns you which. ' +
      'LOOK: ava_show(image_or_file, crop=(x,y,w,h), on="#hex" or a picture, label="...") brings it back to you at up to 1024px, up to 4 per run; with none, you see the images this run touched. ava_proof(image_or_file, on=("#f4f4f4","#101014"), widths=(256,120,64)) makes the proof sheet: large on each background, plus its real small sizes. Use these and judge by eye; never measure pixels to find out whether something shows. ' +
      'LAYERS: ava_copy_layer(layer, "name", into=other_image), ava_remove(layer), ava_move(layer, to="top"|"bottom", above=other, below=other, into=group, or into=image to leave a group). GROUPS: ava_group(image, "Badge", ["Plate", "Icon", "Word"]) puts layers in a group (a folder in GIMP), keeping their order; an effect, mask, mode or opacity on the group covers all of it, so one shadow sits under a whole badge. ava_find finds layers inside groups, and the report shows the tree. ava_merged(image, layers, "name") is a merged copy as one new layer in the same image, originals untouched. ava_glow(image, layers, radius=24.0, opacity=50.0, colour="#hex", name="Glow") is a real switchable glow; call twice for bloom plus halo. ava_pixel(image, x, y) reads the true "#RRGGBB" there. ava_images() lists the saved images. os is predefined. ' +
      'Layer OPACITY IS 0-100: set_opacity(55.0), never 0.55. ' +
      'BRAND: KIT is the brand kit for this project: KIT.colour("primary"), KIT.font("heading") for ava_text, KIT.logo("mark") for a real file to ava_place, KIT.name. If (not KIT) there is none: ask them. ' +
      'ICONS: img = ava_icon("campfire", "art/campfire.png") centres cut-out art from design_make_icon_art at the right size with an even margin; ava_icon_set(img, "campfire") then makes EVERY finished file in one go (1024 to 16 px PNG and an .ico, sizes=(...) to change them) and shows you the small ones blown up on light and dark, so no ava_final, ava_export or ava_proof is needed for them. small=other_image uses a simpler drawing at 32 px and under. ava_icon_set works on an icon you drew too. ' +
      'CONTROLS (buttons, tabs, slots, switches): draw the normal one, then ava_ui_states(img, "button-play", label="the words layer", accent="#hex", on="#the background", change=dict(pressed=dict(move=3), hover=dict(glow="#hex")), own=dict(disabled="another image"), stretch=True) makes every finished file: normal, hover, pressed, disabled, focused and selected, the same size and place, with and without the label, checked and shown side by side. Leave clear space round the drawing for the focus ring, a glow or a move. ' +
      'A WHOLE SET (more than a couple of pieces, or any kit): draw every piece as its own image at the biggest scale, then finish them in ONE call: ava_ui_set("name", [dict(name="button-play", kind="control", image="play", label="Word", stretch=True), dict(name="panel", kind="panel", image="panel"), dict(name="tick", image="tick")], use="game" or "app" or "website", on="#the background", accent="#hex"). Every piece at 1x, 2x and 3x, SVG where it is all shapes, one packed sheet for a game, a CSS and JSON design file for an app or website, all checked and shown together. Use timeout_seconds=400. ' +
      'SCREENS and pages: finish the set first, then s = ava_ui_screen("home", "phone"|"android"|"tablet"|"desktop"|"page"|"game"|"phone game" or (w, h), on="#hex"), ava_ui_put(s, "button-play", x, y, w=, h=, words="Start", state="hover", called="start") for each piece and ava_ui_words(s, "Good morning", x, y, w=, size=, colour=) for text, all in real-size pixels, then ava_final(s, "home.png"). Putting something again under the same called= name moves it. What is wrong with the screen is checked and shown at the end of the run. ' +
      'PANELS, frames and bars that stretch: ava_ui_panel(img, "panel", borders=None or (left, top, right, bottom), android=False) finds the borders, writes them for Unity, Unreal, Godot and CSS, and shows it stretched. Keep the middle plain; words and ornaments that must not stretch go in the corners or on top. ' +
      'LOGOS, no layout by hand and nothing to look up. Each idea is its own image, and you draw only its mark, anywhere on it, at any size: a = ava_image("Idea A", 1600, 1200); ' +
      'ava_mark(a, [dict(kind="cut", shape=dict(kind="disc", r=10), hole=dict(kind="leaf", width=6, height=14))], "#ink") builds exact parts in a 24 by 24 box, centre (12, 12): disc(r) ring(r, thickness) polygon(r, sides) star(points, outer, inner, curve) arc(r, thickness, from, to) leaf(width, height) chevron(width, height, thickness) bar(x, y, width, height, round) drop(r) crescent(r, thickness) wave(width, amplitude, thickness, cycles) path(d), each with x, y, rotate and colour, plus cut(shape, hole in it, or right across or off its edge), radial(of, count) and mirror(of); ava_stem, ava_leaf and ava_shape draw anything freer. ' +
      'Then ava_logo(a, "Fernhollow", line="Coffee roastery" or None, form="side"|"stacked"|"badge"|"block"|"name"|"mark", font="Bitter SemiBold", colour="#ink", paper="#pale", solid=False, spacing=0, mark_scale=1.0, gap=1.0) sizes and places everything; call it again to change it; mark="Idea A" borrows another idea\'s mark. It checks for clashes, leftovers and lost colours. ' +
      'Once they have picked: ava_logo_set("Idea A", "fernhollow", small=simpler_mark_image) makes EVERY finished file in one go: the logo, side by side, stacked, the mark and the name, on light and on dark as SVG and PNG, one-colour black and white, and the favicon sizes with an .ico, and shows you the sheet. No other export, proof or final is needed. ' +
      'FINISH: ava_final(image, "name.png", size=(w, h)) makes the finished file in final/: the real thing, shown on the stage and in the Library, and what brand kits offer. Exports are working files; every piece ends with at least one final, once they are happy. ' +
      'TEXT: ava_text(image, "Words", font="Sans-serif Bold", size=96, colour="#hex", x=0, y=0, spacing=0.0, line_spacing=0.0, align="left"|"centre"|"right"|"justify", width=None, outline=None, outline_width=4.0) makes a real editable text layer; width= wraps it in a box that wide with its height fitted, outline="#hex" adds a live outline around the letters; font= takes one that comes with you (they need no installing: Fraunces SemiBold, Playfair Display Bold, Bitter SemiBold, Great Vibes and 16 more, all in ava_fonts()) or any installed one; print(ava_fonts("match")) finds them by name. ' +
      'After your script the tool saves every image you touched as layered .xcf, writes a PNG of each, renders preview.png, and reports every layer with anything that looks wrong. Each run is a new GIMP with nothing open: ava_image is the only way to reach saved work, and ava_image() with no name opens the main image. Write ONLY this step: saved work is reopened, never rebuild it. Keep layers named and separate: the person owns this file and may open it. ' +
      'If you go below the helpers, this is GIMP 3, not 2: image.select_ellipse(op, x, y, w, h) takes separate numbers, not a tuple; ChannelOps is ADD, SUBTRACT, REPLACE, INTERSECT; select all is Gimp.Selection.all(image); a layer\'s name is layer.get_name(). ava_layer layers already have transparency, so never add_alpha. ' +
      'Absolute paths, "..", other programs, network and native code are refused. If the script errors, nothing is saved and you get the traceback. The GIMP Python API differs from 2.10; the result tells you the version, check its docs when unsure.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The name of the work EXACTLY as on its agreed brief, e.g. "Stat Icons". Several designs or ideas are not several works: they are images inside it, ava_image("Idea A", w, h).' },
        script: { type: 'string', description: 'GIMP 3 Python for THIS step only.' },
        use_kept_script: { type: 'boolean', description: 'Run the script you already wrote, after a refusal that said it was kept. Leave out script.' },
        description: { type: 'string', description: 'One line for the Library card.' },
        timeout_seconds: { type: 'number', description: `How long GIMP may run. Default ${DEFAULT_TIMEOUT_S}, most ${MAX_TIMEOUT_S}.` },
      },
      required: ['name'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const wait = designRunRefusal(context);
    if (wait) return { success: false, output: wait };
    const jobs = context.sharedState?.generationManager as GenerationManager | undefined;
    let jobId: string | undefined;
    const started = (name: string, slug: string, assetDir: string) => {
      jobId = `gimp_${randomUUID()}`;
      jobs?.create({ id: jobId, type: 'gimp', prompt: name, filename: slug, targetPath: assetDir });
      jobs?.update(jobId, { status: 'generating' });
    };
    try {
      const res = await this.step(args, context, started);
      if (jobId) {
        if (res.success) jobs?.complete(jobId);
        else jobs?.fail(jobId, res.output.split('\n')[0]);
        // Runs Blender/GIMP actually made. A refusal is not a run.
        const checkIn = recordDesignRun(context, res.success);
        if (checkIn) res.output += `\n\n${checkIn}`;
      }
      return res;
    } catch (err) {
      if (jobId) jobs?.fail(jobId, err instanceof Error ? err.message : String(err));
      throw err;
    }
  }

  private async step(
    args: Record<string, unknown>,
    context: ToolExecutionContext,
    started: (name: string, slug: string, assetDir: string) => void,
  ): Promise<ToolResult> {
    const holder = context.sharedState as object | undefined;
    const name = String(args.name ?? '').trim() || (holder && openWork.get(holder)) || '';
    const script = String(args.script ?? '') || (args.use_kept_script && holder ? heldScripts.get(holder) ?? '' : '');
    const slug = modelSlug(name);
    if (!slug) return { success: false, output: 'Missing `name` — the name of the work.' };
    if (holder) openWork.set(holder, name);
    if (!script.trim()) return { success: false, output: 'Missing `script` — the GIMP Python for this step.' };

    const brief = await readImageBrief(slug);
    // Writing it took minutes and nothing is wrong with it: she can run it as it is.
    if (brief?.status !== 'agreed' && holder) heldScripts.set(holder, script);
    const kept = holder ? ' Your script is KEPT: when that is right, call this again with use_kept_script=true and no script.' : '';
    if (!brief) {
      // A test under its own name is how a run was lost on the first full logo.
      const agreed = (await listImageWork()).filter((w) => w.brief?.status === 'agreed').map((w) => w.name);
      if (/^(test|try|draft|trial|sketch)\b|\btest\b/i.test(name) && agreed.length) {
        return { success: false, output: `Nothing was made: "${name}" is not a piece of work. A test lives inside the work it is for: run this again with name="${agreed[0]}"${agreed.length > 1 ? ` (or ${agreed.slice(1, 6).map((n) => `"${n}"`).join(', ')})` : ''} and open it with ava_image("test-...", w, h) in the script.${kept}` };
      }
      return { success: false, output: `Nothing was made: "${name}" has no brief yet.${agreed.length ? ` Work with an agreed brief: ${agreed.slice(0, 6).map((n) => `"${n}"`).join(', ')}; if this is a step on one of those, use its exact name. If not, research` : ' Research'} it, then propose the brief with design_propose_image_brief — the person agrees it on the card first.${kept}` };
    }
    if (brief.status !== 'agreed') {
      return {
        success: false,
        output: `Nothing was made: the brief for "${name}" is still waiting for the person to agree it on the card` +
          `${brief.editedByPerson ? ' (they edited it — read their changes in the room context and talk them through)' : ''}.${kept}`,
      };
    }

    if (holder) heldScripts.delete(holder);
    const refused = checkGimpScript(script);
    if (refused) return { success: false, output: refused };

    const gimp = await findGimp();
    if (!gimp) {
      return { success: false, output: gimpMissingMessage() };
    }

    const assetDir = join(imagesDir(), slug);
    await mkdir(join(assetDir, 'scripts'), { recursive: true });
    // Before anything changes: start the record, or note hand edits since the last step.
    await beforeChange(assetDir, 'gimp');
    await writeFile(join(assetDir, 'script.py'), script, 'utf-8');
    const scriptFile = `scripts/${new Date().toISOString().replace(/[:.]/g, '-')}.py`;
    await writeFile(join(assetDir, scriptFile), script, 'utf-8');

    const runId = randomUUID();
    const runnerPath = join(tmpdir(), `ava-gimp-runner-${runId}.py`);
    const jobPath = join(tmpdir(), `ava-gimp-job-${runId}.json`);
    await writeFile(runnerPath, GIMP_RUNNER_PY, 'utf-8');
    await writeFile(jobPath, JSON.stringify({ assetDir, name, fonts: ourFontsForRunner(), kit: await kitForScripts((context.sharedState?.designProject as (() => string | null | undefined) | undefined)?.()),
      inspired: brief.inspired_by ? (brief.inspiredPictures ?? []).filter((p) => existsSync(join(assetDir, p))).slice(0, 3) : [] }), 'utf-8');

    const timeoutS = Math.min(MAX_TIMEOUT_S, Math.max(30, Number(args.timeout_seconds) || DEFAULT_TIMEOUT_S));
    // -n: a GIMP the person has open must not swallow the batch. JSON.stringify
    // gives a valid Python string for any path, whatever it contains.
    const fonts = await withOurFonts(gimp.version);
    const gimpArgs = ['-n', '-i', ...fonts.args, '--batch-interpreter', 'python-fu-eval', '-b', `exec(open(${JSON.stringify(runnerPath)}, encoding='utf-8').read())`, '--quit'];

    started(name, slug, assetDir);
    let run;
    try {
      run = await runGimp(gimp.path, gimpArgs, assetDir, { ...process.env, AVA_GIMP_JOB: jobPath }, timeoutS * 1000, context.signal);
    } finally {
      await rm(runnerPath, { force: true }).catch(() => {});
      await rm(jobPath, { force: true }).catch(() => {});
      await fonts.done();
    }

    if (run.aborted) return { success: false, output: 'Stopped before GIMP finished. Nothing new was saved.' };
    if (run.timedOut) return { success: false, output: `GIMP was stopped after ${timeoutS}s and nothing new was saved. The very first run on a machine can take about 35 seconds while GIMP sets itself up. Make the step smaller, or raise timeout_seconds.` };

    const marker = run.out.lastIndexOf('@@AVA_RESULT@@');
    if (marker < 0) {
      return { success: false, output: `GIMP closed without finishing the run, so nothing new was saved. Its last output:\n${run.out.split(/\r?\n/).slice(-25).join('\n')}` };
    }
    let result: RunnerResult;
    try {
      result = JSON.parse(run.out.slice(marker + '@@AVA_RESULT@@'.length).split(/\r?\n/)[0]);
    } catch {
      return { success: false, output: 'GIMP finished, but its report could not be read.' };
    }

    const printed = scriptOutput(run.out);
    if (!result.ok && (result.committed || result.partial)) {
      return {
        success: false,
        output: (result.partial
          ? `Saving stopped part-way through putting this run's files in place, so some files in "${name}" changed and some did not. Look at the work (ava_show) before the next step, and tell them plainly.`
          : `This run's work on "${name}" was saved, but the step could not finish its report.`) +
          `\n\n${(result.error ?? '').trim()}`,
      };
    }
    if (!result.ok) {
      return {
        success: false,
        output: `Your script stopped with an error in GIMP ${gimp.version}. Nothing was saved — "${name}" is exactly as it was before this run.\n\n${(result.error ?? '').trim()}` +
          (gimpApiHint(`${result.error ?? ''}\n${printed}`) ? `\n\nHint: ${gimpApiHint(`${result.error ?? ''}\n${printed}`)}` : '') +
          (printed ? `\n\nWhat the script printed:\n${printed}` : '') + '\n\nFix it and run the step again.',
      };
    }

    const xcfCount = result.files.filter((f) => f.endsWith('.xcf')).length;
    await upsertLibraryEntry({
      slug, name, description: typeof args.description === 'string' ? args.description : undefined,
      files: result.files, gimpVersion: gimp.version, imageCount: xcfCount,
    }).catch(() => { /* the work is saved either way */ });

    const saved = await recordImageStep(slug, typeof args.description === 'string' ? args.description : '').catch(() => null);

    // A pack plan that names this work files it into its place in the pack.
    await fileLinkedWork('gimp', slug);

    // The making record: written here, by the tool, never by her.
    const who = avaContext(context);
    await appendMaking(assetDir, {
      event: 'step', by: 'ava', ai: who.ai, ask: who.ask, tool: 'gimp', app: `GIMP ${gimp.version}`,
      description: typeof args.description === 'string' ? args.description : null,
      script: scriptFile, historyStep: saved?.number ?? null,
      images: result.images.map((i) => i.name), files: result.files, newFinals: result.newFinals ?? [],
      fonts: await fontLicences(Object.values(result.fonts ?? {}).flat()),
      fontsByImage: result.fonts ?? {}, placed: result.placed ?? [], kitLogos: result.kit_logos ?? [],
      sources: await sourcesNow(assetDir, 'gimp'),
    });
    const lines = [
      `Done on "${name}" in ${result.seconds ?? '?'}s with GIMP ${gimp.version}. ${xcfCount} image${xcfCount === 1 ? '' : 's'} in this work.${saved ? ` Saved as step ${saved.number}.` : ''}`,
      `This step: ${result.images.map((i) => `${i.name} ${i.width}×${i.height} (${i.layers} layer${i.layers === 1 ? '' : 's'})`).join(', ')}.`,
      `Files in ${assetDir}: ${result.files.join(', ')}.`,
    ];
    if (!(await readImageFinals(slug)).length) {
      lines.push('NO FINAL YET: this work has working files but no finished one, and only a final counts as the work. Keep going until it is right; when they are happy, make it with ava_final(image, "name.png", size=(w, h)). Don\'t leave a piece without one.');
    }
    if (result.newFinals?.length) {
      const inUse = await kitForProject((context.sharedState?.designProject as (() => string | null | undefined) | undefined)?.());
      const open = inUse.kit ? kitPieceStates(inUse.kit).filter((p) => p.state !== 'agreed' && p.room !== 'kit') : [];
      if (inUse.kit && open.length) lines.push(`KIT: if this is one of "${inUse.kit.name}"'s pieces (${open.map((p) => `${p.label} [${p.id}]`).join(', ')}), ask whether to save it to the kit, then call design_save_to_kit once they say yes.`);
      const set = logoSetsIn(result.newFinals)[0];
      if (inUse.kit && set) lines.push(`KIT: ask in one line whether to save this logo to "${inUse.kit.name}". Once they say yes, one call fills every logo slot: design_save_to_kit(tool="gimp", work="${name}", logo_set="${set}").`);
    }
    const madeSet = /\bava_ui_set\(/.test(script) && result.newFinals?.length ? Object.keys(await readUiSets(slug)).pop() : undefined;
    if (madeSet) {
      const inUse = await kitForProject((context.sharedState?.designProject as (() => string | null | undefined) | undefined)?.());
      if (inUse.kit && inUse.kit.kind !== 'business') lines.push(`KIT: ask in one line whether to save this set to "${inUse.kit.name}". Once they say yes: design_save_to_kit(tool="gimp", work="${name}", ui_set="${madeSet}").`);
    }
    // Said when a piece is finished, not on every step.
    if (result.newFinals?.length && result.ourFonts?.length) {
      const one = result.ourFonts.length === 1;
      lines.push(`FONTS: ${result.ourFonts.join(', ')} ${one ? 'comes' : 'come'} with you and ${one ? "isn't" : "aren't"} installed on their computer. The finished files and the layered file look right without ${one ? 'it' : 'them'}; only if they retype those words in their own GIMP would the letters change. Say that in one short line, and offer to install ${one ? 'it' : 'them'} (design_install_font) if they want to edit the words themselves.`);
    }
    if (result.report?.length) lines.push(`The file now:\n${result.report.join('\n')}`);
    const baked = script.match(DEPRECATED_COLOUR);
    if (baked) result.warnings = [...(result.warnings ?? []), `"${baked[1]}()" is deprecated in GIMP 3.2 and bakes the change into the pixels. Use the effect instead, so it stays editable: ava_filter(layer, "${DEPRECATED_AS_FILTER[baked[1]] ?? 'gimp:levels'}", ...).`];
    if (result.warnings?.length) lines.push(`CHECK THESE:\n${result.warnings.map((w) => `- ${w}`).join('\n')}`);
    if (printed) lines.push(`What the script printed:\n${printed}`);
    const measured = imageSizesReport(brief, result.finalFacts);
    if (measured) lines.push(measured);
    const invented = result.newFinals?.length ? madeUpFacts(result.words ?? [], [...(theirWords(context) ?? []), String(brief.picture ?? '')]).slice(0, 14) : [];
    if (invented.length) {
      lines.push(`FACTS THEY NEVER GAVE YOU: the finished work says ${invented.map((f) => `"${f}"`).join(', ')}. When you show it, say plainly and near the top that you made these up and they need the real ones before anyone else sees it; name each one that a customer would act on (a price, an address, a date, opening hours, a review). For numbers that only show how a game or an app looks in use, say once that they are samples.`);
    }

    // What she sees: what she asked for with ava_show or ava_proof, else what
    // this run touched. preview.png stays the sheet for the Library and stage.
    const looks: string[] = [];
    for (const look of result.looks ?? []) {
      try { looks.push((await readFile(join(assetDir, '.look', look.file))).toString('base64')); } catch { /* the next one may be there */ }
    }
    if (!looks.length && result.files.includes('preview.png')) {
      try { looks.push((await readFile(join(assetDir, 'preview.png'))).toString('base64')); } catch { /* none */ }
    }
    if (brief.inspired_by && result.newFinals?.length) {
      lines.push(`INSPIRED BY, NEVER COPIED: ${result.beside ? 'one picture below shows what you just finished beside what inspired it. ' : ''}Ask yourself two things before you show them. Does it have what THEY liked in it ("${String(brief.inspired_by).slice(0, 300)}")? And could anyone mistake it for the original? If they could, change the shapes, colours or ornaments until they couldn't. Tell them in a line or two what you took and what is theirs.`);
    }
    lines.push(`The agreed brief:\n${formatImageBrief(brief)}`);
    if (result.looks?.length) lines.push(`You are looking at, in order: ${result.looks.map((l) => l.label).join('; ')}.`);
    lines.push(looks.length
      ? 'LOOK at it now and check it against the brief: does it read at its real size, does it sit with the rest of the set, is the style right? Believe your eyes over your reasoning; to see anything else, ava_show or ava_proof it. Say plainly what is off and fix it in the next step; saved work is reopened, so write only the change.'
      : 'There is no image to look at this time — say so rather than describing what you think it looks like.');

    return {
      success: true,
      output: lines.join('\n'),
      metadata: {
        work: slug, folder: assetDir, files: result.files, gimpVersion: gimp.version,
        ...(looks.length ? { base64_image: looks[0], mime_type: 'image/png', more_images: looks.slice(1) } : {}),
      },
    };
  }
}

// ── design_restore_image ─────────────────────────────────────────────────────

export class DesignRestoreImageTool implements Tool {
  readonly name = 'design_restore_image';
  readonly description = 'Put a piece of GIMP work back as it was at an earlier step, when they ask.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;
  readonly schema: FunctionSchema = {
    name: 'design_restore_image',
    description:
      'Put a piece of work back to an earlier step, when they say they preferred it. The steps are numbered in each ' +
      'run\'s report and on the strip in the room. Later steps stay in the history, so they can go forward again. ' +
      'Exports and finals are not changed.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The name of the work.' },
        step: { type: 'number', description: 'The step to go back to.' },
      },
      required: ['name', 'step'],
    },
  };

  async execute(args: Record<string, unknown>, context?: ToolExecutionContext): Promise<ToolResult> {
    const slug = modelSlug(String(args.name ?? ''));
    const number = Number(args.step);
    const steps = slug ? await readImageHistory(slug) : [];
    const step = await restoreImageStep(slug, number, { by: 'ava', ...avaContext(context) }).catch(() => null);
    if (!step) {
      return { success: false, output: `There is no step ${args.step} on "${args.name}". Steps here: ${steps.map((s) => s.number).join(', ') || 'none yet'}.` };
    }
    const preview = await readFile(join(imagesDir(), slug, 'preview.png')).catch(() => null);
    return {
      success: true,
      output: `"${args.name}" is back as it was at step ${number} (${step.label}). Later steps are still in the history. LOOK at it and carry on from here.`,
      metadata: { work: slug, ...(preview ? { base64_image: preview.toString('base64'), mime_type: 'image/png' } : {}) },
    };
  }
}

// ── design_mark_final ────────────────────────────────────────────────────────

export class DesignMarkFinalTool implements Tool {
  readonly name = 'design_mark_final';
  readonly description = 'Mark which files in a piece of work are the finished ones, after asking the person.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_mark_final',
    description:
      'Mark files as FINAL: the finished pieces the person will use, which is what the Library and brand kits offer. Tests, comparisons and proof sheets are never final. ' +
      'ALWAYS ask them first, and only call this once they have said yes. It adds to the list; they can remove any from the stage.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The name of the work.' },
        files: { type: 'array', items: { type: 'string' }, description: 'The images, relative to the work, e.g. ["exports/logo-2x.png"].' },
      },
      required: ['name', 'files'],
    },
  };

  async execute(args: Record<string, unknown>, context?: ToolExecutionContext): Promise<ToolResult> {
    const name = String(args.name ?? '').trim();
    const slug = modelSlug(name);
    const files = Array.isArray(args.files) ? args.files.map(String) : [];
    if (!slug || !existsSync(join(imagesDir(), slug))) return { success: false, output: `There is no work called "${name}".` };
    if (!files.length) return { success: false, output: 'Name the files to mark in `files`.' };
    const root = resolve(imagesDir(), slug);
    const clean: string[] = [];
    for (const raw of files) {
      const file = raw.replace(/\\/g, '/').replace(/^\.\//, '');
      const full = resolve(root, file);
      if (!full.startsWith(root + sep) || !FINAL_FILE.test(file)) return { success: false, output: `"${file}" is not an image inside this work.` };
      if (!existsSync(full)) return { success: false, output: `There is no file at ${file}. The files are listed in your last run.` };
      clean.push(file);
    }
    const all = [...new Set([...(await readImageFinals(slug)), ...clean])];
    await writeFinals(slug, all);
    const who = avaContext(context);
    await beforeChange(root, 'gimp');
    await appendMaking(root, { event: 'marked_final', by: 'ava', ai: who.ai, ask: who.ask, tool: 'gimp', files: clean });
    return { success: true, output: `Marked final: ${clean.join(', ')}. "${name}" now has ${all.length} final file${all.length === 1 ? '' : 's'}.` };
  }
}

// ── design_show_options ──────────────────────────────────────────────────────

export class DesignShowOptionsTool implements Tool {
  readonly name = 'design_show_options';
  readonly description = 'Put two to four versions on the stage for the person to choose between by eye.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_show_options',
    description:
      'Put 2 to 4 versions of a piece on the stage, side by side, for the person to pick by clicking one. For real DESIGN choices that are best judged by eye: a typeface, a composition, a colour direction. Export each version first (ava_export), then point at the files. ' +
      'Then STOP and wait: their pick comes back as their next message. Never use it for technical choices; those are yours to solve.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The name of the work.' },
        question: { type: 'string', description: 'What they are choosing, in plain words.' },
        options: {
          type: 'array',
          description: '2 to 4 versions.',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string', description: 'A short name, e.g. "Geometric".' },
              file: { type: 'string', description: 'The image, relative to the work, e.g. "exports/option-a.png".' },
              note: { type: 'string', description: 'One line on what this version does.' },
            },
            required: ['label', 'file'],
          },
        },
      },
      required: ['name', 'question', 'options'],
    },
  };

  async execute(args: Record<string, unknown>, context?: ToolExecutionContext): Promise<ToolResult> {
    const name = String(args.name ?? '').trim();
    const slug = modelSlug(name);
    const question = String(args.question ?? '').trim();
    const raw = Array.isArray(args.options) ? args.options as Array<Record<string, unknown>> : [];
    if (!slug || !existsSync(join(imagesDir(), slug))) return { success: false, output: `There is no work called "${name}".` };
    if (!question) return { success: false, output: 'Say what they are choosing, in `question`.' };
    if (raw.length < 2 || raw.length > 4) return { success: false, output: 'Show 2 to 4 options.' };
    const root = resolve(imagesDir(), slug);
    const options: ImageOption[] = [];
    for (const o of raw) {
      const file = String(o.file ?? '').replace(/\\/g, '/').replace(/^\.\//, '');
      const full = resolve(root, file);
      if (!full.startsWith(root + sep) || !OPTION_FILE.test(file)) return { success: false, output: `"${file}" is not an image inside this work. Use a path like exports/option-a.png.` };
      if (!existsSync(full)) return { success: false, output: `There is no file at ${file}. Export it first with ava_export; the files are listed in your last run.` };
      options.push({ label: String(o.label ?? '').trim() || `Option ${options.length + 1}`, file, ...(o.note ? { note: String(o.note).trim() } : {}) });
    }
    const record: ImageOptions = { question, options, status: 'waiting', proposedAt: new Date().toISOString() };
    await writeFile(join(root, 'options.json'), JSON.stringify(record, null, 2), 'utf-8');
    const who = avaContext(context);
    await beforeChange(root, 'gimp');
    await appendMaking(root, { event: 'options_shown', by: 'ava', ai: who.ai, ask: who.ask, tool: 'gimp', question, options });
    return { success: true, output: `${options.length} options are on the stage for "${name}". Stop here and wait: tell them in a line or two what you'd pick and why, then end your turn. Their click comes back as their next message.` };
  }
}

// ── design_duplicate_image ───────────────────────────────────────────────────

export class DesignDuplicateImageTool implements Tool {
  readonly name = 'design_duplicate_image';
  readonly description = 'Copy a piece of GIMP work to a new name, so an idea can be tried on the copy while the original stays untouched.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_duplicate_image',
    description: 'Duplicate work made with design_build_image under a new name, for trying something without touching the original. Then continue on the copy with the NEW name.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'The existing work\'s name.' },
        to: { type: 'string', description: 'The new name.' },
      },
      required: ['from', 'to'],
    },
  };

  async execute(args: Record<string, unknown>, context?: ToolExecutionContext): Promise<ToolResult> {
    const fromName = String(args.from ?? '').trim();
    const toName = String(args.to ?? '').trim();
    const from = modelSlug(fromName);
    const to = modelSlug(toName);
    if (!from || !to) return { success: false, output: 'Give both names: `from` and `to`.' };
    if (from === to) return { success: false, output: 'The new name must be different from the original.' };
    const src = join(imagesDir(), from);
    const dst = join(imagesDir(), to);
    if (!existsSync(src)) return { success: false, output: `There is no work called "${fromName}".` };
    if (existsSync(dst)) return { success: false, output: `Work called "${toName}" already exists. Pick another name.` };

    // Its making record travels with it: the copy was made the same way, up to here.
    await beforeChange(src, 'gimp');
    await cp(src, dst, { recursive: true, filter: (p) => !/[\\/](versions|scripts)([\\/]|$)/.test(p.slice(src.length)) });
    const brief = await readImageBrief(to);
    if (brief) {
      brief.name = toName;
      await store.write(to, brief);
    }
    const who = avaContext(context);
    await appendMaking(dst, {
      event: 'copied_from', by: 'ava', ai: who.ai, ask: who.ask, tool: 'gimp', from: fromName,
      note: 'The lines above belong to the original; its step scripts stay with it.',
      sources: await sourcesNow(dst, 'gimp'),
    });
    const files = (await readdir(dst, { withFileTypes: true })).filter((e) => e.isFile() && e.name !== 'brief.json').map((e) => e.name);
    if (existsSync(join(dst, 'preview.png'))) {
      await upsertLibraryEntry({ slug: to, name: toName, files, gimpVersion: (await findGimp().catch(() => null))?.version ?? '', imageCount: files.filter((f) => f.endsWith('.xcf')).length }).catch(() => {});
    }
    return { success: true, output: `Copied "${fromName}" to "${toName}". The original is untouched. Continue on the copy with design_build_image, name "${toName}".`, metadata: { work: to, folder: dst } };
  }
}
