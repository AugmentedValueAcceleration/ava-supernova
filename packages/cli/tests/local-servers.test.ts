// Local models, part 8 (plan 2026-12-08-local-models): the CLI reads the same
// servers list as the extension and the IDE, moves its old single server in
// once, and adds to a server's models rather than replacing them.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = mkdtempSync(join(tmpdir(), 'ava-cli-local-'));
const ava = join(home, '.ava');
let shared: typeof import('../src/shared.js');
let core: typeof import('@ava/core');

beforeAll(async () => {
  mkdirSync(ava, { recursive: true });
  process.env.USERPROFILE = home;
  process.env.HOME = home;
  process.env.AVA_TEST_NO_KEYCHAIN = '1';
  process.env.AVA_LOCAL_SERVERS_FILE = join(ava, 'local-servers.json');
  core = await import('@ava/core');
  shared = await import('../src/shared.js');
});
afterAll(() => {
  delete process.env.AVA_LOCAL_SERVERS_FILE;
  rmSync(home, { recursive: true, force: true });
});

describe('local servers in the CLI', () => {
  it('moves the old single server in once', async () => {
    writeFileSync(join(core.AVA_HOME, 'settings.json'), JSON.stringify({
      schema_version: 1,
      local_model: { baseUrl: 'http://localhost:11434/v1/', modelName: 'qwen3:0.6b', label: 'Qwen', models: [] },
    }));
    expect(await shared.loadLocalServerList()).toEqual([{ baseUrl: 'http://localhost:11434/v1', models: ['qwen3:0.6b'], label: 'Qwen' }]);
    // Written, so it is not moved again (and an emptied list stays empty).
    await core.saveLocalServers([]);
    expect(await shared.loadLocalServerList()).toEqual([]);
  });

  it('adds to the models chosen for a server in another app', async () => {
    await core.saveLocalServers([{ baseUrl: 'http://localhost:1234/v1', models: ['a'] }]);
    await shared.addLocalServer({ baseUrl: 'http://localhost:1234/v1/', models: ['b', 'a'] });
    await shared.addLocalServer({ baseUrl: 'http://localhost:11434/v1', models: ['c'] });
    const saved = JSON.parse(readFileSync(process.env.AVA_LOCAL_SERVERS_FILE!, 'utf-8'));
    expect(saved.servers).toEqual([
      { baseUrl: 'http://localhost:1234/v1', models: ['a', 'b'] },
      { baseUrl: 'http://localhost:11434/v1', models: ['c'] },
    ]);
  });

  it('registers every server as the one local provider', async () => {
    const registry = new core.ProviderRegistry();
    // Info already known, so nothing is asked of a server that is not running.
    for (const [baseUrl, ids] of [['http://localhost:1234/v1', ['a', 'b']], ['http://localhost:11434/v1', ['c']]] as const) {
      await core.saveLocalServerInfo({ baseUrl, kind: 'generic', models: ids.map((id) => ({ id })), probedAt: Date.now() });
    }
    expect(await shared.registerLocalServers(registry)).toBe(3);
    expect(registry.resolveModel('generic:c')?.model.id).toBe('c');
  });
});
