/** Health planning Part 4 (22 Dec 2026): Ava plans from what they enjoy. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { HealthCatalogueSearchTool } from '../src/tools/health-catalogue-search.js';
import { refuseHated } from '../src/tools/health-plan-create.js';
import { resolveCuisines, CUISINE_GROUPS } from '../src/health/cuisines.js';
import { namesExercise, recipesForPlanner, tasteLines, withoutHated } from '../src/health/taste.js';
import { RECIPE_SHELVES } from '../src/health/recipe-shelves.js';
import { EXERCISE_SHELVES } from '../src/health/exercise-shelves.js';
import { getHealthRoomPrefix } from '../src/agent/system-prompt.js';

let asked: URL[] = [];
let total = 40;
const RECIPES = [
  { slug: 'pad-thai', name: 'Pad Thai', course: 'main', cuisine_name: 'Thai' },
  { slug: 'pierogi', name: 'Pierogi', course: 'main', cuisine_name: 'Polish' },
];
const EXERCISES = ['Burpee', 'Narrow Push-Up', 'Goblet Squat'].map((name) => ({ slug: name.toLowerCase().replace(/ /g, '-'), name }));
beforeEach(() => {
  asked = []; total = 40;
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(new URL(String(url)));
    return { ok: true, json: async () => (String(url).includes('/exercises') ? { exercises: EXERCISES, total: 3 } : { recipes: RECIPES, total }) };
  });
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.AVA_HEALTH_DIR; });
async function profile(p: Record<string, unknown>) {
  const dir = await mkdtemp(join(tmpdir(), 'ava-taste-'));
  process.env.AVA_HEALTH_DIR = dir;
  await writeFile(join(dir, 'profile.json'), JSON.stringify(p));
}
const search = (args: Record<string, unknown>) => new HealthCatalogueSearchTool().execute(args, { sharedState: {} } as never);
const sent = () => asked[0]!.searchParams.get('cuisine')?.split(',') ?? null;

describe('searching by cuisine', () => {
  it('a cuisine by name, alone, is enough to search with', async () => {
    await profile({});
    expect((await search({ kind: 'recipe', cuisine: ['West African'] })).success).toBe(true);
    expect(sent()).toEqual(['west_african']);
  });
  it('a region becomes its cuisines, and "Eastern European" names one', async () => {
    await profile({});
    const region = CUISINE_GROUPS.find((g) => g.slug === 'eastern_europe')!.cuisines.map((c) => c.slug);
    await search({ kind: 'recipe', cuisine: 'Eastern European' });
    expect(sent()!.sort()).toEqual([...region].sort());
    for (const g of CUISINE_GROUPS) expect(resolveCuisines([g.slug]).unknown, g.slug).toEqual([]);
  });
  it('"home" is their home cooking, and says so when there is none', async () => {
    await profile({ food: { home_cuisines: ['polish'] } });
    await search({ kind: 'recipe', cuisine: ['home'] });
    expect(sent()).toEqual(['polish']);
    await profile({});
    const r = await search({ kind: 'recipe', cuisine: ['home'] });
    expect(r.success).toBe(false);
    expect(r.output).toMatch(/home_cuisines/);
  });
  it('an unknown cuisine is named, never searched for as if the library were empty', async () => {
    await profile({});
    const r = await search({ kind: 'recipe', cuisine: ['Klingon'] });
    expect(r.success).toBe(false);
    expect(r.output).toMatch(/Klingon/);
    expect(asked).toEqual([]);
  });
  it('a small cuisine names its neighbours; a big one does not', async () => {
    await profile({});
    total = 3;
    expect((await search({ kind: 'recipe', cuisine: ['polish'] })).output).toMatch(/only 3 .*Polish.*Neighbouring cuisines/);
    total = 40;
    expect((await search({ kind: 'recipe', cuisine: ['polish'] })).output).not.toMatch(/Neighbouring/);
  });
  it('home cooking comes first when browsing', async () => {
    await profile({ food: { home_cuisines: ['polish'], adventure: 'close_to_home' } });
    const out = (await search({ kind: 'recipe', category: 'main' })).output;
    expect(out.indexOf('Pierogi')).toBeLessThan(out.indexOf('Pad Thai'));
  });
});

describe('exercises they hate', () => {
  it('are left out and counted, unless they ask for one', async () => {
    await profile({ training: { exercises_disliked: ['burpees'] } });
    const out = (await search({ kind: 'exercise', category: 'main' })).output;
    expect(out).not.toMatch(/slug: `burpee`/);
    expect(out).toMatch(/1 left out because they hate them \(Burpee\)/);
    expect((await search({ kind: 'exercise', query: 'burpee', any_exercise: true })).output).toMatch(/slug: `burpee`/);
  });
  it('matches whole words, plurals and hyphens', () => {
    for (const [name, wrote] of [['Burpee Broad Jump', 'Burpees'], ['Narrow Push-Up', 'pushups'], ['Walking Lunge', 'lunges'], ['Bench Press', 'bench presses'], ['Dumbbell Fly', 'flies'], ['波比跳跃', '波比']] as const) {
      expect(namesExercise(name, wrote), wrote).toBe(true);
    }
    expect(namesExercise('Narrow Push-Up', 'row')).toBe(false);
    expect(namesExercise('Burpee', ' ')).toBe(false);
  });
  it('are refused on save, but one the day already held stays', async () => {
    await profile({ training: { exercises_disliked: ['burpees'] } });
    const day = [{ day_index: 1, kind: 'training', training: [{ name: 'Burpee' }], meals: [] }] as never;
    expect(await refuseHated(day, {})).toMatch(/They hate these.*Burpee/);
    expect(await refuseHated(day, { any_exercise: true })).toBeNull();
    expect(await refuseHated(day, {}, ['Burpee'])).toBeNull();
  });
  it('are not offered to the generator unless the request names one', () => {
    const p = { training: { exercises_disliked: ['burpees'] } };
    expect(withoutHated(EXERCISES, p).map((e) => e.name)).toEqual(['Narrow Push-Up', 'Goblet Squat']);
    expect(withoutHated(EXERCISES, p, 'add burpees at the end')).toHaveLength(3);
  });
});

describe('what the generators are told', () => {
  it('says only what they answered, for the kind of plan it is', () => {
    expect(tasteLines({}, 'combined')).toEqual([]);
    const p = { food: { home_cuisines: ['polish'] }, training: { exercises_disliked: ['burpees'] }, kitchen: { batch_cooking: 'eat_twice' } };
    expect(tasteLines(p, 'meal').join(' ')).toMatch(/Polish.*cook once and eat twice/);
    expect(tasteLines(p, 'meal').join(' ')).not.toMatch(/burpees/);
    expect(tasteLines(p, 'fitness').join(' ')).toMatch(/Hates: burpees/);
  });
  it('a capped list keeps home first, spreads the rest, and keeps breakfasts', () => {
    const lib = [
      ...Array.from({ length: 50 }, (_, i) => ({ name: `T${i}`, course: 'main', cuisine_name: 'Thai' })),
      ...Array.from({ length: 5 }, (_, i) => ({ name: `G${i}`, course: 'main', cuisine_name: 'Greek' })),
      ...Array.from({ length: 5 }, (_, i) => ({ name: `P${i}`, course: 'main', cuisine_name: 'Polish' })),
      { name: 'Porridge', course: 'breakfast', cuisine_name: 'Thai' },
    ];
    const got = recipesForPlanner(lib, { food: { home_cuisines: ['polish'] } }, 20);
    expect(got).toHaveLength(20);
    expect(got.slice(0, 5).every((r) => r.cuisine_name === 'Polish')).toBe(true);
    expect(got.filter((r) => r.cuisine_name === 'Greek')).toHaveLength(5);
    expect(got.some((r) => r.name === 'Porridge')).toBe(true);
  });
});

describe('her guidance', () => {
  const g = getHealthRoomPrefix('hi');
  it('names only shelves that exist, and every one of them', () => {
    const lines = g.split('\n').filter((l) => /^ +- (Recipe|Exercise) shelves/.test(l)).join('\n');
    const real = [...RECIPE_SHELVES, ...EXERCISE_SHELVES].map((s) => s.slug).sort();
    expect([...lines.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort()).toEqual(real);
  });
  it('plans from home, and a one-plan answer leaves the profile alone', () => {
    expect(g).toMatch(/cuisine: \["home"\]/);
    expect(g).toMatch(/Close to home this time, or something different/);
    expect(g).toMatch(/for THIS plan only/);
  });
});
