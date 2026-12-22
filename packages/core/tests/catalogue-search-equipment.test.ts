import { describe, it, expect, vi, afterEach } from 'vitest';

// Pin the health profile to none, so the hard-rules screen (Part 1) never
// reads the real ~/.ava profile of whoever runs the tests.
process.env.AVA_HEALTH_DIR = require('node:path').join(require('node:os').tmpdir(), 'ava-no-health-profile');
import { HealthCatalogueSearchTool } from '../src/tools/health-catalogue-search.js';

/**
 * The equipment filter reaching the catalogue.
 *
 * The room prompt has told Ava to "respect their equipment" for a long time and
 * there was no parameter to do it with: health_catalogue_search took kind,
 * query, category, exercise_type and diet. Web plan generation filtered by kit;
 * the room where she builds a plan WITH you did not, so it could offer a bench
 * press to somebody with no bench.
 *
 * These check the tool actually sends it, and the shapes a model really
 * produces — an array as specced, and a comma-separated string, which happens
 * often enough that refusing it would mean a silently empty filter.
 */

function ctx() {
  return { sharedState: { platformApiBase: 'https://example.test' } } as never;
}

function stubFetch() {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (u: string) => {
    calls.push(String(u));
    return { ok: true, status: 200, json: async () => ({ exercises: [], total: 0 }) } as never;
  }));
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('health_catalogue_search — equipment', () => {
  it('advertises the parameter, for exercises', () => {
    const props = (new HealthCatalogueSearchTool().schema.parameters as { properties: Record<string, unknown> }).properties;
    expect(props.equipment).toBeDefined();
    expect(JSON.stringify(props.equipment)).toMatch(/EVERY piece/i);
  });

  it('sends the slugs as a comma-separated query param', async () => {
    const calls = stubFetch();
    await new HealthCatalogueSearchTool().execute(
      { kind: 'exercise', query: 'press', equipment: ['bodyweight', 'dumbbells', 'bench'] }, ctx(),
    );
    expect(calls[0]).toContain('equipment=bodyweight%2Cdumbbells%2Cbench');
  });

  it('accepts a comma-separated string too, because models produce both', async () => {
    const calls = stubFetch();
    await new HealthCatalogueSearchTool().execute(
      { kind: 'exercise', query: 'press', equipment: 'dumbbells, bench' }, ctx(),
    );
    expect(calls[0]).toContain('equipment=dumbbells%2Cbench');
  });

  it('sends nothing when the profile does not say', async () => {
    // "Not stated" must not become "owns nothing" — that would leave a
    // beginner with almost no exercises.
    const calls = stubFetch();
    await new HealthCatalogueSearchTool().execute({ kind: 'exercise', query: 'press' }, ctx());
    expect(calls[0]).not.toContain('equipment=');
  });

  it('ignores it for recipes', async () => {
    const calls = stubFetch();
    await new HealthCatalogueSearchTool().execute(
      { kind: 'recipe', query: 'chilli', equipment: ['dumbbells'] }, ctx(),
    );
    expect(calls[0]).not.toContain('equipment=');
  });

  it('equipment ALONE is a valid search', async () => {
    // "What can I do with what I have?" is a real question and used to be
    // rejected for having no query.
    const calls = stubFetch();
    const r = await new HealthCatalogueSearchTool().execute(
      { kind: 'exercise', equipment: ['bodyweight'] }, ctx(),
    );
    expect(r.success).not.toBe(false);
    expect(calls[0]).toContain('equipment=bodyweight');
  });

  it('still refuses a search with no criteria at all', async () => {
    const r = await new HealthCatalogueSearchTool().execute({ kind: 'exercise' }, ctx());
    expect(r.success).toBe(false);
    expect(r.output).toMatch(/equipment/);
  });
});

describe('health_catalogue_search — warm-ups and cool-downs need no kit (5 Dec 2026)', () => {
  it('asks only for bodyweight/mat moves, even for a gym member', async () => {
    const calls = stubFetch();
    await new HealthCatalogueSearchTool().execute(
      { kind: 'exercise', category: 'cooldown', equipment: ['gym_full'] }, ctx(),
    );
    expect(calls[0]).toContain('session_role=cooldown');
    expect(calls[0]).toContain('equipment=bodyweight%2Cmat');
  });

  it('uses their kit when they asked for it (with_kit)', async () => {
    const calls = stubFetch();
    await new HealthCatalogueSearchTool().execute(
      { kind: 'exercise', category: 'warmup', equipment: ['resistance_bands'], with_kit: true }, ctx(),
    );
    expect(calls[0]).toContain('equipment=resistance_bands');
  });

  it('leaves the main work alone', async () => {
    const calls = stubFetch();
    await new HealthCatalogueSearchTool().execute(
      { kind: 'exercise', category: 'strength', equipment: ['dumbbells'] }, ctx(),
    );
    expect(calls[0]).toContain('equipment=dumbbells');
  });
});

describe('health_catalogue_search — seeing the whole list', () => {
  const rows = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ slug: `m-${from + i}`, name: `Move ${from + i}` }));
  function library(total: number) {
    const calls: URL[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      const url = new URL(String(u)); calls.push(url);
      const offset = Number(url.searchParams.get('offset') ?? 0);
      const n = Math.max(0, Math.min(Number(url.searchParams.get('limit')), total - offset));
      return { ok: true, status: 200, json: async () => ({ exercises: rows(n, offset), total }) } as never;
    }));
    return calls;
  }
  const search = (args: Record<string, unknown>) =>
    new HealthCatalogueSearchTool().execute({ kind: 'exercise', body_part: 'lower', ...args }, ctx());

  it('names the next offset at the cap instead of a bigger limit', async () => {
    library(66);
    expect((await search({ limit: 50 })).output).toContain('66 in the library; search again with offset: 50');
  });

  it('says so when the last page is the last', async () => {
    const calls = library(66);
    const r = await search({ limit: 50, offset: 50 });
    expect(calls[0].searchParams.get('offset')).toBe('50');
    expect(r.metadata?.count).toBe(16);
    expect(r.output).toContain('every one the library has');
  });

  it('sends every session role as session_role, never as a workout type', async () => {
    for (const role of ['warmup', 'main', 'accessory', 'finisher', 'cooldown']) {
      const calls = library(3);
      await search({ category: role });
      expect(calls[0].searchParams.get('session_role')).toBe(role);
      expect(calls[0].searchParams.get('workout_type')).toBeNull();
    }
  });
});
