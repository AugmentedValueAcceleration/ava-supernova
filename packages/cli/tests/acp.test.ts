/**
 * Ava in Unreal's Assistant panel (plan 2026-11-18-unreal, Phase 2): the real
 * program, driven the way Unreal drives it (Phase 0's recorded messages),
 * against a pretend editor and a pretend model. Nothing reaches his keys: the
 * keychain is off (AVA_TEST_NO_KEYCHAIN), Ava's home is a temp folder, and
 * the only model is the fake one below — checked before any message is sent.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const CLI = resolve(__dirname, '..');
const FAKE_UNREAL = resolve(CLI, '../core/tests/fixtures/fake-unreal-mcp.mjs');
const UNREAL_NOTES = 'You are running inside the assistant panel of the Unreal Editor. The user reads your replies in that panel.';

// ── The pretend model ───────────────────────────────────────────────────────
// It answers by the last message: a tool result → "Done."; "spawn" → Unreal's
// SpawnActor (write); "list" → ListActors (read). Every request is kept.
const requests: Array<{ messages: Array<{ role: string; content: unknown }>; tools?: Array<{ function: { name: string } }> }> = [];
const textOf = (c: unknown) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => (p as { text?: string }).text ?? '').join(' ') : '');

function sse(res: import('node:http').ServerResponse, chunks: unknown[]) {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const c of chunks) res.write(`data: ${JSON.stringify(c)}\n\n`);
  res.end('data: [DONE]\n\n');
}
const delta = (d: unknown, finish: string | null = null) => ({ id: 'x', object: 'chat.completion.chunk', choices: [{ index: 0, delta: d, finish_reason: finish }] });

function fakeModel(): Server {
  let n = 0;
  return createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    if (req.url?.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'fake' }] })); return; }
    const r = JSON.parse(body || '{}');
    requests.push(r);
    const last = r.messages?.[r.messages.length - 1];
    if (!r.stream) {
      // The panel summarising the VS Code / IDE chat it picks up.
      if (textOf(r.messages?.[0]?.content).includes('You hand a piece of work over')) {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: '## The plan\nBP_Door from ADoorActor (HANDOFF-SUMMARY).' }, finish_reason: 'stop' }] }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] }));
      return;
    }
    if (last?.role === 'tool') { sse(res, [delta({ role: 'assistant', content: 'Done.' }), delta({}, 'stop')]); return; }
    const said = textOf(last?.content).toLowerCase();
    const tool = said.includes('snapzebra') ? 'CaptureEditorImage' : said.includes('spawn') ? 'SpawnActor' : said.includes('list') ? 'ListActors' : null;
    if (!tool) { sse(res, [delta({ role: 'assistant', content: 'Hello.' }), delta({}, 'stop')]); return; }
    const toolset = tool === 'CaptureEditorImage' ? 'EditorToolset.EditorAppToolset' : 'EditorToolset.ActorToolset';
    const args = JSON.stringify({ toolset_name: toolset, tool_name: tool, arguments: {} });
    sse(res, [
      delta({ role: 'assistant', tool_calls: [{ index: 0, id: `call_${++n}`, type: 'function', function: { name: 'mcp_unreal_call_tool', arguments: args } }] }),
      delta({}, 'tool_calls'),
    ]);
  });
}

// ── Playing Unreal's side ───────────────────────────────────────────────────

let home: string;
let model: Server;
let unreal: ChildProcess;
let unrealUrl: string;
let ava: ChildProcess;
let nextId = 1;
const answers = new Map<number, (m: Record<string, unknown>) => void>();
const updates: Array<Record<string, unknown>> = [];
const permissionAsks: Array<Record<string, unknown>> = [];
const notJson: string[] = [];
let permissionAnswer = 'allow';

function send(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const id = nextId++;
  ava.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  return new Promise((r) => answers.set(id, r));
}

beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), 'ava-panel-'));
  mkdirSync(join(home, '.ava'), { recursive: true });
  mkdirSync(join(home, 'UnrealTestProject'), { recursive: true });
  // A real Unreal project, with a VS Code chat on it from an hour ago (plan 2026-12-13-unreal-chat-handoff).
  mkdirSync(join(home, 'DawnGame'), { recursive: true });
  writeFileSync(join(home, 'DawnGame', 'DawnGame.uproject'), '{"EngineAssociation":"5.9"}');
  mkdirSync(join(home, '.ava', 'history'), { recursive: true });
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  writeFileSync(join(home, '.ava', 'history', '0d00d00d-0000-4000-8000-000000000001.json'), JSON.stringify({
    id: '0d00d00d-0000-4000-8000-000000000001', title: 'Door class', createdAt: hourAgo, updatedAt: hourAgo,
    projectPath: join(home, 'DawnGame'),
    messages: [
      { role: 'system', content: 'system' },
      { role: 'user', content: 'Make a door class in C++ that opens on overlap' },
      { role: 'assistant', content: 'Made ADoorActor. Next: BP_Door derived from it, in Unreal.' },
    ],
  }));

  model = fakeModel();
  await new Promise<void>((r) => model.listen(0, '127.0.0.1', () => r()));
  const modelUrl = `http://127.0.0.1:${(model.address() as { port: number }).port}/v1`;
  writeFileSync(join(home, '.ava', 'settings.json'), JSON.stringify({
    schema_version: 1, chat_model: 'generic:fake',
    local_model: { baseUrl: modelUrl, modelName: 'fake', label: 'Fake', models: ['fake'] },
  }));
  // Two fleets he built: one on the fake model, one whose Coordinator isn't here.
  const seats = (coordinator: string) => ({ coordinator, builder: null, vision: null, quick: null });
  writeFileSync(join(home, '.ava', 'fleets.json'), JSON.stringify({ version: 1, fleets: [
    { id: 'fleet-mine', name: 'Mine', seats: seats('generic:fake') },
    { id: 'fleet-gone', name: 'Gone', seats: seats('generic:not-here') },
  ] }));

  unreal = spawn(process.execPath, [FAKE_UNREAL, '--http', '0', '--capture'], { cwd: resolve(CLI, '../core') });
  unrealUrl = await new Promise<string>((r) => {
    createInterface({ input: unreal.stdout! }).on('line', (l) => { const m = /^listening (\S+)/.exec(l); if (m) r(m[1]); });
  });

  ava = spawn(process.execPath, ['--import', 'tsx', 'src/acp/main.ts'], {
    cwd: CLI,
    env: { ...process.env, USERPROFILE: home, HOME: home, AVA_MCP_CONFIG: join(home, '.ava', 'mcp.json'), AVA_TEST_NO_KEYCHAIN: '1' },
  });
  createInterface({ input: ava.stdout! }).on('line', (line) => {
    let m: Record<string, unknown>;
    try { m = JSON.parse(line); } catch { notJson.push(line); return; }
    if (m.method === 'session/update') { updates.push((m.params as { update: Record<string, unknown> }).update); return; }
    if (m.method === 'session/request_permission') {
      permissionAsks.push(m.params as Record<string, unknown>);
      ava.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { outcome: { outcome: 'selected', optionId: permissionAnswer } } })}\n`);
      return;
    }
    if (typeof m.id === 'number') answers.get(m.id)?.(m);
  });
}, 60_000);

afterAll(() => {
  ava?.kill('SIGKILL'); // never close(): that runs the memory tidy-up
  unreal?.kill();
  model?.close();
  try { rmSync(home, { recursive: true, force: true }); } catch { /* Windows may hold a file a moment */ }
});

