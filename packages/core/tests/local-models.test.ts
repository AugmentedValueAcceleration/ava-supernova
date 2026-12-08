// Local models, part 1 (plan 2026-12-08-local-models): Ava asks the server what
// each model is instead of guessing. The fake servers below answer with the
// shapes read live from Ollama 0.40.21 on 8 Dec 2026, and vLLM's documented
// `max_model_len`.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  probeLocalServer, saveLocalServerInfo, readLocalServerInfo, setLocalModelContext,
  localModelDefinitions, LOCAL_DEFAULT_CONTEXT,
} from '../src/providers/local/index.js';

const OLLAMA_SHOW: Record<string, unknown> = {
  'qwen3:0.6b': { capabilities: ['completion', 'tools', 'thinking'], model_info: { 'general.architecture': 'qwen3', 'qwen3.context_length': 40960 } },
  'gemma3:4b': { capabilities: ['completion', 'vision'], model_info: { 'general.architecture': 'gemma3', 'gemma3.context_length': 131072 } },
  'nomic-embed-text': { capabilities: ['embedding'], model_info: { 'general.architecture': 'nomic-bert', 'nomic-bert.context_length': 2048 } },
};

function server(handler: http.RequestListener): Promise<{ url: string; close: () => void }> {
  return new Promise((resolve) => {
    const s = http.createServer(handler);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      resolve({ url: `http://127.0.0.1:${port}`, close: () => s.close() });
    });
  });
}

const json = (res: http.ServerResponse, body: unknown, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };

let ollama: { url: string; close: () => void };
let vllm: { url: string; close: () => void };
let plain: { url: string; close: () => void };
let lmstudio: { url: string; close: () => void };

beforeAll(async () => {
  ollama = await server((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.url === '/v1/models') return json(res, { data: Object.keys(OLLAMA_SHOW).map((id) => ({ id })) });
      if (req.url === '/api/version') return json(res, { version: '0.40.21' });
      if (req.url === '/api/show') return json(res, OLLAMA_SHOW[JSON.parse(body).model] ?? {}, OLLAMA_SHOW[JSON.parse(body).model] ? 200 : 404);
      json(res, {}, 404);
    });
  });
  vllm = await server((req, res) => (req.url === '/v1/models' ? json(res, { data: [{ id: 'Qwen/Qwen3-8B', max_model_len: 32768 }] }) : json(res, {}, 404)));
  // LM Studio's documented /api/v1/models shape (lmstudio.ai/docs/developer/rest/list).
  lmstudio = await server((req, res) => {
    if (req.url === '/v1/models') return json(res, { data: [{ id: 'google/gemma-4-26b-a4b' }, { id: 'deepseek-r1' }, { id: 'text-embedding-nomic-embed-text-v1.5' }] });
    if (req.url === '/api/v1/models') return json(res, { models: [
      { type: 'llm', key: 'google/gemma-4-26b-a4b', loaded_instances: [{ id: 'google/gemma-4-26b-a4b', config: { context_length: 4096 } }], max_context_length: 262144, capabilities: { vision: true, trained_for_tool_use: true, reasoning: { allowed_options: ['off', 'on'], default: 'on' } } },
      { type: 'llm', key: 'deepseek-r1', loaded_instances: [], max_context_length: 131072, capabilities: { vision: false, trained_for_tool_use: true, reasoning: { allowed_options: ['on'], default: 'on' } } },
      { type: 'embedding', key: 'text-embedding-nomic-embed-text-v1.5', loaded_instances: [], max_context_length: 2048 },
    ] });
    json(res, {}, 404);
  });
  plain = await server((req, res) => (req.url === '/v1/models' ? json(res, { data: [{ id: 'mystery' }] }) : json(res, {}, 404)));
});
afterAll(() => { ollama.close(); vllm.close(); plain.close(); lmstudio.close(); });

beforeEach(() => {
  process.env.AVA_LOCAL_MODELS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ava-local-')), 'local-models.json');
});

