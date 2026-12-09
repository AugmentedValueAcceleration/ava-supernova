// Starting points for your own fleet (plan 2026-12-09-custom-fleets, part 4).
import { describe, expect, it } from 'vitest';
import { builtInFleetTemplate, suggestFleet } from '../src/auto/fleet-templates.js';
import { checkFleet, type ListedModel } from '../src/auto/fleet-checks.js';
import { ProviderRegistry } from '../src/providers/provider-registry.js';

const listed = (providers: string[]): ListedModel[] => {
  const reg = new ProviderRegistry();
  for (const p of providers) reg.register(p, { apiKey: 'k' });
  return reg.listAllPossibleModels() as ListedModel[];
};
const local = (id: string, extra: Partial<ListedModel> = {}): ListedModel => ({
  id, name: id, provider: 'generic', available: true, contextWindow: 131072, maxOutputTokens: 8192,
  supportsToolCalls: true, supportsStreaming: true, ...extra,
});

describe('copying a built-in fleet', () => {
  it('Maestro copies onto Qwen seats, and passes its checks on a Qwen key', () => {
    const t = builtInFleetTemplate('auto');
    expect(t.seats).toEqual({ coordinator: 'qwen:qwen3.8-flash', builder: 'qwen:qwen3.7-plus', vision: 'qwen:qwen3.8-flash', quick: expect.stringMatching(/^qwen:/) });
    expect(Object.values(t.overrides).every((k) => k!.startsWith('qwen:'))).toBe(true);
    expect(checkFleet(t, listed(['qwen'])).ok).toBe(true);
  });

  it('Supernova keeps DeepSeek coordinating and Qwen reading pictures', () => {
    const t = builtInFleetTemplate('supernova');
    expect(t.seats.coordinator).toBe('deepseek:deepseek-flash');
    expect(t.seats.vision).toBe('qwen:qwen3.8-flash');
    expect(checkFleet(t, listed(['qwen', 'deepseek'])).ok).toBe(true);
  });

  it('Aurora stays on Mistral, and needs its key', () => {
    const t = builtInFleetTemplate('aurora');
    for (const k of [...Object.values(t.seats), ...Object.values(t.overrides)]) expect(k).toMatch(/^mistral:/);
    expect(checkFleet(t, listed(['qwen'])).ok).toBe(false);
  });
});

describe('Ava suggests a fleet', () => {
  it('nothing held → no suggestion', () => {
    expect(suggestFleet(listed([]))).toBeNull();
  });

  it('local only: the biggest window coordinates; a seeing model reads pictures', () => {
    const s = suggestFleet([local('small:4b', { contextWindow: 32768 }), local('big:14b'), local('eyes:8b', { supportsVision: true, contextWindow: 65536 })])!;
    expect(s.seats.coordinator).toBe('generic:big:14b');
    expect(s.seats.vision).toBe('generic:eyes:8b');
    // The 32K model would lose its tools in the rooms, so it isn't Quick.
    expect(s.seats.quick).not.toBe('generic:small:4b');
  });

  it('with a key and a local model: cloud coordinates, the free local model is Quick', () => {
    const s = suggestFleet([...listed(['qwen']), local('qwen3:8b')])!;
    expect(s.seats.coordinator).toMatch(/^qwen:/);
    expect(s.seats.quick).toBe('generic:qwen3:8b');
    expect(checkFleet(s, [...listed(['qwen']), local('qwen3:8b')]).ok).toBe(true);
  });
});
