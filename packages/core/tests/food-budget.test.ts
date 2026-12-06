import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// A profile with a food budget and no hard rules, in a folder of its own.
const DIR = join(tmpdir(), `ava-budget-profile-${process.pid}`);
process.env.AVA_HEALTH_DIR = DIR;
import { HealthCatalogueSearchTool } from '../src/tools/health-catalogue-search.js';
import { withinBudget, allowedCostTiers, toCostTier } from '../src/health/cost.js';

/**
 * The food budget (6 Dec 2026). The profile's kitchen.cost_tier is a ceiling
 * on recipes.cost_tier: the web plan generator filters its pool with
 * withinBudget, and Ava's catalogue search keeps to it unless the person asks
 * for a treat (any_cost).
 */

describe('withinBudget', () => {
  it('reads the budget as a ceiling', () => {
    expect(withinBudget('budget', 'budget')).toBe(true);
    expect(withinBudget('moderate', 'budget')).toBe(false);
    expect(withinBudget('special', 'budget')).toBe(false);
    expect(withinBudget('moderate', 'moderate')).toBe(true);
    expect(withinBudget('special', 'moderate')).toBe(false);
    expect(withinBudget('special', 'special')).toBe(true);
  });

  it('no budget set means anything goes', () => {
    expect(withinBudget('special', null)).toBe(true);
    expect(withinBudget('special', undefined)).toBe(true);
    expect(withinBudget('special', 'nonsense')).toBe(true);
  });

  it('a recipe not yet costed is let through: unknown is not expensive', () => {
    expect(withinBudget(null, 'budget')).toBe(true);
  });

  it('allowedCostTiers', () => {
    expect(allowedCostTiers('budget')).toEqual(['budget']);
    expect(allowedCostTiers('moderate')).toEqual(['budget', 'moderate']);
    expect(allowedCostTiers('special')).toBeNull();
    expect(allowedCostTiers(null)).toBeNull();
    expect(toCostTier('cheap')).toBeNull();
  });
});

describe('health_catalogue_search — food budget', () => {
  beforeAll(() => {
    mkdirSync(DIR, { recursive: true });
    writeFileSync(join(DIR, 'profile.json'), JSON.stringify({ kitchen: { cost_tier: 'budget' } }));
  });
  afterEach(() => vi.unstubAllGlobals());

  const ctx = () => ({ sharedState: { platformApiBase: 'https://example.test' } }) as never;
  function stub(recipes: Array<{ slug: string; name: string; cost_tier: string | null }>) {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      calls.push(String(u));
      return { ok: true, status: 200, json: async () => ({ recipes, total: recipes.length }) } as never;
    }));
    return calls;
  }

  it('asks the server for recipes within their budget', async () => {
    const calls = stub([]);
    await new HealthCatalogueSearchTool().execute({ kind: 'recipe', query: 'stew' }, ctx());
    expect(calls[0]).toContain('cost=budget');
  });

  it('drops anything dearer even if an older server sends it', async () => {
    stub([
      { slug: 'lentil-soup', name: 'Lentil Soup', cost_tier: 'budget' },
      { slug: 'lamb-roast', name: 'Lamb Roast', cost_tier: 'special' },
    ]);
    const r = await new HealthCatalogueSearchTool().execute({ kind: 'recipe', query: 'soup' }, ctx());
    expect(r.output).toContain('lentil-soup');
    expect(r.output).not.toContain('lamb-roast');
    expect(r.output).toMatch(/within their food budget/);
  });

  it('any_cost steps past it when they ask for a treat', async () => {
    const calls = stub([{ slug: 'lamb-roast', name: 'Lamb Roast', cost_tier: 'special' }]);
    const r = await new HealthCatalogueSearchTool().execute({ kind: 'recipe', query: 'lamb', any_cost: true }, ctx());
    expect(calls[0]).not.toContain('cost=');
    expect(r.output).toContain('lamb-roast');
  });

  it('never applies to exercises', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      calls.push(String(u));
      return { ok: true, status: 200, json: async () => ({ exercises: [], total: 0 }) } as never;
    }));
    await new HealthCatalogueSearchTool().execute({ kind: 'exercise', query: 'squat' }, ctx());
    expect(calls[0]).not.toContain('cost=');
  });
});
