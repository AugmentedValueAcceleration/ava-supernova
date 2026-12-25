import { useEffect, useMemo, useRef, useState } from 'react';
import { post } from '../App';
import { tt, useLocale } from '../i18n';
import { Select } from './Select';
import { providerLabel } from '../chat/components/ModelSelector';
import {
  FLEET_SEATS, FLEET_OVERRIDE_TASKS, FLEET_TOOL_TASKS, SEAT_FOR_TASK, checkFleet, modelsForSeat, findListedModel, fleetKind, isLocalModelKey, fleetToText,
  type CustomFleet, type FleetSeat, type FleetProblem, type ListedModel, type FleetStart, type FleetImportPreview,
} from '@ava/core/fleets';
import type { FleetEdit, FleetsStatePayload, FleetImportPreviewPayload } from '../types/messages';

// ─── Settings → Fleets (plan 2026-12-09-custom-fleets, part 4) ───────────────
//
// Build a fleet from any models you have: your keys, your local models, or
// both. Four seats, each doing one job; Advanced sends one task elsewhere.
// Seats are checked as you pick, with the same rules the host uses
// (@ava/core/fleets), and the file is ~/.ava/fleets.json, shared with the IDE.
//
// Identical in the IDE (ide/src/components/FleetsSettings.tsx).

type Draft = FleetEdit;

const toDraft = (f: CustomFleet): Draft => ({ id: f.id, name: f.name, goodFor: f.goodFor, seats: { ...f.seats }, overrides: { ...(f.overrides ?? {}) }, team: f.team });

const SEAT_HINT: Record<FleetSeat, string> = {
  coordinator: 'Runs the conversation, plans, checks security and teaches.',
  builder: 'Writes and changes code, and designs.',
  vision: 'Reads the pictures you attach.',
  quick: 'Chat, brainstorming and quick replies in the rooms.',
};
const SEAT_NAME: Record<FleetSeat, string> = { coordinator: 'Coordinator', builder: 'Builder', vision: 'Vision', quick: 'Quick' };
const TASK_NAME: Record<string, string> = {
  coding: 'Coding', vision: 'Pictures', image_gen: 'Image making', design: 'Design', planning: 'Planning',
  chat: 'Chat', brainstorm: 'Brainstorming', security: 'Security', teach: 'Teaching', long_context: 'Long documents',
};
const IMAGE_GEN_NOTE = 'Pictures are made by Qwen or MiniMax with your key, whichever you chose in the Creative Studio; this model asks for them, so it needs to use tools.';
const KIND_NAME = { cloud: 'Cloud', local: 'Local', mixed: 'Mixed' } as const;

const PROBLEM: Record<string, string> = {
  empty: 'Choose a model for the Coordinator: it runs the conversation.',
  not_found: '{model} isn’t available. For a local model, load it on your server.',
  no_key: 'Needs your {provider} key.',
  needs_tools: 'This model can’t use tools, so it can’t do this job.',
  needs_vision: 'This model can’t read pictures.',
  uses_coordinator: 'Empty: the Coordinator does this job.',
  no_vision: 'No model in this fleet can read pictures, so attached images won’t be read.',
  small_window: 'Its window is {window} tokens, under 64K: Ava runs lean on it, with fewer tools.',
  quick_no_tools: 'This model can’t use tools: the rooms can talk on it but not save, and it can’t ask for pictures.',
  local_swap: '{count} local models take turns on one graphics card, which can be slow.',
  local_missing: '{model} isn’t on your local server right now: load it there. Until then, another seat does this job.',
};

/** A retired model moved to its replacement (part 5): shown until the fleet is next saved. */
const retiredText = (r: { fromName: string; toName: string }) =>
  tt('dash.fleets.retired', '{from} was retired, so this fleet now uses {to}. Save the fleet to keep it.').replace('{from}', r.fromName).replace('{to}', r.toName);

