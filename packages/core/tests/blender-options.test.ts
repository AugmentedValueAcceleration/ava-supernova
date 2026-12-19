/**
 * Blender room upgrade, Phase 4 (16 Dec 2026): options side by side, their own
 * art, and a model folder that stands on its own. Always in a scratch folder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DesignBuildModelTool, DesignDuplicateModelTool } from '../src/tools/blender/build-model.js';
import { DesignModelOptionsTool, pickModelOption, readModelOptions } from '../src/tools/blender/options.js';
import { addModelReference, listModelReferences, DesignLookAtArtTool } from '../src/tools/blender/references.js';
import { readModelHistory, restoreModelStep } from '../src/tools/blender/model-history.js';
import { listModels, DesignProposeModelBriefTool, agreeModelBrief, BRIEF_FIELDS } from '../src/tools/blender/model-brief.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { readMaking } from '../src/tools/making-record.js';
import { BlenderLive } from '../src/tools/blender/live.js';
import { DesignLiveOpenModelTool, DesignLiveStepTool, DesignLiveSaveTool } from '../src/tools/blender/live-tools.js';
import { UnsavedInBlenderError } from '../src/tools/blender/live-file.js';
import { realBlenderConnection } from './fixtures/real-blender.js';

const ctx = { cwd: '.' } as never;
let dir: string;
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'ava-options-')); process.env.AVA_CREATIVE_DIR = dir; });
afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

const home = (slug: string) => join(dir, 'blender', slug);
const ready = async (name: string) => {
  await new DesignProposeModelBriefTool().execute({ name, ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', reasoning: 'r' });
  const slug = name.toLowerCase().replace(/ /g, '-');
  await agreeModelBrief(slug);
  return slug;
};
const options = (args: Record<string, unknown>, context = ctx) => new DesignModelOptionsTool().execute(args, context);

describe('asking for options', () => {
  it('needs two to four, with different names, and an agreed brief', async () => {
    const two = [{ label: 'A', script: 'x=1' }, { label: 'B', script: 'x=1' }];
    expect((await options({ name: 'None', question: 'q', options: two })).output).toContain('no brief yet');
    expect((await options({ name: 'None', question: 'q', options: two.slice(1) })).output).toContain('2 to 4');
    expect((await options({ name: 'None', question: 'q', options: [two[0], { label: 'a', script: 'x=1' }] })).output).toContain('same label');
    expect((await options({ name: 'None', options: two })).output).toContain('`question`');
    expect((await options({ name: 'None', pick: 'A' })).output).toContain('no options on the stage');
  });
});

describe('their own art', () => {
  it('takes pictures and models, and nothing else', async () => {
    const slug = await ready('Art Box');
    const src = join(dir, 'theirs'); await mkdir(src, { recursive: true });
    await writeFile(join(src, 'my photo (1).png'), 'x');
    await writeFile(join(src, 'run.exe'), 'x');
    expect(await addModelReference(slug, join(src, 'my photo (1).png'))).toEqual({ ok: true, file: 'references/my-photo-1-.png' });
    expect((await addModelReference(slug, join(src, 'run.exe'))).ok).toBe(false);
    expect((await addModelReference('../x', join(src, 'run.exe'))).ok).toBe(false);
    expect((await addModelReference(slug, join(src, 'gone.png'))).ok).toBe(false);
    expect((await readMaking(home(slug))).filter((e) => e.event === 'brought_in')).toMatchObject([{ by: 'person', original: 'my photo (1).png', file: 'references/my-photo-1-.png' }]);
  });

  it('an .obj brings its material and textures, and nothing from outside its folder', async () => {
    const slug = await ready('Obj Box');
    const src = join(dir, 'obj'); await mkdir(join(src, 'tex maps'), { recursive: true });
    await writeFile(join(dir, 'secret.png'), 'no');
    await writeFile(join(src, 'chair.obj'), 'mtllib chair.mtl\nv 0 0 0\n');
    await writeFile(join(src, 'chair.mtl'), 'newmtl a\nmap_Kd tex maps/oak wood.png\nmap_Bump -bm 0.5 C:\\\\Users\\\\someone\\\\bump.png\nmap_Ks ../secret.png\nmap_d missing.png\n');
    await writeFile(join(src, 'tex maps', 'oak wood.png'), 'x');
    await writeFile(join(src, 'bump.png'), 'x');
    expect(await addModelReference(slug, join(src, 'chair.obj'))).toEqual({ ok: true, file: 'references/chair/chair.obj' });
    const got = (await readdir(join(home(slug), 'references', 'chair'), { recursive: true })).map((f) => f.replace(/\\/g, '/')).sort();
    expect(got).toEqual(['bump.png', 'chair.mtl', 'chair.obj', 'tex maps', 'tex maps/oak wood.png']);
    expect(await listModelReferences(slug)).toEqual(['chair/chair.obj']);
  });
});

const blender = await findBlender();

/** What a .blend links to, from Blender itself. */
async function links(blend: string): Promise<string[]> {
  const py = join(dir, 'links.py');
  await writeFile(py, `import bpy, json\nprint("LINKS" + json.dumps(sorted(i.filepath.replace(chr(92), "/") for i in bpy.data.images if i.source == "FILE")))`);
  const { stdout } = await promisify(execFile)(blender!.path, ['-b', blend, '--factory-startup', '--disable-autoexec', '--python', py], { windowsHide: true });
  return JSON.parse(/LINKS(.*)/.exec(stdout)![1]);
}

