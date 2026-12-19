/**
 * Blender room upgrade, Phase 3 (16 Dec 2026): pivots, collision, LODs, the
 * files each engine wants, and baking a detailed version onto a light one.
 * How Unreal reads these names was checked by importing into 5.8 and 5.9.
 * Always in a scratch folder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DesignBuildModelTool, DesignDuplicateModelTool } from '../src/tools/blender/build-model.js';
import { modelTargets } from '../src/tools/blender/game-py.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { copyWorkToProject } from '../src/creative/project-copy.js';
import { DesignProposeModelBriefTool, agreeModelBrief, BRIEF_FIELDS } from '../src/tools/blender/model-brief.js';

describe('where the brief says it is going', () => {
  it('reads every engine it names, and nothing it does not', () => {
    expect(modelTargets('Unreal 5.9 (Z-up)')).toEqual(['unreal']);
    expect(modelTargets('UE5 and Unity')).toEqual(['unreal', 'unity']);
    expect(modelTargets('Godot, plus a 3D print')).toEqual(['godot', 'print']);
    expect(modelTargets('renders only; a blueprint for the community')).toEqual([]);
    expect(modelTargets(undefined)).toEqual([]);
  });
});

const blender = await findBlender();

/** What is inside a .glb. */
async function glb(path: string) {
  const b = await readFile(path);
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')) as {
    nodes: { name: string; mesh?: number; translation?: number[] }[]; meshes: { name: string; primitives: { attributes: { POSITION: number } }[] }[];
    accessors: { min?: number[]; max?: number[] }[]; materials?: { occlusionTexture?: unknown; normalTexture?: unknown }[];
  };
}

const CHEST = `import bpy
for n, z, h in (("Body", 0.25, 0.5), ("Lid", 0.55, 0.1)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, z)); o = bpy.context.object; o.name = n; o.scale = (1, 0.6, h)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    b = o.modifiers.new("b", "BEVEL"); b.width = 0.02; b.segments = 4
ava_pivot("Lid", "back bottom", separate=True)
ava_collision("Body", "box"); ava_collision("Lid", "convex"); ava_lods()`;

