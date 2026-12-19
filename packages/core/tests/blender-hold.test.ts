/**
 * A prop held in the hand (brief plan, Phase 3c, 18 Dec 2026): his Staff Idle
 * on Quinn had one hand's fingers guessed wrong and nothing tying the staff to
 * the hand. ava_hold closes each finger until it touches the staff's measured
 * surface, fixes the staff to the hand, and writes it for Unreal in the hand
 * bone's frame. That last part is checked the way Unreal uses it: both files
 * read back in a fresh Blender, the staff attached to the hand bone with no
 * offset, and it must land where it was held. Always in a scratch folder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { execFile } from 'node:child_process';
import { DesignBuildModelTool } from '../src/tools/blender/build-model.js';
import { DesignGetSkeletonTool } from '../src/tools/blender/skeletons.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { DesignProposeModelBriefTool, agreeModelBrief, BRIEF_FIELDS } from '../src/tools/blender/model-brief.js';
import { UE5_BONES } from '../src/tools/blender/skeleton-facts.js';
import { BODY_PY, SKELETON_PY } from './blender-test-body.js';

const blender = await findBlender();

/** Both files read back, the staff put on the hand bone as Unreal attaches it: no offset. */
const ATTACH_PY = String.raw`
import bpy, sys
from mathutils import Vector
from bpy_extras.io_utils import axis_conversion
sk, sm = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=sk)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
before = set(bpy.data.objects)
bpy.ops.import_scene.fbx(filepath=sm)
st = next(o for o in bpy.data.objects if o not in before and o.type == 'MESH')
w = [st.matrix_world @ v.co for v in st.data.vertices]
G = axis_conversion(to_forward='-Z', to_up='Y').to_4x4()
span = max((p - q).length for p in w[:2] + w[-2:] for q in w)
su = span / 170.0                                  # the staff is 1.7 m: what one unit in the file came in as
Tb = arm.matrix_world @ arm.data.bones['hand_l'].matrix_local
f = (lambda v: Tb @ v) if Tb.to_scale()[0] < 0.5 else (lambda v: Tb @ (v * 0.01))
at = [f(G @ (p / su)) for p in (w[0], w[-1])]
print('ATTACHED', *[round(c, 5) for p in at for c in p])
`;

