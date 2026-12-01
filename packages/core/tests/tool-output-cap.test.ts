// No single tool result can flood the conversation (1 Dec 2026, plan
// 2026-12-01-compression, step 3). A 735,626-character glob and a 5 MB Unreal
// capture each sat whole in the chat and were re-sent on every turn.
import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { capToolOutput, TOOL_OUTPUT_MAX_CHARS, defaultToolOutputDir } from '../src/agent/tool-output-cap.js';
import { Agent } from '../src/agent/agent.js';
import type { Provider } from '../src/providers/types.js';
import type { ModelDefinition } from '../src/core/types.js';
import { ToolRegistry } from '../src/tools/tool-registry.js';

const glob = Array.from({ length: 30_000 }, (_, i) => `Content/Animation/File_${i}.uasset`).join('\n');

describe('capToolOutput', () => {
  it('leaves a normal result alone and saves nothing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cap-'));
    expect(capToolOutput('ok', 'glob', dir)).toEqual({ output: 'ok' });
  });

  it('keeps start and end, saves the full output, and says where and how to read it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cap-'));
    const { output, savedTo } = capToolOutput(glob, 'glob', dir);
    expect(output.length).toBeLessThan(TOOL_OUTPUT_MAX_CHARS + 600);
    expect(output.startsWith('Content/Animation/File_0.uasset')).toBe(true);
    expect(output.endsWith('Content/Animation/File_29999.uasset')).toBe(true);
    expect(savedTo).toBeDefined();
    expect(readFileSync(savedTo!, 'utf8')).toBe(glob);
    expect(output).toContain(`saved at "${savedTo}"`);
    expect(output).toMatch(/30,000 lines/);
    expect(output).toMatch(/file_read \(offset and limit\)/);
  });

  it('an MCP tool name with odd characters still makes a safe file name', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cap-'));
    const { savedTo } = capToolOutput(glob, 'mcp:unreal/call tool', dir);
    expect(savedTo!.endsWith('-mcp_unreal_call_tool.txt')).toBe(true);
  });

  it('a long file_read saves no copy: it points at a smaller range of the file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cap-'));
    const { output, savedTo } = capToolOutput(glob, 'file_read', dir, undefined, { file_path: 'big.txt' });
    expect(savedTo).toBeUndefined();
    expect(output).toMatch(/Read a smaller range of "big.txt" with offset and limit/);
  });

  it('tests never write to the real ~/.ava', () => {
    expect(defaultToolOutputDir().startsWith(tmpdir())).toBe(true);
  });
});

describe('the agent caps every tool result', () => {
  it('a huge result reaches the chat cut, with the full output saved', async () => {
    const MODEL: ModelDefinition = { id: 'm', name: 'M', provider: 'mock', contextWindow: 1_000_000, maxOutputTokens: 4096, supportsToolCalls: true };
    const provider = { name: 'mock', displayName: 'Mock', listModels: () => [MODEL] } as unknown as Provider;
    const registry = new ToolRegistry();
    registry.register({
      name: 'mcp_unreal_list', description: 'x', schema: { type: 'object', properties: {} }, riskLevel: 'safe',
      execute: async () => ({ success: true, output: glob }),
    } as never);
    const agent = new Agent({ provider, model: MODEL, toolRegistry: registry, cwd: '.', surface: 'cli' });
    agent.toolOutputDir = mkdtempSync(join(tmpdir(), 'cap-agent-'));
    const run = (agent as unknown as { executeToolWithCapture: (n: string, a: object, c: object) => Promise<{ output: string }> }).executeToolWithCapture.bind(agent);
    const r = await run('mcp_unreal_list', {}, { cwd: '.' });
    expect(r.output.length).toBeLessThan(TOOL_OUTPUT_MAX_CHARS + 2_000);
    const saved = r.output.match(/saved at "([^"]+)"/)?.[1];
    expect(saved && existsSync(saved)).toBe(true);
  });
});
