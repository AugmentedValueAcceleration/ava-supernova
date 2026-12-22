/** Kit where any one will do: a goblet squat is dumbbells OR a kettlebell (22 Dec 2026). */
import { describe, it, expect } from 'vitest';
import { missingKit } from '../src/health/equipment.js';
import { checkExercise } from '../src/health/safety.js';
import { WriteExerciseTool } from '../src/tools/write-exercise.js';

const goblet = { equipment: ['dumbbells', 'kettlebell'], equipment_any: ['dumbbells', 'kettlebell'] };
const preacher = { equipment: ['barbell', 'bench', 'dumbbells'], equipment_any: ['barbell', 'dumbbells'] };

describe('either-or kit', () => {
  it('one of the set is enough', () => {
    expect(missingKit(goblet, ['dumbbells']).slugs).toEqual([]);
    expect(missingKit(goblet, ['kettlebell']).slugs).toEqual([]);
    expect(missingKit(goblet, ['gym_full']).slugs).toEqual([]);
  });
  it('none of the set is one thing missing, said in full', () => {
    expect(missingKit(goblet, ['bench'])).toEqual({ slugs: ['dumbbells'], names: ['Dumbbells or Kettlebell'] });
  });
  it('what is always needed is still needed', () => {
    expect(missingKit(preacher, ['dumbbells'])).toEqual({ slugs: ['bench'], names: ['Bench'] });
    expect(missingKit(preacher, ['dumbbells', 'bench']).slugs).toEqual([]);
  });
  it('kit not stated blocks nothing, and facts without a set ask for everything', () => {
    expect(missingKit(goblet, []).slugs).toEqual([]);
    expect(missingKit({ equipment: goblet.equipment }, ['dumbbells']).slugs).toEqual(['kettlebell']);
  });
  it('the hard-rule check follows it', () => {
    const facts = { slug: 'goblet-squat', contraindications: [], ...goblet };
    expect(checkExercise(facts, { equipment_available: ['dumbbells'] }).verdict).toBe('ok');
    const r = checkExercise(facts, { equipment_available: ['mat'] });
    expect(r).toMatchObject({ verdict: 'blocked', missingKit: ['dumbbells'], reasons: ['needs Dumbbells or Kettlebell'] });
  });
  it('Ava can write one: the set is asked for, and never needed as well', () => {
    const props = (new WriteExerciseTool().schema.parameters as { properties: Record<string, unknown> }).properties;
    expect(props.either_equipment).toBeDefined();
  });
});
