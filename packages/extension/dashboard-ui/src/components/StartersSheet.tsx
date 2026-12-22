// ─── Starter plans ──────────────────────────────────────────────────────────
//
// A shelf of plans somebody can start on day one, for free, without describing
// themselves to anything first. The alternative — an empty builder and a blank
// week — is where most people stop.
//
// Starting takes a COPY. It does not subscribe. From that moment the week
// belongs to them: swap a movement, change the numbers, none of it touches the
// original — and if the template is later corrected or retired, their week does
// not change under them halfway through.
//
// The copy rules (what is stripped, what provenance the copy claims, what is
// deliberately NOT adapted) live in @ava/core health/starters, shared with the
// IDE. This file shows the shelf and asks.

import { useState, useEffect, useMemo, useRef } from 'react';
import { t, tt, useLocale } from '../i18n';
import { Icon } from './Icon';
import { DateField } from './DateField';
import { orderForProfile, shapeOf, weekdayNumbers } from '../../../../core/dist/health/starters.js';
import { startCheck, withoutLeftOut, planRefs, type StarterFit, type FitState } from '../../../../core/dist/health/library-fit.js';
import type { PlanSafety } from '../pages/HealthPlans';
import type { CuratedPlanSummary, CuratedPlanDetail, HealthProfile } from '../types/messages';

/** YYYY-MM-DD in LOCAL terms. NOT toISOString().slice(0,10) — that renders the
 *  instant in UTC, so local midnight comes back as yesterday east of Greenwich
 *  and the plan starts a day early. */
