/** Ready-made plans, written in the hub's Gym (22 Dec 2026). */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { HealthPlanCreateTool } from '../src/tools/health-plan-create.js';
import { HealthPlanUpdateTool } from '../src/tools/health-plan-update.js';
import { modeAllowedTools, talkingToolsFor } from '../src/agent/agent.js';
import { getGymPrefix } from '../src/agent/system-prompt.js';
import { planShelfFrom } from '../src/health/plan-shelf.js';

const props = (t: { schema: unknown }) => Object.keys((t.schema as { parameters: { properties: object } }).parameters.properties);
afterEach(() => vi.unstubAllGlobals());

describe('the Gym can write plans', () => {
  it('has every tool its guidance tells her to use', () => {
    const allowed = modeAllowedTools('gym')!;
    const list = getGymPrefix('hi').split('## Tools available')[1]!.split('\n## ')[0]!;
    const named = [...list.matchAll(/\b([a-z]+(?:_[a-z]+)+) \(/g)].map((m) => m[1]!);
    expect(named).toContain('health_plan_create');
    for (const n of named) expect(allowed.has(n), n).toBe(true);
  });
  it('in Talk she can look but not save', () => {
    const talk = talkingToolsFor(new Set(modeAllowedTools('gym')!));
    expect(talk.has('health_catalogue_search')).toBe(true);
    for (const n of ['health_plan_create', 'health_plan_update', 'health_plan_update_day']) expect(talk.has(n), n).toBe(false);
  });
});

describe('what a ready-made plan says about itself', () => {
  it('only the desk is asked for it; a person\'s own plan is not', () => {
    expect(props(new HealthPlanCreateTool({ shelf: true }))).toEqual(expect.arrayContaining(['summary', 'level', 'focus', 'seed_id']));
    expect(props(new HealthPlanCreateTool())).not.toContain('seed_id');
    expect(props(new HealthPlanUpdateTool())).not.toContain('level');
  });
  it('drops anything that is not a real level or body part', () => {
    expect(planShelfFrom({ summary: ' For beginners. ', level: 'expert', focus: ['upper', 'arms', 'upper'] })).toEqual({ summary: 'For beginners.', focus: ['upper'] });
  });
  it('reaches the store from the desk, and never from anywhere else', async () => {
    const got: Array<Record<string, unknown>> = [];
    const store = { create: async (i: Record<string, unknown>) => { got.push(i); return { id: 'p', type: 'fitness', title: 't', duration_days: 1, status: 'draft', filled_days: 0, note: 'About 40 minutes.' }; } };
    const args = { type: 'fitness', title: 't', duration_days: 1, status: 'draft', seed_id: 's1', level: 'beginner' };
    const ctx = { sharedState: { healthPlanStore: store } } as never;
    const r = await new HealthPlanCreateTool({ shelf: true }).execute(args, ctx);
    await new HealthPlanCreateTool().execute(args, ctx);
    expect(got[0]!.shelf).toEqual({ level: 'beginner', seed_id: 's1' });
    expect(got[1]!.shelf).toBeUndefined();
    expect(r.output).toMatch(/About 40 minutes/);
  });
  it('always says which plan was saved, with nothing left to fill', async () => {
    const store = { create: async () => ({ id: 'abc-1', type: 'fitness', title: 't', duration_days: 1, status: 'draft', filled_days: 1 }) };
    const r = await new HealthPlanCreateTool().execute({ type: 'fitness', title: 't', duration_days: 1, status: 'draft' }, { sharedState: { healthPlanStore: store } } as never);
    expect(r.output).toContain('plan_id: abc-1');
    expect(r.output).not.toContain('blank');
  });
});
