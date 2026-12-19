/**
 * Blender animation plan, Phase 5 part 2 (17 Dec 2026): a clip made elsewhere
 * brought onto a character, to be tuned like Ava's own. The clip here is one
 * Ava made on another character and wrote for Unreal (so it is a real engine
 * file, in centimetres), brought onto a second character: on the same
 * skeleton, and with every bone renamed (another skeleton, matched by role).
 * Checked the way it matters: the file that goes to the engine, read back
 * frame by frame against the clip it came from. Always in a scratch folder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile, copyFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { DesignBuildModelTool } from '../src/tools/blender/build-model.js';
import { DesignGetSkeletonTool } from '../src/tools/blender/skeletons.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { DesignProposeModelBriefTool, agreeModelBrief, BRIEF_FIELDS } from '../src/tools/blender/model-brief.js';
import { UE5_BONES } from '../src/tools/blender/skeleton-facts.js';
import { SKELETON_PY } from './blender-test-body.js';

const blender = await findBlender();

/** Another program's names for the same bones: Blender-style, sides as .L / .R. */
const RENAME: Record<string, string> = {
  pelvis: 'Hips', spine_01: 'Spine', spine_02: 'Chest', spine_03: 'Chest.001', spine_04: 'Chest.002', spine_05: 'UpperChest', neck_01: 'Neck', head: 'Head',
  clavicle_l: 'Shoulder.L', upperarm_l: 'UpperArm.L', lowerarm_l: 'ForeArm.L', hand_l: 'Hand.L', thigh_l: 'Thigh.L', calf_l: 'Shin.L', foot_l: 'Foot.L', ball_l: 'Toe.L',
  clavicle_r: 'Shoulder.R', upperarm_r: 'UpperArm.R', lowerarm_r: 'ForeArm.R', hand_r: 'Hand.R', thigh_r: 'Thigh.R', calf_r: 'Shin.R', foot_r: 'Foot.R', ball_r: 'Toe.R',
};

/** A copy of a clip file with its bones renamed (the rest numbered), written in metres as Blender writes. */
const RENAME_PY = String.raw`
import bpy, sys, json
src, out, names = sys.argv[sys.argv.index('--') + 1:]
names = json.loads(names)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=src)
rig = max((o for o in bpy.data.objects if o.type == 'ARMATURE'), key=lambda r: len(r.data.bones))
i = 0
for b in list(rig.data.bones):
    if b.name in names:
        b.name = names[b.name]
    else:
        i += 1; b.name = f'Extra{i:03d}'
rig.name = 'Armature'
bpy.ops.object.select_all(action='DESELECT'); rig.select_set(True); bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.fbx(filepath=out, use_selection=True, object_types={'ARMATURE'}, add_leaf_bones=False, bake_anim=True,
                         bake_anim_use_all_actions=False, bake_anim_use_nla_strips=False, bake_anim_force_startend_keying=True)
print('RENAMED')
`;

/** Where the main joints are, frame by frame, in metres: {file: {bone: [[x, y, z] per frame]}}. */
const PATHS_PY = String.raw`
import bpy, sys, json
args = sys.argv[sys.argv.index('--') + 1:]
out = {}
for f, names in zip(args[0::2], args[1::2]):
    names = json.loads(names)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=f)
    rig = max((o for o in bpy.data.objects if o.type == 'ARMATURE'), key=lambda r: len(r.data.bones))
    a = rig.animation_data.action
    lo, hi = int(round(a.frame_range[0])), int(round(a.frame_range[1]))
    got = {n: [] for n in names}
    for fr in range(lo, hi + 1):
        bpy.context.scene.frame_set(fr)
        for n, m in names.items():
            got[n].append(list(rig.matrix_world @ rig.pose.bones[m].head))
    out[f.replace('\\', '/').split('/')[-1]] = got
print('PATHS ' + json.dumps(out))
`;

const JOINTS = ['pelvis', 'head', 'hand_l', 'hand_r', 'lowerarm_l', 'lowerarm_r', 'foot_l', 'foot_r', 'calf_l', 'calf_r'];
type Paths = Record<string, Record<string, number[][]>>;

