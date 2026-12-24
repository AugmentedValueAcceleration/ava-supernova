// Lesson words, made ready to show.
//
// The courses are written in markdown, but by people and models who also write
// `__pycache__`, `5 * n * 2`, `HEAD~1` and one-line lists. Handed straight to a
// markdown reader those lose characters. This puts back the ones that were
// never formatting. Both apps draw the result the same way.

/** Outside code, escape the marks that are part of a word and not formatting. */
export function lessonMarkdown(text: string): string {
  return String(text ?? '')
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]+`)/)
    .map((part, i) => (i % 2 === 1 ? part : part
      // __init__ and snake__case, not bold.
      .replace(/__(?=\w)/g, '\\_\\_').replace(/(\w)__/g, '$1\\_\\_')
      // a*b, 2*n.
      .replace(/([\p{L}\p{N}])\*(?=[\p{L}\p{N}])/gu, '$1\\*')
      // A blank to fill in ("I moved ______ by ______"), never a line across the card.
      .replace(/_{3,}/g, (m) => '\\_'.repeat(m.length))))
    .join('');
}

export type InlineKind = 'text' | 'bold' | 'italic' | 'code';

/**
 * One line of choice text, with only bold, italic and code read as formatting.
 * A choice that is "- 5" or "1. Paris" must not turn into a list.
 */
export function inlineParts(text: string): Array<{ kind: InlineKind; text: string }> {
  const out: Array<{ kind: InlineKind; text: string }> = [];
  const re = /`([^`\n]+)`|\*\*(\S(?:[^*]*\S)?)\*\*|(?<![\p{L}\p{N}*])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![\p{L}\p{N}*])/gu;
  let at = 0;
  for (const m of String(text ?? '').matchAll(re)) {
    if (m.index > at) out.push({ kind: 'text', text: text.slice(at, m.index) });
    out.push(m[1] !== undefined ? { kind: 'code', text: m[1] } : m[2] !== undefined ? { kind: 'bold', text: m[2] } : { kind: 'italic', text: m[3] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) });
  return out;
}
