/**
 * The brief's size and budget drive the checks (brief plan, Phase 4 item 4,
 * 19 Dec 2026).
 *
 * A prop's or a character's brief says, in one line, what core measures after
 * every build: a prop's size (three numbers, compared largest to largest) or a
 * character's height (rest pose, anything held left out), and the triangle
 * cap. A miss comes back to her with the numbers. Scratch folder
 * (AVA_CREATIVE_DIR) only.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  DesignProposeModelBriefTool, agreeModelBrief, readModelBrief, parseMeasures, measuresProblem, measuresReport,
  PROP_FIELDS, CHARACTER_FIELDS, type ModelBrief,
} from '../src/tools/blender/model-brief.js';
import { DesignBuildModelTool } from '../src/tools/blender/build-model.js';
import { findBlender } from '../src/tools/blender/find-blender.js';

const blender = await findBlender();
const fill = (fields: Array<[string, string, string]>) => Object.fromEntries(fields.map(([k]) => [k, `the ${k}`]));
const propose = (name: string, kind: 'prop' | 'character', measures: string) =>
  new DesignProposeModelBriefTool().execute({ name, kind, ...fill(kind === 'prop' ? PROP_FIELDS : CHARACTER_FIELDS), measures, reasoning: 'r' });

let dir = '';
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'ava-measures-')); process.env.AVA_CREATIVE_DIR = dir; });
afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

describe('the measured line', () => {
  it('reads the ways it is written', () => {
    expect(parseMeasures('size 1.80 × 0.05 × 0.05 m; up to 2,000 triangles')).toEqual({ size: [1.8, 0.05, 0.05], triangles: 2000, unread: [] });
    expect(parseMeasures('Size: 180 x 5 x 5 cm\n~2k tris')).toMatchObject({ size: [1.8, 0.05, 0.05], triangles: 2000 });
    expect(parseMeasures('height 1,78 m; up to 30 000 triangles')).toMatchObject({ height: 1.78, triangles: 30000 });
    expect(parseMeasures('height 178 cm; 1.5k polys').triangles).toBe(1500);
    expect(parseMeasures('size 1 × 1 m; looks heavy').unread).toEqual(['size 1 × 1 m', 'looks heavy']);
  });

  it('is refused when it cannot be measured for its kind', async () => {
    expect(measuresProblem('prop', 'size 1.8 × 0.05 × 0.05 m; up to 2,000 triangles')).toBeNull();
    expect(measuresProblem('prop', 'height 1.8 m; up to 2,000 triangles')).toContain('missing a size');
    expect(measuresProblem('character', 'height 1.78 m')).toContain('missing a triangle cap');
    const bad = await propose('Staff', 'prop', 'about staff height, light');
    expect(bad.success).toBe(false);
    expect(bad.output).toContain('size 1.80 × 0.05 × 0.05 m; up to 2,000 triangles');
    expect(await readModelBrief('staff')).toBeNull();                       // nothing proposed
    const ok = await propose('Staff', 'prop', 'size 1.80 × 0.05 × 0.05 m; up to 500 triangles');
    expect(ok.success, ok.output).toBe(true);
    expect(ok.output).toContain('measured against');
    expect((await readModelBrief('staff'))!.measures).toBe('size 1.80 × 0.05 × 0.05 m; up to 500 triangles');
  });

  it('says what hit and what missed, with the numbers', () => {
    const prop = { measures: 'size 1.80 × 0.05 × 0.05 m; up to 500 triangles' } as ModelBrief;
    const hit = measuresReport(prop, { triangles: 120, sizeM: [0.05, 0.052, 1.78] });     // turned on its side: still right
    expect(hit).toContain('right, within 10%');
    expect(hit).toContain('within the budget');
    expect(hit).not.toContain('FIX THE MISSES');
    const miss = measuresReport(prop, { triangles: 650, sizeM: [0.05, 0.05, 2.5] });
    expect(miss).toContain('more than 10% out on the longest side');
    expect(miss).toContain('OVER by 30%');
    expect(miss).toContain('FIX THE MISSES');
    const hero = { measures: 'height 1.78 m; up to 30,000 triangles' } as ModelBrief;
    expect(measuresReport(hero, { triangles: 100, sizeM: [1, 1, 2.6], heightM: 1.79 })).toContain('(rest pose, anything held left out) — right');
    expect(measuresReport(hero, { triangles: 100, sizeM: [1, 1, 1.5] })).toContain('MISSES by 16%');
    expect(measuresReport({ ...hero, standInFor: 'hero' }, { triangles: 1, heightM: 1.75 })).toBe('');   // Quinn is not their size
    expect(measuresReport({} as ModelBrief, { triangles: 1 })).toBe('');                                // a brief from before
  });
});

describe.skipIf(!blender)('every build is measured against the brief', () => {
  const build = (name: string, script: string) => new DesignBuildModelTool().execute({ name, script, description: 't' }, { cwd: '.' });

  it('a prop: its size and budget, then a miss when it grows', async () => {
    await agreeModelBrief('staff');
    const first = await build('Staff', 'import bpy\nbpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.025, depth=1.8, location=(0,0,0.9))\nbpy.context.object.name="Staff"');
    expect(first.success, first.output).toBe(true);
    expect(first.output).toContain('MEASURED AGAINST THE AGREED BRIEF');
    expect(first.output).toContain('Size: agreed 1.80 × 0.050 × 0.050 m, built 1.80 × 0.050 × 0.050 m');
    expect(first.output).toContain('within the budget');
    expect(first.output).not.toContain('FIX THE MISSES');
    const grown = await build('Staff', 'import bpy\nbpy.data.objects["Staff"].scale.z = 1.4');
    expect(grown.success, grown.output).toBe(true);
    expect(grown.output).toContain('more than 10% out on the longest side');
    expect(grown.output).toContain('FIX THE MISSES');
  }, 180_000);

  it('a character: its height in the rest pose, with what it holds left out', async () => {
    expect((await propose('Tall One', 'character', 'height 1.8 m; up to 5,000 triangles')).success).toBe(true);
    await agreeModelBrief('tall-one');
    const res = await build('Tall One', [
      'import bpy',
      'd = bpy.data.armatures.new("Rig"); rig = bpy.data.objects.new("Rig", d); bpy.context.scene.collection.objects.link(rig)',
      'bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode="EDIT")',
      'b = d.edit_bones.new("body"); b.head = (0, 0, 0); b.tail = (0, 0, 1.8)',
      'bpy.ops.object.mode_set(mode="OBJECT")',
      'bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.9)); body = bpy.context.object; body.name = "Body"',
      'body.scale = (0.4, 0.3, 1.8); bpy.ops.object.transform_apply(scale=True)',
      'g = body.vertex_groups.new(name="body"); g.add(list(range(len(body.data.vertices))), 1.0, "REPLACE")',
      'm = body.modifiers.new("Armature", "ARMATURE"); m.object = rig',
      'rig.pose.bones["body"].scale = (1, 1.5, 1)            # posed 1.5 times taller: the rest pose is what counts',
      'bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.03, depth=1.6, location=(0.5, 0, 2.4))',
      'staff = bpy.context.object; staff.name = "Staff"; staff["ava_held"] = True',
    ].join('\n'));
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('Height: agreed 1.80 m, built 1.80 m (rest pose, anything held left out) — right');
    expect(res.output).not.toContain('FIX THE MISSES');
    // The pose is put back as it was.
    expect(res.output).not.toContain('could not be measured in the rest pose');
  }, 180_000);
});
