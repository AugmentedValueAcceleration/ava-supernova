/**
 * "The library fits you" (Health & Nutrition, Part 3, 14 Nov 2026).
 *
 * The Recipes and Exercises tabs open showing only what fits the person's
 * HARD rules (allergens, diet, injuries marked "avoid", kit they don't have),
 * with one switch to see everything. The ready-made plans say "fits you" or
 * "needs a swap". Preferences (likes, dislikes, favourite cuisines) only
 * change the ORDER — they never hide anything.
 *
 * His decision (14 Nov): the person's computer does the filtering. The
 * verdicts come from the same safety check the plan wizard uses
 * (health_safety_check → core health/safety.ts), which reads the profile on
 * their machine and sends only slugs to the server. The website never sees
 * their rules.
 *
 * Pure, no Node imports: the extension webview and the IDE both import this
 * file, so the two apps cannot drift apart.
 */

import { cuisineScore, type CuisineTaste } from './cuisines.js';

export interface FitVerdict {
  verdict: 'ok' | 'warn' | 'blocked';
  reasons: string[];
  unverified?: string[];
  /** Kit it needs that the profile does not list (slugs). */
  missingKit?: string[];
  /** Easier versions to offer, for an exercise that breaks a rule or needs care. */
  alternatives?: Array<{ slug: string; name: string }>;
}

/**
 * Blocked ONLY because of kit (5 Dec 2026). That is not a fault in the
 * exercise and not a rule they set against it: it may be kit they own and
 * never listed. Screens label it "Needs …" and offer "I have this now"
 * instead of "Doesn't fit".
 */
export function kitOnly(fit: FitVerdict | undefined): boolean {
  return !!fit && fit.verdict === 'blocked' && !!fit.missingKit?.length
    && fit.reasons.every((r) => r.startsWith('needs '));
}

/** The profile with this kit added — what "I have this now" saves. */
export function withKit<P extends ProfileLike>(profile: P, slugs: string[]): P {
  const have = profile.constraints?.equipment_available ?? [];
  return {
    ...profile,
    constraints: { ...(profile.constraints ?? {}), equipment_available: [...new Set([...have, ...slugs])] },
  };
}

export interface FitState {
  /** Verdicts by slug, from health_safety_result. */
  results: Record<string, FitVerdict>;
  /** False when the last check could not reach the library. */
  checked: boolean;
}

/** The hard-rule fields of a stored profile, any shape tolerated. */
interface ProfileLike {
  constraints?: { allergens?: string[]; dietary?: string[]; injuries?: string[]; equipment_available?: string[] } | null;
  food?: ({ likes?: string[]; dislikes?: string[] } & CuisineTaste) | null;
}

const filled = (v: unknown): boolean => Array.isArray(v) && v.some((x) => typeof x === 'string' && x.trim().length > 0);

/** True when the profile holds at least one hard rule. Same fields as safety.ts's safetyProfileFrom. */
export function profileHasHardRules(profile: ProfileLike | null | undefined): boolean {
  const c = profile?.constraints;
  return !!c && (filled(c.allergens) || filled(c.dietary) || filled(c.injuries) || filled(c.equipment_available));
}

export interface FitView<T> {
  /** What to draw, in order. */
  shown: T[];
  /** Left out because they break a hard rule (fitsOnly on). */
  hidden: number;
  /** Not answered yet — held back while fitsOnly is on, so nothing unchecked
   *  is presented as fitting. */
  pending: number;
  /** The check could not run. Everything is shown and the screen must say so. */
  failed: boolean;
}

/**
 * Which items of one page to show.
 *
 * - No hard rules: everything, nothing to say.
 * - Check failed: everything, with `failed` so the screen says it is unchecked.
 *   Hiding the whole library because the network blinked helps nobody, and
 *   calling it "fits you" would be a lie — so it is shown and labelled.
 * - fitsOnly: blocked and not-yet-answered are held back; cautions stay
 *   (things to do differently, not never).
 * - Show all: everything; the cards carry their verdicts.
 */
