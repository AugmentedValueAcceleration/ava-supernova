// Local models, part 2 (plan 2026-12-08-local-models): Ava talks to Ollama in
// its own /api/chat and sizes the window to each request. Through the standard
// endpoint Ollama silently kept 2,050 of Ava's ~24,400 tokens (measured live,
// 8 Dec 2026); these tests pin the pieces that stop that happening.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { OllamaProvider, chooseOllamaWindow, estimateRequestTokens, toOllamaMessages, OLLAMA_WINDOW_STEPS } from '../src/providers/local/ollama.js';
import { localModelDefinition } from '../src/providers/local/index.js';
import type { Message } from '../src/core/types.js';

describe('choosing the window', () => {
  it('never uses 4,096, the size that cut Ava off', () => {
    expect(OLLAMA_WINDOW_STEPS[0]).toBeGreaterThan(4096);
    expect(chooseOllamaWindow(100, 131072)).toBe(8192);
  });
  it('takes the smallest step that holds the request, within the model\'s maximum', () => {
    expect(chooseOllamaWindow(30_000, 131072)).toBe(32768);
    expect(chooseOllamaWindow(38_000, 40960)).toBe(40960);
  });
  it('never shrinks, so Ollama does not reload the model every message', () => {
    expect(chooseOllamaWindow(1_000, 131072, 65536)).toBe(65536);
  });
  it('over-estimates tokens (measured 4.0–4.5 characters a token; 3.5 used)', () => {
    expect(estimateRequestTokens([{ role: 'user', content: 'x'.repeat(3500) }], [])).toBeGreaterThan(1000);
  });
});

describe('messages in Ollama\'s form', () => {
  it('turns tool calls into objects, names tool results, and sends images as raw base64', () => {
    const messages: Message[] = [
      { role: 'system', content: 'sys' },
      { role: 'user', content: [{ type: 'text', text: 'what is this?' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] },
      { role: 'assistant', content: null, reasoning_content: 'hmm', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read', arguments: '{"path":"a.txt"}' } }] },
      { role: 'tool', tool_call_id: 'c1', content: 'file text' },
    ];
    expect(toOllamaMessages(messages)).toEqual([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'what is this?', images: ['AAAA'] },
      { role: 'assistant', content: '', thinking: 'hmm', tool_calls: [{ function: { name: 'read', arguments: { path: 'a.txt' } } }] },
      { role: 'tool', content: 'file text', tool_name: 'read' },
    ]);
  });
});

describe('OllamaProvider against a fake Ollama', () => {
  const seen: Array<Record<string, unknown>> = [];
  let url = '';
  let close = () => {};
  beforeAll(async () => {
    const s = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const j = JSON.parse(body);
        seen.push(j);
        if (req.url !== '/api/chat') { res.writeHead(404); res.end(); return; }
        if (!j.stream) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ model: j.model, message: { role: 'assistant', content: 'hi', thinking: 'brief' }, done: true, done_reason: 'stop', prompt_eval_count: 21712, eval_count: 3 }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        const lines = [
          { message: { role: 'assistant', content: '', thinking: 'let me look' }, done: false },
          { message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'read', arguments: { path: 'secret.txt' } } }] }, done: false },
          { message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 21712, eval_count: 40 },
        ];
        // Split one line across two writes: the reader must join them.
        const text = lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
        res.write(text.slice(0, 50));
        res.end(text.slice(50));
      });
    });
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
    url = `http://127.0.0.1:${(s.address() as { port: number }).port}/v1`;
    close = () => s.close();
  });
  afterAll(() => close());

  const model = localModelDefinition('qwen3:0.6b', { id: 'qwen3:0.6b', contextLength: 40960, tools: true, thinking: true });
  const plainModel = localModelDefinition('gemma3:1b', { id: 'gemma3:1b', contextLength: 32768, tools: false, thinking: false });

  it('streams thinking, a tool call and usage, with the window set', async () => {
    const p = new OllamaProvider({ apiKey: 'local', baseUrl: url, models: [model] });
    const chunks = [];
    for await (const c of p.createStreamingCompletion({ model: 'qwen3:0.6b', messages: [{ role: 'user', content: 'x'.repeat(90_000) }], tools: [{ type: 'function', function: { name: 'read', description: 'r', parameters: { type: 'object', properties: {} } } }] })) chunks.push(c);
    const body = seen.at(-1)!;
    expect((body.options as { num_ctx: number }).num_ctx).toBe(40960); // ~25.7K + 10K answer → capped at the model's 40,960
    expect(body.think).toBe(true);
    expect(body.tools).toHaveLength(1);
    expect(chunks.map((c) => c.choices[0].delta.reasoning_content).filter(Boolean)).toEqual(['let me look']);
    const call = chunks.flatMap((c) => c.choices[0].delta.tool_calls ?? [])[0];
    expect(call.function).toEqual({ name: 'read', arguments: '{"path":"secret.txt"}' });
    expect(call.id).toBeTruthy();
    const last = chunks.at(-1)!;
    expect(last.choices[0].finish_reason).toBe('tool_calls');
    expect(last.usage?.prompt_tokens).toBe(21712);
  });

  it('answers without streaming, and never sends `think` to a model that does not think', async () => {
    const p = new OllamaProvider({ apiKey: 'local', baseUrl: url, models: [plainModel] });
    const r = await p.createCompletion({ model: 'gemma3:1b', messages: [{ role: 'user', content: 'hello' }], max_tokens: 100, temperature: 0.2 });
    const body = seen.at(-1)!;
    expect(body.think).toBeUndefined();
    expect(body.options).toMatchObject({ num_ctx: 8192, num_predict: 100, temperature: 0.2 });
    expect(r.choices[0].message).toMatchObject({ content: 'hi', reasoning_content: 'brief' });
    expect(r.usage.prompt_tokens).toBe(21712);
  });
});

