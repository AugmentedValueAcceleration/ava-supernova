import { useEffect, useMemo, useRef, useState } from 'react';
import { groupFinals } from '@ava/core/creative';
import { post } from '../App';
import { studioTalkOn } from '../lib/studio-talk';
import { tt } from '../i18n';
import { useBlenderLive, setBlenderLive, blenderRoomName, blenderLiveLine } from '../lib/blender-live';
import type { DesignModelSummary } from '../types/messages';

import { LazyModelViewer } from './LazyModelViewer';
import { Select } from './Select';
import { MissingApp } from './MissingApp';
import { FolderPicker, PlanChip, useLibraryFolders } from '../pages/LibraryFolders';

// ─── The Blender (Headless) room's stage ───────────────────────────────────────
//
// The brief card and the model, side by side. Ava researches and proposes the
// brief (design_propose_model_brief); it lands here; he questions it with her
// in the dock, edits it on the card if he wants, and AGREES it here — the only
// place a brief becomes agreed, and design_build_model refuses until it is.
// Then each build lands in the viewer as she works.
//
// Models come from the host (list_models → models_listed), which follows every
// model's brief.json and the creative index, so the card and the viewer update
// on their own while Ava works.

/** What differs between the two rooms. Everything else — the brief card, the
 *  agreement, the picker — is one component, so the rules cannot drift. */
const ROOMS = {
  blender: {
    list: 'list_models', listed: 'models_listed', agree: 'agree_model_brief', save: 'save_model_brief',
    titleKey: 'dash.studio.model.title', title: 'Blender (Headless)',
    subtitleKey: 'dash.studio.model.subtitle', subtitle: 'Built in Blender on your computer — free. The brief comes first: Ava researches it, you agree it, then you build it together.',
    openKey: 'library.model.open_in_blender', open: 'Open in Blender',
    emptySub: 'Pick what you\u2019re making, then tell Ava what you want to see. She researches the rest and puts a brief here for you to question and agree before anything is built.',
  },
  gimp: {
    list: 'list_image_work', listed: 'image_work_listed', agree: 'agree_image_brief', save: 'save_image_brief',
    titleKey: 'dash.studio.gimp.title', title: 'GIMP (Headless)',
    subtitleKey: 'dash.studio.gimp.subtitle', subtitle: 'Made in GIMP on your computer — free. The brief comes first, and you keep layered files you can open and change yourself.',
    openKey: 'library.gimp.open_in_gimp', open: 'Open in GIMP',
    emptySub: 'Logos, icons, game UI, sprites, textures, web graphics. She\u2019ll put a brief here for you to question and agree before anything is made.',
  },
} as const;

/** What really exists in the room, checked this moment: the one thing a memory
 *  cannot tell her. Her notes outlive the work, so without this she describes
 *  deleted pieces as still on disk (4 Nov 2026). */
export function roomRoster(names: string[]): string {
  return names.length
    ? `Everything that exists in this room right now: ${names.map((n) => `"${n}"`).join(', ')}.`
    : 'This room is EMPTY right now: no briefs, no files, nothing on disk.';
}

