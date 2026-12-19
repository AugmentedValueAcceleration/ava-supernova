// Blender Live (Phase 2) against a stand-in for Blender Lab's MCP server with
// the real tool names. Plan: Decisions/plans/2026-11-16-blender-mcp.md.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { McpConnection } from '../src/mcp/connection.js';
import { BlenderLive, installedServer, versionAtLeast } from '../src/tools/blender/live.js';
import { blenderLiveTools, stepPy, DesignLiveStepTool, DesignLiveOpenModelTool } from '../src/tools/blender/live-tools.js';

const FAKE = join(__dirname, 'fixtures', 'fake-blender-mcp.mjs');
let dir: string;

function useFake(version = '5.3.0') {
  const live = BlenderLive.current();
  live.launch = (env) => McpConnection.open({
    id: 'blender_live', name: 'Blender',
    transport: { kind: 'program', command: process.execPath, args: [FAKE], env: { ...env, FAKE_BLENDER_VERSION: version } },
  });
  return live;
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ava-live-'));
  process.env.AVA_CREATIVE_DIR = join(dir, 'creative');
  process.env.AVA_BLENDER_MCP_DIR = join(dir, 'mcp', 'blender');
});
afterEach(async () => {
  const live = BlenderLive.current();
  await live.disconnect();
  live.launch = undefined;
  delete process.env.AVA_CREATIVE_DIR;
  delete process.env.AVA_BLENDER_MCP_DIR;
  await rm(dir, { recursive: true, force: true });
});

describe('versions', () => {
  it('compares Blender versions', () => {
    expect(versionAtLeast('5.3.0', '5.1.0')).toBe(true);
    expect(versionAtLeast('5.1.0', '5.1.0')).toBe(true);
    expect(versionAtLeast('5.0.4', '5.1.0')).toBe(false);
    expect(versionAtLeast('10.0', '5.1.0')).toBe(true);
  });
});

describe('finding the server bundle', () => {
  it('picks the newest unpacked bundle with Blender\'s manifest', async () => {
    for (const v of ['1.0.2', '1.0.3']) {
      await mkdir(join(dir, 'mcp', 'blender', v), { recursive: true });
      await writeFile(join(dir, 'mcp', 'blender', v, 'manifest.json'), JSON.stringify({ version: v, server: { type: 'uv' } }));
    }
    await mkdir(join(dir, 'mcp', 'blender', 'junk'), { recursive: true });
    expect((await installedServer())?.version).toBe('1.0.3');
  });

  it('is none when nothing is installed', async () => {
    expect(await installedServer()).toBeNull();
  });
});

describe('the connection', () => {
  it('connects and reports the open Blender', async () => {
    const live = useFake();
    const seen: string[] = [];
    live.onChange((s) => seen.push(s.state));
    const s = await live.connect();
    expect(s.state).toBe('ready');
    expect(s.blenderVersion).toBe('5.3.0');
    expect(s.message).toBe('Connected to Blender 5.3.0 · ready');
    expect(seen).toContain('ready');
  }, 20_000);

  it('says plainly when the open Blender is too old for Live', async () => {
    const s = await useFake('5.0.1').connect();
    expect(s.state).toBe('error');
    expect(s.message).toMatch(/needs 5\.1\.0 or newer/);
  }, 20_000);

  it('switching off goes back to headless', async () => {
    const live = useFake();
    await live.connect();
    expect((await live.disconnect()).state).toBe('off');
    expect(live.connection).toBeNull();
    expect(blenderLiveTools()).toEqual([]);
  }, 20_000);
});

describe('what Ava gets while Live is on', () => {
  it('our four tools plus Blender\'s — no background ones, raw code, image screenshots or render-to-path', async () => {
    await useFake().connect();
    const names = blenderLiveTools().map((t) => t.name);
    expect(names.slice(0, 4)).toEqual(['design_live_open_model', 'design_live_step', 'design_live_look', 'design_live_save']);
    expect(names).toContain('blender_live_get_objects_summary');
    expect(names.some((n) => n.endsWith('_for_cli'))).toBe(false);
    expect(names).not.toContain('blender_live_execute_blender_code');
    expect(names).not.toContain('blender_live_get_screenshot_of_area_as_image');
    expect(names.some((n) => n.startsWith('blender_live_render_'))).toBe(false);
  }, 20_000);

  it('reading and moving the view are free; a step asks', async () => {
    await useFake().connect();
    const byName = Object.fromEntries(blenderLiveTools().map((t) => [t.name, t]));
    expect(byName.blender_live_get_objects_summary.requiresConfirmation).toBe(false);
    expect(byName.blender_live_jump_to_view3d_object_by_name.requiresConfirmation).toBe(false);
    expect(byName.design_live_look.requiresConfirmation).toBe(false);
    expect(byName.design_live_step.requiresConfirmation).toBe(true);
  }, 20_000);
});

