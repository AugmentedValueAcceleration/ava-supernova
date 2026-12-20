/**
 * Blender's manual, on the computer (plan 2026-12-20-blender-knowledge,
 * Phase 1). His call, 20 Dec 2026: it ships inside Ava.
 *
 * Before this she read the manual online, a page at a time, and first had to
 * FIND the page, usually by a web search guessing at its address. Now she
 * searches the whole manual here, offline, for the Blender her tools are
 * tested on, and reads a page from the same copy.
 *
 * The text is vendor/blender-manual/manual.json.gz (made by
 * scripts/blender-manual-extract.mjs from Blender's EPUB). The manual is
 * CC-BY-SA 4.0 by the Blender Documentation Team; every answer credits it.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type { Tool, ToolResult, ToolRiskLevel, ToolOutputTrust } from './types.js';
import type { FunctionSchema } from '../providers/types.js';

/** [page.html#section, "Title › Sub", text] */
type Section = [string, string, string];
interface Manual { version: string; sections: Section[] }

let manual: Manual | null | undefined;

/** Where the data is: beside a bundle (the extension, the IDE sidecar), or in
 *  core itself, from npm or the workspace (relative to dist/tools/). */
function manualFile(): string | null {
  const candidates: string[] = [];
  if (process.env.AVA_BLENDER_MANUAL) candidates.push(process.env.AVA_BLENDER_MANUAL);
  if (typeof __dirname !== 'undefined') candidates.push(join(__dirname, 'blender-manual', 'manual.json.gz'));
  try {
    candidates.push(fileURLToPath(new URL('../../vendor/blender-manual/manual.json.gz', import.meta.url)));
  } catch { /* bundled: no import.meta */ }
  return candidates.find((c) => existsSync(c)) ?? null;
}

export function loadManual(): Manual | null {
  if (manual === undefined) {
    const file = manualFile();
    manual = file ? (JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')) as Manual) : null;
  }
  return manual;
}

/** For tests: forget what was loaded. */
export function resetManualForTests(): void { manual = undefined; index = undefined; }

export function manualCredit(version: string): string {
  return `From the Blender ${version} Manual by the Blender Documentation Team, CC-BY-SA 4.0 (https://docs.blender.org/manual/en/${version}/).`;
}

export function manualUrl(version: string, path: string): string {
  return `https://docs.blender.org/manual/en/${version}/${path}`;
}

// ── Search: a plain word index, titles counted above the text ───────────────

const STOP = new Set('a an and are as at be by can for from how i if in into is it its of on or that the this to was what when which with you your do does'.split(' '));

/** A word's stem, so "bake", "baking" and "baked" are one word, and "bones" is "bone". */
function stem(w: string): string {
  if (w.length <= 4) return w;
  for (const suf of ['ing', 'ed', 'es', 's', 'e']) {
    if (w.endsWith(suf) && w.length - suf.length >= 3 && !(suf === 's' && w.endsWith('ss'))) return w.slice(0, -suf.length);
  }
  return w;
}

/** Words of a text: lower case, stop words out, stemmed. */
export function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => !STOP.has(w)).map(stem);
}

/** Parts of the manual away from making 3D work count a little less, so a
 *  modelling or animation answer comes first when both use the same words. */
const ASIDE = /^(video_editing|movie_clip|grease_pencil|compositing)\//;

interface Index { df: Map<string, number>; docs: Array<{ tf: Map<string, number>; title: Set<string>; len: number; aside: boolean }>; avg: number }
let index: Index | undefined;

function buildIndex(m: Manual): Index {
  const df = new Map<string, number>();
  const docs = m.sections.map(([path, title, text]) => {
    const tf = new Map<string, number>();
    const all = words(text);
    for (const w of all) tf.set(w, (tf.get(w) ?? 0) + 1);
    // The page's own name counts as title too: "bone_roll" is about roll.
    // So does its Menu line ("Object ‣ Apply ‣ Location / Rotation / Scale").
    const menu = (text.match(/^Menu: (.*)$/m)?.[1] ?? '');
    const t = new Set(words(`${title} ${path.split('#')[0].replace(/[/_.]/g, ' ')} ${menu}`));
    for (const w of new Set([...tf.keys(), ...t])) df.set(w, (df.get(w) ?? 0) + 1);
    return { tf, title: t, len: all.length, aside: ASIDE.test(path) };
  });
  const avg = docs.reduce((n, d) => n + d.len, 0) / Math.max(1, docs.length);
  return { df, docs, avg };
}

export interface ManualHit { path: string; title: string; snippet: string; score: number }

