import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { post } from '../App';
import { tt, useLocale } from '../i18n';
import { Select } from './Select';
import { NumberField } from '../chat/components/NumberField';
import type { ModelProfileDraft, ModelProfileFleetRow, ModelProfileModelRow, ModelProfileSetting, ModelProfilesPayload } from '../types/messages';

// ─── Model profiles (plan 2026-12-07-model-profiles) ─────────────────────────
//
// Named sets of per-model settings: a temperature and a max-tokens cap for
// each single model, and one setting per fleet. One is active, or none (each
// model's own defaults). The file lives in ~/.ava and is shared with the IDE;
// core applies the active profile on every user-facing call, so what this
// screen shows is what is sent: models whose temperature is fixed, ignored or
// rejected by their provider say so and cannot be set.
//
// Identical in the IDE (ide/src/components/ModelProfiles.tsx).

type Inputs = Record<string, { t: string; m: string }>;

const fmt = (n: number) => n.toLocaleString('en-GB');

function toInputs(map: Record<string, ModelProfileSetting>): Inputs {
  const out: Inputs = {};
  for (const [k, v] of Object.entries(map)) out[k] = { t: v.temperature?.toString() ?? '', m: v.maxTokens?.toString() ?? '' };
  return out;
}

/** Blank = default. Returns null and a message when a value can't be used. */
function fromInputs(inputs: Inputs, rangeOf: (key: string) => { min: number; max: number } | null): { map: Record<string, ModelProfileSetting>; error: string | null } {
  const map: Record<string, ModelProfileSetting> = {};
  for (const [k, { t, m }] of Object.entries(inputs)) {
    const s: ModelProfileSetting = {};
    if (t.trim()) {
      const v = Number(t);
      const r = rangeOf(k);
      if (!r || !Number.isFinite(v)) return { map, error: tt('dash.profiles.bad_temp', 'A temperature is not a number.') };
      if (v < r.min || v > r.max) return { map, error: tt('dash.profiles.temp_range', 'A temperature is outside its model’s range ({min}–{max}).').replace('{min}', String(r.min)).replace('{max}', String(r.max)) };
      s.temperature = v;
    }
    if (m.trim()) {
      const v = Number(m);
      if (!Number.isInteger(v) || v < 1) return { map, error: tt('dash.profiles.bad_max', 'Max tokens must be a whole number.') };
      s.maxTokens = v;
    }
    if (s.temperature !== undefined || s.maxTokens !== undefined) map[k] = s;
  }
  return { map, error: null };
}

/**
 * The widest placeholder in each number column, measured in the boxes' own
 * font, plus each box's own chrome (border, chevrons, padding). A fixed column
 * cut "Default (0–2)" off, and longer in most languages ("За замовчуванням
 * (0–2)"), so the columns size to whatever the text is.
 */
function fitColumns(root: HTMLElement): [number, number] {
  const out: [number, number] = [0, 0];
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;left:-9999px;top:0';
  document.body.appendChild(probe);
  root.querySelectorAll<HTMLElement>('[data-profile-row]').forEach(row => {
    [1, 2].forEach((child, i) => {
      const box = row.children[child] as HTMLElement | undefined;
      const input = box?.querySelector('input');
      if (!box || !input || !input.placeholder) return;
      const cs = getComputedStyle(input);
      probe.style.fontFamily = cs.fontFamily;
      probe.style.fontSize = cs.fontSize;
      probe.style.fontWeight = cs.fontWeight;
      probe.style.letterSpacing = cs.letterSpacing;
      probe.textContent = input.placeholder;
      const chrome = box.getBoundingClientRect().width - input.clientWidth;
      const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      out[i] = Math.max(out[i], Math.ceil(probe.getBoundingClientRect().width + pad + chrome) + 2);
    });
  });
  probe.remove();
  return out;
}