describe.skipIf(!blender)('a prop held in the hand, in Blender', () => {
  let dir = '';
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-hold-'));
    process.env.AVA_CREATIVE_DIR = dir;
    const made = join(dir, 'made'); await mkdir(made, { recursive: true });
    await writeFile(join(made, 'skeleton.py'), SKELETON_PY, 'utf-8');
    await writeFile(join(made, 'bones.json'), JSON.stringify(UE5_BONES), 'utf-8');
    await new Promise<void>((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', join(made, 'skeleton.py'), '--', join(made, 'TestSkeleton.fbx'), join(made, 'bones.json')],
      { timeout: 120_000 }, (err, out) => (err || !String(out).includes('MADE') ? bad(err ?? new Error(String(out))) : ok())));
    const got = await new DesignGetSkeletonTool().execute({ file: join(made, 'TestSkeleton.fbx') }, {} as never);
    if (!got.success) throw new Error(got.output);
    await new DesignProposeModelBriefTool().execute({ name: 'Holder', ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', target: 'Unreal 5.9', reasoning: 'r' });
    await agreeModelBrief('holder');
  }, 180_000);
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

  /** Hold the staff, then measure: does it stay in the hand, how did the grip come out, and where is it at rest. */
  const holdPy = (setup: string, staffAt: string) => `${setup}
ava_idle('Staff Idle')
bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.016, depth=1.7, location=${staffAt})
st = bpy.context.object; st.name = 'Staff'
res = ava_hold('Staff Idle', 'Staff', hand='left', at=0.55)
rig = [o for o in bpy.data.objects if o.type == 'ARMATURE' and 'ava_skeleton' in o][0]
a = bpy.data.actions['Staff Idle']; rig.animation_data.action = a; rig.animation_data.action_slot = a.slots[0]
W = rig.matrix_world; pb = rig.pose.bones; sc = bpy.context.scene
rels = []; where = []
for f in (1, 31, 61, 91):
    sc.frame_set(f)
    rels.append((W @ pb['hand_l'].matrix).inverted() @ st.matrix_world); where.append(st.matrix_world.translation.copy())
drift = max((x.translation - rels[0].translation).length for x in rels)
went = max((p - where[0]).length for p in where)
from bpy_extras import anim_utils
keyed = sorted({c.data_path.split('"')[1] for c in anim_utils.action_get_channelbag_for_slot(a, a.slots[0]).fcurves if 'index_0' in c.data_path})
print('HOLD', drift, went, res['upright'], max(abs(g) for g in res['grip'].values()), st.parent_bone, ','.join(keyed))
rig.data.pose_position = 'REST'; bpy.context.view_layer.update()
v = [st.matrix_world @ st.data.vertices[i].co for i in (0, len(st.data.vertices) - 1)]
print('REST', *[round(c, 5) for p in v for c in p])
rig.data.pose_position = 'POSE'; bpy.context.view_layer.update()`;

  /** The staff, written for Unreal, attached to the hand bone with no offset in a fresh Blender: how far from where it was held. */
  const attachedOff = async (out: string, sk: string, output: string) => {
    const attached = await new Promise<string>((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python-expr', ATTACH_PY, '--', join(out, sk), join(out, 'SM_Staff.fbx')],
      { timeout: 120_000 }, (err, so) => (err ? bad(err) : ok(String(so)))));
    const want = /REST (.+)/.exec(output)![1].split(' ').map(Number);
    const got = /ATTACHED (.+)/.exec(attached)?.[1].split(' ').map(Number);
    if (!got) throw new Error(attached);
    return Math.max(...want.map((w, i) => Math.abs(w - got[i])));
  };
  const held = (output: string) => {
    const [drift, went, upright, worst, bone, keyed] = /HOLD (\S+) (\S+) (\S+) (\S+) (\S+) (\S+)/.exec(output)!.slice(1);
    return { drift: Number(drift), went: Number(went), upright: Number(upright), worst: Number(worst), bone, keyed };
  };

  it('keeps the staff in the hand through the clip, refuses what is not held this way, and writes it for Unreal to sit in the hand', async () => {
    const r = await new DesignBuildModelTool().execute({ name: 'Holder', script: `${BODY_PY}
body('Body')
ava_rig_character(skeleton='TestSkeleton')
ava_skin()
${holdPy('', '(0.7, 0, 0.85)')}
try:
    ava_hold('Staff Idle', 'Body')
except ValueError as e:
    print('REFUSED', e)
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.05, location=(1, 1, 1)); bpy.context.object.name = 'Ball'
try:
    ava_hold('Staff Idle', 'Ball')
except ValueError as e:
    print('REFUSED', e)
bpy.data.objects.remove(bpy.data.objects['Ball'])` }, {} as never);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toMatch(/AVA_HOLD: "Staff Idle": the left hand holds "Staff" 0\.55 along it, its top by the thumb; it is fixed to the hand \(hand_l\)/);
    const h = held(r.output);
    expect(h.drift).toBeLessThan(1e-4);                       // it stays in the hand all through the clip
    expect(h.went).toBeGreaterThan(1e-4);                     // while the hand moves (an idle breathes)
    expect(h.bone).toBe('hand_l');
    expect(h.keyed).toMatch(/index_01_l/);
    // The test skeleton's fingers are 4 mm stubs from one point: each is taken
    // to run on along the hand, so they still close on it.
    expect(h.worst, r.output.match(/AVA_HOLD.*/)![0]).toBeLessThan(0.006);   // every finger and the thumb on the staff
    expect(r.output).toMatch(/REFUSED ava_hold: "Body" is part of the body/);
    expect(r.output).toMatch(/REFUSED ava_hold: "Ball" is \d+ cm long and \d+ cm across: it is held in a fist only when it is long/);
    const out = join(dir, 'blender', 'holder', 'unreal');
    expect(existsSync(join(out, 'SM_Staff.fbx')), r.output).toBe(true);
    expect(r.output).toMatch(/SM_Staff\.fbx: "Staff", held in the left hand, in the hand_l bone's own frame/);
    expect(await attachedOff(out, 'SK_Holder.fbx', r.output)).toBeLessThan(0.005);   // lands in the hand, within 5 mm
  }, 900_000);

  // A real hand: Manny from their own Unreal, when this computer has him (read
  // from their skeletons folder, copied to the scratch folder; never changed).
  const manny = join(homedir(), '.ava', 'creative', 'skeletons', 'UE5_Manny.fbx');
  it.skipIf(!existsSync(manny))('closes every finger and the thumb on the staff on a real hand, and writes it for Unreal', async () => {
    const sk = join(dir, 'skeletons'); await mkdir(sk, { recursive: true });
    await copyFile(manny, join(sk, 'UE5_Manny.fbx'));
    if (existsSync(manny.replace(/\.fbx$/, '.json'))) await copyFile(manny.replace(/\.fbx$/, '.json'), join(sk, 'UE5_Manny.json'));
    await new DesignProposeModelBriefTool().execute({ name: 'Mannyhold', ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', target: 'Unreal 5.9', reasoning: 'r' });
    await agreeModelBrief('mannyhold');
    const r = await new DesignBuildModelTool().execute({ name: 'Mannyhold', script: holdPy("ava_use_rigged('manny')", '(0.7, 0, 0.85)') }, {} as never);
    expect(r.success, r.output).toBe(true);
    const h = held(r.output);
    expect(h.drift).toBeLessThan(1e-4);
    expect(h.worst, r.output.match(/AVA_HOLD.*/)![0]).toBeLessThan(0.006);   // every finger and the thumb on the staff
    const out = join(dir, 'blender', 'mannyhold', 'unreal');
    expect(await attachedOff(out, 'SK_Mannyhold.fbx', r.output)).toBeLessThan(0.005);
  }, 900_000);
});
