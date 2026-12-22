/**
 * Exercise shelves: the everyday ways into the exercise library.
 *
 * Two rows, both RULES rather than hand-picked lists, so they fill themselves
 * as exercises are made (the recipe shelves' model, recipe-shelves.ts):
 *
 *   Body parts  Upper body · Lower body · Core · Full body
 *   Shelves     No equipment · Beginner-friendly · Sweat it out
 *
 * This file is the one definition. The website (its cards, shelf pages and
 * the `body_part` / `shelf` API filters), the extension and IDE Exercises
 * tabs, and Ava's tools all read these rules. The database mirrors the body
 * parts in `exercises.body_parts` (migration 654, kept in sync by trigger),
 * and the required kit in `exercises.equipment_slugs`; tests hold the two to
 * the same rule.
 *
 * Every card and shelf is ALWAYS shown, with its count, even at 0 (his call
 * for recipes, 22 Dec 2026, and the same here).
 *
 * No "fat burning" shelf (22 Dec): no exercise burns fat from a particular
 * place, and fat loss comes mostly from food. "Sweat it out" holds the moves
 * that use the most energy, and its hint says so honestly.
 *
 * Pure data and pure functions: safe to import from a browser bundle.
 */

export type ExerciseBodyPartSlug = 'upper' | 'lower' | 'core' | 'full_body';
export type ExerciseShelfSlug = 'no_equipment' | 'beginner' | 'sweat';

export interface ExerciseBodyPart {
  slug: ExerciseBodyPartSlug;
  emoji: string;
}

export const EXERCISE_BODY_PARTS: readonly ExerciseBodyPart[] = [
  { slug: 'upper',     emoji: '💪' },
  { slug: 'lower',     emoji: '🦵' },
  { slug: 'core',      emoji: '🎯' },
  { slug: 'full_body', emoji: '🔥' },
];

export interface ExerciseShelfRule {
  /** Required kit must all be in this list (optional kit is ignored). */
  requiredKitWithin?: readonly string[];
  maxDifficulty?: number;
  minDifficulty?: number;
  /** On the shelf if the workout type is one of these … */
  workoutTypes?: readonly string[];
  /** … or the exercise type is one of these. */
  exerciseTypes?: readonly string[];
  /** Never on the shelf with one of these session roles. */
  excludeRoles?: readonly string[];
}

export interface ExerciseShelf {
  slug: ExerciseShelfSlug;
  emoji: string;
  rule: ExerciseShelfRule;
}

/** Kit that isn't really equipment: a floor and, at most, a mat. */
export const NO_EQUIPMENT_KIT = ['bodyweight', 'mat'] as const;

export const EXERCISE_SHELVES: readonly ExerciseShelf[] = [
  { slug: 'no_equipment', emoji: '🏠', rule: { requiredKitWithin: NO_EQUIPMENT_KIT } },
  { slug: 'beginner',     emoji: '🌱', rule: { maxDifficulty: 2 } },
  {
    slug: 'sweat', emoji: '💦',
    rule: {
      workoutTypes: ['conditioning', 'hiit', 'hybrid'],
      exerciseTypes: ['cardio', 'plyometric'],
      excludeRoles: ['warmup', 'cooldown'],
      // A brisk walk is good for you, but it is not "sweat it out".
      minDifficulty: 2,
    },
  },
];

/** Every workout type the library uses (exercises.workout_type). */
export const EXERCISE_WORKOUT_TYPES = [
  'strength', 'hypertrophy', 'conditioning', 'hiit', 'mobility', 'yoga', 'pilates',
  'recovery', 'running', 'cycling', 'hybrid',
] as const;

/** Which half of the body each muscle group is in, by name. Mirrors
 *  muscle_groups.category (checked 22 Dec 2026). Used where only names are
 *  in hand, such as when an exercise is being written. */
export const MUSCLE_GROUP_REGION: Readonly<Record<string, 'upper' | 'lower' | 'core' | 'full_body'>> = {
  chest: 'upper', 'upper back': 'upper', lats: 'upper', shoulders: 'upper', biceps: 'upper',
  triceps: 'upper', forearms: 'upper', traps: 'upper',
  glutes: 'lower', quadriceps: 'lower', hamstrings: 'lower', calves: 'lower', adductors: 'lower', abductors: 'lower',
  abs: 'core', obliques: 'core', 'lower back': 'core', 'hip flexors': 'core',
  'full body': 'full_body',
};

/**
 * A question for the writer, not a rule: when every main muscle is in one
 * half of the body but the supporting muscles reach into the other, the move
 * may work the whole body (a clean, a thruster, a burpee) and belong on Full
 * body. Returns the note to show, or null. The writer decides.
 */
