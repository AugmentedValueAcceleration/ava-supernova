/**
 * Blender room upgrade, Phase 2 (16 Dec 2026): Ava sees every side of the
 * model, what the engine will get, and what is wrong with the mesh.
 * Always in a scratch folder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, readdir, copyFile, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PNG } from 'pngjs';
import { DesignBuildModelTool } from '../src/tools/blender/build-model.js';
import { modelCheckLines, pictureMetadata, takeLooks } from '../src/tools/blender/looks.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { DesignProposeModelBriefTool, agreeModelBrief, BRIEF_FIELDS } from '../src/tools/blender/model-brief.js';

describe('what the report says', () => {
  it('shows the budget beside the total, the parts, and the checks', () => {
    const lines = modelCheckLines({ triangles: 30, parts: [['A', 20], ['B', 10]], checks: ['Open edges'] }, '~3k tris').join('\n');
    expect(lines).toContain('Triangles by part: A 20, B 10.');
    expect(lines).toContain('to hold 30 triangles against: ~3k tris');
    expect(lines).toMatch(/CHECK THESE[^\n]*\n- Open edges/);
  });

  it('says nothing when there is nothing to say', () => {
    expect(modelCheckLines({ triangles: 12, parts: [['A', 12]], checks: [] })).toEqual([]);
    expect(pictureMetadata([])).toEqual({});
    expect(pictureMetadata(['a', 'b'])).toEqual({ base64_image: 'a', mime_type: 'image/png', more_images: ['b'] });
  });
});

const blender = await findBlender();

describe.skipIf(!blender)('in Blender', () => {
  let dir: string;
  const run = (name: string, script: string) => new DesignBuildModelTool().execute({ name, script }, { cwd: '.' } as never);
  const ready = async (name: string) => {
    await new DesignProposeModelBriefTool().execute({ name, ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', reasoning: 'r' });
    await agreeModelBrief(name.toLowerCase());
    return join(dir, 'blender', name.toLowerCase());
  };
  const pictures = (r: { metadata?: Record<string, unknown> }) =>
    [r.metadata!.base64_image as string, ...((r.metadata!.more_images as string[]) ?? [])].map((b) => PNG.sync.read(Buffer.from(b, 'base64')));
  /** Average colour of a rectangle. */
  const mean = (p: PNG, x0: number, y0: number, x1: number, y1: number) => {
    const t = [0, 0, 0]; let n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++, n++) for (let c = 0; c < 3; c++) t[c] += p.data[(y * p.width + x) * 4 + c];
    return t.map((v) => v / n);
  };

  beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'ava-looks-')); process.env.AVA_CREATIVE_DIR = dir; });
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

  it('the sheet shows each side, the right way round', async () => {
    const d = await ready('Sides');
    // A cube with a colour on each face, so a swapped view is caught.
    const r = await run('Sides', `import bpy
bpy.ops.mesh.primitive_cube_add()
o = bpy.context.object
for n, c in (("r",(1,0,0,1)),("g",(0,1,0,1)),("b",(0,0,1,1)),("y",(1,1,0,1)),("w",(1,1,1,1)),("k",(0,0,0,1))):
    m = bpy.data.materials.new(n); m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = c
    o.data.materials.append(m)
want = {(0,-1,0):0, (1,0,0):1, (0,1,0):2, (0,0,1):3, (0,0,-1):4, (-1,0,0):5}
for p in o.data.polygons:
    p.material_index = want[tuple(round(v) for v in p.normal)]`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('You are looking at, in order: the preview; the six-view sheet');
    const sheet = pictures(r)[1];
    expect([sheet.width, sheet.height]).toEqual([1024, 682]);
    const at = (col: number, row: number) => mean(sheet, col * 342 + 130, row * 342 + 130, col * 342 + 210, row * 342 + 210);
    const [front, right, back, top, under] = [at(0, 0), at(1, 0), at(0, 1), at(1, 1), at(2, 1)];
    expect(front[0]).toBeGreaterThan(front[1] * 1.5);                          // red
    expect(right[1]).toBeGreaterThan(right[0] * 1.5);                          // green
    expect(back[2]).toBeGreaterThan(back[0] * 1.5);                            // blue
    expect(Math.min(top[0], top[1])).toBeGreaterThan(top[2] * 1.5);            // yellow
    expect(Math.max(...under) - Math.min(...under)).toBeLessThan(30);          // white
    expect(Math.min(...under)).toBeGreaterThan(120);
    expect((await readdir(join(d, '.look'))).filter((f) => f.startsWith('_'))).toEqual([]);
  }, 90_000);

  it('the camera, lights and stand-ins for the pictures never reach the model', async () => {
    await ready('Clean');
    await run('Clean', 'import bpy\nbpy.ops.mesh.primitive_cube_add()\nava_show(wireframe=True)\nava_proof()');
    const r = await run('Clean', 'import bpy\nprint("HAS", sorted(o.name for o in bpy.data.objects), len(bpy.data.materials), bpy.context.scene.camera)');
    expect(r.output).toContain("HAS ['Cube'] 0 None");
  }, 90_000);

  it('finds each fault, and ava_clean() mends all but the real hole', async () => {
    await ready('Faults');
    const r = await run('Faults', `import bpy, bmesh
bpy.ops.mesh.primitive_cube_add(); a = bpy.context.object; a.name = "Box"; a.scale = (2, 1, 1)
bm = bmesh.new(); bm.from_mesh(a.data); bm.faces.ensure_lookup_table()
bm.faces[0].normal_flip(); bmesh.ops.delete(bm, geom=[bm.faces[5]], context="FACES"); bm.verts.new((0, 0, 0)); bm.to_mesh(a.data); bm.free()
bpy.ops.mesh.primitive_cube_add(location=(5, 0, 0)); b = bpy.context.object; b.name = "Split"
bm = bmesh.new(); bm.from_mesh(b.data); bmesh.ops.split_edges(bm, edges=bm.edges[:]); bm.to_mesh(b.data); bm.free()
bpy.ops.mesh.primitive_cube_add(location=(9, 0, 0)); c = bpy.context.object; c.name = "Mirror"; c.scale = (-1, 1, 1)
bpy.ops.mesh.primitive_plane_add(location=(0, 5, 0)); bpy.context.object.name = "Leaf"
me = bpy.data.meshes.new("Bare"); me.from_pydata([(0,0,0),(1,0,0),(0,1,0)], [], [(0,1,2)]); bpy.context.collection.objects.link(bpy.data.objects.new("Bare", me))`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('CHECK THESE');
    expect(r.output).toMatch(/Faces pointing the wrong way[^\n]*: Box 1 of 5\./);
    expect(r.output).toMatch(/Open edges[^\n]*Box 4, Split 24 \(16 points sit on top of another: ava_clean\(\) joins them\), Leaf 4/);
    expect(r.output).toMatch(/Points with no face[^\n]*: Box 1\./);
    expect(r.output).toMatch(/Negative scale[^\n]*: Mirror\./);
    expect(r.output).toMatch(/Scale not applied[^\n]*: Box\./);
    expect(r.output).toMatch(/No UVs[^\n]*: Bare\./);
    expect(r.output).toContain('No material: Box, Split, Mirror, Leaf, Bare.');
    expect(r.output).toContain("The brief's budget, to hold");

    const c = await run('Faults', 'import bpy\nava_clean()\nprint("AT", [tuple(round(v, 2) for v in bpy.data.objects[n].dimensions) for n in ("Box", "Mirror")])');
    expect(c.output).toContain('AVA_CLEAN: Split: 16 doubled points joined');
    expect(c.output).toContain('AT [(4.0, 2.0, 2.0), (2.0, 2.0, 2.0)]'); // the shape has not changed
    expect(c.output).toMatch(/Open edges[^\n]*: Box 4, Leaf 4, Bare 3\./);
    expect(c.output).not.toMatch(/wrong way|Negative scale|Scale not applied|Points with no face/);
    const again = await run('Faults', 'import bpy\nava_clean()');
    expect(again.output).toContain('AVA_CLEAN: nothing needed tidying');
  }, 120_000);

  // The alloy crate (17 Dec 2026): solid in Blender, see-through in Unreal.
  const HOLLOW = `import bpy, bmesh
from mathutils import Vector
def box(name, size, at, gone):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at); o = bpy.context.object; o.name = name; o.scale = size
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=True)
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.dot(Vector(gone)) > 0.9], context="FACES")
    bm.to_mesh(o.data); bm.free()
    return o
base = box("Base", (1, .6, .4), (0, 0, .2), (0, 0, 1)); lid = box("Lid", (1, .6, .1), (0, 0, .45), (0, 0, -1))
`;

  it('a closed case with no inside is caught, and one with walls is not', async () => {
    await ready('Hollow');
    const r = await run('Hollow', HOLLOW);
    expect(r.output).toMatch(/Walls with only an outside[^\n]*: Base \d+%, Lid \d+%\./);
    const solid = await run('Hollow', `import bpy
for n in ("Base", "Lid"):
    m = bpy.data.objects[n].modifiers.new("Walls", "SOLIDIFY"); m.thickness = 0.02; m.offset = -1`);
    expect(solid.output).not.toMatch(/Walls with only an outside|wrong way/);
  }, 90_000);

  it('inner walls turned into the wall are found under a closed lid on a rig, put right, and never turned back', async () => {
    await ready('Turned');
    const inner = `
def floor():
    o = bpy.data.objects["Case"]
    f = min((f for f in o.data.polygons if abs(f.normal.z) > 0.9 and f.area > 0.3 and 0.01 < f.center.z < 0.05), key=lambda f: f.center.z)
    return "up" if f.normal.z > 0 else "down"
`;
    const r = await run('Turned', `${HOLLOW}${inner}
for o in (base, lid):
    m = o.modifiers.new("Walls", "SOLIDIFY"); m.thickness = 0.02; m.offset = -1
    bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier="Walls")
    o.vertex_groups.new(name=o.name.lower()).add(range(len(o.data.vertices)), 1.0, "REPLACE")
for f in base.data.polygons:
    c = f.center
    if 0.01 < c.z < 0.39 and abs(c.x) < 0.49 and abs(c.y) < 0.29: f.flip()
bpy.ops.object.select_all(action="DESELECT"); lid.select_set(True); base.select_set(True)
bpy.context.view_layer.objects.active = base; bpy.ops.object.join(); base.name = "Case"
bpy.ops.object.armature_add(); rig = bpy.context.object; bpy.ops.object.mode_set(mode="EDIT")
rig.data.edit_bones[0].name = "base"; b = rig.data.edit_bones.new("lid"); b.head = (0, .3, .4); b.tail = (0, 0, .4)
bpy.ops.object.mode_set(mode="OBJECT"); base.parent = rig; base.modifiers.new("Rig", "ARMATURE").object = rig
print("FLOOR", floor())`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('FLOOR down');
    expect(r.output).toMatch(/Faces pointing the wrong way[^\n]*: Case 5 of/);
    const c = await run('Turned', `import bpy${inner}ava_clean()\nprint("FLOOR", floor())\nava_clean()\nprint("AGAIN", floor())`);
    expect(c.output).toContain('AVA_CLEAN: Case: 5 faces turned round');
    expect(c.output).toContain('FLOOR up');
    expect(c.output).toContain('AGAIN up');
    expect(c.output).not.toMatch(/wrong way|Walls with only/);
  }, 120_000);

  it('ava_clean() never joins solid pieces that only touch: a lip on a rim, or a lid on its base', async () => {
    await ready('Lipped');
    // Joining the lip to the rim is what turned the alloy crate's inner walls.
    const r = await run('Lipped', `${HOLLOW}
for o in (base, lid):
    m = o.modifiers.new("Walls", "SOLIDIFY"); m.thickness = 0.02; m.offset = -1; m.use_even_offset = True
    bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier="Walls")
bpy.data.objects.remove(lid)
bm = bmesh.new(); bm.from_mesh(base.data)
ring = [[bm.verts.new((sx * x, sy * y, z)) for sx, sy in ((-1,-1),(1,-1),(1,1),(-1,1))] for x, y, z in ((.48,.28,.4),(.49,.29,.4),(.49,.29,.41),(.48,.28,.41))]
for a in range(4):
    for i in range(4):
        j = (i + 1) % 4; n = ring[(a + 1) % 4]
        bm.faces.new((ring[a][i], ring[a][j], n[j], n[i]))
new = [f for f in bm.faces if all(v in {p for q in ring for p in q} for v in f.verts)]
bmesh.ops.recalc_face_normals(bm, faces=new)
bm.to_mesh(base.data); bm.free()
n = len(base.data.vertices)
ava_clean()
print("POINTS", n == len(base.data.vertices), "FLOOR", [round(f.normal.z) for f in base.data.polygons if abs(f.normal.z) > 0.9 and 0.01 < f.center.z < 0.05])`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('POINTS True FLOOR [1]');
    expect(r.output).not.toMatch(/wrong way|Walls with only|three or more/);
  }, 60_000);

  it('a sound model has nothing to check', async () => {
    await ready('Sound');
    const r = await run('Sound', 'import bpy\nbpy.ops.mesh.primitive_uv_sphere_add()\no = bpy.context.object\nm = bpy.data.materials.new("M"); o.data.materials.append(m)\no.modifiers.new("b", "SUBSURF")');
    expect(r.output).not.toContain('CHECK THESE');
  }, 60_000);

  it('shows a part on request, and says plainly when it cannot', async () => {
    await ready('Parts');
    const bad = await run('Parts', 'import bpy\nbpy.ops.mesh.primitive_cube_add()\nava_show("Lid")');
    expect(bad.success).toBe(false);
    expect(bad.output).toContain('there is no object called Lid. The model has: Cube');
    const r = await run('Parts', `import bpy
bpy.ops.mesh.primitive_cube_add(); bpy.context.object.name = "Body"
bpy.ops.mesh.primitive_cube_add(size=.2, location=(0,0,4)); k = bpy.context.object; k.name = "Knob"
bpy.ops.mesh.primitive_cube_add(size=.5); h = bpy.context.object; h.name = "Cutter"; h.hide_render = True; h.hide_set(True)
ava_show("Knob", angle=(30, 20), label="The knob"); ava_show("Cutter", alone=True); ava_show(angle="top", wireframe=True); ava_show(); ava_show()`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('four pictures is the most in one run');
    expect(r.output).toContain('The knob; Cutter, three-quarter; Whole model, top, wireframe; Whole model, three-quarter.');
    const p = pictures(r);
    expect(p.length).toBe(6);
    for (const i of [2, 3]) {        // each part fills the middle, the hidden one included
      const m = mean(p[i], 450, 450, 570, 570);
      expect(Math.max(...m)).toBeGreaterThan(80);
    }
    const after = await run('Parts', 'import bpy\nprint("HIDDEN", bpy.data.objects["Cutter"].hide_render, bpy.data.objects["Cutter"].hide_get())');
    expect(after.output).toContain('HIDDEN True True');
  }, 120_000);

  it('the proof shows what the export lost, and that a bake brings it back with no colour leaking between parts', async () => {
    const d = await ready('Proof');
    const r = await run('Proof', `import bpy
bpy.ops.mesh.primitive_cube_add(); o = bpy.context.object
m = bpy.data.materials.new("Red"); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]; o.data.materials.append(m)
n = m.node_tree.nodes.new("ShaderNodeValToRGB"); n.color_ramp.elements[0].color = (1,0,0,1); n.color_ramp.elements[1].color = (1,0,0,1)
m.node_tree.links.new(n.outputs[0], b.inputs["Base Color"])
t = m.node_tree.nodes.new("ShaderNodeTexNoise"); m.node_tree.links.new(t.outputs[0], n.inputs[0])
bpy.ops.mesh.primitive_cube_add(size=.5, location=(0,0,3)); g = bpy.context.object; g.name = "Glow"
k = bpy.data.materials.new("Glow"); k.use_nodes = True; e = k.node_tree.nodes["Principled BSDF"]; e.inputs["Emission Color"].default_value = (0,0,1,1); e.inputs["Emission Strength"].default_value = 4
g.data.materials.append(k)
ava_proof("front")`);
    expect(r.output).toContain('Bake it: ava_unwrap() first, so every part has its own space');
    const red = (p: PNG, x: number) => { const m = mean(p, x, 480, x + 30, 510); return m[0] - m[1]; };
    let p = pictures(r)[2];
    expect(red(p, 240)).toBeGreaterThan(60);
    expect(red(p, 752)).toBeLessThan(15);                       // the pattern did not export
    const baked = await run('Proof', 'import bpy\nava_unwrap()\nava_bake(size=128, samples=1)\nava_proof("front")');
    expect(baked.output).not.toMatch(/UVs overlap|carries NONE/);
    p = pictures(baked)[2];
    expect(red(p, 752)).toBeGreaterThan(60);
    // Small texture, islands close together: nothing but the glowing part may glow.
    const look = await run('Proof', `import bpy
o = bpy.data.objects["Cube"]; img = bpy.data.images["proof_Emission"]; px = img.pixels[:]; uv = o.data.uv_layers[0].data
leaks = 0
for poly in o.data.polygons:
    us = [uv[i].uv for i in poly.loop_indices]; c = sum((u for u in us[1:]), us[0].copy()) / len(us)
    for t in (0.0, 0.5, 0.9, 0.97):
        for u in us:
            q = c.lerp(u, t); i = (int(q.y * 128) * 128 + int(q.x * 128)) * 4
            leaks += px[i + 2] > 0.02
print("LEAKS", leaks)`);
    expect(look.output).toContain('LEAKS 0');
    const bakedOverlap = await run('Proof', `import bpy
a, b = (bpy.data.objects[n].data.uv_layers[0].data for n in ("Glow", "Cube"))
for i in range(len(a)): a[i].uv = b[i].uv`);
    expect(bakedOverlap.output).toMatch(/UVs overlap on M_proof_Baked/);
    expect(existsSync(join(d, '.look', '_proof.glb'))).toBe(false);
  }, 180_000);

  it('MCP takes the same pictures from a copy, and never writes to it', async () => {
    const d = await ready('Copy');
    await run('Copy', 'import bpy\nbpy.ops.mesh.primitive_cube_add()');
    const copy = join(d, 'other.blend');
    await copyFile(join(d, 'copy.blend'), copy);
    const was = await stat(copy);
    const got = await takeLooks({
      exe: blender!.path, blend: copy, assetDir: d, sheet: true,
      asked: [{ kind: 'proof', at: [0, 0], label: 'Proof' }, { kind: 'show', objects: ['Nope'], at: [0, 0], wireframe: false, alone: false, zoom: 1, label: 'Nope' }],
      preview: { path: join(d, 'preview2.png'), center: [0, 0, 0], sizeM: [2, 2, 2] },
    });
    expect(got?.looks.map((l) => l.file)).toEqual(['sheet.png', 'look1.png']);
    expect(got?.warnings.join()).toContain('Nope is not in the model any more');
    expect(got?.preview).toBe(true);
    expect((await readFile(join(d, 'preview2.png'))).length).toBeGreaterThan(1000);
    expect((await stat(copy)).mtimeMs).toBe(was.mtimeMs);
    expect((await readdir(join(d, '.look'))).sort()).toEqual(['look1.png', 'sheet.png']);
  }, 90_000);
});
