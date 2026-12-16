// Product-knowledge retrieval — grounded, cited search over the docs corpus.
// Ava's self-knowledge layer: passage-level BM25 over the SAME DocPages every
// surface renders, so answers can't drift from what users see.
//
// LIVES IN docs/ ON PURPOSE: docs/ is mirrored into the web + mobile apps by
// scripts/docs-sync.mjs. So this retriever ships to every standalone surface,
// not just the core agent. Therefore it is SELF-CONTAINED: no import from
// ../memory (which the mirror doesn't carry). The corpus is ~40 pages, well
// under the size where embeddings would earn their infrastructure.
//
// Reworked 16 Dec 2026: headings used to be records of their own, so a search
// for "creative studio" came back as "The rooms" and "Brand kits" with nothing
// under them. A heading now travels with the text beneath it. Long blocks are
// split into passages, because the sentence that answers a question about the
// Blender room sat at the end of a paragraph mostly about GIMP and lost.
//
// Freshness by construction: the index is built from getPages() at first use,
// so it always reflects the compiled-in docs — no separate store to rot.

import { getPages } from './corpus.js';
import { anchorFor } from './filter.js';
import type { DocPage, DocBlock, Section, Surface, Capability } from './types.js';

/** A retrieved documentation block with everything needed to cite it. */
export interface DocHit {
  /** Source page id, e.g. 'features.creative-studio'. */
  pageId: string;
  /** Human-readable page title — the citation target. */
  pageTitle: string;
  section: Section;
  /** URL fragment for a deep link, e.g. 'features-creative-studio'. */
  anchor: string;
  /** Surfaces the source page's feature applies to. */
  surfaces: Surface[];
  /** Capabilities gating the page, if any (drives availability notes). */
  requires?: Capability[];
  /** Shipping status of the source feature (omitted = shipped). */
  status?: 'shipped' | 'preview' | 'planned';
  /** The heading this passage sits under, when it has one. */
  heading?: string;
  /** Where the passage sits on its page, so several can be put back in reading order. */
  position: number;
  /** The matched passage's plain text. Never a bare heading. */
  text: string;
  /** Relevance (higher = more relevant). Only comparable within one search. */
  score: number;
}

type BlockRecord = Omit<DocHit, 'score'>;

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'is', 'are', 'was', 'were', 'be', 'been',
  'to', 'of', 'in', 'on', 'for', 'with', 'as', 'by', 'at', 'from', 'it', 'its',
  'this', 'that', 'these', 'those', 'you', 'your', 'i', 'we', 'they', 'he', 'she',
  'do', 'does', 'did', 'can', 'how', 'what', 'why', 'when', 'where', 'which', 'so',
  'im', 'my', 'me', 'our', 'us', 'her', 'his', 'their', 'just', 'some', 'about',
  'there', 'here', 'have', 'has', 'had', 'not', 'if', 'then', 'get', 'got', 'want',
  'will', 'would', 'could', 'should', 'please', 'ok', 'yes', 'no',
]);

/** "models" and "model" are one word; "class", "canvas" and "status" are left alone. */
function singular(t: string): string {
  if (t.length < 4 || /(ss|us|is|as)$/.test(t)) return t;
  if (/[^aeiou]ies$/.test(t) && t.length > 4) return `${t.slice(0, -3)}y`;
  return t.endsWith('s') ? t.slice(0, -1) : t;
}

/**
 * Lowercase words, without stopwords. A joined name ("fbx/glb", "docs_lookup",
 * "~/.ava") counts as itself and as its pieces. The full stop that ends a
 * sentence is not part of its last word: it used to be, so "studio." and
 * "studio" never matched.
 */
