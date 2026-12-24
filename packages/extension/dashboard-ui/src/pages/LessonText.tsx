import { Component, type CSSProperties, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { inlineParts, lessonMarkdown } from '@ava/core/learning';

/**
 * Lesson words as they were meant to look: bold, code, lists and tables. Until
 * 23 Dec 2026 the cards showed the raw asterisks and backticks, in 644
 * published steps. The extension and the IDE each have this same file.
 */

const LINE = '1px solid color-mix(in srgb, var(--accent) 18%, transparent)';
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const inlineCode: CSSProperties = {
  background: 'color-mix(in srgb, var(--accent) 14%, transparent)', padding: '1px 5px', borderRadius: 4, fontSize: '0.92em', fontFamily: MONO,
  overflowWrap: 'anywhere',
};
const heading: CSSProperties = { fontWeight: 600, fontSize: '1.08em', margin: '0.9em 0 0.35em' };
// `pre-line` keeps single line breaks, which markdown would run together.
const para: CSSProperties = { margin: '0 0 0.7em', whiteSpace: 'pre-line' };
const list = (type: string): CSSProperties => ({ margin: '0 0 0.7em', paddingLeft: '1.5em', listStyleType: type });

// Defined once: new functions on every render would rebuild the text each time
// and drop whatever the learner had highlighted.
const PARTS: Components = {
  p: ({ children }) => <p style={para}>{children}</p>,
  h1: ({ children }) => <p style={heading}>{children}</p>,
  h2: ({ children }) => <p style={heading}>{children}</p>,
  h3: ({ children }) => <p style={heading}>{children}</p>,
  h4: ({ children }) => <p style={heading}>{children}</p>,
  ul: ({ children }) => <ul style={list('disc')}>{children}</ul>,
  ol: ({ children, start }) => <ol start={start} style={list('decimal')}>{children}</ol>,
  li: ({ children }) => <li style={{ margin: '0.25em 0' }}>{children}</li>,
  strong: ({ children }) => <strong style={{ fontWeight: 700 }}>{children}</strong>,
  blockquote: ({ children }) => <blockquote style={{ margin: '0 0 0.7em', padding: '0 0 0 0.8em', borderLeft: '2px solid var(--accent)', opacity: 0.85 }}>{children}</blockquote>,
  code: ({ children }) => <code className="lesson-code" style={inlineCode}>{children}</code>,
  // `lesson-code` inside a block goes back to plain, see the style below.
  pre: ({ children }) => (
    <pre className="lesson-pre" style={{ margin: '0 0 0.8em', padding: '10px 12px', overflowX: 'auto', borderRadius: 8, border: LINE, background: '#11111b', color: '#cdd6f4', fontFamily: MONO, fontSize: '0.92em', lineHeight: 1.6 }}>{children}</pre>
  ),
  table: ({ children }) => <div style={{ overflowX: 'auto', margin: '0 0 0.8em' }}><table style={{ borderCollapse: 'collapse', fontSize: '0.95em' }}>{children}</table></div>,
  th: ({ children }) => <th style={{ border: LINE, padding: '5px 9px', textAlign: 'left', fontWeight: 600, background: 'color-mix(in srgb, var(--accent) 8%, transparent)' }}>{children}</th>,
  td: ({ children }) => <td style={{ border: LINE, padding: '5px 9px' }}>{children}</td>,
  a: ({ children, href }) => <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)' }}>{children}</a>,
  // Pictures in lessons are not a thing yet, and one written in would call out to a stranger's server.
  img: ({ alt }) => <>{alt}</>,
};
// One "~" is a tilde (HEAD~1, ~/projects), never a line through the words.
const PLUGINS: React.ComponentProps<typeof ReactMarkdown>['remarkPlugins'] = [[remarkGfm, { singleTilde: false }]];

/** Whatever goes wrong with the formatting, the words are still there. */
class Safe extends Component<{ plain: string; children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() { return this.state.broken ? <span style={{ whiteSpace: 'pre-wrap' }}>{this.props.plain}</span> : this.props.children; }
}

export function LessonText({ text, className, style }: { text: string; className?: string; style?: CSSProperties }) {
  return (
    <div className={`lesson-text ${className ?? ''}`} style={style}>
      <style>{'.lesson-text > :last-child { margin-bottom: 0 !important; } .lesson-text > :first-child { margin-top: 0 !important; } .lesson-pre .lesson-code { background: none !important; padding: 0 !important; font-size: 1em !important; overflow-wrap: normal !important; }'}</style>
      <Safe key={text} plain={text}>
        <ReactMarkdown remarkPlugins={PLUGINS} components={PARTS}>{lessonMarkdown(text)}</ReactMarkdown>
      </Safe>
    </div>
  );
}

/** One line inside a button: bold, italic and code only, so "- 5" stays "- 5". */
export function LessonLine({ text }: { text: string }) {
  return (
    <>
      {inlineParts(text).map((p, i) => (
        p.kind === 'code' ? <code key={i} style={inlineCode}>{p.text}</code>
          : p.kind === 'bold' ? <strong key={i}>{p.text}</strong>
            : p.kind === 'italic' ? <em key={i}>{p.text}</em>
              : <span key={i}>{p.text}</span>
      ))}
    </>
  );
}
