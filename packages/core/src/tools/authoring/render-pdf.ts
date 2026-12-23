/**
 * DocModel → .pdf.
 *
 * Walks the rich model with pdfkit (procedural, top-to-bottom). pdfkit is
 * passed in via `loadPdf` (optional-peer pattern). PDF has no native footnotes
 * or auto-TOC, so footnotes become an endnotes section and the TOC is a simple
 * contents list (no page numbers in v1). Reuses the brand tokens + the existing
 * `pdfTable` builder from document-styling.ts.
 */

import { readFile } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import type { Block, Inline, DocModel, ListItem } from './doc-model.js';
import { inlineToPlainText } from './doc-model.js';
import { installPdfFonts, isMostlyRtl } from './pdf-fonts.js';
import {
  AVA_TITLE_SIZE_PDF, AVA_H1_SIZE_PDF, AVA_H2_SIZE_PDF, AVA_H3_SIZE_PDF, AVA_H4_SIZE_PDF,
  AVA_BODY_SIZE_PDF, AVA_SUBTITLE_SIZE_PDF, AVA_LINK_COLOR,
  CALLOUT_COLORS, resolveBrand, getStyleProfile,
  type Brand,
} from '../document-styling.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface RenderPdfOptions {
  loadPdf: () => Promise<any>;
  baseDir?: string;
}

const H_SIZE_PDF = [0, AVA_H1_SIZE_PDF, AVA_H2_SIZE_PDF, AVA_H3_SIZE_PDF, AVA_H4_SIZE_PDF];

interface PdfCtx {
  doc: any;
  brand: Brand;
  footnoteNumbers: Map<string, number>;
  baseDir?: string;
}

