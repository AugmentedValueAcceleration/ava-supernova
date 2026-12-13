/**
 * Unreal's panel picks up the VS Code / IDE chat (plan 2026-12-13-unreal-chat-handoff).
 * Which chat it picks, when it picks none, and the summary: made once per chat
 * and size, never in the way when it fails.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findHandoffChat, handoffSummary, handoffPromptSection, unrealProjectDir } from '../src/mcp/unreal-handoff.js';
import type { Provider } from '../src/providers/types.js';
import type { ModelDefinition } from '../src/core/types.js';

let dir: string;
let history: string;
let game: string;
let other: string;
let plain: string;
const NOW = Date.parse('2026-12-13T22:00:00Z');
const ago = (h: number) => new Date(NOW - h * 3600_000).toISOString();

function chat(id: string, projectPath: string, updatedAt: string, firstWords = 'Make a door class in C++ that opens on overlap', title = 'Door class') {
  writeFileSync(join(history, `${id}.json`), JSON.stringify({
    id, title, createdAt: updatedAt, updatedAt, projectPath,
    messages: [
      { role: 'system', content: 'system' },
      { role: 'user', content: firstWords },
      { role: 'assistant', content: 'I made ADoorActor in Source/Game/DoorActor.h with an OnOverlap event. Next: BP_Door derived from it.' },
    ],
  }));
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ava-handoff-'));
  history = join(dir, 'history');
  game = join(dir, 'ProjectDawn');
  other = join(dir, 'OtherGame');
  plain = join(dir, 'WebSite');
  for (const d of [history, join(game, 'Source', 'Game'), other, plain]) mkdirSync(d, { recursive: true });
  writeFileSync(join(game, 'ProjectDawn.uproject'), '{"EngineAssociation":"5.9"}');
  writeFileSync(join(other, 'OtherGame.uproject'), '{}');

  chat('11111111-aaaa-4000-8000-000000000001', game, ago(5), undefined, 'Door class');          // the one
  chat('11111111-aaaa-4000-8000-000000000002', game, ago(200));                                  // over 7 days
  chat('ava-panel-chat', game, ago(1));                                                          // a panel chat
  chat('11111111-aaaa-4000-8000-000000000003', game, ago(2), '[Design Studio] make a logo');     // a room
  chat('11111111-aaaa-4000-8000-000000000004', other, ago(1));                                   // another game
  chat('11111111-aaaa-4000-8000-000000000005', plain, ago(1));                                   // not Unreal
});

afterAll(() => {
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may hold a file a moment */ }
});

describe('which Unreal project a folder is', () => {
  it('the folder itself, a folder inside the game, or a repo with the game one folder down', () => {
    expect(unrealProjectDir(game)).toBe(game);
    expect(unrealProjectDir(join(game, 'Source', 'Game'))).toBe(game);
    const repo = join(dir, 'Repo');
    mkdirSync(join(repo, 'Game'), { recursive: true });
    writeFileSync(join(repo, 'Game', 'Game.uproject'), '{}');
    expect(unrealProjectDir(repo)).toBe(join(repo, 'Game'));
  });

  it('not an Unreal project: nothing', () => {
    expect(unrealProjectDir(plain)).toBeUndefined();
    expect(unrealProjectDir(undefined)).toBeUndefined();
  });
});

