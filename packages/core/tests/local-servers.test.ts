// Local models, part 6 (plan 2026-12-08-local-models): several local servers,
// kept in ~/.ava/local-servers.json, found on this machine, tested, and served
// behind one `generic` provider that sends each model to its own server.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  findLocalServers, LocalServersProvider, localServerKeyAccount, normaliseBaseUrl,
  readLocalServers, saveLocalServers, testLocalModel,
} from '../src/providers/local/servers.js';
import { ProviderRegistry } from '../src/providers/provider-registry.js';

const dir = mkdtempSync(join(tmpdir(), 'ava-local-servers-'));
const file = join(dir, 'local-servers.json');

beforeAll(() => { process.env.AVA_LOCAL_SERVERS_FILE = file; });
afterAll(() => {
  delete process.env.AVA_LOCAL_SERVERS_FILE;
  rmSync(dir, { recursive: true, force: true });
});

describe('the saved list', () => {
  it('is null before it has ever been written, so an app can move its old setup in', () => {
    rmSync(file, { force: true });
    expect(readLocalServers()).toBeNull();
  });

  it('saves cleaned: one entry per address, trimmed, no empty or repeated models', async () => {
    const saved = await saveLocalServers([
      { baseUrl: ' http://localhost:11434/v1/ ', models: ['qwen3:0.6b', ' qwen3:0.6b', '', 'gemma3:4b'], label: '  ' },
      { baseUrl: 'http://localhost:11434/v1', models: ['other'] },
      { baseUrl: '', models: ['x'] },
      { baseUrl: 'http://localhost:1234/v1', models: [], label: ' Studio ' },
    ]);
    expect(saved).toEqual([
      { baseUrl: 'http://localhost:11434/v1', models: ['qwen3:0.6b', 'gemma3:4b'] },
      { baseUrl: 'http://localhost:1234/v1', models: [], label: 'Studio' },
    ]);
    expect(JSON.parse(readFileSync(file, 'utf-8'))).toEqual({ version: 1, servers: saved });
    expect(readLocalServers()).toEqual(saved);
  });

  it('an emptied list stays written (empty, not null), so nothing old moves back in', async () => {
    await saveLocalServers([]);
    expect(existsSync(file)).toBe(true);
    expect(readLocalServers()).toEqual([]);
  });

  it('a damaged file reads as empty rather than throwing', () => {
    writeFileSync(file, '{ not json');
    expect(readLocalServers()).toEqual([]);
  });

  it('keys each server by its own address', () => {
    expect(normaliseBaseUrl('http://localhost:1234/v1//')).toBe('http://localhost:1234/v1');
    expect(localServerKeyAccount('http://localhost:1234/v1/')).toBe('local.apiKey.http_localhost_1234_v1');
    expect(localServerKeyAccount('http://localhost:11434/v1')).not.toBe(localServerKeyAccount('http://localhost:1234/v1'));
  });
});

describe('finding servers', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('asks only this machine and keeps the ports that answer with a model list', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      if (url.includes(':11434/')) return new Response(JSON.stringify({ data: [{ id: 'qwen3:0.6b' }, { id: '' }, {}] }));
      if (url.includes(':8080/')) return new Response('<html>a web page</html>'); // not a model server
      if (url.includes(':8000/')) return new Response('nope', { status: 404 });
      throw new Error('connection refused');
    });
    const found = await findLocalServers(50);
    expect(asked.every((u) => u.startsWith('http://localhost:'))).toBe(true);
    expect(found).toEqual([{ baseUrl: 'http://localhost:11434/v1', name: 'Ollama', models: ['qwen3:0.6b'] }]);
  });
});

// Two fake standard-format servers; each answers with its own name.
function fakeServer(name: string) {
  const s = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.url?.endsWith('/models')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [] }));
        return;
      }
      const reqBody = JSON.parse(body || '{}') as { stream?: boolean; model?: string };
      const text = `${name} answered ${reqBody.model}`;
      if (reqBody.stream) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        for (const piece of text.split(' ')) {
          res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: piece + ' ' } }] })}\n\n`);
        }
        res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 } })}\n\n`);
        res.end('data: [DONE]\n\n');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'x', choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 } }));
    });
  });
  return s;
}

describe('one provider for every server', () => {
  const servers: http.Server[] = [];
  let a = '';
  let b = '';
  beforeAll(async () => {
    const listen = async (name: string) => {
      const s = fakeServer(name);
      servers.push(s);
      await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
      return `http://127.0.0.1:${(s.address() as { port: number }).port}/v1`;
    };
    a = await listen('A');
    b = await listen('B');
  });
  afterAll(() => { for (const s of servers) s.close(); });

  it('lists every server’s models once, first server winning a shared id', () => {
    const p = new LocalServersProvider([
      { baseUrl: a, models: ['alpha', 'shared'] },
      { baseUrl: b, models: ['beta', 'shared'] },
      { baseUrl: 'http://127.0.0.1:9/v1', models: [] }, // nothing ticked: not routed
    ]);
    expect(p.listModels().map((m) => m.id)).toEqual(['alpha', 'shared', 'beta']);
    expect(p.serverFor('shared')?.baseUrl).toBe(a);
    expect(p.serverFor('beta')?.baseUrl).toBe(b);
    expect(p.serverFor('missing')).toBeNull();
    expect(p.servers().map((s) => s.baseUrl)).toEqual([a, b]);
  });

  it('sends each model to the server that serves it', async () => {
    const p = new LocalServersProvider([{ baseUrl: a, models: ['alpha'] }, { baseUrl: b, models: ['beta'] }]);
    const ra = await p.createCompletion({ model: 'alpha', messages: [{ role: 'user', content: 'hi' }] });
    const rb = await p.createCompletion({ model: 'beta', messages: [{ role: 'user', content: 'hi' }] });
    expect(ra.choices[0]?.message.content).toBe('A answered alpha');
    expect(rb.choices[0]?.message.content).toBe('B answered beta');
  });

  it('says plainly when no saved server serves the model', async () => {
    const p = new LocalServersProvider([{ baseUrl: a, models: ['alpha'] }]);
    await expect(p.createCompletion({ model: 'gone', messages: [{ role: 'user', content: 'hi' }] })).rejects.toThrow(/No local server serves "gone"/);
  });

  it('resolves `generic:<id>` in the registry, and goes away when unregistered', () => {
    const r = new ProviderRegistry();
    r.registerCustom('generic', new LocalServersProvider([{ baseUrl: a, models: ['qwen3:0.6b'] }]));
    expect(r.resolveModel('generic:qwen3:0.6b')?.model.id).toBe('qwen3:0.6b');
    r.unregister('generic');
    expect(r.resolveModel('generic:qwen3:0.6b')).toBeUndefined();
  });

  it('tests a model with one real message and times it', async () => {
    const t = await testLocalModel({ baseUrl: `${b}/`, modelId: 'beta' });
    expect(t.ok).toBe(true);
    expect(t.reply).toBe('B answered beta');
    expect(t.firstTokenSeconds).toBeGreaterThanOrEqual(0);
    expect(t.seconds).toBeGreaterThan(0);
  });

  it('reports a server that does not answer, without throwing', async () => {
    const t = await testLocalModel({ baseUrl: 'http://127.0.0.1:9/v1', modelId: 'x', timeoutMs: 2000 });
    expect(t.ok).toBe(false);
    expect(t.error).toBeTruthy();
  });
});