export function libraryFit<T extends { slug: string }>(
  items: T[],
  state: FitState,
  opts: { rules: boolean; fitsOnly: boolean },
): FitView<T> {
  if (!opts.rules) return { shown: items, hidden: 0, pending: 0, failed: false };
  const unanswered = items.filter((i) => !state.results[i.slug]);
  if (!state.checked && unanswered.length) return { shown: items, hidden: 0, pending: 0, failed: true };
  if (!opts.fitsOnly) return { shown: items, hidden: 0, pending: unanswered.length, failed: false };
  let hidden = 0, pending = 0;
  const shown: T[] = [];
  for (const i of items) {
    const v = state.results[i.slug];
    if (!v) { pending++; continue; }
    if (v.verdict === 'blocked') { hidden++; continue; }
    shown.push(i);
  }
  return { shown, hidden, pending, failed: false };
}

/** Slugs on this page with no verdict yet — what to ask the check about. */
export function slugsToCheck<T extends { slug: string }>(items: T[], state: FitState): string[] {
  return items.map((i) => i.slug).filter((s) => !state.results[s]);
}

const lc = (s: string) => s.trim().toLowerCase().replace(/[_-]+/g, ' ');

/**
 * Preferences steer, never hide: home cooking, favourite cuisines (as far as
 * their adventurous setting says, cuisines.ts) and liked foods first,
 * disliked foods last, everything else in the library's own order.
 * Matched on the recipe's name and cuisine — the list carries no ingredients,
 * so "mushrooms" moves "Mushroom risotto" down, not every dish with a
 * mushroom in it. Stable: equal scores keep their order.
 */
export function orderByPreference<T extends { name: string; cuisine_name?: string | null }>(
  items: T[],
  profile: ProfileLike | null | undefined,
): T[] {
  const likes = (profile?.food?.likes ?? []).map(lc).filter(Boolean);
  const dislikes = (profile?.food?.dislikes ?? []).map(lc).filter(Boolean);
  if (!likes.length && !dislikes.length && !profile?.food?.cuisines?.length && !profile?.food?.home_cuisines?.length) return items;
  // "mushrooms" should find "Mushroom risotto": compare on the word stem.
  const stem = (w: string) => w.replace(/(es|s)$/, '');
  const mentions = (name: string, word: string) => {
    const n = lc(name);
    return n.includes(word) || n.includes(stem(word));
  };
  const score = (i: T) => {
    let s = cuisineScore(i.cuisine_name, profile?.food);
    if (likes.some((w) => mentions(i.name, w))) s += 1;
    if (dislikes.some((w) => mentions(i.name, w))) s -= 3;
    return s;
  };
  return items
    .map((item, index) => ({ item, index, s: score(item) }))
    .sort((a, b) => b.s - a.s || a.index - b.index)
    .map((x) => x.item);
}

/** The recipe and exercise slugs a plan's days refer to. */
export function planRefs(days: Array<{
  meals?: Array<{ ref?: { slug: string } | null }> | null;
  training?: Array<{ ref?: { slug: string } | null }> | null;
}>): { recipes: string[]; exercises: string[] } {
  const recipes = new Set<string>(), exercises = new Set<string>();
  for (const d of days) {
    for (const m of d.meals ?? []) if (m.ref?.slug) recipes.add(m.ref.slug);
    for (const e of d.training ?? []) if (e.ref?.slug) exercises.add(e.ref.slug);
  }
  return { recipes: [...recipes], exercises: [...exercises] };
}

export interface StarterFit {
  state: 'fits' | 'swap' | 'pending' | 'unchecked';
  /** Items that break a hard rule (by slug). */
  blocked: string[];
  /** Items to take care with (by slug). */
  cautions: string[];
}

/**
 * One ready-made plan against their rules: "fits you" or "needs a swap".
 * A plan is only said to fit once every item in it has been answered.
 */
export function starterFit(refs: { recipes: string[]; exercises: string[] }, state: FitState): StarterFit {
  const slugs = [...refs.recipes, ...refs.exercises];
  const blocked: string[] = [], cautions: string[] = [];
  let unanswered = 0;
  for (const s of slugs) {
    const v = state.results[s];
    if (!v) { unanswered++; continue; }
    if (v.verdict === 'blocked') blocked.push(s);
    else if (v.verdict === 'warn') cautions.push(s);
  }
  if (blocked.length) return { state: 'swap', blocked, cautions };
  if (unanswered) return { state: state.checked ? 'pending' : 'unchecked', blocked, cautions };
  return { state: 'fits', blocked, cautions };
}

// ── Adding one item to a plan by hand ────────────────────────────────────────

