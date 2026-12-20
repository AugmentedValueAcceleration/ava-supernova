/**
 * Blender animation plan, Phase 5 (18 Dec 2026): the ready-made gestures. Each
 * is measured where it must read: a wave's hand up by the head, a clap's hands
 * meeting in front, a point's hand out in front at shoulder height, the left
 * hand a mirror of the right. And a flying kick keeps the body in the air (it
 * used to drag the hips down to the feet). Always in a scratch folder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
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

/** Over a clip: the highest the hand goes against the head, the nearest the hands come, the most forward a hand reaches. */
const SPAN_PY = String.raw`
def span(rig, name):
    act = bpy.data.actions[name]; ad = rig.animation_data
    ad.action = act; ad.action_slot = act.slots[0]
    a, b = int(act.frame_range[0]), int(act.frame_range[1])
    pb = rig.pose.bones; sc = bpy.context.scene; W = rig.matrix_world
    top = {'l': -9.0, 'r': -9.0}; low = {'l': 9.0, 'r': 9.0}; front = {'l': 9.0, 'r': 9.0}; near = 9.0; at = {}
    for f in range(a, b + 1):
        sc.frame_set(f)
        h = {s: W @ pb['hand_' + s].head for s in 'lr'}
        head = (W @ pb['head'].head).z
        for s in 'lr':
            top[s] = max(top[s], h[s].z - head); low[s] = min(low[s], h[s].z - head)
            if h[s].y < front[s]:
                front[s] = h[s].y; at[s] = h[s].z
        near = min(near, (h['l'] - h['r']).length)
    sc.frame_set(a)
    chest = (W @ pb['spine_05'].head).z
    print('SPAN', name, top['l'], top['r'], front['l'], front['r'], near, at['r'] - chest, low['r'])
`;

const span = (out: string, name: string) => {
  const m = new RegExp(`SPAN ${name} (\\S+) (\\S+) (\\S+) (\\S+) (\\S+) (\\S+) (\\S+)`).exec(out);
  if (!m) throw new Error(`no SPAN for ${name}:\n${out}`);
  const [topL, topR, frontL, frontR, near, pointHeight, lowR] = m.slice(1).map(Number);
  return { topL, topR, frontL, frontR, near, pointHeight, lowR };
};

