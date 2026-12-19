/**
 * The GIMP brief starts with THEIR picture (brief plan, GIMP G1, 19 Dec 2026),
 * the same as Blender's: quoted word for word from the chat, or typed by them
 * on the card. Scratch folder (AVA_CREATIVE_DIR) only.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  DesignProposeImageBriefTool, readImageBrief, saveImageBriefEdits, agreeImageBrief, formatImageBrief, IMAGE_BRIEF_FIELDS, type ImageBrief,
} from '../src/tools/gimp/build-image.js';
import type { ToolExecutionContext } from '../src/tools/types.js';

const SAID = 'a glowing blue rune on dark stone, like it was carved and then lit from inside';
const chat = (...said: string[]) => ({ sharedState: { recallTranscript: said.map((content) => ({ role: 'user', content })) } }) as unknown as ToolExecutionContext;
const fill = (picture: string) => ({ ...Object.fromEntries(IMAGE_BRIEF_FIELDS.map(([k]) => [k, k === 'sizes' ? '128×128 and 64×64 PNG' : `the ${k}`])), picture });
const propose = (picture: string, ctx: ToolExecutionContext) => new DesignProposeImageBriefTool().execute({ name: 'Rune Icon', ...fill(picture), reasoning: 'r' }, ctx);

let dir = '';
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'ava-gimp-picture-')); process.env.AVA_CREATIVE_DIR = dir; });
afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

describe('the GIMP brief starts with their picture', () => {
  it('is the first field', () => {
    expect(IMAGE_BRIEF_FIELDS[0][0]).toBe('picture');
    expect(IMAGE_BRIEF_FIELDS[0][1]).toBe('What you want to see');
  });

  it('is refused without their words, and with her own', async () => {
    const none = await propose('', chat(SAID));
    expect(none.success).toBe(false);
    expect(none.output).toContain('you have not got it');
    const hers = await propose('an arcane sigil with a soft cyan bloom', chat(SAID));
    expect(hers.success).toBe(false);
    expect(hers.output).toContain('these are not');
    expect(await readImageBrief('rune-icon')).toBeNull();                  // nothing proposed
  });

  it('takes their words, quoted, and marks them as from the chat', async () => {
    const ok = await propose('a glowing blue rune on dark stone … lit from inside', chat('hi', SAID));
    expect(ok.success, ok.output).toBe(true);
    expect(ok.output).toContain('how it serves what they described');
    const b = (await readImageBrief('rune-icon'))!;
    expect(b.pictureFrom).toBe('chat');
    expect(formatImageBrief(b)).toContain('What they want to see (THEIR words, what everything serves): a glowing blue rune on dark stone … lit from inside');
  });

  it('typed on the card is theirs, and needs agreeing again', async () => {
    await agreeImageBrief('rune-icon');
    await saveImageBriefEdits('rune-icon', { picture: 'a blue rune, cracked, glowing from the cracks' });
    const b = (await readImageBrief('rune-icon'))!;
    expect(b).toMatchObject({ picture: 'a blue rune, cracked, glowing from the cracks', pictureFrom: 'card', status: 'proposed', editedByPerson: true });
  });

  it('a brief from before says their picture is not given yet', () => {
    expect(formatImageBrief({ what: 'an icon' } as unknown as ImageBrief)).toContain('not given yet — ask them');
  });
});
