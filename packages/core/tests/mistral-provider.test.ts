/**
 * Mistral's wire quirks, each measured against the live API on 18 Dec 2026:
 *  - `enable_thinking` is a 422 on every model ("Extra inputs are not
 *    permitted"); thinking-off maps to each model's lightest reasoning_effort.
 *  - Mistral 5 Flash/Nano always reason, and any temperature but 1.0 is a 400.
 *  - Reasoning models return `content` as thinking + text BLOCKS.
 *  - Small 4 / Large 3 are sent as their dated ids (the API rejects the names).
 */
import { describe, it, expect } from 'vitest';
import { MistralProvider } from '../src/providers/mistral/index.js';
import { KimiProvider } from '../src/providers/kimi/index.js';
import { DeepSeekProvider } from '../src/providers/deepseek/index.js';
import { MISTRAL_MODELS } from '../src/providers/mistral/models.js';

const mistral = new MistralProvider({ apiKey: 'sk-test' });
const shape = (p: unknown, req: Record<string, unknown>) =>
  (p as { transformRequest(r: unknown): Record<string, unknown> }).transformRequest({ messages: [], ...req });

describe('Mistral requests', () => {
  it('never sends enable_thinking', () => {
    for (const m of MISTRAL_MODELS) {
      for (const enable_thinking of [true, false]) {
        expect(shape(mistral, { model: m.id, enable_thinking })).not.toHaveProperty('enable_thinking');
      }
    }
  });

  it('maps thinking-off to the lightest effort each model accepts', () => {
    const effort = (model: string) => shape(mistral, { model, enable_thinking: false }).reasoning_effort;
    expect(effort('mistral-small-4')).toBe('none');
    expect(effort('mistral-medium-3.5')).toBe('none');
    expect(effort('mistral-large-4')).toBe('low');
    expect(effort('mistral-5-flash')).toBe('low');
    expect(effort('mistral-5-nano')).toBe('low');
    expect(effort('mistral-large-3')).toBeUndefined(); // takes no reasoning_effort at all
    expect(shape(mistral, { model: 'mistral-large-4' })).not.toHaveProperty('reasoning_effort');
  });

  it('gives a short reply room when the thinking cannot be turned off', () => {
    const limit = (model: string, over = {}) => shape(mistral, { model, max_tokens: 250, enable_thinking: false, ...over }).max_tokens;
    for (const m of ['mistral-large-4', 'mistral-5-flash', 'mistral-5-nano']) expect(limit(m)).toBe(3250);
    expect(limit('mistral-small-4')).toBe(250);
    expect(limit('mistral-large-4', { enable_thinking: undefined })).toBe(250);
    expect(limit('mistral-large-4', { max_tokens: undefined })).toBeUndefined();
  });

  it('drops temperature for Mistral 5 on every path, keeps it for the others', () => {
    for (const model of ['mistral-5-flash', 'mistral-5-nano']) {
      expect(shape(mistral, { model, temperature: 0.2 })).not.toHaveProperty('temperature');
      expect(shape(mistral, { model, temperature: 0, enable_thinking: false })).not.toHaveProperty('temperature');
    }
    expect(shape(mistral, { model: 'mistral-large-4', temperature: 0.2 }).temperature).toBe(0.2);
  });

  it('sends the ids the API accepts', () => {
    expect(shape(mistral, { model: 'mistral-small-4' }).model).toBe('mistral-small-2603');
    expect(shape(mistral, { model: 'mistral-large-3' }).model).toBe('mistral-large-2512');
    expect(shape(mistral, { model: 'mistral-5-flash' }).model).toBe('mistral-5-flash');
    expect(shape(mistral, { model: 'mistral-5-nano' }).model).toBe('mistral-5-nano');
  });
});

describe('fixed temperature, shared rule', () => {
  it('is not sent to a thinking model whose temperature is fixed', () => {
    expect(shape(new KimiProvider({ apiKey: 'k' }), { model: 'kimi-k3', temperature: 0.1 })).not.toHaveProperty('temperature');
  });
  it('is kept when the caller switched thinking off (the gates rely on 0)', () => {
    expect(shape(new DeepSeekProvider({ apiKey: 'k' }), { model: 'deepseek-flash', temperature: 0, enable_thinking: false }).temperature).toBe(0);
  });
});

describe('Mistral block content', () => {
  const blocks = [
    { type: 'thinking', thinking: [{ type: 'text', text: 'The user ' }, { type: 'text', text: 'wants OK.' }] },
    { type: 'text', text: 'OK' },
  ];

  it('flattens a reply into text + reasoning_content', () => {
    const r = (mistral as any).normalizeResponse({ choices: [{ message: { role: 'assistant', content: blocks } }] });
    expect(r.choices[0].message.content).toBe('OK');
    expect(r.choices[0].message.reasoning_content).toBe('The user wants OK.');
  });

  it('flattens a stream chunk, and leaves plain strings alone', () => {
    const thinking = (mistral as any).normalizeStreamChunk({ choices: [{ delta: { content: [blocks[0]] } }] });
    expect(thinking.choices[0].delta.content).toBe('');
    expect(thinking.choices[0].delta.reasoning_content).toBe('The user wants OK.');
    const plain = (mistral as any).normalizeStreamChunk({ choices: [{ delta: { content: 'hi' } }] });
    expect(plain.choices[0].delta).toEqual({ content: 'hi' });
  });
});
