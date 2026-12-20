/**
 * Blender animation plan, Phase 1 (16 Dec 2026): Ava sees a clip move, is told
 * what moved and what looks wrong, and no clip is lost on the way out.
 * Always in a scratch folder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PNG } from 'pngjs';
import { DesignBuildModelTool } from '../src/tools/blender/build-model.js';
import { DesignLiveOpenModelTool, DesignLiveSaveTool, DesignLiveStepTool } from '../src/tools/blender/live-tools.js';
import { BlenderLive } from '../src/tools/blender/live.js';
import { realBlenderConnection } from './fixtures/real-blender.js';
import { takeLooks } from '../src/tools/blender/looks.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { CLIP_HOW, CLIPS_SHORT, oldAnimationCode } from '../src/tools/blender/motion-py.js';
import { KNOWLEDGE_PACKS } from '../src/tools/blender/knowledge/index.js';
import { DesignProposeModelBriefTool, agreeModelBrief, BRIEF_FIELDS } from '../src/tools/blender/model-brief.js';

describe('what Ava is taught', () => {
  it('never shows the old way to reach a clip\'s curves', async () => {
    const dir = join(__dirname, '..', 'src', 'tools', 'blender');
    const texts = [CLIP_HOW, CLIPS_SHORT, await readFile(join(__dirname, '..', 'src', 'agent', 'system-prompt.ts'), 'utf-8')];
    for (const f of await readdir(dir, { withFileTypes: true })) if (f.isFile()) texts.push(await readFile(join(dir, f.name), 'utf-8'));
    for (const t of texts) expect(t).not.toMatch(/\b(?:action|act|anim|a|clip\['action'\])\.(?:fcurves|groups)\b/);
  });

  // The knowledge packs (20 Dec 2026) may name the old way only to say it is
  // gone, beside the error Blender gives; their checks try exactly that.
  it('the knowledge packs name the old way only to say it is gone', () => {
    for (const p of KNOWLEDGE_PACKS) {
      for (const m of p.text.matchAll(/\b(?:action|act|anim|a)\.(?:fcurves|groups)\b/g)) {
        expect(p.text.slice(m.index!, m.index! + 80), `${p.id}: ${m[0]}`).toMatch(/\bgone\b/);
      }
    }
  });

  it('names the new way when a script stops on the old one', () => {
    expect(oldAnimationCode("AttributeError: 'Action' object has no attribute 'fcurves'")).toContain('action_get_channelbag_for_slot');
    expect(oldAnimationCode("AttributeError: 'Mesh' object has no attribute 'x'")).toBeNull();
  });
});

const blender = await findBlender();

describe.skipIf(!blender)('in Blender', () => {
  let dir: string;
  const run = (name: string, script: string) => new DesignBuildModelTool().execute({ name, script }, { cwd: '.' } as never);
  const ready = async (name: string, extra: Record<string, string> = {}) => {
    await new DesignProposeModelBriefTool().execute({ name, ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', ...extra, reasoning: 'r' });
    await agreeModelBrief(name.toLowerCase());
    return join(dir, 'blender', name.toLowerCase());
  };
  const pictures = (r: { metadata?: Record<string, unknown> }) =>
    [r.metadata!.base64_image as string, ...((r.metadata!.more_images as string[]) ?? [])].map((b) => PNG.sync.read(Buffer.from(b, 'base64')));
  const glb = async (d: string, name: string) => {
    const b = await readFile(join(d, `${name}.glb`));
    return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as { animations?: Array<{ name: string; channels: unknown[]; samplers: Array<{ input: number }> }>; accessors: Array<{ min?: number[]; max?: number[] }> };
  };
  const CUBE = (n: string, at = '0,0,0', size = 1) => `bpy.ops.mesh.primitive_cube_add(size=${size}, location=(${at})); bpy.context.object.name = "${n}"\n`;
  /** key(object, clip, path, index, [(frame, value)]) */
  const KEY = `import bpy, math
def key(o, clip, path, i, at, how=None):
    act = bpy.data.actions.get(clip) or bpy.data.actions.new(clip)
    o.animation_data_create().action = act
    for f, v in at:
        getattr(o, path)[i] = v
        o.keyframe_insert(path, index=i, frame=f)
    if how:
        from bpy_extras import anim_utils
        for c in anim_utils.action_get_channelbag_for_slot(act, o.animation_data.action_slot).fcurves:
            for k in c.keyframe_points: k.interpolation = how
`;

  beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'ava-motion-')); process.env.AVA_CREATIVE_DIR = dir; });
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

  it('the way she is shown to make a clip works here, and comes back as nine moments and numbers', async () => {
    const d = await ready('Fan');
    const r = await run('Fan', `import bpy\n${CUBE('Blade')}bpy.context.object.scale = (2, .3, .3)\nbpy.ops.object.transform_apply(scale=True)\n${CLIP_HOW}`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('"Spin": frames 1 to 49, 2.00 s at 24 a second. Blade turns 360° about Z in all. It ends where it starts, and it is a loop.');
    expect(r.output).toMatch(/the clip "Spin", three-quarter: frames 1, 7, 13, 19, 25, 31, 37, 43, 49, left to right and down/);
    expect(r.output).not.toContain('The clip "Spin":');
    const strip = pictures(r).at(-1)!;
    expect([strip.width, strip.height]).toEqual([1024, 1024]);
    const g = await glb(d, 'fan');
    expect(g.animations!.map((a) => a.name)).toEqual(['Spin']);
    const time = g.accessors[g.animations![0].samplers[0].input];
    expect([time.min![0], time.max![0]]).toEqual([0, 2]);

    // Unchanged: not shown again. Changed: shown again.
    const same = await run('Fan', 'import bpy\nbpy.data.objects["Blade"].location.x = 0');
    expect(same.output).toContain('As you last saw it: Spin.');
    expect(pictures(same).length).toBe(2);
    const eased = await run('Fan', `import bpy
from bpy_extras import anim_utils
ad = bpy.data.objects["Blade"].animation_data
for c in anim_utils.action_get_channelbag_for_slot(ad.action, ad.action_slot).fcurves:
    for k in c.keyframe_points: k.interpolation = "BEZIER"
ava_show_motion("Spin", angle="top", video=True)`);
    expect(eased.output).toContain('The clip "Spin": Blade slows to a stop each time round');
    expect(eased.output).toContain('the clip "Spin", top');
    expect(eased.output).not.toContain('tuned');
    expect((await stat(join(d, 'clips', 'Spin.mp4'))).size).toBeGreaterThan(5000);
    expect(eased.metadata!.files).toContain('clips/Spin.mp4');
  }, 240_000);

  it('keeps every clip: a part with two of them, and one with nobody on it', async () => {
    const d = await ready('Two', { target: 'Unreal Engine' });
    const r = await run('Two', `${KEY}${CUBE('A')}${CUBE('B', '3,0,0')}a, b = bpy.data.objects["A"], bpy.data.objects["B"]
key(a, "Spin", "rotation_euler", 2, ((1, 0), (25, 6.283))); key(b, "Spin", "rotation_euler", 2, ((1, 0), (25, 6.283)))
key(a, "Rise", "location", 2, ((101, 0), (120, 2)))
a["x"] = 1; act = bpy.data.actions.new("Lost"); e = bpy.data.objects.new("Gone", None); bpy.context.collection.objects.link(e)
key(e, "Lost", "location", 0, ((1, 0), (9, 1))); bpy.data.objects.remove(e)
ava_collision(shape="box")`);
    expect(r.success, r.output).toBe(true);
    const g = await glb(d, 'two');
    expect(Object.fromEntries(g.animations!.map((a) => [a.name, a.channels.length]))).toEqual({ Rise: 1, Spin: 2 });
    for (const a of g.animations!) expect(g.accessors[a.samplers[0].input].min![0]).toBe(0);
    expect(r.output).toContain('The clip "Lost" is not on any part');
    expect(r.output).toContain('The engine files stand still. The movement');
    expect(r.output).toMatch(/"Rise": frames 101 to 120[^\n]*A its middle goes 2\.00 m up[^\n]*Still all through: B/);
    // Still there after being saved and opened again, with nothing added to the model.
    const again = await run('Two', 'import bpy\nprint("CLIPS", sorted(a.name for a in bpy.data.actions), [len(o.animation_data.nla_tracks) for o in bpy.data.objects if o.animation_data])');
    expect(again.output).toContain("CLIPS ['Lost', 'Rise', 'Spin'] [0, 0]");
    expect((await glb(d, 'two')).animations!.length).toBe(2);
  }, 180_000);

  const CRATE = (lid: string, bone: string, deg: number) => `${KEY}
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, .25)); body = bpy.context.object; body.name = "Body"; body.scale = (1, .6, .5)
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, .55)); lid = bpy.context.object; lid.name = "${lid}"; lid.scale = (1, .6, .1)
for o in (body, lid):
    bpy.context.view_layer.objects.active = o; bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.ops.object.transform_apply(location=True, scale=True)
arm = bpy.data.armatures.new("Rig"); rig = bpy.data.objects.new("Rig", arm); bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode="EDIT")
r = arm.edit_bones.new("root"); r.head = (0, 0, 0); r.tail = (0, .2, 0)
h = arm.edit_bones.new("${bone}"); h.head = (0, .3, .5); h.tail = (0, .1, .5); h.parent = r
bpy.ops.object.mode_set(mode="OBJECT")
for o, b in ((body, "root"), (lid, "${bone}")):
    g = o.vertex_groups.new(name=b); g.add(range(8), 1, "REPLACE"); o.modifiers.new("a", "ARMATURE").object = rig; o.parent = rig
pb = rig.pose.bones["${bone}"]; pb.rotation_mode = "XYZ"; rig.animation_data_create()
for n, keys in (("Open", ((1, 0), (20, ${deg}))), ("Close", ((1, ${deg}), (20, 0)))):
    rig.animation_data.action = bpy.data.actions.new(n)
    for f, d in keys:
        pb.rotation_euler = (math.radians(d), 0, 0); pb.keyframe_insert("rotation_euler", frame=f)
`;

  it('catches the lid that opened downwards, a name shared by a part and a bone, and mends it in every clip', async () => {
    const d = await ready('Crate');
    const r = await run('Crate', CRATE('Lid', 'lid', 100));
    expect(r.success, r.output).toBe(true);
    const down = /turns 100° about X, /.test(r.output) && /Parts pass through each other: Body and Lid/.test(r.output);
    const other = await run('Crate', `import bpy
from bpy_extras import anim_utils
for a in bpy.data.actions:
    for c in anim_utils.action_get_channelbag_for_slot(a, a.slots[0]).fcurves:
        for k in c.keyframe_points: k.co.y *= -1
        c.update()`);
    const downToo = /Parts pass through each other: Body and Lid/.test(other.output);
    expect([down, downToo].sort(), r.output + other.output).toEqual([false, true]);   // one way opens, the other goes through the box
    expect(r.output).toContain('A part and a bone are both called "Lid"');
    expect((down ? other : r).output).toMatch(/"Open"[^\n]*Lid turns 100° about X[^\n]*its top starts at 60\.0 cm|"Open"[^\n]*its top starts at 0\.60 m/);

    const fixed = await run('Crate', `import bpy
ava_rename_bone("Rig", "lid", "lid_bone")
from bpy_extras import anim_utils
print("PATHS", sorted({c.data_path for a in bpy.data.actions for c in anim_utils.action_get_channelbag_for_slot(a, a.slots[0]).fcurves}))`);
    expect(fixed.output).toContain('lid is now lid_bone on Rig, with its weights and 2 clips');
    expect(fixed.output).toContain(`PATHS ['pose.bones["lid_bone"].rotation_euler']`);
    expect(fixed.output).not.toMatch(/are both called|not there/);
    expect(fixed.output).toMatch(/"Close"[^\n]*Lid turns 100°/);
    expect((await glb(d, 'crate')).animations!.map((a) => a.name).sort()).toEqual(['Close', 'Open']);

    const broken = await run('Crate', 'import bpy\nbpy.data.armatures["Rig"].bones["lid_bone"].name = "hinge"');
    expect(broken.output).toContain('keys for something that is not there (renamed or deleted?): lid_bone on Rig');
  }, 240_000);

  it('finds the rest: the floor, a jump in one frame, a loop that does not meet, nothing moving', async () => {
    await ready('Faults');
    const r = await run('Faults', `${KEY}${CUBE('Ball', '0,0,.5')}${CUBE('Far', '4,0,.5')}b = bpy.data.objects["Ball"]; far = bpy.data.objects["Far"]
key(b, "Drop", "location", 2, ((1, .5), (10, 2), (20, .2)))
key(b, "Snap", "location", 0, ((1, 0), (10, 1.5), (20, 1.5)), "CONSTANT")
key(b, "Idle sway", "location", 0, ((1, 0), (20, .6)))`);
    expect(r.output).toContain('The clip "Drop": Ball goes 30.0 cm through the floor at frame 20.'.replace('30.0 cm', '0.30 m'));
    expect(r.output).toContain('The clip "Snap": A sudden jump in one frame: Ball 1.50 m between frames 9 and 10.');
    expect(r.output).toContain('The clip "Idle sway": It jumps when it loops: Ball ends 0.60 m from where it starts.');
    expect(r.output).not.toContain('pass through each other');
    const still = await run('Faults', `${KEY}b = bpy.data.objects["Ball"]
key(b, "One", "location", 2, ((1, .5),))
key(b, "Flat", "location", 2, ((1, .5), (20, .5)))`);
    expect(still.output).toContain('The clip "One": It has keys at one moment only, so nothing moves.');
    expect(still.output).toContain('The clip "Flat": It has keys but no part moves. Every key holds the same value.');
    const old = await run('Faults', 'import bpy\nfor c in getattr(bpy.data.actions["Drop"], "fcurves"): pass');
    expect(old.success).toBe(false);
    expect(old.output).toContain('action_get_channelbag_for_slot');
  }, 180_000);

  it('a foot that slides is named, and one that stays planted is not', async () => {
    await ready('Legs');
    const legs = (slip: number) => `${KEY}
arm = bpy.data.armatures.new("Man"); rig = bpy.data.objects.new("Man", arm); bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode="EDIT")
for n, x in (("foot_l", -.2), ("foot_r", .2)):
    e = arm.edit_bones.new(n); e.head = (x, 0, 0); e.tail = (x, -.2, 0)
e = arm.edit_bones.new("hips"); e.head = (0, 0, 1); e.tail = (0, 0, 1.8)
bpy.ops.object.mode_set(mode="OBJECT")
for n, at in (("foot_l", (-.2, -.1, .05)), ("foot_r", (.2, -.1, .05)), ("hips", (0, 0, 1.4))):
    bpy.ops.mesh.primitive_cube_add(size=.1, location=at); o = bpy.context.object; o.name = "M_" + n; m = o.matrix_world.copy()
    o.parent = rig; o.parent_type = "BONE"; o.parent_bone = n; bpy.context.view_layer.update(); o.matrix_world = m
rig.animation_data_create().action = bpy.data.actions.new("Swing")
for n, y in (("foot_l", ${slip}), ("hips", .1)):
    b = rig.pose.bones[n]
    for f, v in ((1, 0), (15, y), (30, 0)):
        b.location.y = v; b.keyframe_insert("location", index=1, frame=f)
`;
    const slides = await run('Legs', legs(0.3));
    expect(slides.output, slides.output).toMatch(/A foot slides while it is on the ground: foot_l 0\.\d+ m by frame \d+\./);
    await ready('Planted');
    const planted = await run('Planted', legs(0));
    expect(planted.output).not.toContain('A foot slides');
    expect(planted.output).toContain('"Swing": frames 1 to 30');
  }, 180_000);

  it('sets the timeline to the clip, and leaves a range they chose alone', async () => {
    await ready('Range');
    const RANGE = 'import bpy\nprint("RANGE", bpy.context.scene.frame_start, bpy.context.scene.frame_end)';
    await run('Range', `${KEY}${CUBE('A')}key(bpy.data.objects["A"], "Rise", "location", 2, ((1, 0), (30, 1)))`);
    expect((await run('Range', RANGE)).output).toContain('RANGE 1 30');
    await run('Range', `${KEY}key(bpy.data.objects["A"], "Rise", "location", 2, ((48, 2),))`);
    expect((await run('Range', RANGE)).output).toContain('RANGE 1 48');      // follows the clip
    const { execFileSync } = await import('node:child_process');
    execFileSync(blender!.path, ['-b', join(dir, 'blender', 'range', 'range.blend'), '--factory-startup', '--python-expr',
      'import bpy\nbpy.context.scene.frame_end = 100\nbpy.ops.wm.save_mainfile()']);
    await run('Range', `${KEY}key(bpy.data.objects["A"], "Rise", "location", 2, ((60, 2),))`);
    expect((await run('Range', RANGE)).output).toContain('RANGE 1 100');
  }, 240_000);

  it('says so when a step changes a clip they tuned by hand', async () => {
    const d = await ready('Tuned');
    await run('Tuned', `${KEY}${CUBE('A')}key(bpy.data.objects["A"], "Rise", "location", 2, ((1, 0), (20, 1)))`);
    // Their own Blender: change a key and save.
    const { execFileSync } = await import('node:child_process');
    execFileSync(blender!.path, ['-b', join(d, 'tuned.blend'), '--factory-startup', '--python-expr',
      'import bpy\nfrom bpy_extras import anim_utils\na = bpy.data.actions["Rise"]\nc = anim_utils.action_get_channelbag_for_slot(a, a.slots[0]).fcurves[0]\nc.keyframe_points[1].co.y = 3\nbpy.ops.wm.save_mainfile()']);
    const left = await run('Tuned', `import bpy\n${CUBE('B', '5,0,0')}`);
    expect(left.output).not.toContain('They had tuned');
    expect(left.output).toMatch(/"Rise"[^\n]*3\.00 m up/);             // and she sees what they did
    execFileSync(blender!.path, ['-b', join(d, 'tuned.blend'), '--factory-startup', '--python-expr',
      'import bpy\nfrom bpy_extras import anim_utils\na = bpy.data.actions["Rise"]\nc = anim_utils.action_get_channelbag_for_slot(a, a.slots[0]).fcurves[0]\nc.keyframe_points[1].co.y = 4\nbpy.ops.wm.save_mainfile()']);
    const over = await run('Tuned', `${KEY}key(bpy.data.objects["A"], "Rise", "location", 2, ((1, 0), (20, 1)))`);
    expect(over.output).toContain('They had tuned Rise by hand since your last step, and this step changed it.');
  }, 240_000);

  it('MCP: a step that makes a clip shows it without being asked, and saving keeps every clip', async () => {
    const d = await ready('Live');
    await run('Live', `import bpy\n${CUBE('A')}`);
    const conn = await realBlenderConnection(blender!.path, dir);
    const live = BlenderLive.current();
    live.launch = async () => conn as never;
    const ctx = { cwd: '.' } as never;
    const step = (script: string) => new DesignLiveStepTool().execute({ script }, ctx);
    try {
      expect((await live.connect()).state).toBe('ready');
      expect((await new DesignLiveOpenModelTool().execute({ name: 'Live' }, ctx)).success).toBe(true);
      const made = await step(`${KEY}a = bpy.data.objects["A"]
key(a, "Rise", "location", 2, ((1, 0), (20, 1)))
key(a, "Turn", "rotation_euler", 2, ((1, 0), (20, 1.5708)))`);
      expect(made.success, made.output).toBe(true);
      expect(made.output).toContain('"Rise": frames 1 to 20');
      expect(made.output).toContain('A turns 90° about Z');
      expect(made.output).toContain('the clip "Turn", three-quarter');
      const other = await step('import bpy\nprint("ACTION", bpy.data.actions[0].name, bpy.context.scene.frame_current, len(bpy.data.objects), bpy.context.scene.frame_end)');
      expect(other.output).not.toContain('MOVEMENT');                  // nothing new to show
      expect(other.output).toContain('ACTION Rise 1 1 20');                // and their scene is as it was
      const old = await step('import bpy\nfor c in getattr(bpy.data.actions[0], "fcurves"): pass');
      expect(old.output).toContain('action_get_channelbag_for_slot');
      const saved = await new DesignLiveSaveTool().execute({}, ctx);
      expect(saved.success, saved.output).toBe(true);
      expect(saved.output).toContain('As you last saw them: Rise, Turn.');
      expect((await glb(d, 'live')).animations!.map((a) => a.name).sort()).toEqual(['Rise', 'Turn']);
    } finally {
      await live.disconnect(); live.launch = undefined;
    }
  }, 240_000);

  it('MCP gets the same from a copy, when a step asks', async () => {
    const d = await ready('Copy');
    await run('Copy', `${KEY}${CUBE('A')}key(bpy.data.objects["A"], "Rise", "location", 2, ((1, 0), (20, 1)))`);
    const got = await takeLooks({
      exe: blender!.path, blend: join(d, 'copy.blend'), assetDir: d, sheet: false,
      asked: [{ kind: 'motion', clip: 'Rise', at: [90, 0], said: 'right', label: '"Rise", right', frames: [1, 10, 20] }, { kind: 'motion', clip: 'Nope', at: [0, 0], label: '"Nope"' }],
    });
    expect(got?.looks.map((l) => l.label)).toEqual(['the clip "Rise", right: frames 1, 10, 20, left to right and down']);
    expect(got?.motion[0]).toContain('1.00 m up');
    expect(got?.warnings.join()).toContain('"Nope": it is not in the model any more');
  }, 120_000);
});
