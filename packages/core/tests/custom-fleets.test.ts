// Build your own fleet, part 1 (plan 2026-12-09-custom-fleets): the fleet
// file in ~/.ava/fleets.json, its four seats, and which seat each task uses.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  customFleetKey, defaultTeamFor, findCustomFleet, fleetKind, fleetModelKeys, isCustomFleetId,
  modelKeyForTask, newCustomFleet, readCustomFleets, saveCustomFleets, SEAT_FOR_TASK, FLEET_OVERRIDE_TASKS,
} from '../src/auto/custom-fleets.js';

const dir = mkdtempSync(join(tmpdir(), 'ava-fleets-'));
const file = join(dir, 'fleets.json');
beforeAll(() => { process.env.AVA_FLEETS_FILE = file; });
afterAll(() => { delete process.env.AVA_FLEETS_FILE; rmSync(dir, { recursive: true, force: true }); });

describe('the fleet file', () => {
  it('is empty before it exists and when it is damaged', () => {
    expect(readCustomFleets()).toEqual([]);
    writeFileSync(file, '{ nope');
    expect(readCustomFleets()).toEqual([]);
  });

  it('saves cleaned: a name and id required, bad model keys emptied, one entry per id', async () => {
    const saved = await saveCustomFleets([
      { id: 'fleet-a', name: ' Home ', seats: { coordinator: 'qwen:qwen3.7-plus', builder: 'generic:qwen3:8b', vision: 'not a key', quick: '' } as never, team: true, createdAt: 't', updatedAt: 't', overrides: { planning: 'deepseek:deepseek-flash', bogus: 'x:y' } as never },
      { id: 'fleet-a', name: 'Duplicate', seats: {} as never, team: false, createdAt: 't', updatedAt: 't' },
      { id: '', name: 'No id', seats: {} as never, team: false, createdAt: 't', updatedAt: 't' },
    ]);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ id: 'fleet-a', name: 'Home', team: true, seats: { coordinator: 'qwen:qwen3.7-plus', builder: 'generic:qwen3:8b', vision: null, quick: null }, overrides: { planning: 'deepseek:deepseek-flash' } });
    expect(JSON.parse(readFileSync(file, 'utf-8')).version).toBe(1);
    expect(findCustomFleet('fleet:fleet-a')?.name).toBe('Home');
    expect(findCustomFleet('fleet-a')?.name).toBe('Home');
  });
});

describe('a fleet', () => {
  it('is cloud, local or mixed by where its models run', () => {
    expect(fleetKind({ seats: { coordinator: 'qwen:a', builder: 'qwen:b', vision: null, quick: null } })).toBe('cloud');
    expect(fleetKind({ seats: { coordinator: 'generic:a', builder: 'generic:b', vision: null, quick: null } })).toBe('local');
    expect(fleetKind({ seats: { coordinator: 'generic:a', builder: 'generic:a', vision: 'qwen:v', quick: null } })).toBe('mixed');
    expect(fleetKind({ seats: { coordinator: 'generic:a', builder: null, vision: null, quick: null }, overrides: { planning: 'qwen:p' } })).toBe('mixed');
  });

  it('starts on a single model when any seat is local; a cloud fleet starts with the team (his call, 9 Dec)', () => {
    expect(newCustomFleet('Local', { coordinator: 'generic:a' }).team).toBe(false);
    expect(newCustomFleet('Mixed', { coordinator: 'qwen:a', vision: 'generic:v' }).team).toBe(false);
    expect(newCustomFleet('Cloud', { coordinator: 'qwen:a' }).team).toBe(true);
    expect(defaultTeamFor({ seats: { coordinator: null, builder: null, vision: null, quick: null } })).toBe(true);
  });

  it('lists each model once, and carries a fleet: key for the model list', () => {
    const f = newCustomFleet('One model', { coordinator: 'generic:a', builder: 'generic:a', vision: 'generic:a', quick: 'generic:a' });
    expect(fleetModelKeys(f)).toEqual(['generic:a']);
    expect(f.id).toMatch(/^fleet-[0-9a-f]{8}$/);
    expect(isCustomFleetId(customFleetKey(f))).toBe(true);
    expect(isCustomFleetId('aurora')).toBe(false);
  });

  it('sends every task to a seat, and an override wins', () => {
    for (const t of FLEET_OVERRIDE_TASKS) expect(SEAT_FOR_TASK[t], t).toBeDefined();
    const f = newCustomFleet('F', { coordinator: 'qwen:c', builder: 'generic:b', vision: 'qwen:v', quick: 'generic:q' }, { security: 'deepseek:s' });
    expect(modelKeyForTask(f, 'coding')).toBe('generic:b');
    expect(modelKeyForTask(f, 'vision')).toBe('qwen:v');
    expect(modelKeyForTask(f, 'chat')).toBe('generic:q');
    expect(modelKeyForTask(f, 'planning')).toBe('qwen:c');
    expect(modelKeyForTask(f, 'security')).toBe('deepseek:s');
  });
});
