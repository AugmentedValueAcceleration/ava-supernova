// Local models, part 3 (plan 2026-12-08-local-models): below a 64K window Ava
// sends 14 core tools and short rules. Measured 8 Dec 2026 on a 40,960-token
// model: the first request went from 24,444 tokens to 3,765.
import { describe, it, expect } from 'vitest';
import { buildSystemPrompt, FULL_RULES } from '../src/agent/system-prompt.js';
import { isLeanWindow, keepInLean, LEAN_ROOM_MODES, LEAN_ROOM_TOOLS, LEAN_TOOLS, LEAN_RULES, LEAN_CONTEXT_THRESHOLD, toLeanSystemPrompt } from '../src/agent/lean.js';
import { modeAllowedTools } from '../src/agent/agent.js';
import { ToolRegistry } from '../src/tools/tool-registry.js';

describe('the lean switch', () => {
  it('is decided by the window: under 64K lean, 64K and over full, unknown full', () => {
    expect(LEAN_CONTEXT_THRESHOLD).toBe(65_536);
    expect(isLeanWindow(40_960)).toBe(true);
    expect(isLeanWindow(32_000)).toBe(true);
    expect(isLeanWindow(65_536)).toBe(false);
    expect(isLeanWindow(131_072)).toBe(false);
    expect(isLeanWindow(undefined)).toBe(false);
  });

  it('keeps 14 tools, every one of them a real registered tool', () => {
    expect(LEAN_TOOLS.size).toBe(14);
    const reg = new ToolRegistry();
    reg.registerBuiltins();
    const names = new Set(reg.getSchemas().map((s) => s.function.name));
    for (const t of LEAN_TOOLS) expect(names.has(t), t).toBe(true);
  });
});

describe('a lean Ava in the rooms (his question, 9 Dec)', () => {
  it('keeps every tool of a room or desk, so a small model can still save a plan', () => {
    for (const mode of LEAN_ROOM_MODES) {
      const allowed = modeAllowedTools(mode);
      expect(allowed, mode).not.toBeNull();
      for (const t of allowed!) expect(keepInLean(t, mode), `${mode}: ${t}`).toBe(true);
    }
    expect(keepInLean('health_plan_create', 'health')).toBe(true);
    expect(keepInLean('design_generate_image', 'design')).toBe(true);
    expect(keepInLean('brainstorm_session', 'brainstorm')).toBe(true);
  });

  it('keeps the hand-offs into the rooms and the Learning room tools, each a real tool of its mode', () => {
    const offered = new Set([...(modeAllowedTools('work') ?? []), ...(modeAllowedTools('chat') ?? []), ...(modeAllowedTools('teach') ?? [])]);
    for (const t of LEAN_ROOM_TOOLS) expect(offered.has(t), t).toBe(true);
    expect(keepInLean('open_health_room', 'chat')).toBe(true);
    expect(keepInLean('learning_create', 'teach')).toBe(true);
  });

  it('still trims everything else outside the rooms', () => {
    expect(keepInLean('git_commit', 'work')).toBe(false);
    expect(keepInLean('browser', 'teach')).toBe(false);
    expect(keepInLean('read', 'work')).toBe(true);
  });
});

describe('the lean system prompt', () => {
  const full = buildSystemPrompt({ cwd: '/p', platform: 'win32', shell: 'bash', language: 'auto', desktopMode: true });

  it('swaps the full rules for the short ones and keeps the rest', () => {
    expect(full).toContain(FULL_RULES);
    const lean = toLeanSystemPrompt(full);
    expect(lean).not.toContain(FULL_RULES);
    expect(lean).toContain(LEAN_RULES);
    expect(lean).toContain('Working directory: /p');
    expect(lean.length).toBeLessThan(full.length / 3);
  });

  it('names no tool the lean set lacks, and drops desktop mode and the 80+ tools promise', () => {
    const lean = toLeanSystemPrompt(full);
    expect(lean).not.toContain('detect_language');
    expect(lean).not.toContain('DESKTOP MODE');
    expect(lean).not.toContain('80+ tools');
    expect(lean).not.toMatch(/You have \d+ tools/);
  });

  it('leaves a prompt it did not build alone', () => {
    expect(toLeanSystemPrompt('You are a summarizer.')).toBe('You are a summarizer.');
  });
});

// Part 4: a model without tools gets plain chat. Measured 8 Dec 2026: with
// rules that still said "call the tool", gemma3 printed made-up calls; with
// these it said it could not and asked for the file to be pasted.
import { CHAT_RULES, toNoToolsSystemPrompt } from '../src/agent/lean.js';

describe('the system prompt for a model without tools', () => {
  const full = buildSystemPrompt({ cwd: '/p', platform: 'win32', shell: 'bash', language: 'auto', desktopMode: true });

  it('swaps either set of rules for the chat rules, and says there are no tools', () => {
    for (const p of [full, toLeanSystemPrompt(full)]) {
      const chat = toNoToolsSystemPrompt(p);
      expect(chat).toContain(CHAT_RULES);
      expect(chat).not.toContain(FULL_RULES);
      expect(chat).not.toContain(LEAN_RULES);
      expect(chat).toContain('You have no tools in this chat');
      expect(chat).toContain('Working directory: /p');
    }
  });

  it('asks for no tool anywhere', () => {
    const chat = toNoToolsSystemPrompt(full);
    for (const name of ['ask_user', 'detect_language', 'todo_write', 'memory_recall', 'DESKTOP MODE', '80+ tools']) expect(chat, name).not.toContain(name);
  });

  it('adds the chat rules to a prompt it did not build', () => {
    expect(toNoToolsSystemPrompt('You are helpful.')).toBe(`You are helpful.\n\n${CHAT_RULES}`);
  });
});
