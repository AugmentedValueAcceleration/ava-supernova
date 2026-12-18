/**
 * The Creative Studio's Talk switch (17 Dec 2026): she looks, researches and
 * puts briefs on the card; nothing is made, changed, saved or installed.
 *
 * Unlike Code's, the studio's Talk is a list of what STAYS, so a tool added
 * later is off until someone decides otherwise. It also holds mid-build: a
 * message sent while she works carries where the switch stands.
 */
import { describe, it, expect } from 'vitest';
import {
  Agent, DESIGN_TALK_ACTIONS, DESIGN_TALK_TOOLS, modeAllowedTools, modeCanEditFiles, readOnlyModeToolCeiling, toolPassesModeGate,
} from '../src/agent/agent.js';
import { modeForTaggedText } from '../src/agent/mode-tags.js';
import { getDesignStudioPrefix } from '../src/agent/system-prompt.js';
import { classifyTask } from '../src/auto/task-classifier.js';
import { deriveConversationSurface } from '../src/history/conversation-title.js';
import { stripModePrefix } from '../src/memory/ambient-capture.js';
import { ToolRegistry } from '../src/tools/tool-registry.js';
import { blenderLiveOwnTools } from '../src/tools/blender/live-tools.js';
import type { Provider, ChatCompletionRequest } from '../src/providers/types.js';
import type { ModelDefinition, Message } from '../src/core/types.js';

const TALK = 'design:talking';
const allowed = new Set(readOnlyModeToolCeiling(TALK)!);
const passes = (name: string, args?: Record<string, unknown>) => toolPassesModeGate(name, allowed, TALK, args);

/** Every studio tool that makes, changes, saves, installs or spends. */
const OFF = [
  'design_build_model', 'design_stand_in', 'design_get_skeleton', 'design_duplicate_model', 'design_restore_model', 'design_model_options',
  'design_build_image', 'design_duplicate_image', 'design_restore_image', 'design_show_options', 'design_mark_final',
  'design_generate_icon', 'design_generate_set', 'design_generate_image', 'design_generate_video', 'design_generate_voice',
  'design_generate_logo', 'design_explore_logos', 'design_save', 'design_save_to_kit', 'design_install_font',
  'design_live_open_model', 'design_live_step', 'design_live_save', 'design_live_setup', 'library_rename', 'switch_mode',
];

describe('which tools the studio keeps in Talk', () => {
  it('every studio tool is sorted into looks or changes', () => {
    const unsorted = [...modeAllowedTools('design')!].filter((t) => !DESIGN_TALK_TOOLS.has(t) && !OFF.includes(t));
    expect(unsorted, `decide whether these only look (DESIGN_TALK_TOOLS) or change something (OFF here): ${unsorted.join(', ')}`).toEqual([]);
    for (const t of DESIGN_TALK_TOOLS) expect(modeAllowedTools('design')!.has(t), t).toBe(true);
  });

  it('nothing registered that could make or change something gets through', () => {
    const reg = new ToolRegistry();
    reg.registerBuiltins();
    for (const t of blenderLiveOwnTools()) reg.register(t);
    const through = reg.getSchemas().map((s) => s.function.name).filter((n) => passes(n));
    for (const n of through) expect(DESIGN_TALK_TOOLS.has(n) || ['self_inspect', 'conversation_recall', 'profile_lookup'].includes(n), n).toBe(true);
    for (const n of OFF) expect(passes(n), n).toBe(false);
  });

  it('a brief, a kit and a pack plan can still go on the card', () => {
    for (const n of ['design_propose_model_brief', 'design_propose_image_brief', 'design_propose_kit']) expect(passes(n), n).toBe(true);
    expect(passes('design_folder', { action: 'plan' })).toBe(true);
  });

  it('a tool that does both is let through only for looking', () => {
    for (const [tool, looks] of Object.entries(DESIGN_TALK_ACTIONS)) {
      const reg = new ToolRegistry();
      reg.registerBuiltins();
      const schema = reg.getSchemas().find((s) => s.function.name === tool)!;
      const actions = (schema.function.parameters as any).properties.action.enum as string[];
      for (const a of actions) expect(passes(tool, { action: a }), `${tool} ${a}`).toBe(looks.has(a));
      for (const a of looks) expect(actions).toContain(a);
    }
    expect(passes('design_brand_kit', { action: 'delete' })).toBe(false);
    expect(passes('design_folder', { action: 'file' })).toBe(false);
  });

  it('in their open Blender she can read and look, not touch', () => {
    expect(passes('blender_live_get_objects_summary')).toBe(true);
    expect(passes('blender_live_search_manual_docs')).toBe(true);
    expect(passes('blender_live_jump_to_view3d_object_by_name')).toBe(true);
    expect(passes('blender_live_execute_blender_code')).toBe(false);
    expect(passes('blender_live_something_new')).toBe(false);
  });

  it('a tool nobody has sorted is off; Build is as it was', () => {
    expect(passes('design_brand_new_tool')).toBe(false);
    const build = new Set(modeAllowedTools('design')!);
    for (const n of [...OFF, 'blender_live_something_new']) expect(toolPassesModeGate(n, build, 'design'), n).toBe(true);
    expect(toolPassesModeGate('design_folder', build, 'design', { action: 'file' })).toBe(true);
  });
});

