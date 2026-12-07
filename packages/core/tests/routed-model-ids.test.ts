import { describe, it, expect } from 'vitest';
import { ALL_MODELS, routedModelIds } from '../src/providers/catalog.js';
import { MODEL_API_NAMES } from '../src/providers/request-shaping/model-ids.js';

/**
 * routedModelIds (7 Dec 2026) tells anything comparing the market against our
 * list (the hub PA's model watch) which ids we accept and send on. A route
 * that lands on a model we don't list would tell her a model is covered when
 * it is not.
 */
describe('routedModelIds', () => {
  const all = Object.values(ALL_MODELS).flat();
  const listed = new Set(all.map(m => m.id));
  const offered = new Set(all.filter(m => !m.hiddenFromPicker && !m.disabled).map(m => m.id));
  const routes = routedModelIds();

  it('every route lands on a model we list, and no model we offer is called routed', () => {
    for (const [from, to] of Object.entries(routes)) {
      expect(listed.has(to), `${from} → ${to}`).toBe(true);
      expect(offered.has(from), `${from} is routed AND offered`).toBe(false);
      expect(from.endsWith('-platform')).toBe(false);
    }
  });

  it('carries his routing calls', () => {
    expect(routes['deepseek-v4-pro']).toBe('deepseek-flash');
    expect(routes['qwen3.8-max']).toBe('qwen4-max');
    expect(routes['kimi-k2.6']).toBe('kimi-k3.1-pro');
    expect(routes['hy3']).toBe('hy4');
  });

  it('drops nothing that rolls forward to a listed model', () => {
    for (const [from, to] of Object.entries(MODEL_API_NAMES)) {
      if (!from.endsWith('-platform') && !offered.has(from) && listed.has(to)) expect(routes[from], from).toBe(to);
    }
  });
});
