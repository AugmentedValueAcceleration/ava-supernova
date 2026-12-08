// Local models, part 3 (plan 2026-12-08-local-models): below a 64K window Ava
// sends 14 core tools and short rules. Measured 8 Dec 2026 on a 40,960-token
// model: the first request went from 24,444 tokens to 3,765.
import { describe, it, expect } from 'vitest';
import { buildSystemPrompt, FULL_RULES } from '../src/agent/system-prompt.js';
import { isLeanWindow, LEAN_TOOLS, LEAN_RULES, LEAN_CONTEXT_THRESHOLD, toLeanSystemPrompt } from '../src/agent/lean.js';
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
