/**
 * Recipe shelves (21 Dec 2026): the everyday ways into the library. One set of
 * rules read by every surface and by Ava, so "30-minute meals" means the same
 * thing in the recipe tab, on the website and in her answer.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  RECIPE_SHELVES, recipeShelf, isRecipeShelfSlug, matchesShelf,
} from '../src/health/recipe-shelves.js';
import { HealthCatalogueSearchTool } from '../src/tools/health-catalogue-search.js';
import { FindRecipeTool } from '../src/tools/recipe-repair.js';

const quick = recipeShelf('quick')!.rule;
const budget = recipeShelf('budget')!.rule;
const freezer = recipeShelf('freezer')!.rule;

describe('the shelf rules', () => {
  it('has the three everyday shelves, all main meals', () => {
    expect(RECIPE_SHELVES.map((s) => s.slug)).toEqual(['quick', 'budget', 'freezer']);
    for (const s of RECIPE_SHELVES) expect(s.rule.course).toBe('main');
  });

  it('30-minute meals reads the BEGINNER version, and 30 is in', () => {
    expect(matchesShelf(quick, { course: 'main', totalMinutesByLevel: { beginner: 30, expert: 90 } })).toBe(true);
    expect(matchesShelf(quick, { course: 'main', totalMinutesByLevel: { beginner: 31, expert: 20 } })).toBe(false);
  });

  it('a recipe with no known time is not called quick', () => {
    expect(matchesShelf(quick, { course: 'main', totalMinutesByLevel: {} })).toBe(false);
    expect(matchesShelf(quick, { course: 'main' })).toBe(false);
  });

  it('a quick sauce is not a 30-minute MEAL', () => {
    expect(matchesShelf(quick, { course: 'sauce', totalMinutesByLevel: { beginner: 10 } })).toBe(false);
  });

  it('budget is exact: an uncosted recipe is not on the budget shelf', () => {
    expect(matchesShelf(budget, { course: 'main', cost_tier: 'budget' })).toBe(true);
    expect(matchesShelf(budget, { course: 'main', cost_tier: 'moderate' })).toBe(false);
    expect(matchesShelf(budget, { course: 'main', cost_tier: null })).toBe(false);
  });

  it('freezer-friendly needs at least a month in the freezer', () => {
    expect(matchesShelf(freezer, { course: 'main', keeps_freezer_months: 3 })).toBe(true);
    expect(matchesShelf(freezer, { course: 'main', keeps_freezer_months: 0 })).toBe(false);
    expect(matchesShelf(freezer, { course: 'main', keeps_freezer_months: null })).toBe(false);
  });

  it('knows its own slugs', () => {
    expect(isRecipeShelfSlug('quick')).toBe(true);
    expect(isRecipeShelfSlug('desserts')).toBe(false);
    expect(isRecipeShelfSlug(undefined)).toBe(false);
  });
});

describe('Ava can search by shelf', () => {
  let lastUrl = '';
  beforeEach(async () => {
    process.env.AVA_HEALTH_DIR = await mkdtemp(join(tmpdir(), 'ava-health-'));
    vi.stubGlobal('fetch', async (url: string) => {
      lastUrl = String(url);
      return { ok: true, json: async () => ({ recipes: [{ slug: 'fish-tacos', name: 'Fish Tacos', course: 'main' }], total: 1 }) };
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.AVA_HEALTH_DIR; });

  it('health_catalogue_search sends the shelf to the library', async () => {
    const r = await new HealthCatalogueSearchTool().execute({ kind: 'recipe', shelf: 'quick' }, { sharedState: {} } as never);
    expect(r.success).toBe(true);
    expect(new URL(lastUrl).searchParams.get('shelf')).toBe('quick');
    expect(r.output).toMatch(/Fish Tacos/);
    expect(r.output).toMatch(/shelf: quick/);
  });

  it('max_minutes becomes the time filter', async () => {
    await new HealthCatalogueSearchTool().execute({ kind: 'recipe', max_minutes: 20 }, { sharedState: {} } as never);
    expect(new URL(lastUrl).searchParams.get('max_time')).toBe('20');
  });

  it('an unknown shelf is ignored, never sent', async () => {
    await new HealthCatalogueSearchTool().execute({ kind: 'recipe', query: 'tacos', shelf: 'desserts' }, { sharedState: {} } as never);
    expect(new URL(lastUrl).searchParams.get('shelf')).toBeNull();
  });

  it('find_recipe browses one shelf', async () => {
    const browse = vi.fn(async () => ({ total: 52, sample: [{ id: 'r1', name: 'Fish Tacos', cuisines: ['Mexican'], visible: true }] }));
    const r = await new FindRecipeTool().execute({ shelf: 'quick' }, { sharedState: { recipeStore: { browseRecipes: browse } } } as never);
    expect(browse).toHaveBeenCalledWith(30, { shelf: 'quick' });
    expect(JSON.parse(r.output).shelf_total).toBe(52);
  });
});
