// A saved chat back into a live Conversation, one way for every app (1 Dec
// 2026, plan 2026-12-01-compression, step 6). The IDE rebuilt a reopened chat
// from the words on screen: tool results and the compression point were lost.
import { describe, it, expect } from 'vitest';
import { conversationFromRecord, isInternalPrimer } from '../src/history/restore.js';
import type { ConversationRecord } from '../src/history/storage.js';
import type { Message } from '../src/core/types.js';

const msgs: Message[] = [
  { role: 'system', content: 'OLD SYSTEM' },
  { role: 'user', content: '[Memory Brief]\nstale' },
  { role: 'user', content: 'place a cube' },
  { role: 'assistant', content: '', tool_calls: [{ id: 't1', type: 'function', function: { name: 'mcp_unreal_call_tool', arguments: '{}' } }] } as Message,
  { role: 'tool', tool_call_id: 't1', content: 'cube placed at 0,0,100' } as Message,
  { role: 'system', content: '[Memory Brief]\nstale again' },
  { role: 'assistant', content: 'Done.' },
  { role: 'user', content: 'now a light' },
];

const record: ConversationRecord = {
  id: 'chat-1', createdAt: '', updatedAt: '', title: 't', messages: msgs,
  compaction: { keptFrom: 6, middle: [{ role: 'user', content: 'summary of the start' }], systemNote: '\nNOTE' },
  times: [null, 1, 2, 3, 4, 5, 6, 7],
};

describe('conversationFromRecord', () => {
  const c = conversationFromRecord(record, 'NEW SYSTEM');

  it('keeps the id, so later saves go to the same file', () => {
    expect(c.id).toBe('chat-1');
  });

  it('keeps tool calls and results; drops stale primers; refreshes the system prompt', () => {
    const m = c.getMessages();
    expect(m.map((x) => x.role)).toEqual(['system', 'user', 'assistant', 'tool', 'assistant', 'user']);
    expect(m[0].content).toBe('NEW SYSTEM');
    expect(m[3].content).toBe('cube placed at 0,0,100');
  });

  it('keeps the compression point, moved past the two primers removed before it', () => {
    expect(c.getCompaction()?.keptFrom).toBe(4);
    const view = c.getContextMessages();
    expect(view[0].content).toBe('NEW SYSTEM\nNOTE');
    expect(view[1].content).toBe('summary of the start');
    expect(view.slice(2).map((x) => x.content)).toEqual(['Done.', 'now a light']);
  });

  it('keeps when each message was said', () => {
    expect(c.getMessageTimes()).toEqual([null, 2, 3, 4, 6, 7]);
  });

  it('without a new system prompt the saved one stays', () => {
    expect(conversationFromRecord(record).getMessages()[0].content).toBe('OLD SYSTEM');
  });

  it('knows a primer by its marker, whatever the role', () => {
    expect(isInternalPrimer({ role: 'user', content: '  [Project Brain] x' })).toBe(true);
    expect(isInternalPrimer({ role: 'user', content: 'the [Memory Brief] said' })).toBe(false);
  });
});