/** The best sections for a question, best first. */
export function searchManual(query: string, limit = 6): ManualHit[] {
  const m = loadManual();
  if (!m) return [];
  index ??= buildIndex(m);
  const terms = [...new Set(words(query))];
  const raw = query.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  if (!terms.length) return [];
  const N = index.docs.length;
  const scored: Array<[number, number]> = [];
  index.docs.forEach((d, i) => {
    let s = 0; let found = 0;
    for (const t of terms) {
      const df = index!.df.get(t);
      if (!df) continue;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const f = d.tf.get(t) ?? 0;
      const inTitle = d.title.has(t);
      if (!f && !inTitle) continue;
      found++;
      s += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (d.len / index!.avg))));
      if (inTitle) s += idf * 2.5;
    }
    // Every word of the question present beats a few of them many times.
    if (s > 0) scored.push([s * (found / terms.length) ** 2 * (d.aside ? 0.6 : 1), i]);
  });
  scored.sort((a, b) => b[0] - a[0]);
  return scored.slice(0, limit).map(([score, i]) => {
    const [path, title, text] = m.sections[i];
    return { path, title, snippet: snippet(text, raw), score };
  });
}

/** About 300 characters of the section, around the first word of the question. */
function snippet(text: string, terms: string[]): string {
  const lower = text.toLowerCase();
  let at = -1;
  for (const t of terms) { const i = lower.indexOf(t); if (i >= 0 && (at < 0 || i < at)) at = i; }
  const start = Math.max(0, at - 80);
  const piece = text.slice(start, start + 300).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${piece}${start + 300 < text.length ? '…' : ''}`;
}

/**
 * A page of the shipped manual, as text: the whole page, or from one section
 * on (its own text and everything under it). Null when the page isn't here.
 */
export function readManualPage(pathAndAnchor: string): { version: string; title: string; text: string } | null {
  const m = loadManual();
  if (!m) return null;
  const [page, anchor] = pathAndAnchor.split('#');
  const onPage = m.sections.filter(([p]) => p.split('#')[0] === page);
  if (!onPage.length) return null;
  let part = onPage;
  if (anchor) {
    const i = onPage.findIndex(([p]) => p === `${page}#${anchor}`);
    if (i >= 0) {
      const trail = onPage[i][1];
      part = [onPage[i], ...onPage.slice(i + 1).filter(([, t]) => t.startsWith(`${trail} › `))];
    }
  }
  const text = part.map(([, t, x], k) => `${k === 0 && !anchor ? '' : `## ${t}\n`}${x}`).join('\n\n');
  return { version: m.version, title: part[0][1].split(' › ')[0], text };
}

/** The manual's page for a docs.blender.org/manual address, or null for any other. */
export function manualPathFromUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.hostname !== 'docs.blender.org') return null;
    const m = u.pathname.match(/^\/manual\/[a-z_-]+\/[^/]+\/(.*)$/i);
    if (!m) return null;
    const page = m[1] === '' ? 'index.html' : m[1].endsWith('/') ? `${m[1]}index.html` : m[1];
    return u.hash ? `${page}${u.hash}` : page;
  } catch {
    return null;
  }
}

export class DesignSearchManualTool implements Tool {
  readonly name = 'design_search_manual';
  readonly description = "Search Blender's own manual, on this computer: which pages explain a feature, a setting or a technique.";
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;
  readonly outputTrust: ToolOutputTrust = 'untrusted';

  readonly schema: FunctionSchema = {
    name: 'design_search_manual',
    description:
      "Search Blender's own manual, which is here on this computer (no network, the same Blender version your tools are tested on). " +
      'Use it before a technique or setting you are not certain of, or when something behaves unexpectedly: it gives the best few sections, each with its address and a short piece. ' +
      'Then read the one that fits with design_read_docs and its address, which reads this same copy. ' +
      'Search in Blender\'s own words where you can ("bone roll", "pole target", "vertex group normalize", "NLA strip", "solidify offset").',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What you are looking for, in a few words.' },
        limit: { type: 'number', description: 'How many sections to bring back (1 to 10). Default 6.' },
      },
      required: ['query'],
    },
  };

  async execute(args: Record<string, unknown>): Promise<ToolResult> {
    const query = String(args.query ?? '').trim();
    if (!query) return { success: false, output: 'Say what to look for: a few words, like "bone roll" or "pole target".' };
    const m = loadManual();
    if (!m) return { success: false, output: "Blender's manual is missing from this install. Use design_read_docs with a docs.blender.org address instead, and please report it on Discord." };
    const limit = Math.min(10, Math.max(1, Number(args.limit) || 6));
    const hits = searchManual(query, limit);
    if (!hits.length) return { success: true, output: `Nothing in the Blender ${m.version} Manual for "${query}". Try Blender's own words for it, or fewer words.` };
    const lines = hits.map((h, i) => `${i + 1}. ${h.title}\n   ${manualUrl(m.version, h.path)}\n   ${h.snippet}`);
    return {
      success: true,
      output: `Blender ${m.version} Manual, best matches for "${query}":\n\n${lines.join('\n\n')}\n\nRead one with design_read_docs and its address.\n${manualCredit(m.version)}`,
    };
  }
}
