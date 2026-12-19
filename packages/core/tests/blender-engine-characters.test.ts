/**
 * Blender animation plan, Phase 5 part 3 (17 Dec 2026): a rigged character's
 * files for Unity and Godot, written as each engine's manual describes (Unity:
 * the character in one .fbx and each animation in its own, in metres; Godot:
 * one .glb, each clip an animation, a looping one named -loop). Neither engine
 * is installed here, so what is checked is the files themselves, read back in
 * a fresh Blender: the same skeleton and body, nothing of Ava's, each clip its
 * own length, the travel on a root bone. Always in a scratch folder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises';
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

/** Each file's bone heads and body points in metres, and its clips' lengths in frames. */
const READ_PY = String.raw`
import bpy, sys, json
out = {}
for f in sys.argv[sys.argv.index('--') + 1:]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if f.lower().endswith('.glb'):
        bpy.ops.import_scene.gltf(filepath=f)
    else:
        bpy.ops.import_scene.fbx(filepath=f)
    rig = max((o for o in bpy.data.objects if o.type == 'ARMATURE'), key=lambda r: len(r.data.bones))
    bpy.context.view_layer.update()
    m = rig.matrix_world
    heads = {b.name: list(m @ b.head_local) for b in rig.data.bones}
    tops = [b.name for b in rig.data.bones if b.parent is None]
    pts = []
    for o in bpy.data.objects:
        if o.type == 'MESH' and any(x.type == 'ARMATURE' for x in o.modifiers):
            mw = o.matrix_world
            pts += [list(mw @ v.co) for v in o.data.vertices]
    acts = {a.name: a.frame_range[1] - a.frame_range[0] for a in bpy.data.actions}
    # How far the hips go in each clip: with travel on the root bone, the body must go with it.
    went = {}
    sc = bpy.context.scene; sc.render.fps = 30
    for a in bpy.data.actions:
        rig.animation_data_create().action = a
        if a.slots:
            rig.animation_data.action_slot = a.slots[0]
        at = []
        for fr in a.frame_range:
            sc.frame_set(int(round(fr))); bpy.context.view_layer.update()
            at.append(m @ rig.pose.bones['pelvis'].head)
        went[a.name] = (at[1] - at[0]).length
    out[f.replace('\\', '/').split('/')[-1]] = {'heads': heads, 'tops': tops, 'points': pts, 'acts': acts, 'went': went, 'scale': list(m.to_scale())}
print('READ ' + json.dumps(out))
`;

type Read = Record<string, { heads: Record<string, number[]>; tops: string[]; points: number[][]; acts: Record<string, number>; went: Record<string, number>; scale: number[] }>;

const readBack = (dir: string, files: string[]) => new Promise<Read>((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', join(dir, 'read.py'), '--', ...files],
  { timeout: 240_000, maxBuffer: 1 << 28 }, (e, out) => (e ? bad(e) : ok(JSON.parse(/READ (\{.*\})/.exec(String(out))![1]) as Read))));

const far = (a: number[], b: number[]) => Math.hypot(...a.map((x, i) => x - b[i]));

/** The JSON inside a .glb. */
const glbJson = async (path: string) => {
  const buf = await readFile(path);
  const len = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + len).toString('utf-8')) as {
    animations?: Array<{ name: string; channels: Array<{ target: { node: number; path: string } }> }>;
    nodes: Array<{ name: string }>;
    skins?: Array<{ joints: number[] }>;
  };
};