describe.skipIf(!blender)('in Blender', () => {
  let dir: string;
  const run = (name: string, script: string) => new DesignBuildModelTool().execute({ name, script }, { cwd: '.' } as never);
  const ready = async (name: string, target: string) => {
    await new DesignProposeModelBriefTool().execute({ name, ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', target, reasoning: 'r' });
    await agreeModelBrief(name.toLowerCase());
    return join(dir, 'blender', name.toLowerCase());
  };
  beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'ava-game-')); process.env.AVA_CREATIVE_DIR = dir; });
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

  it('each engine gets its own files, and the model itself is untouched', async () => {
    const d = await ready('Chest', 'Unreal, Unity, Godot and a 3D print');
    const r = await run('Chest', CHEST);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('place it at X 0.0, Y -30.0, Z 50.0 cm');
    expect(r.output).toContain('untick Enable Nanite Support');
    expect(r.output).not.toContain('Timer');
    expect((await readdir(join(d, 'unreal'))).sort()).toEqual(['SM_Chest.glb', 'SM_Chest_Lid.glb']);
    expect((await readdir(join(d, 'unity'))).sort()).toEqual(['Chest.fbx', 'Chest_Collision.fbx']);
    expect((await readdir(join(d, 'print'))).sort()).toEqual(['Chest.3mf', 'Chest.stl']);

    const body = await glb(join(d, 'unreal', 'SM_Chest.glb'));
    expect(body.nodes.map((n) => n.name).sort()).toEqual(['LOD0_SM_Chest', 'LOD1_SM_Chest', 'LOD2_SM_Chest', 'LOD3_SM_Chest', 'UBX_SM_Chest_c1']);
    const lid = await glb(join(d, 'unreal', 'SM_Chest_Lid.glb'));
    const i = lid.nodes.find((n) => n.name === 'LOD0_SM_Chest_Lid')!.mesh!;
    const at = lid.accessors[lid.meshes[i].primitives[0].attributes.POSITION];
    expect(at.min![1]).toBeCloseTo(0, 3);            // the hinge is at zero: nothing below it,
    expect(at.min![2]).toBeCloseTo(0, 3);            // and nothing behind it
    expect((await glb(join(d, 'godot', 'Chest.glb'))).nodes.map((n) => n.name).sort())
      .toEqual(['Chest', 'Chest_Lid', 'Chest_Lid_c1-convcolonly', 'Chest_c1-convcolonly']);

    // The plain export and the .blend hold the model and nothing else.
    expect((await glb(join(d, 'chest.glb'))).nodes.map((n) => n.name).sort()).toEqual(['Body', 'Lid']);
    const again = await run('Chest', 'import bpy\nprint("HAS", sorted(o.name for o in bpy.data.objects), len(bpy.data.meshes))');
    expect(again.output).toContain("HAS ['Body', 'Lid'] 2");
  }, 120_000);

  it('a plain box keeps its shape at every level, and the report says LODs gain nothing', async () => {
    await ready('Box', 'Unreal');
    const r = await run('Box', 'import bpy\nbpy.ops.mesh.primitive_cube_add()\nava_lods()');
    expect(r.output).toContain('0: 12, 1: 12, 2: 12, 3: 12');
    expect(r.output).toContain('gain nothing');
  }, 60_000);

  it('the opened lid is measured from its resting position', async () => {
    const r = await run('Chest', 'import bpy, math\nbpy.data.objects["Lid"].rotation_euler[0] = math.radians(-60)');
    expect(r.output).toContain('Roll -60.0, Pitch 0.0, Yaw 0.0');
  }, 90_000);

  it('pictures show a lighter version and the collision, and say so when there is none', async () => {
    const r = await run('Chest', 'ava_show(lod=3)\nava_show(collision=True)');
    expect(r.output).toContain('LOD 3');
    expect(r.output).toContain('with its collision');
    await ready('Bare', 'renders only');
    const b = await run('Bare', 'import bpy\nbpy.ops.mesh.primitive_cube_add()\nava_show(collision=True)');
    expect(b.success, b.output).toBe(true);
    expect(b.output).toContain('it has no collision set');
    expect(existsSync(join(dir, 'blender', 'bare', 'unreal'))).toBe(false);
  }, 120_000);

  it('a copy starts without engine files', async () => {
    const r = await new DesignDuplicateModelTool().execute({ from: 'Chest', to: 'Chest two' }, { cwd: '.' } as never);
    if (r.success) expect((await readdir(join(dir, 'blender', 'chest-two'))).filter((f) => ['unreal', 'unity', 'godot', 'print'].includes(f))).toEqual([]);
    expect(r.success, r.output).toBe(true);
  }, 60_000);

  it('"Copy to project" gives Unreal the files that carry it all', async () => {
    const root = join(dir, 'proj'); await mkdir(root, { recursive: true }); await writeFile(join(root, 'My.uproject'), '{}');
    const r = await copyWorkToProject({ id: 'model_chest', kind: 'model', title: 'Chest', absoluteFolder: join(dir, 'blender', 'chest') }, root);
    expect(r.ok, r.error).toBe(true);
    const files = (await readdir(join(root, 'Content', 'Chest'), { recursive: true })).map(String).filter((f) => /\.\w+$/.test(f)).sort();
    expect(files).toEqual(['SM_Chest.glb', 'SM_Chest_Lid.glb']);
  }, 120_000);

  it('a download brings each model once: for one engine its own files, for Fab a plain word about what is missing', async () => {
    const { createFolder, addToFolder } = await import('../src/creative/library-folders.js');
    const { exportFolder } = await import('../src/creative/folder-export.js');
    const made = await createFolder('Game');
    if ('error' in made && made.error) throw new Error(String(made.error));
    const id = (await (await import('../src/creative/library-folders.js')).readFolders()).find((f) => f.name === 'Game')!.id;
    await addToFolder(id, [{ ref: 'creative:model_chest' }]);
    const names = async (p: string) => (await readdir(p, { recursive: true })).map((f) => String(f).replace(/\\/g, '/')).filter((f) => /\.(glb|fbx)$/.test(f)).sort();
    const godot = await exportFolder(id, join(dir, 'out-godot'), { store: 'godot' });
    expect(await names(godot.path!)).toEqual(['Chest/Chest.glb']);
    expect((await glb(join(godot.path!, 'Chest', 'Chest.glb'))).nodes.length).toBe(4);
    const unity = await exportFolder(id, join(dir, 'out-unity'), { store: 'unity' });
    expect((await readdir(join(unity.path!, 'Chest'))).sort()).toEqual(expect.arrayContaining(['Chest.fbx', 'Chest_Collision.fbx']));
    const plain = await exportFolder(id, join(dir, 'out-plain'));
    expect(await names(plain.path!)).toEqual(expect.arrayContaining(['Chest/Chest.fbx', 'Chest/unreal/SM_Chest.glb', 'Chest/unity/Chest.fbx']));
    const fab = await exportFolder(id, join(dir, 'out-fab'), { store: 'fab' });
    expect(fab.warnings.map((w) => w.message).join()).toContain('made for one engine at a time');
  }, 300_000);

  it('bakes a detailed version onto a light one, with ambient occlusion', async () => {
    const d = await ready('Panel', 'Unreal');
    const r = await run('Panel', `import bpy
bpy.ops.mesh.primitive_cube_add(size=1); a = bpy.context.object; a.name = "Plate"
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.15, location=(0, -0.5, 0)); b = bpy.context.object; b.name = "Bolt"; b.scale[1] = 0.2
for o, c in ((a, (0, 0, 1, 1)), (b, (1, 0, 0, 1))):
    m = bpy.data.materials.new(o.name); m.use_nodes = True; m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = c; o.data.materials.append(m)
bpy.ops.mesh.primitive_cube_add(size=1); bpy.context.object.name = "Light"
ava_unwrap([bpy.context.object]); ava_bake_from(["Plate", "Bolt"], "Light", 256)
im = next(i for i in bpy.data.images if "BaseColor" in i.name); p = list(im.pixels)
print("RED", sum(p[i] > 0.8 and p[i + 2] < 0.2 for i in range(0, len(p), 4)) > 50, "BLUE", sum(p[i + 2] > 0.8 and p[i] < 0.2 for i in range(0, len(p), 4)) > 5000)`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('1 mesh objects, 12 triangles');
    expect(r.output).toContain('RED True BLUE True');
    const g = await glb(join(d, 'panel.glb'));
    expect(g.materials![0].occlusionTexture).toBeTruthy();
    expect(g.materials![0].normalTexture).toBeTruthy();
    const again = await run('Panel', 'ava_bake()');
    expect(again.success).toBe(false);
    expect(again.output).toContain('ava_bake_from');
  }, 120_000);
});
