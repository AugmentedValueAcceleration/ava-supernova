/**
 * Blender animation plan, Phase 4 (17 Dec 2026): characters that move. The
 * starters built from key poses on the made-up body and test skeleton, then
 * measured the way an animator checks them: planted feet do not slide, no leg
 * snaps straight, a loop meets itself, and the numbers are near people's.
 * Always in a scratch folder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile, readFile, cp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { DesignBuildModelTool } from '../src/tools/blender/build-model.js';
import { DesignGetSkeletonTool } from '../src/tools/blender/skeletons.js';
import { STEP_SRC } from '../src/tools/blender/live-tools.js';
import { BLENDER_LOOK_PY } from '../src/tools/blender/look-py.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { DesignProposeModelBriefTool, agreeModelBrief, BRIEF_FIELDS } from '../src/tools/blender/model-brief.js';
import { UE5_BONES } from '../src/tools/blender/skeleton-facts.js';
import { BODY_PY, SKELETON_PY } from './blender-test-body.js';

const blender = await findBlender();

/** Measures a clip, frame by frame: what each foot does while it is down, how straight the legs get, the hips. */
const MEASURE_PY = String.raw`
def measure(rig, name):
    import json
    act = bpy.data.actions[name]; ad = rig.animation_data
    slot = next(s for s in act.slots)
    ad.action = act; ad.action_slot = slot
    a, b = int(act.frame_range[0]), int(act.frame_range[1])
    pb = rig.pose.bones; sc = bpy.context.scene
    leg = {}
    for s in 'lr':
        leg[s] = (rig.data.bones['MCH_thigh_' + s].head_local - rig.data.bones['MCH_calf_' + s].head_local).length + rig.data.bones['MCH_calf_' + s].length
    rows = []
    for f in range(a, b + 1):
        sc.frame_set(f)
        row = {'f': f, 'hips': list(rig.matrix_world @ pb['pelvis'].head)}
        for s in 'lr':
            row['foot_' + s] = list(rig.matrix_world @ pb['foot_' + s].head)
            row['ball_' + s] = list(rig.matrix_world @ pb['ball_' + s].head)
            row['stretch_' + s] = (pb['foot_' + s].head - pb['thigh_' + s].head).length / leg[s]
            row['hand_' + s] = list(rig.matrix_world @ pb['hand_' + s].head)
        rows.append(row)
    first = {p.name: p.matrix.copy() for p in pb}
    sc.frame_set(b)
    gap = max((first[p.name].translation - p.matrix.translation).length for p in pb) if act.use_cyclic else None
    import os
    with open(os.path.join(ASSET_DIR, 'measure_' + name + '.json'), 'w') as fh:
        json.dump({'rows': rows, 'fps': sc.render.fps / sc.render.fps_base, 'gap': gap, 'cyclic': act.use_cyclic}, fh)
`;

type Row = { f: number; hips: number[]; foot_l: number[]; foot_r: number[]; ball_l: number[]; ball_r: number[]; stretch_l: number; stretch_r: number; hand_l: number[]; hand_r: number[] };
const measured = async (d: string, name: string) => JSON.parse(await readFile(join(d, `measure_${name}.json`), 'utf-8')) as { rows: Row[]; fps: number; gap: number | null; cyclic: boolean };