export function ModelRoom({ tool = 'blender', busy = false, startFresh = false, onActiveModel, onRoster }: { tool?: keyof typeof ROOMS; busy?: boolean; startFresh?: boolean; onActiveModel: (m: DesignModelSummary | null) => void; onRoster?: (names: string[]) => void }) {
  // The Library folders this piece can be filed into (Phase 3).
  const { folders: libraryFolders, plans: libraryPlans } = useLibraryFolders();
  const room = ROOMS[tool];
  const live = useBlenderLive();
  const [models, setModels] = useState<DesignModelSummary[] | null>(null);
  // A design opened from the Library comes straight to the stage.
  const [picked, setPicked] = useState<string | null>(() => {
    if (tool !== 'gimp') return null;
    try {
      const slug = sessionStorage.getItem('ava-open-work');
      sessionStorage.removeItem('ava-open-work');
      return slug;
    } catch { return null; }
  });

  // The stage is cleared by New brief, and stays clear until a new piece of
  // work appears. A slug we have not seen comes forward by itself, even if an
  // older piece was picked in the dropdown: that pick used to stick and hide it.
  const [fresh, setFresh] = useState(startFresh);
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!models) { known.current = null; return; }
    const seen = known.current;
    if (seen && models.some((m) => !seen.has(m.slug))) { setPicked(null); setFresh(false); }
    known.current = new Set(models.map((m) => m.slug));
  }, [models]);
  // The are-you-sure, tied to one slug so it can never carry over to another
  // piece if the stage changes while it is open.
  const [confirming, setConfirming] = useState<string | null>(null);
  /** The model their Blender has open with unsaved work, after a click that would have replaced it. */
  const [unsaved, setUnsaved] = useState<string | null>(null);
  /** A version they are looking at again, after choosing one. */
  const [option, setOption] = useState<number | null>(null);
  const startNew = () => {
    setFresh(true);
    window.dispatchEvent(new CustomEvent('ava-design-new'));
  };

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === room.listed) setModels(e.data.models as DesignModelSummary[]);
      if (e.data?.type === 'image_art_added') sayToAva(`I've added my art: ${e.data.file}. ${tool === 'gimp' ? 'Use it to test the work against.' : 'Have a look at it.'}`);
      // Said only once it has happened: their Blender may be holding the file.
      if (e.data?.type === 'model_replaced') {
        setUnsaved(null); setOption(null);
        sayToAva(e.data.picked ? `I pick "${e.data.picked}".` : `I've gone back to step ${e.data.step}.${studioTalkOn() ? '' : ' Carry on from there.'}`);
      }
      if (e.data?.type === 'model_unsaved_in_blender') setUnsaved(e.data.slug);
    };
    window.addEventListener('message', onMessage);
    setModels(null);
    post({ type: room.list });
    return () => window.removeEventListener('message', onMessage);
  }, [room, tool]);

  // The model on the stage: the one he picked, else the most recently touched
  // — so a brief Ava has just proposed comes forward by itself.
  const active = useMemo(() => {
    if (!models?.length || fresh) return null;
    return models.find((m) => m.slug === picked) ?? models[0];
  }, [models, picked, fresh]);
  useEffect(() => { onActiveModel(active); }, [active, onActiveModel]);
  // A step they've clicked to look at. Only the look: nothing changes until
  // they choose to go back to it.
  const [viewing, setViewing] = useState<number | null>(null);
  // A design they've clicked: what to do with it is their choice, on this tile.
  const [choosing, setChoosing] = useState<string | null>(null);
  const [confirmingVersion, setConfirmingVersion] = useState(false);
  useEffect(() => { setConfirmingVersion(false); }, [choosing]);
  useEffect(() => { setViewing(null); setOption(null); setUnsaved(null); }, [active?.slug, active?.history?.length]);
  const latestStep = active?.history?.at(-1)?.number;
  const latestLabel = active?.history?.at(-1)?.label;
  const lookingAt = viewing !== null && viewing !== latestStep ? active?.history?.find((s) => s.number === viewing) : undefined;
  const version = active?.versions?.find((v) => v.name === choosing);
  const versionLetter = (name: string) => String.fromCharCode(65 + (active?.versions?.findIndex((v) => v.name === name) ?? 0));
  const onVersion = (action: 'main' | 'keep' | 'delete', name: string) => {
    post({ type: 'image_version', action, slug: active!.slug, name });
    setChoosing(null);
    if (action === 'main') sayToAva(`I've chosen design ${versionLetter(name)}, "${name}", as the main design.`);
  };
  const goBack = (number: number) => {
    if (tool !== 'gimp') { post({ type: 'restore_model_step', slug: active!.slug, number }); return; }
    post({ type: 'restore_image_step', slug: active!.slug, number });
    sayToAva(`I've gone back to step ${number}.${studioTalkOn() ? '' : ' Carry on from there.'}`);
  };
  const pickOption = (index: number) => post({ type: 'pick_model_option', slug: active!.slug, set: active!.options!.set!, index });
  // 3D versions: on the stage until one is chosen, then on a strip below the model.
  const turnable = tool === 'blender' ? active?.options ?? undefined : undefined;
  const again = turnable?.picked !== undefined && option !== null && option !== turnable.picked ? turnable.items[option] : undefined;
  useEffect(() => { if (models) onRoster?.(models.map((m) => m.name)); }, [models, onRoster]);
  // A brief waiting for them: slide the chat down so the card has the room.
  // Agreeing sends a message to Ava, and that brings the chat back up.
  const waiting = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!models) return;
    const before = waiting.current;
    const proposed = models.filter((m) => m.brief?.status === 'proposed');
    waiting.current = new Set(proposed.map((m) => JSON.stringify(m.brief)));
    if (!before) return;
    // Same name re-proposed is the same slug, so nothing else notices: bring it
    // to the stage here, or the piece already showing stays in its place.
    const changed = proposed.find((m) => !before.has(JSON.stringify(m.brief)));
    if (!changed) return;
    setPicked(changed.slug);
    setFresh(false);
    window.dispatchEvent(new CustomEvent('ava-design-card'));
  }, [models]);
  // The file watcher can miss a change, so ask again each time she finishes.
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (wasBusy.current && !busy) post({ type: room.list });
    wasBusy.current = busy;
  }, [busy, room]);

  // Changes made straight in Blender (his call, 18 Dec 2026): checked when the
  // room loads and on Refresh. The check saves each changed model as a step and
  // remakes its Library cards. Not while Ava works: she is changing the files.
  const [outside, setOutside] = useState<{ running: boolean; slug?: string; said?: string; bad?: boolean; asked?: boolean }>({ running: false });
  const checkWanted = useRef(tool === 'blender');
  const checkNow = (asked: boolean) => {
    setOutside({ running: true, asked });
    post({ type: 'check_outside_changes' });
  };
  useEffect(() => {
    if (checkWanted.current && !busy) { checkWanted.current = false; checkNow(false); }
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (tool !== 'blender') return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type !== 'outside_check') return;
      if (e.data.state === 'running') { setOutside((o) => ({ ...o, running: true, slug: e.data.slug })); return; }
      const changed = (e.data.changed ?? []) as Array<{ name: string; ok: boolean; error?: string }>;
      const failed = changed.find((c) => !c.ok);
      const done = changed.filter((c) => c.ok).map((c) => `“${c.name}”`);
      setOutside((o) => {
        const said = e.data.error ? String(e.data.error)
          : failed ? tt('dash.studio.refresh_failed', 'Couldn’t pick up the changes to “{name}”: {error}').replace('{name}', failed.name).replace('{error}', failed.error ?? '')
          : done.length ? tt('dash.studio.refresh_done', 'Picked up the changes made in Blender to {names}.').replace('{names}', done.join(', '))
          : o.asked ? tt('dash.studio.refresh_none', 'No changes made outside the room.') : undefined;
        return { running: false, said, bad: !!(e.data.error || failed) };
      });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [tool]);
  // A passing note goes by itself; a problem stays until the next check.
  useEffect(() => {
    if (!outside.said || outside.bad) return;
    const t = setTimeout(() => setOutside((o) => (o.running ? o : { running: false })), 8000);
    return () => clearTimeout(t);
  }, [outside.said, outside.bad]);
  const outsideName = outside.slug ? models?.find((m) => m.slug === outside.slug)?.name ?? outside.slug : null;

  return (
    <div className="flex-1 min-h-0 px-6 py-5 flex flex-col overflow-hidden">
      <div className="mb-3 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[17px] font-normal text-[var(--text-primary)]">{tool === 'blender' ? blenderRoomName(live.wanted) : tt(room.titleKey, room.title)}</h2>
          <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
            {tt(room.subtitleKey, room.subtitle)}
          </p>
          {tool === 'blender' && live.wanted && (
            <p className="mt-1 flex items-center gap-1.5 text-[11.5px] text-[var(--text-secondary)]" role="status" aria-live="polite">
              <span className={`inline-block h-2 w-2 rounded-full ${live.busy ? 'bg-amber-400 animate-pulse' : live.state === 'ready' ? 'bg-emerald-400' : live.state === 'error' ? 'bg-red-400' : 'bg-amber-400'}`} />
              {blenderLiveLine(live)}
              {(live.state === 'needs-uv' || live.state === 'needs-server') && !live.busy && (
                <button onClick={() => window.dispatchEvent(new CustomEvent('ava-design-say', { detail: { text: tt('dash.studio.live.setup_ask', 'Please set up MCP for Blender for me.') } }))} disabled={busy}
                  className="ml-1 rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition disabled:opacity-50">
                  {tt('dash.studio.live.setup_button', 'Set up')}
                </button>
              )}
              {live.state === 'ready' && live.addonBehind && !live.busy && (
                <button onClick={() => window.dispatchEvent(new CustomEvent('ava-design-say', { detail: { text: tt('dash.studio.live.update_ask', 'Please update the MCP add-on in my Blender.') } }))} disabled={busy}
                  className="ml-1 rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition disabled:opacity-50">
                  {tt('dash.studio.live.update_button', 'Update')}
                </button>
              )}
            </p>
          )}
          {tool === 'blender' && (outside.running || outside.said) && (
            <p className={`mt-1 flex items-center gap-1.5 text-[11.5px] ${outside.bad ? 'text-red-400' : 'text-[var(--text-secondary)]'}`} role="status" aria-live="polite">
              {outside.running && <span className="inline-block h-2 w-2 rounded-full bg-amber-400 animate-pulse" />}
              {outside.running
                ? (outsideName
                  ? tt('dash.studio.refresh_updating', 'Picking up the changes to “{name}”…').replace('{name}', outsideName)
                  : tt('dash.studio.refresh_checking', 'Checking for changes made in Blender…'))
                : outside.said}
            </p>
          )}
        </div>
        {tool === 'blender' && (
          <button
            onClick={() => checkNow(true)}
            disabled={outside.running || busy || live.busy}
            title={busy ? tt('dash.studio.refresh_busy', 'Ava is working. Refresh when she has finished.') : tt('dash.studio.refresh_tip', 'Check for changes made straight in Blender, and bring them into the room and the Library')}
            aria-label={tt('dash.studio.refresh', 'Refresh')}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={outside.running ? 'animate-spin' : undefined}>
              <path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" />
            </svg>
            {tt('dash.studio.refresh', 'Refresh')}
          </button>
        )}
        {tool === 'blender' && (
          <div className="shrink-0 inline-flex rounded-lg border border-[var(--border)] p-0.5 text-xs" role="radiogroup" aria-label={tt('dash.studio.live.how', 'How Ava works in Blender')}>
            {([false, true] as const).map((on) => (
              <button
                key={String(on)}
                role="radio"
                aria-checked={live.wanted === on}
                disabled={live.busy || busy}
                onClick={() => { if (live.wanted !== on) setBlenderLive(on); }}
                title={on ? tt('dash.studio.live.mcp_tip', 'Ava works in your open Blender, through Blender’s official MCP add-on, while you watch') : tt('dash.studio.live.headless_tip', 'Ava builds in Blender with no window')}
                className={`rounded-md px-2.5 py-1 font-medium transition disabled:opacity-50 ${live.wanted === on ? 'bg-[var(--accent)]/15 text-[var(--accent)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}
              >
                {on ? tt('dash.studio.live.mcp', 'MCP') : tt('dash.studio.live.headless', 'Headless')}
              </button>
            ))}
          </div>
        )}
        {active && (
          <button
            onClick={() => post({ type: tool === 'gimp' ? 'add_image_art' : 'add_model_art', slug: active.slug })}
            className="shrink-0 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition"
          >
            {tt('dash.studio.add_art', 'Add your art')}
          </button>
        )}
        {!!models?.length && !fresh && (
          <button
            onClick={startNew}
            className="shrink-0 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition"
          >
            {tt('dash.studio.new_brief', 'New brief')}
          </button>
        )}
        {active && (
          <button
            onClick={() => setConfirming(active.slug)}
            disabled={busy}
            title={busy ? tt('dash.studio.delete_busy', 'Ava is working. Wait for her to finish, or stop her, to delete this.') : undefined}
            className="shrink-0 rounded-lg border border-red-500/40 px-3 py-1.5 text-xs font-medium text-red-400 hover:bg-red-500/10 transition disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
          >
            {tt('library.delete', 'Delete')}
          </button>
        )}
        {models && (models.length > 1 || (fresh && models.length > 0)) && (
          <Select
            size="sm"
            className="w-[220px] shrink-0"
            title={tt('dash.studio.model.pick', 'Model')}
            value={active?.slug ?? ''}
            onChange={(slug) => { if (slug) { setPicked(slug); setFresh(false); } }}
            options={[
              ...(fresh ? [{ value: '', label: tt('dash.studio.new_brief', 'New brief') }] : []),
              ...models.map((m) => ({ value: m.slug, label: m.name })),
            ]}
          />
        )}
      </div>

      <MissingApp tool={tool} busy={busy} />

      {active && confirming === active.slug && !busy && (
        <div className="mb-3 shrink-0 rounded-xl border border-red-500/30 bg-red-500/5 px-4 py-3">
          <p className="text-xs font-medium text-[var(--text-primary)]">
            {tt('dash.studio.delete_title', 'Are you sure you want to delete “{name}”?').replace('{name}', active.name)}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            {tool === 'gimp'
              ? tt('dash.studio.gimp.delete_body', 'The brief and the whole folder are removed from disk — the layered files, their exports, saved versions and any art you added. It cannot be undone.')
              : tt('dash.studio.model.delete_body', 'The brief and the whole model folder are removed from disk — the Blender file, its exports and its saved versions. It cannot be undone.')}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <button
              onClick={() => setConfirming(null)}
              className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              {tt('library.cancel', 'Cancel')}
            </button>
            <button
              onClick={() => { post({ type: 'delete_design_work', tool, slug: active.slug }); setConfirming(null); setPicked(null); }}
              className="rounded-lg border border-red-500/60 bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-400 transition hover:bg-red-500/25"
            >
              {tt('library.delete', 'Delete')}
            </button>
          </div>
        </div>
      )}

      {active && unsaved === active.slug && (
        <p role="alert" className="mb-3 shrink-0 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[12px] text-[var(--text-primary)]">
          {tt('dash.studio.blender_unsaved', 'This model is open in Blender with changes that aren’t saved. Save it there first, then try again.')}
        </p>
      )}

      {models === null ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="w-[22px] h-[22px] rounded-full border-2 border-[var(--border-card)] border-t-[var(--accent)] animate-spin" role="status" aria-label="Loading" />
        </div>
      ) : !active ? (
        <div className="flex-1 rounded-xl border border-dashed border-[var(--border-card)] flex flex-col items-center justify-center gap-2 text-center px-10">
          <span className="text-3xl opacity-50">{'\u{1F9CA}'}</span>
          <p className="text-[13px] text-[var(--text-secondary)]">{tt('dash.studio.model.empty', 'Tell Ava what you want to make.')}</p>
          <p className="max-w-[440px] text-[12px] text-[var(--text-muted)] leading-relaxed">
            {tt(`dash.studio.${tool}.empty_sub`, room.emptySub)}
          </p>
          {tool === 'blender' && (
            // The kind comes first, then his picture: she asks what he wants to
            // see and waits for it before she researches anything.
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <button
                onClick={() => sayToAva('I\u2019d like to make a prop or object.')}
                className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition"
              >
                {tt('dash.studio.model.kind_prop_button', 'A prop or object')}
              </button>
              <button
                onClick={() => sayToAva('I\u2019d like to make a character.')}
                className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition"
              >
                {tt('dash.studio.model.kind_character_button', 'A character')}
              </button>
              <button
                onClick={() => sayToAva('I\u2019d like to make an animation for one of my characters.')}
                className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition"
              >
                {tt('dash.studio.model.kind_animation_button', 'An animation')}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 grid gap-4 overflow-hidden" style={{ gridTemplateColumns: 'minmax(280px, 380px) 1fr' }}>
          <BriefCard key={active.slug + (active.brief?.status ?? '') + (active.brief?.fields ?? []).map((f) => f.value).join('|')} model={active} agreeType={room.agree} saveType={room.save} />
          <div className="min-h-0 flex flex-col rounded-xl border border-[var(--border-card)] overflow-hidden">
            {turnable && turnable.picked === undefined && !lookingAt ? (
              <ModelOptionsStage options={turnable} busy={busy} onPick={pickOption} />
            ) : again ? (
              <div className="relative flex-1 min-h-0 flex flex-col">
                <LazyModelViewer fill src={again.glb_url!} poster={again.url} alt={again.label} />
                <div className="absolute inset-x-3 top-3 flex flex-wrap items-center gap-2 rounded-lg bg-black/70 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--text-primary)]">{again.label}</span>
                  <button onClick={() => setOption(null)} className="rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]">{tt('dash.studio.step_latest', 'Back to latest')}</button>
                  <button disabled={busy} onClick={() => pickOption(option!)} className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1 text-xs font-medium text-[var(--accent)] transition hover:bg-[var(--accent)]/20 disabled:opacity-40 disabled:cursor-not-allowed">{tt('dash.studio.version_main', 'Make this the main one')}</button>
                </div>
              </div>
            ) : tool === 'gimp' && active.options ? (
              <OptionsStage
                model={active}
                onPick={(index, label) => {
                  post({ type: 'pick_image_option', slug: active.slug, index });
                  sayToAva(`I pick "${label}".`);
                }}
              />
            ) : version ? (
              <div className="relative flex-1 min-h-0 bg-black/20">
                <img src={version.url} alt={version.name} className="ava-checker absolute inset-4 m-auto max-w-[calc(100%-2rem)] max-h-[calc(100%-2rem)] object-contain" />
                <div className="absolute inset-x-3 top-3 flex flex-wrap items-center gap-2 rounded-lg bg-black/70 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--text-primary)]">{versionLetter(version.name)}: {version.name}</span>
                  {confirmingVersion ? (
                    <>
                      <span className="text-[12px] text-[var(--text-secondary)]">{tt('dash.studio.version_delete_sure', 'Delete this design for good?')}</span>
                      <button onClick={() => setConfirmingVersion(false)} className="rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]">{tt('library.cancel', 'Cancel')}</button>
                      <button onClick={() => onVersion('delete', version.name)} className="rounded-lg border border-red-500/60 bg-red-500/15 px-3 py-1 text-xs font-medium text-red-400 transition hover:bg-red-500/25">{tt('library.delete', 'Delete')}</button>
                    </>
                  ) : (
                    <>
                      <button onClick={() => setChoosing(null)} className="rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]">{tt('dash.studio.step_latest', 'Back to latest')}</button>
                      <button disabled={busy} onClick={() => setConfirmingVersion(true)} className="rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] disabled:opacity-40 disabled:cursor-not-allowed">{tt('library.delete', 'Delete')}</button>
                      {active.main !== version.name && <button disabled={busy} onClick={() => onVersion('keep', version.name)} className="rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] disabled:opacity-40 disabled:cursor-not-allowed">{tt('dash.studio.version_keep', 'Keep for later')}</button>}
                      {active.main !== version.name && <button disabled={busy} onClick={() => onVersion('main', version.name)} className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1 text-xs font-medium text-[var(--accent)] transition hover:bg-[var(--accent)]/20 disabled:opacity-40 disabled:cursor-not-allowed">{tt('dash.studio.version_main', 'Make this the main one')}</button>}
                    </>
                  )}
                </div>
              </div>
            ) : lookingAt?.url ? (
              <div className="relative flex-1 min-h-0 bg-black/20">
                <img src={lookingAt.url} alt={lookingAt.label} className="ava-checker absolute inset-4 m-auto max-w-[calc(100%-2rem)] max-h-[calc(100%-2rem)] object-contain" />
                <div className="absolute inset-x-3 top-3 flex flex-wrap items-center gap-2 rounded-lg bg-black/70 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--text-primary)]">{tt('dash.studio.step', 'Step {n}').replace('{n}', String(lookingAt.number))}: {lookingAt.label}</span>
                  <button onClick={() => setViewing(null)} className="rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]">
                    {tt('dash.studio.step_latest', 'Back to latest')}
                  </button>
                  <button disabled={busy} onClick={() => goBack(lookingAt.number)} className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1 text-xs font-medium text-[var(--accent)] transition hover:bg-[var(--accent)]/20 disabled:opacity-40 disabled:cursor-not-allowed">
                    {tt('dash.studio.step_restore', 'Go back to this')}
                  </button>
                </div>
              </div>
            ) : active.built && tool === 'gimp' && active.preview_url ? (
              <div className="relative flex-1 min-h-0 bg-black/20">
                <span className="absolute left-3 top-3 z-10 max-w-[calc(100%-1.5rem)] truncate rounded-md bg-black/70 px-2 py-1 text-[11px] text-[var(--text-primary)]">
                  {active.finals?.length ? tt('dash.studio.showing_final', 'Finished') : tt('dash.studio.working_on', 'Working on')}: {active.name}{latestLabel ? ` · ${latestLabel}` : ''}
                </span>
                <img src={active.preview_url} alt={active.name} className="ava-checker absolute inset-4 m-auto max-w-[calc(100%-2rem)] max-h-[calc(100%-2rem)]" />
              </div>
            ) : active.built && active.glb_url ? (
              <LazyModelViewer fill src={active.glb_url} poster={active.preview_url} alt={active.name} />
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center gap-2 text-center px-8 py-12">
                <p className="text-[13px] text-[var(--text-secondary)]">{tt('dash.studio.model.not_built', 'Nothing built yet.')}</p>
                <p className="max-w-[360px] text-[12px] text-[var(--text-muted)] leading-relaxed">
                  {active.brief?.status === 'agreed'
                    ? tt('dash.studio.model.not_built_agreed', 'The brief is agreed — Ava can start building. Each step appears here.')
                    : tt('dash.studio.model.not_built_brief', 'Once you agree the brief, Ava builds it here, step by step.')}
                </p>
              </div>
            )}
            {tool === 'gimp' && (active.versions?.length ?? 0) > 1 && (
              <div className="shrink-0 flex items-center gap-2 overflow-x-auto border-t border-[var(--border-card)] px-3 py-2">
                <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{tt('dash.studio.versions', 'Designs')}</span>
                {active.versions!.map((v, i) => (
                  <button key={v.name} title={v.name} onClick={() => { setViewing(null); setChoosing(v.name); }}
                    className={`relative shrink-0 h-12 w-16 overflow-hidden rounded border transition ${choosing === v.name || active.main === v.name ? 'border-[var(--accent)]' : 'border-[var(--border-card)] hover:border-[var(--text-muted)]'}`}>
                    <img src={v.url} alt={v.name} className="ava-checker h-full w-full object-contain" />
                    <span className="absolute left-0 top-0 rounded-br bg-black/80 px-1 text-[10px] text-[var(--text-primary)]">{String.fromCharCode(65 + i)}{active.main === v.name ? ' ★' : ''}</span>
                  </button>
                ))}
              </div>
            )}
            {turnable?.picked !== undefined && (
              <div className="shrink-0 flex items-center gap-2 overflow-x-auto border-t border-[var(--border-card)] px-3 py-2">
                <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{tt('dash.studio.versions', 'Designs')}</span>
                {turnable.items.map((o, i) => (
                  <button key={o.url} title={o.label} onClick={() => { setViewing(null); setOption(i === turnable.picked ? null : i); }}
                    className={`relative shrink-0 h-12 w-16 overflow-hidden rounded border transition ${(option ?? turnable.picked) === i ? 'border-[var(--accent)]' : 'border-[var(--border-card)] hover:border-[var(--text-muted)]'}`}>
                    <img src={o.url} alt={o.label} className="ava-checker h-full w-full object-contain" />
                    {turnable.picked === i && <span className="absolute left-0 top-0 rounded-br bg-black/80 px-1 text-[10px] text-[var(--text-primary)]">★</span>}
                  </button>
                ))}
              </div>
            )}
            {!!active.history?.length && (
              <div className="shrink-0 flex items-center gap-2 overflow-x-auto border-t border-[var(--border-card)] px-3 py-2">
                <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{tt('dash.studio.history', 'History')}</span>
                {active.history.map((s) => (
                  <button key={s.number} title={`${tt('dash.studio.step', 'Step {n}').replace('{n}', String(s.number))}: ${s.label}`} onClick={() => { setChoosing(null); setOption(null); setViewing(s.number); }}
                    className={`relative shrink-0 h-10 w-10 overflow-hidden rounded border transition ${(viewing ?? latestStep) === s.number ? 'border-[var(--accent)]' : 'border-[var(--border-card)] hover:border-[var(--text-muted)]'}`}>
                    {s.url ? <img src={s.url} alt={s.label} className="ava-checker h-full w-full object-contain" /> : <span className="text-[10px] text-[var(--text-muted)]">{s.number}</span>}
                  </button>
                ))}
              </div>
            )}
            {tool === 'gimp' && active.built && (
              <div className="shrink-0 flex items-center gap-2 overflow-x-auto border-t border-[var(--border-card)] px-3 py-2">
                <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{tt('dash.studio.finals', 'Final')}</span>
                {!active.finals?.length && (
                  <span className="rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ background: 'rgba(240,162,75,0.14)', color: '#f0a24b' }}>
                    {tt('dash.studio.no_final', 'No final yet')}
                  </span>
                )}
                {groupFinals(active.finals ?? []).map(({ item: f, files }) => (
                  <div key={f.file} title={files.join('\n')} className="relative shrink-0 group">
                    {/\.(pdf|psd)$/i.test(f.file) ? (
                      <span className="flex h-10 w-10 items-center justify-center rounded border border-[var(--border-card)] text-[10px] font-semibold text-[var(--text-muted)]">{f.file.split('.').pop()!.toUpperCase()}</span>
                    ) : (
                      <img src={f.url} alt={f.file} className="ava-checker h-10 w-10 rounded border border-[var(--border-card)] object-contain" />
                    )}
                    {files.length > 1 && <span className="absolute bottom-0 right-0 rounded-tl bg-black/80 px-1 text-[10px] text-[var(--text-primary)]">{files.length}</span>}
                    <button
                      onClick={() => post({ type: 'remove_image_final', slug: active.slug, file: files })}
                      aria-label={tt('dash.studio.finals_remove', 'Remove from finals')}
                      title={tt('dash.studio.finals_remove', 'Remove from finals')}
                      className="absolute -top-1 -right-1 hidden group-hover:flex h-4 w-4 items-center justify-center rounded-full bg-black/80 text-[10px] text-white"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            {active.built && active.creative_id && (
              <div className="shrink-0 flex flex-wrap items-center gap-2 border-t border-[var(--border-card)] px-3 py-2">
                <button
                  onClick={() => post(tool === 'gimp' ? { type: 'open_work_in_gimp', id: active.creative_id! } : { type: 'open_model_in_blender', id: active.creative_id! })}
                  className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition"
                >
                  {tt(room.openKey, room.open)}
                </button>
                <button
                  onClick={() => post({ type: 'reveal_creative', id: active.creative_id! })}
                  className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition"
                >
                  {tt('library.model.open_folder', 'Open folder')}
                </button>
                {/* Which Library folders (packs) this piece is in — file it without leaving the room. */}
                <FolderPicker folders={libraryFolders} itemRef={`creative:${active.creative_id}`} />
                <PlanChip folders={libraryFolders} plans={libraryPlans} creativeId={active.creative_id} />
                <span className="ml-auto text-[11px] text-[var(--text-muted)]">
                  {[typeof active.image_count === 'number' ? `${active.image_count} image${active.image_count === 1 ? '' : 's'}` : '',
                    active.references?.length ? tt('dash.studio.art_count', 'Your art: {count}').replace('{count}', String(active.references.length)) : '',
                    active.size_m?.length === 3 ? `${active.size_m.map((n) => +n.toFixed(2)).join(' × ')} m` : '',
                    typeof active.triangles === 'number' ? `${active.triangles.toLocaleString()} tris` : ''].filter(Boolean).join(' · ')}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Versions Ava put on the stage: they choose by eye, and the click is the answer. */
function OptionsStage({ model, onPick }: { model: DesignModelSummary; onPick: (index: number, label: string) => void }) {
  const options = model.options!;
  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-y-auto p-4 gap-3">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-[13px] text-[var(--text-primary)]">{options.question}</p>
        <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ background: 'rgba(240,162,75,0.14)', color: '#f0a24b' }}>
          {tt('dash.studio.model.proposed', 'Waiting for you')}
        </span>
      </div>
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        {options.items.map((o, i) => (
          <button
            key={o.url}
            onClick={() => onPick(i, o.label)}
            className="group flex flex-col gap-2 rounded-xl border border-[var(--border-card)] p-2.5 text-left hover:border-[var(--accent)]/50 hover:bg-[var(--bg-hover)] transition"
          >
            <img src={o.url} alt={o.label} className="ava-checker w-full max-h-[280px] object-contain rounded-lg" />
            <span className="text-[12px] font-medium text-[var(--text-primary)]">{o.label}</span>
            {o.note && <span className="text-[11px] text-[var(--text-muted)] leading-relaxed">{o.note}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Versions of a 3D model: each one turns, so the choice has its own button. */
function ModelOptionsStage({ options, busy, onPick }: { options: NonNullable<DesignModelSummary['options']>; busy: boolean; onPick: (index: number) => void }) {
  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-y-auto p-4 gap-3">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-[13px] text-[var(--text-primary)]">{options.question}</p>
        <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ background: 'rgba(240,162,75,0.14)', color: '#f0a24b' }}>
          {tt('dash.studio.model.proposed', 'Waiting for you')}
        </span>
      </div>
      <div className="grid flex-1 gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gridAutoRows: 'minmax(340px, 1fr)' }}>
        {options.items.map((o, i) => (
          <div key={o.url} className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-[var(--border-card)]">
            <LazyModelViewer fill src={o.glb_url!} poster={o.url} alt={o.label} />
            <div className="shrink-0 flex flex-col gap-1.5 border-t border-[var(--border-card)] p-2.5">
              <div className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 text-[12px] font-medium text-[var(--text-primary)]">{o.label}</span>
                {typeof o.triangles === 'number' && <span className="shrink-0 text-[11px] text-[var(--text-muted)]">{o.triangles.toLocaleString()} tris</span>}
              </div>
              {o.note && <span className="text-[11px] text-[var(--text-muted)] leading-relaxed">{o.note}</span>}
              <button disabled={busy} onClick={() => onPick(i)} aria-label={`${tt('dash.studio.version_main', 'Make this the main one')}: ${o.label}`} className="self-start rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1 text-xs font-medium text-[var(--accent)] transition hover:bg-[var(--accent)]/20 disabled:opacity-40 disabled:cursor-not-allowed">
                {tt('dash.studio.version_main', 'Make this the main one')}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Say it to Ava in the design chat, as him (Chat.tsx listens on the design lane). */
function sayToAva(text: string) {
  window.dispatchEvent(new CustomEvent('ava-design-say', { detail: { text } }));
}

const pendingAgree = new Set<string>();

const pendingClipAgree = new Set<string>();
const CLIP_LABEL: Record<string, [string, string]> = {
  picture: ['dash.studio.model.field.picture', 'What you want to see'],
  feel: ['dash.studio.model.clip_field.feel', 'The feel'],
  loops: ['dash.studio.model.clip_field.loops', 'Loops or once'],
  travel: ['dash.studio.model.clip_field.travel', 'On the spot or moving'],
  reference: ['dash.studio.model.clip_field.reference', 'Reference'],
  beats: ['dash.studio.model.clip_field.beats', 'Beats (rough timing)'],
};
const clipLabel = (f: { key: string; label: string }) => (CLIP_LABEL[f.key] ? tt(CLIP_LABEL[f.key][0], CLIP_LABEL[f.key][1]) : f.label);
type ClipSummary = NonNullable<DesignModelSummary['clips']>[number];

/** A character's animations: each its own brief, his picture first, agreed on its own. */
function ClipBriefs({ model }: { model: DesignModelSummary }) {
  const clips = model.clips ?? [];
  return (
    <div className="mt-1">
      <div className="flex items-center gap-2">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{tt('dash.studio.model.clips_title', 'Animations')}</p>
        <button
          onClick={() => sayToAva(`I'd like a new animation for "${model.name}".`)}
          className="ml-auto rounded-md border border-[var(--border)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition"
        >
          {tt('dash.studio.model.clip_new', 'New animation')}
        </button>
      </div>
      <p className="mt-0.5 text-[10.5px] italic text-[var(--text-muted)] leading-snug">{tt('dash.studio.model.clips_wip', 'Work in progress: character animation is being actively tuned.')}</p>
      {clips.length === 0 ? (
        <p className="mt-1 text-[11px] text-[var(--text-muted)] leading-snug">{tt('dash.studio.model.clips_none', 'No animations yet. Ask Ava for one — she’ll ask what you want to see first.')}</p>
      ) : (
        <div className="mt-1.5 flex flex-col gap-1.5">
          {clips.map((c) => <ClipBriefRow key={c.clip + c.status + c.fields.map((f) => f.value).join('|')} model={model} clip={c} />)}
        </div>
      )}
    </div>
  );
}

function ClipBriefRow({ model, clip }: { model: DesignModelSummary; clip: ClipSummary }) {
  const id = `${model.slug}/${clip.clip}`;
  useEffect(() => {
    if (clip.status === 'agreed' && pendingClipAgree.delete(id)) {
      sayToAva(`I've agreed the brief for the "${clip.clip}" animation${studioTalkOn() ? '.' : ' — go ahead and make it.'}`);
    }
  }, [clip.status, id, clip.clip]);
  const [open, setOpen] = useState(clip.status !== 'agreed');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(clip.fields.map((f) => [f.key, f.value])));
  const agreed = clip.status === 'agreed';
  const save = () => {
    const changed = clip.fields.filter((f) => (draft[f.key] ?? '').trim() !== f.value).map((f) => clipLabel(f).toLowerCase());
    post({ type: 'save_clip_brief', slug: model.slug, clip: clip.clip, fields: draft });
    setEditing(false);
    if (changed.length) sayToAva(`I've edited the brief for the "${clip.clip}" animation — I changed ${changed.join(', ')}. Have a look at my version.`);
  };
  const chip = agreed && clip.made
    ? { text: clip.made_on ? tt('dash.studio.model.clip_made_on', 'Made on {who} (stand-in)').replace('{who}', clip.made_on) : tt('dash.studio.model.clip_made', 'Made'), style: { background: 'rgba(96,165,250,0.14)', color: '#60a5fa' } }
    : agreed
    ? { text: tt('dash.studio.model.agreed', 'Agreed'), style: { background: 'rgba(52,211,153,0.12)', color: '#34d399' } }
    : { text: tt('dash.studio.model.proposed', 'Waiting for you'), style: { background: 'rgba(240,162,75,0.14)', color: '#f0a24b' } };
  return (
    <div className="rounded-lg border border-[var(--border-card)]">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left">
        <span className="text-[10px] text-[var(--text-muted)]">{open ? '\u25BE' : '\u25B8'}</span>
        <span className="text-[12px] text-[var(--text-primary)]">{clip.clip}</span>
        <span className="ml-auto rounded-full px-2 py-0.5 text-[10px] font-medium" style={chip.style}>{chip.text}</span>
      </button>
      {open && (
        <div className="border-t border-[var(--border-card)] px-2.5 py-2 flex flex-col gap-2">
          {clip.fields.map((f) => (
            <div key={f.key} className={f.key === 'picture' ? 'rounded-md border border-[var(--accent)]/30 bg-[var(--accent)]/5 px-2 py-1.5' : ''}>
              <div className="flex items-center gap-2">
                <p className="text-[10.5px] text-[var(--text-muted)]">{clipLabel(f)}</p>
                {f.key === 'picture' && <span className="ml-auto text-[10px] text-[var(--text-muted)]">{tt('dash.studio.model.your_words', 'Your words')}</span>}
              </div>
              {editing ? (
                <textarea
                  value={draft[f.key] ?? ''}
                  onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                  rows={f.key === 'beats' ? Math.min(8, Math.max(3, (draft[f.key] ?? '').split('\n').length + 1)) : Math.min(4, Math.max(1, Math.ceil((draft[f.key]?.length ?? 0) / 42)))}
                  className="mt-0.5 w-full resize-y rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]/50"
                />
              ) : (
                <p className="text-[12px] text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap">{f.value || '—'}</p>
              )}
            </div>
          ))}
          {clip.reasoning && !editing && (
            <div className="rounded-md bg-[var(--bg-input)] px-2 py-1.5">
              <p className="text-[10.5px] text-[var(--text-muted)]">{tt('dash.studio.model.reasoning', 'Ava’s reasoning')}</p>
              <p className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap">{clip.reasoning}</p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {editing ? (
              <>
                <button onClick={save} className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2.5 py-1 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition">{tt('dash.studio.model.save', 'Save changes')}</button>
                <button onClick={() => setEditing(false)} className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition">{tt('dash.studio.model.cancel', 'Cancel')}</button>
              </>
            ) : (
              <>
                {!agreed && (
                  <button
                    onClick={() => { pendingClipAgree.add(id); post({ type: 'agree_clip_brief', slug: model.slug, clip: clip.clip }); }}
                    className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2.5 py-1 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition"
                  >
                    {tt('dash.studio.model.clip_agree', 'Agree this animation')}
                  </button>
                )}
                <button onClick={() => setEditing(true)} className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition">{tt('dash.studio.model.edit', 'Edit')}</button>
                {clip.edited_by_person && !agreed && <span className="text-[10.5px] text-[var(--text-muted)]">{tt('dash.studio.model.edited_hint', 'You edited this — agree it when it’s right.')}</span>}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Pictures Ava found: what she is aiming at, credited. He opens the source, or takes one off. */
function FoundPictures({ model, room = 'blender' }: { model: DesignModelSummary; room?: 'blender' | 'gimp' }) {
  const found = model.found ?? [];
  if (!found.length) return null;
  return (
    <div className="mt-1">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{tt('dash.studio.model.found_title', 'Pictures Ava found')}</p>
      <p className="mt-0.5 text-[10.5px] text-[var(--text-muted)] leading-snug">{tt('dash.studio.model.found_hint', 'What she is working from. Take off any that are wrong — your own art comes first.')}</p>
      <div className="mt-1.5 grid grid-cols-3 gap-1.5">
        {found.map((p) => (
          <div key={p.file} className="group relative rounded-md border border-[var(--border-card)] overflow-hidden bg-[var(--bg-input)]">
            <button
              onClick={() => p.page && post({ type: 'open_url', url: p.page })}
              title={`${p.title}\n${p.author} · ${p.licence} · ${p.source}`}
              className="block w-full aspect-square"
            >
              <img src={p.url} alt={p.title} className="h-full w-full object-cover" />
            </button>
            <button
              onClick={() => post({ type: 'remove_found_picture', slug: model.slug, file: p.file, room })}
              aria-label={tt('dash.studio.model.found_remove', 'Take this picture off')}
              title={tt('dash.studio.model.found_remove', 'Take this picture off')}
              className="absolute right-1 top-1 hidden group-hover:flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-[11px] text-white hover:bg-black/90"
            >
              ×
            </button>
            <p className="truncate px-1 py-0.5 text-[9.5px] text-[var(--text-muted)]" title={`${p.author} · ${p.licence}`}>
              {p.licence === 'unknown' ? tt('dash.studio.model.found_look_only', 'Licence unknown — look only') : p.licence}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function BriefCard({ model, agreeType, saveType }: { model: DesignModelSummary; agreeType: 'agree_model_brief' | 'agree_image_brief'; saveType: 'save_model_brief' | 'save_image_brief' }) {
  const brief = model.brief;
  useEffect(() => {
    if (brief?.status === 'agreed' && pendingAgree.delete(model.slug)) {
      sayToAva(`I've agreed the brief for "${model.name}"${studioTalkOn() ? '.' : ' — go ahead and start.'}`);
    }
  }, [brief?.status, model.slug, model.name]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries((brief?.fields ?? []).map((f) => [f.key, f.value])),
  );

  if (!brief) {
    return (
      <div className="min-h-0 rounded-xl border border-[var(--border-card)] p-4 flex flex-col gap-2">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{tt('dash.studio.model.brief', 'The brief')}</p>
        <p className="text-[12px] text-[var(--text-secondary)]">{tt('dash.studio.model.brief_none', 'Ava hasn’t proposed a brief for this model yet.')}</p>
        <div className="min-h-0 overflow-y-auto"><FoundPictures model={model} room={saveType === 'save_image_brief' ? 'gimp' : 'blender'} /></div>
      </div>
    );
  }

  const agreed = brief.status === 'agreed';
  // His picture at the top, in his words; everything below is Ava's research
  // and proposal. Blender briefs, and GIMP's since 19 Dec 2026 (plan G1).
  const modelBrief = saveType === 'save_model_brief';
  const picture = brief.fields.find((f) => f.key === 'picture');
  // What they like in something they named is theirs too, and sits with their picture.
  const theirs = brief.fields.filter((f) => f.key === 'picture' || f.key === 'inspired_by');
  const rest = brief.fields.filter((f) => !theirs.includes(f));
  const labelOf = (f: { key: string; label: string }) => !modelBrief ? (['picture', 'inspired_by', 'style_reading', 'made_yours'].includes(f.key) ? tt(`dash.studio.model.field.${f.key}`, f.label) : f.label)
    : tt(`dash.studio.model.field.${brief.kind === 'character' && (f.key === 'what' || f.key === 'movement') ? `character_${f.key}` : !brief.kind && f.key === 'movement' ? 'movement_any' : f.key}`, f.label);
  const fieldInput = (key: string) => (
    <textarea
      value={draft[key] ?? ''}
      onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
      rows={Math.min(4, Math.max(1, Math.ceil((draft[key]?.length ?? 0) / 42)))}
      className="mt-0.5 w-full resize-y rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]/50"
    />
  );
  const save = () => {
    const changed = (brief?.fields ?? []).filter((f) => (draft[f.key] ?? '').trim() !== f.value).map((f) => labelOf(f).toLowerCase());
    post({ type: saveType, slug: model.slug, fields: draft });
    setEditing(false);
    if (changed.length) sayToAva(`I've edited the brief for "${model.name}" — I changed ${changed.join(', ')}. Have a look at my version.`);
  };
  // Tell Ava only once the agreement is on disk — the host confirms by sending
  // the models back with this brief 'agreed' (the card remounts on that, keyed
  // by status). Saying it first could start her turn before the build tool
  // can see the agreement, and it would refuse.
  const agree = () => {
    pendingAgree.add(model.slug);
    post({ type: agreeType, slug: model.slug });
  };

  return (
    <div className="min-h-0 rounded-xl border border-[var(--border-card)] flex flex-col overflow-hidden">
      <div className="shrink-0 flex items-center gap-2 border-b border-[var(--border-card)] px-4 py-2.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{tt('dash.studio.model.brief', 'The brief')}</p>
        {modelBrief && brief.kind && (
          <span className="rounded-full border border-[var(--border-card)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
            {brief.kind === 'character' ? tt('dash.studio.model.kind_character', 'Character') : tt('dash.studio.model.kind_prop', 'Prop')}
          </span>
        )}
        <span
          className="ml-auto rounded-full px-2 py-0.5 text-[10px] font-medium"
          style={agreed
            ? { background: 'rgba(52,211,153,0.12)', color: '#34d399' }
            : { background: 'rgba(240,162,75,0.14)', color: '#f0a24b' }}
        >
          {agreed ? tt('dash.studio.model.agreed', 'Agreed') : tt('dash.studio.model.proposed', 'Waiting for you')}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-2.5">
        {modelBrief && brief.stand_in_for && (
          <p className="rounded-lg bg-sky-400/10 px-3 py-1.5 text-[11.5px] text-[var(--text-secondary)] leading-snug">
            {tt('dash.studio.model.stand_in_note', 'Unreal’s {who} is standing in until the character’s body is built. Its animations belong to the character, and come across to it later.').replace('{who}', brief.mannequin === 'manny' ? 'Manny' : 'Quinn')}
          </p>
        )}
        {theirs.map((picture) => (
          <div key={picture.key} className="rounded-lg border border-[var(--accent)]/30 bg-[var(--accent)]/5 px-3 py-2">
            <div className="flex items-center gap-2">
              <p className="text-[10.5px] font-medium text-[var(--text-secondary)]">{labelOf(picture)}</p>
              <span className="ml-auto text-[10px] text-[var(--text-muted)]">
                {picture.value ? tt('dash.studio.model.your_words', 'Your words') : tt('dash.studio.model.picture_missing', 'Not given yet')}
              </span>
            </div>
            {editing ? fieldInput(picture.key) : (
              <p className="text-[12px] text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap">
                {picture.value || tt('dash.studio.model.picture_missing_hint', 'Tell Ava what you want to see — in your own words.')}
              </p>
            )}
          </div>
        ))}
        {picture && (
          <p className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{tt('dash.studio.model.proposal', 'Ava\u2019s research and proposal')}</p>
        )}
        {rest.map((f) => (
          <div key={f.key}>
            <p className="text-[10.5px] text-[var(--text-muted)]">{labelOf(f)}</p>
            {editing ? fieldInput(f.key) : (
              <p className="text-[12px] text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap">{f.value || '—'}</p>
            )}
          </div>
        ))}
        {brief.reasoning && !editing && (
          <div className="mt-1 rounded-lg bg-[var(--bg-input)] px-3 py-2">
            <p className="text-[10.5px] text-[var(--text-muted)]">{tt('dash.studio.model.reasoning', 'Ava’s reasoning')}</p>
            <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap">{brief.reasoning}</p>
          </div>
        )}
        {!editing && modelBrief && brief.kind === 'character' && <ClipBriefs model={model} />}
        {!editing && <FoundPictures model={model} room={saveType === 'save_image_brief' ? 'gimp' : 'blender'} />}
      </div>

      <div className="shrink-0 border-t border-[var(--border-card)] px-4 py-2.5 flex flex-wrap items-center gap-2">
        {editing ? (
          <>
            <button onClick={save} className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition">
              {tt('dash.studio.model.save', 'Save changes')}
            </button>
            <button onClick={() => setEditing(false)} className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition">
              {tt('dash.studio.model.cancel', 'Cancel')}
            </button>
          </>
        ) : (
          <>
            {!agreed && (
              <button
                onClick={agree}
                className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition"
              >
                {tt('dash.studio.model.agree', 'Agree the brief')}
              </button>
            )}
            <button onClick={() => setEditing(true)} className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition">
              {tt('dash.studio.model.edit', 'Edit')}
            </button>
            <span className="text-[10.5px] text-[var(--text-muted)]">
              {agreed
                ? tt('dash.studio.model.agreed_hint', 'Changing it means agreeing it again.')
                : brief.edited_by_person
                ? tt('dash.studio.model.edited_hint', 'You edited this — agree it when it’s right.')
                : tt('dash.studio.model.proposed_hint', 'Question it with Ava below, then agree.')}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
