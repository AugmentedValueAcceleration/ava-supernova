// Retired and missing models in your own fleets (plan 2026-12-09-custom-fleets, part 5).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { rollForwardFleet } from '../src/auto/fleet-retirements.js';
import { newCustomFleet, saveCustomFleets, readCustomFleets } from '../src/auto/custom-fleets.js';
import { fleetsState, fleetSeatModels } from '../src/auto/fleet-settings.js';
import { checkFleet } from '../src/auto/fleet-checks.js';
import { ModelRouter } from '../src/auto/model-router.js';
import { ProviderRegistry } from '../src/providers/provider-registry.js';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fleets-')); process.env.AVA_FLEETS_FILE = join(dir, 'fleets.json'); });
afterEach(() => { delete process.env.AVA_FLEETS_FILE; rmSync(dir, { recursive: true, force: true }); });

describe('a retired cloud model', () => {
  it('moves to its replacement, through a chain, and says so', () => {
    const f = newCustomFleet('Old', { coordinator: 'qwen:qwen3.7-max', quick: 'qwen:qwen3.5-flash' }, { security: 'kimi:kimi-k2.6' });
    const { fleet, retired } = rollForwardFleet(f);
    expect(fleet.seats.coordinator).toBe('qwen:qwen4-max');
    expect(fleet.seats.quick).toBe('qwen:qwen3.8-flash');
    expect(fleet.overrides?.security).toBe('kimi:kimi-k3.1-pro');
    expect(retired.map((r) => r.where).sort()).toEqual(['coordinator', 'quick', 'security']);
    expect(retired.find((r) => r.where === 'coordinator')).toMatchObject({ fromName: expect.any(String), toName: 'Qwen 4 Max' });
  });

  it('leaves current models, Mistral spellings and local models alone', () => {
    const f = newCustomFleet('Now', { coordinator: 'mistral:mistral-large-4', builder: 'qwen:qwen3.7-plus', quick: 'generic:qwen3:8b' });
    expect(rollForwardFleet(f).retired).toEqual([]);
  });

  it('is read moved on, noted in Settings, and the file is only changed by a save', async () => {
    const f = newCustomFleet('Old', { coordinator: 'qwen:qwen3.8-max' });
    await saveCustomFleets([f]);
    const before = readFileSync(process.env.AVA_FLEETS_FILE!, 'utf-8');
    expect(readCustomFleets()[0].seats.coordinator).toBe('qwen:qwen4-max');
    const state = fleetsState(fleetSeatModels(['qwen']));
    expect(state.retired[f.id]).toHaveLength(1);
    expect(state.fleets[0].seats.coordinator).toBe('qwen:qwen4-max');
    expect(readFileSync(process.env.AVA_FLEETS_FILE!, 'utf-8')).toBe(before);
  });
});

describe('a local model missing from your server', () => {
  const models = fleetSeatModels(['qwen'], []);
  it('stays in its seat with a note; the fleet still runs, its work on the Coordinator', () => {
    const f = newCustomFleet('L', { coordinator: 'qwen:qwen3.7-plus', builder: 'generic:qwen3:8b' }, { chat: 'generic:gone:1b' });
    const c = checkFleet(f, models);
    expect(c.seats.builder).toEqual([{ level: 'warn', code: 'local_missing', params: { model: 'qwen3:8b' } }]);
    expect(c.overrides.chat?.[0].code).toBe('local_missing');
    expect(c.ok).toBe(true);
  });
  it('as the Coordinator, stops the fleet', () => {
    expect(checkFleet(newCustomFleet('L', { coordinator: 'generic:qwen3:8b' }), models).ok).toBe(false);
  });
  it('an unreachable override falls back to its seat before the Coordinator', () => {
    const reg = new ProviderRegistry();
    reg.register('qwen', { apiKey: 'k' });
    reg.register('deepseek', { apiKey: 'k' });
    const f = newCustomFleet('F', { coordinator: 'qwen:qwen3.7-plus', quick: 'deepseek:deepseek-flash' }, { chat: 'generic:gone:1b' });
    const r = new ModelRouter(reg, new Set(['qwen', 'deepseek']), {}, 'auto', f).route('chat');
    expect(r?.modelId).toBe('deepseek:deepseek-flash');
  });
});
