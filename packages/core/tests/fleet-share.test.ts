// Sharing a fleet as text (plan 2026-12-09-custom-fleets, part 6; his call 9 Dec: text only).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fleetToText, parseFleetText, localModelSignature, matchLocalModels } from '../src/auto/fleet-share.js';
import { fleetSeatModels, previewFleetImport, importCustomFleet } from '../src/auto/fleet-settings.js';
import { readCustomFleets, newCustomFleet } from '../src/auto/custom-fleets.js';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fleet-share-')); process.env.AVA_FLEETS_FILE = join(dir, 'fleets.json'); });
afterEach(() => { delete process.env.AVA_FLEETS_FILE; rmSync(dir, { recursive: true, force: true }); });

const localModel = (id: string) => ({ id, name: id, provider: 'generic', contextWindow: 131072, maxOutputTokens: 8192, supportsToolCalls: true, supportsStreaming: true });

describe('a fleet as text', () => {
  const fleet = {
    ...newCustomFleet('Local coder', { coordinator: 'qwen:qwen3.8-flash', builder: 'generic:qwen3-coder:30b', quick: 'generic:qwen3:8b' }, { security: 'deepseek:deepseek-flash' }),
    goodFor: 'coding on one 12 GB card',
  };
  const models = fleetSeatModels(['qwen', 'deepseek'], [localModel('qwen3-coder:30b'), localModel('qwen3:8b')]);

  it('reads as plain lines, names first and ids in brackets, with nothing personal', () => {
    const text = fleetToText(fleet, models);
    expect(text.split('\n')).toEqual([
      'Ava fleet: Local coder',
      'Good for: coding on one 12 GB card',
      'Coordinator: Qwen 3.8 Flash (qwen:qwen3.8-flash)',
      'Builder: qwen3-coder:30b, local (generic:qwen3-coder:30b)',
      'Vision: empty',
      'Quick: qwen3:8b, local (generic:qwen3:8b)',
      'Security: DeepSeek V4.1 Flash (deepseek:deepseek-flash)',
      'Specialist team: off',
    ]);
    expect(text).not.toMatch(/http|localhost|sk-|\d+\.\d+\.\d+\.\d+/);
  });

  it('comes back as the same fleet, even pasted from a chat with bullets, bold and talk around it', () => {
    const pasted = `Here's mine, try it!\n\n${fleetToText(fleet, models).split('\n').map((l, i) => (i === 2 ? `- **${l.replace(':', '**:')}` : `> ${l}`)).join('\n')}\n\nhave fun`;
    expect(parseFleetText(pasted)).toEqual({
      name: 'Local coder', goodFor: 'coding on one 12 GB card',
      seats: { coordinator: 'qwen:qwen3.8-flash', builder: 'generic:qwen3-coder:30b', vision: null, quick: 'generic:qwen3:8b' },
      overrides: { security: 'deepseek:deepseek-flash' },
      team: false,
    });
  });

  it('is not a fleet without its header, or without a single model', () => {
    expect(parseFleetText('Coordinator: Qwen (qwen:qwen3.8-flash)')).toBeNull();
    expect(parseFleetText('Ava fleet: Nothing\nCoordinator: empty')).toBeNull();
    expect(parseFleetText('hello')).toBeNull();
  });
});

describe('local models across servers', () => {
  it('knows Ollama and LM Studio names for the same model', () => {
    expect(localModelSignature('qwen3:8b')).toEqual({ family: 'qwen3', size: '8b' });
    expect(localModelSignature('qwen/qwen3-8b')).toEqual({ family: 'qwen3', size: '8b' });
    expect(localModelSignature('lmstudio-community/Qwen3-8B-GGUF')).toEqual({ family: 'qwen3', size: '8b' });
    expect(localModelSignature('qwen3-coder:30b')).toEqual({ family: 'qwen3coder', size: '30b' });
    expect(localModelSignature('qwen/qwen3-coder-30b-a3b-instruct')).toEqual({ family: 'qwen3coder', size: '30b' });
    expect(localModelSignature('llama3.1:8b-instruct-q4_K_M')).toEqual({ family: 'llama3.1', size: '8b' });
    expect(localModelSignature('qwen3:14b')).not.toEqual(localModelSignature('qwen3:8b'));
  });

  it('puts your own name for it in the seat, and keeps a missing one so the checks name it', () => {
    const shared = parseFleetText('Ava fleet: X\nCoordinator: a (generic:qwen3-coder:30b)\nQuick: b (generic:qwen3:8b)\nChat: c (generic:gemma3:27b)')!;
    const lmStudio = fleetSeatModels([], [localModel('qwen/qwen3-coder-30b-a3b-instruct'), localModel('qwen/qwen3-8b')]);
    const { fleet, local } = matchLocalModels(shared, lmStudio);
    expect(fleet.seats.coordinator).toBe('generic:qwen/qwen3-coder-30b-a3b-instruct');
    expect(fleet.seats.quick).toBe('generic:qwen/qwen3-8b');
    expect(fleet.overrides.chat).toBe('generic:gemma3:27b');
    expect(local.find((m) => m.from === 'generic:gemma3:27b')).toEqual({ from: 'generic:gemma3:27b', to: null, family: 'gemma3', size: '27b' });
  });
});

describe('importing', () => {
  it('previews without saving, moves a retired model on, then saves under a free name', async () => {
    const models = fleetSeatModels(['qwen'], []);
    const preview = previewFleetImport('Ava fleet: Mine\nCoordinator: old (qwen:qwen3.7-max)\nSpecialist team: on', models);
    expect(preview.fleet?.seats.coordinator).toBe('qwen:qwen4-max');
    expect(preview.retired).toHaveLength(1);
    expect(readCustomFleets()).toEqual([]);
    await importCustomFleet(preview.fleet!);
    const again = await importCustomFleet(preview.fleet!);
    const saved = readCustomFleets();
    expect(saved.map((f) => f.name)).toEqual(['Mine', 'Mine (2)']);
    expect(again).toMatchObject({ team: true, seats: { coordinator: 'qwen:qwen4-max' } });
  });

  it('says so when the text is not a fleet', () => {
    expect(previewFleetImport('just a message', []).fleet).toBeNull();
  });
});