export function ModelProfiles() {
  const locale = useLocale();
  const editorRef = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState<[number, number]>([0, 0]);
  const [data, setData] = useState<ModelProfilesPayload | null>(null);
  const [editing, setEditing] = useState<{ id?: string; name: string; models: Inputs; fleets: Inputs } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  // The editor closes on the reply to ITS save, never on a refresh that
  // arrives while editing (the IDE changing the same file).
  const awaitingSave = useRef(false);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type !== 'model_profiles') return;
      const d = e.data as ModelProfilesPayload;
      setData(d);
      if (awaitingSave.current) {
        awaitingSave.current = false;
        setProblem(d.error ?? null);
        if (!d.error) setEditing(null);
      } else if (d.error) {
        setProblem(d.error);
      }
    };
    window.addEventListener('message', onMessage);
    post({ type: 'model_profiles_list' });
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const groups = useMemo(() => {
    const out: Array<{ label: string; rows: ModelProfileModelRow[] }> = [];
    for (const r of data?.models ?? []) {
      // Local models are not a vendor; their group name is a word, so it is translated.
      const label = r.provider === 'generic' ? tt('dash.chat.local', 'Local') : r.providerLabel;
      const g = out.find(x => x.label === label);
      if (g) g.rows.push(r); else out.push({ label, rows: [r] });
    }
    return out;
  }, [data, locale]);

  const isEditing = editing !== null;
  useLayoutEffect(() => {
    const root = editorRef.current;
    if (!root) return;
    const measure = () => {
      const next = fitColumns(root);
      setCols(prev => (prev[0] === next[0] && prev[1] === next[1] ? prev : next));
    };
    measure();
    document.fonts?.ready.then(measure).catch(() => {});
  }, [isEditing, data, locale]);
  const gridCols = { gridTemplateColumns: `minmax(0, 1fr) max(7rem, ${cols[0]}px) max(9rem, ${cols[1]}px)` };

  if (!data) return null;

  const startNew = () => { setProblem(null); setEditing({ name: '', models: {}, fleets: {} }); };
  const startEdit = (p: ModelProfilesPayload['profiles'][number]) => {
    setProblem(null);
    setEditing({ id: p.id, name: p.name, models: toInputs(p.models), fleets: toInputs(p.fleets) });
  };

  const save = () => {
    if (!editing) return;
    const modelRange = (k: string) => { const r = data.models.find(x => x.key === k)?.temperature; return r && 'min' in r ? r : null; };
    const models = fromInputs(editing.models, modelRange);
    const fleets = fromInputs(editing.fleets, () => ({ min: 0, max: 2 }));
    const error = models.error ?? fleets.error ?? (editing.name.trim() ? null : tt('dash.profiles.need_name', 'Give the profile a name.'));
    if (error) { setProblem(error); return; }
    const profile: ModelProfileDraft = { ...(editing.id ? { id: editing.id } : {}), name: editing.name.trim(), models: models.map, fleets: fleets.map };
    awaitingSave.current = true;
    post({ type: 'model_profile_save', profile });
  };

  // ── The editor ──────────────────────────────────────────────────────────
  if (editing) {
    const set = (which: 'models' | 'fleets', key: string, field: 't' | 'm', v: string) =>
      setEditing(e => e && ({ ...e, [which]: { ...e[which], [key]: { ...(e[which][key] ?? { t: '', m: '' }), [field]: v } } }));

    const row = (which: 'models' | 'fleets', key: string, name: string, temp: ModelProfileModelRow['temperature'] | 'fleet', maxPlaceholder: string, note?: string) => {
      const v = editing[which][key] ?? { t: '', m: '' };
      const range = temp === 'fleet' ? { min: 0, max: 2 } : temp && 'min' in temp ? temp : null;
      const why = temp === 'fleet' ? null : temp && 'fixed' in temp ? tt(`dash.profiles.fixed.${key.split(':')[0]}`, temp.fixed) : temp === null ? tt('dash.profiles.temp_unknown', 'Not confirmed for this model yet, so it is never sent.') : null;
      return (
        <div key={key} data-profile-row className="grid items-start gap-3 py-2" style={gridCols}>
          <div className="min-w-0">
            <p className="truncate text-sm">{name}</p>
            {(note || why) && <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">{note ?? why}</p>}
          </div>
          <NumberField
            widthClass="w-full"
            boxClass="bg-[var(--bg-input)] font-mono"
            inputMode="decimal"
            step={0.1}
            min={range?.min ?? 0}
            max={range?.max}
            disabled={!range}
            value={range ? v.t : ''}
            placeholder={range ? `${tt('dash.profiles.default', 'Default')} (${range.min}–${range.max})` : '—'}
            title={why ?? undefined}
            onChange={next => set(which, key, 't', next)}
          />
          <NumberField
            widthClass="w-full"
            boxClass="bg-[var(--bg-input)] font-mono"
            step={1024}
            min={1}
            value={v.m}
            placeholder={maxPlaceholder}
            onChange={next => set(which, key, 'm', next)}
          />
        </div>
      );
    };

    return (
      <div ref={editorRef}>
        <input
          className="mb-4 w-full rounded-lg border border-[var(--border-input)] bg-[var(--bg-input)] px-4 py-2.5 text-sm text-white outline-none transition focus:border-[var(--accent)]"
          placeholder={tt('dash.profiles.name_placeholder', 'Profile name, e.g. Precise coding')}
          value={editing.name}
          maxLength={60}
          onChange={e => setEditing({ ...editing, name: e.target.value })}
        />
        <p className="mb-3 text-xs text-[var(--text-muted)]">
          {tt('dash.profiles.editor_hint', 'Leave a box empty to keep that model’s own default. Max tokens is a cap: it can lower a model’s limit, never raise it, and a thinking model never goes under {floor}, because its thinking counts against the cap.').replace('{floor}', fmt(data.thinkingFloor))}
        </p>

        <div style={gridCols} className="grid gap-3 px-0 pb-1 text-[10px] font-semibold uppercase tracking-[1.2px] text-[var(--text-muted)]">
          <span />
          <span>{tt('dash.profiles.temperature', 'Temperature')}</span>
          <span>{tt('dash.profiles.max_tokens', 'Max tokens')}</span>
        </div>

        <p className="mt-2 text-xs font-semibold text-[var(--text-secondary)]">{tt('dash.profiles.fleets', 'Fleets')}</p>
        <div className="divide-y divide-[var(--border-card)]">
          {data.fleets.map((f: ModelProfileFleetRow) => row('fleets', f.key, f.name, 'fleet', tt('dash.profiles.each_max', 'Each model’s max'), tt(f.key.startsWith('fleet:') ? 'dash.profiles.fleet_note.custom' : `dash.profiles.fleet_note.${f.key}`, f.note)))}
        </div>

        {groups.map(g => (
          <div key={g.label}>
            <p className="mt-4 text-xs font-semibold text-[var(--text-secondary)]">{g.label}</p>
            <div className="divide-y divide-[var(--border-card)]">
              {g.rows.map(r => row('models', r.key, r.name, r.temperature, `${tt('dash.profiles.max', 'Max')} ${fmt(r.maxOutputTokens)}`))}
            </div>
          </div>
        ))}

        {problem && <p className="mt-4 text-xs text-[#f38ba8]">{problem}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={() => { setEditing(null); setProblem(null); }} className="rounded-lg border border-[var(--border-card)] px-3 py-1.5 text-xs text-[var(--text-secondary)]">
            {tt('dash.profiles.cancel', 'Cancel')}
          </button>
          <button onClick={save} className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white">
            {tt('dash.profiles.save', 'Save profile')}
          </button>
        </div>
      </div>
    );
  }

  // ── The picker ──────────────────────────────────────────────────────────
  const NONE = '__none__';
  return (
    <div>
      <p className="text-sm font-semibold">{tt('dash.profiles.title', 'Model profile')}</p>
      <p className="mb-3 mt-0.5 text-xs text-[var(--text-muted)]">
        {tt('dash.profiles.hint', 'Temperature and max response tokens, set per model and per fleet. With no profile, every model uses its own defaults.')}
      </p>
      <div className="flex items-center gap-2">
        <Select
          className="flex-1"
          value={data.activeId ?? NONE}
          onChange={v => post({ type: 'model_profile_activate', id: v === NONE ? null : v })}
          options={[{ value: NONE, label: tt('dash.profiles.none', 'None (model defaults)') }, ...data.profiles.map(p => ({ value: p.id, label: p.name }))]}
        />
        <button onClick={startNew} className="rounded-lg border border-[var(--border-card)] px-3 py-2 text-xs text-[var(--text-secondary)]">
          {tt('dash.profiles.new', 'New profile')}
        </button>
      </div>
      {data.profiles.length > 0 && (
        <div className="mt-3 divide-y divide-[var(--border-card)] rounded-lg border border-[var(--border-card)]">
          {data.profiles.map(p => (
            <div key={p.id} className="flex items-center gap-3 px-3 py-2 text-xs">
              <span className="flex-1 truncate text-sm">
                {p.name}
                {p.id === data.activeId && <span className="ml-2 rounded bg-[color-mix(in_srgb,var(--accent)_18%,transparent)] px-1.5 py-0.5 text-[10px] text-[var(--accent)]">{tt('dash.profiles.active', 'Active')}</span>}
              </span>
              {confirmDelete === p.id ? (
                <>
                  <span className="text-[var(--text-muted)]">{tt('dash.profiles.delete_q', 'Delete it?')}</span>
                  <button onClick={() => { post({ type: 'model_profile_delete', id: p.id }); setConfirmDelete(null); }} className="text-[#f38ba8]">{tt('dash.profiles.delete_yes', 'Yes, delete')}</button>
                  <button onClick={() => setConfirmDelete(null)} className="text-[var(--text-muted)]">{tt('dash.profiles.cancel', 'Cancel')}</button>
                </>
              ) : (
                <>
                  <button onClick={() => startEdit(p)} className="text-[var(--accent)]">{tt('dash.profiles.edit', 'Edit')}</button>
                  <button onClick={() => setConfirmDelete(p.id)} className="text-[var(--text-muted)]">{tt('dash.profiles.delete', 'Delete')}</button>
                </>
              )}
            </div>
          ))}
        </div>
      )}
      {problem && <p className="mt-3 text-xs text-[#f38ba8]">{problem}</p>}
    </div>
  );
}