describe.skipIf(!blender)('characters that move, in Blender', () => {
  let dir: string;
  const run = (name: string, script: string, more = {}) => new DesignBuildModelTool().execute({ name, script, ...more }, { cwd: '.' } as never);
  const ready = async (name: string, target: string) => {
    await new DesignProposeModelBriefTool().execute({ name, ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', target, reasoning: 'r' });
    await agreeModelBrief(name.toLowerCase());
    return join(dir, 'blender', name.toLowerCase());
  };
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-moves-'));
    process.env.AVA_CREATIVE_DIR = dir;
    const made = join(dir, 'made'); await mkdir(made, { recursive: true });
    await writeFile(join(made, 'skeleton.py'), SKELETON_PY, 'utf-8');
    await writeFile(join(made, 'bones.json'), JSON.stringify(UE5_BONES), 'utf-8');
    await new Promise<void>((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', join(made, 'skeleton.py'), '--', join(made, 'TestSkeleton.fbx'), join(made, 'bones.json')],
      { timeout: 120_000 }, (err, out) => (err || !String(out).includes('MADE') ? bad(err ?? new Error(String(out))) : ok())));
    const got = await new DesignGetSkeletonTool().execute({ file: join(made, 'TestSkeleton.fbx') }, {} as never);
    if (!got.success) throw new Error(got.output);
  }, 180_000);
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

  it('walks: feet planted, no leg snapping straight, a loop that meets itself, numbers near people\'s', async () => {
    const d = await ready('Walker', 'Unreal 5.9');
    const r = await run('Walker', `${BODY_PY}
${MEASURE_PY}
body('Body')
rig = ava_rig_character(skeleton='TestSkeleton')
ava_skin()
ava_walk()
measure(rig, 'Walk')`);
    expect(r.success, r.output).toBe(true);
    console.log(r.output.split('\n').join('\n'));
    const m = await measured(d, 'Walk');
    if (process.env.AVA_KEEP) await cp(d, join(process.env.AVA_KEEP, 'walker'), { recursive: true });
    expect(m.cyclic).toBe(true);
    expect(existsSync(join(d, 'unreal', 'A_Walker_Walk.fbx')), r.output).toBe(true);
    expect(r.output).not.toContain('A foot slides');
    expect(m.gap!).toBeLessThan(1e-4);
    const z = m.rows.map((x) => x.hips[2]);
    const bob = Math.max(...z) - Math.min(...z);
    expect(bob).toBeGreaterThan(0.025);
    expect(bob).toBeLessThan(0.06);
    expect(Math.max(...m.rows.map((x) => Math.max(x.stretch_l, x.stretch_r)))).toBeLessThan(0.99);
    // While a foot is flat on the ground it moves with the ground, one even speed.
    for (const s of ['l', 'r'] as const) {
      const low = Math.min(...m.rows.map((x) => x[`foot_${s}`][2]));
      const flat = m.rows.map((x, i) => [x, m.rows[i + 1]] as const).filter(([a, b]) => b && a[`foot_${s}`][2] < low + 0.002 && b[`foot_${s}`][2] < low + 0.002);
      const v = flat.map(([a, b]) => b[`ball_${s}`][1] - a[`ball_${s}`][1]);
      expect(v.length).toBeGreaterThan(5);
      for (const x of v) expect(Math.abs(x - v[0])).toBeLessThan(0.001);
    }
    expect(r.output).toMatch(/AVA_WALK: a step every 0\.5\d s/);
  }, 600_000);

  it('the other starters: run, idle, jump, fall, swing, hit', async () => {
    const d = await ready('Mover', 'Unreal 5.9');
    const r = await run('Mover', `${BODY_PY}
${MEASURE_PY}
body('Body')
rig = ava_rig_character(skeleton='TestSkeleton')
ava_skin()
for make, name in ((ava_run, 'Run'), (ava_idle, 'Idle'), (ava_jump, 'Jump'), (ava_fall, 'Fall'), (ava_swing, 'Swing'), (ava_hit, 'Hit')):
    make()
    measure(rig, name)
for name in ('Run', 'Jump', 'Swing'):
    ava_show_motion(name)`);
    expect(r.success, r.output).toBe(true);
    if (process.env.AVA_KEEP) await cp(d, join(process.env.AVA_KEEP, 'mover'), { recursive: true });
    console.log(r.output.split('\n').filter((l) => /AVA_|slides|"(Run|Idle|Jump|Fall|Swing|Hit)"/.test(l)).join('\n'));
    for (const clip of ['Run', 'Idle', 'Jump', 'Fall', 'Swing', 'Hit']) expect(existsSync(join(d, 'unreal', `A_Mover_${clip}.fbx`)), clip).toBe(true);
  }, 900_000);

  it('keeps a clip they tuned by hand, makes her own clip pose to pose, and says plainly what a pose cannot take', async () => {
    const d = await ready('Tuner', 'Unreal 5.9');
    const made = await run('Tuner', `${BODY_PY}
body('Body')
ava_rig_character(skeleton='TestSkeleton')
ava_skin()
ava_walk()`);
    expect(made.success, made.output).toBe(true);
    // Their own Blender: they lift the hips at one key of the walk, and save.
    const { execFileSync } = await import('node:child_process');
    execFileSync(blender!.path, ['-b', join(d, 'tuner.blend'), '--factory-startup', '--python-expr',
      'import bpy\nfrom bpy_extras import anim_utils\na = bpy.data.actions["Walk"]\nc = next(c for c in anim_utils.action_get_channelbag_for_slot(a, a.slots[0]).fcurves if c.data_path.endswith(\'["CTRL_hips"].location\') and c.array_index == 1)\nc.keyframe_points[2].co.y += 0.05\nbpy.ops.wm.save_mainfile()']);
    const again = await run('Tuner', 'ava_walk()');
    expect(again.success).toBe(false);
    expect(again.output).toMatch(/"Walk" is not as Ava left it: they tuned it by hand/);
    // Her own clip, pose to pose: the right hand comes up in a wave.
    const wave = await run('Tuner', `ava_move("Wave", [(0, {}), (0.4, {"hand_r": {"swing": 20, "out": 120, "elbow": 70}}), (0.8, {"hand_r": {"swing": 20, "out": 100, "elbow": 100, "palm": 80, "curl": 1}}), (1.2, {})])
rig = bpy.data.objects['Rig'] if 'Rig' in bpy.data.objects else [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
from bpy_extras import anim_utils
a = bpy.data.actions['Walk']; c = next(c for c in anim_utils.action_get_channelbag_for_slot(a, a.slots[0]).fcurves if c.data_path.endswith('["CTRL_hips"].location') and c.array_index == 1)
w = bpy.data.actions['Wave']; rig.animation_data.action = w; rig.animation_data.action_slot = w.slots[0]
bpy.context.scene.frame_set(13)
print('WAVE', rig.pose.bones['hand_r'].head.z, rig.pose.bones['head'].head.z, 'TUNED_KEPT', c.keyframe_points[2].co.y)
# The hand left out hangs by the body, nearer it than the rig's A-pose.
print('HANG', abs(rig.pose.bones['hand_l'].head.x), abs(rig.data.bones['hand_l'].head_local.x))
# At the fist (0.8 s, the fingers trailing a few frames), the finger joints are bent
# (the test body's fingers are stubs, so the joints are measured, not the fingertip).
import math
pb = rig.pose.bones
bpy.context.scene.frame_set(28)
print('FIST', math.degrees(pb['middle_02_r'].matrix_basis.to_quaternion().angle), math.degrees(pb['middle_02_l'].matrix_basis.to_quaternion().angle))`);
    expect(wave.success, wave.output).toBe(true);
    expect(wave.output).toMatch(/AVA_MOVE: "Wave", 1\.20 s at 30 frames a second, 4 poses, on the spot/);
    const [hand, head] = /WAVE ([\d.e-]+) ([\d.e-]+)/.exec(wave.output)!.slice(1).map(Number);
    expect(hand).toBeGreaterThan(head - 0.15);                          // the hand up by the head
    expect(wave.output).toMatch(/TUNED_KEPT/);
    expect(wave.output).toContain('a hand left out hangs relaxed');
    const [hangX, restX] = /HANG ([\d.e-]+) ([\d.e-]+)/.exec(wave.output)!.slice(1).map(Number);
    expect(hangX).toBeLessThan(restX - 0.05);
    const [fist, other] = /FIST ([\d.e-]+) ([\d.e-]+)/.exec(wave.output)!.slice(1).map(Number);
    expect(fist).toBeGreaterThan(60);                                   // a fist: ~95 degrees at the middle joint
    expect(other).toBeLessThan(1);                                      // the other hand's fingers untouched
    expect(existsSync(join(d, 'unreal', 'A_Tuner_Wave.fbx')), wave.output).toBe(true);
    const bad = await run('Tuner', 'ava_move("Bad", [(0, {"arm_l": {"up": 1}}), (1, {})])');
    expect(bad.success).toBe(false);
    expect(bad.output).toMatch(/"arm_l" is not a part a pose sets\. Parts: body, hips, chest, head, hand_l, hand_r, foot_l, foot_r/);
    const word = await run('Tuner', 'ava_move("Bad", [(0, {"hand_l": {"wink": 1}}), (1, {})])');
    expect(word.output).toMatch(/hand_l has no "wink"\. It takes: swing, out, elbow, forward, up, bend, tilt, palm, curl, spread, index, thumb, shrug/);
  }, 900_000);

  // 20 Dec 2026, seen in Unreal: a palm turned up rolled the whole forearm 135
  // degrees at the elbow and wrung the body, with the twist bones still.
  const TURNS_PY = String.raw`
def turns(rig, clip, frame):
    """Each joint's turn about the forearm, elbow to wrist, as the engines get it."""
    a = bpy.data.actions[clip]; rig.animation_data.action = a; rig.animation_data.action_slot = a.slots[0]
    bpy.context.scene.frame_set(frame)
    return {t[0]: _avm_turns_along(rig, rig, t[1], t[2]) for t in _avm_limbs(rig)['turns']}
def said(tag, v):
    import json
    print('GOT_' + tag + ' ' + json.dumps(v))
`;
  // The shared test skeleton's fingers are stubs at one point; with knuckles laid out
  // across the hand, the index to the front, there is a thumb side to measure from.
  const HAND_PY = SKELETON_PY.replace("    at = pos[p]\n", `    at = pos[p]
    w = n.split('_')[0]
    if w in ('index', 'middle', 'ring', 'pinky'):
        s = n[-1]; hd = (Vector(J['hand_' + s]) - Vector(J['lowerarm_' + s])).normalized()
        return Vector(J['hand_' + s]) + Vector((0, {'index': -0.03, 'middle': -0.01, 'ring': 0.01, 'pinky': 0.03}[w], 0)) + hd * {'me': 0.02, '01': 0.08, '02': 0.11, '03': 0.14}[n.split('_')[1][:2]]
`);
  const PALM = (n: number) => `[(0, {}), (1, {'hand_l': {'swing': 18, 'out': -26, 'elbow': 66, 'palm': ${n}}}), (2, {'hand_l': {'swing': 18, 'out': -26, 'elbow': 66, 'palm': ${n}}}), (3, {})]`;
  // Our own helpers on a saved model, in a Blender of its own (a build script cannot call them).
  const inside = async (d: string, blend: string, py: string) => {
    const f = join(dir, 'inside.py');
    await writeFile(f, `import bpy, json, collections, math\nJOB = collections.defaultdict(lambda: None)\nimport os\nASSET_DIR = os.getcwd()\n${STEP_SRC}\n${BLENDER_LOOK_PY}\n${TURNS_PY}\nrig = _ava_rig()\n${py}`, 'utf-8');
    return new Promise<string>((ok, bad) => execFile(blender!.path, ['-b', join(d, blend), '--python-exit-code', '3', '--python', f], { timeout: 300_000, maxBuffer: 1 << 26 },
      (e, out, err) => (e ? bad(new Error(`${out}\n${err}`)) : ok(String(out)))));
  };
  const got = (out: string, tag: string) => JSON.parse(new RegExp(`GOT_${tag} (.*)`).exec(out)![1]);

  it('a turned palm: the elbow only bends, the twist bones carry the turn to the wrist, the shoulder helps past 90', async () => {
    const d = await ready('Turner', 'Unreal 5.9');
    expect(HAND_PY).not.toBe(SKELETON_PY);
    const at = join(dir, 'made');
    await writeFile(join(at, 'hand.py'), HAND_PY, 'utf-8');
    await new Promise<void>((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', join(at, 'hand.py'), '--', join(at, 'HandSkeleton.fbx'), join(at, 'bones.json')],
      { timeout: 120_000 }, (err, out) => (err || !String(out).includes('MADE') ? bad(err ?? new Error(String(out))) : ok())));
    const kept = await new DesignGetSkeletonTool().execute({ file: join(at, 'HandSkeleton.fbx') }, {} as never);
    expect(kept.success, kept.output).toBe(true);
    const r = await run('Turner', `${BODY_PY}
body('Body')
ava_rig_character(skeleton='HandSkeleton')
ava_skin()
ava_move('Palm 60', ${PALM(60)}, loop=True, life=False)
ava_move('Palm 160', ${PALM(160)}, loop=True, life=False)
ava_show_motion('Palm 60')`);
    expect(r.success, r.output).toBe(true);
    const seen = await inside(d, 'turner.blend', "said('SMALL', turns(rig, 'Palm 60', 46)); said('FAR', turns(rig, 'Palm 160', 46))");
    for (const tag of ['SMALL', 'FAR']) {
      const t = got(seen, tag) as Record<string, number[]>;
      expect(Math.abs(t.L[0]), tag).toBeLessThan(0.5);                           // the elbow
      expect(Math.abs(t.L[t.L.length - 1]), tag).toBeLessThan(0.5);              // the wrist
      expect(Math.max(...t.R.map(Math.abs)), tag).toBeLessThan(0.5);             // the other arm
    }
    expect(Math.abs((got(seen, 'SMALL').L as number[]).reduce((a, b) => a + b, 0))).toBeCloseTo(60, 0);
    expect(r.output).toMatch(/"Palm 160".*the left arm is turned further than it goes with the elbow where it was, so the elbow swings round up to \d+ degrees/);
    expect(r.output).not.toMatch(/"Palm 60".*palm is turned/);
    expect(r.output).not.toContain('forearm is wrung');
    // In Unreal's own file: the same.
    await writeFile(join(dir, 'turns.py'), String.raw`
import bpy, sys, math
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=sys.argv[-1])
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); pb = rig.pose.bones
sc = bpy.context.scene; sc.frame_set(1)
names = ['upperarm_l', 'lowerarm_l', 'lowerarm_twist_01_l', 'lowerarm_twist_02_l', 'hand_l']
M = lambda: {n: pb[n].matrix.to_3x3().normalized() for n in names}
A = M(); ax = (pb['hand_l'].head - pb['lowerarm_l'].head).normalized(); sc.frame_set(46); Z = M()
T = {n: Z[n] @ A[n].inverted() for n in names}
def along(a, b):
    q = (T[a].inverted() @ T[b]).to_quaternion(); v = math.degrees(2 * math.atan2(q.x * ax.x + q.y * ax.y + q.z * ax.z, q.w))
    return (v + 180) % 360 - 180
print('FBX', along('lowerarm_l', 'lowerarm_twist_01_l'), along('lowerarm_l', 'lowerarm_twist_02_l'), along('lowerarm_l', 'hand_l'))`, 'utf-8');
    const out = await new Promise<string>((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', join(dir, 'turns.py'), '--', join(d, 'unreal', 'A_Turner_Palm_60.fbx')],
      { timeout: 120_000, maxBuffer: 1 << 26 }, (e, o) => (e ? bad(e) : ok(String(o)))));
    const [one, two, hand] = /FBX ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)/.exec(out)!.slice(1).map((x) => Math.abs(Number(x)));
    expect(hand).toBeCloseTo(60, 0);
    expect(two).toBeCloseTo(60, 0);                                              // the test skeleton's 02 is nearer the wrist
    expect(one).toBeGreaterThan(15); expect(one).toBeLessThan(45);
  }, 900_000);

  it('a character from before that: its clips stay as they are and are named, and one she makes again is right', async () => {
    const d = await ready('Elder', 'Unreal 5.9');
    const made = await run('Elder', `${BODY_PY}
body('Body')
ava_rig_character(skeleton='TestSkeleton')
ava_skin()
ava_move('Old Palm', ${PALM(120)}, loop=True, life=False)
ava_move('By Hand', ${PALM(60)}, loop=True)`);
    expect(made.success, made.output).toBe(true);
    const out = await inside(d, 'elder.blend', `
# As it was made before: no roll bones, the whole turn keyed at the elbow.
import math
from mathutils import Quaternion
def wring(name, deg):
    B = rig.data.bones; a = bpy.data.actions[name]
    ax = B['TGT_lower_arm_l'].matrix_local.to_3x3().inverted() @ (B['hand_l'].head_local - B['lowerarm_l'].head_local).normalized()
    q = Quaternion(ax, math.radians(deg))
    for c in _ava_curves(a):
        if c.data_path == 'pose.bones["TGT_lower_arm_l"].rotation_quaternion':
            for k in c.keyframe_points[1:3]:
                k.co.y = q[c.array_index]
            c.update()
wring('Old Palm', 120)
a = bpy.data.actions['Old Palm']; a['ava_print'] = _ava_clip_now(a)
for p in rig.pose.bones:
    for c in [c for c in p.constraints if c.name in ('Ava twist', 'Ava roll', 'Ava along')]:
        p.constraints.remove(c)
def work(eb):
    for e in [e for e in eb if e.name.startswith(('MCH_roll_', 'MCH_wrist_', 'TGT_lowerarm_twist'))]:
        eb.remove(e)
_ava_edit_bones(rig, work)
names = [b.name for b in rig.data.bones if not b.name.startswith(_AVC_TOOLS)]
keys = _ava_clip_now(a)
said('OLD', turns(rig, 'Old Palm', 46)); was = {n: rig.pose.bones[n].matrix.copy() for n in names}
said('RENEWED', _avc_renew(rig))
said('NEW', turns(rig, 'Old Palm', 46)); now = {n: rig.pose.bones[n].matrix.copy() for n in names}
said('MOVED', max(max((was[n].translation - now[n].translation).length, was[n].to_quaternion().rotation_difference(now[n].to_quaternion()).angle) for n in names))
said('SAME_KEYS', keys == _ava_clip_now(bpy.data.actions['Old Palm']))
said('AGAIN', _avc_renew(rig))
ava_move('By Hand', ${PALM(60)}, loop=True, replace=True, life=False)
said('AGAIN_MADE', turns(rig, 'By Hand', 46))
bpy.ops.wm.save_mainfile()`);
    expect(Math.abs(got(out, 'OLD').L[0])).toBeGreaterThan(110);
    expect(got(out, 'RENEWED')).toBe(true);
    expect(out).toMatch(/AVA_ARMS: .*where it wrings the arm: Old Palm\. They play as they did/);
    expect(Math.abs(got(out, 'NEW').L[0])).toBeGreaterThan(110);                  // hers to put right, not ours
    expect(got(out, 'MOVED')).toBeLessThan(2e-3);
    expect(got(out, 'SAME_KEYS')).toBe(true);
    expect(got(out, 'AGAIN')).toBe(false);
    expect(Math.abs(got(out, 'AGAIN_MADE').L[0])).toBeLessThan(0.5);
    const r = await run('Elder', "ava_show_motion('Old Palm')");
    expect(r.success, r.output).toBe(true);
    expect(r.output).toMatch(/The left forearm is wrung at the elbow from frame \d+ \(worst \d+ degrees/);
    expect(r.output).toContain('section="The forearm twists"');
    expect(r.output).not.toMatch(/right forearm is wrung/);
  }, 900_000);

  it('walks forward for root motion: the travel is on the root in the file for Unreal, and the feet stay planted in the world', async () => {
    const d = await ready('Strider', 'Unreal 5.9');
    const r = await run('Strider', `${BODY_PY}
body('Body')
ava_rig_character(skeleton='TestSkeleton')
ava_skin()
ava_walk(travel=True)
ava_walk(name='Walk In Place')`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toMatch(/AVA_MOVE: "Walk", [\d.]+ s at 30 frames a second, \d+ poses, loops, moves 1\.\d\d m forward \(root motion\)/);
    expect(r.output).not.toContain('A foot slides');
    expect(r.output).toMatch(/A_Strider_Walk\.fbx \([\d.]+ s, loops, moves 1\.\d\d m forward on its root bone\), A_Strider_Walk_In_Place\.fbx \([\d.]+ s, loops\)/);
    expect(r.output).toContain('tick Enable Root Motion on that clip in Unreal');
    // Each stands on its own in the Library: a card with a still from it and what it is.
    const cards = JSON.parse(await readFile(join(d, 'anims', 'cards.json'), 'utf-8')).cards as Array<Record<string, unknown>>;
    expect(cards.map((c) => c.name).sort()).toEqual(['Walk', 'Walk In Place']);
    const card = cards.find((c) => c.name === 'Walk')!;
    expect(card).toMatchObject({ loop: true, skeleton: 'Unreal 5 (Manny / Quinn)', fbx: 'unreal/A_Strider_Walk.fbx', preview: 'anims/Walk.png' });
    expect(card.travel_m as number).toBeGreaterThan(1.2);
    expect(cards.find((c) => c.name === 'Walk In Place')).toMatchObject({ travel_m: 0, fbx: 'unreal/A_Strider_Walk_In_Place.fbx' });
    for (const c of cards) {
      // A still from the clip: a picture every surface shows.
      const still = await readFile(join(d, c.preview as string));
      expect(still.subarray(1, 4).toString(), String(c.preview)).toBe('PNG');
      expect(still.length, String(c.preview)).toBeGreaterThan(2000);
      expect(still[25], `${c.preview} is see-through (it sits on the card itself)`).toBe(6);
    }
    if (process.env.AVA_KEEP) await cp(d, join(process.env.AVA_KEEP, 'strider'), { recursive: true });
    // Read back the way Unreal reads it: a fresh Blender importing the clip's file.
    const READ = String.raw`
import bpy, sys, json
bpy.ops.wm.read_factory_settings(use_empty=True)
out = {}
for f in sys.argv[sys.argv.index('--') + 1:]:
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    bpy.ops.import_scene.fbx(filepath=f)
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    a, b = [int(x) for x in rig.animation_data.action.frame_range]
    sc = bpy.context.scene; rows = []
    for fr in range(a, b + 1):
        sc.frame_set(fr)
        rows.append({'root': list(rig.matrix_world.translation), 'ball_l': list(rig.matrix_world @ rig.pose.bones['ball_l'].head)})
    out[f.split('A_Strider_')[-1]] = rows
print('READ ' + json.dumps(out))`;
    await writeFile(join(dir, 'read.py'), READ, 'utf-8');
    const got = await new Promise<string>((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', join(dir, 'read.py'), '--',
      join(d, 'unreal', 'A_Strider_Walk.fbx'), join(d, 'unreal', 'A_Strider_Walk_In_Place.fbx')], { timeout: 120_000, maxBuffer: 1 << 26 }, (e, out) => (e ? bad(e) : ok(String(out)))));
    const read = JSON.parse(/READ (\{.*\})/.exec(got)![1]) as Record<string, { root: number[]; ball_l: number[] }[]>;
    const walk = read['Walk.fbx'], still = read['Walk_In_Place.fbx'];
    const went = (rows: { root: number[] }[]) => Math.hypot(...[0, 1, 2].map((i) => rows[rows.length - 1].root[i] - rows[0].root[i]));
    expect(went(walk)).toBeGreaterThan(1.2);                              // one stride, about 1.4 m
    expect(went(walk)).toBeLessThan(1.6);
    expect(went(still)).toBeLessThan(1e-3);
    // And the clip made after one that travels stands at home, not where that one ended.
    expect(Math.hypot(...still[0].root)).toBeLessThan(1e-3);
    // The left foot's flat part of the step: still in the world while the root goes on.
    const low = Math.min(...walk.map((x) => x.ball_l[2]));
    const down = walk.filter((x) => x.ball_l[2] < low + 0.005).map((x) => x.ball_l);
    expect(down.length).toBeGreaterThan(8);
    for (const p of down) expect(Math.hypot(p[0] - down[0][0], p[1] - down[0][1])).toBeLessThan(0.02);
  }, 900_000);
});
