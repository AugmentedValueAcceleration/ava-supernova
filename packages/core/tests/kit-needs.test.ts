/**
 * "Needs …" instead of "Doesn't fit" (5 Dec 2026): a mat is never missing
 * kit, only what is actually missing is named, and a kit-only block carries
 * the slugs so a screen can offer "I have this now".
 */
import { describe, it, expect } from 'vitest';
import { checkExercise } from '../src/health/safety.js';
import { canPerformWithEquipment, missingEquipmentSlugs } from '../src/health/equipment.js';
import { kitOnly, withKit } from '../src/health/library-fit.js';

const facts = (equipment: string[], contraindications: Array<{ name: string; severity: string }> = []) =>
  ({ slug: 'x', name: 'X', equipment, contraindications }) as never;
const profile = (equipment_available: string[], injuries: string[] = []) =>
  ({ allergens: [], dietary: [], injuries, equipment_available }) as never;

describe('kit', () => {
  it('a mat is never missing kit', () => {
    expect(canPerformWithEquipment(['bodyweight', 'mat'], ['bodyweight'])).toBe(true);
    expect(checkExercise(facts(['bodyweight', 'mat']), profile(['bodyweight'])).verdict).toBe('ok');
  });

  it('names only what is missing, and carries the slugs', () => {
    const r = checkExercise(facts(['bench', 'leg_curl_machine', 'mat']), profile(['bodyweight']));
    expect(r.verdict).toBe('blocked');
    expect(r.reasons[0]).not.toMatch(/bodyweight|mat\b/i);
    expect(r.missingKit).toEqual(['bench', 'leg_curl_machine']);
    expect(kitOnly(r)).toBe(true);
  });

  it('an injury block is not a kit-only block', () => {
    const r = checkExercise(facts(['bench'], [{ name: 'knee', severity: 'avoid' }]), profile(['bodyweight'], ['knee']));
    expect(r.verdict).toBe('blocked');
    expect(kitOnly(r)).toBe(false);
  });

  it('"I have this now" adds the kit, and then it fits', () => {
    const p = withKit({ constraints: { equipment_available: ['bodyweight'] } }, ['bench']);
    expect(p.constraints?.equipment_available).toEqual(['bodyweight', 'bench']);
    expect(missingEquipmentSlugs(['bench'], p.constraints?.equipment_available)).toEqual([]);
  });
});
