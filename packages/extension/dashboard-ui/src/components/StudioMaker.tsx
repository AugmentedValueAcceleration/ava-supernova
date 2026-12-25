import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Stop } from '@phosphor-icons/react';
import {
  MAKER_NAME, MEDIA_MAKERS, pickMaker, searchVoices, studioVoices, voiceSampleUrl,
  type MakerChoices, type MediaKind, type MediaMaker, type StudioVoice,
} from '@ava/core/creative';
import { post } from '../App';
import { t } from '../i18n';
import { Select } from './Select';

/**
 * Who makes the pictures, clips and voiceovers: the choice, what it costs, and
 * the voices to listen to. The IDE's copy is ide/src/components/StudioMaker.tsx:
 * keep the two in step. The rules are core's (creative/studio-panel.ts).
 */

export type MakerKeys = Record<MediaMaker, boolean>;

/** The choices, kept in ~/.ava with the other app's. Read again when the window comes back, in case they changed there. */
export function useMakers(keys: MakerKeys) {
  const [choices, setChoices] = useState<MakerChoices>({});
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const m = e.data as { type?: string; choices?: MakerChoices };
      if (m?.type === 'studio_makers') setChoices(m.choices ?? {});
    };
    const load = () => post({ type: 'studio_makers_load' });
    window.addEventListener('message', onMessage);
    window.addEventListener('focus', load);
    load();
    return () => { window.removeEventListener('message', onMessage); window.removeEventListener('focus', load); };
  }, []);
  const makerOf = (kind: MediaKind): MediaMaker => pickMaker(choices[kind], (m) => keys[m]) ?? 'qwen';
  const choose = (kind: MediaKind, maker: MediaMaker) => {
    setChoices((c) => ({ ...c, [kind]: maker }));
    post({ type: 'studio_maker_choose', kind, maker });
  };
  return { makerOf, choose };
}

/** "Made with", and what one costs. */
export function MadeWith({ maker, keys, cost, onChoose }: { maker: MediaMaker; keys: MakerKeys; cost: string; onChoose: (maker: MediaMaker) => void }) {
  return (
    <div>
      <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)] py-[5px]">
        <span>{t('dash.studio.made_with')}</span>
        <Select size="sm" className="w-[150px]" value={maker} onChange={(v) => onChoose(v as MediaMaker)}
          options={MEDIA_MAKERS.map((m) => ({
            value: m, label: MAKER_NAME[m], disabled: !keys[m],
            hint: keys[m] ? undefined : t('dash.studio.add_key', { maker: MAKER_NAME[m] }),
          }))} />
      </div>
      <p className="text-[10.5px] text-[var(--text-muted)] m-0 mt-1 leading-[1.5]">{cost} {t('dash.studio.cost.billed', { maker: MAKER_NAME[maker] })}</p>
    </div>
  );
}

/** Every voice this maker has for the language, each with a recording to hear first. */
export function VoicePicker({ maker, language, value, onChange }: { maker: MediaMaker; language: string; value: string; onChange: (id: string) => void }) {
  const [typed, setTyped] = useState('');
  const [playing, setPlaying] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const all = useMemo(() => studioVoices(maker, language), [maker, language]);
  const shown = useMemo(() => searchVoices(all, typed), [all, typed]);

  const stop = () => { audio.current?.pause(); audio.current = null; setPlaying(null); };
  // Another maker, another language or leaving the room: nothing keeps talking.
  useEffect(() => { setTyped(''); setFailed(false); return stop; }, [maker, language]);
  // The one picked is in view, whoever picked it.
  useEffect(() => {
    const box = list.current, row = box?.querySelector<HTMLElement>('[data-picked="true"]');
    if (!box || !row) return;
    const b = box.getBoundingClientRect(), r = row.getBoundingClientRect();
    if (r.top < b.top || r.bottom > b.bottom) box.scrollTop += r.top - b.top - 40;
  }, [value, maker, language]);

  const hear = (id: string) => {
    const same = playing === id;
    stop();
    setFailed(false);
    if (same) return;
    const a = new Audio(voiceSampleUrl(maker, id));
    audio.current = a;
    setPlaying(id);
    const over = (bad: boolean) => { if (audio.current !== a) return; audio.current = null; setPlaying(null); setFailed(bad); };
    a.onended = () => over(false);
    a.onerror = () => over(true);
    a.play().catch(() => over(true));
  };

  const row = (v: StudioVoice) => {
    const on = v.id === value;
    return (
      <div key={v.id} data-picked={on} className={`flex items-start gap-2 px-2 py-[6px] rounded-lg ${on ? 'bg-[var(--accent)]/12' : 'hover:bg-[var(--bg-input)]'}`}>
        <button type="button" onClick={() => hear(v.id)} aria-label={t(playing === v.id ? 'dash.studio.voice.stop_sample' : 'dash.studio.voice.hear', { voice: v.name })}
          title={t(playing === v.id ? 'dash.studio.voice.stop_sample' : 'dash.studio.voice.hear', { voice: v.name })}
          className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center cursor-pointer border ${playing === v.id ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--border-card)] text-[var(--text-secondary)] hover:text-[var(--accent)]'} bg-transparent p-0`}>
          {playing === v.id ? <Stop size={10} weight="fill" /> : <Play size={10} weight="fill" />}
        </button>
        <button type="button" onClick={() => onChange(v.id)} aria-pressed={on} className="flex-1 min-w-0 text-left bg-transparent border-none p-0 cursor-pointer">
          <span className={`block text-[12px] ${on ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'}`}>{v.name}</span>
          {v.about && <span className="block text-[10.5px] leading-[1.4] text-[var(--text-muted)]">{v.about}</span>}
        </button>
      </div>
    );
  };

  return (
    <div>
      <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t('dash.studio.voice.search')} aria-label={t('dash.studio.voice.search')}
        className="w-full px-3 py-[7px] rounded-lg text-[12px] outline-none bg-[var(--bg-input)] text-[var(--text-primary)] border border-[var(--border-card)] box-border" />
      <div ref={list} className="mt-2 max-h-[300px] overflow-y-auto rounded-lg border border-[var(--border-card)] p-1">
        {maker === 'qwen'
          ? (['neutral', 'accent', 'dialect'] as const).map((g) => {
            const rows = shown.filter((v) => v.group === g);
            return rows.length > 0 && (
              <div key={g}>
                <div className="px-2 pt-2 pb-1 text-[10px] text-[var(--text-muted)]">{t(`dash.studio.voice.group_${g}`)}</div>
                {rows.map(row)}
              </div>
            );
          })
          : shown.map(row)}
        {shown.length === 0 && <p className="text-[11px] text-[var(--text-muted)] m-0 p-2">{t('dash.studio.voice.no_match')}</p>}
      </div>
      {failed && <p role="status" className="text-[10.5px] text-[var(--text-muted)] mt-2 mb-0">{t('dash.studio.voice.sample_failed')}</p>}
    </div>
  );
}
