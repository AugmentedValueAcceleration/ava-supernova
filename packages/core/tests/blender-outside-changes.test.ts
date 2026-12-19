/**
 * Changes made straight in Blender are picked up by the room (18 Dec 2026):
 * his wave fix, saved in Blender, never reached the Library card.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { DesignBuildModelTool } from '../src/tools/blender/build-model.js';
import { DesignGetSkeletonTool } from '../src/tools/blender/skeletons.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { DesignProposeModelBriefTool, agreeModelBrief, saveModelBriefEdits, BRIEF_FIELDS } from '../src/tools/blender/model-brief.js';
import { readModelHistory } from '../src/tools/blender/model-history.js';
import { checkOutsideChanges, OUTSIDE_STEP_LABEL } from '../src/tools/blender/outside-changes.js';
import { readMaking } from '../src/tools/making-record.js';
import { UE5_BONES } from '../src/tools/blender/skeleton-facts.js';
import { BODY_PY, SKELETON_PY } from './blender-test-body.js';

const blender = await findBlender();

/** What a person does in their own Blender: raise the wave's keys a little, and save. */
const EDIT_PY = String.raw`import bpy
a = bpy.data.actions['Wave']
n = 0
for layer in a.layers:
    for strip in layer.strips:
        for cb in strip.channelbags:
            for fc in cb.fcurves:
                if 'hand_r' in fc.data_path and fc.data_path.endswith('location'):
                    for k in fc.keyframe_points:
                        k.co.y += 0.08; k.handle_left.y += 0.08; k.handle_right.y += 0.08
                    n += 1
print('EDITED', n)
bpy.ops.wm.save_mainfile()
`;

const sha = async (p: string) => createHash('sha256').update(await readFile(p)).digest('hex');
const cards = async (d: string) => JSON.parse(await readFile(join(d, 'anims', 'cards.json'), 'utf-8')).cards as Array<{ name: string; print: string }>;

describe.skipIf(!blender)('changes made straight in Blender', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-outside-'));
    process.env.AVA_CREATIVE_DIR = dir;
    const made = join(dir, 'made'); await mkdir(made, { recursive: true });
    await writeFile(join(made, 'skeleton.py'), SKELETON_PY, 'utf-8');
    await writeFile(join(made, 'bones.json'), JSON.stringify(UE5_BONES), 'utf-8');
    await new Promise<void>((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', join(made, 'skeleton.py'), '--', join(made, 'TestSkeleton.fbx'), join(made, 'bones.json')],
      { timeout: 120_000 }, (err, out) => (err || !String(out).includes('MADE') ? bad(err ?? new Error(String(out))) : ok())));
    const got = await new DesignGetSkeletonTool().execute({ file: join(made, 'TestSkeleton.fbx') }, {} as never);
    if (!got.success) throw new Error(got.output);
  }, 180_000);
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

  it('picks up a clip changed in Blender: a step, a fresh card, the record, and their file left as it is', async () => {
    await new DesignProposeModelBriefTool().execute({ name: 'Waver', ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', target: 'Unreal 5.9', reasoning: 'r' });
    await agreeModelBrief('waver');
    const d = join(dir, 'blender', 'waver');
    const r = await new DesignBuildModelTool().execute({ name: 'Waver', script: `${BODY_PY}
body('Body')
ava_rig_character(skeleton='TestSkeleton')
ava_skin()
ava_gesture('wave')
ava_gesture('clap')` }, { cwd: '.' } as never);
    expect(r.success, r.output).toBe(true);

    // Nothing changed outside: nothing to do.
    expect(await checkOutsideChanges()).toEqual({ checked: 1, changed: [] });

    const before = await cards(d);
    const steps = (await readModelHistory('waver')).length;
    const edited = await new Promise<string>((ok, bad) => execFile(blender!.path, ['-b', join(d, 'waver.blend'), '--factory-startup', '--disable-autoexec', '--python-expr', EDIT_PY],
      { timeout: 120_000 }, (err, out) => (err ? bad(err) : ok(String(out)))));
    expect(edited).toMatch(/EDITED [1-9]/);
    // A brief edited afterwards is still not a look at the file.
    await saveModelBriefEdits('waver', { purpose: 'a wave' });
    const theirs = await sha(join(d, 'waver.blend'));

    // A model Ava is working on is left alone.
    expect((await checkOutsideChanges({ skip: ['waver'] })).changed).toEqual([]);

    const seen: string[] = [];
    const got = await checkOutsideChanges({ onStart: (s) => seen.push(s) });
    expect(got.changed, JSON.stringify(got)).toEqual([expect.objectContaining({ slug: 'waver', name: 'Waver', ok: true })]);
    expect(seen).toEqual(['waver']);
    expect(await sha(join(d, 'waver.blend'))).toBe(theirs);                 // opened, never saved
    const history = await readModelHistory('waver');
    expect(history.length).toBe(steps + 1);
    expect(history.at(-1)!.label).toBe(OUTSIDE_STEP_LABEL);
    expect(history.at(-1)!.preview).toBeTruthy();
    const after = await cards(d);
    const print = (cs: typeof before, n: string) => cs.find((c) => c.name === n)!.print;
    expect(print(after, 'Wave')).not.toBe(print(before, 'Wave'));         // the changed clip's card is made again
    expect(print(after, 'Clap')).toBe(print(before, 'Clap'));              // the rest are left
    const record = await readMaking(d);
    // Said in the record, by the brief edit here (it looks before changing anything), or by the check.
    expect(record.filter((e) => e.event === 'outside_change')).toEqual([expect.objectContaining({ by: 'outside', changed: ['waver.blend'] })]);

    // Picked up once: the next check has nothing to do.
    expect((await checkOutsideChanges()).changed).toEqual([]);
  }, 900_000);
});