describe('the chat the panel picks up', () => {
  it('the newest VS Code / IDE chat on the same project in the last 7 days; never a panel chat, a room or another project', async () => {
    const c = await findHandoffChat(game, { historyDir: history, now: NOW });
    expect(c?.id).toBe('11111111-aaaa-4000-8000-000000000001');
    expect(c?.title).toBe('Door class');
    expect(c?.messageCount).toBe(3);
  });

  it('found from a folder inside the project too', async () => {
    const c = await findHandoffChat(join(game, 'Source'), { historyDir: history, now: NOW });
    expect(c?.id).toBe('11111111-aaaa-4000-8000-000000000001');
  });

  it('a project that isn\'t Unreal picks up nothing, even with a recent chat on it', async () => {
    expect(await findHandoffChat(plain, { historyDir: history, now: NOW })).toBeUndefined();
  });

  it('nothing recent enough: nothing', async () => {
    expect(await findHandoffChat(game, { historyDir: history, now: NOW + 8 * 24 * 3600_000 })).toBeUndefined();
  });

  it.runIf(process.platform === 'win32')('the drive letter\'s case doesn\'t matter (seen live: C: and c: on the same project)', async () => {
    const flipped = game[0] === game[0].toUpperCase() ? game[0].toLowerCase() + game.slice(1) : game[0].toUpperCase() + game.slice(1);
    const h2 = join(dir, 'history2');
    mkdirSync(h2);
    writeFileSync(join(h2, '22222222-aaaa-4000-8000-000000000001.json'), JSON.stringify({ id: '22222222-aaaa-4000-8000-000000000001', title: 'Flipped', createdAt: ago(1), updatedAt: ago(1), projectPath: flipped, messages: [{ role: 'user', content: 'plan the door' }] }));
    const c = await findHandoffChat(game, { historyDir: h2, now: NOW });
    expect(c?.title).toBe('Flipped');
  });
});

describe('the summary', () => {
  const model = { id: 'fake', name: 'Fake' } as unknown as ModelDefinition;
  function provider(reply: () => string | Promise<string>) {
    const calls: Array<{ messages: Array<{ role: string; content: unknown }>; enable_thinking?: boolean }> = [];
    const p = {
      name: 'fake',
      async createCompletion(req: { messages: Array<{ role: string; content: unknown }>; enable_thinking?: boolean }) {
        calls.push(req);
        return { choices: [{ message: { content: await reply() } }] };
      },
    } as unknown as Provider;
    return { p, calls };
  }

  it('is made from the chat, once: the second time it is read back', async () => {
    const cache = join(dir, 'cache1');
    const c = (await findHandoffChat(game, { historyDir: history, now: NOW }))!;
    const { p, calls } = provider(() => '<think>hmm</think>## The plan\nBP_Door from ADoorActor.');
    const a = await handoffSummary(c, { provider: p, model }, { cacheDir: cache });
    expect(a).toBe('## The plan\nBP_Door from ADoorActor.');
    expect(calls).toHaveLength(1);
    expect(calls[0].enable_thinking).toBe(false);
    const asked = String(calls[0].messages[1].content);
    expect(asked).toContain('ADoorActor');
    expect(asked).toContain('Door class');
    const b = await handoffSummary(c, { provider: p, model }, { cacheDir: cache });
    expect(b).toBe(a);
    expect(calls).toHaveLength(1);
    expect(readdirSync(cache)).toHaveLength(1);
  });

  it('a chat that has grown gets a new one', async () => {
    const cache = join(dir, 'cache2');
    const c = (await findHandoffChat(game, { historyDir: history, now: NOW }))!;
    const { p, calls } = provider(() => `summary ${calls.length}`);
    await handoffSummary(c, { provider: p, model }, { cacheDir: cache });
    await handoffSummary({ ...c, messageCount: c.messageCount + 2 }, { provider: p, model }, { cacheDir: cache });
    expect(calls).toHaveLength(2);
  });

  it('a model that fails, or answers nothing, gives no summary and throws nothing', async () => {
    const c = (await findHandoffChat(game, { historyDir: history, now: NOW }))!;
    const bad = provider(() => { throw new Error('down'); });
    expect(await handoffSummary(c, { provider: bad.p, model }, { cacheDir: join(dir, 'cache3') })).toBeUndefined();
    const empty = provider(() => '  ');
    expect(await handoffSummary(c, { provider: empty.p, model }, { cacheDir: join(dir, 'cache3') })).toBeUndefined();
  });

  it('goes into her prompt with the chat it came from, and says the editor is the truth now', () => {
    const s = handoffPromptSection({ chatId: 'x', title: 'Door class', updatedAt: ago(5), summary: '## The plan\nBP_Door' });
    expect(s).toContain('"Door class"');
    expect(s).toContain('## The plan\nBP_Door');
    expect(s).toContain('The editor is the truth now');
  });
});
