import { describe, it, expect } from 'vitest';
import {
  libraryFit, slugsToCheck, orderByPreference, profileHasHardRules, planRefs, starterFit, pickAnswer, notesAfterSwap, startCheck, withoutLeftOut,
  type FitState,
} from '../src/health/library-fit.js';

const items = [{ slug: 'a' }, { slug: 'b' }, { slug: 'c' }, { slug: 'd' }];
const state: FitState = {
  checked: true,
  results: {
    a: { verdict: 'ok', reasons: [] },
    b: { verdict: 'blocked', reasons: ['contains peanuts'] },
    c: { verdict: 'warn', reasons: ['take care with knee'] },
  },
};

describe('libraryFit', () => {
  it('no hard rules: everything, nothing hidden', () => {
    expect(libraryFit(items, state, { rules: false, fitsOnly: true })).toEqual({ shown: items, hidden: 0, pending: 0, failed: false });
  });

  it('fits only: blocked and unanswered held back, cautions stay', () => {
    const v = libraryFit(items, state, { rules: true, fitsOnly: true });
    expect(v.shown.map((i) => i.slug)).toEqual(['a', 'c']);
    expect([v.hidden, v.pending, v.failed]).toEqual([1, 1, false]);
  });

  it('show all: everything, in order', () => {
    const v = libraryFit(items, state, { rules: true, fitsOnly: false });
    expect(v.shown.map((i) => i.slug)).toEqual(['a', 'b', 'c', 'd']);
    expect(v.hidden).toBe(0);
  });

  it('check failed: everything shown and flagged, never called fitting', () => {
    const v = libraryFit(items, { ...state, checked: false }, { rules: true, fitsOnly: true });
    expect(v.shown).toHaveLength(4);
    expect(v.failed).toBe(true);
  });

  it('asks only about slugs with no verdict yet', () => {
    expect(slugsToCheck(items, state)).toEqual(['d']);
  });
});

describe('profileHasHardRules', () => {
  it('reads constraints only; preferences are not rules', () => {
    expect(profileHasHardRules(null)).toBe(false);
    expect(profileHasHardRules({ food: { dislikes: ['olives'] } })).toBe(false);
    expect(profileHasHardRules({ constraints: { allergens: [' '] } })).toBe(false);
    expect(profileHasHardRules({ constraints: { injuries: ['left knee'] } })).toBe(true);
    expect(profileHasHardRules({ constraints: { equipment_available: ['dumbbells'] } })).toBe(true);
  });
});

describe('orderByPreference', () => {
  const recipes = [
    { name: 'Mushroom risotto', cuisine_name: 'Italian' },
    { name: 'Pad thai', cuisine_name: 'Thai' },
    { name: 'Chicken curry', cuisine_name: 'Indian' },
    { name: 'Lentil soup', cuisine_name: null },
  ];

  it('no preferences: order untouched', () => {
    expect(orderByPreference(recipes, {})).toBe(recipes);
  });

  it('favourite cuisine first, dislikes last, nothing removed', () => {
    const out = orderByPreference(recipes, { food: { cuisines: ['thai'], dislikes: ['mushrooms'] } });
    expect(out.map((r) => r.name)).toEqual(['Pad thai', 'Chicken curry', 'Lentil soup', 'Mushroom risotto']);
    expect(out).toHaveLength(4);
  });

  it('a liked food lifts a dish; ties keep the library order', () => {
    const out = orderByPreference(recipes, { food: { likes: ['lentils'] } });
    expect(out.map((r) => r.name)).toEqual(['Lentil soup', 'Mushroom risotto', 'Pad thai', 'Chicken curry']);
  });
});

describe('starter fit', () => {
  const days = [
    { training: [{ ref: { slug: 'a' } }, { ref: null }], meals: [] },
    { training: [{ ref: { slug: 'c' } }, { ref: { slug: 'a' } }] },
  ];

  it('collects each slug once, skipping free-text items', () => {
    expect(planRefs(days)).toEqual({ recipes: [], exercises: ['a', 'c'] });
  });

  it('fits only once every item is answered; a caution still fits', () => {
    expect(starterFit({ recipes: [], exercises: ['a', 'c'] }, state)).toEqual({ state: 'fits', blocked: [], cautions: ['c'] });
    expect(starterFit({ recipes: [], exercises: ['a', 'd'] }, state).state).toBe('pending');
    expect(starterFit({ recipes: [], exercises: ['a', 'd'] }, { ...state, checked: false }).state).toBe('unchecked');
  });

  it('any blocked item means it needs a swap', () => {
    expect(starterFit({ recipes: ['b'], exercises: ['a', 'd'] }, state)).toEqual({ state: 'swap', blocked: ['b'], cautions: [] });
  });
});