export function fullBodyQuestion(muscles: ReadonlyArray<{ muscle: string; role: string }>): string | null {
  const region = (m: { muscle: string }) => MUSCLE_GROUP_REGION[m.muscle.trim().toLowerCase()];
  const prim = new Set(muscles.filter((m) => m.role === 'primary').map(region));
  const sec = new Set(muscles.filter((m) => m.role !== 'primary').map(region));
  if (prim.has('full_body') || (prim.has('upper') && prim.has('lower'))) return null;
  const other = prim.has('upper') ? 'lower' : prim.has('lower') ? 'upper' : null;
  if (!other || !sec.has(other)) return null;
  return `Every main muscle is in the ${other === 'upper' ? 'lower' : 'upper'} body, and supporting muscles reach the ${other} body. ` +
    `If this move works the upper and lower body together (a clean, a thruster, a burpee), make a ${other}-body muscle primary so it shows on Full body. If it does not, leave it as it is.`;
}

/** The goal chips: the workout types and session roles the Exercises tab
 *  already filters on, labelled as what you want to do (22 Dec). Only the
 *  labels are new; the filters underneath are unchanged. Yoga, Pilates,
 *  HIIT and the rest keep their own names: people know them as activities. */
export const EXERCISE_GOAL_CHIPS = ['warmup', 'strength', 'hypertrophy', 'conditioning', 'mobility', 'cooldown'] as const;

export function isExerciseBodyPartSlug(s: unknown): s is ExerciseBodyPartSlug {
  return typeof s === 'string' && EXERCISE_BODY_PARTS.some((b) => b.slug === s);
}

export function isExerciseShelfSlug(s: unknown): s is ExerciseShelfSlug {
  return typeof s === 'string' && EXERCISE_SHELVES.some((sh) => sh.slug === s);
}

export function exerciseShelf(slug: string): ExerciseShelf | undefined {
  return EXERCISE_SHELVES.find((sh) => sh.slug === slug);
}

/** One primary muscle, as the library records it. */
export interface ExercisePrimaryMuscle {
  /** muscle_groups.category: upper / lower / core / full_body */
  category: string | null;
  /** muscle_groups.slug, e.g. 'glutes', 'full_body', 'cardiovascular' */
  slug?: string | null;
}

/** Which body-part cards an exercise is on. Mirrors the database's
 *  refresh_exercise_body_parts (migration 654). 'Cardiovascular' is the
 *  heart, not a body part, so breathing work and gentle walks are on none. */
export function bodyPartsOf(primaries: readonly ExercisePrimaryMuscle[]): ExerciseBodyPartSlug[] {
  const u = primaries.some((m) => m.category === 'upper');
  const l = primaries.some((m) => m.category === 'lower');
  const c = primaries.some((m) => m.category === 'core');
  const f = primaries.some((m) => m.slug === 'full_body');
  const out: ExerciseBodyPartSlug[] = [];
  if (u) out.push('upper');
  if (l) out.push('lower');
  if (c) out.push('core');
  if ((u && l) || f) out.push('full_body');
  return out;
}

/** The facts a shelf rule is checked against. */
export interface ExerciseShelfFacts {
  /** Equipment slugs the move NEEDS (optional kit left out). */
  requiredKit: readonly string[];
  difficulty: number | null;
  workout_type: string | null;
  exercise_type: string | null;
  session_role: string | null;
}

/** Is this exercise on this shelf? The same test every surface uses when it
 *  has the facts in hand; the website applies the identical rule in SQL. */
export function matchesExerciseShelf(rule: ExerciseShelfRule, x: ExerciseShelfFacts): boolean {
  if (rule.requiredKitWithin && !x.requiredKit.every((k) => (rule.requiredKitWithin as readonly string[]).includes(k))) return false;
  if (rule.maxDifficulty != null && !(x.difficulty != null && x.difficulty <= rule.maxDifficulty)) return false;
  if (rule.minDifficulty != null && !(x.difficulty != null && x.difficulty >= rule.minDifficulty)) return false;
  if (rule.workoutTypes || rule.exerciseTypes) {
    const byWorkout = !!x.workout_type && !!rule.workoutTypes?.includes(x.workout_type);
    const byType = !!x.exercise_type && !!rule.exerciseTypes?.includes(x.exercise_type);
    if (!byWorkout && !byType) return false;
  }
  if (rule.excludeRoles && x.session_role && rule.excludeRoles.includes(x.session_role)) return false;
  return true;
}
