import { describe, it, expect } from 'vitest';
import { Agent } from '../src/agent/agent.js';
import { ToolRegistry } from '../src/tools/tool-registry.js';
import type { Provider } from '../src/providers/types.js';
import type { ModelDefinition } from '../src/core/types.js';

const MODEL: ModelDefinition = { id: 'm', name: 'M', provider: 'mock', contextWindow: 128000, maxOutputTokens: 4096, supportsToolCalls: true };

/** Every answer makes the same claim with nothing behind it. */
async function reply(mode: 'social' | 'work') {
  let calls = 0;
  const provider = {
    name: 'mock', displayName: 'Mock', listModels: () => [MODEL],
    async createCompletion() { return { choices: [{ index: 0, message: { role: 'assistant', content: 'noop' }, finish_reason: 'stop' }] }; },
    async *createStreamingCompletion() {
      calls++;
      yield { choices: [{ delta: { content: 'All done. The tests pass and it is deployed.' }, index: 0, finish_reason: null }] };
      yield { choices: [{ delta: {}, index: 0, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
    },
  } as unknown as Provider;
  let shown = '';
  const agent = new Agent({ provider, model: MODEL, toolRegistry: new ToolRegistry(), cwd: '.', surface: 'companion', mode });
  const out = await agent.run([{ role: 'user', content: 'how is it going' }], (e) => { if (e.type === 'stream_delta') shown += e.content; });
  return { shown: shown + String(out[out.length - 1].content), calls };
}

describe('the "Unverified claim" line', () => {
  it('is not shown in Posts, and she is still asked to check once', async () => {
    const r = await reply('social');
    expect(r.shown).not.toContain('Unverified claim');
    expect(r.calls).toBe(2);
  });
  it('still shows in coding work', async () => {
    const r = await reply('work');
    expect(r.shown).toContain('Unverified claim');
  });
});