describe('adding one item by hand', () => {
  it('fits: added, nothing to note', () => {
    expect(pickAnswer('a', state)).toEqual({ state: 'add', caution: null, unverified: [] });
  });

  it('breaks a hard rule: refused with the reason and any easier versions', () => {
    expect(pickAnswer('b', state)).toEqual({ state: 'refuse', reasons: ['contains peanuts'], alternatives: [] });
    const easier = [{ slug: 'x', name: 'Wall push-up' }];
    const st: FitState = { checked: true, results: { b: { verdict: 'blocked', reasons: ['shoulder'], alternatives: easier } } };
    expect(pickAnswer('b', st)).toEqual({ state: 'refuse', reasons: ['shoulder'], alternatives: easier });
  });

  it('needs care: added, carrying the caution', () => {
    expect(pickAnswer('c', state)).toMatchObject({ state: 'add', caution: 'take care with knee' });
  });

  it('an allergen the library cannot confirm travels with the add', () => {
    const st: FitState = { checked: true, results: { a: { verdict: 'ok', reasons: [], unverified: ['kiwi'] } } };
    expect(pickAnswer('a', st)).toEqual({ state: 'add', caution: null, unverified: ['kiwi'] });
  });

  it('no answer is never an add', () => {
    expect(pickAnswer('d', state)).toEqual({ state: 'pending' });
    expect(pickAnswer('d', { ...state, checked: false })).toEqual({ state: 'unchecked' });
    expect(pickAnswer('constructor', state)).toEqual({ state: 'pending' });
  });

  it('a refusal still stands when a later check failed', () => {
    expect(pickAnswer('b', { ...state, checked: false }).state).toBe('refuse');
  });

  it('a swap drops the old caution but keeps their own note', () => {
    expect(notesAfterSwap('take care with knee', null)).toBeNull();
    expect(notesAfterSwap('slow on the way down', null)).toBe('slow on the way down');
    expect(notesAfterSwap('slow on the way down', 'take care with knee')).toBe('take care with knee');
    expect(notesAfterSwap(undefined, null)).toBeNull();
  });
});

describe('starting a ready-made plan', () => {
  const item = (slug: string | null) => ({ name: `Item ${slug}`, ref: slug ? { slug } : null });
  const days = [
    { day_index: 1, notes: 'Go easy', training: [item('a'), item('b')], meals: [item('b')] },
    { day_index: 2, notes: null, training: [item('c'), item(null)], meals: [] },
  ];
  const note = (names: string) => `Left out: ${names}`;

  it('names every item that breaks a rule, workouts and meals alike', () => {
    const r = startCheck(days, state);
    expect(r.state).toBe('ready');
    expect(r.leftOut.map((x) => [x.day_index, x.kind, x.slug, x.reasons])).toEqual([
      [1, 'exercise', 'b', ['contains peanuts']], [1, 'recipe', 'b', ['contains peanuts']],
    ]);
  });

  it('is not ready until everything is answered', () => {
    const more = [...days, { day_index: 3, training: [item('d')] }];
    expect(startCheck(more, state).state).toBe('pending');
    expect(startCheck(more, { ...state, checked: false }).state).toBe('unchecked');
  });

  it('leaves them out, keeps the rest, and says so on that day only', () => {
    const out = withoutLeftOut(days, startCheck(days, state).leftOut, note);
    expect(out[0].training.map((x) => x.name)).toEqual(['Item a']);
    expect(out[0].meals).toEqual([]);
    expect(out[0].notes).toBe('Go easy\nLeft out: Item b');
    expect(out[1]).toBe(days[1]);
    expect(days[0].training).toHaveLength(2);
  });

  it('nothing to leave out: the plan is untouched', () => {
    expect(withoutLeftOut(days, [], note)).toBe(days);
  });
});