function problemText(p: FleetProblem): string {
  let s = tt(`dash.fleets.check.${p.code}`, PROBLEM[p.code] ?? p.code);
  for (const [k, v] of Object.entries(p.params ?? {})) {
    const shown = k === 'provider' ? providerLabel(String(v)) : k === 'window' ? Number(v).toLocaleString() : String(v);
    s = s.replace(`{${k}}`, shown);
  }
  return s;
}

const keyOf = (m: ListedModel) => `${m.provider}:${m.id}`;
const modelLabel = (m: ListedModel) => `${m.provider === 'generic' ? tt('dash.chat.local', 'Local') : providerLabel(m.provider)} · ${m.name}`;

function costText(models: readonly ListedModel[], key: string | null | undefined): string | null {
  if (!key) return null;
  if (isLocalModelKey(key)) return tt('dash.fleets.cost_free', 'Free: runs on your computer');
  const p = findListedModel(models, key)?.pricing;
  if (!p) return tt('dash.fleets.cost_unknown', 'Price not listed');
  return tt('dash.fleets.cost', '${in} in · ${out} out, per million tokens')
    .replace('{in}', p.inputPerMillion.toFixed(2)).replace('{out}', p.outputPerMillion.toFixed(2));
}

/** A seat's or a task's options: models that can do the job, the ones you can't reach greyed with why. */
function options(models: readonly ListedModel[], pool: readonly ListedModel[], current: string | null | undefined, empty: string) {
  const shown = pool.filter((m) => !m.hiddenFromPicker || keyOf(m) === current);
  const sorted = [...shown].sort((a, b) =>
    (a.available === b.available ? 0 : a.available ? -1 : 1)
    || (a.provider === 'generic' ? -1 : b.provider === 'generic' ? 1 : 0)
    || modelLabel(a).localeCompare(modelLabel(b)));
  const out: Array<{ value: string; label: string; disabled?: boolean; hint?: string }> = [{ value: '', label: empty }];
  for (const m of sorted) {
    out.push({
      value: keyOf(m), label: modelLabel(m),
      ...(m.available ? {} : { disabled: true, hint: tt('dash.fleets.check.no_key', PROBLEM.no_key).replace('{provider}', providerLabel(m.provider)) }),
    });
  }
  // A saved model that is no longer listed still shows, so the seat isn't silently blank.
  if (current && !findListedModel(models, current)) out.push({ value: current, label: current, disabled: true, hint: problemText({ level: 'block', code: 'not_found', params: { model: current } }) });
  return out;
}

function Problems({ list }: { list: FleetProblem[] | undefined }) {
  if (!list?.length) return null;
  return (
    <div className="mt-1 space-y-0.5">
      {list.map((p, i) => (
        <p key={i} className={`text-[11px] leading-snug ${p.level === 'block' ? 'text-[#f38ba8]' : 'text-[#f9e2af]'}`}>{problemText(p)}</p>
      ))}
    </div>
  );
}

const localName = (key: string) => key.slice(key.indexOf(':') + 1);

/**
 * A fleet someone shared as text (part 6; his call 9 Dec: text only). Paste
 * it, see what it needs on this computer, then add it. Nothing is saved
 * until "Add to my fleets".
 */
