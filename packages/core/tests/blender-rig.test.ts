/**
 * Blender animation plan, Phase 2 (17 Dec 2026): props that move. Bones for
 * lids, doors, wheels and drawers, clips with weight, lights that follow them,
 * and the one file Unreal takes. How Unreal reads it was checked by importing
 * into 5.8 and 5.9. Always in a scratch folder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DesignBuildModelTool } from '../src/tools/blender/build-model.js';
import { DesignLiveOpenModelTool, DesignLiveStepTool, DesignLiveSaveTool } from '../src/tools/blender/live-tools.js';
import { BlenderLive } from '../src/tools/blender/live.js';
import { realBlenderConnection } from './fixtures/real-blender.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { DesignProposeModelBriefTool, agreeModelBrief, BRIEF_FIELDS } from '../src/tools/blender/model-brief.js';

const blender = await findBlender();

interface Gltf {
  nodes: { name: string; mesh?: number; skin?: number; rotation?: number[]; translation?: number[]; children?: number[] }[];
  meshes: { name: string; extras?: { targetNames?: string[] }; primitives: unknown[] }[];
  skins?: { joints: number[] }[]; materials?: { extensions?: Record<string, { emissiveStrength?: number }> }[];
  accessors: { bufferView: number; byteOffset?: number; count: number; max?: number[] }[]; bufferViews: { byteOffset?: number }[];
  animations?: { name: string; channels: { sampler: number; target: { node: number; path: string } }[]; samplers: { input: number; output: number }[] }[];
}
async function glb(path: string) {
  const b = await readFile(path); const n = b.readUInt32LE(12);
  const g = JSON.parse(b.subarray(20, 20 + n).toString('utf8')) as Gltf;
  const floats = (i: number, per = 1) => {
    const a = g.accessors[i]; const at = 20 + n + 8 + (g.bufferViews[a.bufferView].byteOffset ?? 0) + (a.byteOffset ?? 0);
    return Array.from({ length: a.count * per }, (_, k) => b.readFloatLE(at + k * 4));
  };
  const clip = (name: string, node: string, path: string) => {
    const a = g.animations!.find((x) => x.name === name)!; const c = a.channels.find((x) => g.nodes[x.target.node].name === node && x.target.path === path)!;
    return { t: floats(a.samplers[c.sampler].input), v: floats(a.samplers[c.sampler].output, path === 'rotation' ? 4 : path === 'weights' ? 1 : 3) };
  };
  return { g, clip };
}

const BOX = `import bpy, math
def box(n, size, at, parent=None, glow=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at); o = bpy.context.object; o.name = n; o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    m = bpy.data.materials.new("M_" + n); m.use_nodes = True; o.data.materials.append(m)
    if glow:
        s = m.node_tree.nodes["Principled BSDF"]; s.inputs["Emission Color"].default_value = (0, .6, 1, 1); s.inputs["Emission Strength"].default_value = glow
    if parent:
        bpy.context.view_layer.update(); w = o.matrix_world.copy(); o.parent = bpy.data.objects[parent]; o.matrix_world = w
    return o
`;
const CRATE = `${BOX}
box("Body", (1, .6, .5), (0, 0, .25)); box("Lid", (1, .6, .1), (0, 0, .55)); box("Latch", (.1, .04, .12), (0, -.32, .52), "Lid"); box("Strip", (.8, .02, .04), (0, -.31, .3), None, 14)
ava_pivot("Latch", "back top")
`;

describe.skipIf(!blender)('props that move, in Blender', () => {
  let dir: string;
  const run = (name: string, script: string, more = {}) => new DesignBuildModelTool().execute({ name, script, ...more }, { cwd: '.' } as never);
  const ready = async (name: string, target: string) => {
    await new DesignProposeModelBriefTool().execute({ name, ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', target, reasoning: 'r' });
    await agreeModelBrief(name.toLowerCase());
    return join(dir, 'blender', name.toLowerCase());
  };
  beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'ava-rig-')); process.env.AVA_CREATIVE_DIR = dir; });
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

  it('the crate: bones that know which way is open, a set of clips, its light, and one file for Unreal', async () => {
    const d = await ready('Crate', 'Unreal 5.9');
    const r = await run('Crate', `${CRATE}
ava_bone("Latch", opens="front"); ava_bone("Lid", opens="up", at="back bottom")
for o in ("Body", "Lid", "Latch"):
    m = bpy.data.objects[o].modifiers.new("s", "SUBSURF"); m.subdivision_type = "SIMPLE"; m.levels = 4
ava_clip("Open", {"Latch": [(0, 0), (0.2, 40)], "Lid": [(0.15, 0), (0.9, 100)]}, glow=[(0.15, 0), (0.8, 1)])
ava_clip("Close", reverse="Open", seconds=0.6)
ava_clip("Idle open", {"Lid": [(0, 100), (1, 98), (2, 100)]}, follows="Open")
ava_lods(levels=(0.5,)); ava_collision(shape="box")`, { fbx: true });
    expect(r.success, r.output).toBe(true);
    // Measured on the real part, and said.
    expect(r.output).toContain('Lid is on lid_bone, riding on root, at (0.000, 0.300, 0.500)');
    expect(r.output).toMatch(/Lid is on lid_bone[^\n]*tried at 45 degrees, its middle goes 0\.\d\d m up, 0\.\d\d m back\. On it now, as it carries them: latch_bone/);
    expect(r.output).toMatch(/"Close": frames[^\n]*/);
    expect(r.output).not.toContain('Parts pass through each other');
    expect(r.output).toContain('"Idle open", 2.00 s at 30 frames a second, loops');
    expect(r.output).not.toContain('engine files stand still');
    expect(r.output).toContain('SK_Crate.glb: a skeletal mesh, 9,228 triangles, LODs 4,620, 3 bones, with SK_Crate_Close 0.60 s, SK_Crate_Idle_Open 2.00 s, SK_Crate_Open 0.90 s');
    expect(r.output).toContain('EmissiveStrength');
    expect(r.output).toContain('makes a Physics Asset of its own');

    const { g, clip } = await glb(join(d, 'unreal', 'SK_Crate.glb'));
    expect(g.nodes.map((n) => n.name).sort()).toEqual(['Armature', 'LOD0_SK_Crate', 'LOD1_SK_Crate', 'latch_bone', 'lid_bone', 'root']);
    expect(g.animations!.map((a) => a.name).sort()).toEqual(['_Close', '_Idle_Open', '_Open']);
    expect(g.meshes.map((m) => m.extras?.targetNames)).toEqual([['EmissiveStrength'], undefined]);   // on two LODs the curve loses its name
    for (const b of ['root', 'lid_bone', 'latch_bone']) expect((g.nodes.find((n) => n.name === b)!.rotation ?? [0, 0, 0, 1]).map((x) => Math.abs(Math.round(x * 1e4) / 1e4))).toEqual([0, 0, 0, 1]);
    // Past the blender limit of 10: the light is as bright as the material. Off when shut, and full in a still.
    const light = clip('_Open', 'LOD0_SK_Crate', 'weights').v;
    expect(light[0]).toBeCloseTo(0, 3); expect(light.at(-1)).toBeCloseTo(14, 2);
    expect(Math.max(...g.materials!.map((m) => m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 0))).toBeCloseTo(14, 2);
    // The set joins up: where Open ends, Close and the idle begin, and Close ends shut.
    const turn = (c: string, end: boolean) => { const v = clip(c, 'lid_bone', 'rotation').v; return 2 * Math.acos(Math.min(1, Math.abs(end ? v.at(-1)! : v[3]))) * 180 / Math.PI; };
    expect(turn('_Open', false)).toBeCloseTo(0, 1); expect(turn('_Open', true)).toBeCloseTo(100, 0);
    expect(turn('_Close', false)).toBeCloseTo(100, 0); expect(turn('_Close', true)).toBeCloseTo(0, 1);
    expect(turn('_Idle_Open', false)).toBeCloseTo(100, 0); expect(turn('_Idle_Open', true)).toBeCloseTo(100, 0);

    // Nothing of the making is left in their file, and the keys are few.
    const left = await run('Crate', `import bpy
print("HAS", sorted(o.name for o in bpy.data.objects), sorted(a.name for a in bpy.data.actions), [a.name for a in bpy.data.armatures], bpy.data.objects["Rig"].animation_data.action.name)
from bpy_extras import anim_utils
a = bpy.data.actions["Open"]
print("KEYS", max(len(c.keyframe_points) for c in anim_utils.action_get_channelbag_for_slot(a, a.slots[0]).fcurves))`);
    expect(left.output).toContain("HAS ['Body', 'Latch', 'Lid', 'Rig', 'Strip'] ['Close', 'Idle open', 'Open'] ['Rig'] Open");
    expect(left.output).toMatch(/KEYS [45]\b/);

    // They tune Open by hand: it is not written over, its length can change, and the set says what no longer meets.
    const hand = `from bpy_extras import anim_utils
a = bpy.data.actions["Open"]
c = next(c for c in anim_utils.action_get_channelbag_for_slot(a, a.slots[0]).fcurves if "lid_bone" in c.data_path)
for k in c.keyframe_points:
    if k.co.x > 10: k.co.y *= 0.8
c.update()`;
    const tuned = await run('Crate', `import bpy\n${hand}`);
    expect(tuned.output).toContain('Close should pick up where Open ends, or it jumps in the game: lid_bone is at 80 degrees when Open ends, and Close starts it at 100 degrees');
    const over = await run('Crate', 'ava_clip("Open", {"Lid": [(0, 0), (1, 90)]})');
    expect(over.success).toBe(false); expect(over.output).toContain('they tuned it by hand');
    const slower = await run('Crate', 'ava_clip("Open", seconds=1.8)\nava_clip("Close", reverse="Open", seconds=0.5)');
    expect(slower.success, slower.output).toBe(true);
    expect(slower.output).toContain('"Open" now takes 1.80 s (it took 0.90 s)');
    expect(slower.output).toContain('Lid 80° to 0°');
    expect(slower.output).toMatch(/Lid 80° to 0° from 0\.0/);
    expect(slower.output).not.toContain('Close should pick up where');
    expect(slower.output).toContain('Idle open should pick up where Open ends');
  }, 400_000);

  it('a door, a drawer and a wheel, each the right way, and what it cannot know is asked for', async () => {
    const d = await ready('Parts', 'Unreal');
    const r = await run('Parts', `${BOX}
box("Frame", (2, .5, 2), (0, .3, 1)); box("Door", (.8, .05, 1.6), (-.5, 0, 1)); box("Drawer", (.8, .4, .3), (.5, 0, 1)); box("Wheel", (.05, .4, .4), (1.2, 0, .2)); box("Slope", (.4, .4, .05), (0, -1, 1))
bpy.data.objects["Slope"].rotation_euler.z = math.radians(30); bpy.context.view_layer.update()
ava_bone("Door", opens="front", at="left back"); ava_bone("Drawer", slides="front"); ava_bone("Wheel", axis="X", opens="front")
ava_bone("Slope", opens="up", at=(-.1, -1 + .2 * math.cos(math.radians(30)), 1))
ava_clip("Open", {"Door": [(0, 0), (1, 95)], "Drawer": [(0, 0), (0.8, 0.35)], "Slope": [(0, 0), (1, 60)]})
ava_clip("Roll", {"Wheel": [(0, 0), (2, 720)]}, loop=True)
for what in (lambda: ava_bone("Frame", opens="up"), lambda: ava_clip("X", {"Frame": [(0, 0), (1, 9)]}), lambda: ava_clip("Spin", {"Wheel": [(0, 0), (1, 90)]}, loop=True),
             lambda: ava_clip("Y", {"Door": [(0, 0), (1, 9)]}, glow=[(0, 0), (1, 1)]), lambda: ava_bone("Wheel", axis="X", opens="right")):
    try: what(); print("NO ERROR")
    except ValueError as e: print("SAID", e)`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toMatch(/Door is on door_bone[^\n]*its middle goes 0\.\d\d m front/);
    expect(r.output).toMatch(/Drawer is on drawer_bone[^\n]*Plus slides it front/);
    expect(r.output).toMatch(/Wheel is on wheel_bone[^\n]*turns on the spot; plus takes its top front/);
    expect(r.output).toMatch(/Slope is on slope_bone[^\n]*m up/);
    expect(r.output).toContain('"Roll": frames 1 to 61');
    expect(r.output).toMatch(/Wheel turns 720° about X in all/);
    expect(r.output).not.toContain('slows to a stop');
    expect(r.output).toMatch(/Drawer its middle goes 0\.36 m forward/);
    for (const s of ['which is its own middle', 'Frame has no bone of its own', 'must end where it starts', 'nothing on this model glows', 'does not take it right']) expect(r.output, s).toContain(s);
    expect(r.output).not.toContain('NO ERROR');
    expect((await glb(join(d, 'unreal', 'SK_Parts.glb'))).g.animations!.length).toBe(2);
  }, 200_000);

  it('lights baked while the crate is shut are not black, and still follow the clips', async () => {
    const d = await ready('Lit', 'Unreal');
    const r = await run('Lit', `${CRATE}
ava_bone("Lid", opens="up", at="back bottom")
ava_clip("Open", {"Lid": [(0, 0), (1, 100)]}, glow=[(0, 0), (1, 1)])
ava_unwrap(); ava_bake(size=256)
bpy.context.scene.frame_set(1); s = bpy.data.objects["Strip"].material_slots[0].material
print("SHUT", s.name, round(next(n for n in s.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Emission Strength"].default_value, 2))
bpy.context.scene.frame_set(31)
print("OPEN", round(next(n for n in s.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Emission Strength"].default_value, 2)); bpy.context.scene.frame_set(1)`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('SHUT M_lit_Baked 0.0');
    expect(r.output).toContain('OPEN 14.0');
    for (const f of [join(d, 'lit.glb'), join(d, 'unreal', 'SK_Lit.glb')])
      expect(Math.max(...(await glb(f)).g.materials!.map((m) => m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 0)), f).toBeCloseTo(14, 1);
    // Baked again after a change: one driver, the new strength.
    const again = await run('Lit', `import bpy
bpy.data.materials["M_Strip"]["glow_strength"] = 6.0
ava_bake(size=256)
print("DRIVERS", len(bpy.data.materials["M_lit_Baked"].node_tree.animation_data.drivers), round(bpy.data.materials["M_lit_Baked"]["glow_strength"], 1))`);
    expect(again.output).toContain('DRIVERS 1 6.0');
  }, 300_000);

  it('a rig she made by hand before this: no root bone, skinned parts, moved and turned', async () => {
    const d = await ready('Older', 'Unreal');
    const r = await run('Older', `${BOX}
body = box("Body", (1, .6, .5), (0, 0, .25)); lid = box("Lid", (1, .6, .1), (0, 0, .55))
for o in (body, lid):
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.transform_apply(location=True)
bpy.ops.object.armature_add(); rig = bpy.context.object; rig.name = "CrateRig"; bpy.ops.object.mode_set(mode="EDIT")
h = rig.data.edit_bones[0]; h.name = "hinge"; h.head = (0, .3, .5); h.tail = (0, .1, .5)
bpy.ops.object.mode_set(mode="OBJECT")
lid.parent = rig; lid.modifiers.new("a", "ARMATURE").object = rig; lid.vertex_groups.new(name="hinge").add(range(8), 1, "REPLACE"); body.parent = rig
pb = rig.pose.bones["hinge"]; pb.rotation_mode = "XYZ"
rig.animation_data_create().action = bpy.data.actions.new("Open")
for f, v in ((1, 0), (20, 100)):
    pb.rotation_euler.x = math.radians(v); pb.keyframe_insert("rotation_euler", frame=f)
rig.location = (3, 0, 0); rig.rotation_euler.z = math.radians(90)
bpy.context.view_layer.update()`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('SK_Older_Open');
    const { g } = await glb(join(d, 'unreal', 'SK_Older.glb'));
    expect(g.nodes.map((n) => n.name).sort()).toEqual(['Armature', 'SK_Older', 'hinge', 'root']);
    expect(g.nodes.find((n) => n.name === 'Armature')!.translation ?? [0, 0, 0]).toEqual([0, 0, 0]);
    // Its bone is taken over as it is, and the new clips are made on it.
    const more = await run('Older', 'ava_bone("Lid", opens="up")\nava_clip("Peek", {"Lid": [(0, 0), (0.6, 20)]})');
    expect(more.success, more.output).toBe(true);
    expect(more.output).toContain('Lid is on hinge');
    expect(more.output).toMatch(/Lid is on hinge[^\n]*m up/);
    expect((await glb(join(d, 'unreal', 'SK_Older.glb'))).g.animations!.map((a) => a.name).sort()).toEqual(['_Open', '_Peek']);
  }, 200_000);

  it('a crate joined into one mesh, its lid on a bone that turns by quaternions: learned, lit and added to, with their keys left alone', async () => {
    const d = await ready('Joined', 'Unreal');
    const r = await run('Joined', `${BOX}
body = box("crate_base", (1, .6, .5), (0, 0, .25), None, 5); lid = box("L", (1, .6, .1), (0, 0, .55))
bpy.ops.object.select_all(action="DESELECT")
body.vertex_groups.new(name="root").add(range(8), 1, "REPLACE"); lid.vertex_groups.new(name="lid").add(range(8), 1, "REPLACE")
body.select_set(True); lid.select_set(True); bpy.context.view_layer.objects.active = body; bpy.ops.object.join(); bpy.ops.object.transform_apply(location=True)
bpy.ops.object.armature_add(); rig = bpy.context.object; rig.name = "CrateRig"; bpy.ops.object.mode_set(mode="EDIT"); eb = rig.data.edit_bones
eb[0].name = "root"; h = eb.new("lid"); h.head = (0, .3, .5); h.tail = (0, 0, .5); h.parent = eb["root"]; bpy.ops.object.mode_set(mode="OBJECT")
body.parent = rig; body.modifiers.new("a", "ARMATURE").object = rig
from mathutils import Quaternion
pb = rig.pose.bones["lid"]
for n, a, b in (("Open", 0, 100), ("Close", 100, 0)):
    rig.animation_data_create().action = bpy.data.actions.new(n)
    for f, v in ((1, a), (20, b)):
        pb.rotation_quaternion = Quaternion((1, 0, 0), math.radians(v)); pb.keyframe_insert("rotation_quaternion", frame=f)`);
    expect(r.success, r.output).toBe(true);
    const m = await run('Joined', `import bpy
def keys(n):
    from bpy_extras import anim_utils
    a = bpy.data.actions[n]; return [(c.data_path, c.array_index, tuple(round(x, 4) for k in c.keyframe_points for x in (*k.co, *k.handle_left))) for c in anim_utils.action_get_channelbag_for_slot(a, a.slots[0]).fcurves if "glow" not in c.data_path]
was = keys("Open")
try: ava_bone("crate_base", opens="up")
except ValueError as e: print("SAID", e)
ava_bone("lid", opens="up")
ava_clip("Open", glow=[(0, 0), (0.5, 1)])
ava_clip("Peek", {"lid": [(0, 0), (0.6, 25)]})
ava_clip("Peek shut", reverse="Peek")
print("SAME", keys("Open") == was)`);
    expect(m.success, m.output).toBe(true);
    expect(m.output).toContain('Name the bone that moves instead of the part');
    expect(m.output).toMatch(/lid was there already and is left as it is\. Plus opens it: tried at 45 degrees, its middle goes 0\.\d\d m up/);
    expect(m.output).toContain('SAME True');
    expect(m.output).toMatch(/"Peek": frames[^\n]*/);
    expect(m.output).not.toContain('Parts pass through');
    const { g, clip } = await glb(join(d, 'unreal', 'SK_Joined.glb'));
    expect(g.animations!.map((a) => a.name).sort()).toEqual(['_Close', '_Open', '_Peek', '_Peek_Shut']);
    const light = (c: string) => clip(c, 'SK_Joined', 'weights').v;
    expect(light('_Open')[0]).toBeCloseTo(0, 2); expect(light('_Open').at(-1)).toBeCloseTo(5, 2); expect(light('_Close')[0]).toBeCloseTo(5, 2);
    const rest = clip('_Open', 'lid', 'rotation').v.slice(0, 4); const end = clip('_Peek', 'lid', 'rotation').v.slice(-4);
    const dot = Math.abs(rest.reduce((s, x, k) => s + x * end[k], 0));
    expect(2 * Math.acos(Math.min(1, dot)) * 180 / Math.PI).toBeCloseTo(25, 0);
    // The same way their own clip opens it.
    const full = clip('_Open', 'lid', 'rotation').v.slice(-4);
    expect(2 * Math.acos(Math.min(1, Math.abs(full.reduce((s, x, k) => s + x * end[k], 0)))) * 180 / Math.PI).toBeCloseTo(75, 0);
  }, 200_000);

  it('the texture is laid out on the finished surface, so bevels and inner walls have their own', async () => {
    await ready('Walls', 'renders');
    const r = await run('Walls', `${BOX}
import bmesh
o = box("Body", (1, .6, .5), (0, 0, .25)); bm = bmesh.new(); bm.from_mesh(o.data)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z > .9], context="FACES"); bm.to_mesh(o.data); bm.free()
m = o.modifiers.new("w", "SOLIDIFY"); m.thickness = .04; m.use_even_offset = True
m = o.modifiers.new("b", "BEVEL"); m.width = .01; m.segments = 2; o.modifiers.new("n", "WEIGHTED_NORMAL")
box("Strip", (.8, .02, .04), (0, -.31, .3), None, 14)
ava_unwrap(); ava_bake(size=256)
print("MODS", [m.type for m in o.modifiers])`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain("MODS ['WEIGHTED_NORMAL']");
    expect(r.output).toContain('now part of the mesh on Body,');
    expect(r.output).not.toContain('UVs overlap');
  }, 120_000);

  it('MCP: the same in their open Blender, shown without being asked, with nothing left behind', async () => {
    const d = await ready('Livebox', 'Unreal');
    await run('Livebox', CRATE);
    const conn = await realBlenderConnection(blender!.path, dir);
    const live = BlenderLive.current();
    live.launch = async () => conn as never;
    const ctx = { cwd: '.' } as never;
    const step = (script: string) => new DesignLiveStepTool().execute({ script }, ctx);
    try {
      expect((await live.connect()).state).toBe('ready');
      expect((await new DesignLiveOpenModelTool().execute({ name: 'Livebox' }, ctx)).success).toBe(true);
      const bone = await step('ava_bone("Lid", opens="up", at="back bottom")');
      expect(bone.success, bone.output).toBe(true);
      expect(bone.output).toContain('Plus opens it: tried at 45 degrees');
      const clip = await step('ava_clip("Open", {"Lid": [(0, 0), (0.8, 100)]}, glow=[(0, 0), (0.8, 1)])');
      expect(clip.success, clip.output).toBe(true);
      expect(clip.output).toContain('the clip "Open", three-quarter');
      const saved = await new DesignLiveSaveTool().execute({}, ctx);
      expect(saved.success, saved.output).toBe(true);
      expect(saved.output).toContain('SK_Livebox_Open 0.80 s');
      const now = await step('import bpy\nprint("NOW", sorted(o.name for o in bpy.data.objects), len(bpy.data.armatures), bpy.context.mode, sorted(a.name for a in bpy.data.actions))');
      expect(now.output).toContain("NOW ['Body', 'Latch', 'Lid', 'Rig', 'Strip'] 1 OBJECT ['Open']");
      expect((await glb(join(d, 'unreal', 'SK_Livebox.glb'))).g.animations!.map((a) => a.name)).toEqual(['_Open']);
    } finally {
      await live.disconnect(); live.launch = undefined;
    }
  }, 240_000);
});
