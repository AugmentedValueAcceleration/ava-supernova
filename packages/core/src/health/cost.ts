// ─── Food budget: one rule, every path ───────────────────────────────────────
//
// A recipe carries `recipes.cost_tier` (budget | moderate | special: what it
// costs to make, per serving). A person's profile carries the same three values
// in `kitchen.cost_tier` (6 Dec 2026), read as a CEILING:
//
//   budget   → only budget recipes
//   moderate → budget and moderate
//   special  → anything ("No limit")
//   unset    → anything
//
// The web plan generator filters its recipe pool with this, and Ava's
// catalogue search applies it by default (she can step past it only when the
// person asks for a treat). One function, so the two can never disagree about
// whether a dish fits someone's budget.

export type CostTier = 'budget' | 'moderate' | 'special';

export const COST_TIERS: readonly CostTier[] = ['budget', 'moderate', 'special'];

const RANK: Record<CostTier, number> = { budget: 0, moderate: 1, special: 2 };

/** A stored value → a tier, or null. Anything unrecognised is "not set". */
export function toCostTier(v: unknown): CostTier | null {
  return typeof v === 'string' && (COST_TIERS as readonly string[]).includes(v) ? (v as CostTier) : null;
}

/**
 * Does a recipe fit this person's budget? A recipe with no tier yet is let
 * through: unknown is not the same as expensive, and refusing it would hide
 * a new recipe from everyone with a budget set.
 */
export function withinBudget(recipeTier: unknown, personTier: unknown): boolean {
  const person = toCostTier(personTier);
  const recipe = toCostTier(recipeTier);
  if (!person || !recipe) return true;
  return RANK[recipe] <= RANK[person];
}

/** The recipe tiers a person's budget allows, cheapest first; null = no limit. */
export function allowedCostTiers(personTier: unknown): CostTier[] | null {
  const person = toCostTier(personTier);
  if (!person || person === 'special') return null;
  return COST_TIERS.filter((t) => RANK[t] <= RANK[person]);
}
