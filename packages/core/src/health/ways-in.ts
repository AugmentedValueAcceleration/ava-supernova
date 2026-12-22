/**
 * The ways into the library when someone builds a plan by hand (Health
 * planning, Part 3, 22 Dec 2026).
 *
 * The library tabs have shelves, body parts and goal chips; building a plan
 * had a search box. The wizard, the plan editor's picker and the day view all
 * use this one set of rules, in both apps.
 *
 * It opens on what suits the profile and never hides the rest: one tap
 * clears it, and typing a search looks through the whole library.
 *
 * Pure: safe to import from a browser bundle.
 */

import { expandCuisines, neighbourCuisines, type CuisineTaste } from './cuisines.js';

export interface WaysIn {
  /** Exercises: a goal or activity chip. Recipes: a course. */
  category: string | null;
  bodyPart: string | null;
  shelf: string | null;
  /** Recipes: their home cooking, or that and its neighbours. */
  home: null | 'home' | 'near';
}

export const EVERYTHING: WaysIn = { category: null, bodyPart: null, shelf: null, home: null };

export const isEverything = (w: WaysIn): boolean => !w.category && !w.bodyPart && !w.shelf && !w.home;

/** What a library search needs to know. */
export interface LibrarySearch {
  q: string;
  offset: number;
  category: string | null;
  bodyPart?: string | null;
  shelf?: string | null;
  cuisines?: string[];
}

interface WaysInProfile {
  constraints?: { equipment_available?: string[] | null } | null;
  food?: CuisineTaste | null;
  training?: {
    experience?: string | null; focus_areas?: string[] | null;
    exercises_liked?: string[] | null; exercises_disliked?: string[] | null;
  } | null;
}

/** Home cooking is offered as a way in once they have said what it is. */
export const hasHomeCooking = (p: WaysInProfile | null | undefined): boolean => expandCuisines(p?.food?.home_cuisines).length > 0;

/**
 * Where the library opens.
 *
 * Recipes: their home cooking, when they asked to stay close to home.
 * Exercises: the one body part they are working on (two or more would have to
 * pick for them, so none), and "No equipment" when that is all they have, or
 * "Beginner-friendly" when they are starting out.
 *
 * Not their goal: some goals hold only a handful of moves, and a training day
 * needs more than one kind.
 */
export function openingWaysIn(kind: 'exercise' | 'recipe', p: WaysInProfile | null | undefined): WaysIn {
  if (!p) return EVERYTHING;
  if (kind === 'recipe') {
    return p.food?.adventure === 'close_to_home' && hasHomeCooking(p) ? { ...EVERYTHING, home: 'home' } : EVERYTHING;
  }
  const areas = p.training?.focus_areas ?? [];
  const kit = p.constraints?.equipment_available ?? [];
  const noKit = kit.length > 0 && kit.every((k) => k === 'bodyweight' || k === 'mat');
  return {
    ...EVERYTHING,
    bodyPart: areas.length === 1 ? areas[0]! : null,
    shelf: noKit ? 'no_equipment' : p.training?.experience === 'beginner' ? 'beginner' : null,
  };
}

/** Every recipe shelf is main meals, so a shelf and another course cannot both hold. */
const courseTakesShelf = (course: string | null | undefined): boolean => !course || course === 'main';

/** Tap a course, goal or activity; tapping the one that is on takes it off. */
export function tapCategory(kind: 'exercise' | 'recipe', w: WaysIn, category: string | null): WaysIn {
  const next = category === w.category ? null : category;
  return { ...w, category: next, shelf: kind === 'recipe' && !courseTakesShelf(next) ? null : w.shelf };
}

export function tapShelf(kind: 'exercise' | 'recipe', w: WaysIn, shelf: string): WaysIn {
  const next = shelf === w.shelf ? null : shelf;
  return { ...w, shelf: next, category: next && kind === 'recipe' && !courseTakesShelf(w.category) ? null : w.category };
}

export const tapBodyPart = (w: WaysIn, bodyPart: string): WaysIn => ({ ...w, bodyPart: bodyPart === w.bodyPart ? null : bodyPart });
export const tapHome = (w: WaysIn): WaysIn => ({ ...w, home: w.home ? null : 'home' });

/** The search these ways in make. `course` is the meal being filled, when there is one. */
export function searchFor(w: WaysIn, p: WaysInProfile | null | undefined, o: { q: string; offset: number; course?: string | null }): LibrarySearch {
  const category = o.course ?? w.category;
  const home = w.home ? expandCuisines(p?.food?.home_cuisines) : [];
  const cuisines = w.home === 'near' ? [...home, ...neighbourCuisines(home)] : home;
  return {
    q: o.q.trim(), offset: o.offset, category,
    ...(w.bodyPart ? { bodyPart: w.bodyPart } : {}),
    ...(w.shelf && (!o.course || courseTakesShelf(o.course)) ? { shelf: w.shelf } : {}),
    ...(cuisines.length ? { cuisines } : {}),
  };
}

/** Fewer dishes than this from home and the plan would soon repeat itself. */
export const FEW_HOME_DISHES = 12;

/** Offer the neighbours when home cooking alone has little to show. */
export function offerNeighbours(w: WaysIn, p: WaysInProfile | null | undefined, total: number): boolean {
  return w.home === 'home' && total < FEW_HOME_DISHES && neighbourCuisines(p?.food?.home_cuisines).length > 0;
}

const lc = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
const stem = (w: string) => w.replace(/(es|s)$/, '');

/** Exercises they enjoy first, ones they hate last. It orders and never hides. */
export function orderExercises<T extends { name: string }>(items: T[], p: WaysInProfile | null | undefined): T[] {
  const words = (xs?: string[] | null) => (xs ?? []).map((x) => stem(lc(x))).filter(Boolean);
  const liked = words(p?.training?.exercises_liked), hated = words(p?.training?.exercises_disliked);
  if (!liked.length && !hated.length) return items;
  const score = (i: T) => {
    const n = lc(i.name);
    return (liked.some((w) => n.includes(w)) ? 1 : 0) - (hated.some((w) => n.includes(w)) ? 3 : 0);
  };
  return items
    .map((item, index) => ({ item, index, s: score(item) }))
    .sort((a, b) => b.s - a.s || a.index - b.index)
    .map((x) => x.item);
}
