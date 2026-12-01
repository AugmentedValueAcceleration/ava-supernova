// The context bar counts what is actually sent (1 Dec 2026, plan
// 2026-12-01-compression, step 5).
import { describe, it, expect } from 'vitest';
import { PNG } from 'pngjs';
import { estimateImageTokens, imageSize } from '../src/agent/image-tokens.js';
import { Agent, type AgentEvent } from '../src/agent/agent.js';
import type { Provider } from '../src/providers/types.js';
import type { ModelDefinition, Message } from '../src/core/types.js';
import { ToolRegistry } from '../src/tools/tool-registry.js';

const png = (w: number, h: number) => `data:image/png;base64,${PNG.sync.write(new PNG({ width: w, height: h })).toString('base64')}`;
const jpeg = (w: number, h: number) => {
  // SOI, an APP0 segment, then SOF0 carrying height and width.
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, ...Buffer.alloc(14)]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, ...Buffer.alloc(9)]);
  return `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof]).toString('base64')}`;
};

describe('a picture is counted by its size', () => {
  it('reads PNG and JPEG sizes', () => {
    expect(imageSize(Buffer.from(png(1024, 577).split(',')[1], 'base64'))).toEqual({ width: 1024, height: 577 });
    expect(imageSize(Buffer.from(jpeg(800, 600).split(',')[1], 'base64'))).toEqual({ width: 800, height: 600 });
  });

  it('a 1024×577 screenshot is ~750 tokens, not 85', () => {
    expect(estimateImageTokens(png(1024, 577))).toBe(754);
    expect(estimateImageTokens(jpeg(800, 600))).toBe(613);
  });

  it('tiny pictures, huge ones and unreadable ones stay sensible', () => {
    expect(estimateImageTokens(png(16, 16))).toBe(85);
    expect(estimateImageTokens(png(4000, 3000))).toBe(1600);
    expect(estimateImageTokens('https://example.com/a.png')).toBe(800);
    expect(estimateImageTokens('data:image/png;base64,AAAA')).toBe(800);
  });
});

function agentOn(model: ModelDefinition, provider = 'mock') {
  const p = { name: provider, displayName: provider, listModels: () => [model] } as unknown as Provider;
  return new Agent({ provider: p, model, toolRegistry: new ToolRegistry(), cwd: '.', surface: 'cli' });
}
const M = (id: string): ModelDefinition => ({ id, name: id, provider: 'mock', contextWindow: 1_000_000, maxOutputTokens: 4096, supportsToolCalls: true });

describe('reasoning is counted where it is sent back', () => {
  const thinking = 'r'.repeat(30_000);
  const toolTurn = { role: 'assistant', content: '', reasoning_content: thinking, tool_calls: [{ id: 't', type: 'function', function: { name: 'glob', arguments: '{}' } }] } as unknown as Message;
  const plainTurn = { role: 'assistant', content: 'done', reasoning_content: thinking } as unknown as Message;

  it('DeepSeek, on a tool-calling turn: counted', () => {
    const a = agentOn(M('deepseek-flash'), 'deepseek');
    expect(a.estimateTokenCount([toolTurn])).toBeGreaterThan(10_000);
  });
  it('a plain turn, or another provider: not sent, not counted', () => {
    expect(agentOn(M('deepseek-flash'), 'deepseek').estimateTokenCount([plainTurn])).toBeLessThan(100);
    expect(agentOn(M('qwen3.7-plus'), 'qwen').estimateTokenCount([toolTurn])).toBeLessThan(100);
  });
});

describe('after a reply, the bar shows the provider\'s own number', () => {
  it('prompt + reply, marked as measured', async () => {
    const model = M('m');
    const provider = {
      name: 'mock', displayName: 'Mock', listModels: () => [model],
      async *createStreamingCompletion() {
        yield { choices: [{ index: 0, delta: { role: 'assistant', content: 'hi' }, finish_reason: null }] };
        yield { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 123_456, completion_tokens: 544, total_tokens: 124_000 } };
      },
      async createCompletion() { throw new Error('not used'); },
    } as unknown as Provider;
    const agent = new Agent({ provider, model, toolRegistry: new ToolRegistry(), cwd: '.', surface: 'cli' });
    const bars: Array<{ used: number; measured?: boolean }> = [];
    await agent.run([{ role: 'system', content: 'S' }, { role: 'user', content: 'hello' }], (e: AgentEvent) => {
      if (e.type === 'context_usage') bars.push(e.context);
    });
    const last = bars[bars.length - 1];
    expect(last).toMatchObject({ used: 124_000, measured: true, limit: 1_000_000, percent: 12 });
  });
});
