// Settings → Fleets (plan 2026-12-09-custom-fleets, part 4): the data both apps show, and its edits.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fleetSeatModels, fleetsState, createCustomFleet, updateCustomFleet, deleteCustomFleet } from '../src/auto/fleet-settings.js';
import { readCustomFleets } from '../src/auto/custom-fleets.js';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fleets-')); process.env.AVA_FLEETS_FILE = join(dir, 'fleets.json'); });
afterEach(() => { delete process.env.AVA_FLEETS_FILE; rmSync(dir, { recursive: true, force: true }); });

const local = { id: 'qwen3:8b', name: 'qwen3:8b', provider: 'generic', contextWindow: 131072, maxOutputTokens: 8192, supportsToolCalls: true, supportsStreaming: true };

describe('the models a seat can take', () => {
  it('marks a provider available by the key name the app stores (glm is GLM)', () => {
    const models = fleetSeatModels(['glm', 'Qwen'], [local]);
    expect(models.find((m) => m.provider === 'zhipu')?.available).toBe(true);
    expect(models.find((m) => m.provider === 'qwen')?.available).toBe(true);
    expect(models.find((m) => m.provider === 'deepseek')?.available).toBe(false);
    expect(models.find((m) => m.provider === 'generic')).toMatchObject({ id: 'qwen3:8b', available: true });
  });
});

describe('making, changing and removing a fleet', () => {
  it('a copy of Supernova, renamed and given a local Quick seat, then removed', async () => {
    const models = fleetSeatModels(['qwen', 'deepseek'], [local]);
    const f = await createCustomFleet('Mine', 'supernova', models);
    expect(f.seats.coordinator).toBe('deepseek:deepseek-flash');
    expect(f.team).toBe(true);
    await updateCustomFleet({ ...f, name: 'Mine, cheaper', seats: { ...f.seats, quick: 'generic:qwen3:8b' }, team: false });
    const [saved] = readCustomFleets();
    expect(saved).toMatchObject({ id: f.id, name: 'Mine, cheaper', createdAt: f.createdAt, team: false });
    expect(saved.seats.quick).toBe('generic:qwen3:8b');
    expect(fleetsState(models).fleets).toHaveLength(1);
    await deleteCustomFleet(f.id);
    expect(readCustomFleets()).toEqual([]);
  });

  it('an empty start has no seats; a suggestion fills them from what you hold', async () => {
    const models = fleetSeatModels([], [local]);
    expect((await createCustomFleet('E', 'empty', models)).seats.coordinator).toBeNull();
    expect((await createCustomFleet('S', 'suggest', models)).seats.coordinator).toBe('generic:qwen3:8b');
  });

  it('saving a fleet that was removed elsewhere says so', async () => {
    await expect(updateCustomFleet({ id: 'gone', name: 'x', seats: { coordinator: null, builder: null, vision: null, quick: null }, team: false }))
      .rejects.toThrow('no longer exists');
  });
});

describe('a damaged fleets file', () => {
  it('is reported, and never written over by an edit', async () => {
    const { writeFileSync, readFileSync } = await import('node:fs');
    writeFileSync(process.env.AVA_FLEETS_FILE!, '{ not json');
    expect(() => fleetsState([])).toThrow();
    await expect(createCustomFleet('X', 'empty', [])).rejects.toThrow();
    expect(readFileSync(process.env.AVA_FLEETS_FILE!, 'utf-8')).toBe('{ not json');
  });
});
