/**
 * A plan Ava writes in the Health room is not saved unless every training day
 * has a warm-up first and a cool-down last (5 Dec 2026).
 */
import { describe, it, expect } from 'vitest';
import { checkSessionBookends, bookendGaps } from '../src/health/session-bookends.js';
import { HealthPlanCreateTool } from '../src/tools/health-plan-create.js';
import { HealthPlanUpdateDayTool } from '../src/tools/health-plan-update-day.js';
import type { HealthPlanDay } from '../src/health/types.js';

const ROLES: Record<string, string> = {
  'arm-circles': 'warmup', 'hip-circles': 'warmup',
  'back-squat': 'main', 'romanian-deadlift': 'main',
  'pigeon-pose': 'cooldown', 'box-breathing': 'cooldown',
};
const facts = (async (_u: unknown, init?: { body?: string }) => {
  const want = JSON.parse(String(init?.body)) as { exercises: string[] };
  const exercises = Object.fromEntries(want.exercises.filter((s) => ROLES[s]).map((s) =>
    [s, { slug: s, contraindications: [], equipment: [], session_role: ROLES[s] }]));
  return { ok: true, json: async () => ({ recipes: {}, exercises }) };
}) as unknown as typeof fetch;
const down = (async () => ({ ok: false, status: 503 })) as unknown as typeof fetch;

const ex = (slug: string | null, name: string) => ({
  id: name, ref: slug ? { kind: 'exercise' as const, slug } : null, name,
  sets: 3, reps: '8', weight: null, rest_seconds: 90, tempo: null, notes: null,
});
const day = (training: ReturnType<typeof ex>[], kind: HealthPlanDay['kind'] = 'training', i = 1): HealthPlanDay =>
  ({ day_index: i, kind, title: 'Legs', training, meals: [], notes: null } as unknown as HealthPlanDay);

describe('bookendGaps', () => {
  it('names a day with neither', () => {
    const g = bookendGaps([day([ex('back-squat', 'Back Squat')])], ROLES);
    expect(g).toEqual(['- Day 1 (Legs): no warm-up, no cool-down.']);
  });
  it('names a warm-up and cool-down in the wrong places', () => {
    const g = bookendGaps([day([ex('back-squat', 'Back Squat'), ex('arm-circles', 'Arm Circles'), ex('pigeon-pose', 'Pigeon Pose'), ex('romanian-deadlift', 'RDL')])], ROLES);
    expect(g[0]).toMatch(/warm-up is not first.*cool-down is not last/);
  });
  it('passes a bookended day, rest days and all-mobility days', () => {
    expect(bookendGaps([
      day([ex('arm-circles', 'Arm Circles'), ex('back-squat', 'Back Squat'), ex('pigeon-pose', 'Pigeon Pose')]),
      day([], 'rest', 2),
      day([ex('pigeon-pose', 'Pigeon Pose')], 'training', 3),
    ], ROLES)).toEqual([]);
  });
  it('reads free-text warm-up and cool-down names', () => {
    expect(bookendGaps([day([ex(null, 'Warm-up: easy bike'), ex('back-squat', 'Back Squat'), ex(null, 'Cool-down walk')])], ROLES)).toEqual([]);
  });
});

describe('checkSessionBookends', () => {
  it('refuses with what to fix', async () => {
    const r = await checkSessionBookends([day([ex('back-squat', 'Back Squat')])], { fetchImpl: facts });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Nothing was saved/);
    expect(r.message).toMatch(/category warmup or cooldown/);
  });
  it('does not refuse when the library cannot be read, but says it could not check', async () => {
    const r = await checkSessionBookends([day([ex('back-squat', 'Back Squat')])], { fetchImpl: down });
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/could not confirm/);
  });
});

const store = {
  list: async () => [{ id: 'p1', title: 'Week', type: 'fitness', duration_days: 7, status: 'draft' }],
  create: async (input: { days?: unknown[] }) => ({ id: 'p1', title: 'Week', type: 'fitness', duration_days: 7, status: 'draft', filled_days: input.days?.length ?? 0 }),
  updateDay: async (_id: string, d: { day_index: number }) => ({ plan_id: 'p1', day_index: d.day_index }),
};
const ctx = { sharedState: { healthPlanStore: store, fetchImpl: facts } } as never;
const raw = (training: unknown[]) => ({ day_index: 1, kind: 'training', title: 'Legs', training });
const mv = (slug: string, name: string) => ({ name, sets: 3, reps: '8', ref: { kind: 'exercise', slug } });

describe('the Health room tools', () => {
  it('health_plan_create will not save a training day without both', async () => {
    const r = await new HealthPlanCreateTool().execute({ type: 'fitness', title: 'Week', duration_days: 7, status: 'draft', days: [raw([mv('back-squat', 'Back Squat')])] }, ctx);
    expect(r.success).toBe(false);
    expect(r.output).toMatch(/warm-up first and a cool-down last/);
  });
  it('health_plan_create saves a bookended day', async () => {
    const r = await new HealthPlanCreateTool().execute({ type: 'fitness', title: 'Week', duration_days: 7, status: 'draft',
      days: [raw([mv('arm-circles', 'Arm Circles'), mv('back-squat', 'Back Squat'), mv('pigeon-pose', 'Pigeon Pose')])] }, ctx);
    expect(r.success).toBe(true);
  });
  it('health_plan_update_day will not save a training day without both', async () => {
    const r = await new HealthPlanUpdateDayTool().execute({ plan_id: 'p1', ...raw([mv('back-squat', 'Back Squat')]) }, ctx);
    expect(r.success).toBe(false);
    expect(r.output).toMatch(/save the day again/);
  });
});