describe.skipIf(!blender)('a rigged character\'s files for Unity and Godot', () => {
  let dir: string;
  let made: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-engines-'));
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

  it('writes Unity\'s .fbx files and Godot\'s .glb with the same skeleton, body and clips, and says they are untested', async () => {
    await new DesignProposeModelBriefTool().execute({ name: 'Two Ways', ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', target: 'Unreal 5.9, Unity and Godot', reasoning: 'r' });
    await agreeModelBrief('two-ways');
    const r = await new DesignBuildModelTool().execute({ name: 'Two Ways', script: `ava_use_rigged('TestSkeleton')
ava_walk(travel=True)
ava_swing()` }, { cwd: '.' } as never);
    expect(r.success, r.output).toBe(true);
    const d = join(dir, 'blender', 'two-ways');
    // Unreal's files are as they were.
    expect(r.output).toMatch(/A_Two_Ways_Walk\.fbx/);
    // Unity and Godot: their own files, and said plainly to be untested.
    expect(r.output).toContain('Two_Ways.fbx: the character on its');
    expect(r.output).toContain('NOT TESTED IN UNITY');
    expect(r.output).toMatch(/Two_Ways_Walk\.fbx \(\d\.\d\d s, loops/);
    expect(r.output).toContain('Two_Ways.glb: the character on its');
    expect(r.output).toContain('NOT TESTED IN GODOT');
    expect(r.output).toContain('-loop');

    const files = [join(made, 'TestSkeleton.fbx'), join(d, 'unity', 'Two_Ways.fbx'), join(d, 'unity', 'Two_Ways_Walk.fbx'), join(d, 'unity', 'Two_Ways_Swing.fbx'), join(d, 'godot', 'Two_Ways.glb'), join(d, 'unreal', 'SK_Two_Ways.fbx')];
    const read = await readBack(dir, files);
    const was = read['TestSkeleton.fbx'];
    // Unreal's too: after a walk that travels, the body is still on its bones.
    for (const f of ['Two_Ways.fbx', 'Two_Ways.glb', 'SK_Two_Ways.fbx']) {
      const now = read[f];
      // One top bone, the root, with every bone it came with where it was.
      if (f !== 'SK_Two_Ways.fbx') expect(now.tops, f).toHaveLength(1);
      const off = Object.keys(was.heads).filter((n) => !now.heads[n] || far(was.heads[n], now.heads[n]) > 1e-3);
      expect(off, `${f}: ${off.slice(0, 5).join(', ')}`).toEqual([]);
      expect(Object.keys(now.heads).filter((n) => /^(CTRL_|MCH_|TGT_)/.test(n)), f).toEqual([]);
      // The same body at its own size (a .glb splits points along seams, so
      // every point of each is matched to its nearest in the other).
      const near = (p: number[], all: number[][]) => Math.min(...all.map((q) => far(p, q)));
      expect(Math.max(...now.points.map((p) => near(p, was.points))), f).toBeLessThan(1e-3);
      expect(Math.max(...was.points.map((p) => near(p, now.points))), f).toBeLessThan(1e-3);
    }
    // Unity: in metres, nothing left scaled on the skeleton.
    for (const s of read['Two_Ways.fbx'].scale) expect(Math.abs(s - 1)).toBeLessThan(1e-4);
    // Each clip's file is as long as its clip.
    const said = (nm: string) => Number(new RegExp(`Two_Ways_${nm}\\.fbx \\((\\d+\\.\\d+) s`).exec(r.output)![1]);
    for (const nm of ['Walk', 'Swing']) {
      // Unity names the clip after the take: the clip's own name, not "Scene".
      expect(Object.keys(read[`Two_Ways_${nm}.fbx`].acts), nm).toEqual([`Armature|${nm}`]);
      const len = Object.values(read[`Two_Ways_${nm}.fbx`].acts)[0];
      expect(Math.abs(len / 30 - said(nm)), nm).toBeLessThan(0.05);
    }
    // Godot: one animation per clip, the looping one named -loop, on the skin's bones only.
    const g = await glbJson(join(d, 'godot', 'Two_Ways.glb'));
    const names = (g.animations ?? []).map((a) => a.name).sort();
    expect(names).toEqual(['Swing', 'Walk-loop']);
    const joints = new Set(g.skins![0].joints);
    for (const a of g.animations!) {
      expect(a.channels.every((c) => joints.has(c.target.node)), a.name).toBe(true);
    }
    // A walk that travels: the whole body goes forward with the root bone, in both.
    const trip = Number(/Two_Ways_Walk\.fbx \([^)]*moves (\d+\.\d+) m forward on its root bone/.exec(r.output)![1]);
    expect(trip).toBeGreaterThan(0.5);
    expect(Math.abs(read['Two_Ways_Walk.fbx'].went['Armature|Walk'] - trip)).toBeLessThan(0.03);
    expect(Math.abs(read['Two_Ways.glb'].went['Walk-loop'] - trip)).toBeLessThan(0.06);
    expect(r.output).toContain('Root Motion Track');
    expect(g.nodes.filter((n) => /^(CTRL_|MCH_|TGT_)/.test(n.name))).toEqual([]);
  }, 1_200_000);
});
