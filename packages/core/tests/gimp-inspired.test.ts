/**
 * Inspired by, never copied (plan 2026-12-25, part 6g): their words about what they
 * like, pictures she has really looked at, and the finished work beside them.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DesignBuildImageTool, DesignProposeImageBriefTool, IMAGE_BRIEF_FIELDS, agreeImageBrief, formatImageBrief, imageBriefFields, readImageBrief, saveImageBriefEdits } from '../src/tools/gimp/build-image.js';
import { encodePng } from '../src/creative/image-local.js';
import { findGimp } from '../src/tools/gimp/find-gimp.js';

const gimp = await findGimp();
const SAID = 'I want cosy buttons for my farm game. I love the chunky buttons in Berry Valley, but not the pink.';
const context = { cwd: '.', sharedState: { recallTranscript: [{ role: 'user', content: SAID }] } } as never;
const base = { name: 'Farm Buttons', ...Object.fromEntries(IMAGE_BRIEF_FIELDS.map(([k]) => [k, k === 'sizes' ? '100×60 PNG, transparent' : k])), picture: 'I want cosy buttons for my farm game', reasoning: 'b' };
const inspired = { inspired_by: 'I love the chunky buttons in Berry Valley, but not the pink', style_reading: 'thick dark edges', made_yours: 'wooden, with a leaf', inspired_pictures: ['references/berry.png'] };

describe('inspired by, never copied', () => {
  let dir: string, work: string;
  const propose = (more: Record<string, unknown>) => new DesignProposeImageBriefTool().execute({ ...base, ...more }, context);
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-inspired-'));
    process.env.AVA_CREATIVE_DIR = dir; process.env.AVA_BRAND_KITS_DIR = join(dir, 'kits');
    work = join(dir, 'gimp', 'farm-buttons');
    await mkdir(join(work, 'references'), { recursive: true });
    const data = new Uint8ClampedArray(80 * 60 * 4).map((_, i) => [230, 60, 140, 255][i % 4]);
    await writeFile(join(work, 'references', 'berry.png'), await encodePng({ width: 80, height: 60, data } as never));
  });
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; delete process.env.AVA_BRAND_KITS_DIR; await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

  it('is refused until it is their words, and she has seen it', async () => {
    const no = async (more: Record<string, unknown>, why: RegExp) => { const r = await propose({ ...inspired, ...more }); expect(r.success, r.output).toBe(false); expect(r.output).toMatch(why); };
    await no({ inspired_by: 'The lovely rounded corners' }, /THEIR words/);
    await no({ inspired_by: '' }, /what they like about it/);
    await no({ style_reading: '' }, /style_reading/);
    await no({ made_yours: '' }, /made_yours/);
    await no({ inspired_pictures: undefined }, /have to have SEEN/);
    await no({ inspired_pictures: ['references/nope.png'] }, /This work has: references\/berry\.png/);
    await no({ inspired_pictures: ['references/../brief.json'] }, /no picture at/);
    expect(await readImageBrief('farm-buttons')).toBeNull();
  });

  it('sits after their picture on the card, can be edited, and is not dropped by accident', async () => {
    expect((await propose(inspired)).success).toBe(true);
    const brief = (await readImageBrief('farm-buttons'))!;
    expect(imageBriefFields(brief).slice(0, 5).map((f) => f.key)).toEqual(['picture', 'inspired_by', 'style_reading', 'made_yours', 'what']);
    expect(formatImageBrief(brief)).toContain('take these things and nothing else from it');
    const lost = await propose({});
    expect(lost.success).toBe(false);
    expect(lost.output).toContain('inspired_by="none"');
    await saveImageBriefEdits('farm-buttons', { inspired_by: 'Only the thick edges, please' });
    expect((await readImageBrief('farm-buttons'))!.inspired_by).toBe('Only the thick edges, please');
    // What they typed on the card counts as theirs when she proposes again.
    expect((await propose({ ...inspired, inspired_by: 'Only the thick edges, please' })).success).toBe(true);
    expect((await propose({ inspired_by: 'none' })).success).toBe(true);
    expect(imageBriefFields((await readImageBrief('farm-buttons'))!).map((f) => f.key)).not.toContain('inspired_by');
  });

  it('with nothing to see, the card says she worked from their description', async () => {
    expect((await propose({ ...inspired, inspired_pictures: [] })).success).toBe(true);
    expect((await readImageBrief('farm-buttons'))!.style_reading).toBe('From your description, not from seeing it: thick dark edges');
  });

  it.skipIf(!gimp)('a finished piece comes back beside what inspired it, even after four other looks', async () => {
    expect((await propose(inspired)).success).toBe(true);
    await agreeImageBrief('farm-buttons');
    const draw = `b = ava_image("play", 100, 60)
ava_fill(ava_layer(b, "Face"), dict(rect=(10, 10, 80, 40), radius=8), "#8A5418")
`;
    const middle = await new DesignBuildImageTool().execute({ name: 'Farm Buttons', script: draw }, context);
    expect(middle.success, middle.output).toBe(true);
    expect(middle.output).not.toContain('NEVER COPIED');
    const done = await new DesignBuildImageTool().execute({ name: 'Farm Buttons', script: `b = ava_image("play")\nfor i in range(4): ava_show(b)\nava_final(b, "play.png", size=(100, 60))` }, context);
    expect(done.success, done.output).toBe(true);
    expect(done.output).toContain('INSPIRED BY, NEVER COPIED: one picture below');
    expect(done.output).toContain('left, what inspired it; right, what you just finished');
    const pictures = [(done.metadata as { base64_image: string }).base64_image, ...(done.metadata as { more_images: string[] }).more_images];
    expect(pictures).toHaveLength(5);
    await writeFile(join(tmpdir(), 'ava-beside.png'), Buffer.from(pictures[4], 'base64'));
    expect((await readFile(join(work, 'finals.json'), 'utf-8'))).toContain('play.png');
  }, 180_000);
});