describe('the rules carry over from Headless', () => {
  it('no step without an open model', async () => {
    await useFake().connect();
    const r = await new DesignLiveStepTool().execute({ script: 'import bpy' }, { cwd: '.' });
    expect(r.output).toMatch(/Open one with design_live_open_model/);
  }, 20_000);

  it('no model opened without an agreed brief', async () => {
    await useFake().connect();
    const r = await new DesignLiveOpenModelTool().execute({ name: 'Worn Crate' }, { cwd: '.' });
    expect(r.success).toBe(false);
    expect(r.output).toMatch(/no brief yet/);
  }, 20_000);

  it('Live uses the same script check as Headless', async () => {
    const { checkBlenderScript } = await import('../src/tools/blender/build-model.js');
    expect(checkBlenderScript('import subprocess')).toMatch(/starts other programs/);
    expect(checkBlenderScript('import bpy\nbpy.ops.mesh.primitive_cube_add()')).toBeNull();
  });

  it('when Live is off, the tools say so instead of failing', async () => {
    const r = await new DesignLiveOpenModelTool().execute({ name: 'Worn Crate' }, { cwd: '.' });
    expect(r.success).toBe(false);
  });
});

describe('Live in the room (Phase 3)', () => {
  it('Live tools only reach Ava in the design room', async () => {
    const { toolPassesModeGate, MODE_ALLOWED_TOOLS } = await import('../src/agent/agent.js') as unknown as {
      toolPassesModeGate: (n: string, s: Set<string>) => boolean; MODE_ALLOWED_TOOLS: Record<string, Set<string>>;
    };
    for (const name of ['design_live_step', 'blender_live_get_objects_summary']) {
      expect(toolPassesModeGate(name, MODE_ALLOWED_TOOLS.design)).toBe(true);
      expect(toolPassesModeGate(name, MODE_ALLOWED_TOOLS.work)).toBe(false);
      expect(toolPassesModeGate(name, MODE_ALLOWED_TOOLS.chat)).toBe(false);
    }
  });

  it('switching Live puts the tools in and takes them out', async () => {
    const { ToolRegistry } = await import('../src/tools/tool-registry.js');
    const { syncBlenderLiveTools } = await import('../src/tools/blender/live-tools.js');
    const reg = new ToolRegistry();
    const live = useFake();
    await live.connect();
    expect(syncBlenderLiveTools(reg)).toBeGreaterThan(4);
    expect(reg.getTool('design_live_step')).toBeTruthy();
    await live.disconnect();
    expect(syncBlenderLiveTools(reg)).toBe(0);
    expect(reg.getTool('design_live_step')).toBeUndefined();
    expect(reg.getTool('blender_live_get_objects_summary')).toBeUndefined();
  }, 20_000);

  it('the room setting is remembered in config.json, beside other preferences', async () => {
    const { blenderLiveWanted, setBlenderLiveWanted } = await import('../src/tools/blender/live.js');
    process.env.AVA_CONFIG_PATH = join(dir, 'config.json');
    await writeFile(process.env.AVA_CONFIG_PATH, JSON.stringify({ preferences: { blenderPath: 'C:/b.exe' } }));
    expect(await blenderLiveWanted()).toBe(false);
    await setBlenderLiveWanted(true);
    expect(await blenderLiveWanted()).toBe(true);
    await setBlenderLiveWanted(false);
    expect(await blenderLiveWanted()).toBe(false);
    const { readFile } = await import('node:fs/promises');
    expect(JSON.parse(await readFile(process.env.AVA_CONFIG_PATH, 'utf-8')).preferences.blenderPath).toBe('C:/b.exe');
    delete process.env.AVA_CONFIG_PATH;
  });

  it('Headless won\'t build a model that is open Live', async () => {
    const live = useFake();
    await live.connect();
    const { DesignProposeModelBriefTool, agreeModelBrief, BRIEF_FIELDS } = await import('../src/tools/blender/model-brief.js');
    const fields = Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, `x ${k}`])); fields.measures = 'size 1 × 1 × 1 m; up to 1,000,000 triangles';
    await new DesignProposeModelBriefTool().execute({ name: 'Live Crate', ...fields, reasoning: 'r' }, { cwd: '.' });
    await agreeModelBrief('live-crate');
    live.openModel = { slug: 'live-crate', name: 'Live Crate', dir: '.', blend: 'x.blend' };
    const { DesignBuildModelTool } = await import('../src/tools/blender/build-model.js');
    const r = await new DesignBuildModelTool().execute({ name: 'Live Crate', script: 'import bpy' }, { cwd: '.' });
    expect(r.success).toBe(false);
    expect(r.output).toMatch(/open in their Blender through MCP/);
  }, 20_000);
});

