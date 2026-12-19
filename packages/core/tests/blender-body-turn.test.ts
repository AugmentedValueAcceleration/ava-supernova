/**
 * The whole body turns (18 Dec 2026): a jumping roundhouse could not spin.
 * The hips' twist turned the hips alone, the feet stayed placed the way the
 * body first faced, and a turn stored as a rotation went the short way round.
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

/** Read an exported clip back in and say how far its root turned, halfway and at the end. */
const READ_FBX_PY = String.raw`import bpy, sys, math
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=sys.argv[sys.argv.index('--') + 1])
arm = [o for o in bpy.context.scene.objects if o.type == 'ARMATURE'][0]
act = arm.animation_data.action
a, b = int(act.frame_range[0]), int(act.frame_range[1])
sc = bpy.context.scene; yaw = []
for f in range(a, b + 1):
    sc.frame_set(f)
    M = arm.matrix_world @ arm.pose.bones['pelvis'].matrix
    v = M.to_3x3() @ __import__('mathutils').Vector((0, 0, 1))
    yaw.append(math.atan2(v.x, -v.y))
import numpy as np
t = np.degrees(np.unwrap(np.array(yaw))); t -= t[0]
print('FBXTURN', float(np.abs(t).max()), float(t[-1]))
`;

describe.skipIf(!blender)('the whole body turns', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-turn-'));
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

  it('spins a full turn the long way, keeps it, kicks out to the turned side, checks it, and takes it to Unreal', async () => {
    await new DesignProposeModelBriefTool().execute({ name: 'Spinner', ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', target: 'Unreal 5.9', reasoning: 'r' });
    await agreeModelBrief('spinner');
    const d = join(dir, 'blender', 'spinner');
    const r = await new DesignBuildModelTool().execute({ name: 'Spinner', script: `${BODY_PY}
import math
body('Body')
rig = ava_rig_character(skeleton='TestSkeleton')
ava_skin()
kick = {"foot_r": {"up": 0.75, "out": 0.6}, "foot_l": {"up": 0.25}, "hips": {"up": 0.3}}
ava_move("Spin Kick", [(0, {}), (0.3, {"hips": {"up": -0.08}}), (0.6, {**kick, "body": {"turn": 200}}),
                       (0.8, {**kick, "body": {"turn": 330}}), (1.1, {"body": {"turn": 360}}), (1.5, {})])
ava_move("Twist Only", [(0, {}), (0.5, {"hips": {"twist": 65}, "foot_r": {"up": 0.4}}), (1.0, {})])
ava_move("Spin", [(0, {}), (1.0, {"body": {"turn": 360}})])   # a turn on the spot, round and round
r1 = ava_check_move("Spin Kick", body="spins", foot_r="off the ground, out to the side")
r2 = ava_check_move("Twist Only", body="spins")
r3 = ava_check_move("Twist Only", body="still")
a = bpy.data.actions["Spin Kick"]; ad = rig.animation_data; ad.action = a; ad.action_slot = a.slots[0]
fps = bpy.context.scene.render.fps
def yaw(t):
    bpy.context.scene.frame_set(1 + round(t * fps)); return math.degrees(rig.rotation_euler.z)   # the keyed angle: past 180 it does not wrap
print('RESULT', r1['ok'], r2['ok'], r3['ok'], round(yaw(0)), round(yaw(0.6)), round(yaw(1.5)))` }, { cwd: '.' } as never);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toMatch(/AVA_MOVE: "Spin Kick", [^;]*, on the spot, the body turns 360/);   // a kick: done once, not looped
    expect(r.output).toMatch(/AVA_MOVE: "Spin", [^;]*, loops, on the spot, the body turns 360/);
    expect(r.output).not.toMatch(/slows to a stop/);                                          // the looping spin turns evenly
    const [spins, twistSpins, twistStill, rest, mid, end] = /RESULT (\S+) (\S+) (\S+) (\S+) (\S+) (\S+)/.exec(r.output)!.slice(1);
    expect(spins, r.output).toBe('True');             // the body's turn: a spin, with the kick out to the turned side
    expect(twistSpins).toBe('False');                 // the hips' twist alone is not a spin
    expect(twistStill).toBe('True');
    expect(Number(rest)).toBe(0);                     // it starts facing the way it faced
    expect(Number(mid)).toBeCloseTo(200, -1);         // the long way round: 200, not -160
    expect(Number(end)).toBeCloseTo(360, -1);         // left out at the end, it keeps the turn

    const bad = await new DesignBuildModelTool().execute({ name: 'Spinner', script: 'ava_move("Bad", [(0, {}), (1, {"body": {"spin": 90}})])' }, { cwd: '.' } as never);
    expect(bad.success).toBe(false);
    expect(bad.output).toMatch(/body has no "spin"\. It takes: turn/);
    const fbx = join(d, 'unreal', 'A_Spinner_Spin_Kick.fbx');
    expect(existsSync(fbx), r.output).toBe(true);
    const read = join(dir, 'made', 'read.py'); await writeFile(read, READ_FBX_PY, 'utf-8');
    const out = await new Promise<string>((res, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', read, '--', fbx],
      { timeout: 120_000 }, (err, o) => (err ? bad(err) : res(String(o)))));
    const [most, last] = /FBXTURN (\S+) (\S+)/.exec(out)!.slice(1).map(Number);
    expect(most, out).toBeGreaterThan(340);           // the whole spin reaches Unreal
    expect(Math.abs(last - 360)).toBeLessThan(10);
  }, 900_000);
});
