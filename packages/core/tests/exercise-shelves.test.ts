/**
 * Exercise shelves (22 Dec 2026): body-part cards and shelves, one set of
 * rules for every surface and for Ava. The cases are real exercises from the
 * audit (Decisions/plans/2026-12-22-exercise-audit.md).
 */

import { describe, it, expect } from 'vitest';
import {
  EXERCISE_BODY_PARTS, EXERCISE_SHELVES, EXERCISE_GOAL_CHIPS,
  bodyPartsOf, matchesExerciseShelf, exerciseShelf,
  isExerciseBodyPartSlug, isExerciseShelfSlug, fullBodyQuestion, MUSCLE_GROUP_REGION,
  type ExerciseShelfFacts,
} from '../src/health/exercise-shelves.js';

const up = { category: 'upper' }, low = { category: 'lower' }, core = { category: 'core' };
const cardio = { category: 'full_body', slug: 'cardiovascular' };
const fullBody = { category: 'full_body', slug: 'full_body' };

const facts = (o: Partial<ExerciseShelfFacts>): ExerciseShelfFacts => ({
  requiredKit: ['bodyweight'], difficulty: 2, workout_type: 'strength', exercise_type: 'bodyweight', session_role: 'main', ...o,
});
const on = (slug: string, f: ExerciseShelfFacts) => matchesExerciseShelf(exerciseShelf(slug)!.rule, f);

describe('the definitions', () => {
  it('has four body parts and three shelves, in display order', () => {
    expect(EXERCISE_BODY_PARTS.map((b) => b.slug)).toEqual(['upper', 'lower', 'core', 'full_body']);
    expect(EXERCISE_SHELVES.map((s) => s.slug)).toEqual(['no_equipment', 'beginner', 'sweat']);
  });
  it('labels the warm-up first and the cool-down last among the goal chips', () => {
    expect(EXERCISE_GOAL_CHIPS[0]).toBe('warmup');
    expect(EXERCISE_GOAL_CHIPS[EXERCISE_GOAL_CHIPS.length - 1]).toBe('cooldown');
  });
  it('recognises its own slugs only', () => {
    expect(isExerciseBodyPartSlug('full_body')).toBe(true);
    expect(isExerciseBodyPartSlug('legs')).toBe(false);
    expect(isExerciseShelfSlug('sweat')).toBe(true);
    expect(isExerciseShelfSlug('fat_burning')).toBe(false);
  });
});

describe('bodyPartsOf', () => {
  it('a burpee (chest + quads) is upper, lower and full body', () => {
    expect(bodyPartsOf([up, low, low])).toEqual(['upper', 'lower', 'full_body']);
  });
  it('a squat is lower only', () => {
    expect(bodyPartsOf([low])).toEqual(['lower']);
  });
  it('the Full body muscle group counts as full body on its own', () => {
    expect(bodyPartsOf([fullBody])).toEqual(['full_body']);
  });
  it('Cardiovascular is not a body part: breathing work is on no card', () => {
    expect(bodyPartsOf([cardio])).toEqual([]);
  });
  it('a run (glutes, quads, cardiovascular) is lower, not full body', () => {
    expect(bodyPartsOf([low, low, cardio])).toEqual(['lower']);
  });
  it('a Turkish Get-Up after the audit is upper, lower, core and full body', () => {
    expect(bodyPartsOf([up, low, core])).toEqual(['upper', 'lower', 'core', 'full_body']);
  });
});

describe('shelves', () => {
  it('No equipment: a lunge whose dumbbells are optional (left out of required kit)', () => {
    expect(on('no_equipment', facts({ requiredKit: ['bodyweight'] }))).toBe(true);
    expect(on('no_equipment', facts({ requiredKit: ['bodyweight', 'mat'] }))).toBe(true);
    expect(on('no_equipment', facts({ requiredKit: ['bodyweight', 'bench'] }))).toBe(false);
  });
  it('Beginner-friendly: difficulty 1-2 only; an unknown difficulty is not assumed easy', () => {
    expect(on('beginner', facts({ difficulty: 2 }))).toBe(true);
    expect(on('beginner', facts({ difficulty: 3 }))).toBe(false);
    expect(on('beginner', facts({ difficulty: null }))).toBe(false);
  });
  it('Sweat it out: conditioning work, or a cardio / plyometric move', () => {
    expect(on('sweat', facts({ workout_type: 'conditioning', exercise_type: 'cardio', difficulty: 3 }))).toBe(true);
    expect(on('sweat', facts({ workout_type: 'strength', exercise_type: 'plyometric', difficulty: 5 }))).toBe(true);
  });
  it('Sweat it out: never a strength move, a warm-up, a cool-down, or a brisk walk', () => {
    expect(on('sweat', facts({ workout_type: 'strength', exercise_type: 'bodyweight' }))).toBe(false);
    expect(on('sweat', facts({ workout_type: 'conditioning', exercise_type: 'cardio', session_role: 'warmup' }))).toBe(false);
    expect(on('sweat', facts({ workout_type: 'conditioning', exercise_type: 'cardio', session_role: 'cooldown' }))).toBe(false);
    expect(on('sweat', facts({ workout_type: 'conditioning', exercise_type: 'cardio', difficulty: 1 }))).toBe(false);
  });
});

describe('fullBodyQuestion (asked when an exercise is written)', () => {
  it('asks about a clean tagged as shoulders only, with legs as support', () => {
    const q = fullBodyQuestion([{ muscle: 'Shoulders', role: 'primary' }, { muscle: 'Glutes', role: 'secondary' }]);
    expect(q).toMatch(/Full body/);
    expect(q).toMatch(/lower-body muscle primary/);
  });
  it('stays quiet for a move already on Full body', () => {
    expect(fullBodyQuestion([{ muscle: 'Chest', role: 'primary' }, { muscle: 'Quadriceps', role: 'primary' }])).toBeNull();
  });
  it('stays quiet when the support stays in the same half (a curl)', () => {
    expect(fullBodyQuestion([{ muscle: 'Biceps', role: 'primary' }, { muscle: 'Forearms', role: 'secondary' }])).toBeNull();
  });
  it('knows every body-part muscle group (all but Cardiovascular, which is the heart)', () => {
    expect(Object.keys(MUSCLE_GROUP_REGION)).toHaveLength(19);
  });
});