// LM Studio (measured live 8 Dec 2026): a load on a loaded model makes a SECOND
// copy, so a too-small copy is unloaded first; a model that is not loaded is
// loaded at a window that fits instead of LM Studio's own 8,192.
import { LmStudioProvider } from '../src/providers/local/lmstudio.js';

describe('LmStudioProvider against a fake LM Studio', () => {
  const calls: string[] = [];
  let loaded: Array<{ id: string; ctx: number }> = [];
  let url = '';
  let close = () => {};
  beforeAll(async () => {
    const s = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const j = body ? JSON.parse(body) : {};
        const send = (o: unknown) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
        if (req.url === '/api/v1/models') return send({ models: [{ type: 'llm', key: 'qwen/qwen3-0.6b', max_context_length: 32768, loaded_instances: loaded.map((l) => ({ id: l.id, config: { context_length: l.ctx } })) }] });
        if (req.url === '/api/v1/models/unload') { calls.push(`unload ${j.instance_id}`); loaded = loaded.filter((l) => l.id !== j.instance_id); return send({ instance_id: j.instance_id }); }
        if (req.url === '/api/v1/models/load') { calls.push(`load ${j.model} ${j.context_length}`); loaded.push({ id: j.model, ctx: j.context_length }); return send({ status: 'loaded' }); }
        if (req.url === '/v1/chat/completions') { calls.push('chat'); return send({ id: 'x', object: 'chat.completion', created: 0, model: j.model, choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }); }
        res.writeHead(404); res.end();
      });
    });
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
    url = `http://127.0.0.1:${(s.address() as { port: number }).port}/v1`;
    close = () => s.close();
  });
  afterAll(() => close());

  const model = localModelDefinition('qwen/qwen3-0.6b', { id: 'qwen/qwen3-0.6b', contextLength: 32768, tools: true, thinking: true });
  const big = [{ role: 'user' as const, content: 'x'.repeat(80_000) }];

  it('swaps a too-small copy for one that fits, then leaves it alone', async () => {
    loaded = [{ id: 'qwen/qwen3-0.6b', ctx: 8192 }];
    calls.length = 0;
    const p = new LmStudioProvider({ apiKey: 'local', baseUrl: url, models: [model] });
    await p.createCompletion({ model: 'qwen/qwen3-0.6b', messages: big });
    expect(calls).toEqual(['unload qwen/qwen3-0.6b', 'load qwen/qwen3-0.6b 32768', 'chat']);
    expect(loaded).toEqual([{ id: 'qwen/qwen3-0.6b', ctx: 32768 }]);
    calls.length = 0;
    await p.createCompletion({ model: 'qwen/qwen3-0.6b', messages: big });
    expect(calls).toEqual(['chat']);
  });

  it('loads a model that is not loaded at a window that fits', async () => {
    loaded = [];
    calls.length = 0;
    const p = new LmStudioProvider({ apiKey: 'local', baseUrl: url, models: [model] });
    await p.createCompletion({ model: 'qwen/qwen3-0.6b', messages: [{ role: 'user', content: 'hello' }], max_tokens: 100 });
    expect(calls).toEqual(['load qwen/qwen3-0.6b 8192', 'chat']);
  });
});
