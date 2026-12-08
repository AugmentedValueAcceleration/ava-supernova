// Local models, part 4 (plan 2026-12-08-local-models): honest abilities.
// A picture for a local model that cannot see is described by a vision model
// on the same local server (live 8 Dec 2026: qwen3:0.6b + gemma3:4b on Ollama
// read "MARIGOLD"), and a tagged local id resolves by its full name.
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProviderRegistry } from '../src/providers/provider-registry.js';
import { GenericProvider } from '../src/providers/generic/index.js';
import { localModelDefinition, saveLocalServerInfo } from '../src/providers/local/index.js';
import { createLocalProvider } from '../src/providers/local/provider.js';
import { resolveVisionDescriber, resolveLocalVisionDescriber } from '../src/agent/vision-bridge.js';

const base = 'http://127.0.0.1:59999/v1';

beforeAll(async () => {
  process.env.AVA_LOCAL_MODELS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ava-abilities-')), 'local-models.json');
  await saveLocalServerInfo({
    baseUrl: base,
    kind: 'ollama',
    probedAt: Date.now(),
    models: [
      { id: 'qwen3:0.6b', contextLength: 40960, tools: true, thinking: true, vision: false },
      { id: 'gemma3:4b', contextLength: 131072, tools: false, vision: true },
    ],
  });
});

describe('a tagged local model id', () => {
  it('resolves by its full name (split at the first colon only)', () => {
    const r = new ProviderRegistry();
    r.registerCustom('generic', new GenericProvider({ apiKey: 'x', baseUrl: base, models: [localModelDefinition('qwen3:0.6b')] }));
    expect(r.resolveModel('generic:qwen3:0.6b')?.model.id).toBe('qwen3:0.6b');
    expect(r.resolveModel('qwen3:0.6b')?.model.id).toBe('qwen3:0.6b');
    expect(r.resolveModel('nosuch:model')).toBeUndefined();
  });
});

describe('describing a picture for a local model that cannot see', () => {
  const registry = new ProviderRegistry();
  beforeAll(() => {
    registry.registerCustom('generic', createLocalProvider({ baseUrl: base, modelIds: ['qwen3:0.6b'] }));
  });

  it('uses a vision model on the same local server', () => {
    const active = registry.resolveModel('generic:qwen3:0.6b')!.model;
    const d = resolveLocalVisionDescriber(registry, active);
    expect(d?.model.id).toBe('gemma3:4b');
    expect(d?.model.supportsVision).toBe(true);
    expect(resolveVisionDescriber(registry, active)?.model.id).toBe('gemma3:4b');
  });

  it('finds none for a cloud model, so the cloud choice is untouched', () => {
    const cloud = { id: 'some-model', name: 'x', provider: 'qwen', contextWindow: 1e6, maxOutputTokens: 1, supportsToolCalls: true, supportsStreaming: true } as never;
    expect(resolveLocalVisionDescriber(registry, cloud)).toBeNull();
  });
});
