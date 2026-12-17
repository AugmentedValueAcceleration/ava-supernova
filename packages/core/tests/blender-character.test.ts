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

const blender = await findBlender();

/** A made-up human body and its joints: height h, width w, facing -Y, arms 45 degrees down. */
const BODY_PY = String.raw`
import bpy, math, json
from mathutils import Vector
def joints(h=1.8, w=1.0):
    k = h / 1.8; J = {}
    J['pelvis'] = (0, 0, 0.95 * k); J['spine_01'] = (0, 0, 1.00 * k); J['spine_03'] = (0, 0, 1.16 * k); J['spine_05'] = (0, 0, 1.32 * k)
    J['neck_01'] = (0, 0, 1.45 * k); J['head'] = (0, 0, 1.56 * k)
    for s, m in (('l', 1), ('r', -1)):
        sh = Vector((m * 0.19 * k * w, 0, 1.40 * k)); d = Vector((m * math.cos(math.radians(45)), 0, -math.sin(math.radians(45))))
        J['clavicle_' + s] = (m * 0.03 * k, 0, 1.40 * k); J['upperarm_' + s] = tuple(sh)
        J['lowerarm_' + s] = tuple(sh + d * 0.28 * k); J['hand_' + s] = tuple(sh + d * 0.54 * k)
        J['thigh_' + s] = (m * 0.10 * k * w, 0, 0.92 * k); J['calf_' + s] = (m * 0.10 * k * w, 0, 0.50 * k)
        J['foot_' + s] = (m * 0.10 * k * w, 0.02 * k, 0.08 * k); J['ball_' + s] = (m * 0.10 * k * w, -0.12 * k, 0.02 * k)
    return J
def body(name, h=1.8, w=1.0):
    """Limbs as tubes, a torso and a head: one mesh. Returns it and its joints."""
    J = joints(h, w); k = h / 1.8; parts = []
    def tube(a, b, r):
        a, b = Vector(a), Vector(b); d = b - a
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=r, depth=d.length, location=(a + b) / 2)
        o = bpy.context.object; o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = d.to_track_quat('Z', 'Y'); parts.append(o)
    def ball(p, r):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=r, location=p); parts.append(bpy.context.object)
    for s in 'lr':
        tube(J['upperarm_' + s], J['lowerarm_' + s], 0.045 * k * w); ball(J['lowerarm_' + s], 0.045 * k * w)
        tube(J['lowerarm_' + s], J['hand_' + s], 0.038 * k * w); ball(J['hand_' + s], 0.03 * k * w)
        hd = (Vector(J['hand_' + s]) - Vector(J['lowerarm_' + s])).normalized()
        bpy.ops.mesh.primitive_cube_add(location=Vector(J['hand_' + s]) + hd * 0.1 * k); h_ = bpy.context.object
        h_.rotation_mode = 'QUATERNION'; h_.rotation_quaternion = hd.to_track_quat('Z', 'Y'); h_.scale = (0.045 * k, 0.016 * k, 0.09 * k); parts.append(h_)
        tube(J['thigh_' + s], J['calf_' + s], 0.07 * k * w); ball(J['calf_' + s], 0.06 * k * w)
        tube(J['calf_' + s], J['foot_' + s], 0.05 * k * w); ball(J['upperarm_' + s], 0.05 * k * w)
        bpy.ops.mesh.primitive_cube_add(location=(J['foot_' + s][0], -0.04 * k, 0.035 * k)); f = bpy.context.object
        f.scale = (0.045 * k * w, 0.12 * k, 0.035 * k); parts.append(f)
    bpy.ops.mesh.primitive_cube_add(location=(0, 0, 1.17 * k)); t = bpy.context.object; t.scale = (0.14 * k * w, 0.10 * k * w, 0.25 * k); parts.append(t)
    tube(J['spine_05'], J['head'], 0.05 * k); ball((0, 0, 1.64 * k), 0.11 * k)
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.join(); o = bpy.context.object; o.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o, J
`;

/** A test skeleton with every Unreal 5 bone, written the way Unreal writes one. */
const SKELETON_PY = String.raw`
import bpy, sys, json
from mathutils import Vector
${BODY_PY}
out, bones = sys.argv[sys.argv.index('--') + 1:]
bones = json.loads(open(bones).read())
bpy.ops.wm.read_factory_settings(use_empty=True)
mesh, J = body('SKM_Test')
d = bpy.data.armatures.new('root'); rig = bpy.data.objects.new('root', d); bpy.context.scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT')
kids = {}
for n, p in bones:
    kids.setdefault(p, []).append(n)
def place(n, p):
    if n in J:
        return Vector(J[n])
    if n.startswith('ik_') or n in ('interaction',):
        twin = {'ik_hand_gun': 'hand_r', 'ik_hand_l': 'hand_l', 'ik_hand_r': 'hand_r', 'ik_foot_l': 'foot_l', 'ik_foot_r': 'foot_r'}.get(n)
        return Vector(J[twin]) if twin else Vector((0, 0, 0))
    if n == 'center_of_mass':
        return Vector(J['pelvis'])
    at = pos[p]
    main = [c for c in kids.get(p, []) if c in J]
    if 'twist' in n and main:
        return at + (Vector(J[main[0]]) - at) * (0.25 if n.endswith(('01_l', '01_r')) else 0.6)
    return at + Vector((0.004, 0, 0))
pos = {}
for n, p in bones:
    if n == 'root':
        continue
    pos[n] = place(n, p)
    e = d.edit_bones.new(n); e.head = pos[n]; e.tail = pos[n] + Vector((0, 0, 0.05))
for n, p in bones:
    if n != 'root' and p and p != 'root':
        d.edit_bones[n].parent = d.edit_bones[p]
bpy.ops.object.mode_set(mode='OBJECT')
import numpy as np
names = list(J); at = np.array([J[n] for n in names])
groups = {n: mesh.vertex_groups.new(name=n) for n in names}
for v in mesh.data.vertices:
    groups[names[int(np.argmin(((at - np.array(v.co)) ** 2).sum(1)))]].add([v.index], 1.0, 'REPLACE')
mesh.parent = rig; mesh.modifiers.new('Armature', 'ARMATURE').object = rig
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.fbx(filepath=out, use_selection=True, add_leaf_bones=False, bake_anim=False)
print('MADE', len(d.bones))
`;

describe.skipIf(!blender)('characters, in Blender', () => {
  let dir: string;
  const run = (name: string, script: string, more = {}) => new DesignBuildModelTool().execute({ name, script, ...more }, { cwd: '.' } as never);
  const ready = async (name: string, target: string) => {
    await new DesignProposeModelBriefTool().execute({ name, ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), target, reasoning: 'r' });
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