function FleetImport({ models, onClose, onAdd }: { models: readonly ListedModel[]; onClose: () => void; onAdd: (p: FleetImportPreview) => void }) {
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<FleetImportPreview | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type !== 'fleet_import_preview') return;
      setPreview(e.data as FleetImportPreviewPayload);
      setChecked(true);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const fleet = preview?.fleet ?? null;
  const check = fleet ? checkFleet(fleet, models) : null;
  const keys = fleet ? [...Object.values(fleet.seats), ...Object.values(fleet.overrides)].filter((k): k is string => !!k) : [];
  const missingKeys = [...new Set(keys.map((k) => findListedModel(models, k)).filter((m) => m && !m.available).map((m) => m!.provider))];
  const toDownload = (preview?.local ?? []).filter((m) => !m.to);
  const matched = (preview?.local ?? []).filter((m) => m.to && m.to !== m.from);
  const needsNothing = !missingKeys.length && !toDownload.length;
  // The summary above says what is missing; the seats below keep the other checks.
  const seatProblems = (list: FleetProblem[] | undefined) => list?.filter((p) => p.code !== 'no_key' && !(p.code === 'not_found' && isLocalModelKey(String(p.params?.model ?? ''))));
  const shownModel = (key: string | null | undefined) => {
    if (!key) return null;
    const m = findListedModel(models, key);
    return m ? modelLabel(m) : isLocalModelKey(key) ? `${tt('dash.chat.local', 'Local')} · ${localName(key)}` : key;
  };

  return (
    <div className="mt-4 rounded-lg border border-[var(--border-card)] p-3">
      <p className="mb-2 text-sm font-semibold">{tt('dash.fleets.import', 'Import a fleet')}</p>
      <p className="mb-2 text-[11px] text-[var(--text-muted)]">{tt('dash.fleets.import_hint', 'Paste a fleet someone shared. It starts with “Ava fleet:”. Nothing is saved until you add it.')}</p>
      <textarea
        className="h-36 w-full rounded-lg border border-[var(--border-input)] bg-[var(--bg-input)] px-3 py-2 font-mono text-xs text-white outline-none transition focus:border-[var(--accent)]"
        value={text}
        onChange={(e) => { setText(e.target.value); setChecked(false); setPreview(null); }}
      />
      {checked && !fleet && <p className="mt-2 text-xs text-[#f38ba8]">{tt('dash.fleets.import_not_fleet', 'That isn’t a fleet. Paste the text from Copy as text: it starts with “Ava fleet:”.')}</p>}
      {fleet && check && (
        <div className="mt-3">
          <p className="text-sm">✦ {fleet.name} <span className="ml-1 text-[11px] text-[var(--accent)]">{tt(`dash.fleets.kind.${fleetKind(fleet)}`, KIND_NAME[fleetKind(fleet)])}</span></p>
          {fleet.goodFor && <p className="text-[11px] text-[var(--text-muted)]">{fleet.goodFor}</p>}
          <p className="mt-3 text-xs font-semibold">{tt('dash.fleets.import_needs', 'What it needs on this computer')}</p>
          <div className="mt-1 space-y-0.5 text-[11px] leading-snug">
            {needsNothing && <p className="text-[#a6e3a1]">{tt('dash.fleets.import_ready', 'Everything it needs is here.')}</p>}
            {missingKeys.map((p) => <p key={p} className="text-[#f9e2af]">{tt('dash.fleets.check.no_key', PROBLEM.no_key).replace('{provider}', providerLabel(p))}</p>)}
            {toDownload.map((m) => <p key={m.from} className="text-[#f9e2af]">{tt('dash.fleets.import_download', '{model} isn’t on your computer: download it in Ollama or LM Studio, then load it.').replace('{model}', localName(m.from))}</p>)}
            {matched.map((m) => <p key={m.from} className="text-[var(--text-muted)]">{tt('dash.fleets.import_matched', 'Uses your {mine} for {theirs}.').replace('{mine}', localName(m.to!)).replace('{theirs}', localName(m.from))}</p>)}
            {(preview?.retired ?? []).map((r, i) => <p key={i} className="text-[var(--text-muted)]">{tt('dash.fleets.import_retired', '{from} was retired, so it uses {to}.').replace('{from}', r.fromName).replace('{to}', r.toName)}</p>)}
          </div>
          <div className="mt-2 divide-y divide-[var(--border-card)]">
            {FLEET_SEATS.map((seat) => (
              <div key={seat} className="py-2">
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <span><span className="font-semibold">{tt(`dash.fleets.seat.${seat}`, SEAT_NAME[seat])}</span>{' · '}{shownModel(fleet.seats[seat]) ?? tt('dash.fleets.seat_empty', 'Empty (the Coordinator does it)')}</span>
                  <span className="text-[11px] text-[var(--text-muted)]">{costText(models, fleet.seats[seat])}</span>
                </div>
                <Problems list={seatProblems(check.seats[seat])} />
              </div>
            ))}
            {FLEET_OVERRIDE_TASKS.filter((t) => fleet.overrides[t]).map((task) => (
              <div key={task} className="py-2">
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <span><span className="font-semibold">{tt(`dash.fleets.task.${task}`, TASK_NAME[task])}</span>{' · '}{shownModel(fleet.overrides[task])}</span>
                  <span className="text-[11px] text-[var(--text-muted)]">{costText(models, fleet.overrides[task])}</span>
                </div>
                <Problems list={seatProblems(check.overrides[task])} />
              </div>
            ))}
          </div>
          <Problems list={check.fleet} />
        </div>
      )}
      <div className="mt-3 flex justify-end gap-2">
        <button onClick={onClose} className="rounded-lg border border-[var(--border-card)] px-3 py-1.5 text-xs text-[var(--text-secondary)]">{tt('dash.profiles.cancel', 'Cancel')}</button>
        {fleet
          ? <button onClick={() => onAdd(preview!)} className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white">{tt('dash.fleets.import_add', 'Add to my fleets')}</button>
          : <button onClick={() => post({ type: 'fleet_import_preview', text })} disabled={!text.trim()} className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{tt('dash.fleets.import_check', 'Check it')}</button>}
      </div>
    </div>
  );
}

