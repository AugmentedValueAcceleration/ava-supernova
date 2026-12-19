/**
 * Blender animation plan, Phase 3 (17 Dec 2026): characters. A game skeleton
 * from their own computer, fitted to a body, with controls, skin, a bend check
 * and the files Unreal takes. How Unreal reads them was checked by importing
 * into 5.9 and 5.8 (in scratch, by hand).
 *
 * No one else's skeleton is used here: a test skeleton is made from the facts
 * alone (every Unreal 5 bone name and parent), placed on a made-up body, and
 * written as a FBX the way Unreal writes one (its root is the rig object).
 * Always in a scratch folder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { DesignBuildModelTool } from '../src/tools/blender/build-model.js';
import { DesignGetSkeletonTool } from '../src/tools/blender/skeletons.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { DesignProposeModelBriefTool, agreeModelBrief, BRIEF_FIELDS } from '../src/tools/blender/model-brief.js';
import { UE5_BONES } from '../src/tools/blender/skeleton-facts.js';
import { BODY_PY, SKELETON_PY } from './blender-test-body.js';

const blender = await findBlender();

describe.skipIf(!blender)('characters, in Blender', () => {
  let dir: string;
  const run = (name: string, script: string, more = {}) => new DesignBuildModelTool().execute({ name, script, ...more }, { cwd: '.' } as never);
  const ready = async (name: string, target: string) => {
    await new DesignProposeModelBriefTool().execute({ name, ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', target, reasoning: 'r' });
    await agreeModelBrief(name.toLowerCase());
    return join(dir, 'blender', name.toLowerCase());
  };
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-character-'));
    process.env.AVA_CREATIVE_DIR = dir;
    // Their "own game's" skeleton: made here, then brought in the way they would.
    const made = join(dir, 'made'); await mkdir(made, { recursive: true });
    await writeFile(join(made, 'skeleton.py'), SKELETON_PY, 'utf-8');
    await writeFile(join(made, 'bones.json'), JSON.stringify(UE5_BONES), 'utf-8');
    await new Promise<void>((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', join(made, 'skeleton.py'), '--', join(made, 'TestSkeleton.fbx'), join(made, 'bones.json')],
      { timeout: 120_000 }, (err, out) => (err || !String(out).includes('MADE') ? bad(err ?? new Error(String(out))) : ok())));
  }, 180_000);
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

  it('brings in a skeleton file of their own, and lists what they have', async () => {
    const got = await new DesignGetSkeletonTool().execute({ file: join(dir, 'made', 'TestSkeleton.fbx') }, {} as never);
    expect(got.success, got.output).toBe(true);
    expect(existsSync(join(dir, 'skeletons', 'TestSkeleton.fbx'))).toBe(true);
    const list = await new DesignGetSkeletonTool().execute({}, {} as never);
    expect(list.output).toContain('TestSkeleton.fbx');
    const bad = await new DesignGetSkeletonTool().execute({ file: join(dir, 'made', 'skeleton.py') }, {} as never);
    expect(bad.success).toBe(false);
  });

  it('fits it to a different body, with controls, skin, a bend check, pictures, and the files for Unreal', async () => {
    const d = await ready('Hero', 'Unreal 5.9');
    const r = await run('Hero', `${BODY_PY}
o, TRUTH = body('Body', h=1.6, w=1.25)
ava_skeleton('TestSkeleton')
rig = ava_rig_character(skeleton='TestSkeleton')
heads = {b.name: rig.matrix_world @ b.head_local for b in rig.data.bones}
err = {n: (heads[n] - Vector(TRUTH[n])).length for n in TRUTH}
print('FIT_ERR', json.dumps(err))
ava_show_joints()
ava_move_joint('left elbow', by=(0, 0.01, 0))
ava_skin()
ava_check_bend()
pb = rig.pose.bones
from mathutils import Matrix
pb['CTRL_hand_l'].matrix = Matrix.Translation(Vector((0, -0.2, 0.2))) @ pb['CTRL_hand_l'].matrix
bpy.context.view_layer.update()
print('POSED hand follows', (pb['hand_l'].head - pb['CTRL_hand_l'].head).length, 'ik', (pb['ik_hand_l'].head - pb['hand_l'].head).length)
`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toMatch(/TestSkeleton\.fbx: 160 bones; it is Unreal 5 \(Manny \/ Quinn\); every bone name and parent of the known list is there/);
    expect(r.output).toMatch(/fitted to a body 1\.\d\d m tall/);
    const err = JSON.parse(/FIT_ERR (\{[^\n]*\})/.exec(r.output)![1]) as Record<string, number>;
    // The joints the body's shape sets (elbow, wrist, hip, knee, ankle) within
    // 6 cm, as on a real body (Quinn: 1.1 to 5.2 cm). The shoulder and upper
    // spine of a box torso have no true place; the picture check is for those.
    const limit = (bone: string) => (/^(upperarm|clavicle|spine_0[35])/.test(bone) ? 0.12 : 0.06);
    for (const [bone, e] of Object.entries(err)) expect(e, `${bone} is ${(e * 100).toFixed(1)} cm off`).toBeLessThan(limit(bone));
    expect(r.output).toContain('AVA_JOINT: moved left elbow');
    expect(r.output).toContain('right elbow');
    expect(r.output).toMatch(/AVA_SKIN: Body skinned to \d+ bones/);
    expect(r.output).toMatch(/AVA_BEND: elbows at 110 degrees/);
    const posed = /POSED hand follows ([\d.e-]+) ik ([\d.e-]+)/.exec(r.output)!;
    expect(Number(posed[1])).toBeLessThan(1e-4);
    expect(Number(posed[2])).toBeLessThan(1e-4);
    // She sees the joints and the bends.
    expect(r.output).toMatch(/The joints on the character, front and side/);
    expect(r.output).toMatch(/The character bent at the elbows/);
    // Unreal: the mesh on its skeleton, and the pose in a file of its own.
    expect(existsSync(join(d, 'unreal', 'SK_Hero.fbx')), r.output).toBe(true);
    expect(existsSync(join(d, 'unreal', 'A_Hero_Pose.fbx')), r.output).toBe(true);
    const fbx = await readFile(join(d, 'unreal', 'SK_Hero.fbx'));
    for (const bone of ['pelvis', 'ik_hand_gun', 'thigh_twist_02_r', 'center_of_mass']) expect(fbx.includes(Buffer.from(bone)), bone).toBe(true);
    expect(fbx.includes(Buffer.from('CTRL_hand_l'))).toBe(false);
    expect(fbx.includes(Buffer.from('MCH_'))).toBe(false);
  }, 600_000);

  it('writes no "Pose" file for a character no one posed, even after the bend check', async () => {
    const d = await ready('Still', 'Unreal 5.9');
    const r = await run('Still', `${BODY_PY}
body('Body')
ava_rig_character(skeleton='TestSkeleton')
ava_skin()
ava_check_bend()`);
    expect(r.success, r.output).toBe(true);
    expect(existsSync(join(d, 'unreal', 'SK_Still.fbx')), r.output).toBe(true);
    expect(existsSync(join(d, 'unreal', 'A_Still_Pose.fbx')), r.output).toBe(false);
  }, 600_000);

  it('draws Unreal\'s helper bones short, and nothing else about them changes', async () => {
    await ready('Short', 'Unreal 5.9');
    const r = await run('Short', `${BODY_PY}
body('Body')
rig = ava_rig_character(skeleton='TestSkeleton')
B = rig.data.bones
print('LENGTHS', B['ik_hand_gun'].length, B['hand_r'].length, B['ik_hand_root'].length, B['center_of_mass'].length)
was = {b.name: (b.matrix_local.to_quaternion(), b.head_local.copy()) for b in B}
# Long again, as Blender's import draws them, then made short by the next settle.
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
for n in ('ik_hand_gun', 'ik_hand_root'):
    rig.data.edit_bones[n].length = 1.0
bpy.ops.object.mode_set(mode='OBJECT')
ava_skin()
worst = max(max(was[b.name][0].rotation_difference(b.matrix_local.to_quaternion()).angle, (was[b.name][1] - b.head_local).length) for b in rig.data.bones if b.name in was)
print('AFTER', B['ik_hand_gun'].length, B['ik_hand_root'].length, worst)`);
    expect(r.success, r.output).toBe(true);
    const [gun, hand, root, com] = /LENGTHS ([\d.e-]+) ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)/.exec(r.output)!.slice(1).map(Number);
    expect(gun).toBeCloseTo(hand, 4);
    expect(root).toBeLessThan(0.2);
    expect(com).toBeLessThan(0.2);
    const [gun2, root2, worst] = /AFTER ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)/.exec(r.output)!.slice(1).map(Number);
    expect(gun2).toBeCloseTo(hand, 4);
    expect(root2).toBeLessThan(0.2);
    expect(worst).toBeLessThan(1e-5);
    expect(r.output).not.toMatch(/no longer rest at the skeleton's own turn/);
  }, 600_000);

  it('says plainly when there is no such skeleton yet', async () => {
    await ready('Nobody', 'Unreal 5.9');
    const r = await run('Nobody', `${BODY_PY}
body('Body')
ava_rig_character(skeleton='uefn')`);
    expect(r.success).toBe(false);
    expect(r.output).toMatch(/There is no "uefn" skeleton in their skeletons folder[\s\S]*design_get_skeleton/);
  }, 300_000);
});
