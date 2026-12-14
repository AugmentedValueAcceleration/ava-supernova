import { describe, expect, it } from 'vitest';
import { lmStudioOffAt, lmStudioServerOff } from '../src/providers/local/servers.js';

describe('LM Studio open, server off', () => {
  it('is never "off" when its port answered', async () => {
    expect(await lmStudioServerOff([{ baseUrl: 'http://localhost:1234/v1', name: 'LM Studio', models: ['m'] }])).toBe(false);
  });
  it('only LM Studio’s port can be blamed on LM Studio', async () => {
    expect(await lmStudioOffAt('http://localhost:11434/v1')).toBe(false);
    expect(await lmStudioOffAt('not a url')).toBe(false);
  });
});