const textSaid = () => updates.filter((u) => u.sessionUpdate === 'agent_message_chunk').map((u) => (u.content as { text: string }).text).join('');

describe('Ava in Unreal\'s panel', () => {
  let sessionId = '';

  it('introduces herself as Ava, on the protocol Unreal speaks', async () => {
    const r = await send('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } } });
    const result = r.result as Record<string, any>;
    expect(result.protocolVersion).toBe(1);
    expect(result.agentInfo.name).toBe('ava');
    expect(result.agentCapabilities.promptCapabilities.image).toBe(true);
  }, 60_000);

  it('opens a chat on the project, with Unreal added to his Connections and the model he picked', async () => {
    const r = await send('session/new', {
      cwd: `${join(home, 'UnrealTestProject').replace(/\\/g, '/')}/`,
      mcpServers: [{ name: 'unreal-mcp', type: 'http', url: unrealUrl, headers: [] }],
    });
    const result = r.result as Record<string, any>;
    sessionId = result.sessionId;
    expect(sessionId).toBeTruthy();
    expect(result.modes.currentModeId).toBe('code');
    expect(result.modes.availableModes.map((m: { id: string }) => m.id)).toEqual(['code', 'talk', 'plan']);
    const modelOption = result.configOptions.find((o: { id: string }) => o.id === 'model');
    // The guard: only the fake model, or nothing below runs.
    expect(modelOption.currentValue).toBe('generic:fake');
    // No keys: no built-in fleets; his fleet that runs here, then the local model.
    // In sections since 12 Dec (ext 0.138.1): the fleets, then local models.
    expect(modelOption.options.flatMap((g: { options: Array<{ value: string }> }) => g.options.map((o) => o.value))).toEqual(['fleet:fleet-mine', 'generic:fake']);
    const mcp = JSON.parse(readFileSync(join(home, '.ava', 'mcp.json'), 'utf8'));
    expect(mcp.mcpServers.unreal.url).toBe(unrealUrl);
  }, 60_000);

  it('a change in the editor asks first (Allow Once), runs, and her words reach the panel', async () => {
    const r = await send('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'spawn a cube' }, { type: 'text', text: UNREAL_NOTES }] });
    expect((r.result as { stopReason: string }).stopReason).toBe('end_turn');
    expect(permissionAsks).toHaveLength(1);
    expect(String((permissionAsks[0].toolCall as { title: string }).title)).toContain('Spawn Actor');
    const call = updates.find((u) => u.sessionUpdate === 'tool_call');
    expect(call?.title).toBe('Unreal · ActorToolset · SpawnActor');
    expect(updates.find((u) => u.sessionUpdate === 'tool_call_update')?.status).toBe('completed');
    expect(textSaid()).toContain('added Unreal Engine to your Connections');
    expect(textSaid()).toContain('Done.');
    // She was told where she is, with Unreal's own notes, and the message was Code mode's.
    const first = requests.find((q) => q.stream)!;
    expect(textOf(first.messages[0].content)).toContain('inside Unreal Editor');
    expect(textOf(first.messages[0].content)).toContain(UNREAL_NOTES);
    expect(textOf(first.messages[first.messages.length - 1].content)).toContain('[Work Mode]');
    expect(textOf(first.messages[first.messages.length - 1].content)).not.toContain(UNREAL_NOTES);
    // Allowed once in the panel → offered "Always allow" on the Connections page.
    const mcp = JSON.parse(readFileSync(join(home, '.ava', 'mcp.json'), 'utf8'));
    expect(mcp.mcpServers.unreal.asked).toEqual(['EditorToolset.ActorToolset.SpawnActor']);
  }, 60_000);

  it('Deny means it does not run', async () => {
    permissionAnswer = 'deny';
    updates.length = 0;
    await send('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'spawn another' }] });
    permissionAnswer = 'allow';
    expect(permissionAsks).toHaveLength(2);
    expect(updates.find((u) => u.sessionUpdate === 'tool_call_update')?.status).toBe('failed');
  }, 60_000);

  it('looking runs straight away, without asking', async () => {
    updates.length = 0;
    await send('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'list the actors' }] });
    expect(permissionAsks).toHaveLength(2);
    expect(updates.find((u) => u.sessionUpdate === 'tool_call_update')?.status).toBe('completed');
    // A tool that only looks never asks, so it's never offered "Always allow".
    expect(JSON.parse(readFileSync(join(home, '.ava', 'mcp.json'), 'utf8')).mcpServers.unreal.asked).toEqual(['EditorToolset.ActorToolset.SpawnActor']);
  }, 60_000);

  it('"Allow for this session" covers that Unreal tool for the rest of the chat (his call, 19 Nov)', async () => {
    const options = (permissionAsks[0].options as Array<{ optionId: string; kind: string }>);
    expect(options.map((o) => o.optionId)).toEqual(['allow', 'allow_session', 'deny']);
    expect(options.find((o) => o.optionId === 'allow_session')?.kind).toBe('allow_once');
    permissionAnswer = 'allow_session';
    await send('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'spawn a third' }] });
    permissionAnswer = 'allow';
    expect(permissionAsks).toHaveLength(3);
    updates.length = 0;
    await send('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'spawn a fourth' }] });
    expect(permissionAsks).toHaveLength(3);
    expect(updates.find((u) => u.sessionUpdate === 'tool_call_update')?.status).toBe('completed');
  }, 60_000);

  it('a picture from Unreal asks every time: no "Allow for this session", and never offered "Always allow" (his call, 20 Nov)', async () => {
    const before = permissionAsks.length;
    updates.length = 0;
    // Unreal labels this capture read-only; it asks anyway.
    await send('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'snapzebra: a picture of the level' }] });
    expect(permissionAsks).toHaveLength(before + 1);
    const options = (permissionAsks[before].options as Array<{ optionId: string }>);
    expect(options.map((o) => o.optionId)).toEqual(['allow', 'deny']);
    expect(updates.find((u) => u.sessionUpdate === 'tool_call_update')?.status).toBe('completed');
    // Even answering "for this session" (were Unreal to send it), the next picture asks again.
    permissionAnswer = 'allow_session';
    await send('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'snapzebra again' }] });
    permissionAnswer = 'allow';
    await send('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'snapzebra once more' }] });
    expect(permissionAsks).toHaveLength(before + 3);
    const asked = JSON.parse(readFileSync(join(home, '.ava', 'mcp.json'), 'utf8')).mcpServers.unreal.asked as string[];
    expect(asked.some((a) => /capture/i.test(a))).toBe(false);
  }, 60_000);

  it('Code · Talk looks but changes nothing: a change is refused, without asking', async () => {
    const r = await send('session/set_config_option', { sessionId, configId: 'mode', value: 'talk' });
    expect((r.result as Record<string, any>).configOptions.find((o: { id: string }) => o.id === 'mode').currentValue).toBe('talk');
    updates.length = 0;
    await send('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'spawn one more' }] });
    const told = requests.filter((q) => q.stream).flatMap((q) => q.messages).filter((m) => m.role === 'tool').map((m) => textOf(m.content)).pop();
    // Refused before it runs (core sends no tool line for a refused call): no prompt, nothing done.
    expect(permissionAsks).toHaveLength(6);
    expect(updates.some((u) => u.sessionUpdate === 'tool_call_update' && u.status === 'completed')).toBe(false);
    expect(told).toContain('the Talk switch is on');
    const last = requests.filter((q) => q.stream).pop()!;
    expect(JSON.stringify(last.messages)).toContain('[Work Mode: Talk]');
  }, 60_000);

  it('a fleet he built answers in the panel, its Coordinator on the conversation', async () => {
    await send('session/set_config_option', { sessionId, configId: 'model', value: 'fleet:fleet-mine' });
    updates.length = 0;
    const r = await send('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'hi there' }] });
    expect((r.result as { stopReason: string }).stopReason).toBe('end_turn');
    expect(textSaid()).toContain('Hello.');
    await send('session/set_config_option', { sessionId, configId: 'model', value: 'generic:fake' });
  }, 60_000);

  describe('picking up the VS Code / IDE chat (his call, 13 Dec: automatic)', () => {
    let dawn = '';
    const systemOfLast = () => textOf(requests.filter((q) => q.stream).pop()!.messages[0].content);

    it('a new chat on an Unreal project says which chat it picked up, and she has its summary', async () => {
      const r = await send('session/new', { cwd: join(home, 'DawnGame'), mcpServers: [{ name: 'unreal-mcp', type: 'http', url: unrealUrl, headers: [] }] });
      dawn = (r.result as { sessionId: string }).sessionId;
      updates.length = 0;
      await send('session/prompt', { sessionId: dawn, prompt: [{ type: 'text', text: 'hi there' }, { type: 'text', text: UNREAL_NOTES }] });
      expect(textSaid()).toContain('Picking up from your chat "Door class"');
      expect(textSaid()).toContain('say "start fresh"');
      expect(textSaid()).toContain('Hello.');
      expect(systemOfLast()).toContain('Picked up from VS Code / the Ava IDE');
      expect(systemOfLast()).toContain('HANDOFF-SUMMARY');
      // The summary was asked for once, from the chat itself.
      const asked = requests.filter((q) => !q.stream && textOf(q.messages?.[0]?.content).includes('You hand a piece of work over'));
      expect(asked).toHaveLength(1);
      expect(textOf(asked[0].messages[1].content)).toContain('ADoorActor');
      // Kept beside the chat, so a restart keeps it.
      const panel = JSON.parse(readFileSync(join(home, '.ava', 'unreal-panel', `${dawn}.json`), 'utf8'));
      expect(panel.handoff.title).toBe('Door class');
    }, 60_000);

    it('"start fresh" sets it aside: said in the panel, no model run, and gone from her prompt', async () => {
      const before = requests.length;
      updates.length = 0;
      await send('session/prompt', { sessionId: dawn, prompt: [{ type: 'text', text: 'Start fresh.' }] });
      expect(textSaid()).toContain('set "Door class" aside');
      expect(requests.length).toBe(before);
      await send('session/prompt', { sessionId: dawn, prompt: [{ type: 'text', text: 'hi again' }] });
      expect(systemOfLast()).not.toContain('HANDOFF-SUMMARY');
      const panel = JSON.parse(readFileSync(join(home, '.ava', 'unreal-panel', `${dawn}.json`), 'utf8'));
      expect(panel.handoff).toBeUndefined();
    }, 60_000);

    it('a project that isn\'t Unreal picks nothing up', () => {
      // The chats above ran on UnrealTestProject (no .uproject): no line, no summary asked.
      const first = requests.find((q) => q.stream)!;
      expect(textOf(first.messages[0].content)).not.toContain('Picked up from VS Code');
    });
  });

  it('never writes anything but protocol on standard output', () => {
    expect(notJson).toEqual([]);
  });
});
