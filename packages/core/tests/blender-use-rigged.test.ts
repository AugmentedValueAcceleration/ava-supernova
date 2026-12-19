/**
 * Blender animation plan, Phase 5 (17 Dec 2026): a character that is already
 * rigged is used AS IT IS (his call: Manny and Quinn from his own Unreal when
 * there is no character, and anyone's own rigged character). Ava's controls go
 * on top; the skeleton, body and skinning are never changed, so what is made
 * on it plays on everything that shares the skeleton. Checked the way it
 * matters: the file that goes to the engine, read back in a fresh Blender,
 * against the file it came from. Always in a scratch folder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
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

/** Each file's skeleton at rest (in metres, whatever the file's units) and its body's points. */
const READ_PY = String.raw`
import bpy, sys, json
out = {}
for f in sys.argv[sys.argv.index('--') + 1:]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=f)
    rig = max((o for o in bpy.data.objects if o.type == 'ARMATURE'), key=lambda r: len(r.data.bones))
    bpy.context.view_layer.update()
    m = rig.matrix_world
    bones = {b.name: [list(m @ b.head_local), [list(r) for r in (m.to_3x3().normalized() @ b.matrix_local.to_3x3())]] for b in rig.data.bones}
    pts = []
    for o in bpy.data.objects:
        if o.type == 'MESH' and any(x.type == 'ARMATURE' for x in o.modifiers):
            mw = o.matrix_world
            pts += [list(mw @ v.co) for v in o.data.vertices]
    acts = [a for a in bpy.data.actions]
    out[f.replace('\\', '/').split('/')[-1]] = {'bones': bones, 'points': pts, 'frames': (acts[0].frame_range[1] - acts[0].frame_range[0]) if acts else None}
print('READ ' + json.dumps(out))
`;

type Read = Record<string, { bones: Record<string, [number[], number[][]]>; points: number[][]; frames: number | null }>;

/** Unreal's own files come in as an empty scaled to 0.01 holding a skeleton
 * and body in centimetres (SKM_Manny, 17 Dec 2026): the test body put in the
 * scene that way. */
const UNREAL_LAYOUT = `import bpy, os
from mathutils import Matrix
bpy.ops.import_scene.fbx(filepath=os.path.join(SKELETONS_DIR, 'TestSkeleton.fbx'))
rig = max((o for o in bpy.data.objects if o.type == 'ARMATURE'), key=lambda r: len(r.data.bones))
body = [o for o in bpy.data.objects if o.type == 'MESH']
for o in body:
    w = o.matrix_world.copy(); o.parent = None; o.data.transform(Matrix.Scale(100.0, 4) @ w); o.matrix_world = Matrix.Identity(4)
w = rig.matrix_world.copy(); rig.parent = None; rig.data.transform(Matrix.Scale(100.0, 4) @ w); rig.matrix_world = Matrix.Identity(4)
for o in [o for o in bpy.data.objects if o.type == 'EMPTY']:
    bpy.data.objects.remove(o)
top = bpy.data.objects.new('SKM_Test', None); bpy.context.scene.collection.objects.link(top)
top.scale = (0.01, 0.01, 0.01)
rig.parent = top
for o in body:
    o.parent = rig; o.matrix_parent_inverse = Matrix.Identity(4); o.matrix_basis = Matrix.Identity(4)
bpy.context.view_layer.update()
ava_use_rigged()
ava_walk()
ava_swing()`;

/** Read files back in a fresh Blender. */
const readBack = (dir: string, files: string[]) => new Promise<Read>((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', join(dir, 'read.py'), '--', ...files],
  { timeout: 180_000, maxBuffer: 1 << 27 }, (e, out) => (e ? bad(e) : ok(JSON.parse(/READ (\{.*\})/.exec(String(out))![1]) as Read))));

/** Bones that are not where they were, or not turned as they were. */
const bonesOff = (was: Read[string], now: Read[string]) => {
  const off: string[] = [];
  for (const n of Object.keys(was.bones)) {
    const b = now.bones[n];
    if (!b) { off.push(`${n} missing`); continue; }
    const dp = Math.hypot(...b[0].map((x, i) => x - was.bones[n][0][i]));
    const dr = Math.max(...b[1].flat().map((x, i) => Math.abs(x - was.bones[n][1].flat()[i])));
    if (dp > 1e-3 || dr > 1e-3) off.push(`${n} moved ${dp.toFixed(4)} m / turned ${dr.toFixed(4)}`);
  }
  return off;
};