const blenderRun = (script: string, args: string[]) => new Promise<string>((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', script, '--', ...args],
  { timeout: 300_000, maxBuffer: 1 << 27 }, (e, out) => (e ? bad(e) : ok(String(out)))));

/** The farthest any main joint is from where the clip had it, in metres, after both start at the same place. */
function worstGap(a: Record<string, number[][]>, b: Record<string, number[][]>) {
  let worst = 0;
  const frames = Math.min(a.pelvis.length, b.pelvis.length);
  for (const n of JOINTS) {
    for (let i = 0; i < frames; i++) worst = Math.max(worst, Math.hypot(...a[n][i].map((x, k) => x - b[n][i][k])));
  }
  return worst;
}

describe.skipIf(!blender)('a clip made elsewhere, brought onto a character, in Blender', () => {
  let dir: string;
  let made: string;
  const run = (name: string, script: string) => new DesignBuildModelTool().execute({ name, script }, { cwd: '.' } as never);
  const brief = async (name: string, slug: string) => {
    await new DesignProposeModelBriefTool().execute({ name, ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', target: 'Unreal 5.9', reasoning: 'r' });
    await agreeModelBrief(slug);
  };
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-bring-'));
    process.env.AVA_CREATIVE_DIR = dir;
    made = join(dir, 'made'); await mkdir(made, { recursive: true });
    await writeFile(join(made, 'skeleton.py'), SKELETON_PY, 'utf-8');
    await writeFile(join(made, 'bones.json'), JSON.stringify(UE5_BONES), 'utf-8');
    await new Promise<void>((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', join(made, 'skeleton.py'), '--', join(made, 'TestSkeleton.fbx'), join(made, 'bones.json')],
      { timeout: 120_000 }, (err, out) => (err || !String(out).includes('MADE') ? bad(err ?? new Error(String(out))) : ok())));
    const got = await new DesignGetSkeletonTool().execute({ file: join(made, 'TestSkeleton.fbx') }, {} as never);
    if (!got.success) throw new Error(got.output);
    // The clip: Ava's walk on one character, written for Unreal.
    await brief('Maker', 'maker');
    const r = await run('Maker', `ava_use_rigged('TestSkeleton')
ava_walk()`);
    if (!r.success) throw new Error(r.output);
    await mkdir(join(dir, 'clips'), { recursive: true });
    await copyFile(join(dir, 'blender', 'maker', 'unreal', 'A_Maker_Walk.fbx'), join(dir, 'clips', 'A_Maker_Walk.fbx'));
    await writeFile(join(made, 'rename.py'), RENAME_PY, 'utf-8');
    await writeFile(join(made, 'paths.py'), PATHS_PY, 'utf-8');
    const out = await blenderRun(join(made, 'rename.py'), [join(dir, 'clips', 'A_Maker_Walk.fbx'), join(dir, 'clips', 'Other_Walk.fbx'), JSON.stringify(RENAME)]);
    if (!out.includes('RENAMED')) throw new Error(out);
  }, 600_000);
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

  it('on the same skeleton: every bone by name, thinned to few keys, and the file for Unreal moves as the clip did', async () => {
    await brief('Taker', 'taker');
    const r = await run('Taker', `ava_use_rigged('TestSkeleton')
ava_bring_clip('A_Maker_Walk', name='Walk')`);
    expect(r.success, r.output).toBe(true);
    const line = /AVA_CLIP: (.*)/.exec(r.output)?.[1] ?? '';
    expect(line).toMatch(/"Walk" from A_Maker_Walk\.fbx: 1\.\d\d s at 30 frames a second, (\d+) frames brought down to (\d+) keys on a control/);
    const [, frames, keys] = /(\d+) frames brought down to (\d+) keys/.exec(line)!;
    expect(Number(keys)).toBeLessThan(Number(frames));
    expect(line).toContain('loops');
    expect(line).toContain('the same skeleton as the character');
    expect(r.output).toMatch(/A_Taker_Walk\.fbx/);
    const read = await blenderRun(join(made, 'paths.py'), [
      join(dir, 'clips', 'A_Maker_Walk.fbx'), JSON.stringify(Object.fromEntries(JOINTS.map((n) => [n, n]))),
      join(dir, 'blender', 'taker', 'unreal', 'A_Taker_Walk.fbx'), JSON.stringify(Object.fromEntries(JOINTS.map((n) => [n, n]))),
    ]);
    const paths = JSON.parse(/PATHS (\{.*\})/.exec(read)![1]) as Paths;
    const gap = worstGap(paths['A_Maker_Walk.fbx'], paths['A_Taker_Walk.fbx']);
    expect(gap, `${(gap * 100).toFixed(1)} cm`).toBeLessThan(0.035);
    // Its Library card says where it came from.
    const cards = JSON.parse(await readFile(join(dir, 'blender', 'taker', 'anims', 'cards.json'), 'utf-8')) as { cards: Array<{ name: string; from?: string }> };
    expect(cards.cards.find((c) => c.name === 'Walk')?.from).toBe('A_Maker_Walk.fbx');
    // A clip from elsewhere (Kimodo's) comes with frozen fingers: hands go on
    // it alone, its own finger keys replaced, the body as it came, and its loop
    // still meeting itself.
    const hands = await run('Taker', `import math
rig = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]; pb = rig.pose.bones
a = bpy.data.actions['Walk']; rig.animation_data.action = a; rig.animation_data.action_slot = a.slots[0]
def at(f):
    bpy.context.scene.frame_set(f)
    return (rig.matrix_world @ pb['pelvis'].head).copy(), math.degrees(pb['middle_02_r'].matrix_basis.to_quaternion().angle)
hips0, _ = at(13)
ava_hands('Walk', [(0, {'hand_r': {}}), (0.3, {'hand_r': {'curl': 1}}), (0.6, {'hand_r': {}})])
a = bpy.data.actions['Walk']; rig.animation_data.action = a; rig.animation_data.action_slot = a.slots[0]
hips1, fist = at(13)
first = [math.degrees(pb[n].matrix_basis.to_quaternion().angle) for n in ('middle_02_r',) for _ in [bpy.context.scene.frame_set(int(a.frame_range[0]))]][0]
last = [math.degrees(pb[n].matrix_basis.to_quaternion().angle) for n in ('middle_02_r',) for _ in [bpy.context.scene.frame_set(int(a.frame_range[1]))]][0]
print('BROUGHT_HANDS', (hips1 - hips0).length, fist, abs(first - last))`);
    expect(hands.success, hands.output).toBe(true);
    expect(hands.output).toMatch(/AVA_HANDS: "Walk": the right hand, 4 keys/);   // the loop's closing key added
    const [hipsMoved, fist, seam] = /BROUGHT_HANDS (\S+) (\S+) (\S+)/.exec(hands.output)!.slice(1).map(Number);
    expect(hipsMoved).toBeLessThan(1e-4);
    expect(fist).toBeGreaterThan(60);
    expect(seam).toBeLessThan(0.5);
  }, 900_000);

  it('on a skeleton with other names: matched by role, the bones with no partner named, and it still moves as the clip did', async () => {
    await brief('Other Taker', 'other-taker');
    const r = await run('Other Taker', `ava_use_rigged('TestSkeleton')
ava_bring_clip('Other_Walk', name='Walk')`);
    expect(r.success, r.output).toBe(true);
    const line = /AVA_CLIP: (.*)/.exec(r.output)?.[1] ?? '';
    expect(line).toContain('another skeleton, matched by role');
    expect(line).toMatch(/Hips -> pelvis/);
    expect(line).toMatch(/left at rest: /);
    const back = Object.fromEntries(JOINTS.map((n) => [n, RENAME[n]]));
    const read = await blenderRun(join(made, 'paths.py'), [
      join(dir, 'clips', 'Other_Walk.fbx'), JSON.stringify(back),
      join(dir, 'blender', 'other-taker', 'unreal', 'A_Other_Taker_Walk.fbx'), JSON.stringify(Object.fromEntries(JOINTS.map((n) => [n, n]))),
    ]);
    const paths = JSON.parse(/PATHS (\{.*\})/.exec(read)![1]) as Paths;
    const gap = worstGap(paths['Other_Walk.fbx'], paths['A_Other_Taker_Walk.fbx']);
    expect(gap, `${(gap * 100).toFixed(1)} cm`).toBeLessThan(0.05);
  }, 900_000);
});
