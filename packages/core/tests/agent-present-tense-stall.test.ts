/**
 * Present-tense promises are caught as stalls (19 Dec 2026).
 *
 * The Classroom asked three times for the Blender course. Each time Ava read
 * the library, searched the web, then closed on a promise and called nothing:
 *   "Library is clear — no Blender course in 74. Writing it now, two modules at a time."
 *   "... Writing Modules 1–2 now, with the full 13-lesson arc recorded as the plan."
 *   "Writing it. Modules 1–3 land now, the plan records the rest"
 * None of those START with "Let me" / "I'll", so the guard never fired. These
 * drive the real agent loop with those exact lines.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { Agent } from '../src/agent/agent.js';
import type { Provider, ChatCompletionRequest } from '../src/providers/types.js';
import type { ModelDefinition } from '../src/core/types.js';
import { ToolRegistry } from '../src/tools/tool-registry.js';
import { avaEvents } from '../src/dataset/emitter.js';
import type { AvaEvent } from '../src/dataset/events.js';

const TEST_MODEL: ModelDefinition = {
  id: 'test-model', name: 'Test', provider: 'mock',
  contextWindow: 128000, maxOutputTokens: 4096, supportsToolCalls: true,
};

type Reply = { content?: string; tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }> };

function mockProvider(responses: Reply[]): Provider & { calls: () => number } {
  let i = 0;
  return {
    name: 'mock',
    displayName: 'Mock',
    calls: () => i,
    listModels: () => [TEST_MODEL],
    async createCompletion() {
      return {
        choices: [{ index: 0, message: { role: 'assistant', content: 'noop' }, finish_reason: 'stop' as const }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      };
    },
    async *createStreamingCompletion(_req: ChatCompletionRequest) {
      const r = responses[i++] ?? responses[responses.length - 1];
      if (r.content) yield { choices: [{ delta: { content: r.content }, index: 0, finish_reason: null }] };
      for (const [j, tc] of (r.tool_calls ?? []).entries()) {
        yield { choices: [{ delta: { tool_calls: [{ index: j, id: tc.id, function: tc.function }] }, index: 0, finish_reason: null }] };
      }
      yield { choices: [{ delta: {}, index: 0, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 } };
    },
  };
}

const search = { id: 's1', function: { name: 'find_course', arguments: '{}' } };
const write = { id: 'w1', function: { name: 'write_course', arguments: '{}' } };

async function run(closing: string, before: Reply[] = [{ tool_calls: [search] }], writeWorks = true): Promise<{ stalled: boolean; nudges: string[]; final: string }> {
  const registry = new ToolRegistry();
  for (const name of ['find_course', 'write_course']) {
    const ok = name !== 'write_course' || writeWorks;
    registry.register({
      name, description: name, schema: { type: 'object', properties: {}, required: [] },
      riskLevel: 'safe', requiresConfirmation: false,
      execute: async () => (ok ? { output: 'ok', success: true } : { output: 'modules arrived cut off. Nothing was saved.', success: false }),
    });
  }
  const captured: AvaEvent[] = [];
  avaEvents.clearAllHandlers();
  avaEvents.onAll((e) => captured.push(e));
  const provider = mockProvider([...before, { content: closing }, { content: closing }]);
  const agent = new Agent({ provider, model: TEST_MODEL, toolRegistry: registry, cwd: '.', surface: 'cli', mode: 'classroom' });
  const out = await agent.run([{ role: 'user', content: 'write the course' }], () => {});
  await new Promise((r) => setTimeout(r, 0));
  const nudges = out.filter((m) => m.role === 'user' && typeof m.content === 'string' && m.content.startsWith('[')).map((m) => m.content as string);
  const last = [...out].reverse().find((m) => m.role === 'assistant');
  return { stalled: captured.some((e) => e.event_type === 'continuation_stall_detected'), nudges, final: String(last?.content ?? '') };
}
const stalled = async (closing: string, before?: Reply[]) => (await run(closing, before)).stalled;

describe('present-tense promises are stalls', () => {
  beforeEach(() => avaEvents.clearAllHandlers());

  it('catches her three real closes', async () => {
    expect(await stalled('Library is clear — no Blender course in 74. Writing it now, two modules at a time.')).toBe(true);
    expect(await stalled('Library is clear — no Blender course among the 74. Version facts are grounded (5.2 LTS is the maintained release). Writing Modules 1–2 now, with the full 13-lesson arc recorded as the plan.')).toBe(true);
    expect(await stalled('Writing it. Modules 1–3 land now, the plan records the rest')).toBe(true);
  });

  it('catches "writing it" with no write call, even without a "now"', async () => {
    expect(await stalled('Library is clear. Writing it, two modules at a time.')).toBe(true);
  });

  it('lets an offer close the turn: a question is not a promise', async () => {
    expect(await stalled('The seed is full, so nothing was changed. Want me to write the course now?')).toBe(false);
  });

  it('lets a finished report close the turn', async () => {
    expect(await stalled('Modules 1–2 are in as a draft, with the rest recorded as the plan.', [{ tool_calls: [write] }])).toBe(false);
    expect(await stalled('Nothing to change — the seed already answers all four.')).toBe(false);
  });

  it('catches her 19 Dec closes that promised with no "now"', async () => {
    expect(await stalled('Facts are grounded (units and the Measure tool, image references). Landing a real three-module course plus the full plan.')).toBe(true);
    expect(await stalled("Library's clean of it and the seed needs nothing. Building — first call lands three real modules plus the plan for the rest.")).toBe(true);
  });

  it('does not end the turn on a failed write, and never says Done over it', async () => {
    const r = await run('Here is the plan for the course.', [{ tool_calls: [write] }], false);
    expect(r.stalled).toBe(true);
    expect(r.nudges.some((n) => n.includes('write_course call FAILED'))).toBe(true);
    expect(r.final).not.toBe('Done.');
    expect(r.final).not.toContain('[Agent stalled');
  });

  it('a plain answer with no tools is never read as a promise', async () => {
    expect(await stalled('Building a mug starts with a cylinder. Making the handle is a separate object.', [])).toBe(false);
  });

  it('a "writing it" after a real write is not an unkept promise', async () => {
    expect(await stalled('Done. Writing it took two calls, both landed.', [{ tool_calls: [write] }])).toBe(false);
  });
});
