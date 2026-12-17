/**
 * The main chat's Talk switch counts mid-task (17 Dec 2026). It used to be read
 * only as a turn began: flip it while she worked and she folded the message in
 * and carried on editing. Now she finishes the step she is on and stops there,
 * in a fleet too, where one turn can start a Builder per task.
 */
import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Agent } from '../src/agent/agent.js';
import { AutoCoordinator } from '../src/auto/auto-coordinator.js';
import { TaskExecutor } from '../src/auto/task-executor.js';
import { ProviderRegistry } from '../src/providers/provider-registry.js';
import { TaskManager } from '../src/tasks/task-manager.js';
import { ToolRegistry } from '../src/tools/tool-registry.js';
import type { Provider, ChatCompletionRequest } from '../src/providers/types.js';
import type { ModelDefinition } from '../src/core/types.js';

const MODEL: ModelDefinition = { id: 'qwen3.5-flash', name: 'Test', provider: 'mock-platform', contextWindow: 128000, maxOutputTokens: 4096, supportsToolCalls: true };
type Reply = { content?: string; edit?: string };

/** Answers from a list; `edit` asks to change something (a commit stands in: real edits have checks of their own). */
function provider(replies: Reply[], seen: ChatCompletionRequest[]): Provider {
  let i = 0;
  return {
    name: 'mock-platform', displayName: 'Mock', listModels: () => [MODEL],
    async createCompletion() {
      return { choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' as const }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
    },
    async *createStreamingCompletion(req: ChatCompletionRequest) {
      seen.push(JSON.parse(JSON.stringify(req)));
      const r = replies[Math.min(i++, replies.length - 1)];
      if (r.content) yield { choices: [{ delta: { content: r.content }, index: 0, finish_reason: null }] };
      if (r.edit) yield { choices: [{ delta: { tool_calls: [{ index: 0, id: `c${i}`, function: { name: 'git_commit', arguments: JSON.stringify({ file: r.edit }) } }] }, index: 0, finish_reason: null }] };
      yield { choices: [{ delta: {}, index: 0, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } };
    },
  } as unknown as Provider;
}

function registry(onEdit: (file: string) => void): { reg: ToolRegistry; edits: string[] } {
  const edits: string[] = [];
  const reg = new ToolRegistry();
  reg.register({
    name: 'git_commit', description: 'commit', schema: { name: 'git_commit', description: 'commit', parameters: { type: 'object', properties: { file: { type: 'string' } } } } as any,
    riskLevel: 'safe', requiresConfirmation: false,
    execute: async (args) => { edits.push(String(args.file)); onEdit(String(args.file)); return { output: 'edited', success: true }; },
  });
  return { reg, edits };
}

describe('one agent', () => {
  it('stops editing at the next step when the message came with Talk on', async () => {
    const seen: ChatCompletionRequest[] = [];
    let agent: Agent;
    const { reg, edits } = registry(() => agent.inject('why that file?', true));
    agent = new Agent({ provider: provider([{ edit: 'a.ts' }, { edit: 'b.ts' }, { content: 'Because…' }], seen), model: MODEL, toolRegistry: reg, cwd: '.', surface: 'cli' });
    await agent.run([{ role: 'user', content: '[Work Mode] tidy this up' }], () => {});
    expect(edits).toEqual(['a.ts']);
    expect((seen[1].tools ?? []).map((t) => t.function.name)).not.toContain('git_commit');
    expect(JSON.stringify(seen[1].messages)).toContain('now on Talk');
  });

  it('a message that says nothing about the switch changes nothing', async () => {
    let agent: Agent;
    const { reg, edits } = registry((f) => { if (f === 'a.ts') agent.inject('and b.ts please'); });
    agent = new Agent({ provider: provider([{ edit: 'a.ts' }, { edit: 'b.ts' }, { content: 'Done.' }], []), model: MODEL, toolRegistry: reg, cwd: '.', surface: 'cli' });
    await agent.run([{ role: 'user', content: '[Work Mode] tidy this up' }], () => {});
    expect(edits).toEqual(['a.ts', 'b.ts']);
  });
});

describe('a fleet', () => {
  it('a message reaches the running agent, and the next turn starts clean', async () => {
    let fleet: AutoCoordinator;
    const { reg, edits } = registry((f) => { if (f === 'a.ts') fleet.inject('hang on, why?', true); });
    const p = provider([{ edit: 'a.ts' }, { edit: 'b.ts' }, { content: 'Because…' }, { edit: 'c.ts' }, { content: 'Done.' }], []);
    const providers = new ProviderRegistry();
    providers.registerCustom('mock-platform', p);
    fleet = new AutoCoordinator({
      coordinatorProvider: p, coordinatorModel: MODEL, providerRegistry: providers, toolRegistry: reg, cwd: '.', systemPrompt: 'You are Ava.', sharedState: {},
    } as any);
    await fleet.run([{ role: 'user', content: '[Work Mode] hi' }] as any, () => {});
    expect(edits).toEqual(['a.ts']);
    fleet.setTalkSwitch(null);
    await fleet.run([{ role: 'user', content: '[Work Mode] hi' }] as any, () => {});
    expect(edits).toEqual(['a.ts', 'c.ts']);
  });

  it('a list of tasks pauses: the one she was on goes back, and no new one starts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ava-talk-'));
    const tasks = new TaskManager({ globalDir: dir });
    for (const n of ['1', '2', '3']) tasks.addSessionTask({ id: n, title: `Task ${n}`, status: 'todo' });
    let held = false;
    let running: Agent | null = null;
    const { reg, edits } = registry((f) => { if (f === '2a') { held = true; running!.inject('is this the right way?', true); } });
    const started: string[] = [];
    const out = await new TaskExecutor({
      provider: provider([{ edit: '1' }, { content: 'Did one.' }, { edit: '2a' }, { edit: '2b' }, { content: 'Here is where it stands.' }, { edit: '3' }], []),
      model: MODEL, toolRegistry: reg, taskManager: tasks, cwd: dir, sharedState: {},
      onActiveAgentChange: (a) => { running = a; }, isOnHold: () => held,
    }).executeAll('', (e) => { if (e.type === 'task_start') started.push(e.taskId); });
    expect(edits).toEqual(['1', '2a']);
    expect(started).toEqual(['1', '2']);
    expect(tasks.getSessionTasks().map((t) => t.status)).toEqual(['done', 'todo', 'todo']);
    expect(out.completed).toBe(1);
    expect(out.summary).toMatch(/Paused — you switched to Talk\. 1 of 3/);
  });
});