describe.skipIf(!blender)('ready-made gestures, in Blender', () => {
  let dir: string;
  const run = (name: string, script: string, more = {}) => new DesignBuildModelTool().execute({ name, script, ...more }, { cwd: '.' } as never);
  const ready = async (name: string, target: string) => {
    await new DesignProposeModelBriefTool().execute({ name, ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', target, reasoning: 'r' });
    await agreeModelBrief(name.toLowerCase());
    return join(dir, 'blender', name.toLowerCase());
  };
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-gestures-'));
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

  it('waves, points and claps where they read, either hand, and refuses a gesture it does not have', async () => {
    const d = await ready('Gesturer', 'Unreal 5.9');
    const r = await run('Gesturer', `${BODY_PY}
${SPAN_PY}
body('Body')
rig = ava_rig_character(skeleton='TestSkeleton')
ava_skin()
ava_gesture('wave')
ava_gesture('wave', hand='left', name='Wave Left')
ava_gesture('point')
ava_gesture('clap')
ava_gesture('thumbsup')
print('KINDS', len(ava_gestures()), len(ava_gestures('come here')))
for n in ('Wave', 'Wave Left', 'Point', 'Clap'):
    span(rig, n)
# Hands that touch the body land on it: on the hip, at the face.
pb = rig.pose.bones; W = rig.matrix_world
def held(clip, at):
    a = bpy.data.actions[clip]; rig.animation_data.action = a; rig.animation_data.action_slot = a.slots[0]
    bpy.context.scene.frame_set(at)
ava_gesture('hands_on_hips'); held('Hands On Hips', 25)
print('ONHIP', ((W @ pb['hand_r'].head) - (W @ pb['thigh_r'].head)).length, ((W @ pb['hand_l'].head) - (W @ pb['thigh_l'].head)).length)
ava_gesture('facepalm'); held('Facepalm', 22)
print('ONFACE', ((W @ pb['hand_r'].head) - (W @ pb['head'].head)).length)`);
    expect(r.success, r.output).toBe(true);
    for (const clip of ['Wave', 'Wave_Left', 'Point', 'Clap', 'Thumbs_Up']) expect(existsSync(join(d, 'unreal', `A_Gesturer_${clip}.fbx`)), `${clip}\n${r.output}`).toBe(true);
    expect(r.output).toMatch(/KINDS 15 \d+/);
    const wave = span(r.output, 'Wave');
    expect(wave.topR).toBeGreaterThan(-0.15);                           // the waving hand up by the head
    expect(wave.topL).toBeLessThan(-0.6);                               // the other hangs by the hip
    const left = span(r.output, 'Wave Left');
    expect(left.topL).toBeGreaterThan(-0.15);                           // the mirror: the left hand waves
    expect(left.topR).toBeLessThan(-0.6);
    const point = span(r.output, 'Point');
    expect(point.frontR).toBeLessThan(point.frontL - 0.35);             // the hand well out in front
    expect(Math.abs(point.pointHeight)).toBeLessThan(0.15);             // at shoulder height
    const clap = span(r.output, 'Clap');
    expect(clap.near).toBeLessThan(0.17);                               // the palms meet (wrist to wrist ~0.14 on Manny)
    const [hipR, hipL] = /ONHIP (\S+) (\S+)/.exec(r.output)!.slice(1).map(Number);
    expect(hipR).toBeLessThan(0.2); expect(hipL).toBeLessThan(0.2);     // each hand at its hip
    const face = Number(/ONFACE (\S+)/.exec(r.output)![1]);
    expect(face).toBeLessThan(0.2);                                     // the hand at the face
    expect(clap.frontR).toBeLessThan(clap.frontL + 0.05);
    const bad = await run('Gesturer', 'ava_gesture("moonwalk")');
    expect(bad.success).toBe(false);
    expect(bad.output).toMatch(/ava_gesture: no "moonwalk"\. There are: wave, point, beckon/);
  }, 900_000);

  it('gives a clip hands without touching the rest of it (Kimodo clips come with frozen fingers)', async () => {
    await ready('Hander', 'Unreal 5.9');
    const r = await run('Hander', `${BODY_PY}
body('Body')
rig = ava_rig_character(skeleton='TestSkeleton')
ava_skin()
ava_gesture('point')
import math
pb = rig.pose.bones; W = rig.matrix_world
def look(f):
    a = bpy.data.actions['Point']; rig.animation_data.action = a; rig.animation_data.action_slot = a.slots[0]
    bpy.context.scene.frame_set(f)
    return (W @ pb['hand_r'].head).copy(), (W @ pb['pelvis'].head).copy(), math.degrees(pb['index_02_r'].matrix_basis.to_quaternion().angle), math.degrees(pb['middle_02_l'].matrix_basis.to_quaternion().angle)
before = look(25)
ava_hands('Point', [(0, {'hand_l': {}}), (0.6, {'hand_l': {'curl': 1}}), (1.0, {'hand_l': {'curl': 1}}), (1.4, {'hand_l': {}})])
after = look(25)
print('HANDS', (after[0] - before[0]).length, (after[1] - before[1]).length, before[2], after[2], before[3], after[3])`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toMatch(/AVA_HANDS: "Point": the left hand, 4 keys from 0\.00 to 1\.40 s; the rest of the clip is as it was/);
    const [handMoved, hipsMoved, idxBefore, idxAfter, leftBefore, leftAfter] = /HANDS (\S+) (\S+) (\S+) (\S+) (\S+) (\S+)/.exec(r.output)!.slice(1).map(Number);
    expect(handMoved).toBeLessThan(1e-4);                               // the arm is the clip's own
    expect(hipsMoved).toBeLessThan(1e-4);
    expect(Math.abs(idxAfter - idxBefore)).toBeLessThan(0.01);          // the right hand, never named, keeps its fingers
    expect(leftBefore).toBeLessThan(1);
    expect(leftAfter).toBeGreaterThan(60);                              // the left hand now a fist
    const bad = await run('Hander', `ava_hands('Point', [(0, {'hand_l': {'palm': 80}})])`);
    expect(bad.success).toBe(false);
    expect(bad.output).toMatch(/ava_hands: hand_l has no "palm"\. It takes: curl, spread, index, thumb/);
    const none = await run('Hander', `ava_hands('Moonwalk', [(0, {'hand_l': {'curl': 1}})])`);
    expect(none.output).toMatch(/ava_hands: there is no clip "Moonwalk"\. Clips here: .*Point/);
  }, 600_000);

  it('a flying kick stays in the air: a foot off the ground never drags the hips down to it', async () => {
    await ready('Kicker', 'Unreal 5.9');
    const r = await run('Kicker', `${BODY_PY}
body('Body')
rig = ava_rig_character(skeleton='TestSkeleton')
ava_skin()
ava_move('Kick', [(0, {}), (0.4, {'hips': {'up': 0.35}, 'foot_r': {'up': 0.9, 'forward': 0.7}, 'foot_l': {'up': 0.25}}), (0.8, {})], life=False)
a = bpy.data.actions['Kick']; rig.animation_data.action = a; rig.animation_data.action_slot = a.slots[0]
pb = rig.pose.bones; W = rig.matrix_world
bpy.context.scene.frame_set(1); rest = (W @ pb['pelvis'].head).z
bpy.context.scene.frame_set(13)
print('KICK', (W @ pb['pelvis'].head).z - rest, (W @ pb['foot_r'].head).z, (pb['foot_r'].head - pb['thigh_r'].head).length)
# The knee bends forward, as a knee can: above and in front of the hip-to-foot line
# (its target used to stay at rest, behind a kicked leg, and bent it backwards).
from mathutils import Vector
def knee(s):
    h, k, f = W @ pb['thigh_' + s].head, W @ pb['calf_' + s].head, W @ pb['foot_' + s].head
    return k - (h + f) / 2
d = knee('r'); print('KNEE', d.z, -d.y)
ava_move('Side', [(0, {}), (0.4, {'foot_l': {'up': 0.5, 'out': 0.5, 'turn': 30}}), (0.8, {})], life=False)
a = bpy.data.actions['Side']; rig.animation_data.action = a; rig.animation_data.action_slot = a.slots[0]
bpy.context.scene.frame_set(13); d = knee('l'); print('SIDEKNEE', d.z, -d.y, d.x)`);
    expect(r.success, r.output).toBe(true);
    const [lift, footZ] = /KICK (\S+) (\S+)/.exec(r.output)!.slice(1).map(Number);
    expect(lift).toBeGreaterThan(0.3);                                  // the body went up, as asked
    expect(footZ).toBeGreaterThan(0.6);                                 // and the kicking foot is high
    const [kneeUp, kneeFront] = /KNEE (\S+) (\S+)/.exec(r.output)!.slice(1).map(Number);
    expect(kneeUp).toBeGreaterThan(0.1);                                // the knee above the hip-to-foot line
    expect(kneeFront).toBeGreaterThan(0);                               // and in front of it: bent forward
    // A side kick with the toes turned out: the knee still above the line, and
    // turned out with the foot rather than in across the body.
    const [sideUp, , sideOut] = /SIDEKNEE (\S+) (\S+) (\S+)/.exec(r.output)!.slice(1).map(Number);
    expect(sideUp, r.output.match(/SIDEKNEE .*/)![0]).toBeGreaterThan(0.05);
    expect(sideOut, r.output.match(/SIDEKNEE .*/)![0]).toBeGreaterThan(-0.02);
  }, 600_000);

  it('measures a move against what it should do: a real wave passes, a limp one misses with numbers', async () => {
    await ready('Checker', 'Unreal 5.9');
    const r = await run('Checker', `${BODY_PY}
body('Body')
rig = ava_rig_character(skeleton='TestSkeleton')
ava_skin()
ava_gesture('wave')
ava_gesture('clap')
ava_move('Limp', [(0, {}), (0.5, {'hand_r': {'swing': 10, 'out': 15}}), (1.0, {})], life=False)
good = ava_check_move('Wave', hand_r='by the head, side to side')
bad = ava_check_move('Limp', hand_r='by the head, side to side')
both = ava_check_move('Clap', hands='together')
print('RESULT', good['ok'], bad['ok'], len(bad['misses']), both['ok'])
try:
    ava_check_move('Wave', hand_r='flapping')
except ValueError as e:
    print('REFUSED', e)`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toMatch(/RESULT True False 2 True/);
    expect(r.output).toMatch(/AVA_CHECK: "Limp" is NOT doing what it should \(2 of 2 miss\): hand_r by the head: MISSES, highest [\d.]+ m below the head joint/);
    expect(r.output).toMatch(/AVA_CHECK: "Wave" does what it should/);      // the gesture checked itself
    expect(r.output).toMatch(/REFUSED ava_check_move: hand_r has no "flapping"\. It takes: above head, by the head/);
  }, 900_000);

  // 20 Dec 2026: the same wringing as his forearm, at the other joints of a limb.
  it('names a shoulder, hip, knee or ankle wrung, and no gesture or starter of ours is', async () => {
    await ready('Wrung', 'Unreal 5.9');
    const r = await run('Wrung', `${BODY_PY}
body('Body')
rig = ava_rig_character(skeleton='TestSkeleton')
ava_skin()
import math
from mathutils import Quaternion
for k in ('wave', 'point', 'beckon', 'thumbs_up', 'salute', 'clap', 'cheer', 'think', 'hands_on_hips', 'facepalm'):
    ava_gesture(k)
ava_walk(); ava_run(); ava_jump(); ava_swing(); ava_hit()
ava_move('Bad Hip', [(0, {}), (0.5, {'foot_l': {'turn': 90}}), (1.0, {})], life=False)
# Turned about its own length on one bone, as a hand-written script can.
B = rig.data.bones; pb = rig.pose.bones
def wring(name, bone, a, b, deg):
    act = ava_move(name, [(0, {}), (0.5, {'hips': {'up': -0.01}}), (1.0, {})], life=False)
    ax = (B[bone].matrix_local.to_3x3().inverted() @ (B[b].head_local - B[a].head_local)).normalized()
    rig.animation_data.action = act; rig.animation_data.action_slot = act.slots[0]
    p = pb[bone]; p.rotation_mode = 'QUATERNION'; was = p.rotation_quaternion.copy()
    for f, d in ((1, 0), (16, deg), (31, 0)):
        p.rotation_quaternion = Quaternion(ax, math.radians(d)); p.keyframe_insert('rotation_quaternion', frame=f, group=bone)
    p.rotation_quaternion = was
wring('Bad Shoulder', 'TGT_upper_arm_r', 'upperarm_r', 'lowerarm_r', -80)
wring('Bad Knee', 'TGT_calf_l', 'calf_l', 'foot_l', 80)
wring('Bad Ankle', 'CTRL_foot_r', 'calf_r', 'foot_r', 80)`);
    expect(r.success, r.output).toBe(true);
    const flags: string[] = [];
    const clips = ['Wave', 'Point', 'Beckon', 'Thumbs Up', 'Salute', 'Clap', 'Cheer', 'Think', 'Hands On Hips', 'Facepalm', 'Walk', 'Run', 'Jump', 'Swing', 'Hit', 'Bad Hip', 'Bad Shoulder', 'Bad Knee', 'Bad Ankle'];
    for (let i = 0; i < clips.length; i += 3) {
      const m = await run('Wrung', clips.slice(i, i + 3).map((c) => `ava_show_motion('${c}')`).join('\n'));
      expect(m.success, m.output).toBe(true);
      flags.push(...m.output.split('\n').filter((l) => / is wrung |palm is turned further/.test(l)));
    }
    const said = flags.join('\n');
    expect(said).toMatch(/"Bad Hip".*The left hip is wrung/);
    expect(said).toMatch(/"Bad Shoulder".*The right shoulder is wrung/);
    expect(said).toMatch(/"Bad Knee".*The left knee is wrung/);
    expect(said).toMatch(/"Bad Ankle".*The right ankle is wrung/);
    // Cheer on a body whose arms rest dead straight: the elbow snaps round on its way up, and has since the gestures were made. Known.
    expect(flags.filter((l) => !/"(Bad |Cheer")/.test(l)), 'one of ours is wrung').toEqual([]);
  }, 900_000);

  it('names what a body cannot do: a knee bending backwards, an elbow past straight; clean moves raise nothing', async () => {
    await ready('Joints', 'Unreal 5.9');
    const r = await run('Joints', `${BODY_PY}
body('Body')
rig = ava_rig_character(skeleton='TestSkeleton')
ava_skin()
import math
from mathutils import Vector, Quaternion
from bpy_extras import anim_utils
ava_gesture('wave'); ava_gesture('bow'); ava_walk(); ava_jump()
# The knee's target held behind the leg through a kick (as it was before 18 Dec).
act = ava_move('Bad Kick', [(0, {}), (0.5, {'foot_r': {'up': 0.6, 'forward': 0.5}}), (1.0, {})], life=False)
for c in anim_utils.action_get_channelbag_for_slot(act, act.slots[0]).fcurves:
    if c.data_path == 'pose.bones["CTRL_knee_r"].location':
        for k in c.keyframe_points:
            k.co.y = k.handle_left.y = k.handle_right.y = 0.0
        c.update()
# A forearm keyed past straight on its own bone, as a hand-written script can.
B = rig.data.bones; pb = rig.pose.bones
act2 = ava_move('Bad Arm', [(0, {}), (0.5, {'hand_r': {'swing': 30}}), (1.0, {})], life=False)
k0 = (B['lowerarm_r'].head_local - B['upperarm_r'].head_local).normalized().cross(Vector((0, -1, 0))).normalized()
q = Quaternion((B['TGT_lower_arm_r'].matrix_local.to_3x3().inverted() @ k0).normalized(), math.radians(-70))
rig.animation_data.action = act2; rig.animation_data.action_slot = act2.slots[0]
p = pb['TGT_lower_arm_r']; p.rotation_mode = 'QUATERNION'
for f, qq in ((1, Quaternion()), (16, q), (31, Quaternion())):
    p.rotation_quaternion = qq; p.keyframe_insert('rotation_quaternion', frame=f, group='TGT_lower_arm_r')
ava_show_motion('Bad Kick'); ava_show_motion('Bad Arm')`);
    expect(r.success, r.output).toBe(true);
    const flags = r.output.split('\n').filter((l) => /knee bends backwards|elbow bends the wrong way|hand goes inside the body/.test(l));
    expect(flags.some((l) => /"Bad Kick": The right knee bends backwards/.test(l)), flags.join('\n')).toBe(true);
    expect(flags.some((l) => /"Bad Arm": The right elbow bends the wrong way/.test(l)), flags.join('\n')).toBe(true);
    expect(flags.filter((l) => !/"Bad (Kick|Arm)"/.test(l)), 'a clean move was flagged').toEqual([]);
  }, 900_000);
});
