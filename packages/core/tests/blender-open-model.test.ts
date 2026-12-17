/**
 * Ava opens a model's .blend in their own Blender (his ask, 17 Dec 2026). The
 * launcher is a stand-in here: no window is opened. Always a scratch folder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DesignOpenInBlenderTool, setBlenderLauncher } from '../src/tools/blender/open-model.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { modeAllowedTools, DESIGN_TALK_TOOLS } from '../src/agent/agent.js';

const blender = await findBlender();

describe('opening a model in their Blender', () => {
  let dir: string;
  const opened: { exe: string; blend: string; cwd: string }[] = [];
  const open = (name: string, more = {}) => new DesignOpenInBlenderTool().execute({ name, ...more }, {} as never);
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-open-'));
    process.env.AVA_CREATIVE_DIR = dir;
    setBlenderLauncher(async (exe, blend, cwd) => { opened.push({ exe, blend, cwd }); return null; });
  });
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

  it('is in the studio, Talk included: opening changes nothing', () => {
    expect(modeAllowedTools('design')!.has('design_open_in_blender')).toBe(true);
    expect(DESIGN_TALK_TOOLS.has('design_open_in_blender')).toBe(true);
  });

  it('says so when there is no file yet', async () => {
    const r = await open('Nothing Here');
    expect(r.success).toBe(false);
    expect(r.output).toMatch(/no saved Blender file for "Nothing Here" yet/);
    expect(opened).toEqual([]);
  });

  it.skipIf(!blender)('opens the model\'s own file, from its folder, and tells her the window will not follow', async () => {
    const folder = join(dir, 'blender', 'dawn-base-body');
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 'dawn-base-body.blend'), 'BLENDER-v500 not a real file');
    const r = await open('Dawn Base Body');
    expect(r.success, r.output).toBe(true);
    expect(opened).toHaveLength(1);
    expect(opened[0].blend).toBe(join(folder, 'dawn-base-body.blend'));
    expect(opened[0].cwd).toBe(folder);
    expect(r.output).toMatch(/is opening in their Blender \d/);
    expect(r.output).toMatch(/still shows the older version/);
  });

  it.skipIf(!blender)('says plainly when Blender would not start', async () => {
    setBlenderLauncher(async () => 'spawn failed');
    const r = await open('Dawn Base Body');
    expect(r.success).toBe(false);
    expect(r.output).toMatch(/could not be started: spawn failed/);
  });
});
