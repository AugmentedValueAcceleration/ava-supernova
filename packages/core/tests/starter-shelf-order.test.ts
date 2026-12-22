/** Which ready-made plans a person sees first, and what a card says (22 Dec 2026). */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { orderForProfile, cardLabelKeys, firstSessionDates, type CuratedPlanSummary } from '../src/health/starters.js';

const p = (id: string, x: Partial<CuratedPlanSummary> = {}) => ({ id, goal: null, level: null, equipment: [], ...x }) as CuratedPlanSummary;
const ids = (plans: CuratedPlanSummary[], profile: Parameters<typeof orderForProfile>[1]) => orderForProfile(plans, profile).map((x) => x.id);

describe('the ready-made shelf puts the likeliest first', () => {
  it('goal, then second goal, then area, then level, then kit', () => {
    const plans = [
      p('other', { goal: 'mobility', focus: ['lower'], level: 'beginner' }),
      p('second', { goal: 'strength', focus: ['lower'], level: 'beginner' }),
      p('main-upper', { goal: 'muscle_gain', focus: ['upper'], level: 'beginner' }),
      p('main-full', { goal: 'muscle_gain', focus: ['full_body'], level: 'beginner' }),
      p('main-lower-hard', { goal: 'muscle_gain', focus: ['lower'], level: 'advanced' }),
      p('main-lower-gym', { goal: 'muscle_gain', focus: ['lower'], level: 'beginner', equipment: ['leg_press_machine'] }),
      p('main-lower', { goal: 'muscle_gain', focus: ['lower'], level: 'beginner', equipment: ['dumbbells'] }),
    ];
    expect(ids(plans, {
      goals: { primary: 'muscle_gain', secondary: 'strength' },
      training: { experience: 'beginner', focus_areas: ['lower'] },
      constraints: { equipment_available: ['dumbbells'] },
    })).toEqual(['main-lower', 'main-lower-gym', 'main-lower-hard', 'main-full', 'main-upper', 'second', 'other']);
  });
  it('too easy comes before too hard, and a plan that does not say comes last', () => {
    const plans = [p('none'), p('hard', { level: 'advanced' }), p('easy', { level: 'beginner' }), p('right', { level: 'intermediate' })];
    expect(ids(plans, { training: { experience: 'intermediate' } })).toEqual(['right', 'easy', 'hard', 'none']);
  });
  it('an empty profile leaves the shelf alone, and nothing is ever hidden', () => {
    const plans = [p('a', { level: 'advanced', equipment: ['barbell'] }), p('b', { goal: 'strength' }), p('c')];
    expect(ids(plans, null)).toEqual(['a', 'b', 'c']);
    expect(ids(plans, { goals: { primary: 'strength' }, constraints: { equipment_available: ['mat'] } })).toHaveLength(3);
  });
});

describe('a card says its level and focus', () => {
  it('in words every language already has, and never a raw value', () => {
    expect(cardLabelKeys({ level: 'beginner', focus: ['upper', 'lower'] })).toEqual(['health.profile.level.beginner', 'health.browse.body.upper', 'health.browse.body.lower']);
    expect(cardLabelKeys({ level: 'elite', focus: ['arms'] })).toEqual([]);
    expect(cardLabelKeys({ level: null })).toEqual([]);
    const en = readFileSync(new URL('../src/i18n/locales/en.ts', import.meta.url), 'utf8');
    for (const l of ['beginner', 'intermediate', 'advanced']) for (const k of cardLabelKeys({ level: l, focus: ['upper', 'lower', 'core', 'full_body'] })) expect(en).toContain(`'${k}':`);
  });
});

describe('the dates offered when starting', () => {
  const three = [{ day_index: 1 }, { day_index: 3 }, { day_index: 5 }];
  it('keep the plan\'s own rest days when no training days are set', () => {
    expect(firstSessionDates(three, '2026-12-30', [])).toEqual({ 1: '2026-12-30', 3: '2027-01-01', 5: '2027-01-03' });
  });
  it('start today even when the plan opens with rest', () => {
    expect(firstSessionDates([{ day_index: 2 }, { day_index: 4 }], '2026-12-22', [])).toEqual({ 2: '2026-12-22', 4: '2026-12-24' });
  });
  it('go on their training days when they have set them', () => {
    // 22 Dec 2026 is a Tuesday; Mon, Wed, Fri.
    expect(firstSessionDates(three, '2026-12-22', [1, 3, 5])).toEqual({ 1: '2026-12-23', 3: '2026-12-25', 5: '2026-12-28' });
  });
});
