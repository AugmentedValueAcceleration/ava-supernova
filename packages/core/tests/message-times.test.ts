// When each message was said, kept with the conversation (30 Nov 2026, his
// ask: chat timestamps carry the date, and a reopened chat shows its real
// times). Before, nothing was saved: the extension showed no time on a
// reopened chat, and the IDE stamped every old message "now".

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Conversation } from '../src/agent/conversation.js';
import { HistoryManager } from '../src/history/history-manager.js';
import { recordMessageTimes } from '../src/history/storage.js';

const T1 = new Date(2026, 10, 30, 15, 0).getTime();
const T2 = new Date(2026, 10, 30, 15, 5).getTime();

describe('a conversation times its messages', () => {
  afterEach(() => vi.useRealTimers());

  it('stamps a message when it joins — added, appended, or appended through setMessages', () => {
    vi.useFakeTimers();
    const c = new Conversation();
    c.setSystemPrompt('sys');
    vi.setSystemTime(T1);
    c.addUserMessage('hello');
    vi.setSystemTime(T2);
    c.appendMessages([{ role: 'assistant', content: 'hi' }]);
    const copy = c.getMessages();
    copy.push({ role: 'user', content: 'again' });
    c.setMessages(copy); // the append-in-disguise path
    expect(c.getMessageTimes()).toEqual([null, T1, T2, T2]);
  });

  it('leaves a full replace untimed — the loader gives saved times back', () => {
    const c = new Conversation();
    const loaded = [{ role: 'user' as const, content: 'from disk' }];
    c.setMessages(loaded);
    expect(c.getMessageTimes()).toEqual([null]);
    c.setMessageTime(loaded[0], T1);
    expect(c.getMessageTimes()).toEqual([T1]);
  });

  it('never puts the time on the message itself — what goes to the model is unchanged', () => {
    const c = new Conversation();
    c.addUserMessage('hello');
    expect(Object.keys(c.getContextMessages()[0]).sort()).toEqual(['content', 'role']);
  });
});

describe('the times are saved with the transcript and come back', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ava-times-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('round-trips, by message, even when a loader drops some', async () => {
    vi.useFakeTimers();
    const hm = new HistoryManager(undefined, dir);
    await hm.init();
    const c = new Conversation();
    c.setSystemPrompt('sys');
    vi.setSystemTime(T1);
    c.addUserMessage('[Memory Brief] internal');
    vi.setSystemTime(T2);
    c.addUserMessage('the real question');
    c.appendMessages([{ role: 'assistant', content: 'the answer' }]);
    vi.useRealTimers();
    await hm.saveConversation(c);

    const record = (await hm.resumeConversation(c.id))!;
    expect(record.times).toEqual([null, T1, T2, T2]);
    const times = recordMessageTimes(record);
    const kept = record.messages.filter(m => !String(m.content).startsWith('[Memory Brief]'));
    expect(kept.map(m => times.get(m) ?? null)).toEqual([null, T2, T2]);
  });

  it('an older record with no times reads as no times, not as now', () => {
    const record = { messages: [{ role: 'user' as const, content: 'old' }] };
    expect(recordMessageTimes(record).size).toBe(0);
  });
});
