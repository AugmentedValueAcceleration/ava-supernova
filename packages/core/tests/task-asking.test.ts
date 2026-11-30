// Asking before adding a task, the same in every mode (30 Nov 2026, his call:
// "say i mention something to ava thats a task for a certain day she should
// ask if i want it as a task").
//
// Before: rule 14 said task_suggest (a tap-to-add card), while Chat mode's own
// list left task_suggest out and told her to ask in plain text and create with
// task_manage. Teach mode had no task tool at all. So whether she asked
// depended on which mode she was in.

import { describe, it, expect } from 'vitest';
import {
  getChatModePrefix,
  getPlanModePrefix,
  getWorkModePrefix,
  getSecurityModePrefix,
  getWriteModePrefix,
  getTeachModePrefix,
  getBrainstormModePrefix,
  buildSystemPrompt,
} from '../src/agent/system-prompt.js';
import { MODE_ALLOWED_TOOLS } from '../src/agent/agent.js';

const MODES: Array<[string, (t: string) => string]> = [
  ['chat', getChatModePrefix],
  ['plan', getPlanModePrefix],
  ['work', getWorkModePrefix],
  ['security', getSecurityModePrefix],
  ['write', getWriteModePrefix],
  ['teach', getTeachModePrefix],
  ['brainstorm', getBrainstormModePrefix],
];

describe('every main-chat mode can offer a task card, and is told it can', () => {
  for (const [mode, prefix] of MODES) {
    it(mode, () => {
      expect(MODE_ALLOWED_TOOLS[mode]?.has('task_suggest')).toBe(true);
      expect(prefix('x')).toMatch(/\btask_suggest\b/);
    });
  }
});

describe('Chat mode no longer asks in plain text and creates with task_manage', () => {
  const chat = getChatModePrefix('x');
  it('offers the card for something noticed', () => {
    expect(chat).toMatch(/Offer it with task_suggest/);
    expect(chat).not.toMatch(/Offer to capture with task_manage/);
  });
  it('still adds straight away when they say "add X"', () => {
    expect(chat).toMatch(/explicitly ask to capture something.*task_manage/);
  });
});

describe('the day they mention is the task\'s day, and none is invented', () => {
  const base = buildSystemPrompt({ cwd: '/tmp/x' } as never);
  it('says so once, for every mode', () => {
    expect(base).toMatch(/A day they mention is the task's day/);
    expect(base).toMatch(/No day mentioned means no due date — never invent one/);
  });
});
