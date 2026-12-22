/**
 * What someone enjoys, as the planners use it (Health planning, Part 4,
 * 22 Dec 2026): Ava's search and plan tools, and the website's plan and day
 * generators. One copy, so "hates burpees" means the same on every route.
 *
 * Exercises they hate stay out of a plan unless they ask for one by name.
 * Everything else here steers and never hides. Allergies, diet, injuries and
 * kit are not here: those are hard rules (safety.ts).
 *
 * Pure: safe to import from a browser bundle or the website.
 */

import { cuisineName } from './cuisines.js';
import { goalsOf } from './goals.js';
import { orderByPreference } from './library-fit.js';

/** The parts of a stored health profile that hold taste, any shape tolerated. */
export interface TasteProfile {
  goals?: { primary?: string | null; secondary?: string | null } | null;
  food?: {
    likes?: string[]; dislikes?: string[];
    cuisines?: string[] | null; home_cuisines?: string[] | null; adventure?: string | null;
  } | null;
  training?: {
    experience?: string | null; focus_areas?: string[] | null;
    exercises_liked?: string[] | null; exercises_disliked?: string[] | null;
  } | null;
  kitchen?: { batch_cooking?: string | null } | null;
}

/** The choices as sentences Ava can act on. */
export const ADVENTURE_TEXT: Readonly<Record<string, string>> = {
  close_to_home: 'close to home (mostly their home cooking, then neighbouring cuisines)',
  a_mix: 'a mix (home cooking as the base, a few dishes a week from elsewhere)',
  surprise_me: 'surprise me (the whole library, with variety across the week)',
};
export const BATCH_TEXT: Readonly<Record<string, string>> = {
  cook_fresh: 'cooks fresh each time',
  eat_twice: 'happy to cook once and eat twice',
  freeze_extra: 'happy to cook extra and freeze some',
};

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : []);
const stem = (w: string): string =>
  w.length < 3 ? w : w.replace(/ies$/, 'y').replace(/([^s])s$/, '$1').replace(/e+$/, '');
const words = (s: string): string[] => s.toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean).map(stem);
/** Written without spaces between words, so there are no words to line up. */
const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff\u0e00-\u0e7f]/;

/**
 * Does this text name the exercise they wrote? Whole words in a row, with
 * plurals and hyphens ignored: "Burpees" finds "Burpee Broad Jump" and
 * "pushups" finds "Narrow Push-Up", but "row" does not find "Narrow Push-Up".
 */
export function namesExercise(text: string, written: string): boolean {
  if (UNSPACED.test(written)) return text.includes(written.trim());
  const n = words(text), target = words(written).join('');
  if (!target) return false;
  return n.some((_, i) => {
    let run = '';
    for (let j = i; j < n.length && run.length < target.length; j++) run += n[j];
    return run === target;
  });
}

export const isHated = (name: string, p: TasteProfile | null | undefined): boolean =>
  list(p?.training?.exercises_disliked).some((w) => namesExercise(name, w));
export const isEnjoyed = (name: string, p: TasteProfile | null | undefined): boolean =>
  list(p?.training?.exercises_liked).some((w) => namesExercise(name, w));

/** Leave out what they hate, unless their own request names it. */
export function withoutHated<T extends { name: string }>(items: T[], p: TasteProfile | null | undefined, request = ''): T[] {
  const hated = list(p?.training?.exercises_disliked).filter((w) => !namesExercise(request, w));
  return hated.length ? items.filter((i) => !hated.some((w) => namesExercise(i.name, w))) : items;
}

/**
 * The recipes to show a planner that can only be shown so many: theirs first
 * (orderByPreference), the rest spread across cuisines instead of whatever
 * order the library is in, and always enough breakfasts and snacks to fill a
 * week.
 */
export function recipesForPlanner<T extends { name: string; course?: string | null; cuisine_name?: string | null }>(
  items: T[], p: TasteProfile | null | undefined, max: number,
): T[] {
  const byCuisine = new Map<string, T[]>();
  for (const i of items) {
    const k = i.cuisine_name ?? '';
    byCuisine.set(k, [...(byCuisine.get(k) ?? []), i]);
  }
  const rows = [...byCuisine.values()], spread: T[] = [];
  for (let n = 0; spread.length < items.length; n++) for (const r of rows) if (n < r.length) spread.push(r[n]!);
  const ordered = orderByPreference(spread, p);
  if (ordered.length <= max) return ordered;
  const share = Math.floor(max / 6);
  const kept = new Set([
    ...ordered.filter((i) => i.course === 'breakfast').slice(0, share),
    ...ordered.filter((i) => i.course === 'snack').slice(0, share),
  ]);
  for (const i of ordered) { if (kept.size >= max) break; kept.add(i); }
  return ordered.filter((i) => kept.has(i));
}

/** The hated exercises in these days, by name. */
export function hatedInDays(days: ReadonlyArray<{ training?: ReadonlyArray<{ name: string }> | null }>, p: TasteProfile | null | undefined): string[] {
  return [...new Set(days.flatMap((d) => (d.training ?? []).map((e) => e.name)).filter((n) => isHated(n, p)))];
}

/** Taste as lines for a planner's prompt; empty when they have said nothing. */
export function tasteLines(p: TasteProfile | null | undefined, type: 'fitness' | 'meal' | 'combined'): string[] {
  const out: string[] = [];
  if (!p) return out;
  const { second } = goalsOf<string>({ primary: p.goals?.primary ?? null, secondary: p.goals?.secondary ?? null });
  if (second) out.push(`Second goal, after the main one: ${second.replace(/_/g, ' ')}.`);
  if (type !== 'meal') {
    const focus = list(p.training?.focus_areas).map((a) => a.replace(/_/g, ' ') + (a === 'upper' || a === 'lower' ? ' body' : ''));
    if (focus.length) out.push(`Wants to work on: ${focus.join(', ')}. Give it a little more of the week, and still train the rest.`);
    const liked = list(p.training?.exercises_liked);
    if (liked.length) out.push(`Enjoys: ${liked.join(', ')}. Use them where they fit.`);
    const hated = list(p.training?.exercises_disliked);
    if (hated.length) out.push(`Hates: ${hated.join(', ')}. Leave these out unless asked for by name.`);
  }
  if (type !== 'fitness') {
    const home = list(p.food?.home_cuisines).map(cuisineName);
    if (home.length) out.push(`Home cooking (their everyday food): ${home.join(', ')}.`);
    const far = p.food?.adventure ? ADVENTURE_TEXT[p.food.adventure] : undefined;
    if (far) out.push(`How adventurous with food: ${far}.`);
    const fav = list(p.food?.cuisines).map(cuisineName);
    if (fav.length) out.push(`Favourite cuisines: ${fav.join(', ')}.`);
    const likes = list(p.food?.likes), dislikes = list(p.food?.dislikes);
    if (likes.length) out.push(`Likes: ${likes.join(', ')}.`);
    if (dislikes.length) out.push(`Dislikes: ${dislikes.join(', ')}. Keep these out.`);
    const batch = p.kitchen?.batch_cooking ? BATCH_TEXT[p.kitchen.batch_cooking] : undefined;
    if (batch) out.push(`Batch cooking: ${batch}.`);
  }
  return out;
}
