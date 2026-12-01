// Compression cannot fail on one huge message (1 Dec 2026, plan
// 2026-12-01-compression, step 2). An Unreal viewport capture came back as
// 5,159,225 characters of PNG inside JSON; the summariser chunks by whole
// message, so every compression attempt failed on it from then on.
import { describe, it, expect } from 'vitest';
import { shrinkForSummary, SUMMARY_MESSAGE_MAX_CHARS } from '../src/agent/summary-input.js';
import { Agent } from '../src/agent/agent.js';
import type { Provider, ChatCompletionRequest } from '../src/providers/types.js';
import type { ModelDefinition, Message } from '../src/core/types.js';
import { ToolRegistry } from '../src/tools/tool-registry.js';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAACD4AAATGCAYAAADEjPZm' + 'A'.repeat(5_159_000);
const UNREAL = `<tool_output tool="mcp_unreal_call_tool" trust="untrusted"> {"returnValue":{"image":{"mimeType":"image/png","data":"${PNG}"},"width":2110}}</tool_output>`;

describe('shrinkForSummary', () => {
  it('takes the picture bytes out of an Unreal capture and keeps what it says', () => {
    const out = shrinkForSummary(UNREAL);
    expect(out.length).toBeLessThan(500);
    expect(out).toContain('"mimeType":"image/png"');
    expect(out).toMatch(/\[binary data, \d+ characters, left out\]/);
    expect(out).toContain('"width":2110');
  });

  it('takes out data: URLs', () => {
    expect(shrinkForSummary(`see data:image/png;base64,${'Q'.repeat(5000)} here`)).toMatch(/^see \[image data, \d+ characters, left out\] here$/);
  });

  it('cuts a huge ordinary output to the cap, start and end kept', () => {
    const glob = Array.from({ length: 20_000 }, (_, i) => `Content/Animation/File_${i}.uasset`).join('\n');
    const out = shrinkForSummary(glob);
    expect(out.length).toBeLessThan(SUMMARY_MESSAGE_MAX_CHARS + 200);
    expect(out.startsWith('Content/Animation/File_0.uasset')).toBe(true);
    expect(out.endsWith('Content/Animation/File_19999.uasset')).toBe(true);
    expect(out).toMatch(/characters of this message left out of the summary/);
  });

  it('leaves ordinary text alone', () => {
    expect(shrinkForSummary('I placed the cube at 0,0,100.')).toBe('I placed the cube at 0,0,100.');
  });
});

describe('a conversation holding the capture compresses', () => {
  it('one summary call, well inside a chunk, and the boundary is kept', async () => {
    const prompts: number[] = [];
    const MODEL: ModelDefinition = { id: 'deepseek-flash', name: 'T', provider: 'mock', contextWindow: 1_000_000, maxOutputTokens: 4096, supportsToolCalls: true };
    const provider = {
      name: 'mock', displayName: 'Mock', listModels: () => [MODEL],
      async createCompletion(req: ChatCompletionRequest) {
        const text = req.messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('');
        prompts.push(text.length);
        if (text.length > 1_000_000) throw new Error('400 request too large');
        return { choices: [{ index: 0, message: { role: 'assistant', content: 'CURRENT_TASK: y\nLAST_STEP: x\nNEXT_STEP: z\nBLOCKERS: none\nSUMMARY:\n- ok' }, finish_reason: 'stop' as const }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
      },
      async *createStreamingCompletion() { yield { choices: [{ delta: {}, index: 0, finish_reason: 'stop' }] }; },
    } as unknown as Provider;
    const agent = new Agent({ provider, model: MODEL, toolRegistry: new ToolRegistry(), cwd: '.', surface: 'cli' });
    const msgs: Message[] = [{ role: 'system', content: 'SYS' }];
    for (let i = 0; i < 30; i++) msgs.push({ role: i % 2 ? 'assistant' : 'user', content: `turn ${i}` });
    msgs.splice(5, 0, { role: 'tool', tool_call_id: 'cap', content: UNREAL } as Message);
    const { compaction } = await agent.compact(msgs, () => {});
    expect(compaction).not.toBeNull();
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toBeLessThan(20_000);
  });
});