function localYmd(d: Date): string {
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T00:00:00`);
  d.setDate(d.getDate() + n);
  return localYmd(d);
}

/** The next Monday strictly after today — "next Monday" on a Monday means the
 *  one coming, not this morning. */
function nextMonday(from: string): string {
  const d = new Date(`${from}T00:00:00`);
  const delta = (8 - d.getDay()) % 7 || 7;
  d.setDate(d.getDate() + delta);
  return localYmd(d);
}

function durationLabel(days: number): string {
  if (days === 1) return t('health.starters.single_session');
  if (days === 7) return t('health.starters.one_week');
  return `${days} ${t('health.starters.days')}`;
}

/**
 * The shelf itself — cards, on the page, not behind a button.
 *
 * Shares its helpers with the sheet above rather than restating them: the
 * duration wording and the profile ordering are the same decisions whether you
 * are browsing or committing, and two copies of them is how they drift.
 */
export function StarterShelf({
  plans, loading, error, profile, onOpen, onLoad, fits,
}: {
  plans: CuratedPlanSummary[];
  loading: boolean;
  error: string | null;
  profile: HealthProfile | null;
  /** "Fits you" / "needs a swap" per plan id (Health Part 3). Absent: no rules, no marker. */
  fits?: Record<string, StarterFit>;
  onOpen: (id: string) => void;
  onLoad: () => void;
}) {
  useLocale();
  useEffect(() => { if (!plans.length && !loading && !error) onLoad(); }, [plans.length, loading, error, onLoad]);

  // Their stated goal first, NOT a filter — the same rule the sheet uses, and
  // for the same reason: the week someone needs may be the one they would not
  // have gone looking for.
  const ordered = useMemo(
    () => orderForProfile(plans, profile?.goals?.primary ?? null, profile?.goals?.secondary ?? null),
    [plans, profile],
  );

  if (error) return null;
  if (!loading && !ordered.length) return null;

  return (
    <section className="mb-5">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="text-[13px] font-medium text-[var(--text-primary)]">{t('health.starters.shelf_title')}</h3>
        <span className="text-[10px] text-[var(--text-muted)]">{t('health.starters.shelf_hint')}</span>
      </div>

      {loading && !ordered.length ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map(i => (
            <div key={i} className="h-[132px] animate-pulse rounded-lg border border-[var(--border)] bg-[var(--bg-input)]/40" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ordered.map(p => (
              <button
                key={p.id}
                type="button"
                onClick={() => onOpen(p.id)}
                className="group flex cursor-pointer flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-transparent text-left transition hover:border-[var(--accent)]/40"
              >
                <span className="flex h-[74px] w-full items-center justify-center overflow-hidden bg-black/20">
                  {p.cover_image_url
                    ? <img src={p.cover_image_url} alt="" className="h-full w-full object-cover" loading="lazy" />
                    : <Icon.fitness size={18} />}
                </span>
                <span className="flex min-w-0 flex-1 flex-col p-2.5">
                  <span className="block truncate text-[12px] font-medium text-[var(--text-primary)]">{p.title}</span>
                  <StarterFitLine fit={fits?.[p.id]} />
                  <span className="mt-1 flex flex-wrap gap-1">
                    {[
                      durationLabel(p.duration_days),
                      p.days_per_week ? `${p.days_per_week}/wk` : null,
                      p.minutes_per_session ? `${p.minutes_per_session} min` : null,
                    ].filter(Boolean).map(bit => (
                      <span key={bit as string} className="rounded-full border border-[var(--border)] px-1.5 py-0.5 text-[9px] text-[var(--text-muted)]">{bit}</span>
                    ))}
                  </span>
                  {/* Rating where there is one; the start count regardless.
                      A plan nobody has rated yet has only the second, and
                      "0/5" on its own reads as judged rather than as new. */}
                  <span className="mt-1.5 flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                    <span style={{ color: p.average_rating ? '#fbbf24' : 'var(--text-muted)' }}>{'\u2605'}</span>
                    {p.average_rating ?? 0}/5
                    {p.rating_count ? ` (${p.rating_count})` : ''}
                    {p.start_count > 0 && (
                      <span className="ml-1.5 border-l border-[var(--border)] pl-1.5">
                        {t('health.starters.started', { count: p.start_count })}
                      </span>
                    )}
                  </span>
                </span>
              </button>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * One ready-made plan, in full — the same content whether it is shown in a
 * sheet (the "New plan" flow) or in page (the room's Ready-made tab, where a
 * recipe or an exercise would appear the same way).
 *
 * Extracted rather than written twice: the copy note, the "not adapted" note,
 * the day list and the start picker are all decisions about what somebody is
 * agreeing to, and two copies of that is how one of them ends up out of date.
 */
export function StarterDetailBody({
  open, detailLoading, profile, starting, onStart, onOpenExercise, thumbnails, safety,
}: {
  /** Their hard rules. Without it nothing can be checked, so nothing starts. */
  safety?: PlanSafety;
  open: CuratedPlanDetail | null;
  detailLoading: boolean;
  profile: HealthProfile | null;
  starting: boolean;
  /** A date for every session, in template order. Rest is derived from the
   *  gaps, so it is not passed. `fitted` is the plan without what breaks
   *  their rules: build from that, never from the original. */
  onStart: (placements: Array<{ day_index: number; date: string }>, fitted: CuratedPlanDetail) => void;
  /** Opens the catalogue exercise behind a movement. Omitted where there is
   *  nowhere to show one — a row that looks like a link and does nothing is
   *  worse than a row that does not look like one. */
  onOpenExercise?: (slug: string) => void;
  /** Exercise pictures by slug, fetched with the plan. Absent is fine: the
   *  rows fall back to a placeholder rather than reserving empty space. */
  thumbnails?: Record<string, string | null>;
}) {
  useLocale();
  const today = localYmd(new Date());

  // Every item checked against their hard rules before Start (22 Dec 2026).
  // The card said "Needs a swap", but Start copied the plan whole.
  const fitState: FitState = { results: (safety?.results ?? {}) as FitState['results'], checked: safety?.checked ?? false };
  const asked = useRef(new Set<string>());
  const askRules = () => {
    if (!open || !safety) return;
    const refs = planRefs(open.days);
    const fresh = (xs: string[]) => xs.filter(x => !fitState.results[x] && !asked.current.has(x));
    const r = fresh(refs.recipes), e = fresh(refs.exercises);
    if (!r.length && !e.length) return;
    [...r, ...e].forEach(x => asked.current.add(x));
    safety.onCheck(r, e);
  };
  // Opened: a fresh check, since Ava may have saved new rules from the chat.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { safety?.onFresh?.(); }, [open?.id]);
  useEffect(() => {
    if (Object.keys(fitState.results).length === 0) asked.current.clear();
    askRules();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open?.id, safety?.results]);
  const start = useMemo(() => startCheck(open?.days ?? [], fitState), [open, fitState.results, fitState.checked]);
  const dayTitle = (n: number) => { const d = open?.days.find(x => x.day_index === n); return `${t('health.starters.day')} ${n}${d?.title ? ` — ${d.title}` : ''}`; };

  /** The days you actually DO something: training and active recovery. Plain
   *  rest is not placed — it is what the gaps between these already mean. */
  const sessions = useMemo(
    () => (open?.days ?? []).filter(d => d.kind !== 'rest'),
    [open],
  );

  /** date per template day_index. Seeded from the profile's training days so
   *  most people confirm rather than fill anything in. */
  const [dates, setDates] = useState<Record<number, string>>({});
  /** Rows the user has moved by hand. A later default must not shove these. */
  const [pinned, setPinned] = useState<Set<number>>(new Set());

  const weekdays = useMemo(
    () => weekdayNumbers(profile?.training?.training_days),
    [profile],
  );

  // Seed once per plan: walk forward from today, dropping each session on the
  // next day they train. With no training days on file, consecutive days —
  // which is what the plan itself assumes.
  useEffect(() => {
    if (!sessions.length) return;
    setPinned(new Set());
    const seeded: Record<number, string> = {};
    let cursor = today;
    for (const d of sessions) {
      if (weekdays.length) {
        let guard = 0;
        while (guard < 14 && !weekdays.includes(new Date(`${cursor}T00:00:00`).getDay())) {
          cursor = addDays(cursor, 1);
          guard++;
        }
      }
      seeded[d.day_index] = cursor;
      cursor = addDays(cursor, 1);
    }
    setDates(seeded);
  }, [open?.id, sessions.length]);

  const setOne = (dayIndex: number, value: string) => {
    setPinned(prev => new Set(prev).add(dayIndex));
    setDates(prev => ({ ...prev, [dayIndex]: value }));
  };

  /** Shift everything that has NOT been placed by hand, keeping the spacing. */
  const shiftTo = (firstDate: string) => {
    const first = sessions[0];
    if (!first) return;
    const oldFirst = dates[first.day_index];
    if (!oldFirst) return;
    const delta = Math.round(
      (new Date(`${firstDate}T00:00:00`).getTime() - new Date(`${oldFirst}T00:00:00`).getTime()) / 86400000,
    );
    if (!delta) return;
    setDates(prev => {
      const next = { ...prev };
      for (const d of sessions) {
        if (pinned.has(d.day_index) && d.day_index !== first.day_index) continue;
        const cur = prev[d.day_index];
        if (cur) next[d.day_index] = addDays(cur, delta);
      }
      return next;
    });
  };

  const chosen = sessions.map(d => dates[d.day_index]).filter(Boolean) as string[];
  const clash = new Set(chosen).size !== chosen.length;
  const sorted = [...chosen].sort();
  const spanDays = sorted.length
    ? Math.round((new Date(`${sorted[sorted.length - 1]}T00:00:00`).getTime() - new Date(`${sorted[0]}T00:00:00`).getTime()) / 86400000) + 1
    : 0;
  const shape = open ? shapeOf(open.days) : null;

  return (
    <>
      {!open ? (
        <div className="py-10 text-center text-[12px] text-[var(--text-muted)]">
          {detailLoading ? t('health.starters.loading') : t('health.starters.failed')}
        </div>
      ) : (
        <div className="space-y-4">
          {/* The plan's own identity. This used to be supplied by the sheet's
              chrome, so the in-page view had no name on it — a screen for
              choosing between plans that never said which one you were reading. */}
          <header>
            <h2 className="text-[22px] font-light leading-tight text-vscode-foreground">{open.title}</h2>
            {open.summary && (
              <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">{open.summary}</p>
            )}
            {open.goal && (
              <div className="mt-2 text-[10px] font-medium uppercase tracking-[0.3em] text-[var(--accent)]">{open.goal.replace(/_/g, ' ')}</div>
            )}
          </header>

          <div className="flex flex-wrap gap-1.5">
            {[
              durationLabel(open.duration_days),
              shape ? `${shape.training} ${t('health.starters.sessions')}` : null,
              shape && shape.rest > 0 ? `${shape.rest} ${t('health.starters.rest_days')}` : null,
              open.minutes_per_session ? `${open.minutes_per_session} ${t('health.starters.minutes')}` : null,
            ].filter(Boolean).map(bit => (
              <span key={bit as string} className="rounded-full border border-[var(--border)] px-2.5 py-0.5 text-[10px] text-[var(--text-muted)]">{bit}</span>
            ))}
          </div>

          {open.description ? (
            <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">{open.description}</p>
          ) : shape ? (
            /* Every published template has a null description. Rather than show
               a gap, say what the week actually asks of you — which is the thing
               somebody choosing a plan needs to know anyway. */
            <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
              {t('health.starters.shape_summary', {
                sessions: shape.training,
                exercises: shape.exercises,
                days: open.duration_days,
              })}
            </p>
          ) : null}

          <div>
            <div className="mb-1 text-[10px] uppercase tracking-wider text-[var(--text-muted)]">{t('health.starters.equipment')}</div>
            <p className="text-[12px] text-[var(--text-secondary)]">
              {open.equipment.length ? open.equipment.join(', ') : t('health.starters.no_equipment')}
            </p>
          </div>

          {/* The whole week, before the button. Starting is then an informed
              act rather than a blind one — which is what makes landing it
              ACTIVE rather than as a draft defensible. */}
          <ul className="space-y-1">
            {open.days.map(d => {
              const rest = (d.training?.length ?? 0) === 0;
              return (
                <li key={d.day_index} className="rounded-lg border border-[var(--border)] px-3 py-2">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 text-[12px] text-[var(--text-primary)]">
                      {t('health.starters.day')} {d.day_index}{d.title ? ` — ${d.title}` : ''}
                    </span>
                    <span className={`shrink-0 text-[11px] ${rest ? 'text-[var(--text-muted)]' : 'text-[var(--text-secondary)]'}`}>
                      {rest ? t('health.starters.rest') : `${d.training.length} ${t('health.starters.exercises')}`}
                    </span>
                  </div>
                  {/* The movements themselves. Nobody commits a month of
                      training on the strength of a count, and sets/reps come
                      with the name because "Squat 5 x 5" and "Squat 3 x 12"
                      are different plans. */}
                  {!rest && (
                    <ul className="mt-2 space-y-1">
                      {d.training.map((ex, i) => {
                        const slug = ex.ref?.slug;
                        const canOpen = !!slug && !!onOpenExercise;
                        const numbers = [
                          ex.sets && ex.reps ? `${ex.sets} × ${ex.reps}` : ex.sets ? `${ex.sets}` : ex.reps,
                          ex.rest_seconds ? t('health.starters.rest_seconds', { seconds: ex.rest_seconds }) : null,
                          ex.tempo,
                        ].filter(Boolean).join(' · ');
                        const Row = canOpen ? 'button' : 'div';
                        return (
                          <li key={ex.id ?? i}>
                            {/* Tapping opens the catalogue exercise — the demo,
                                the muscles, the cues, the contraindications.
                                A name on its own tells somebody nothing about
                                whether they can do it. */}
                            <Row
                              {...(canOpen ? { type: 'button' as const, onClick: () => onOpenExercise!(slug!) } : {})}
                              className={`flex w-full gap-2.5 rounded-md px-2 py-1.5 text-left transition ${
                                canOpen
                                  ? 'cursor-pointer border border-transparent bg-transparent hover:border-[var(--accent)]/30 hover:bg-[var(--accent)]/5'
                                  : ''
                              }`}
                            >
                              {/* The movement's own picture, from the catalogue.
                                  A name alone tells somebody nothing about a
                                  movement they have never done. */}
                              <span className="h-9 w-9 shrink-0 overflow-hidden rounded-md border border-[var(--border)] bg-black/20">
                                {slug && thumbnails?.[slug] && (
                                  <img src={thumbnails[slug]!} alt="" className="h-full w-full object-cover" loading="lazy" />
                                )}
                              </span>
                              <span className="min-w-0 flex-1">
                              <span className="flex items-baseline justify-between gap-3">
                                <span className="min-w-0 text-[12px] text-[var(--text-primary)] first-letter:uppercase">
                                  {ex.name}
                                  {canOpen && <span className="ml-1.5 text-[10px] text-[var(--accent)]">›</span>}
                                </span>
                                {numbers && <span className="shrink-0 text-[11px] text-[var(--text-muted)]">{numbers}</span>}
                              </span>
                              {/* The cue the plan wrote for this movement — why
                                  it is here rather than another one. */}
                              {ex.notes && (
                                <span className="mt-0.5 block text-[10px] leading-relaxed text-[var(--text-muted)]">{ex.notes}</span>
                              )}
                              </span>
                            </Row>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>

          {/* Both said BEFORE the button. What starting does, and what it
              deliberately does not do. */}
          <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">{t('health.starters.copy_note')}</p>
          <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">{t('health.starters.rules_note')}</p>

          {start.leftOut.length > 0 && (
            <div className="space-y-2 rounded-lg border border-amber-400/40 bg-amber-400/10 p-3">
              <div className="text-[11px] font-medium text-amber-200">{t('health.starters.left_out_title')}</div>
              <ul className="space-y-1.5">
                {start.leftOut.map((x, i) => (
                  <li key={`${x.day_index}-${x.slug}-${i}`} className="text-[11px] leading-relaxed text-[var(--text-primary)]">
                    <span className="first-letter:uppercase">{x.name}</span>
                    <span className="text-[var(--text-muted)]"> · {dayTitle(x.day_index)} · {x.reasons.join('; ')}</span>
                    {x.alternatives.length > 0 && (
                      <span className="block text-[10px] text-[var(--text-muted)]">{tt('health.wizard.easier_version', 'Easier version')}: {x.alternatives.map(a => a.name).join(', ')}</span>
                    )}
                  </li>
                ))}
              </ul>
              <p className="text-[10px] leading-relaxed text-[var(--text-muted)]">{t('health.starters.left_out_hint')}</p>
            </div>
          )}

          {/* Every session is yours to place. Rest is not a row: a rest day
              says "do not train", and the gaps between these dates already say
              it. What is a row is anything you actually do — training and
              active recovery alike. */}
          <div className="space-y-3 rounded-lg border border-[var(--border)] p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">{t('health.starters.when')}</div>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {([
                  [today, t('health.starters.when_today')],
                  [addDays(today, 1), t('health.starters.when_tomorrow')],
                  [nextMonday(today), t('health.starters.when_next_monday')],
                ] as Array<[string, string]>).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => shiftTo(value)}
                    className="rounded-full border border-[var(--border)] px-2.5 py-1 text-[11px] text-[var(--text-muted)] transition cursor-pointer hover:text-[var(--text-secondary)]"
                  >{label}</button>
                ))}
              </div>
            </div>

            <ul className="space-y-1.5">
              {sessions.map((d, i) => (
                <li key={d.day_index} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 text-[12px] text-[var(--text-primary)]">
                    <span className="text-[var(--text-muted)]">{t('health.starters.session_n', { n: i + 1 })}</span>
                    {d.title ? ` · ${d.title}` : ''}
                    {d.kind === 'active_recovery' && (
                      <span className="ml-1.5 rounded-full border border-[var(--border)] px-1.5 py-0.5 text-[9px] text-[var(--text-muted)]">
                        {t('health.starters.active_recovery')}
                      </span>
                    )}
                  </span>
                  <DateField
                    size="sm"
                    value={dates[d.day_index] ?? null}
                    onChange={(v) => v && setOne(d.day_index, v)}
                  />
                </li>
              ))}
            </ul>

            {/* Where "3 sessions" becomes "runs 12 days" without it being a
                surprise after the fact. */}
            {spanDays > 0 && (
              <p className="text-[10px] leading-relaxed text-[var(--text-muted)]">
                {t('health.starters.runs_for', { days: spanDays, sessions: sessions.length })}
              </p>
            )}

            {clash && (
              <p className="text-[10px] leading-relaxed text-red-400">{t('health.starters.same_day')}</p>
            )}
          </div>

          {start.state === 'unchecked' && (
            <div role="status" className="flex items-center justify-between gap-3 rounded-md border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-[11px] text-amber-200">
              <span>{t('health.starters.cant_check')}</span>
              <button type="button" onClick={() => { asked.current.clear(); askRules(); }} className="shrink-0 cursor-pointer underline">{t('health.starters.check_again')}</button>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              if (!open) return;
              const placements = sessions.map(d => ({ day_index: d.day_index, date: dates[d.day_index] })).filter(p => p.date);
              const days = withoutLeftOut(open.days, start.leftOut, (items) => t('health.starters.left_out_day', { items }));
              onStart(placements, { ...open, days });
            }}
            disabled={starting || clash || chosen.length !== sessions.length || start.state !== 'ready'}
            className="w-full rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-2 text-[12px] font-medium text-[var(--accent)] transition enabled:cursor-pointer enabled:hover:bg-[var(--accent)]/20 disabled:opacity-50"
          >
            {starting ? t('health.starters.starting') : start.state === 'pending' ? tt('health.wizard.checking_short', 'Checking…') : t('health.starters.start')}
          </button>
        </div>
      )}
    </>
  );
}

/**
 * One line under a ready-made plan's title: does it fit their rules?
 * Only said once every item has been checked; a plan with a "take care"
 * exercise still fits (it is something to do differently, not never).
 */
function StarterFitLine({ fit }: { fit?: StarterFit }) {
  if (!fit || fit.state === 'pending') return null;
  const look = fit.state === 'fits'
    ? { fg: '#a6e3a1', text: fit.cautions.length ? tt('health.fit.starter_fits_care', 'Fits you · {n} to take care with').replace('{n}', String(fit.cautions.length)) : tt('health.fit.starter_fits', 'Fits you') }
    : fit.state === 'swap'
      ? { fg: '#f38ba8', text: tt('health.fit.starter_swap', 'Needs a swap · {n} not for you').replace('{n}', String(fit.blocked.length)) }
      : { fg: 'var(--text-muted)', text: tt('health.fit.starter_unchecked', 'Not checked against your rules') };
  return (
    <span className="mt-1 flex items-center gap-1 text-[10px]" style={{ color: look.fg }}>
      <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: look.fg }} aria-hidden />
      {look.text}
    </span>
  );
}