export function FleetsSettings() {
  useLocale();
  const [data, setData] = useState<FleetsStatePayload | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newFrom, setNewFrom] = useState<FleetStart>('suggest');
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  // The editor opens on the reply to OUR create and closes on the reply to OUR
  // save, never on a refresh while editing (the IDE changing the same file).
  const awaiting = useRef<'create' | 'save' | 'import' | null>(null);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type !== 'fleets_state') return;
      const d = e.data as FleetsStatePayload;
      setData(d);
      const was = awaiting.current;
      awaiting.current = null;
      setProblem(d.error ?? null);
      if (d.error) return;
      if (was === 'save') setEditing(null);
      if (was === 'import') setImporting(false);
      if ((was === 'create' || was === 'import') && d.createdId) {
        const f = d.fleets.find((x) => x.id === d.createdId);
        if (f) { setEditing(toDraft(f)); setNewName(''); }
      }
    };
    window.addEventListener('message', onMessage);
    post({ type: 'fleets_list' });
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const check = useMemo(() => (editing && data ? checkFleet(editing, data.models) : null), [editing, data]);
  if (!data) return null;

  // ── The editor ──────────────────────────────────────────────────────────
  if (editing && check) {
    const kind = fleetKind(editing);
    const setSeat = (seat: FleetSeat, v: string) => setEditing({ ...editing, seats: { ...editing.seats, [seat]: v || null } });
    const setOverride = (task: string, v: string) => {
      const next = { ...(editing.overrides ?? {}) } as Record<string, string>;
      if (v) next[task] = v; else delete next[task];
      setEditing({ ...editing, overrides: next });
    };
    const visionKey = editing.seats.vision ?? (findListedModel(data.models, editing.seats.coordinator ?? '')?.supportsVision ? editing.seats.coordinator : null);
    const cloudReadsPictures = kind === 'mixed' && !!visionKey && !isLocalModelKey(visionKey);
    const save = () => {
      if (!editing.name.trim()) { setProblem(tt('dash.fleets.need_name', 'Give the fleet a name.')); return; }
      awaiting.current = 'save';
      post({ type: 'fleet_save', fleet: { ...editing, name: editing.name.trim() } });
    };

    return (
      <div>
        <div className="mb-3 flex items-center gap-2">
          <input
            className="flex-1 rounded-lg border border-[var(--border-input)] bg-[var(--bg-input)] px-4 py-2.5 text-sm text-white outline-none transition focus:border-[var(--accent)]"
            placeholder={tt('dash.fleets.name_placeholder', 'Fleet name, e.g. Local coder')}
            value={editing.name}
            maxLength={60}
            onChange={(e) => setEditing({ ...editing, name: e.target.value })}
          />
          <span className="rounded bg-[color-mix(in_srgb,var(--accent)_18%,transparent)] px-2 py-1 text-[11px] text-[var(--accent)]">
            {tt(`dash.fleets.kind.${kind}`, KIND_NAME[kind])}
          </span>
        </div>
        {(data.retired[editing.id] ?? []).map((r, i) => <p key={i} className="mb-2 text-[11px] leading-snug text-[#f9e2af]">{retiredText(r)}</p>)}
        <input
          className="mb-4 w-full rounded-lg border border-[var(--border-input)] bg-[var(--bg-input)] px-4 py-2 text-xs text-white outline-none transition focus:border-[var(--accent)]"
          placeholder={tt('dash.fleets.good_for', 'What it’s good for (optional)')}
          value={editing.goodFor ?? ''}
          maxLength={120}
          onChange={(e) => setEditing({ ...editing, goodFor: e.target.value })}
        />

        <div className="divide-y divide-[var(--border-card)]">
          {FLEET_SEATS.map((seat) => {
            const empty = seat === 'coordinator' ? tt('dash.fleets.choose', 'Choose a model')
              : seat === 'vision' ? tt('dash.fleets.vision_empty', 'Empty (the Coordinator reads pictures, if it can)')
              : tt('dash.fleets.seat_empty', 'Empty (the Coordinator does it)');
            const cost = costText(data.models, editing.seats[seat]);
            return (
              <div key={seat} className="py-3">
                <div className="mb-1.5 flex items-baseline justify-between gap-3">
                  <p className="text-sm font-semibold">{tt(`dash.fleets.seat.${seat}`, SEAT_NAME[seat])}</p>
                  {cost && <p className="text-[11px] text-[var(--text-muted)]">{cost}</p>}
                </div>
                <p className="mb-2 text-[11px] text-[var(--text-muted)]">{tt(`dash.fleets.seat_hint.${seat}`, SEAT_HINT[seat])}</p>
                <Select
                  value={editing.seats[seat] ?? ''}
                  onChange={(v) => setSeat(seat, v)}
                  options={options(data.models, modelsForSeat(seat, data.models), editing.seats[seat], empty)}
                />
                <Problems list={check.seats[seat]} />
                {seat === 'vision' && cloudReadsPictures && (
                  <p className="mt-1 text-[11px] leading-snug text-[var(--text-muted)]">
                    {tt('dash.fleets.cloud_vision_note', 'Pictures you attach go to this cloud model to be read, even though the rest of the fleet runs on your computer.')}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <label className="mt-2 flex cursor-pointer items-start gap-3 rounded-lg border border-[var(--border-card)] p-3">
          <input type="checkbox" className="mt-0.5 accent-[var(--accent)]" checked={editing.team} onChange={(e) => setEditing({ ...editing, team: e.target.checked })} />
          <span>
            <span className="block text-sm">{tt('dash.fleets.team', 'Specialist team')}</span>
            <span className="block text-[11px] leading-snug text-[var(--text-muted)]">
              {tt('dash.fleets.team_hint', 'Planning, security, brainstorming and teaching get a team of specialists, each on this fleet’s seats.')}
              {kind !== 'cloud' && <> {tt('dash.fleets.team_local', 'Off to start with: on one graphics card the team takes turns, which is slow.')}</>}
            </span>
          </span>
        </label>

        <button onClick={() => setAdvancedOpen(!advancedOpen)} className="mt-4 text-xs text-[var(--accent)]">
          {advancedOpen ? '▾' : '▸'} {tt('dash.fleets.advanced', 'Advanced: send a task to another model')}
        </button>
        {advancedOpen && (
          <div className="mt-2 divide-y divide-[var(--border-card)]">
            {FLEET_OVERRIDE_TASKS.map((task) => {
              const seat = SEAT_FOR_TASK[task];
              const seatModel = findListedModel(data.models, editing.seats[seat] ?? '') ?? findListedModel(data.models, editing.seats.coordinator ?? '');
              const pool = data.models.filter((m) => (task === 'vision' ? m.supportsVision === true : FLEET_TOOL_TASKS.has(task) ? m.supportsToolCalls !== false : true));
              const current = (editing.overrides as Record<string, string> | undefined)?.[task];
              return (
                <div key={task} className="grid items-start gap-3 py-2" style={{ gridTemplateColumns: 'minmax(0, 9rem) minmax(0, 1fr)' }}>
                  <p className="pt-2 text-xs">{tt(`dash.fleets.task.${task}`, TASK_NAME[task])}</p>
                  <div>
                    <Select
                      size="sm"
                      value={current ?? ''}
                      onChange={(v) => setOverride(task, v)}
                      options={options(data.models, pool, current, tt('dash.fleets.advanced_seat', 'Its seat ({model})').replace('{model}', seatModel?.name ?? '—'))}
                    />
                    <Problems list={check.overrides[task]} />
                    {task === 'image_gen' && <p className="mt-1 text-[11px] leading-snug text-[var(--text-muted)]">{tt('dash.fleets.image_gen_note', IMAGE_GEN_NOTE)}</p>}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <Problems list={check.fleet} />
        {problem && <p className="mt-4 text-xs text-[#f38ba8]">{problem}</p>}
        {!check.ok && <p className="mt-4 text-[11px] text-[var(--text-muted)]">{tt('dash.fleets.blocked_hint', 'You can save it now and finish later: it shows in the model list once nothing above is red.')}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={() => { setEditing(null); setProblem(null); }} className="rounded-lg border border-[var(--border-card)] px-3 py-1.5 text-xs text-[var(--text-secondary)]">
            {tt('dash.profiles.cancel', 'Cancel')}
          </button>
          <button onClick={save} className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white">
            {tt('dash.fleets.save', 'Save fleet')}
          </button>
        </div>
      </div>
    );
  }

  // ── The list ────────────────────────────────────────────────────────────
  const startOptions = [
    { value: 'suggest', label: tt('dash.fleets.from.suggest', 'Ava’s suggestion, from what you have'),
      ...(data.suggestion ? {} : { disabled: true, hint: tt('dash.fleets.from.suggest_none', 'Add a key or a local model first.') }) },
    { value: 'auto', label: tt('dash.fleets.from.auto', 'Copy Maestro') },
    { value: 'supernova', label: tt('dash.fleets.from.supernova', 'Copy Supernova') },
    { value: 'aurora', label: tt('dash.fleets.from.aurora', 'Copy Aurora') },
    { value: 'empty', label: tt('dash.fleets.from.empty', 'Start empty') },
  ];
  const from: FleetStart = newFrom === 'suggest' && !data.suggestion ? 'empty' : newFrom;
  const create = () => {
    setProblem(null);
    awaiting.current = 'create';
    post({ type: 'fleet_create', name: newName.trim() || tt('dash.fleets.default_name', 'My fleet'), from });
  };

  return (
    <div>
      <p className="mb-3 text-xs text-[var(--text-muted)]">
        {tt('dash.fleets.hint', 'Build a fleet from any models you have: your keys, your local models, or both. Each seat does one job.')}
      </p>
      {data.fleets.length > 0 && (
        <div className="mb-4 divide-y divide-[var(--border-card)] rounded-lg border border-[var(--border-card)]">
          {data.fleets.map((f) => {
            const ok = checkFleet(f, data.models).ok;
            const kind = fleetKind(f);
            const inUse = data.activeModel === `fleet:${f.id}`;
            return (
              <div key={f.id} className="flex items-center gap-3 px-3 py-2 text-xs">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">✦ {f.name}</span>
                  <span className="block text-[11px] text-[var(--text-muted)]">
                    {tt(`dash.fleets.kind.${kind}`, KIND_NAME[kind])}
                    {' · '}
                    <span className={ok ? 'text-[#a6e3a1]' : 'text-[#f9e2af]'}>{ok ? tt('dash.fleets.ready', 'Ready') : tt('dash.fleets.needs_fix', 'Needs a fix')}</span>
                    {f.goodFor ? ` · ${f.goodFor}` : ''}
                  </span>
                  {(data.retired[f.id] ?? []).map((r, i) => <span key={i} className="block text-[11px] leading-snug text-[#f9e2af]">{retiredText(r)}</span>)}
                </span>
                {confirmDelete === f.id ? (
                  <>
                    <span className="text-[var(--text-muted)]">{tt('dash.profiles.delete_q', 'Delete it?')}</span>
                    <button onClick={() => { post({ type: 'fleet_delete', id: f.id }); setConfirmDelete(null); }} className="text-[#f38ba8]">{tt('dash.profiles.delete_yes', 'Yes, delete')}</button>
                    <button onClick={() => setConfirmDelete(null)} className="text-[var(--text-muted)]">{tt('dash.profiles.cancel', 'Cancel')}</button>
                  </>
                ) : (
                  <>
                    {inUse
                      ? <span className="rounded bg-[color-mix(in_srgb,var(--accent)_18%,transparent)] px-1.5 py-0.5 text-[10px] text-[var(--accent)]">{tt('dash.fleets.in_use', 'In use')}</span>
                      : ok && <button onClick={() => post({ type: 'switch_model', modelId: `fleet:${f.id}` })} className="text-[var(--accent)]">{tt('dash.fleets.use', 'Use')}</button>}
                    <button
                      onClick={() => { void navigator.clipboard?.writeText(fleetToText(f, data.models)).then(() => { setCopied(f.id); setTimeout(() => setCopied((c) => (c === f.id ? null : c)), 1500); }); }}
                      className="text-[var(--accent)]"
                    >
                      {copied === f.id ? tt('dash.fleets.copied', 'Copied') : tt('dash.fleets.copy_text', 'Copy as text')}
                    </button>
                    <button onClick={() => { setProblem(null); setAdvancedOpen(false); setEditing(toDraft(f)); }} className="text-[var(--accent)]">{tt('dash.profiles.edit', 'Edit')}</button>
                    <button onClick={() => setConfirmDelete(f.id)} className="text-[var(--text-muted)]">{tt('dash.profiles.delete', 'Delete')}</button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="min-w-[10rem] flex-1 rounded-lg border border-[var(--border-input)] bg-[var(--bg-input)] px-3 py-2 text-sm text-white outline-none transition focus:border-[var(--accent)]"
          placeholder={tt('dash.fleets.new_name', 'New fleet name')}
          value={newName}
          maxLength={60}
          onChange={(e) => setNewName(e.target.value)}
        />
        <Select className="min-w-[14rem] flex-1" value={from} onChange={(v) => setNewFrom(v as FleetStart)} options={startOptions} />
        <button onClick={create} className="rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white">
          {tt('dash.fleets.create', 'Create')}
        </button>
      </div>
      {importing
        ? <FleetImport
            models={data.models}
            onClose={() => setImporting(false)}
            onAdd={(p) => { setProblem(null); awaiting.current = 'import'; post({ type: 'fleet_import', fleet: p.fleet! }); }}
          />
        : <button onClick={() => { setProblem(null); setImporting(true); }} className="mt-3 text-xs text-[var(--accent)]">{tt('dash.fleets.import', 'Import a fleet')}</button>}
      {problem && <p className="mt-3 text-xs text-[#f38ba8]">{problem}</p>}
    </div>
  );
}
