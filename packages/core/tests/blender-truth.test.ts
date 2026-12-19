/**
 * Blender room upgrade, Phase 1 (16 Dec 2026): what the room says is true.
 * Each test is a fault found in the review. Always in a scratch folder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, readFile, writeFile, readdir, utimes, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkBlenderScript, codeOnly } from '../src/tools/blender/script-check.js';
import { DesignBuildModelTool, DesignRestoreModelTool } from '../src/tools/blender/build-model.js';
import { keepBefore } from '../src/tools/blender/before-run.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { DesignProposeModelBriefTool, agreeModelBrief, BRIEF_FIELDS } from '../src/tools/blender/model-brief.js';

describe('the script check reads code, not words', () => {
  it.each([
    'for socket in node.inputs: print(socket.name)',
    'socket = node.inputs["Base Color"]\nsocket.default_value = (1, 0, 0, 1)',
    '# the client requests a worn look, like a subprocess of ageing',
    'print("this requests nothing from os.system")',
    'import re\nre.compile("x")',
    "g.interface.new_socket('Color', in_out='OUTPUT', socket_type='NodeSocketColor')",
    '"""A note about http and ctypes."""\nimport bpy',
  ])('allows %s', (s) => expect(checkBlenderScript(s)).toBeNull());

  it.each([
    ['import os, socket', 'network'],
    ['import os; import socket as s', 'network'],
    ['from urllib import request', 'network'],
    ['from http.client import HTTPConnection', 'network'],
    ['requests.get("x")', 'network'],
    ['from os import path, system', 'other programs'],
    ['import bpy, subprocess', 'other programs'],
    ['exec("import soc" + "ket")', 'hidden in text'],
    ['__import__("so" + "cket")', 'hidden in text'],
    ['import importlib', 'hidden in text'],
    ['print(f"{__import__(\'os\')}")', 'hidden in text'],
    ['import ctypes', 'native code'],
    ['x = "it\'s" ; import socket', 'network'],
  ])('refuses %s', (s, why) => expect(checkBlenderScript(s)).toContain(why));

  it('blanks text and comments only', () => {
    expect(codeOnly('a = "x # y"  # note\nb = \'\'\'multi\nline\'\'\'')).toBe('a = ""  \nb = \'\'\'\'\'\'');
  });
});

describe('the copy from before a run', () => {
  it('puts back what changed, removes what was added, and leaves their own saving alone', async () => {
    const d = await mkdtemp(join(tmpdir(), 'ava-before-'));
    try {
      await mkdir(join(d, 'textures'));
      for (const [f, t] of [['m.blend', 'old'], ['textures/a.png', 'old'], ['brief.json', 'old']]) await writeFile(join(d, f), t);
      const past = new Date(Date.now() - 60_000);
      await utimes(join(d, 'textures/a.png'), past, past);
      const before = await keepBefore(d, 'm');
      await writeFile(join(d, 'textures/a.png'), 'new!'); await writeFile(join(d, 'extra.png'), 'x');
      await writeFile(join(d, 'm.blend'), 'saved by them'); await writeFile(join(d, 'brief.json'), 'edited by them');
      expect(await before.putBack(true)).toEqual([]);
      expect(await readFile(join(d, 'textures/a.png'), 'utf-8')).toBe('old');
      expect(existsSync(join(d, 'extra.png'))).toBe(false);
      expect(await readFile(join(d, 'm.blend'), 'utf-8')).toBe('saved by them');
      expect(await readFile(join(d, 'brief.json'), 'utf-8')).toBe('edited by them');
      expect(existsSync(join(d, '.before'))).toBe(false);

      // Cut off with the app: the earlier model is kept as a version, nothing is put back.
      await keepBefore(d, 'm');
      await writeFile(join(d, 'm.blend'), 'later');
      const next = await keepBefore(d, 'm');
      expect(await readFile(join(d, 'versions', next.interrupted!), 'utf-8')).toBe('saved by them');
      expect(await readFile(join(d, 'm.blend'), 'utf-8')).toBe('later');
    } finally { await rm(d, { recursive: true, force: true }); }
  });
});

const blender = await findBlender();

describe.skipIf(!blender)('in Blender', () => {
  let dir: string;
  const tool = new DesignBuildModelTool();
  const run = (args: Record<string, unknown>, signal?: AbortSignal) => tool.execute(args, { cwd: '.', signal } as never);
  const ready = async (name: string) => {
    await new DesignProposeModelBriefTool().execute({ name, ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', reasoning: 'r' });
    await agreeModelBrief(name.toLowerCase().replace(/ /g, '-'));
    return join(dir, 'blender', name.toLowerCase().replace(/ /g, '-'));
  };
  const hash = async (p: string) => createHash('md5').update(await readFile(p)).digest('hex');
  /** Every file of the model itself, with its content. */
  const state = async (d: string) => {
    const out: Record<string, string> = {};
    for (const f of (await readdir(d, { recursive: true, withFileTypes: true }))) {
      if (!f.isFile()) continue;
      const p = join(f.parentPath, f.name).slice(d.length + 1).replace(/\\/g, '/');
      if (!/^(scripts|versions|history|\.before)\/|^(script\.py|making\.jsonl|history\.json|brief\.json)$/.test(p)) out[p] = await hash(join(d, p));
    }
    return out;
  };
  const glb = async (p: string) => { const b = await readFile(p); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf-8')); };
  const CUBE = (extra = '') => `import bpy\nbpy.ops.mesh.primitive_cube_add()\no = bpy.context.object\nm = bpy.data.materials.new("M")\nm.use_nodes = True\nb = m.node_tree.nodes["Principled BSDF"]\no.data.materials.append(m)\n${extra}`;

  beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'ava-truth-')); process.env.AVA_CREATIVE_DIR = dir; });
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

  it('a late error, a failed export, a timeout and Stop all leave the model exactly as it was', async () => {
    const d = await ready('Truth');
    expect((await run({ name: 'Truth', script: CUBE('ava_unwrap()\nava_bake(size=64, samples=1)') })).success).toBe(true);
    const was = await state(d);
    expect(Object.keys(was)).toContain('textures/truth_BaseColor.png');

    const change = 'm = bpy.data.materials["M"]\nm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0, 0, 1, 1)\nava_bake(size=64, samples=1)\nopen(os.path.join(ASSET_DIR, "extra.txt"), "w").write("x")\n';
    const late = await run({ name: 'Truth', script: `import bpy, os\n${change}raise ValueError("late")` });
    expect(late.output).toContain('Nothing was saved');
    expect(late.output).toContain('raise ValueError("late")'); // the line it happened on
    expect(await state(d)).toEqual(was);

    const exp = await run({ name: 'Truth', script: `import bpy, os\n${change}import io_scene_gltf2\ndef boom(*a, **k): raise RuntimeError("export broke")\nio_scene_gltf2.ExportGLTF2.execute = boom` });
    expect(exp.success).toBe(false);
    expect(exp.output).toContain('Saving or exporting failed');
    expect(exp.output).toContain('Nothing was saved');
    expect(await state(d)).toEqual(was);

    const slow = await run({ name: 'Truth', timeout_seconds: 30, script: `import bpy, os, time\n${change}import io_scene_gltf2\ndef wait(*a, **k): time.sleep(120)\nio_scene_gltf2.ExportGLTF2.execute = wait` });
    expect(slow.output).toContain('Nothing was saved');
    expect(await state(d)).toEqual(was);

    const stop = new AbortController();
    setTimeout(() => stop.abort(), 9000);
    const stopped = await run({ name: 'Truth', script: `import bpy, os, time\n${change}time.sleep(60)` }, stop.signal);
    expect(stopped.output).toContain('Stopped before Blender finished. Nothing was saved');
    expect(await state(d)).toEqual(was);
    expect(existsSync(join(d, '.before'))).toBe(false);
  }, 240_000);

  it('never saves over what they saved themselves while it ran', async () => {
    const d = await ready('Theirs');
    await run({ name: 'Theirs', script: CUBE() });
    // Their own Blender saving the file part-way through: anything that changes it.
    const going = run({ name: 'Theirs', script: 'import bpy, os, time\nopen(os.path.join(ASSET_DIR, "running.txt"), "w").close()\ntime.sleep(4)\nbpy.ops.mesh.primitive_cone_add()' });
    while (!existsSync(join(d, 'running.txt'))) await new Promise((r) => setTimeout(r, 50));
    const blend = join(d, 'theirs.blend');
    await writeFile(blend, await readFile(blend));
    const theirs = await hash(blend);
    const res = await going;
    expect(res.success).toBe(false);
    expect(res.output).toContain('They saved "Theirs" in their own Blender');
    expect(await hash(blend)).toBe(theirs);
    expect(existsSync(join(d, 'running.txt'))).toBe(false);
  }, 120_000);

  it('hidden shapes stay out of the .glb and .fbx, and the report names them', async () => {
    const d = await ready('Hidden');
    const r = await run({ name: 'Hidden', fbx: true, script: [
      'import bpy', 'bpy.ops.mesh.primitive_cube_add(); bpy.context.object.name = "Body"',
      'bpy.ops.mesh.primitive_cube_add(size=9); c = bpy.context.object; c.name = "CutterA"; c.hide_render = True',
      'bpy.ops.mesh.primitive_cube_add(size=9); c = bpy.context.object; c.name = "CutterB"; c.hide_viewport = True',
      'bpy.ops.object.camera_add(); bpy.ops.object.light_add(type="SUN")',
    ].join('\n') });
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('left out of the export (still in the .blend): CutterA, CutterB');
    expect(r.output).toContain('1 mesh objects, 12 triangles, overall size 2 × 2 × 2 m');
    expect(r.output).not.toMatch(/INFO|AVA_SAVING|FBX export|export finished/);
    expect((await glb(join(d, 'hidden.glb'))).nodes.map((n: { name: string }) => n.name)).toEqual(['Body']);
    const back = await run({ name: 'Hidden', script: `import bpy, os\nbefore = set(bpy.data.objects)\nbpy.ops.import_scene.fbx(filepath=os.path.join(ASSET_DIR, "hidden.fbx"))\nnew = [o for o in bpy.data.objects if o not in before]\nprint("FBX", sorted(o.type for o in new))\nfor o in new: bpy.data.objects.remove(o)` });
    expect(back.output).toContain("FBX ['MESH']");
  }, 120_000);

  it('a glow, a see-through part and a clean cut-out survive the bake; glass is named', async () => {
    const d = await ready('Lantern');
    const r = await run({ name: 'Lantern', script: CUBE([
      'b.inputs["Base Color"].default_value = (0.5, 0.5, 0.5, 1)',
      'b.inputs["Emission Color"].default_value = (1, 0.5, 0.1, 1)', 'b.inputs["Emission Strength"].default_value = 5',
      'b.inputs["Alpha"].default_value = 0.3', 'b.inputs["Transmission Weight"].default_value = 1',
      'ava_unwrap()', 'ava_bake(size=64, samples=1)',
      'px = list(bpy.data.images["lantern_Emission"].pixels)[:]; px2 = list(bpy.data.images["lantern_BaseColor"].pixels)[:]',
      // The model's own pixels: the space between the UV islands is empty (alpha 0).
      'own = sorted(round(v, 2) for v in px2[3::4] if v > 0); print("GLOW", max(px[0::4]), "ALPHA", own[len(own) // 2], "FROM", own[0], "TO", own[-1])',
    ].join('\n')) });
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('Baked images cannot carry: see-through glass (M)');
    expect(r.output).toMatch(/GLOW (1\.0|0\.99)/);
    expect(r.output).toContain('ALPHA 0.3');
    const mat = (await glb(join(d, 'lantern.glb'))).materials[0];
    expect(mat.emissiveTexture).toBeTruthy();
    expect(mat.extensions.KHR_materials_emissive_strength.emissiveStrength).toBeCloseTo(5, 1);
    expect(mat.alphaMode).toBe('BLEND');

    // Glow turned off and the part now cut out: no old Emission picture stays behind.
    const again = await run({ name: 'Lantern', script: [
      'import bpy', 'm = bpy.data.materials["M"]; nt = m.node_tree; b = nt.nodes["Principled BSDF"]',
      'b.inputs["Emission Strength"].default_value = 0; b.inputs["Transmission Weight"].default_value = 0',
      'c = nt.nodes.new("ShaderNodeTexChecker"); c.inputs["Scale"].default_value = 2',
      'nt.links.new(c.outputs["Factor" if "Factor" in c.outputs else "Fac"], b.inputs["Alpha"])', 'ava_bake(size=128, samples=1)',
    ].join('\n') });
    expect(again.success, again.output).toBe(true);
    expect(again.output).not.toContain('cannot carry');
    expect(existsSync(join(d, 'textures', 'lantern_Emission.png'))).toBe(false);
    const cut = (await glb(join(d, 'lantern.glb'))).materials[0];
    expect(cut.alphaMode).toBe('MASK');
    expect(cut.emissiveTexture).toBeUndefined();
  }, 180_000);

  it('a plain material bakes to the same four pictures as before', async () => {
    const d = await ready('Plain');
    await run({ name: 'Plain', script: CUBE('ava_unwrap()\nava_bake(size=64, samples=1)') });
    expect((await readdir(join(d, 'textures'))).sort()).toEqual(['plain_BaseColor.png', 'plain_Metallic.png', 'plain_Normal.png', 'plain_Roughness.png']);
    expect((await glb(join(d, 'plain.glb'))).materials[0].alphaMode).toBeUndefined();
  }, 120_000);

  it('sees a live pattern inside a node group', async () => {
    await ready('Grouped');
    const r = await run({ name: 'Grouped', script: CUBE([
      'g = bpy.data.node_groups.new("Wood", "ShaderNodeTree")',
      'g.interface.new_socket("Color", in_out="OUTPUT", socket_type="NodeSocketColor")',
      'n = g.nodes.new("ShaderNodeTexNoise"); e = g.nodes.new("NodeGroupOutput"); g.links.new(n.outputs["Color"], e.inputs[0])',
      'gn = m.node_tree.nodes.new("ShaderNodeGroup"); gn.node_tree = g; m.node_tree.links.new(gn.outputs[0], b.inputs["Base Color"])',
    ].join('\n')) });
    expect(r.output).toContain('carries NONE of the live shader detail in M');
  }, 60_000);

  it('an .fbx is never left showing another model', async () => {
    const d = await ready('Fbx');
    await run({ name: 'Fbx', fbx: true, script: CUBE() });
    const one = await hash(join(d, 'fbx.fbx'));
    const two = await run({ name: 'Fbx', script: 'import bpy\nbpy.ops.mesh.primitive_uv_sphere_add(location=(3, 0, 0))' });
    expect(two.output).toContain('fbx.fbx');
    expect(await hash(join(d, 'fbx.fbx'))).not.toBe(one);
    const back = await new DesignRestoreModelTool().execute({ name: 'Fbx', step: 1 }, { cwd: '.' });
    expect(back.output).toContain('Its .fbx was from a later step');
    expect(existsSync(join(d, 'fbx.fbx'))).toBe(false);
    const entry = JSON.parse(await readFile(join(dir, 'metadata.json'), 'utf-8')).find((i: { id: string }) => i.id === 'model_fbx');
    expect(entry.files).not.toContain('fbx.fbx');
  }, 120_000);
});
