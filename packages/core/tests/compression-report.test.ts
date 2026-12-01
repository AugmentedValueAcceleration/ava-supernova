// Every compression attempt says what happened (1 Dec 2026, plan
// 2026-12-01-compression, step 0). For weeks a failed compression left no
// trace in either app's log, so "it compresses after every message" could not
// be traced: the reason went to a console nobody keeps.
import { describe, it, expect, afterEach } from 'vitest';
import { Agent } from '../src/agent/agent.js';
import type { AgentEvent } from '../src/agent/agent.js';
import type { Provider, ChatCompletionRequest } from '../src/providers/types.js';
import type { ModelDefinition, Message } from '../src/core/types.js';
import { ToolRegistry } from '../src/tools/tool-registry.js';
import { describeCompressionReport, type CompressionReport } from '../src/agent/compression-report.js';
import { logger, setLogSink } from '../src/core/logger.js';

const MODEL: ModelDefinition = {
  id: 'test-model', name: 'Test', provider: 'mock',
  contextWindow: 1_000_000, maxOutputTokens: 4096, supportsToolCalls: true,
};

function provider(fail?: string): Provider {
  return {
    name: 'mock', displayName: 'Mock', listModels: () => [MODEL],
    async createCompletion(_req: ChatCompletionRequest) {
      if (fail) throw new Error(fail);
      return { choices: [{ index: 0, message: { role: 'assistant', content: 'CURRENT_TASK: y\nLAST_STEP: x\nNEXT_STEP: z\nBLOCKERS: none\nSUMMARY:\n- ok' }, finish_reason: 'stop' as const }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
    },
    async *createStreamingCompletion() { yield { choices: [{ delta: {}, index: 0, finish_reason: 'stop' }] }; },
  } as unknown as Provider;
}

const convo = (n: number, chars = 300): Message[] => [
  { role: 'system', content: 'SYS' },
  ...Array.from({ length: n }, (_, i) => ({ role: (i % 2 ? 'assistant' : 'user') as 'user' | 'assistant', content: `${i} ${'x'.repeat(chars)}` })),
];

async function reportsOf(agent: Agent, run: (on: (e: AgentEvent) => void) => Promise<unknown>): Promise<CompressionReport[]> {
  const out: CompressionReport[] = [];
  await run((e) => { if (e.type === 'context_compression_report') out.push(e.report); });
  return out;
}

afterEach(() => setLogSink(null));

describe('a compression report for every attempt', () => {
  it('a successful between-turn compaction: source, model, window, numbers', async () => {
    const agent = new Agent({ provider: provider(), model: MODEL, toolRegistry: new ToolRegistry(), cwd: '.', surface: 'cli' });
    const [r] = await reportsOf(agent, (on) => agent.compact(convo(30), on));
    expect(r).toMatchObject({ source: 'between', model: 'test-model', window: 1_000_000, threshold: 400_000, ok: true, summarised: 22, chunks: 1, messages: 31 });
    expect(r.tokensAfter).toBeLessThan(r.tokensBefore);
    expect(describeCompressionReport(r)).toMatch(/^Compression \(between\) on test-model \[window 1000K, threshold 400K\]: OK — 31 messages/);
  });

  it('a failed one says why, and names the largest message', async () => {
    const agent = new Agent({ provider: provider('413 request too large'), model: MODEL, toolRegistry: new ToolRegistry(), cwd: '.', surface: 'cli' });
    const msgs = convo(30);
    msgs[5] = { role: 'tool', tool_call_id: 't', content: 'y'.repeat(300_000) } as Message;
    const [r] = await reportsOf(agent, (on) => agent.compact(msgs, on));
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('the summary call failed: 413 request too large');
    expect(r.largestMessage).toBeGreaterThanOrEqual(100_000);
    expect(describeCompressionReport(r)).toMatch(/FAILED — 31 messages, ~\d+K tokens, largest message ~100K; the summary call failed: 413 request too large/);
  });

  it('nothing to summarise is reported too, not silently skipped', async () => {
    const agent = new Agent({ provider: provider(), model: MODEL, toolRegistry: new ToolRegistry(), cwd: '.', surface: 'cli' });
    const [r] = await reportsOf(agent, (on) => agent.manualCompress(convo(4), on));
    expect(r).toMatchObject({ source: 'manual', ok: false });
    expect(r.reason).toMatch(/nothing to summarise/);
  });
});

describe('a host can keep core\'s warnings', () => {
  it('warn and error reach the sink; info and debug do not', () => {
    const seen: string[] = [];
    setLogSink((level, message) => seen.push(`${level}:${message}`));
    logger.info('quiet');
    logger.warn('[agent] compression FAILED (x)', new Error('why'));
    logger.error('broken');
    expect(seen).toEqual(['warn:[agent] compression FAILED (x) why', 'error:broken']);
  });

  it('a sink that throws never breaks core', () => {
    setLogSink(() => { throw new Error('host log is down'); });
    expect(() => logger.warn('still fine')).not.toThrow();
  });
});

// Step 1 (1 Dec 2026): a failed compression waits instead of retrying on the
// very next message — 22 failed attempts in a row one night.
import { Conversation } from '../src/agent/conversation.js';

describe('a failed compaction waits before trying again', () => {
  it('the conversation waits for a tenth more, or five more turns, and says the first failure once', () => {
    const c = new Conversation();
    c.addUserMessage('a');
    expect(c.mayTryCompaction(500_000)).toBe(true);
    expect(c.compactionFailed(500_000)).toBe(true);   // the first: tell him
    expect(c.mayTryCompaction(520_000)).toBe(false);  // barely grown
    expect(c.mayTryCompaction(550_000)).toBe(true);   // a tenth more
    for (let i = 0; i < 4; i++) c.addUserMessage('more');
    expect(c.mayTryCompaction(500_000)).toBe(false);
    c.addUserMessage('fifth');
    expect(c.mayTryCompaction(500_000)).toBe(true);   // five turns on
    expect(c.compactionFailed(500_000)).toBe(false);  // not told twice
  });

  it('a success clears the wait', () => {
    const c = new Conversation();
    c.setMessages([{ role: 'system', content: 's' }, ...Array.from({ length: 10 }, (_, i) => ({ role: 'user' as const, content: String(i) }))]);
    c.compactionFailed(500_000);
    c.applyCompaction({ middle: [{ role: 'user', content: 'summary' }], systemNote: '', keptFromContext: 5 });
    expect(c.mayTryCompaction(500_001)).toBe(true);
  });

  it('the agent\'s own safety net does not retry a failed summary until the context grows', async () => {
    const calls: number[] = [];
    const failing = provider('413 request too large');
    const orig = failing.createCompletion.bind(failing);
    (failing as { createCompletion: unknown }).createCompletion = async (r: ChatCompletionRequest) => { calls.push(1); return orig(r); };
    const agent = new Agent({ provider: failing, model: MODEL, toolRegistry: new ToolRegistry(), cwd: '.', surface: 'cli' });
    await agent.compressContext(convo(30), () => {});
    expect(calls).toHaveLength(1);
    expect((agent as unknown as { compressionBackoffTokens: number | null }).compressionBackoffTokens).toBeGreaterThan(0);
  });
});