function tokenize(text: string): string[] {
  const out: string[] = [];
  const push = (t: string): void => { if (t.length > 1 && !STOPWORDS.has(t)) out.push(singular(t)); };
  for (const raw of text.toLowerCase().replace(/[’']/g, '').split(/[^\p{L}\p{N}\-_./]+/u)) {
    const t = raw.replace(/^[-_./]+|[-_./]+$/g, '');
    if (!t) continue;
    push(t);
    if (/[-_./]/.test(t)) for (const part of t.split(/[-_./]+/)) push(part);
  }
  return out;
}

/** About this many characters to a passage. */
const PASSAGE = 520;

/** Pack whole sentences, list items or rows into passages. Nothing is cut mid-sentence. */
function pack(units: string[], joiner: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (const u of units) {
    if (cur && cur.length + u.length > PASSAGE) { out.push(cur); cur = ''; }
    cur = cur ? `${cur}${joiner}${u}` : u;
  }
  if (cur) out.push(cur);
  return out;
}

function sentences(text: string): string[] {
  return text.length <= PASSAGE ? [text] : text.split(/(?<=[.!?]["”)]?)\s+(?=[\p{Lu}"“(])/u);
}

/** A block as searchable passages. Headings are carried, code + live facts are skipped. */
function blockToPassages(b: DocBlock): string[] {
  switch (b.type) {
    case 'paragraph': return pack(sentences(b.text), ' ');
    case 'list':      return pack(b.items.map((i) => `- ${i}`), '\n');
    case 'callout':   return pack(sentences(b.text), ' ');
    case 'link':      return [`${b.text}: ${b.href}`];
    // The header row goes with every passage: a row without it is just values.
    case 'table':     return pack(b.rows.map((r) => r.join(' | ')), '\n').map((t) => `${b.headers.join(' | ')}\n${t}`);
    default:          return []; // heading, code, facts
  }
}

// BM25's usual constants, and how many times a title or heading word counts.
const K1 = 1.2;
const B = 0.6;
const TITLE_WEIGHT = 2;
const HEADING_WEIGHT = 2;

/** A passage index over a set of DocPages. */
export class ProductKnowledgeIndex {
  private readonly entries: Array<{ rec: BlockRecord; tf: Map<string, number>; length: number }> = [];
  private readonly docFreq = new Map<string, number>();
  private readonly avgLength: number;

  constructor(pages: DocPage[]) {
    for (const p of pages) {
      const meta = {
        pageId: p.id, pageTitle: p.title, section: p.section,
        anchor: anchorFor(p.id), surfaces: p.surfaces, requires: p.requires,
        status: p.status,
      };
      let position = 0;
      for (const blocks of [p.body, p.deeper ?? []]) {
        let heading: string | undefined;
        for (const b of blocks) {
          if (b.type === 'heading') { heading = b.text; continue; }
          for (const text of blockToPassages(b)) this.add({ ...meta, heading, position: position++, text });
        }
      }
    }
    this.avgLength = this.entries.reduce((n, e) => n + e.length, 0) / Math.max(1, this.entries.length);
  }

  private add(rec: BlockRecord): void {
    const tf = new Map<string, number>();
    const count = (text: string, weight: number): number => {
      const terms = tokenize(text);
      for (const t of terms) tf.set(t, (tf.get(t) ?? 0) + weight);
      return terms.length;
    };
    const length = count(rec.text, 1);
    count(rec.pageTitle, TITLE_WEIGHT);
    if (rec.heading) count(rec.heading, HEADING_WEIGHT);
    for (const t of tf.keys()) this.docFreq.set(t, (this.docFreq.get(t) ?? 0) + 1);
    this.entries.push({ rec, tf, length });
  }

  /** Ranked passages for a query, best first. `pageIds` keeps the search to those pages. */
  search(query: string, limit = 6, pageIds?: readonly string[]): DocHit[] {
    const terms = [...new Set(tokenize(query))];
    if (terms.length === 0) return [];
    const total = this.entries.length;
    const scored: DocHit[] = [];
    for (const { rec, tf, length } of this.entries) {
      if (pageIds && !pageIds.includes(rec.pageId)) continue;
      let score = 0;
      for (const t of terms) {
        const n = tf.get(t);
        if (!n) continue;
        const df = this.docFreq.get(t)!;
        const idf = Math.log(1 + (total - df + 0.5) / (df + 0.5));
        score += idf * (n * (K1 + 1)) / (n + K1 * (1 - B + (B * length) / this.avgLength));
      }
      if (score > 0) scored.push({ ...rec, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit);
  }
}

let cached: ProductKnowledgeIndex | null = null;

/** Process-cached index over the canonical English corpus. Rebuilt on process
 *  start from the compiled-in docs, so it can never drift from the source. */
export function productKnowledgeIndex(): ProductKnowledgeIndex {
  if (!cached) cached = new ProductKnowledgeIndex(getPages('en'));
  return cached;
}

/** Grounded, cited search over Ava's own documentation. */
export function searchDocs(query: string, limit = 6, pageIds?: readonly string[]): DocHit[] {
  return productKnowledgeIndex().search(query, limit, pageIds);
}

export interface PageHits {
  pageId: string;
  title: string;
  section: Section;
  requires?: Capability[];
  status?: DocHit['status'];
  hits: DocHit[];
}

/** Hits gathered by page, best page first. */
export function groupHits(hits: DocHit[]): PageHits[] {
  const byPage = new Map<string, PageHits>();
  for (const h of hits) {
    let g = byPage.get(h.pageId);
    if (!g) { g = { pageId: h.pageId, title: h.pageTitle, section: h.section, requires: h.requires, status: h.status, hits: [] }; byPage.set(h.pageId, g); }
    g.hits.push(h);
  }
  return [...byPage.values()];
}

/** One page's passages in reading order, each heading shown once above its text. */
export function passagesToText(hits: DocHit[]): string {
  const lines: string[] = [];
  let heading: string | undefined;
  for (const h of [...hits].sort((a, b) => a.position - b.position)) {
    if (h.heading && h.heading !== heading) lines.push(`### ${h.heading}`);
    heading = h.heading;
    lines.push(h.text);
  }
  return lines.join('\n\n');
}