describe('probeLocalServer', () => {
  it('reads Ollama capabilities and each model\'s own context length', async () => {
    const info = await probeLocalServer(`${ollama.url}/v1`);
    expect(info.kind).toBe('ollama');
    const by = Object.fromEntries(info.models.map((m) => [m.id, m]));
    expect(by['qwen3:0.6b']).toMatchObject({ contextLength: 40960, tools: true, vision: false, thinking: true, chat: true });
    expect(by['gemma3:4b']).toMatchObject({ contextLength: 131072, tools: false, vision: true, chat: true });
    // An embedding model cannot chat; the Detect list leaves it out.
    expect(by['nomic-embed-text']?.chat).toBe(false);
  });

  it('reads LM Studio: maximum context, the context it is loaded with, tools, vision, reasoning', async () => {
    const info = await probeLocalServer(`${lmstudio.url}/v1`);
    expect(info.kind).toBe('lmstudio');
    const by = Object.fromEntries(info.models.map((m) => [m.id, m]));
    expect(by['google/gemma-4-26b-a4b']).toMatchObject({ contextLength: 262144, loadedContext: 4096, tools: true, vision: true, thinking: true, chat: true });
    expect(by['deepseek-r1']).toMatchObject({ contextLength: 131072, tools: true, vision: false, thinking: true, chat: true });
    expect(by['deepseek-r1'].loadedContext).toBeUndefined();
    expect(by['text-embedding-nomic-embed-text-v1.5'].chat).toBe(false);
  });

  it('reads vLLM\'s max_model_len, and leaves abilities unknown where nothing says', async () => {
    const v = await probeLocalServer(`${vllm.url}/v1/`);
    expect(v.kind).toBe('standard');
    expect(v.models[0]).toEqual({ id: 'Qwen/Qwen3-8B', contextLength: 32768, contextSource: 'server' });
    const p = await probeLocalServer(`${plain.url}/v1`);
    expect(p.models[0]).toEqual({ id: 'mystery' });
  });

  it('throws when the server cannot be reached, so the screen can say so', async () => {
    await expect(probeLocalServer('http://127.0.0.1:9/v1')).rejects.toThrow();
  });
});

describe('the models Ava builds', () => {
  it('uses what the server said, and the old defaults only where it said nothing', async () => {
    await saveLocalServerInfo(await probeLocalServer(`${ollama.url}/v1`));
    const [qwen, gemma, unknown] = localModelDefinitions(`${ollama.url}/v1/`, ['qwen3:0.6b', 'gemma3:4b', 'never-probed']);
    expect(qwen).toMatchObject({ contextWindow: 40960, supportsToolCalls: true, supportsVision: false, supportsThinking: true });
    expect(gemma).toMatchObject({ contextWindow: 131072, supportsToolCalls: false, supportsVision: true, maxOutputTokens: 16384 });
    expect(unknown).toMatchObject({ contextWindow: LOCAL_DEFAULT_CONTEXT, supportsToolCalls: true, supportsVision: false });
    for (const d of [qwen, gemma, unknown]) expect(d.maxOutputTokens).toBeLessThan(d.contextWindow);
  });

  it('keeps a context length the user typed when the server still cannot report one', async () => {
    const base = `${plain.url}/v1`;
    await saveLocalServerInfo(await probeLocalServer(base));
    await setLocalModelContext(base, 'mystery', 65536);
    await saveLocalServerInfo(await probeLocalServer(base)); // a later Detect knows nothing new
    expect(readLocalServerInfo(base)?.models[0]).toMatchObject({ contextLength: 65536, contextSource: 'user' });
    expect(localModelDefinitions(base, ['mystery'])[0].contextWindow).toBe(65536);
    await setLocalModelContext(base, 'mystery', null);
    expect(localModelDefinitions(base, ['mystery'])[0].contextWindow).toBe(LOCAL_DEFAULT_CONTEXT);
  });

  it('a label names the model only when there is just one', () => {
    expect(localModelDefinitions('http://x/v1', ['a'], 'My model')[0].name).toBe('My model');
    expect(localModelDefinitions('http://x/v1', ['a', 'b'], 'My model').map((d) => d.name)).toEqual(['a', 'b']);
  });
});
