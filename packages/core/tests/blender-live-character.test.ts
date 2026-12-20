/**
 * A character made in their open Blender (MCP), in a real Blender (20 Dec 2026).
 * His "Idle Conjure" was right, and behind it the save could not write Unreal's
 * files ("name '_AvmStage' is not defined"), having deleted the ones he had, and
 * the beats could not be measured. Headless had all of it; the helpers sent to
 * their Blender did not, and no test ran those in a Blender.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { McpConnection } from '../src/mcp/connection.js';
import { BlenderLive } from '../src/tools/blender/live.js';
import { DesignLiveOpenModelTool, DesignLiveStepTool, DesignLiveSaveTool, STEP_SRC, SAVE_SRC } from '../src/tools/blender/live-tools.js';
import { BLENDER_FINISH_PY } from '../src/tools/blender/finish-py.js';
import { BLENDER_RUNNER_PY } from '../src/tools/blender/runner-py.js';
import { DesignProposeModelBriefTool, agreeModelBrief, CHARACTER_FIELDS } from '../src/tools/blender/model-brief.js';
import { DesignProposeClipBriefTool, agreeClipBrief, CLIP_FIELDS } from '../src/tools/blender/clip-briefs.js';
import { DesignBuildModelTool } from '../src/tools/blender/build-model.js';
import { DesignGetSkeletonTool } from '../src/tools/blender/skeletons.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { UE5_BONES } from '../src/tools/blender/skeleton-facts.js';
import { SKELETON_PY } from './blender-test-body.js';
import type { ToolExecutionContext } from '../src/tools/types.js';

/** Our own functions and classes a piece of Python calls but never makes. */
function missing(src: string): string[] {
  const code = src.replace(/^\s*#.*$/gm, '');
  const made = new Set([...code.matchAll(/\b(?:def|class)\s+(\w+)/g), ...code.matchAll(/^\s*(\w+)\s*=/gm), ...code.matchAll(/\bimport\b.*?\bas (\w+)/g)].map((m) => m[1]));
  return [...new Set([...code.matchAll(/(?<![\w.'"])(_(?:ava|av[a-z]|Ava|Av[a-z])_?\w*)\(/g)].map((m) => m[1]))].filter((n) => !made.has(n));
}

describe('every set of helpers has all it calls', () => {
  // Left out on purpose, each where it can never be reached:
  // _avl_ takes pictures, always in a Blender of our own (it is handed the studio);
  // _ava_ask and _ava_angle are behind ava_show() and the like, called by her script, and a save or a download runs none;
  // _AvaChecks is for ava_finish(), which a download does not use.
  it.each([
    ['a step in their Blender', STEP_SRC, /^_avl_/], ['a save in their Blender', SAVE_SRC, /^(_avl_|_ava_ask$|_ava_angle$)/],
    ['a folder download', BLENDER_FINISH_PY, /^(_avl_|_ava_ask$|_ava_angle$|_AvaChecks$)/], ['Headless', BLENDER_RUNNER_PY, /^$/],
  ])('%s', (_, src, elsewhere) => {
    expect(missing(src).filter((n) => !elsewhere.test(n))).toEqual([]);
  });
});

const blender = await findBlender();
const SAID = 'a front kick, she lifts her right foot up and out in front, then puts it back down';
const chat = { cwd: '.', sharedState: { recallTranscript: [{ role: 'user', content: SAID }] } } as unknown as ToolExecutionContext;
const fill = (fields: Array<[string, string, string]>) => Object.fromEntries(fields.map(([k]) => [k, k === 'measures' ? 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles' : `the ${k}`]));

describe.skipIf(!blender)('a character in their open Blender', () => {
  let dir = '';
  const model = () => join(dir, 'blender', 'kicker');
  const step = (script: string) => new DesignLiveStepTool().execute({ script, description: 'a step' }, chat);
  const save = () => new DesignLiveSaveTool().execute({ description: 'saved' }, chat);

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-live-char-'));
    process.env.AVA_CREATIVE_DIR = dir;
    const made = join(dir, 'made'); await mkdir(made, { recursive: true });
    await writeFile(join(made, 'skeleton.py'), SKELETON_PY, 'utf-8');
    await writeFile(join(made, 'bones.json'), JSON.stringify(UE5_BONES), 'utf-8');
    await new Promise<void>((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', join(made, 'skeleton.py'), '--', join(made, 'TestSkeleton.fbx'), join(made, 'bones.json')],
      { timeout: 120_000 }, (err, out) => (err || !String(out).includes('MADE') ? bad(err ?? new Error(String(out))) : ok())));
    const got = await new DesignGetSkeletonTool().execute({ file: join(made, 'TestSkeleton.fbx') }, {} as never);
    if (!got.success) throw new Error(got.output);
    await new DesignProposeModelBriefTool().execute({ name: 'Kicker', kind: 'character', ...fill(CHARACTER_FIELDS), target: 'Unreal 5.9 and Godot', reasoning: 'r' });
    await agreeModelBrief('kicker');
    await new DesignProposeClipBriefTool().execute({ name: 'Kicker', clip: 'Kick', ...fill(CLIP_FIELDS), picture: SAID, reasoning: 'why',
      beats: [{ at: 0.45, what: 'foot up in front', checks: { foot_r: 'off the ground, in front' } }, { at: 0.8, what: 'down', checks: { foot_r: 'on the ground' } }] }, chat);
    await agreeClipBrief('kicker', 'Kick');
    const built = await new DesignBuildModelTool().execute({ name: 'Kicker', script: "ava_use_rigged('TestSkeleton')" }, chat);
    if (!built.success) throw new Error(built.output);
    BlenderLive.current().launch = (env) => McpConnection.open({
      id: 'blender_live', name: 'Blender',
      transport: { kind: 'program', command: process.execPath, args: [join(__dirname, 'fixtures', 'real-blender-mcp.mjs')], env: { ...env, AVA_TEST_BLENDER: blender!.path } },
    });
    const s = await BlenderLive.current().connect();
    if (s.state !== 'ready') throw new Error(s.message);
    const open = await new DesignLiveOpenModelTool().execute({ name: 'Kicker' }, chat);
    if (!open.success) throw new Error(open.output);
  }, 400_000);
  afterAll(async () => {
    await BlenderLive.current().disconnect();
    BlenderLive.current().launch = undefined;
    delete process.env.AVA_CREATIVE_DIR;
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  });

  it('measures the agreed beats after the step that makes the clip', async () => {
    const r = await step("ava_move('Kick', [(0, {}), (0.45, {'foot_r': {'up': 0.4, 'forward': 0.45}}), (0.8, {})], life=False)");
    expect(r.success, r.output).toBe(true);
    expect(r.output).not.toContain('could not be measured');
    expect(r.output).toMatch(/"Kick" hits all 2 agreed beats/);
    const asked = await step("ava_check_move('Kick', foot_r='off the ground')");
    expect(asked.success, asked.output).toBe(true);
  }, 400_000);

  // What is on their screen, to compare: clips, slots, poses, places, frame, selection.
  const STATE = `
def now():
    out = {'frame': bpy.context.scene.frame_current, 'active': getattr(bpy.context.view_layer.objects.active, 'name', None),
           'things': sorted(o.name for o in bpy.data.objects), 'clips': sorted(a.name for a in bpy.data.actions)}
    for o in bpy.data.objects:
        ad = o.animation_data
        out[o.name] = [ad.action.name if ad and ad.action else None, ad.action_slot.identifier if ad and ad.action_slot else None, bool(ad and ad.use_nla),
                       o.select_get(), o.hide_get(), [round(v, 4) for row in o.matrix_basis for v in row]]
        if o.type == 'ARMATURE':
            out[o.name] += [o.data.pose_position, {p.name: [round(v, 4) for row in p.matrix_basis for v in row] for p in o.pose.bones}]
    return out
`;

  it('saves Unreal\'s and Godot\'s files, and leaves their scene as it was', async () => {
    // Beside her, hidden: a posed rig of their own, with no clip.
    const set = await step(`${STATE}
d = bpy.data.armatures.new('Banner'); b = bpy.data.objects.new('Banner', d); bpy.context.scene.collection.objects.link(b)
bpy.context.view_layer.objects.active = b
bpy.ops.object.mode_set(mode='EDIT')
e = d.edit_bones.new('Pole'); e.head = (2, 0, 0); e.tail = (2, 0, 1)
bpy.ops.object.mode_set(mode='OBJECT')
b.pose.bones['Pole'].rotation_mode = 'XYZ'; b.pose.bones['Pole'].rotation_euler = (0.4, 0, 0)
b.hide_set(True)
bpy.context.scene.frame_set(9); bpy.context.view_layer.update()
open(os.path.join(ASSET_DIR, 'was.json'), 'w').write(json.dumps(now()))`);
    expect(set.success, set.output).toBe(true);
    const r = await save();
    expect(r.success, r.output).toBe(true);
    expect(r.output).not.toContain('could not be made');
    expect((await readdir(join(model(), 'unreal'))).sort()).toEqual(['A_Kicker_Kick.fbx', 'SK_Kicker.fbx']);
    expect(await readdir(join(model(), 'godot'))).toEqual(['Kicker.glb']);
    const after = await step(`${STATE}\nopen(os.path.join(ASSET_DIR, 'is.json'), 'w').write(json.dumps(now()))`);
    expect(after.success, after.output).toBe(true);
    const read = async (f: string) => JSON.parse(await readFile(join(model(), f), 'utf-8'));
    expect(await read('is.json')).toEqual(await read('was.json'));
  }, 600_000);

  it('an export that fails leaves the files they had', async () => {
    const before = await readFile(join(model(), 'unreal', 'A_Kicker_Kick.fbx'));
    const r = await step(`
def _ava_engine_files(out_dir, engine, name):
    os.makedirs(out_dir, exist_ok=True)
    open(os.path.join(out_dir, 'SK_Kicker.fbx'), 'w').write('half')
    raise RuntimeError('broke half way')
files, report, warnings = _ava_engines(ASSET_DIR, 'kicker', ['unreal'])
result = {'files': files, 'warnings': warnings}`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('broke half way');
    expect(r.output).toContain('from an earlier save');
    expect((await readdir(join(model(), 'unreal'))).sort()).toEqual(['A_Kicker_Kick.fbx', 'SK_Kicker.fbx']);
    expect((await readFile(join(model(), 'unreal', 'A_Kicker_Kick.fbx'))).equals(before)).toBe(true);
    expect((await readFile(join(model(), 'unreal', 'SK_Kicker.fbx'))).length).toBeGreaterThan(1000);
    expect((await readdir(model())).filter((f) => /new/.test(f))).toEqual([]);
  }, 200_000);
});