export async function renderPdf(model: DocModel, opts: RenderPdfOptions): Promise<Buffer> {
  const pdfkit = await opts.loadPdf();
  const PDFDocument = pdfkit.default || pdfkit;
  const brand = resolveBrand(model.meta.brand);
  const profile = getStyleProfile(model.meta.styleProfile);
  const margins = {
    top: profile.margins.top / 20, right: profile.margins.right / 20,
    bottom: profile.margins.bottom / 20, left: profile.margins.left / 20,
  };

  const footnoteNumbers = new Map<string, number>();
  if (model.meta.footnotes) {
    let n = 1;
    for (const id of Object.keys(model.meta.footnotes)) footnoteNumbers.set(id, n++);
  }

  // Pre-load images (async) so the procedural walk stays synchronous.
  const images = await loadImages(model.blocks, opts.baseDir);

  return new Promise<Buffer>((resolvePromise) => {
    const doc = new PDFDocument({ margins, size: 'A4', bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolvePromise(Buffer.concat(chunks)));

    const ctx: PdfCtx = { doc, brand, footnoteNumbers, baseDir: opts.baseDir };
    // Fonts for every language the document uses (Noto; see pdf-fonts.ts).
    installPdfFonts(doc, documentText(model));

    // Title / subtitle / meta.
    if (model.meta.title) {
      doc.font('Helvetica-Bold').fontSize(AVA_TITLE_SIZE_PDF).fillColor(`#${brand.headingColor}`).text(model.meta.title, { align: 'center' });
      doc.moveDown(0.4);
    }
    if (model.meta.subtitle) {
      doc.font('Helvetica-Oblique').fontSize(AVA_SUBTITLE_SIZE_PDF).fillColor(`#${brand.subtitleColor}`).text(model.meta.subtitle, { align: 'center' });
      doc.moveDown(0.3);
    }
    const metaLine = [model.meta.author, model.meta.date].filter(Boolean).join('  ·  ');
    if (metaLine && profile.metadataBlock) {
      doc.font('Helvetica').fontSize(AVA_SUBTITLE_SIZE_PDF).fillColor(`#${brand.subtitleColor}`).text(metaLine, { align: 'center' });
      doc.moveDown(0.8);
    }

    if (model.meta.toc) renderToc(ctx, model.blocks);

    for (const block of model.blocks) renderBlock(block, ctx, images, 0);

    renderFootnotes(ctx, model.meta.footnotes);

    doc.end();
  });
}

// ── Block rendering ──────────────────────────────────────────────────────────

function renderBlock(block: Block, ctx: PdfCtx, images: Map<string, Buffer>, indent: number): void {
  const { doc, brand } = ctx;
  switch (block.type) {
    case 'heading':
      doc.moveDown(0.3);
      pdfInline(ctx, block.inlines, { size: H_SIZE_PDF[block.level], color: brand.headingColor, bold: true, indent });
      doc.moveDown(0.2);
      break;

    case 'paragraph':
      pdfInline(ctx, block.inlines, { indent });
      doc.moveDown(0.4);
      break;

    case 'list':
      renderList(block.items, block.ordered, ctx, images, indent);
      break;

    case 'table':
      doc.moveDown(0.2);
      renderTable(ctx, block);
      doc.moveDown(0.4);
      break;

    case 'blockquote': {
      const x0 = doc.page.margins.left + indent;
      const yStart = doc.y;
      const page = lastPage(doc);
      for (const b of block.blocks) renderBlock(b, ctx, images, indent + 18);
      sideBar(doc, x0 + 4, page, yStart, 2, '#D0D0D0');
      break;
    }

    case 'callout':
      renderCallout(block, ctx, images, indent);
      break;

    case 'image':
      renderImage(block, ctx, images);
      break;

    case 'code':
      doc.moveDown(0.2);
      doc.font('Courier').fontSize(AVA_BODY_SIZE_PDF - 1).fillColor('#24292F')
        .text(block.text, doc.page.margins.left + indent + 8, doc.y, { width: usableWidth(doc) - indent - 16 });
      doc.x = doc.page.margins.left;
      doc.moveDown(0.5);
      break;

    case 'pagebreak':
      doc.addPage();
      break;

    case 'hr': {
      doc.moveDown(0.3);
      const y = doc.y;
      doc.save().strokeColor('#D0D0D0').lineWidth(0.5).moveTo(doc.page.margins.left, y).lineTo(doc.page.width - doc.page.margins.right, y).stroke().restore();
      doc.moveDown(0.5);
      break;
    }

    case 'toc':
      // Inline [[toc]] markers are handled by the front-matter flag; ignore here.
      break;
  }
}

function renderList(items: ListItem[], ordered: boolean, ctx: PdfCtx, images: Map<string, Buffer>, indent: number): void {
  const { doc } = ctx;
  items.forEach((item, i) => {
    const marker = ordered ? `${i + 1}.` : '•';
    const x = doc.page.margins.left + indent + 16;
    doc.font('Helvetica').fontSize(AVA_BODY_SIZE_PDF).fillColor('#666666');
    // The marker and its first line stay together, side by side.
    if (doc.y + doc.currentLineHeight(true) > doc.page.height - doc.page.margins.bottom) doc.addPage();
    const y = doc.y;
    const room = Math.max(14, doc.widthOfString(marker) + 4);
    doc.text(marker, x - room, y, { lineBreak: false });
    doc.y = y;
    pdfInline(ctx, item.inlines, { indent: indent + 16 });
    doc.moveDown(0.2);
    if (item.children?.length) {
      for (const child of item.children) {
        if (child.type === 'list') renderList(child.items, child.ordered, ctx, images, indent + 18);
        else renderBlock(child, ctx, images, indent + 18);
      }
    }
  });
  doc.moveDown(0.2);
}

/**
 * A table sized to its content (15 Nov 2026 quality pass: every column used to
 * get the same width in fixed-height rows, so a long description wrapped over
 * the row below, numbers sat on the left and a bold total was not bold).
 * Columns get their natural width, the wide ones share what is left; rows grow
 * to fit; alignment follows the Markdown (numbers right when unmarked); bold
 * cells stay bold; a table that runs off the page carries on with its header.
 */
function renderTable(ctx: PdfCtx, block: Extract<Block, { type: 'table' }>): void {
  const { doc, brand } = ctx;
  const size = AVA_BODY_SIZE_PDF;
  const padX = 6, padY = 5;
  const usable = usableWidth(doc);
  const n = Math.max(block.headers.length, ...block.rows.map((r) => r.length), 1);
  const text = (cells: Inline[][] | undefined, i: number) => (cells?.[i] ? inlineToPlainText(cells[i]) : '');
  const isBold = (cells: Inline[][] | undefined, i: number) => !!cells?.[i]?.some((x) => x.type === 'strong');
  const numeric = (s: string) => /^[\s£$€¥₹%+\-.,\d()]+$/.test(s) && /\d/.test(s);
  const align: string[] = Array.from({ length: n }, (_, i) => {
    const a = block.align?.[i];
    if (a === 'right' || a === 'center' || a === 'left') return a;
    const body = block.rows.map((r) => text(r, i)).filter(Boolean);
    return body.length && body.every(numeric) ? 'right' : 'left';
  });

  // Natural widths, measured in the fonts they will be drawn in.
  doc.fontSize(size);
  const natural = Array.from({ length: n }, (_, i) => {
    doc.font('Helvetica-Bold');
    let w = doc.widthOfString(text(block.headers, i));
    for (const r of block.rows) { doc.font(isBold(r, i) ? 'Helvetica-Bold' : 'Helvetica'); w = Math.max(w, doc.widthOfString(text(r, i))); }
    return Math.max(w + padX * 2 + 2, 36);
  });
  const total = natural.reduce((a, b) => a + b, 0);
  let widths: number[];
  if (total <= usable) {
    // Room to spare: share it out by size, so the table spans the page.
    widths = natural.map((w) => w + ((usable - total) * w) / total);
  } else {
    // Too wide: narrow columns keep their width, wide ones share the rest.
    const fair = usable / n;
    const small = natural.map((w) => w <= fair);
    const fixed = natural.reduce((a, w, i) => a + (small[i] ? w : 0), 0);
    const bigTotal = natural.reduce((a, w, i) => a + (small[i] ? 0 : w), 0) || 1;
    widths = natural.map((w, i) => (small[i] ? w : ((usable - fixed) * w) / bigTotal));
  }

  const x0 = doc.page.margins.left;
  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const heightOf = (cells: Inline[][] | undefined, bold: (i: number) => boolean) => Math.max(...widths.map((w, i) => {
    doc.font(bold(i) ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
    return doc.heightOfString(text(cells, i) || ' ', { width: w - padX * 2 });
  })) + padY * 2;

  const drawRow = (cells: Inline[][] | undefined, y: number, h: number, head: boolean, shade: boolean) => {
    if (head) doc.save().rect(x0, y, usable, h).fill(`#${brand.headingColor}`).restore();
    else if (shade) doc.save().rect(x0, y, usable, h).fill('#F5F3FF').restore();
    let x = x0;
    widths.forEach((w, i) => {
      doc.font(head || isBold(cells, i) ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(head ? '#FFFFFF' : `#${brand.bodyColor}`);
      doc.text(text(cells, i), x + padX, y + padY, { width: w - padX * 2, align: head ? (align[i] === 'right' ? 'right' : 'left') : align[i] });
      x += w;
    });
    if (!head) doc.save().strokeColor('#D0D0D0').lineWidth(0.5).moveTo(x0, y + h).lineTo(x0 + usable, y + h).stroke().restore();
  };

  const headH = heightOf(block.headers, () => true);
  let y = doc.y;
  if (y + headH * 2 > bottom()) { doc.addPage(); y = doc.y; }
  if (block.headers.length) { drawRow(block.headers, y, headH, true, false); y += headH; }
  block.rows.forEach((row, r) => {
    const h = heightOf(row, (i) => isBold(row, i));
    if (y + h > bottom()) {
      doc.addPage();
      y = doc.y;
      if (block.headers.length) { drawRow(block.headers, y, headH, true, false); y += headH; }
    }
    drawRow(row, y, h, false, r % 2 === 1);
    y += h;
  });
  doc.x = x0;
  doc.y = y + 6;
  doc.fillColor(`#${brand.bodyColor}`);
}

function renderCallout(block: Extract<Block, { type: 'callout' }>, ctx: PdfCtx, images: Map<string, Buffer>, indent: number): void {
  const { doc } = ctx;
  const pal = CALLOUT_COLORS[block.variant] ?? CALLOUT_COLORS.note;
  const x0 = doc.page.margins.left + indent;
  doc.moveDown(0.2);
  const yStart = doc.y;
  const page = lastPage(doc);
  const label = block.title ?? pal.label;
  if (label) {
    doc.font('Helvetica-Bold').fontSize(AVA_BODY_SIZE_PDF).fillColor(`#${pal.bar}`).text(label, x0 + 12, doc.y);
    doc.moveDown(0.1);
  }
  for (const b of block.blocks) renderBlock(b, ctx, images, indent + 12);
  // Accent bar down the left edge of the callout.
  sideBar(doc, x0 + 1.5, page, yStart, 3, `#${pal.bar}`);
  doc.x = doc.page.margins.left;
  doc.moveDown(0.3);
}

function renderImage(block: Extract<Block, { type: 'image' }>, ctx: PdfCtx, images: Map<string, Buffer>): void {
  const { doc } = ctx;
  const data = images.get(block.src);
  doc.moveDown(0.2);
  if (data) {
    const w = Math.min(block.width ?? 360, usableWidth(doc));
    try { doc.image(data, { width: w }); } catch { /* skip bad image */ }
  } else {
    doc.font('Helvetica-Oblique').fontSize(AVA_SUBTITLE_SIZE_PDF).fillColor('#999999').text(`[image: ${block.alt || block.src}]`);
  }
  doc.moveDown(0.4);
}

function renderToc(ctx: PdfCtx, blocks: Block[]): void {
  const { doc, brand } = ctx;
  doc.font('Helvetica-Bold').fontSize(AVA_H1_SIZE_PDF).fillColor(`#${brand.headingColor}`).text('Contents');
  doc.moveDown(0.3);
  for (const b of blocks) {
    if (b.type === 'heading') {
      doc.font('Helvetica').fontSize(AVA_BODY_SIZE_PDF).fillColor(`#${brand.bodyColor}`)
        .text(inlineToPlainText(b.inlines), { indent: (b.level - 1) * 14 });
    }
  }
  doc.addPage();
}

function renderFootnotes(ctx: PdfCtx, footnotes?: Record<string, Inline[]>): void {
  const { doc, brand } = ctx;
  if (!footnotes || !ctx.footnoteNumbers.size) return;
  doc.moveDown(0.5);
  const y = doc.y;
  doc.save().strokeColor('#D0D0D0').lineWidth(0.5).moveTo(doc.page.margins.left, y).lineTo(doc.page.margins.left + 160, y).stroke().restore();
  doc.moveDown(0.3);
  doc.font('Helvetica-Bold').fontSize(AVA_SUBTITLE_SIZE_PDF).fillColor(`#${brand.subtitleColor}`).text('Notes');
  doc.moveDown(0.2);
  for (const [id, inl] of Object.entries(footnotes)) {
    const num = ctx.footnoteNumbers.get(id);
    doc.font('Helvetica').fontSize(AVA_SUBTITLE_SIZE_PDF).fillColor(`#${brand.bodyColor}`).text(`${num}. ${inlineToPlainText(inl)}`);
  }
}

// ── Inline rendering ─────────────────────────────────────────────────────────

interface PdfInlineOpts { size?: number; color?: string; bold?: boolean; indent?: number; align?: string; }

function pdfInline(ctx: PdfCtx, inlines: Inline[], opts?: PdfInlineOpts): void {
  const { doc } = ctx;
  const segs = flattenInline(inlines, ctx);
  const left = doc.page.margins.left + (opts?.indent ?? 0);
  if (!segs.length) { doc.text('', left, doc.y); doc.x = doc.page.margins.left; return; }
  const size = opts?.size ?? AVA_BODY_SIZE_PDF;
  const baseColor = opts?.color ?? ctx.brand.bodyColor;
  // An Arabic paragraph reads from the right.
  const align = opts?.align ?? (isMostlyRtl(segs.map((x) => x.text).join('')) ? 'right' : undefined);

  const width = usableWidth(doc) - (opts?.indent ?? 0);
  // Everything on a line sits on the body font's baseline, whatever its own.
  doc.font(pdfFont(!!opts?.bold, false)).fontSize(size);
  const baseline = -((doc._font?.ascender ?? 0) / 1000) * size;

  // A deliberate break ends the line. Passed through as a newline between
  // continued runs, pdfkit drew it as a space.
  const lines: Seg[][] = [[]];
  for (const s of segs) { if (s.br) lines.push([]); else lines[lines.length - 1].push(s); }

  for (const line of lines) {
    if (!line.length) { doc.moveDown(1); continue; }
    line.forEach((s, i) => {
      doc.font(s.code ? 'Courier' : pdfFont(!!opts?.bold || !!s.bold, !!s.italic))
        .fontSize(s.foot ? size - 3 : size)
        .fillColor(s.link ? `#${AVA_LINK_COLOR}` : `#${baseColor}`);
      const o: any = { continued: i < line.length - 1 };
      if (baseline && !s.foot) o.baseline = baseline; else o.baseline = 'top';
      if (align && i === 0) o.align = align;
      if (s.link) { o.link = s.link; o.underline = true; } else { o.link = null; o.underline = false; }
      // Every line of an indented block starts at its indent. pdfkit's own
      // `indent` moves only the first line, so notes and list items wrapped back
      // to the margin. Position and width are set once; the rest continues.
      if (i === 0) doc.text(s.text, left, doc.y, { ...o, width });
      else doc.text(s.text, o);
    });
  }
  // Leave the cursor at the margin, or whatever follows is drawn indented.
  doc.x = doc.page.margins.left;
}

interface Seg { text: string; bold?: boolean; italic?: boolean; code?: boolean; link?: string; foot?: boolean; br?: boolean; }

function flattenInline(nodes: Inline[], ctx: PdfCtx, bold = false, italic = false, link?: string, out: Seg[] = []): Seg[] {
  for (const n of nodes) {
    switch (n.type) {
      case 'text': out.push({ text: n.text, bold, italic, link }); break;
      case 'strong': flattenInline(n.inlines, ctx, true, italic, link, out); break;
      case 'em': flattenInline(n.inlines, ctx, bold, true, link, out); break;
      case 'code': out.push({ text: n.text, code: true, bold, italic }); break;
      case 'link': flattenInline(n.inlines, ctx, bold, italic, n.href, out); break;
      case 'footnoteRef': {
        const num = ctx.footnoteNumbers.get(n.id);
        if (num != null) out.push({ text: `[${num}]`, foot: true, bold, italic });
        break;
      }
      case 'break': out.push({ text: '\n', br: true }); break;
    }
  }
  return out;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function lastPage(doc: any): number {
  const r = doc.bufferedPageRange();
  return r.start + r.count - 1;
}

/** The line down the left of a quote or note, on every page it runs across. */
function sideBar(doc: any, x: number, fromPage: number, yStart: number, width: number, color: string): void {
  const end = lastPage(doc);
  const yEnd = doc.y - 4;
  for (let p = fromPage; p <= end; p++) {
    doc.switchToPage(p);
    const top = p === fromPage ? yStart : doc.page.margins.top;
    const bottom = p === end ? yEnd : doc.page.height - doc.page.margins.bottom;
    if (bottom > top) doc.save().strokeColor(color).lineWidth(width).moveTo(x, top).lineTo(x, bottom).stroke().restore();
  }
}

/** All the words in a document, to know which scripts' fonts it needs. */
function documentText(model: DocModel): string {
  const parts: string[] = [model.meta.title ?? '', model.meta.subtitle ?? '', model.meta.author ?? ''];
  const walk = (blocks: Block[]) => {
    for (const b of blocks) {
      if (b.type === 'heading' || b.type === 'paragraph') parts.push(inlineToPlainText(b.inlines));
      else if (b.type === 'table') { b.headers.forEach((h) => parts.push(inlineToPlainText(h))); b.rows.forEach((r) => r.forEach((c) => parts.push(inlineToPlainText(c)))); }
      else if (b.type === 'list') for (const it of b.items) { parts.push(inlineToPlainText(it.inlines)); if (it.children) walk(it.children); }
      else if (b.type === 'blockquote' || b.type === 'callout') { if (b.type === 'callout' && b.title) parts.push(b.title); walk(b.blocks); }
      else if (b.type === 'code') parts.push(b.text);
    }
  };
  walk(model.blocks);
  for (const f of Object.values(model.meta.footnotes ?? {})) parts.push(inlineToPlainText(f));
  return parts.join(' ');
}

function pdfFont(bold: boolean, italic: boolean): string {
  if (bold && italic) return 'Helvetica-BoldOblique';
  if (bold) return 'Helvetica-Bold';
  if (italic) return 'Helvetica-Oblique';
  return 'Helvetica';
}

function usableWidth(doc: any): number {
  return doc.page.width - doc.page.margins.left - doc.page.margins.right;
}

async function loadImages(blocks: Block[], baseDir?: string): Promise<Map<string, Buffer>> {
  const map = new Map<string, Buffer>();
  const srcs = new Set<string>();
  const gather = (bs: Block[]) => {
    for (const b of bs) {
      if (b.type === 'image') srcs.add(b.src);
      if (b.type === 'blockquote' || b.type === 'callout') gather(b.blocks);
      if (b.type === 'list') for (const it of b.items) if (it.children) gather(it.children);
    }
  };
  gather(blocks);
  for (const src of srcs) {
    try {
      const path = isAbsolute(src) ? src : resolve(baseDir ?? process.cwd(), src);
      map.set(src, await readFile(path));
    } catch { /* leave missing; renderImage shows a placeholder */ }
  }
  return map;
}