describe('the turn is still a studio turn', () => {
  const said = getDesignStudioPrefix('Should the lid be thicker?', undefined, 'model', undefined, null, true);
  it('has its own tag, room, routing and the person\'s own words', () => {
    expect(modeForTaggedText(said)).toBe(TALK);
    expect(modeForTaggedText(getDesignStudioPrefix('x', undefined, 'model'))).toBe('design');
    expect(deriveConversationSurface([{ role: 'user', content: said }] as Message[])).toBe('design');
    expect(classifyTask(said, false).category).toBe('design');
    expect(stripModePrefix(said)).toBe('Should the lid be thicker?');
    expect(modeCanEditFiles(TALK)).toBe(false);
  });
  it('is told so last, and only with the switch on', () => {
    expect(said.lastIndexOf('## The Talk switch is ON')).toBeGreaterThan(said.lastIndexOf('## Voice'));
    expect(getDesignStudioPrefix('x', undefined, 'model')).not.toContain('Talk switch');
  });
});

// ── mid-build ────────────────────────────────────────────────────────────────

const MODEL: ModelDefinition = { id: 'test-model', name: 'Test', provider: 'mock', contextWindow: 128000, maxOutputTokens: 4096, supportsToolCalls: true };
type Call = { id: string; function: { name: string; arguments: string } };
const call = (id: string, name: string): Call => ({ id, function: { name, arguments: '{}' } });

function run(responses: Array<{ content?: string; tool_calls?: Call[] }>, onBuild: (agent: Agent) => void, tag: string) {
  const seen: ChatCompletionRequest[] = [];
  const ran: string[] = [];
  let i = 0;
  const provider = {
    name: 'mock', displayName: 'Mock', listModels: () => [MODEL],
    async createCompletion() {
      return { choices: [{ index: 0, message: { role: 'assistant', content: 'noop' }, finish_reason: 'stop' as const }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
    },
    async *createStreamingCompletion(req: ChatCompletionRequest) {
      seen.push(JSON.parse(JSON.stringify(req)));
      const r = responses[i++] ?? responses[responses.length - 1];
      if (r.content) yield { choices: [{ delta: { content: r.content }, index: 0, finish_reason: null }] };
      for (const [j, tc] of (r.tool_calls ?? []).entries()) yield { choices: [{ delta: { tool_calls: [{ index: j, id: tc.id, function: tc.function }] }, index: 0, finish_reason: null }] };
      yield { choices: [{ delta: {}, index: 0, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } };
    },
  } as unknown as Provider;
  const reg = new ToolRegistry();
  let agent: Agent;
  for (const name of ['design_build_model', 'design_look_at_art']) {
    reg.register({
      name, description: name, schema: { name, description: name, parameters: { type: 'object', properties: {}, required: [] } } as any,
      riskLevel: 'safe', requiresConfirmation: false,
      execute: async () => { ran.push(name); if (ran.length === 1) onBuild(agent); return { output: `${name} ran`, success: true }; },
    });
  }
  agent = new Agent({ provider, model: MODEL, toolRegistry: reg, cwd: '.', surface: 'cli' });
  return { agent, seen, ran, go: () => agent.run([{ role: 'user', content: `${tag} go` }], () => {}) };
}
const offered = (r: ChatCompletionRequest) => (r.tools ?? []).map((t) => t.function.name);

describe('flipping the switch while she works', () => {
  it('Talk stops the next build, and tells her why', async () => {
    const t = run([
      { tool_calls: [call('a', 'design_build_model')] },
      { tool_calls: [call('b', 'design_build_model')] },
      { content: 'The crate is at step 3.' },
    ], (agent) => agent.inject('is the lid thick enough?', true), '[Design Studio]');
    await t.go();
    expect(t.ran).toEqual(['design_build_model']);
    expect(offered(t.seen[0])).toContain('design_build_model');
    expect(offered(t.seen[1])).not.toContain('design_build_model');
    expect(offered(t.seen[1])).toContain('design_look_at_art');
    expect(JSON.stringify(t.seen[1].messages)).toContain('now on Talk');
    expect(JSON.stringify(t.seen[2].messages)).toContain('Talk switch is on');
  });

  it('Build lets her carry on without a new message', async () => {
    const t = run([
      { tool_calls: [call('a', 'design_look_at_art')] },
      { tool_calls: [call('b', 'design_build_model')] },
      { content: 'Done.' },
    ], (agent) => agent.inject('yes, go ahead', false), '[Design Studio: Talk]');
    await t.go();
    expect(offered(t.seen[0])).not.toContain('design_build_model');
    expect(t.ran).toEqual(['design_look_at_art', 'design_build_model']);
    expect(JSON.stringify(t.seen[1].messages)).toContain('now on Build');
  });

  it('a switch from the last run says nothing about the next', async () => {
    const t = run([
      { tool_calls: [call('a', 'design_build_model')] },
      { content: 'Stopped there.' },
      { tool_calls: [call('c', 'design_build_model')] },
      { content: 'Built.' },
    ], (agent) => agent.inject('hang on a moment, thoughts?', true), '[Design Studio]');
    await t.go();
    t.agent.setTalkSwitch(null); // what both hosts do as a turn starts
    await t.go();
    expect(t.ran).toEqual(['design_build_model', 'design_build_model']);
  });
});