describe.skipIf(!blender)('a rigged character used as it is, in Blender', () => {
  let dir: string;
  let made: string;
  const run = (name: string, script: string) => new DesignBuildModelTool().execute({ name, script }, { cwd: '.' } as never);
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-rigged-'));
    process.env.AVA_CREATIVE_DIR = dir;
    made = join(dir, 'made'); await mkdir(made, { recursive: true });
    await writeFile(join(made, 'skeleton.py'), SKELETON_PY, 'utf-8');
    await writeFile(join(dir, 'read.py'), READ_PY, 'utf-8');
    await writeFile(join(made, 'bones.json'), JSON.stringify(UE5_BONES), 'utf-8');
    await new Promise<void>((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', join(made, 'skeleton.py'), '--', join(made, 'TestSkeleton.fbx'), join(made, 'bones.json')],
      { timeout: 120_000 }, (err, out) => (err || !String(out).includes('MADE') ? bad(err ?? new Error(String(out))) : ok())));
    const got = await new DesignGetSkeletonTool().execute({ file: join(made, 'TestSkeleton.fbx') }, {} as never);
    if (!got.success) throw new Error(got.output);
  }, 180_000);
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

  it('gets Ava\'s controls and moves, and the file for Unreal is the same skeleton and body it came from', async () => {
    await new DesignProposeModelBriefTool().execute({ name: 'Stand In', ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', target: 'Unreal 5.9', reasoning: 'r' });
    await agreeModelBrief('stand-in');
    const d = join(dir, 'blender', 'stand-in');
    const r = await run('Stand In', `ava_use_rigged('TestSkeleton')
ava_walk()
ava_swing()`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toMatch(/AVA_CHARACTER: Unreal 5 \(Manny \/ Quinn\) from TestSkeleton\.fbx, \d+ bones, 1\.\d\d m tall, used as it is/);
    expect(r.output).toContain('no ava_skin() is needed');
    expect(r.output).toMatch(/AVA_WALK: a step every 0\.\d\d s/);
    expect(r.output).toMatch(/A_Stand_In_Walk\.fbx/);
    // Twice is refused: the controls are on already.
    const again = await run('Stand In', `ava_use_rigged('TestSkeleton')`);
    expect(again.output).toContain('already has Ava\'s controls');

    const read = await readBack(dir, [join(made, 'TestSkeleton.fbx'), join(d, 'unreal', 'SK_Stand_In.fbx'), join(d, 'unreal', 'A_Stand_In_Walk.fbx'), join(d, 'unreal', 'A_Stand_In_Swing.fbx')]);
    const was = read['TestSkeleton.fbx'], now = read['SK_Stand_In.fbx'];
    // Every bone it came with is there, where it was and turned as it was.
    expect(Object.keys(was.bones).length).toBeGreaterThan(50);
    const off = bonesOff(was, now);
    expect(off, off.join('; ')).toEqual([]);
    // Nothing of Ava's goes to the engine: no controls or workings.
    expect(Object.keys(now.bones).filter((n) => /^(CTRL_|MCH_|TGT_)/.test(n))).toEqual([]);
    // The body is the same body.
    expect(now.points.length).toBe(was.points.length);
    const worst = Math.max(...was.points.map((p, i) => Math.hypot(...p.map((x, k) => x - now.points[i][k]))));
    expect(worst).toBeLessThan(1e-3);
    // Each move file is as long as its own move, not the scene (a swing once
    // came out the walk's length).
    const said = (nm: string) => Number(new RegExp(`A_Stand_In_${nm}\\.fbx \\((\\d+\\.\\d+) s`).exec(r.output)![1]);
    for (const nm of ['Walk', 'Swing']) {
      expect(Math.abs(read[`A_Stand_In_${nm}.fbx`].frames! / 30 - said(nm)), nm).toBeLessThan(0.05);
    }
    expect(read['A_Stand_In_Walk.fbx'].frames).not.toBe(read['A_Stand_In_Swing.fbx'].frames);
  }, 900_000);

  it('takes a character laid out as Unreal\'s own files are (centimetres, an empty at 0.01) at its true size', async () => {
    await new DesignProposeModelBriefTool().execute({ name: 'Stand In Cm', ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', target: 'Unreal 5.9', reasoning: 'r' });
    await agreeModelBrief('stand-in-cm');
    const r = await run('Stand In Cm', UNREAL_LAYOUT);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toMatch(/AVA_CHARACTER: .*\d+ bones, 1\.\d\d m tall, used as it is/);
    expect(r.output).toMatch(/overall size [\d.]+ × [\d.]+ × 1\.\d+ m/);
    // The moves at a person's size: a stride of about a metre, hips a few cm.
    const stride = Number(/a stride of ([\d.]+) m/.exec(r.output)![1]);
    expect(stride).toBeGreaterThan(0.5); expect(stride).toBeLessThan(2.5);
    expect(r.output).toMatch(/hips [\d.]+ cm up and down/);
    // And the file for Unreal is the skeleton and body it came from, at its size.
    const d = join(dir, 'blender', 'stand-in-cm');
    const read = await readBack(dir, [join(made, 'TestSkeleton.fbx'), join(d, 'unreal', 'SK_Stand_In_Cm.fbx')]);
    const was = read['TestSkeleton.fbx'], now = read['SK_Stand_In_Cm.fbx'];
    const off = bonesOff(was, now);
    expect(off, off.slice(0, 5).join('; ')).toEqual([]);
    expect(now.points.length).toBe(was.points.length);
    expect(Math.max(...was.points.map((p, i) => Math.hypot(...p.map((x, k) => x - now.points[i][k]))))).toBeLessThan(1e-3);
  }, 900_000);
});