describe('setup (Phase 4)', () => {
  it('the setup tools are design-room tools; checking runs freely, installing asks', async () => {
    const { toolPassesModeGate, MODE_ALLOWED_TOOLS } = await import('../src/agent/agent.js') as unknown as {
      toolPassesModeGate: (n: string, s: Set<string>) => boolean; MODE_ALLOWED_TOOLS: Record<string, Set<string>>;
    };
    for (const name of ['design_live_setup_check', 'design_live_setup']) {
      expect(toolPassesModeGate(name, MODE_ALLOWED_TOOLS.design)).toBe(true);
      expect(toolPassesModeGate(name, MODE_ALLOWED_TOOLS.work)).toBe(false);
    }
    const { DesignLiveSetupCheckTool, DesignLiveSetupTool } = await import('../src/tools/blender/live-setup.js');
    expect(new DesignLiveSetupCheckTool().requiresConfirmation).toBe(false);
    expect(new DesignLiveSetupTool().requiresConfirmation).toBe(true);
  });

  it('unpacking refuses a file that would land outside its folder', async () => {
    const { unpack } = await import('../src/tools/blender/live-setup.js');
    const dest = join(dir, 'bundle');
    await unpack({ 'manifest.json': new TextEncoder().encode('{}'), 'blmcp/__init__.py': new TextEncoder().encode('') }, dest);
    const { existsSync } = await import('node:fs');
    expect(existsSync(join(dest, 'blmcp', '__init__.py'))).toBe(true);
    await expect(unpack({ '../evil.txt': new TextEncoder().encode('x') }, join(dir, 'bundle2'))).rejects.toThrow(/outside its folder/);
    expect(existsSync(join(dir, 'evil.txt'))).toBe(false);
  });

  it('an unknown action is refused, not guessed', async () => {
    const { DesignLiveSetupTool } = await import('../src/tools/blender/live-setup.js');
    const r = await new DesignLiveSetupTool().execute({ action: 'install_everything' }, { cwd: '.' });
    expect(r.success).toBe(false);
  });
});

// Proven with real Ctrl+Z presses through the real add-on on 5.3.1 and 5.2.2 (16 Dec 2026).
it('a step is one undo step of its own, marked before and after even when it fails', () => {
  const code = stepPy('raise ValueError("x")', 'a "quoted" step');
  const at = ['_ava_mark("Before Ava")', 'try:\n    exec(', 'finally:', '_ava_mark("Ava: a \\"quoted\\" step")'].map((t) => code.lastIndexOf(t));
  expect(at.every((n) => n > 0)).toBe(true);
  expect([...at].sort((a, b) => a - b)).toEqual(at);
});

it('live steps show in the Studio bar, as one row per model that starts again each step', async () => {
  await useFake().connect();
  const modelDir = join(dir, 'creative', 'blender', 'worn-crate');
  BlenderLive.current().openModel = { slug: 'worn-crate', name: 'Worn Crate', dir: modelDir, blend: join(modelDir, 'worn-crate.blend') };
  const seen: string[] = [];
  const generationManager = {   // a stand-in: the real one writes to ~/.ava
    create: (j: { id: string; type: string; prompt: string }) => seen.push(`start ${j.id} ${j.type} ${j.prompt}`),
    update: (_: string, p: { status: string }) => seen.push(p.status),
    complete: () => seen.push('ended'),
    fail: () => seen.push('ended'),
  };
  const context = { cwd: '.', sharedState: { generationManager } } as never;
  const step = new DesignLiveStepTool();
  await step.execute({ script: 'import subprocess' }, context);   // refused: nothing ran, nothing to show
  expect(seen).toEqual([]);
  await step.execute({ script: 'import bpy' }, context);
  await step.execute({ script: 'import bpy' }, context);
  const once = ['start blender-live-worn-crate blender Worn Crate', 'generating', 'ended'];
  expect(seen).toEqual([...once, ...once]);
}, 20_000);
