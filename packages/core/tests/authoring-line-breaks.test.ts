// A real game overview came out of Ava as a PDF with single words alone on a
// line, an empty coloured bar over its table, notes that lost their indent and
// its own colours ignored (23 Dec 2026). Each of those is pinned here.

import { describe, it, expect } from 'vitest';
import { parseMarkdown } from '../src/tools/authoring/md-parse.js';
import { renderDocument } from '../src/tools/authoring/index.js';
import { inlineToPlainText, type Block, type Inline } from '../src/tools/authoring/doc-model.js';

const first = (md: string) => parseMarkdown(md).blocks[0] as Extract<Block, { type: 'paragraph' }>;
const words = (md: string) => inlineToPlainText(first(md).inlines);
const breaks = (nodes: Inline[]): number => nodes.reduce((n, x) => n + (x.type === 'break' ? 1 : 'inlines' in x ? breaks(x.inlines) : 0), 0);

describe('lines inside a paragraph', () => {
  it('joins text that was only wrapped, bold included', () => {
    const md = '**A single-player action game. A battle mage from another galaxy, human, rebuilt with\ncybernetics, fights on worlds that are not hers.**';
    expect(words(md)).toContain('rebuilt with cybernetics');
    expect(breaks(first(md).inlines)).toBe(0);
  });

  it('keeps lines that were ended on purpose', () => {
    expect(breaks(first('Kind regards,\nAva').inlines)).toBe(1);
    expect(breaks(first('Ms Jane Example\n12 High Street\nExampleton').inlines)).toBe(2);
    expect(breaks(first('**Invoice number:** INV-1 for the garden work at number twelve\n**Date:** 23 December').inlines)).toBe(1);
  });

  it('joins Chinese without adding a space, and Korean with one', () => {
    expect(words('我们今天去公园散步天气很好大家都很高兴一起吃了午饭然后回家休息准备\n还有更多')).toContain('准备还有');
    expect(words('오늘은 공원에서 산책을 했고 날씨가 아주 좋아서 모두가 즐거운 하루를 보냈습니다\n그리고')).toContain('보냈습니다 그리고');
  });

  it('joins wrapped list items too', () => {
    const list = parseMarkdown('- **Engine**, one runtime module that owns all behaviour and state, with the rest\n  limited to animation').blocks[0] as Extract<Block, { type: 'list' }>;
    expect(inlineToPlainText(list.items[0].inlines)).toContain('the rest limited');
  });
});

describe('a table with no headings', () => {
  const md = '| | |\n|---|---|\n| **Mode** | Single player |\n';

  it('has none, so no format draws an empty bar', () => {
    expect((parseMarkdown(md).blocks[0] as Extract<Block, { type: 'table' }>).headers).toEqual([]);
  });

  it('survives being written back as Markdown', async () => {
    const out = String(await renderDocument(parseMarkdown(md), 'md', {}));
    const again = parseMarkdown(out).blocks[0] as Extract<Block, { type: 'table' }>;
    expect(again.headers).toEqual([]);
    expect(again.rows).toHaveLength(1);
  });

  it('still makes a Word file', async () => {
    const out = await renderDocument(parseMarkdown(md), 'docx', { loadDocx: () => import('docx') });
    expect(out.length).toBeGreaterThan(1000);
  });
});

describe('brand colours', () => {
  it('are read inline or one per line', () => {
    const want = { font: 'Sora', headingColor: '0E1420' };
    expect(parseMarkdown('---\nbrand: { font: Sora, headingColor: "0E1420" }\n---\nx').meta.brand).toEqual(want);
    const meta = parseMarkdown('---\ntitle: T\nbrand:\n  font: Sora\n  headingColor: "#0E1420"\ntoc: true\n---\nx').meta;
    expect(meta.brand).toEqual(want);
    expect(meta.toc).toBe(true);
  });
});

describe('where the PDF puts text', () => {
  it('indents every line of a note, then comes back to the margin', async () => {
    const drawn: Array<{ text: string; x: number }> = [];
    const loadPdf = async () => {
      const real = ((await import('pdfkit')) as any).default;
      return { default: class extends real {
        _fragment(text: string, x: number, ...rest: unknown[]) {
          if (text.trim()) drawn.push({ text, x: Math.round(x) });
          return super._fragment(text, x, ...rest);
        }
      } };
    };
    const long = 'word '.repeat(60).trim();
    await renderDocument(parseMarkdown(`before\n\n:::callout\n${long}\n:::\n\nafter\n\nKind regards,\nAva`), 'pdf', { loadPdf });
    const at = (t: string) => drawn.find((d) => d.text.startsWith(t))!.x;
    const note = drawn.filter((d) => d.text.startsWith('word')).map((d) => d.x);
    expect(note.length).toBeGreaterThan(2);
    expect(new Set(note)).toEqual(new Set([at('before') + 12]));
    expect(at('after')).toBe(at('before'));
    expect(at('Ava')).toBe(at('before'));
  });
});
