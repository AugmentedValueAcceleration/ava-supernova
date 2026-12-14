import { describe, it, expect } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { recordFeedback, sharedFeedback, shareableModelName, type FeedbackEntry } from '../src/memory/feedback.js';

const entry = (over: Partial<FeedbackEntry> = {}): FeedbackEntry => ({
  messageId: 'm1', rating: 'down', reason: 'wrong', note: 'made up a function', model: 'qwen-3.7-plus',
  mode: 'code', timestamp: '2026-12-14T06:00:00.000Z', conversationId: 'c1', ...over,
});

describe('a rating on one of Ava\'s replies', () => {
  it('a local model loaded from a file leaves by its name only, never its folder', () => {
    expect(shareableModelName('C:\\Users\\sam\\models\\qwen3-8b.gguf')).toBe('qwen3-8b.gguf');
    expect(shareableModelName('/home/sam/models/qwen3-8b.gguf')).toBe('qwen3-8b.gguf');
    expect(shareableModelName('~/models/x.gguf')).toBe('x.gguf');
    expect(shareableModelName('llama3.1:8b')).toBe('llama3.1:8b');
    expect(shareableModelName('lmstudio-community/Qwen3-8B-GGUF')).toBe('lmstudio-community/Qwen3-8B-GGUF');
    expect(shareableModelName('fleet-1a2b3c4d')).toBe('fleet-1a2b3c4d');
    expect(shareableModelName(null)).toBeNull();
  });

  it('what is shared is exactly the listed fields', () => {
    const out = sharedFeedback(entry({ model: 'C:\\Users\\sam\\m\\a.gguf' }), 'dev1');
    expect(Object.keys(out).sort()).toEqual(['conversationId', 'deviceId', 'messageId', 'mode', 'model', 'note', 'rating', 'reason', 'timestamp']);
    expect(out.model).toBe('a.gguf');
  });

  it('is kept on this computer and learned from', async () => {
    const home = await mkdtemp(join(tmpdir(), 'ava-feedback-'));
    try {
      await recordFeedback(home, entry());
      await recordFeedback(home, entry({ messageId: 'm2', rating: 'up', reason: null, note: null }));
      const kept = JSON.parse(await readFile(join(home, 'feedback.json'), 'utf-8'));
      expect(kept.map((e: FeedbackEntry) => e.messageId)).toEqual(['m1', 'm2']);
      expect(kept[0].model).toBe('qwen-3.7-plus');
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
