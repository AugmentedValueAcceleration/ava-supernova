/**
 * Animate on the mannequin until the character exists (brief plan, Phase 3b,
 * his idea, 18 Dec 2026).
 *
 * A character going to Unreal, with no body yet, gets Unreal's Quinn (or
 * Manny) as a stand-in: a model of its own, linked to the character. Its clips
 * are made under the CHARACTER's agreed clip briefs, and show on the
 * character's card as made on Quinn. A test skeleton named UE5_Quinn stands in
 * for the real one from their Unreal. Scratch folder (AVA_CREATIVE_DIR) only.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { DesignGetSkeletonTool } from '../src/tools/blender/skeletons.js';
import { DesignProposeModelBriefTool, agreeModelBrief, readModelBrief, listModels, CHARACTER_FIELDS, PROP_FIELDS } from '../src/tools/blender/model-brief.js';
import { DesignProposeClipBriefTool, agreeClipBrief, readClipBriefs, CLIP_FIELDS } from '../src/tools/blender/clip-briefs.js';
import { DesignStandInTool } from '../src/tools/blender/stand-in.js';
import { DesignBuildModelTool } from '../src/tools/blender/build-model.js';
import { UE5_BONES } from '../src/tools/blender/skeleton-facts.js';
import { SKELETON_PY } from './blender-test-body.js';

const blender = await findBlender();
const fill = (fields: Array<[string, string, string]>) => Object.fromEntries(fields.map(([k]) => [k, k === 'measures' ? 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles' : `the ${k}`]));
const clip = (name: string) => `import bpy
o = bpy.data.objects.get("Marker")
if o is None:
    bpy.ops.mesh.primitive_cube_add(size=0.1, location=(0, 0, 2)); o = bpy.context.active_object; o.name = "Marker"
a = bpy.data.actions.new(${JSON.stringify(name)}); a.use_fake_user = True
o.animation_data_create(); o.animation_data.action = a
o.location.z = 2.0; o.keyframe_insert("location", frame=1)
o.location.z = 2.3; o.keyframe_insert("location", frame=12)
`;

describe.skipIf(!blender)('a stand-in for a character with no body yet', () => {
  let dir = '';
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-stand-in-'));
    process.env.AVA_CREATIVE_DIR = dir;
    const made = join(dir, 'made'); await mkdir(made, { recursive: true });
    await writeFile(join(made, 'skeleton.py'), SKELETON_PY, 'utf-8');
    await writeFile(join(made, 'bones.json'), JSON.stringify(UE5_BONES), 'utf-8');
    await new Promise<void>((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', join(made, 'skeleton.py'), '--', join(made, 'UE5_Quinn.fbx'), join(made, 'bones.json')],
      { timeout: 120_000 }, (err, out) => (err || !String(out).includes('MADE') ? bad(err ?? new Error(String(out))) : ok())));
    const got = await new DesignGetSkeletonTool().execute({ file: join(made, 'UE5_Quinn.fbx') }, {} as never);
    if (!got.success) throw new Error(got.output);

    const brief = (name: string, kind: string, fields: Array<[string, string, string]>, target: string) =>
      new DesignProposeModelBriefTool().execute({ name, kind, ...fill(fields), target, reasoning: 'r' });
    await brief('Ava Base', 'character', CHARACTER_FIELDS, 'Unreal Engine 5.9'); await agreeModelBrief('ava-base');
    await brief('Godot Hero', 'character', CHARACTER_FIELDS, 'Godot 4'); await agreeModelBrief('godot-hero');
    await brief('Crate', 'prop', PROP_FIELDS, 'Unreal 5.9'); await agreeModelBrief('crate');
    await new DesignProposeClipBriefTool().execute({ name: 'Ava Base', clip: 'Wave', ...fill(CLIP_FIELDS), beats: [{ at: 0, what: 'start' }, { at: 0.3, what: 'up', checks: { hips: 'still' } }], reasoning: 'r' });
    await agreeClipBrief('ava-base', 'Wave');
  }, 240_000);
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

  const standIn = (name: string, mannequin: string) => new DesignStandInTool().execute({ name, mannequin }, {} as never);

  it('is only for an Unreal character', async () => {
    expect((await standIn('Crate', 'quinn')).output).toContain('not a character');
    expect((await standIn('Godot Hero', 'manny')).output).toContain('Unreal characters only');
  });

  it('puts Quinn in as a model of its own, with the character untouched', async () => {
    const r = await standIn('Ava Base', 'quinn');
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('Quinn is standing in for "Ava Base"');
    const s = (await readModelBrief('ava-base-stand-in'))!;
    expect(s).toMatchObject({ name: 'Ava Base (stand-in)', standInFor: 'ava-base', mannequin: 'quinn', status: 'agreed', kind: 'character' });
    expect(existsSync(join(dir, 'blender', 'ava-base-stand-in', 'ava-base-stand-in.blend'))).toBe(true);
    expect(existsSync(join(dir, 'blender', 'ava-base', 'ava-base.blend'))).toBe(false);
    expect((await readModelBrief('ava-base'))!.status).toBe('agreed');
    const listed = (await listModels()).find((m) => m.slug === 'ava-base-stand-in')!;
    expect(listed.clips.map((c) => c.clip)).toEqual(['Wave']);   // the character's clips, shown on the stand-in too
    expect((await standIn('Ava Base', 'quinn')).output).toContain('already standing in');
    expect((await standIn('Ava Base', 'manny')).success).toBe(false);
  }, 300_000);

  it('makes clips under the character\'s clip briefs, and says they were made on Quinn', async () => {
    const build = (script: string) => new DesignBuildModelTool().execute({ name: 'Ava Base (stand-in)', script }, {} as never);
    const no = await build(clip('Jab'));
    expect(no.success).toBe(false);
    expect(no.output).toContain('"Jab" has no clip brief');

    const yes = await build(clip('Wave'));
    expect(yes.success, yes.output).toBe(true);
    expect((await readClipBriefs('ava-base'))[0]).toMatchObject({ clip: 'Wave', madeOn: 'Quinn' });
    expect(await readClipBriefs('ava-base-stand-in')).toEqual([]);

    // Proposed by the stand-in's name, it is still the character's.
    await new DesignProposeClipBriefTool().execute({ name: 'Ava Base (stand-in)', clip: 'Jab', ...fill(CLIP_FIELDS), beats: [{ at: 0, what: 'start' }, { at: 0.3, what: 'up', checks: { hips: 'still' } }], reasoning: 'r' });
    expect((await readClipBriefs('ava-base')).map((c) => c.clip)).toEqual(['Wave', 'Jab']);
    await agreeClipBrief('ava-base-stand-in', 'Jab');
    expect((await readClipBriefs('ava-base')).find((c) => c.clip === 'Jab')!.status).toBe('agreed');
  }, 300_000);
});
