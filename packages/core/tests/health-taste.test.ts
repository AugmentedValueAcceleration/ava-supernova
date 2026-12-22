import { describe, it, expect } from 'vitest';
import { ALL_CUISINES, CUISINE_GROUPS, cuisineName, cuisineScore, expandCuisines, neighbourCuisines } from '../src/health/cuisines.js';
import { goalsOf, tapGoal, HEALTH_GOALS } from '../src/health/goals.js';
import { orderByPreference } from '../src/health/library-fit.js';
import { orderForProfile, type CuratedPlanSummary } from '../src/health/starters.js';
import { HEALTH_PROFILE_FIELDS } from '../src/health/profile-fields.js';
import { normaliseHealthProfile, healthProfileSummary } from '../src/profile/health-text.js';
import { enStrings } from '../src/i18n/locales/en.js';

describe('cuisines', () => {
  it('holds every library cuisine once (52, plus Universal which nobody picks)', () => {
    expect(ALL_CUISINES).toHaveLength(52);
    expect(new Set(ALL_CUISINES.map((c) => c.slug)).size).toBe(52);
    expect(ALL_CUISINES.map((c) => c.slug)).toContain('west_african');
  });

  it('no region is a region of one: there is always a neighbour', () => {
    for (const g of CUISINE_GROUPS) expect(g.cuisines.length).toBeGreaterThan(1);
    expect(neighbourCuisines(['polish'])).toEqual(['ukrainian', 'russian', 'hungarian', 'balkan']);
    expect(neighbourCuisines([])).toEqual([]);
  });

  it('answers from the old list still work, a region included', () => {
    expect(expandCuisines(['mediterranean'])).toContain('greek');
    expect(cuisineName('mediterranean')).toBe('Mediterranean');
    expect(cuisineName('sri_lankan')).toBe('Sri Lankan');
  });

  const dishes = [
    { name: 'Pad thai', cuisine_name: 'Thai' }, { name: 'Borscht', cuisine_name: 'Ukrainian' },
    { name: 'Pierogi', cuisine_name: 'Polish' }, { name: 'Jollof', cuisine_name: 'West African' },
  ];
  const order = (adventure: string | null) =>
    orderByPreference(dishes, { food: { home_cuisines: ['polish'], cuisines: ['west_african'], adventure } }).map((d) => d.name);

  it('close to home: home, then favourites, then neighbours, and nothing is hidden', () => {
    expect(order('close_to_home')).toEqual(['Pierogi', 'Jollof', 'Borscht', 'Pad thai']);
  });
  it('a mix, or not said: home and favourites alike', () => {
    expect(order('a_mix')).toEqual(['Pierogi', 'Jollof', 'Pad thai', 'Borscht']);
    expect(order(null)).toEqual(order('a_mix'));
  });
  it('surprise me: home cooking gets no head start', () => {
    expect(cuisineScore('Polish', { home_cuisines: ['polish'], adventure: 'surprise_me' })).toBe(0);
    expect(order('surprise_me')).toEqual(['Jollof', 'Pad thai', 'Borscht', 'Pierogi']);
  });
});

describe('goals', () => {
  it('first tap is the main goal, the next is the second, another replaces the second', () => {
    let g = tapGoal<string>(null, 'fat_loss');
    expect(g).toEqual({ primary: 'fat_loss', secondary: null });
    g = tapGoal(g, 'strength');
    expect(g).toEqual({ primary: 'fat_loss', secondary: 'strength' });
    expect(tapGoal(g, 'mobility')).toEqual({ primary: 'fat_loss', secondary: 'mobility' });
    expect(tapGoal(g, 'strength')).toEqual({ primary: 'fat_loss', secondary: null });
    expect(tapGoal(g, 'fat_loss')).toEqual({ primary: 'strength', secondary: null });
  });
  it('a second goal that repeats the main one is no second', () => {
    expect(goalsOf({ primary: 'strength', secondary: 'strength' })).toEqual({ main: 'strength', second: null });
  });
  it('every answer from before is still a goal', () => {
    const now = HEALTH_GOALS.map((g) => g.value as string);
    for (const old of ['fat_loss', 'muscle_gain', 'maintenance', 'athletic', 'recovery', 'longevity']) expect(now).toContain(old);
  });
  it('ready-made plans: main goal first, then the second', () => {
    const p = (id: string, goal: string | null) => ({ id, goal }) as CuratedPlanSummary;
    expect(orderForProfile([p('x', null), p('b', 'mobility'), p('a', 'fat_loss')], { goals: { primary: 'fat_loss', secondary: 'mobility' } }).map((x) => x.id)).toEqual(['a', 'b', 'x']);
  });
});

describe('the profile keeps the new answers', () => {
  const full = {
    goals: { primary: 'fat_loss', secondary: 'mobility' },
    food: { likes: [], home_cuisines: ['british', 'polish'], adventure: 'close_to_home', later_field: 1 },
    training: { focus_areas: ['upper', 'core'], exercises_liked: ['rowing'], exercises_disliked: ['burpees'] },
    kitchen: { batch_cooking: 'freeze_extra' },
  };
  it('reading a profile never drops a field, known or not', () => {
    const p = normaliseHealthProfile(JSON.parse(JSON.stringify(full)));
    expect(p.food).toMatchObject({ home_cuisines: ['british', 'polish'], adventure: 'close_to_home', later_field: 1, dislikes: [] });
    expect(p.training).toMatchObject(full.training);
    expect(p.kitchen.batch_cooking).toBe('freeze_extra');
  });
  it('Ava reads every one of them', () => {
    const s = healthProfileSummary(full, null)!;
    for (const line of ['Second goal: mobility', 'Home cooking (their everyday food): British, Polish', 'How adventurous with food: close to home',
      'Areas to work on: upper body, core', 'Exercises they enjoy: rowing', 'Exercises they hate (keep out of plans): burpees',
      'Batch cooking: happy to cook extra and freeze some']) expect(s).toContain(line);
  });
  it('every label a question card can show exists', () => {
    const en = enStrings as Record<string, string>;
    for (const f of Object.values(HEALTH_PROFILE_FIELDS)) {
      expect(en[f.labelKey], f.labelKey).toBeTruthy();
      for (const o of f.options ?? []) for (const k of [o.labelKey, o.hintKey, o.groupKey]) if (k) expect(en[k], k).toBeTruthy();
    }
  });
});
