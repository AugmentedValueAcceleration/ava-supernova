import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  applyModelProfile, deleteModelProfile, listModelProfiles, saveModelProfile, setActiveModelProfile, THINKING_FLOOR,
} from '../src/config/model-profiles.js';
import { CUSTOM_FLEET_PROFILE_NOTE, profileFleetRows } from '../src/providers/profile-rows.js';
import { BaseProvider } from '../src/providers/base-provider.js';
import type { ModelDefinition } from '../src/core/types.js';
import type { ChatCompletionRequest } from '../src/providers/types.js';
import { QWEN_MODELS } from '../src/providers/qwen/models.js';
import { KIMI_MODELS } from '../src/providers/kimi/models.js';

const model = (over: Partial<ModelDefinition>): ModelDefinition => ({
  id: 'm', name: 'M', provider: 'p', contextWindow: 200_000, maxOutputTokens: 65_536,
  supportsToolCalls: true, supportsStreaming: true, temperature: { min: 0, max: 1 }, ...over,
});
const req = (over: Partial<ChatCompletionRequest> = {}): ChatCompletionRequest =>
  ({ model: 'm', messages: [{ role: 'user', content: 'hi' }], max_tokens: 40_000, profile: {}, ...over });

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ava-profiles-'));
  process.env.AVA_MODEL_PROFILES_FILE = join(dir, 'model-profiles.json');
});
afterEach(() => {
  delete process.env.AVA_MODEL_PROFILES_FILE;
  rmSync(dir, { recursive: true, force: true });
});

let n = 0;
async function activate(models: Record<string, object> = {}, fleets: Record<string, object> = {}) {
  const p = await saveModelProfile({ name: `Test ${++n}`, models, fleets });
  await setActiveModelProfile(p.id);
  return p;
}

describe('applying a profile', () => {
  it('changes nothing with no profile file (model defaults)', () => {
    const r = req();
    expect(applyModelProfile(r, model({}))).toEqual(r);
  });

  it('never touches an internal (unmarked) call', async () => {
    await activate({ 'p:m': { temperature: 0.2, maxTokens: 1000 } });
    const r = req({ profile: undefined, max_tokens: 900_000 });
    expect(applyModelProfile(r, model({}))).toBe(r);
  });

  it('sends the temperature, clamped into the model range', async () => {
    await activate({ 'p:m': { temperature: 1.7 } });
    expect(applyModelProfile(req(), model({})).temperature).toBe(1);
    expect(applyModelProfile(req(), model({ temperature: { min: 0.6, max: 1.9 } })).temperature).toBe(1.7);
  });

  it('never sends a temperature to a model that fixes, ignores or rejects it', async () => {
    await activate({ 'p:m': { temperature: 0.3 } });
    expect(applyModelProfile(req(), model({ temperature: { fixed: 'no' } })).temperature).toBeUndefined();
    expect(applyModelProfile(req(), model({ temperature: undefined })).temperature).toBeUndefined();
  });

  it('caps max tokens but never raises them above the agent budget or the model', async () => {
    await activate({ 'p:m': { maxTokens: 20_000 } });
    expect(applyModelProfile(req(), model({})).max_tokens).toBe(20_000);
    await activate({ 'p:m': { maxTokens: 60_000 } });
    expect(applyModelProfile(req({ max_tokens: 30_000 }), model({})).max_tokens).toBe(30_000);
  });

  it('keeps a thinking model above the floor, unless the budget itself is lower', async () => {
    await activate({ 'p:m': { maxTokens: 500 } });
    expect(applyModelProfile(req(), model({ supportsThinking: true })).max_tokens).toBe(THINKING_FLOOR);
    expect(applyModelProfile(req({ max_tokens: 3000 }), model({ supportsThinking: true })).max_tokens).toBe(3000);
    expect(applyModelProfile(req(), model({ supportsThinking: false })).max_tokens).toBe(500);
  });

  it('a fleet call uses the fleet setting, not the model one', async () => {
    await activate({ 'p:m': { temperature: 0.9 } }, { aurora: { temperature: 0.1 } });
    expect(applyModelProfile(req({ profile: { fleet: 'aurora' } }), model({})).temperature).toBe(0.1);
    expect(applyModelProfile(req({ profile: { fleet: 'auto' } }), model({})).temperature).toBeUndefined();
  });

  it('your own fleet has its own setting, which reaches every model in it', async () => {
    await activate({ 'p:m': { temperature: 0.9 } }, { 'fleet:fleet-x': { temperature: 0.2, maxTokens: 9000 } });
    const r = applyModelProfile(req({ profile: { fleet: 'fleet:fleet-x' } }), model({}));
    expect(r.temperature).toBe(0.2);
    expect(r.max_tokens).toBe(9000);
    expect(applyModelProfile(req({ profile: { fleet: 'fleet:fleet-x' } }), model({ temperature: { fixed: 1 } } as never)).temperature).toBeUndefined();
  });

  it('your own fleets are rows in the editor, after the built-in ones', () => {
    const rows = profileFleetRows([{ id: 'fleet-x', name: 'Mine' }]);
    expect(rows.at(-1)).toMatchObject({ key: 'fleet:fleet-x', name: '✦ Mine', note: CUSTOM_FLEET_PROFILE_NOTE });
    expect(rows.length).toBe(profileFleetRows().length + 1);
  });

  it('clamps a user-facing call to the answering model ceiling even with no profile (failover)', () => {
    expect(applyModelProfile(req({ max_tokens: 131_072 }), model({ maxOutputTokens: 8192 })).max_tokens).toBe(8192);
  });

  it('a damaged file means no profile, and is never overwritten', async () => {
    writeFileSync(process.env.AVA_MODEL_PROFILES_FILE!, '{ not json');
    expect(applyModelProfile(req(), model({})).temperature).toBeUndefined();
    await expect(saveModelProfile({ name: 'X' })).rejects.toThrow();
  });
});

