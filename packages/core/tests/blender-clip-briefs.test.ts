/**
 * A brief per animation clip (brief plan, Phase 3, 18 Dec 2026).
 *
 * Each clip on a character has its own brief, built on THEIR picture of the
 * move and agreed on its own: proposing or agreeing one never touches the
 * character's brief. A step that changes a clip with no agreed clip brief is
 * not saved; a version beside an agreed clip is covered by it; a prop has no
 * clip briefs at all. Scratch folder (AVA_CREATIVE_DIR) only.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  DesignProposeModelBriefTool, agreeModelBrief, readModelBrief, listModels, CHARACTER_FIELDS, PROP_FIELDS,
} from '../src/tools/blender/model-brief.js';
import {
  DesignProposeClipBriefTool, readClipBriefs, agreeClipBrief, saveClipBriefEdits, CLIP_FIELDS, unbriefedClips,
} from '../src/tools/blender/clip-briefs.js';
import { DesignBuildModelTool } from '../src/tools/blender/build-model.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { readMaking } from '../src/tools/making-record.js';
import type { ToolExecutionContext } from '../src/tools/types.js';

const chat = (...said: string[]) => ({ sharedState: { recallTranscript: said.map((content) => ({ role: 'user', content })) } }) as unknown as ToolExecutionContext;
const fill = (fields: Array<[string, string, string]>) => Object.fromEntries(fields.map(([k]) => [k, k === 'measures' ? 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles' : `the ${k}`]));
const BEATS = [{ at: 0.2, what: 'crouch', checks: { hips: 'lower' } }, { at: 0.75, what: 'leg out at head height', checks: { foot_r: 'off the ground' } }];
const SAID = 'a big spinning kick, she leaps and her leg whips round at head height, then lands soft like a cat';

let dir = '';
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ava-clips-'));
  process.env.AVA_CREATIVE_DIR = dir;
  await new DesignProposeModelBriefTool().execute({ name: 'Hero', kind: 'character', ...fill(CHARACTER_FIELDS), reasoning: 'r' });
  await agreeModelBrief('hero');
  await new DesignProposeModelBriefTool().execute({ name: 'Chest', kind: 'prop', ...fill(PROP_FIELDS), reasoning: 'r' });
  await agreeModelBrief('chest');
});
afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

const propose = (name: string, clip: string, picture: string, context?: ToolExecutionContext) =>
  new DesignProposeClipBriefTool().execute({ name, clip, ...fill(CLIP_FIELDS), picture, beats: BEATS, reasoning: 'why' }, context);

describe('clip briefs', () => {
  it('belong to characters only', async () => {
    const r = await propose('Chest', 'Lid Open', SAID, chat(SAID));
    expect(r.success).toBe(false);
    expect(r.output).toContain('is a prop');
  });

  it('start with their picture: none, or not theirs, is refused', async () => {
    expect((await propose('Hero', 'Spin Kick', '', chat(SAID))).output).toContain('you have not got it');
    expect((await propose('Hero', 'Spin Kick', 'A dynamic 540 tornado kick', chat(SAID))).output).toContain('THEIR words');
    expect(await readClipBriefs('hero')).toEqual([]);
  });

  it('are proposed on their own: the character\'s brief stays agreed', async () => {
    const r = await propose('Hero', 'Spin Kick', 'her leg whips round at head height … lands soft like a cat', chat(SAID));
    expect(r.success).toBe(true);
    expect((await readModelBrief('hero'))!.status).toBe('agreed');
    expect(r.output).toMatch(/character animation is a work in progress, still being actively developed and tuned/);   // said, not left to her to remember
    const [c] = await readClipBriefs('hero');
    expect(c).toMatchObject({ clip: 'Spin Kick', status: 'proposed', pictureFrom: 'chat', feel: 'the feel' });
    const m = (await listModels()).find((x) => x.slug === 'hero')!;
    expect(m.clips.map((x) => x.clip)).toEqual(['Spin Kick']);
  });

  it('are agreed by them, and an edit asks for agreeing again', async () => {
    expect((await agreeClipBrief('hero', 'spin_kick'))!.status).toBe('agreed');   // matched by name, case and spaces aside
    const b = await saveClipBriefEdits('hero', 'Spin Kick', { picture: 'a slower kick, more grace than power' });
    expect(b).toMatchObject({ status: 'proposed', pictureFrom: 'card', editedByPerson: true });
    expect((await readModelBrief('hero'))!.status).toBe('agreed');
    const ev = (await readMaking(join(dir, 'blender', 'hero'))).map((e) => e.event).filter((e) => String(e).startsWith('clip_brief'));
    expect(ev).toEqual(['clip_brief_proposed', 'clip_brief_agreed', 'clip_brief_edited']);
    await agreeClipBrief('hero', 'Spin Kick');
  });

  it('cover a version made beside them to compare', () => {
    expect(unbriefedClips(['Spin Kick', 'Spin Kick Heavy', 'spin_kick_b', 'Wave'], ['Spin Kick'])).toEqual(['Wave']);
  });
});

const blender = await findBlender();
describe.skipIf(!blender)('in Blender: a clip is saved only to an agreed clip brief', () => {
  const clip = (name: string) => `import bpy
o = bpy.data.objects.get("Body")
if o is None:
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.5)); o = bpy.context.active_object; o.name = "Body"
a = bpy.data.actions.new(${JSON.stringify(name)}); a.use_fake_user = True
o.animation_data_create(); o.animation_data.action = a
o.location.z = 0.5; o.keyframe_insert("location", frame=1)
o.location.z = 1.5; o.keyframe_insert("location", frame=12)
o.location.z = 0.5; o.keyframe_insert("location", frame=24)
`;
  const build = (name: string, script: string) => new DesignBuildModelTool().execute({ name, script }, {} as never);

  it('refuses a clip with no agreed brief, saves one with, and lets a prop move freely', async () => {
    const blend = join(dir, 'blender', 'hero', 'hero.blend');
    const no = await build('Hero', clip('Wave'));
    expect(no.success).toBe(false);
    expect(no.output).toContain('"Wave" has no clip brief');
    expect(no.output).toContain('Nothing was saved');
    expect(existsSync(blend)).toBe(false);

    const yes = await build('Hero', clip('Spin Kick'));
    expect(yes.success, yes.output).toBe(true);
    expect(existsSync(blend)).toBe(true);
    expect((await readClipBriefs('hero'))[0].madeAt).toBeTruthy();

    const version = await build('Hero', clip('Spin Kick Heavy'));
    expect(version.success, version.output).toBe(true);

    // A step that leaves every clip alone needs no clip brief.
    const still = await build('Hero', 'import bpy\nbpy.data.objects["Body"].scale.x = 1.1');
    expect(still.success, still.output).toBe(true);

    const prop = await build('Chest', clip('Lid Open'));
    expect(prop.success, prop.output).toBe(true);
  }, 600_000);
});
