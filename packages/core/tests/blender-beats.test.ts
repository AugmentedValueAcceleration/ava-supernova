/**
 * The beats drive the checks (brief plan, Phase 4, 18 Dec 2026).
 *
 * A clip brief carries the moments the move is made of, with rough timing and
 * what can be measured then. They edit them on the card as plain lines. After
 * every build that changes the clip, core measures it against the agreed beats
 * and tells her what hit and what missed, with the numbers, without her having
 * to ask. Scratch folder (AVA_CREATIVE_DIR) only.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { DesignProposeModelBriefTool, agreeModelBrief, CHARACTER_FIELDS } from '../src/tools/blender/model-brief.js';
import {
  DesignProposeClipBriefTool, readClipBriefs, agreeClipBrief, saveClipBriefEdits, CLIP_FIELDS, parseBeats, beatsText, clipCardFields,
} from '../src/tools/blender/clip-briefs.js';
import { DesignBuildModelTool } from '../src/tools/blender/build-model.js';
import { DesignGetSkeletonTool } from '../src/tools/blender/skeletons.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { UE5_BONES } from '../src/tools/blender/skeleton-facts.js';
import { BODY_PY, SKELETON_PY } from './blender-test-body.js';
import type { ToolExecutionContext } from '../src/tools/types.js';

const blender = await findBlender();
const SAID = 'a front kick, she lifts her right foot up and out in front, then puts it back down';
const chat = { sharedState: { recallTranscript: [{ role: 'user', content: SAID }] } } as unknown as ToolExecutionContext;
const fill = (fields: Array<[string, string, string]>) => Object.fromEntries(fields.map(([k]) => [k, k === 'measures' ? 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles' : `the ${k}`]));
const propose = (clip: string, beats: unknown) =>
  new DesignProposeClipBriefTool().execute({ name: 'Kicker', clip, ...fill(CLIP_FIELDS), picture: SAID, beats, reasoning: 'why' }, chat);

let dir = '';
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ava-beats-'));
  process.env.AVA_CREATIVE_DIR = dir;
  await new DesignProposeModelBriefTool().execute({ name: 'Kicker', kind: 'character', ...fill(CHARACTER_FIELDS), target: 'Unreal 5.9', reasoning: 'r' });
  await agreeModelBrief('kicker');
});
afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

describe('beats in a clip brief', () => {
  it('needs beats that can be measured, in the move check\'s words', async () => {
    expect((await propose('Kick', [])).output).toContain('needs its beats');
    expect((await propose('Kick', [{ at: 0.2, what: 'lift', checks: { leg_r: 'up' } }, { at: 0.5, what: 'down' }])).output).toContain('"leg_r" is not a part');
    expect((await propose('Kick', [{ at: 0.2, what: 'lift', checks: { foot_r: 'flying' } }, { at: 0.5, what: 'down' }])).output).toContain('foot_r has no "flying"');
    expect((await propose('Kick', [{ at: 0.2, what: 'lift' }, { at: 0.5, what: 'down' }])).output).toContain('None of the beats can be measured');
    const ok = await propose('Kick', [{ at: 0.8, what: 'foot back down', checks: { foot_r: 'on the ground' } }, { at: 0.4, what: 'foot up in front', checks: { foot_r: 'off the ground, in front' } }]);
    expect(ok.success, ok.output).toBe(true);
    expect(ok.output).toContain('measured against these beats');
    const [c] = await readClipBriefs('kicker');
    expect(c.beats!.map((b) => b.at)).toEqual([0.4, 0.8]);                 // in time order
  });

  it('shows on the card as plain lines he can edit; a check not in the words is kept, unmeasured', async () => {
    const [c] = await readClipBriefs('kicker');
    const row = clipCardFields(c).find((f) => f.key === 'beats')!;
    expect(row.value).toBe('0.40 s — foot up in front — foot_r: off the ground, in front\n0.80 s — foot back down — foot_r: on the ground');
    expect(beatsText(parseBeats(row.value))).toBe(row.value);              // round trip
    const parsed = parseBeats('0.3 s — up — foot_r: off the ground; hips: wobbly\n1.0 — down');
    expect(parsed[0]).toMatchObject({ at: 0.3, what: 'up', checks: { foot_r: 'off the ground' }, unread: 'hips: wobbly' });
    expect(parsed[1]).toMatchObject({ at: 1, what: 'down', checks: {} });

    await agreeClipBrief('kicker', 'Kick');
    await saveClipBriefEdits('kicker', 'Kick', { beats: '0.45 s — foot up in front — foot_r: off the ground, in front\n0.8 s — down — foot_r: on the ground' });
    const [after] = await readClipBriefs('kicker');
    expect(after.beats![0].at).toBe(0.45);
    expect(after.status).toBe('proposed');                                 // changed, so agreed again
    expect(after.editedByPerson).toBe(true);
    await agreeClipBrief('kicker', 'Kick');
  });
});

describe.skipIf(!blender)('every build is measured against the agreed beats', () => {
  beforeAll(async () => {
    const made = join(dir, 'made'); await mkdir(made, { recursive: true });
    await writeFile(join(made, 'skeleton.py'), SKELETON_PY, 'utf-8');
    await writeFile(join(made, 'bones.json'), JSON.stringify(UE5_BONES), 'utf-8');
    await new Promise<void>((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', join(made, 'skeleton.py'), '--', join(made, 'TestSkeleton.fbx'), join(made, 'bones.json')],
      { timeout: 120_000 }, (err, out) => (err || !String(out).includes('MADE') ? bad(err ?? new Error(String(out))) : ok())));
    const got = await new DesignGetSkeletonTool().execute({ file: join(made, 'TestSkeleton.fbx') }, {} as never);
    if (!got.success) throw new Error(got.output);
  }, 180_000);

  const build = (script: string) => new DesignBuildModelTool().execute({ name: 'Kicker', script }, {} as never);
  const kick = (name: string, up: number) => `ava_move(${JSON.stringify(name)}, [(0, {}), (0.45, {'foot_r': {'up': ${up}, 'forward': 0.45}}), (0.8, {})], life=False)`;

  it('says which beats hit and which miss, with the numbers, without being asked', async () => {
    const r = await build(`${BODY_PY}
body('Body')
ava_rig_character(skeleton='TestSkeleton')
ava_skin()
${kick('Kick', 0.4)}`);
    expect(r.success, r.output).toBe(true);
    expect(r.output).toContain('MEASURED AGAINST THE AGREED BEATS');
    expect(r.output).toMatch(/"Kick" hits all 2 agreed beats/);

    // A version beside it, whose foot never leaves the ground: measured against
    // the Kick's beats, and the miss comes back with the numbers.
    const weak = await build(kick('Kick Weak', 0.0));
    expect(weak.success, weak.output).toBe(true);
    expect(weak.output).toMatch(/"Kick Weak" \(to the "Kick" brief\) MISSES 1 of its 2 agreed beats/);
    expect(weak.output).toMatch(/0\.45 s foot up in front: MISSES foot_r off the ground: lifts at most/);
    expect(weak.output).toContain('FIX THE MISSES BEFORE YOU SHOW THEM');

    // A step that leaves the clips alone is not measured.
    const still = await build('import bpy\nbpy.context.scene.render.fps = 30');
    expect(still.output).not.toContain('MEASURED AGAINST THE AGREED BEATS');
  }, 900_000);
});
