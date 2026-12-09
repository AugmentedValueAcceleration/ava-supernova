// Build your own fleet, part 2 (plan 2026-12-09-custom-fleets): each seat is
// checked against what its model can do, from the same library the model list reads.
import { describe, expect, it } from 'vitest';
import { checkFleet, findListedModel, modelsForSeat, type ListedModel } from '../src/auto/fleet-checks.js';
import { ProviderRegistry } from '../src/providers/provider-registry.js';

const m = (provider: string, id: string, o: Partial<ListedModel> = {}): ListedModel => ({
  id, name: id, provider, contextWindow: 1_000_000, maxOutputTokens: 8192, supportsToolCalls: true, supportsVision: false, supportsStreaming: true, available: true, ...o,
} as ListedModel);

const MODELS: ListedModel[] = [
  m('qwen', 'qwen3.7-plus'),
  m('qwen', 'qwen3.8-flash', { supportsVision: true }),
  m('deepseek', 'deepseek-flash', { available: false }),
  m('generic', 'qwen3:8b', { contextWindow: 40_960 }),
  m('generic', 'gemma3:4b', { supportsToolCalls: false, supportsVision: true }),
];
const seats = (s: Partial<Record<'coordinator' | 'builder' | 'vision' | 'quick', string | null>>) => ({ coordinator: null, builder: null, vision: null, quick: null, ...s });
const codes = (ps: { code: string; level: string }[]) => ps.map((p) => `${p.level}:${p.code}`);

describe('seat checks', () => {
  it('a full, able fleet runs', () => {
    const c = checkFleet({ seats: seats({ coordinator: 'qwen:qwen3.7-plus', builder: 'qwen:qwen3.7-plus', vision: 'qwen:qwen3.8-flash', quick: 'qwen:qwen3.8-flash' }) }, MODELS);
    expect(c.ok).toBe(true);
    expect(Object.values(c.seats).flat()).toEqual([]);
  });

  it('needs a Coordinator; an empty Builder or Quick runs on it, said as a warning', () => {
    const c = checkFleet({ seats: seats({}) }, MODELS);
    expect(c.ok).toBe(false);
    expect(codes(c.seats.coordinator)).toEqual(['block:empty']);
    expect(codes(c.seats.builder)).toEqual(['warn:uses_coordinator']);
    expect(codes(c.seats.quick)).toEqual(['warn:uses_coordinator']);
  });

  it('blocks a model it cannot reach: unknown, or its key not held; a missing local one only warns (part 5)', () => {
    const c = checkFleet({ seats: seats({ coordinator: 'deepseek:deepseek-flash', builder: 'generic:missing', quick: 'qwen:no-such-model' }) }, MODELS);
    expect(codes(c.seats.coordinator)).toEqual(['block:no_key']);
    expect(codes(c.seats.builder)).toEqual(['warn:local_missing']);
    expect(codes(c.seats.quick)).toEqual(['block:not_found']);
    expect(c.ok).toBe(false);
  });

  it('blocks a Coordinator or Builder without tools and a Vision model that cannot see', () => {
    const c = checkFleet({ seats: seats({ coordinator: 'generic:gemma3:4b', builder: 'generic:gemma3:4b', vision: 'qwen:qwen3.7-plus' }) }, MODELS);
    expect(codes(c.seats.coordinator)).toContain('block:needs_tools');
    expect(codes(c.seats.builder)).toContain('block:needs_tools');
    expect(codes(c.seats.vision)).toEqual(['block:needs_vision']);
  });

  it('warns about a small Coordinator window, no seat that sees, Quick without tools, and local models swapping', () => {
    const c = checkFleet({ seats: seats({ coordinator: 'generic:qwen3:8b', quick: 'generic:gemma3:4b' }) }, MODELS);
    expect(c.ok).toBe(true);
    expect(codes(c.seats.coordinator)).toEqual(['warn:small_window']);
    expect(c.seats.coordinator[0].params).toEqual({ window: 40_960 });
    expect(codes(c.seats.vision)).toEqual(['warn:no_vision']);
    expect(codes(c.seats.quick)).toEqual(['warn:quick_no_tools']);
    expect(codes(c.fleet)).toEqual(['warn:local_swap']);
  });

  it('checks overrides by their task', () => {
    const c = checkFleet({ seats: seats({ coordinator: 'qwen:qwen3.7-plus' }), overrides: { coding: 'generic:gemma3:4b', vision: 'generic:qwen3:8b', chat: 'deepseek:deepseek-flash', image_gen: 'generic:gemma3:4b' } }, MODELS);
    expect(codes(c.overrides.coding!)).toEqual(['block:needs_tools']);
    // Image making calls the image tool, so its model must use tools too.
    expect(codes(c.overrides.image_gen!)).toEqual(['block:needs_tools']);
    expect(codes(c.overrides.vision!)).toEqual(['block:needs_vision']);
    expect(codes(c.overrides.chat!)).toEqual(['block:no_key']);
  });

  it('finds a local model whose id has colons, and offers each seat only models that can do its job', () => {
    expect(findListedModel(MODELS, 'generic:qwen3:8b')?.id).toBe('qwen3:8b');
    expect(modelsForSeat('coordinator', MODELS).map((x) => x.id)).not.toContain('gemma3:4b');
    expect(modelsForSeat('vision', MODELS).map((x) => x.id)).toEqual(['qwen3.8-flash', 'gemma3:4b']);
    expect(modelsForSeat('quick', MODELS)).toHaveLength(MODELS.length);
  });

  it('works on the real catalogue: every listed model carries what the checks read', () => {
    const all = new ProviderRegistry().listAllPossibleModels() as ListedModel[];
    expect(all.length).toBeGreaterThan(10);
    for (const x of all) {
      expect(typeof x.provider, x.id).toBe('string');
      expect(x.contextWindow, x.id).toBeGreaterThan(0);
    }
    expect(modelsForSeat('vision', all).length).toBeGreaterThan(0);
  });
});
