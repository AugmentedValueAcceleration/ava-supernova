// Local models, part 5 (plan 2026-12-08-local-models): model profiles set
// local models too. Each saved local model gets a row (temperature 0–2, its
// real max output), keyed `generic:<id>`, and a profile reaches its requests.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { profileModelRows } from '../src/providers/profile-rows.js';
import { localModelDefinition } from '../src/providers/local/index.js';
import { OllamaProvider } from '../src/providers/local/ollama.js';
import { saveModelProfile, setActiveModelProfile } from '../src/config/model-profiles.js';

const qwen = localModelDefinition('qwen3:0.6b', { id: 'qwen3:0.6b', contextLength: 40960, tools: true, thinking: true });
const gemma = localModelDefinition('gemma3:4b', { id: 'gemma3:4b', contextLength: 131072, tools: false, vision: true });

describe('profile rows for local models', () => {
  it('come after the catalogue as one Local group, with temperature 0–2 and the real max output', () => {
    const rows = profileModelRows([qwen, gemma]);
    const local = rows.filter((r) => r.provider === 'generic');
    expect(local.map((r) => r.key)).toEqual(['generic:gemma3:4b', 'generic:qwen3:0.6b']);
    expect(rows.slice(-2)).toEqual(local);
    expect(local[1]).toMatchObject({ providerLabel: 'Local', temperature: { min: 0, max: 2 }, maxOutputTokens: qwen.maxOutputTokens, thinking: true });
  });

  it('are absent when no local model is saved', () => {
    expect(profileModelRows().some((r) => r.provider === 'generic')).toBe(false);
  });
});

describe('a profile reaches a local model', () => {
  let dir = '';
  let url = '';
  let close = () => {};
  const seen: Array<Record<string, unknown>> = [];
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'ava-local-profiles-'));
    process.env.AVA_MODEL_PROFILES_FILE = join(dir, 'model-profiles.json');
    const s = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        seen.push(JSON.parse(body));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: { role: 'assistant', content: 'ok' }, done: true, done_reason: 'stop', prompt_eval_count: 1, eval_count: 1 }));
      });
    });
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
    url = `http://127.0.0.1:${(s.address() as { port: number }).port}/v1`;
    close = () => s.close();
  });
  afterAll(() => {
    close();
    delete process.env.AVA_MODEL_PROFILES_FILE;
    rmSync(dir, { recursive: true, force: true });
  });

  it('sets its temperature and max tokens on the request Ollama receives', async () => {
    const p = await saveModelProfile({ name: 'Local', models: { 'generic:qwen3:0.6b': { temperature: 1.3, maxTokens: 9000 } } });
    await setActiveModelProfile(p.id);
    const provider = new OllamaProvider({ apiKey: 'local', baseUrl: url, models: [qwen] });
    await provider.createCompletion({ model: 'qwen3:0.6b', messages: [{ role: 'user', content: 'hi' }], max_tokens: 10_000, profile: {} });
    expect(seen.at(-1)!.options).toMatchObject({ temperature: 1.3, num_predict: 9000 }); // above the 8,192 thinking floor
  });
});
