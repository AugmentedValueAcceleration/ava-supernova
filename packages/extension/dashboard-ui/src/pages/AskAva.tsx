import { useEffect, useRef, useState } from 'react';
import { tt } from '../i18n';
import { LessonText } from './LessonText';

/**
 * "Ask Ava" beside the step they are on. She knows the step and their answer so
 * far, and helps without giving it away. Asking changes nothing about how the
 * step is marked. The extension and the IDE each have this same file.
 */
interface Turn { q: string; a: string | null }

export function AskAva({ ask }: { ask: (question: string, before: Array<{ q: string; a: string }>) => Promise<string | null> }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [waiting, setWaiting] = useState<string | null>(null);
  const [text, setText] = useState('');
  const box = useRef<HTMLInputElement>(null);
  // A reply can arrive after they have moved on; the card is gone by then.
  const live = useRef(true);
  useEffect(() => { live.current = true; box.current?.focus(); return () => { live.current = false; }; }, []);

  const send = () => {
    const q = text.trim();
    if (!q || waiting !== null) return;
    setText('');
    setWaiting(q);
    void ask(q, turns.filter((x): x is { q: string; a: string } => x.a !== null)).catch(() => null).then((a) => {
      if (!live.current) return;
      setTurns((prev) => [...prev, { q, a }]);
      setWaiting(null);
      // Nothing came back: their question goes back in the box to send again.
      if (a === null) setText((now) => now || q);
    });
  };

  const said: Array<{ q: string; a: string | null | undefined }> = waiting !== null ? [...turns, { q: waiting, a: undefined }] : turns;
  return (
    <div style={{ marginTop: 14, borderRadius: 10, border: '1px solid color-mix(in srgb, var(--accent) 20%, transparent)', background: 'color-mix(in srgb, var(--accent) 5%, transparent)', padding: 12, fontSize: 12, lineHeight: 1.6 }}>
      <div aria-live="polite">
        {said.map((x, i) => (
          <div key={i} style={{ marginBottom: 10 }}>
            <p style={{ margin: 0, color: '#a6adc8' }}>{x.q}</p>
            {x.a
              ? <LessonText text={x.a} style={{ marginTop: 4, color: '#fff' }} />
              : <p style={{ margin: '4px 0 0', color: '#7f849c' }}>{x.a === undefined
                ? tt('ext.lesson.ask_waiting', 'Ava is thinking…')
                : tt('ext.lesson.ask_failed', "Ava couldn't answer just now. Try again, or check that a model is chosen.")}</p>}
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          ref={box}
          value={text}
          maxLength={1000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
          placeholder={tt('ext.lesson.ask_ph', 'What would you like to know about this step?')}
          aria-label={tt('ext.lesson.ask_ph', 'What would you like to know about this step?')}
          style={{ flex: 1, minWidth: 0, borderRadius: 8, border: '1px solid color-mix(in srgb, var(--accent) 18%, transparent)', background: 'rgba(17,17,27,0.6)', padding: '7px 10px', fontSize: 12, color: '#fff', outline: 'none', fontFamily: 'inherit' }}
        />
        <button
          type="button"
          disabled={!text.trim() || waiting !== null}
          onClick={send}
          style={{ borderRadius: 8, border: '1px solid color-mix(in srgb, var(--accent) 40%, transparent)', background: 'color-mix(in srgb, var(--accent) 12%, transparent)', color: 'var(--accent)', padding: '6px 14px', fontSize: 12, fontWeight: 600, cursor: !text.trim() || waiting !== null ? 'default' : 'pointer', opacity: !text.trim() || waiting !== null ? 0.5 : 1 }}
        >
          {tt('ext.lesson.ask_send', 'Ask')}
        </button>
      </div>
    </div>
  );
}

/** The quiet way in, at the foot of the card. */
export function AskAvaButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      style={{ background: 'transparent', border: 'none', padding: '6px 0', fontSize: 12, fontWeight: 500, color: 'var(--accent)', cursor: 'pointer' }}
    >
      {tt('ext.lesson.ask_ava', 'Ask Ava')}
    </button>
  );
}