const BOX = `import bpy
bpy.ops.mesh.primitive_cube_add(size=1, location=(0,0,0.5)); o = bpy.context.object; o.name = "Body"
m = bpy.data.materials.new("Paint"); m.use_nodes = True
m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.1, 0.3, 0.9, 1)
o.data.materials.append(m)`;
const BAKE = '\nava_unwrap(); ava_bake(size=64)';
const PAINT = (r: number) => `import bpy\nbpy.data.materials["Paint"].node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (${r}, 0, 0, 1)\nava_bake(size=64)`;
const KNOB = 'import bpy\nbpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=4, radius=0.2, location=(0,0,1.1)); bpy.context.object.name="Knob"';

describe.skipIf(!blender)('in Blender', () => {
  const build = (name: string, script: string) => new DesignBuildModelTool().execute({ name, script }, ctx);

  it('versions are built from copies; choosing one makes it the model; going back brings them back', async () => {
    const slug = await ready('Crate');
    const d = home(slug);
    expect((await build('Crate', BOX + BAKE)).success).toBe(true);
    const before = await readFile(join(d, 'crate.blend'));
    const tex = await readFile(join(d, 'textures', 'crate_BaseColor.png'));

    // One fails: nothing is shown, and the one that worked is not built twice.
    const bad = await options({ name: 'Crate', question: 'Which one?', options: [{ label: 'Red', script: PAINT(0.9) }, { label: 'Knob', script: 'oops()' }] });
    expect(bad.success).toBe(false);
    expect(bad.output).toContain('oops');
    expect(bad.output).toContain('are kept for your next try, so send them with their label and no script: "Red"');
    expect(await readModelOptions(slug)).toBeNull();

    const r = await options({ name: 'Crate', question: 'Which one?', options: [{ label: 'Red', note: 'A warm one' }, { label: 'Knob', script: KNOB }] });
    expect(r.success, r.output).toBe(true);
    expect((r.metadata!.more_images as string[]).length).toBe(1);
    // The model did not move.
    expect((await readFile(join(d, 'crate.blend'))).equals(before)).toBe(true);
    expect((await readFile(join(d, 'textures', 'crate_BaseColor.png'))).equals(tex)).toBe(true);
    expect(existsSync(join(d, 'options', '.draft'))).toBe(false);

    const stage = (await readModelOptions(slug))!;
    expect(stage).toMatchObject({ status: 'waiting', question: 'Which one?', options: [{ label: 'Red', note: 'A warm one' }, { label: 'Knob' }] });
    for (const o of stage.options) { expect(existsSync(join(d, o.glb))).toBe(true); expect(existsSync(join(d, o.preview))).toBe(true); }
    expect((await listModels()).find((m) => m.slug === slug)!.options?.set).toBe(stage.set);

    // They pick the red one.
    expect(await pickModelOption(slug, stage.set, 0)).toEqual({ label: 'Red', step: 2 });
    expect((await readFile(join(d, 'textures', 'crate_BaseColor.png'))).equals(tex)).toBe(false);
    expect(await links(join(d, 'crate.blend'))).toContain('//textures/crate_BaseColor.png');
    expect(await readModelOptions(slug)).toMatchObject({ status: 'picked', picked: 0 });
    expect((await readModelHistory(slug)).map((s) => s.label)).toEqual(['Step 1', 'Red']);

    // Change of mind: the other one is still there. Asked for in words this time.
    const p = await options({ name: 'Crate', pick: 'knob' });
    expect(p.output).toContain('"Knob" is the model now, saved as step 3');
    expect((await readFile(join(d, 'textures', 'crate_BaseColor.png'))).equals(tex)).toBe(true);
    expect(await readModelOptions(slug)).toMatchObject({ status: 'picked', picked: 1 });

    // Building on takes them off the stage; going back puts them there again.
    const next = await build('Crate', 'import bpy\nassert "Knob" in bpy.data.objects');
    expect(next.success, next.output).toBe(true);
    expect(await readModelOptions(slug)).toBeNull();
    await restoreModelStep(slug, 1);
    expect(await readModelOptions(slug)).toMatchObject({ set: stage.set, status: 'waiting' });
    await restoreModelStep(slug, 2);
    expect(await readModelOptions(slug)).toMatchObject({ status: 'picked', picked: 0 });

    const making = await readMaking(d);
    expect(making.filter((e) => e.event === 'options_shown')).toHaveLength(1);
    expect(making.filter((e) => e.event === 'option_picked').map((e) => [e.by, e.label])).toEqual([['person', 'Red'], ['ava', 'Knob']]);
    expect(making.some((e) => e.event === 'outside_change')).toBe(false);
    expect(await pickModelOption(slug, 'no-such-set', 0)).toBeNull();
    expect(await pickModelOption(slug, stage.set, 9)).toBeNull();
  }, 240_000);

  it('can start a model: nothing is built until they choose, and hand changes are never lost', async () => {
    const slug = await ready('Lamp');
    const d = home(slug);
    const r = await options({ name: 'Lamp', question: 'Which shape?', options: [{ label: 'Plain', script: BOX + BAKE }, { label: 'Round', script: KNOB }] });
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('Nothing is built until they choose');
    expect(existsSync(join(d, 'lamp.blend'))).toBe(false);
    const stage = (await readModelOptions(slug))!;
    expect(await pickModelOption(slug, stage.set, 0)).toEqual({ label: 'Plain', step: 1 });
    expect(await links(join(d, 'lamp.blend'))).toEqual(expect.arrayContaining(['//textures/lamp_BaseColor.png']));
    // Saved by hand in Blender since, then they pick the other: theirs is in versions/.
    const theirs = Buffer.concat([await readFile(join(d, 'lamp.blend')), Buffer.from('mine')]);
    await writeFile(join(d, 'lamp.blend'), theirs);
    await pickModelOption(slug, stage.set, 1);
    const kept = await readdir(join(d, 'versions'));
    expect((await Promise.all(kept.map((v) => readFile(join(d, 'versions', v))))).some((b) => b.equals(theirs))).toBe(true);
  }, 240_000);

  it('Stop leaves nothing behind', async () => {
    const slug = await ready('Stopped');
    const stop = new AbortController();
    const going = options({ name: 'Stopped', question: 'q', options: [{ label: 'A', script: 'import time\ntime.sleep(60)' }, { label: 'B', script: BOX }] }, { cwd: '.', signal: stop.signal } as never);
    setTimeout(() => stop.abort(), 3000);
    expect((await going).output).toContain('Nothing went on the stage');
    expect(await readdir(join(home(slug), 'options'))).toEqual([]);
    expect(await readModelOptions(slug)).toBeNull();
  }, 60_000);

  it('a copy reads its own textures, not the original\'s', async () => {
    const slug = await ready('Tin');
    expect((await build('Tin', BOX)).success).toBe(true);
    expect((await build('Tin', BAKE)).success).toBe(true);          // baked on a saved model: the case that kept full paths
    expect(await links(join(home(slug), 'tin.blend'))).toContain('//textures/tin_BaseColor.png');
    // One from before this fix, with full paths in it.
    const py = join(dir, 'old.py');
    await writeFile(py, 'import bpy, os\nfor i in bpy.data.images:\n    if i.filepath: i.filepath_raw = bpy.path.abspath(i.filepath)\nbpy.ops.wm.save_mainfile(relative_remap=False)');
    await promisify(execFile)(blender!.path, ['-b', join(home(slug), 'tin.blend'), '--factory-startup', '--python', py], { windowsHide: true });
    expect((await links(join(home(slug), 'tin.blend')))[0]).not.toMatch(/^\/\//);
    await new DesignDuplicateModelTool().execute({ from: 'Tin', to: 'Tin two' }, ctx);
    expect(await links(join(home('tin-two'), 'tin-two.blend'))).toContain('//textures/tin_BaseColor.png');
    expect(existsSync(join(home('tin-two'), 'options'))).toBe(false);
  }, 180_000);

  it('their models and pictures go into the build, and can be looked at first', async () => {
    const slug = await ready('Bench');
    const d = home(slug);
    await build('Maker', BOX); // no brief: refused, so make the art directly
    const art = join(dir, 'art'); await mkdir(art, { recursive: true });
    const py = join(dir, 'art.py');
    await writeFile(py, `import bpy, os, sys
d = sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
img = bpy.data.images.new("wood", 32, 32); img.generated_color = (0.6, 0.3, 0.1, 1)
img.filepath_raw = os.path.join(d, "wood.png"); img.file_format = "PNG"; img.save()
bpy.ops.mesh.primitive_cube_add(size=2); o = bpy.context.object; o.name = "Their Cube"
m = bpy.data.materials.new("Wood"); m.use_nodes = True
t = m.node_tree.nodes.new("ShaderNodeTexImage"); t.image = img
m.node_tree.links.new(t.outputs["Color"], m.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
o.data.materials.append(m)
bpy.ops.export_scene.gltf(filepath=os.path.join(d, "cube.glb"), export_format="GLB", export_draco_mesh_compression_enable=True)
bpy.ops.export_scene.fbx(filepath=os.path.join(d, "cube.fbx"), path_mode="COPY", embed_textures=True)
bpy.ops.wm.obj_export(filepath=os.path.join(d, "cube.obj"), path_mode="RELATIVE")`);
    await promisify(execFile)(blender!.path, ['-b', '--factory-startup', '--python', py, '--', art], { windowsHide: true });
    for (const f of ['cube.glb', 'cube.fbx', 'cube.obj', 'wood.png']) expect((await addModelReference(slug, join(art, f))).ok, f).toBe(true);
    expect(await listModelReferences(slug)).toEqual(['cube.fbx', 'cube.glb', 'cube/cube.obj', 'wood.png']);

    const look = (file?: string) => new DesignLookAtArtTool().execute({ name: 'Bench', ...(file ? { file } : {}) });
    expect((await look()).output).toContain('cube.fbx, cube.glb, cube/cube.obj, wood.png');
    for (const f of ['cube.glb', 'cube.fbx', 'cube.obj']) {
      const l = await look(f);
      expect(l.success, l.output).toBe(true);
      expect(l.output).toContain('12 triangles, 2.000 x 2.000 x 2.000 m');
      expect(l.metadata!.base64_image).toBeTruthy();
    }
    expect((await look('references/wood.png')).metadata!.mime_type).toBe('image/png');

    const r = await build('Bench', `import bpy
a = ava_bring_in("cube.glb")
b = ava_bring_in("cube.obj"); b[0].location.x = 4
c = ava_bring_in("cube.fbx", as_guide=True)
i = ava_bring_in("references/wood.png")
assert i.size[0] == 32
m = bpy.data.materials.new("Top"); m.use_nodes = True
t = m.node_tree.nodes.new("ShaderNodeTexImage"); t.image = i
m.node_tree.links.new(t.outputs["Color"], m.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
b[0].data.materials.clear(); b[0].data.materials.append(m)`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('24 triangles');                  // the guide is not in it
    expect(await links(join(d, 'bench.blend'))).toContain('//references/wood.png');
    expect((await build('Bench', 'ava_bring_in("nope.glb")')).output).toContain('It has: cube.fbx, cube.glb, cube/');
    expect((await build('Bench', 'ava_bring_in("../brief.json")')).success).toBe(false);

  }, 240_000);

  it('with the model open in their Blender: unsaved work is never lost, and Blender shows what they chose', async () => {
    const slug = await ready('Open Box');
    const d = home(slug);
    const conn = await realBlenderConnection(blender!.path, dir);
    const live = BlenderLive.current();
    live.launch = async () => conn as never;
    try {
      expect((await live.connect()).state).toBe('ready');
      const open = () => new DesignLiveOpenModelTool().execute({ name: 'Open Box' }, ctx);
      const step = (script: string) => new DesignLiveStepTool().execute({ script }, ctx);
      const names = () => conn.raw('import bpy\nresult = {"n": sorted(o.name for o in bpy.data.objects)}');
      expect((await open()).success).toBe(true);
      expect((await step(BOX + BAKE)).output).toContain('Step done');
      const two = { name: 'Open Box', question: 'Which?', options: [{ label: 'Knob', script: KNOB }, { label: 'Red', script: PAINT(0.9) }] };
      expect((await options(two)).output).toContain("changes that aren't saved");
      const saved = await new DesignLiveSaveTool().execute({ description: 'A box' }, ctx);
      expect(saved.success, saved.output).toBe(true);
      expect(await links(join(d, 'open-box.blend'))).toContain('//textures/open-box_BaseColor.png');

      const r = await options(two);
      expect(r.success, r.output).toBe(true);
      const stage = (await readModelOptions(slug))!;
      // They change something by hand and don't save: the pick waits for them.
      await step('bpy.data.objects["Body"].location.x = 3');
      const was = await readFile(join(d, 'open-box.blend'));
      await expect(pickModelOption(slug, stage.set, 0)).rejects.toBeInstanceOf(UnsavedInBlenderError);
      await expect(restoreModelStep(slug, 1)).rejects.toBeInstanceOf(UnsavedInBlenderError);
      expect((await readFile(join(d, 'open-box.blend'))).equals(was)).toBe(true);
      await conn.raw('import bpy\nbpy.ops.wm.save_mainfile()\nresult = {}');

      expect(await names()).not.toContain('Knob');
      expect(await pickModelOption(slug, stage.set, 0)).toMatchObject({ label: 'Knob' });
      expect(await names()).toContain('Knob');                     // their Blender has the new one open
      await restoreModelStep(slug, 1);
      expect(await names()).not.toContain('Knob');

      // Chosen while Ava wasn't connected: opening it again brings in the new file, not the old one still open.
      live.openModel = null;
      await restoreModelStep(slug, 2);
      expect((await open()).success).toBe(true);
      expect(await names()).toContain('Knob');
      expect((await step('i = bpy.data.objects[0]')).success).toBe(true);
    } finally {
      await live.disconnect();
      live.launch = undefined;
    }
  }, 240_000);
});
