/**
 * Recipe shelves: the everyday ways into the recipe library, such as
 * "30-minute meals", "Budget meals" and "Freezer-friendly".
 *
 * A shelf is a RULE, not a hand-picked list. A recipe is on a shelf when its
 * data matches the rule, so a shelf fills itself as recipes are added and
 * nobody has to maintain who belongs where. (Homemade Staples, the one
 * hand-picked collection, is different: it lives in the `collections` table.)
 *
 * This file is the one definition. The website (its shelf pages and the
 * `shelf` API filter), the extension and IDE recipe tabs, and Ava's
 * `find_recipe` all read these rules, so a shelf can never mean one thing on
 * one surface and another thing elsewhere.
 *
 * Every shelf is ALWAYS shown, with its count, even at 0 (his call, 22 Dec
 * 2026): a shelf is a promise of where things go, and it fills as recipes
 * are made.
 *
 * Pure data and pure functions: safe to import from a browser bundle.
 */

import type { CostTier } from './cost.js';

export type RecipeShelfSlug = 'quick' | 'budget' | 'freezer';

export type RecipeSkillLevel = 'beginner' | 'intermediate' | 'expert';

export interface RecipeShelfRule {
  /** Only recipes of this course. Every shelf today is main meals. */
  course: string;
  /** Total minutes (prep + cook) at `timeLevel` must be at or under this. */
  maxTotalMinutes?: number;
  /** Which skill-level version the time is read from. Beginner is the version
   *  most people cook, and it is the one a "30-minute meal" must hold for. */
  timeLevel?: RecipeSkillLevel;
  /** Only these cost tiers. Exact: an uncosted recipe is NOT on a budget shelf. */
  costTiers?: readonly CostTier[];
  /** Keeps in the freezer for at least this many months. */
  minFreezerMonths?: number;
}

export interface RecipeShelf {
  slug: RecipeShelfSlug;
  emoji: string;
  rule: RecipeShelfRule;
}

export const RECIPE_SHELVES: readonly RecipeShelf[] = [
  { slug: 'quick',   emoji: '⏱️', rule: { course: 'main', maxTotalMinutes: 30, timeLevel: 'beginner' } },
  { slug: 'budget',  emoji: '🪙', rule: { course: 'main', costTiers: ['budget'] } },
  { slug: 'freezer', emoji: '🧊', rule: { course: 'main', minFreezerMonths: 1 } },
];

export function isRecipeShelfSlug(s: unknown): s is RecipeShelfSlug {
  return typeof s === 'string' && RECIPE_SHELVES.some((sh) => sh.slug === s);
}

export function recipeShelf(slug: string): RecipeShelf | undefined {
  return RECIPE_SHELVES.find((sh) => sh.slug === slug);
}

/** The facts a rule is checked against: one recipe plus the total time of
 *  each of its skill-level versions. */
export interface RecipeShelfFacts {
  course: string | null;
  cost_tier?: string | null;
  keeps_freezer_months?: number | null;
  /** Total minutes per skill level; a missing level is unknown. */
  totalMinutesByLevel?: Partial<Record<RecipeSkillLevel, number | null>>;
}

/** Does this recipe belong on this shelf? The same test every surface uses
 *  when it has the facts in hand (the website applies the identical rule in
 *  its database query). */
export function matchesShelf(rule: RecipeShelfRule, r: RecipeShelfFacts): boolean {
  if (r.course !== rule.course) return false;
  if (rule.costTiers && !(r.cost_tier && (rule.costTiers as readonly string[]).includes(r.cost_tier))) return false;
  if (rule.minFreezerMonths != null && !((r.keeps_freezer_months ?? 0) >= rule.minFreezerMonths)) return false;
  if (rule.maxTotalMinutes != null) {
    const mins = r.totalMinutesByLevel?.[rule.timeLevel ?? 'beginner'];
    if (mins == null || mins > rule.maxTotalMinutes) return false;
  }
  return true;
}
