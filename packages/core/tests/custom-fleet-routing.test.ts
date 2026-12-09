// Build your own fleet, part 3 (plan 2026-12-09-custom-fleets): a fleet the
// user built routes every task to its own seats, and never outside them.
import { describe, expect, it } from 'vitest';
import { ProviderRegistry } from '../src/providers/provider-registry.js';
import { ModelRouter } from '../src/auto/model-router.js';
import { AutoCoordinator } from '../src/auto/auto-coordinator.js';
import { ToolRegistry } from '../src/tools/tool-registry.js';
import { LocalServersProvider } from '../src/providers/local/servers.js';
import { newCustomFleet, type CustomFleet } from '../src/auto/custom-fleets.js';

function registry(keys: string[], local: string[] = []): { reg: ProviderRegistry; avail: Set<string> } {
  const reg = new ProviderRegistry();
  const avail = new Set<string>();
  for (const p of keys) { reg.register(p, { apiKey: 'k' }); avail.add(p); }
  if (local.length) { reg.registerCustom('generic', new LocalServersProvider([{ baseUrl: 'http://127.0.0.1:9/v1', models: local }])); avail.add('generic'); }
  return { reg, avail };
}
const routeId = (r: ModelRouter, c: Parameters<ModelRouter['route']>[0]) => { const x = r.route(c); return x ? `${x.provider.name}:${x.model.id}` : null; };

describe('a custom fleet routes by its seats', () => {
  const mixed: CustomFleet = newCustomFleet('Mixed', {
    coordinator: 'qwen:qwen3.7-plus', builder: 'generic:qwen3:8b', vision: 'qwen:qwen3.8-flash', quick: 'generic:qwen3:8b',
  }, { security: 'deepseek:deepseek-flash' });

  it('sends each task to its seat or Advanced override', () => {
    const { reg, avail } = registry(['qwen', 'deepseek', 'mistral'], ['qwen3:8b']);
    const r = new ModelRouter(reg, avail, {}, 'auto', mixed);
    expect(routeId(r, 'coding')).toBe('generic:qwen3:8b');
    expect(routeId(r, 'chat')).toBe('generic:qwen3:8b');
    expect(routeId(r, 'planning')).toBe('qwen:qwen3.7-plus');
    expect(routeId(r, 'vision')).toBe('qwen:qwen3.8-flash');
    expect(routeId(r, 'security')).toBe('deepseek:deepseek-flash');
  });

  it('runs an unreachable seat on the Coordinator, and never borrows another key', () => {
    // No local server registered, no DeepSeek key: those seats fall to the Coordinator.
    const { reg, avail } = registry(['qwen', 'mistral']);
    const r = new ModelRouter(reg, avail, { coding: 'mistral:mistral-large-4' }, 'auto', mixed);
    expect(routeId(r, 'coding')).toBe('qwen:qwen3.7-plus');
    expect(routeId(r, 'security')).toBe('qwen:qwen3.7-plus');
  });

  it('with no Coordinator reachable, routes nowhere rather than outside the fleet', () => {
    const { reg, avail } = registry(['mistral']);
    const r = new ModelRouter(reg, avail, {}, 'auto', mixed);
    expect(r.route('chat')).toBeNull();
    expect(r.route('coding')).toBeNull();
  });

  it('a picture task on a seat that cannot see goes to the Vision seat', () => {
    const f = newCustomFleet('F', { coordinator: 'qwen:qwen3.7-plus', vision: 'qwen:qwen3.8-flash' }, { vision: 'generic:qwen3:8b' });
    const { reg, avail } = registry(['qwen'], ['qwen3:8b']);
    expect(routeId(new ModelRouter(reg, avail, {}, 'auto', f), 'vision')).toBe('qwen:qwen3.8-flash');
  });
});

describe('the coordinator of a custom fleet', () => {
  const make = (fleet: CustomFleet, keys: string[], local: string[] = []) => {
    const { reg, avail } = registry(keys, local);
    return AutoCoordinator.create({ providerRegistry: reg, toolRegistry: new ToolRegistry(), cwd: process.cwd(), sharedState: {}, availableProviders: avail, customFleet: fleet }) as unknown as Record<string, { id: string } | null | { model: { id: string } } | string> | null;
  };

  it('fills Coordinator, Builder, Vision and the intent gate from the seats', () => {
    const f = newCustomFleet('Mixed', { coordinator: 'qwen:qwen3.7-plus', builder: 'generic:qwen3:8b', vision: 'qwen:qwen3.8-flash', quick: 'generic:qwen3:8b' });
    const ac = make(f, ['qwen'], ['qwen3:8b'])!;
    expect((ac.coordinatorModel as { id: string }).id).toBe('qwen3.7-plus');
    expect((ac.builderModel as { id: string }).id).toBe('qwen3:8b');
    expect((ac.visionModel as { id: string }).id).toBe('qwen3.8-flash');
    expect((ac.intentGate as { model: { id: string } }).model.id).toBe('qwen3:8b');
    expect(ac.fleetTag).toBe(`fleet:${f.id}`);
  });

  it('empty seats run on the Coordinator; with no seat that sees, pictures have no reader', () => {
    const ac = make(newCustomFleet('Solo', { coordinator: 'generic:qwen3:8b' }), [], ['qwen3:8b'])!;
    expect((ac.builderModel as { id: string }).id).toBe('qwen3:8b');
    expect((ac.intentGate as { model: { id: string } }).model.id).toBe('qwen3:8b');
    expect(ac.visionModel).toBeNull();
  });

  it('is not created when its Coordinator seat cannot be reached, whatever other keys are held', () => {
    expect(make(newCustomFleet('X', { coordinator: 'deepseek:deepseek-flash' }), ['qwen', 'mistral'])).toBeNull();
    expect(make(newCustomFleet('Empty'), ['qwen'])).toBeNull();
  });
});