/**
 * May this item go into a plan? (Health planning, Part 1, 22 Dec 2026.)
 *
 * The new-plan wizard checked every item, but EDITING a plan did not: the
 * plan editor's picker and the day view's add and swap put anything straight
 * in. This is the one answer all of them use, in both apps.
 *
 * - add: fits. `caution` holds the reasons when it needs care.
 * - refuse: breaks a hard rule, with the reasons.
 * - pending: no answer yet, so not added.
 * - unchecked: the check could not run, so not added. Could not check is
 *   never treated as safe.
 */
export type PickAnswer =
  | { state: 'add'; caution: string | null; unverified: string[] }
  | { state: 'refuse'; reasons: string[]; alternatives: Array<{ slug: string; name: string }> }
  | { state: 'pending' }
  | { state: 'unchecked' };

export function pickAnswer(slug: string, state: FitState): PickAnswer {
  const v = Object.prototype.hasOwnProperty.call(state.results, slug) ? state.results[slug] : undefined;
  if (!v) return { state: state.checked ? 'pending' : 'unchecked' };
  if (v.verdict === 'blocked') return { state: 'refuse', reasons: v.reasons, alternatives: v.alternatives ?? [] };
  return { state: 'add', caution: v.verdict === 'warn' && v.reasons.length ? v.reasons.join('; ') : null, unverified: v.unverified ?? [] };
}

/** The start of every caution the safety check writes into an exercise's notes. */
const CAUTION_STARTS = ['take care with ', 'not found in the library'];

/**
 * The notes for a row whose exercise was swapped: the new one's caution when
 * it has one; otherwise the person's own note stays, but a caution written
 * for the exercise that just left does not.
 */
export function notesAfterSwap(existing: string | null | undefined, caution: string | null): string | null {
  if (caution) return caution;
  const note = existing ?? null;
  return note && CAUTION_STARTS.some((c) => note.startsWith(c)) ? null : note;
}

// ── Starting a ready-made plan ───────────────────────────────────────────────

/** One item a ready-made plan leaves out for this person. */
export interface LeftOutItem {
  day_index: number;
  kind: 'exercise' | 'recipe';
  slug: string;
  name: string;
  reasons: string[];
  alternatives: Array<{ slug: string; name: string }>;
}

type StartItem = { name: string; ref?: { slug?: string | null } | null };
type StartDay = { day_index: number; notes?: string | null; training?: StartItem[]; meals?: StartItem[] };

/**
 * What starting this ready-made plan would leave out (his call, 22 Dec 2026).
 * The shelf card said "Needs a swap" but Start copied the plan whole, blocked
 * items included. Not ready until every library item has an answer.
 */
export function startCheck(days: StartDay[], state: FitState): { state: 'ready' | 'pending' | 'unchecked'; leftOut: LeftOutItem[] } {
  const leftOut: LeftOutItem[] = [];
  let unanswered = false;
  for (const d of days ?? []) {
    for (const [kind, items] of [['exercise', d.training], ['recipe', d.meals]] as const) {
      for (const it of items ?? []) {
        const slug = it.ref?.slug;
        if (!slug) continue;
        const a = pickAnswer(slug, state);
        if (a.state === 'refuse') leftOut.push({ day_index: d.day_index, kind, slug, name: it.name, reasons: a.reasons, alternatives: a.alternatives });
        else if (a.state !== 'add') unanswered = true;
      }
    }
  }
  return { state: !unanswered ? 'ready' : state.checked ? 'pending' : 'unchecked', leftOut };
}

/**
 * The days without those items. Each day that lost something says so in its
 * notes, so the gap is explained when they come to fill it. `noteFor` words it
 * in their language.
 */
export function withoutLeftOut<T extends StartDay>(days: T[], leftOut: LeftOutItem[], noteFor: (names: string) => string): T[] {
  if (!leftOut.length) return days;
  return days.map((d) => {
    const mine = leftOut.filter((x) => x.day_index === d.day_index);
    if (!mine.length) return d;
    const keep = (kind: 'exercise' | 'recipe') => (it: StartItem) => !mine.some((x) => x.kind === kind && x.slug === it.ref?.slug);
    const note = noteFor([...new Set(mine.map((x) => x.name))].join(', '));
    return {
      ...d,
      ...(d.training ? { training: d.training.filter(keep('exercise')) } : {}),
      ...(d.meals ? { meals: d.meals.filter(keep('recipe')) } : {}),
      notes: d.notes ? `${d.notes}\n${note}` : note,
    };
  });
}
