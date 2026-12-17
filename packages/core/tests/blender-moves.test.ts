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
    await new DesignProposeModelBriefTool().execute({ name, ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), target, reasoning: 'r' });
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
    const wave = await run('Tuner', `ava_move("Wave", [(0, {}), (0.4, {"hand_r": {"swing": 20, "out": 120, "elbow": 70}}), (0.8, {"hand_r": {"swing": 20, "out": 100, "elbow": 100}}), (1.2, {})])
rig = bpy.data.objects['Rig'] if 'Rig' in bpy.data.objects else [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
from bpy_extras import anim_utils
a = bpy.data.actions['Walk']; c = next(c for c in anim_utils.action_get_channelbag_for_slot(a, a.slots[0]).fcurves if c.data_path.endswith('["CTRL_hips"].location') and c.array_index == 1)
w = bpy.data.actions['Wave']; rig.animation_data.action = w; rig.animation_data.action_slot = w.slots[0]
bpy.context.scene.frame_set(13)
print('WAVE', rig.pose.bones['hand_r'].head.z, rig.pose.bones['head'].head.z, 'TUNED_KEPT', c.keyframe_points[2].co.y)`);
    expect(wave.success, wave.output).toBe(true);
    expect(wave.output).toMatch(/AVA_MOVE: "Wave", 1\.20 s at 30 frames a second, 4 poses, on the spot/);
    const [hand, head] = /WAVE ([\d.e-]+) ([\d.e-]+)/.exec(wave.output)!.slice(1).map(Number);
    expect(hand).toBeGreaterThan(head - 0.15);                          // the hand up by the head
    expect(wave.output).toMatch(/TUNED_KEPT/);
    expect(existsSync(join(d, 'unreal', 'A_Tuner_Wave.fbx')), wave.output).toBe(true);
    const bad = await run('Tuner', 'ava_move("Bad", [(0, {"arm_l": {"up": 1}}), (1, {})])');
    expect(bad.success).toBe(false);
    expect(bad.output).toMatch(/"arm_l" is not a part a pose sets\. Parts: hips, chest, head, hand_l, hand_r, foot_l, foot_r/);
    const word = await run('Tuner', 'ava_move("Bad", [(0, {"hand_l": {"bend": 1}}), (1, {})])');
    expect(word.output).toMatch(/hand_l has no "bend"\. It takes: swing, out, elbow, forward, up/);
  }, 900_000);
});
