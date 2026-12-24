/**
 * The Talk switch in the Learning room (Talk | Learn) and the Health room
 * (Talk | Plan), 24 Dec 2026: "the ability to stop and talk to ava". She
 * answers; no lesson, course or plan is opened, marked, made or changed.
 *
 * And the note a host adds to a message (the reply language, the open document)
 * must never hide the room: it sat in front of the tag, so in any language but
 * English the extension ran with no mode at all.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  Agent, HEALTH_TALK_TOOLS, LEARN_TALK_TOOLS, detectModeFromMessages, modeAllowedTools, modeCanEditFiles, readOnlyModeToolCeiling, toolPassesModeGate,
} from '../src/agent/agent.js';
import { MODE_TAGS, modeForTaggedText, withNoteAfterTag } from '../src/agent/mode-tags.js';
import { getHealthRoomPrefix, getPlanModePrefix, getTeachModePrefix, getWorkTalkPrefix } from '../src/agent/system-prompt.js';
import { classifyTask } from '../src/auto/task-classifier.js';
import { AutoCoordinator } from '../src/auto/auto-coordinator.js';
import { ProviderRegistry } from '../src/providers/provider-registry.js';
import { deriveConversationSurface } from '../src/history/conversation-title.js';
import { stripModePrefix } from '../src/memory/ambient-capture.js';
import { ToolRegistry } from '../src/tools/tool-registry.js';
import type { Provider, ChatCompletionRequest } from '../src/providers/types.js';
import type { ModelDefinition, Message } from '../src/core/types.js';

const ROOMS = [
  { room: 'teach', stays: LEARN_TALK_TOOLS, back: 'Learn', off: ['learning_create', 'learning_teach', 'write', 'edit', 'bash', 'library_rename', 'open_design_studio', 'switch_mode'] },
  { room: 'health', stays: HEALTH_TALK_TOOLS, back: 'Plan', off: ['health_plan_create', 'health_plan_update', 'health_plan_update_day', 'health_plan_delete', 'switch_mode'] },
] as const;

describe.each(ROOMS)('$room with Talk on', ({ room, stays, off }) => {
  const mode = `${room}:talking`;
  const allowed = new Set(readOnlyModeToolCeiling(mode)!);

  it('every tool of the room is sorted into stays or off', () => {
    const unsorted = [...modeAllowedTools(room)!].filter((t) => !stays.has(t) && !(off as readonly string[]).includes(t));
    expect(unsorted, `decide whether these only look (stays) or change something (off): ${unsorted.join(', ')}`).toEqual([]);
    for (const t of stays) expect(modeAllowedTools(room)!.has(t), t).toBe(true);
  });

  it('nothing else registered gets through, nor a tool nobody has sorted', () => {
    const reg = new ToolRegistry();
    reg.registerBuiltins();
    for (const n of reg.getSchemas().map((s) => s.function.name)) {
      if (toolPassesModeGate(n, allowed, mode)) expect(stays.has(n) || ['self_inspect', 'conversation_recall', 'profile_lookup'].includes(n), n).toBe(true);
    }
    for (const n of [...off, 'a_brand_new_tool', 'blender_live_get_objects_summary']) expect(toolPassesModeGate(n, allowed, mode), n).toBe(false);
    expect(modeCanEditFiles(mode)).toBe(false);
  });

  it('with the switch the other way the room is as it was', () => {
    const on = new Set(modeAllowedTools(room)!);
    for (const n of off) expect(toolPassesModeGate(n, on, room), n).toBe(true);
  });
});

describe('the prompt', () => {
  const teach = getTeachModePrefix('why is it la mesa?', 'COURSES HERE', true);
  const health = getHealthRoomPrefix('is oat milk ok?', 'PROFILE HERE', 'PLANS HERE', 'LOG HERE', true);

  it('has its own tag, and gives back the person\'s own words', () => {
    expect(modeForTaggedText(teach)).toBe('teach:talking');
    expect(modeForTaggedText(health)).toBe('health:talking');
    expect(stripModePrefix(teach)).toBe('why is it la mesa?');
    expect(stripModePrefix(health)).toBe('is oat milk ok?');
    expect(deriveConversationSurface([{ role: 'user', content: health }] as Message[])).toBe('health');
  });
  it('says so after everything else, and only with the switch on', () => {
    expect(teach.indexOf('## The Talk switch is ON')).toBeGreaterThan(teach.indexOf('COURSES HERE'));
    expect(health.indexOf('## The Talk switch is ON')).toBeGreaterThan(health.indexOf('LOG HERE'));
    expect(health).toContain('PROFILE HERE');
    expect(getTeachModePrefix('x', 'y')).not.toContain('Talk switch');
    expect(getHealthRoomPrefix('x', 'y')).not.toContain('Talk switch');
  });
  it('is taught by the teaching model either way', () => {
    expect(classifyTask(teach, 'teach:talking', 0).category).toBe('teach');
  });
});

describe('a host\'s note never hides the mode', () => {
  const note = '[Language] Reply to the user in Spanish — every word.';
  it('is found for every tag there is', () => {
    for (const m of MODE_TAGS) for (const tag of [m.tag, ...(m.legacyTags ?? [])]) {
      const said = withNoteAfterTag(`${tag} You are Ava.\n\nhola`, note);
      expect(detectModeFromMessages([{ role: 'user', content: said }] as Message[]), tag).toBe(m.mode);
      expect(said).toContain(note);
    }
  });
  it('Plan stays read-only and Talk stays Talk', () => {
    const modeOf = (p: string) => modeForTaggedText(withNoteAfterTag(p, note));
    expect(modeCanEditFiles(modeOf(getPlanModePrefix('hola')))).toBe(false);
    expect(modeOf(getWorkTalkPrefix('hola'))).toBe('work:talking');
    expect(modeOf(getHealthRoomPrefix('hola', undefined, undefined, undefined, true))).toBe('health:talking');
    expect(stripModePrefix(withNoteAfterTag(getHealthRoomPrefix('hola'), note))).toBe('hola');
  });
  it('a message with no tag still gets the note, and no note changes nothing', () => {
    expect(withNoteAfterTag('hola', note)).toBe(`${note}\n\nhola`);
    expect(withNoteAfterTag('[Plan Mode] x', '')).toBe('[Plan Mode] x');
  });
  it('a chat saved the old way round shows the person\'s words, not the briefing', () => {
    expect(stripModePrefix(`${note}\n\n${getHealthRoomPrefix('hola')}`)).toBe('hola');
  });
  it('both apps go through it', () => {
    const src = (p: string) => readFileSync(join(__dirname, '../..', p), 'utf8');
    expect(src('extension/src/webview/AvaViewProvider.ts')).toMatch(/return withNoteAfterTag\(text, `\[Language\]/);
    const ide = src('ide/sidecar/index.mjs');
    expect(ide.match(/core\.withNoteAfterTag\(effectiveContent, openDocPrefix\)/g)).toHaveLength(2);
  });
});

// ── the turn itself ──────────────────────────────────────────────────────────

const MODEL: ModelDefinition = { id: 'qwen3.5-flash', name: 'Test', provider: 'mock-platform', contextWindow: 128000, maxOutputTokens: 4096, supportsToolCalls: true };
type Reply = { content?: string; tool?: string };

function setup(replies: Reply[], tools: readonly string[], onRun: (name: string) => void = () => {}) {
  const seen: ChatCompletionRequest[] = [];
  const ran: string[] = [];
  let i = 0;
  const provider = {
    name: 'mock-platform', displayName: 'Mock', listModels: () => [MODEL],
    async createCompletion() {
      return { choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' as const }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
    },
    async *createStreamingCompletion(req: ChatCompletionRequest) {
      seen.push(JSON.parse(JSON.stringify(req)));
      const r = replies[Math.min(i++, replies.length - 1)];
      if (r.content) yield { choices: [{ delta: { content: r.content }, index: 0, finish_reason: null }] };
      if (r.tool) yield { choices: [{ delta: { tool_calls: [{ index: 0, id: `c${i}`, function: { name: r.tool, arguments: '{}' } }] }, index: 0, finish_reason: null }] };
      yield { choices: [{ delta: {}, index: 0, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } };
    },
  } as unknown as Provider;
  const reg = new ToolRegistry();
  for (const name of tools) reg.register({
    name, description: name, schema: { name, description: name, parameters: { type: 'object', properties: {}, required: [] } } as any,
    riskLevel: 'safe', requiresConfirmation: false,
    execute: async () => { ran.push(name); onRun(name); return { output: `${name} ran`, success: true }; },
  });
  return { provider, reg, seen, ran };
}

describe.each([
  { room: 'teach', change: 'learning_teach', look: 'learning_progress', tag: '[Teach Mode', back: 'Learn' },
  { room: 'health', change: 'health_plan_create', look: 'health_plan_list', tag: '[Health Room', back: 'Plan' },
])('a turn in $room', ({ change, look, tag, back }) => {
  it('refuses the change even when she tries it, and says which way to flip', async () => {
    const s = setup([{ tool: change }, { tool: look }, { content: 'Here is why.' }], [change, look]);
    const agent = new Agent({ provider: s.provider, model: MODEL, toolRegistry: s.reg, cwd: '.', surface: 'cli' });
    await agent.run([{ role: 'user', content: `${tag}: Talk] why?` }], () => {});
    expect(s.ran).toEqual([look]);
    expect((s.seen[0].tools ?? []).map((t) => t.function.name)).not.toContain(change);
    expect(JSON.stringify(s.seen[1].messages)).toContain(`flip the switch to ${back}`);
  });

  it('flipped to Talk while she works, she stops before the next change', async () => {
    let agent: Agent;
    const s = setup([{ tool: change }, { tool: change }, { content: 'Because…' }], [change, look], () => agent.inject('wait, why?', true));
    agent = new Agent({ provider: s.provider, model: MODEL, toolRegistry: s.reg, cwd: '.', surface: 'cli' });
    await agent.run([{ role: 'user', content: `${tag}] go on` }], () => {});
    expect(s.ran).toEqual([change]);
    expect(JSON.stringify(s.seen[1].messages)).toContain(`flip it back to ${back}`);
  });

  it('in a fleet it is one answer, with no team and nothing changed', async () => {
    const s = setup([{ tool: change }, { content: 'Here is why.' }], [change, look]);
    const providers = new ProviderRegistry();
    providers.registerCustom('mock-platform', s.provider);
    const fleet = new AutoCoordinator({
      coordinatorProvider: s.provider, coordinatorModel: MODEL, providerRegistry: providers, toolRegistry: s.reg, cwd: '.', systemPrompt: 'You are Ava.', sharedState: {},
    } as any);
    await fleet.run([{ role: 'user', content: `${tag}: Talk] do a full deep audit and plan this again, why?` }] as any, () => {});
    expect(s.ran).toEqual([]);
    expect(s.seen).toHaveLength(2);
  });
});
