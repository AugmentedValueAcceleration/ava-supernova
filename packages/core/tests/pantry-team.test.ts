/**
 * The Pantry works WITH the operator (10 Dec 2026): Ava asks before she
 * publishes a recipe or clears a check flag, and the tools refuse to act in
 * the same turn as the ask, so his reply always comes between.
 */
import { describe, it, expect } from 'vitest';
import { findPhantomIngredients, applyDismissals, flagKey, type OperatorAsk, type RecipeCheckResult } from '../src/recipes/index.js';
import { PublishRecipeTool, ClearFalseAlarmTool } from '../src/tools/recipe-repair.js';

describe('plurals ending -ves', () => {
  it('olives are covered by green olive, chives by chive', () => {
    expect(findPhantomIngredients(['olives'], ['green olive'])).toEqual([]);
    expect(findPhantomIngredients(['fresh chives'], ['chive'])).toEqual([]);
  });
  it('the real -f plurals still fold', () => {
    expect(findPhantomIngredients(['loaves'], ['loaf of bread'])).toEqual([]);
  });
  it('a genuinely missing item is still caught', () => {
    expect(findPhantomIngredients(['olives'], ['lemon'])).toEqual(['olives']);
  });
});

const verdict = (terms: string[]): RecipeCheckResult => ({
  status: terms.length ? 'fail' : 'pass', checked_at: 'now',
  findings: terms.map((t) => ({ level: 'expert' as const, term: t, message: `uses ${t}` })),
});

describe('applyDismissals', () => {
  it('a cleared flag stops counting but stays visible', () => {
    const v = applyDismissals(verdict(['olives']), [{ level: 'expert', term: 'Olives ', reason: 'green olive', at: 'x' }]);
    expect(v.status).toBe('pass');
    expect(v.findings).toEqual([]);
    expect(v.dismissed?.[0]).toMatchObject({ term: 'olives', reason: 'green olive' });
  });
  it('only the cleared flag — the rest still fail', () => {
    const v = applyDismissals(verdict(['olives', 'cumin']), [{ level: 'expert', term: 'olives', reason: 'r', at: 'x' }]);
    expect(v.status).toBe('fail');
    expect(v.findings.map((f) => f.term)).toEqual(['cumin']);
  });
  it('a dismissal on another level does not leak', () => {
    const v = applyDismissals(verdict(['olives']), [{ level: 'beginner', term: 'olives', reason: 'r', at: 'x' }]);
    expect(v.status).toBe('fail');
  });
});

function fakeStore(initial: string[]) {
  const asks = new Map<string, OperatorAsk>();
  const state = { visible: false, flags: [...initial], dismissed: [] as string[], published: 0 };
  const current = (): RecipeCheckResult => verdict(state.flags.filter((t) => !state.dismissed.includes(flagKey('expert', t))));
  return {
    state, asks,
    store: {
      async readRecipe() { return { id: 'r1', name: 'Tagine', visible: state.visible, ingredients: [], versions: [] }; },
      async recheck() { return current(); },
      async recordAsk(_id: string, a: OperatorAsk) { asks.set(a.key, a); return { ok: true }; },
      async findAsk(_id: string, key: string) { return asks.get(key) ?? null; },
      async publishRecipe() { if (current().status !== 'pass') return { ok: false, error: 'fails' }; state.visible = true; state.published++; asks.delete('publish'); return { ok: true, name: 'Tagine' }; },
      async dismissFinding(_id: string, d: { level: string; term: string }) { state.dismissed.push(flagKey(d.level, d.term)); asks.delete(`clear:${flagKey(d.level, d.term)}`); return { ok: true, validation: current() }; },
      async restoreFinding(_id: string, level: string, term: string) { state.dismissed = state.dismissed.filter((k) => k !== flagKey(level, term)); return { ok: true, validation: current() }; },
    },
  };
}
const turn = (store: unknown) => ({ cwd: '.', sharedState: { recipeStore: store } }) as never;

describe('publish_recipe', () => {
  it('ask, then confirm in the SAME turn is refused; a later turn publishes', async () => {
    const { store, state } = fakeStore([]);
    const t1 = turn(store);
    const tool = new PublishRecipeTool();
    expect((await tool.execute({ recipe_id: 'r1', step: 'ask' }, t1)).success).toBe(true);
    const same = await tool.execute({ recipe_id: 'r1', step: 'confirm' }, t1);
    expect(same.success).toBe(false);
    expect(same.output).toContain('has not answered yet');
    expect(state.published).toBe(0);
    const later = await tool.execute({ recipe_id: 'r1', step: 'confirm' }, turn(store));
    expect(later.success).toBe(true);
    expect(state.visible).toBe(true);
  });
  it('confirm without an ask is refused', async () => {
    const { store, state } = fakeStore([]);
    const r = await new PublishRecipeTool().execute({ recipe_id: 'r1', step: 'confirm' }, turn(store));
    expect(r.success).toBe(false);
    expect(r.output).toContain('Nothing has been asked');
    expect(state.visible).toBe(false);
  });
  it('will not offer a recipe that still fails its check', async () => {
    const { store, asks } = fakeStore(['olives']);
    const r = await new PublishRecipeTool().execute({ recipe_id: 'r1', step: 'ask' }, turn(store));
    expect(r.success).toBe(false);
    expect(r.output).toContain('expert: olives');
    expect(asks.size).toBe(0);
  });
});

describe('clear_false_alarm', () => {
  it('asks with a reason, refuses to clear in the same turn, clears in the next', async () => {
    const { store, state } = fakeStore(['olives']);
    const tool = new ClearFalseAlarmTool();
    const t1 = turn(store);
    const args = { recipe_id: 'r1', level: 'expert', term: 'olives' };
    expect((await tool.execute({ ...args, step: 'ask' }, t1)).success).toBe(false); // no reason
    expect((await tool.execute({ ...args, step: 'ask', reason: 'The list has green olive.' }, t1)).success).toBe(true);
    expect((await tool.execute({ ...args, step: 'confirm' }, t1)).success).toBe(false);
    const r = await tool.execute({ ...args, step: 'confirm' }, turn(store));
    expect(r.success).toBe(true);
    expect(JSON.parse(r.output).status).toBe('pass');
    expect(state.dismissed).toEqual(['expert:olives']);
  });
  it('refuses a term that is not a current flag', async () => {
    const { store } = fakeStore(['olives']);
    const r = await new ClearFalseAlarmTool().execute({ recipe_id: 'r1', step: 'ask', level: 'expert', term: 'cumin', reason: 'because it is there' }, turn(store));
    expect(r.success).toBe(false);
    expect(r.output).toContain('expert: olives');
  });
  it('restore brings a cleared flag back', async () => {
    const { store, state } = fakeStore(['olives']);
    state.dismissed.push('expert:olives');
    const r = await new ClearFalseAlarmTool().execute({ recipe_id: 'r1', step: 'restore', level: 'expert', term: 'olives' }, turn(store));
    expect(JSON.parse(r.output).status).toBe('fail');
  });
});