describe('the store', () => {
  it('saves, activates, renames, refuses duplicates and deletes', async () => {
    const a = await saveModelProfile({ name: 'Precise', models: { 'qwen:qwen3.7-plus': { temperature: 0.2 } } });
    await expect(saveModelProfile({ name: 'precise' })).rejects.toThrow(/already/);
    await setActiveModelProfile(a.id);
    await saveModelProfile({ id: a.id, name: 'Precise coding' });
    let s = await listModelProfiles();
    expect(s.activeId).toBe(a.id);
    expect(s.profiles[0].name).toBe('Precise coding');
    expect(s.profiles[0].models['qwen:qwen3.7-plus'].temperature).toBe(0.2);
    await deleteModelProfile(a.id);
    s = await listModelProfiles();
    expect(s.activeId).toBeNull();
    expect(s.profiles).toHaveLength(0);
  });
});

describe('the catalogue rules', () => {
  it('Kimi never gets a temperature (it errors on anything but 1.0)', () => {
    for (const m of KIMI_MODELS.filter(m => !m.hiddenFromPicker)) expect(m.temperature && 'fixed' in m.temperature).toBe(true);
  });
  it('Qwen 3.8 Flash cannot go under 0.6 (thinking raises it there anyway)', () => {
    const m = QWEN_MODELS.find(m => m.id === 'qwen3.8-flash')!;
    expect(m.temperature).toEqual({ min: 0.6, max: 1.9 });
  });
});

describe('through a provider', () => {
  class TestProvider extends BaseProvider {
    readonly name = 'p';
    readonly displayName = 'P';
    protected getDefaultBaseUrl() { return 'https://example.invalid/v1'; }
    listModels() { return [model({ supportsThinking: true })]; }
  }

  it('the profile reaches the wire; the marker does not', async () => {
    await activate({ 'p:m': { temperature: 0.4, maxTokens: 12_000 } });
    let sent: Record<string, unknown> = {};
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: { body: string }) => {
      sent = JSON.parse(init.body);
      return new Response(JSON.stringify({ id: 'x', object: 'chat.completion', created: 0, model: 'm', choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    try {
      await new TestProvider({ apiKey: 'k' }).createCompletion(req());
    } finally { vi.unstubAllGlobals(); }
    expect(sent.temperature).toBe(0.4);
    expect(sent.max_tokens).toBe(12_000);
    expect(sent).not.toHaveProperty('profile');
  });
});

describe('the editor rows', () => {
  it('lists what the pickers show, keyed the way profiles are applied', async () => {
    const { profileModelRows, profileFleetRows } = await import('../src/providers/profile-rows.js');
    const rows = profileModelRows();
    expect(rows.some(r => r.key === 'qwen:qwen3.7-plus')).toBe(true);
    expect(rows.some(r => r.key === 'kimi:kimi-k2.6')).toBe(false); // hidden from the picker
    expect(rows.find(r => r.key === 'kimi:kimi-k3')!.temperature).toHaveProperty('fixed');
    expect(profileFleetRows().map(f => f.key)).toEqual(expect.arrayContaining(['auto', 'supernova', 'aurora']));
  });
});
