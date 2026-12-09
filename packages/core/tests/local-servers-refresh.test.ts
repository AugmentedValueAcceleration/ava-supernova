// A model downloaded into a saved local server shows up in the picker by
// itself; one the user unticked stays hidden (his ask, 9 Dec 2026).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readLocalServers, refreshLocalServers, saveLocalServers } from '../src/providers/local/servers.js';

const dir = mkdtempSync(join(tmpdir(), 'ava-local-refresh-'));
let served: string[] = [];
let server: http.Server;
let baseUrl = '';

beforeAll(async () => {
  process.env.AVA_LOCAL_SERVERS_FILE = join(dir, 'local-servers.json');
  process.env.AVA_LOCAL_MODELS_FILE = join(dir, 'local-models.json');
  server = http.createServer((req, res) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ object: 'list', data: served.map((id) => ({ id, object: 'model' })) }));
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
});

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  delete process.env.AVA_LOCAL_SERVERS_FILE;
  delete process.env.AVA_LOCAL_MODELS_FILE;
  rmSync(dir, { recursive: true, force: true });
});

describe('new local models show up by themselves', () => {
  it('a server never asked before only gets its abilities recorded', async () => {
    served = ['old-model', 'other-model'];
    await saveLocalServers([{ baseUrl, models: ['old-model'] }]);
    expect(await refreshLocalServers({}, 0)).toEqual({ added: [] });
    expect(readLocalServers()).toEqual([{ baseUrl, models: ['old-model'] }]);
  });

  it('a model downloaded since is added; one seen before and unticked stays hidden', async () => {
    served = ['old-model', 'other-model', 'new-model'];
    expect(await refreshLocalServers({}, 0)).toEqual({ added: ['new-model'] });
    expect(readLocalServers()).toEqual([{ baseUrl, models: ['old-model', 'new-model'] }]);
  });

  it('unticking the new one sticks: it is not added back', async () => {
    await saveLocalServers([{ baseUrl, models: ['old-model'] }]);
    expect(await refreshLocalServers({}, 0)).toEqual({ added: [] });
    expect(readLocalServers()).toEqual([{ baseUrl, models: ['old-model'] }]);
  });

  it('asks at most once in the gap given', async () => {
    served = [...served, 'another'];
    await refreshLocalServers({}, 0);
    served = [...served, 'too-soon'];
    expect(await refreshLocalServers({}, 60_000)).toEqual({ added: [] });
  });

  it('a server that is not running is left as it is', async () => {
    await saveLocalServers([{ baseUrl: 'http://127.0.0.1:1/v1', models: ['x'] }]);
    expect(await refreshLocalServers({}, 0)).toEqual({ added: [] });
    expect(readLocalServers()).toEqual([{ baseUrl: 'http://127.0.0.1:1/v1', models: ['x'] }]);
  });
});
