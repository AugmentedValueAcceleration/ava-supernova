/**
 * The Blender brief starts with THEIR picture (18 Dec 2026).
 *
 * Two kinds — a prop and a character — each with its own fields. The first
 * field, "What you want to see", is theirs: Ava quotes it from the chat, and
 * a picture they never gave is refused, so she has to ask and wait. Typed on
 * the card it is theirs by definition. Briefs written before kinds still read.
 * Runs in a scratch folder (AVA_CREATIVE_DIR), never the real Library.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import {
  DesignProposeModelBriefTool, readModelBrief, saveModelBriefEdits, formatModelBrief, briefFieldsFor, briefPath,
  PROP_FIELDS, CHARACTER_FIELDS, quotesThem,
} from '../src/tools/blender/model-brief.js';
import type { ToolExecutionContext } from '../src/tools/types.js';

const chat = (...said: string[]) => ({
  sharedState: { recallTranscript: said.map((content) => ({ role: 'user', content })) },
}) as unknown as ToolExecutionContext;

const fill = (fields: typeof PROP_FIELDS, picture: string) =>
  ({ ...Object.fromEntries(fields.map(([k]) => [k, k === 'measures' ? 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles' : `the ${k}`])), picture });

let dir = '';
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'ava-kinds-')); process.env.AVA_CREATIVE_DIR = dir; });
afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

describe('their picture comes first', () => {
  const said = 'I want an old lantern, rusty, with a cracked glass pane and a warm glow — like it has been on a ship for years';

  it('refuses a brief with no picture, and tells her to ask and wait', async () => {
    const r = await new DesignProposeModelBriefTool().execute({ name: 'Lantern', kind: 'prop', ...fill(PROP_FIELDS, ''), reasoning: 'r' }, chat(said));
    expect(r.success).toBe(false);
    expect(r.output).toContain('you have not got it');
    expect(r.output).toContain('wait for their answer');
    expect(await readModelBrief('lantern')).toBeNull();
  });

  it('refuses a picture in her words, not theirs', async () => {
    const r = await new DesignProposeModelBriefTool().execute(
      { name: 'Lantern', kind: 'prop', ...fill(PROP_FIELDS, 'A weathered maritime oil lamp with an amber glow'), reasoning: 'r' }, chat(said));
    expect(r.success).toBe(false);
    expect(r.output).toContain('THEIR words');
    expect(await readModelBrief('lantern')).toBeNull();
  });

  it('accepts their words, quoted in pieces, and marks them as from the chat', async () => {
    const picture = 'an old lantern, rusty … like it has been on a ship for years';
    const r = await new DesignProposeModelBriefTool().execute({ name: 'Lantern', kind: 'prop', ...fill(PROP_FIELDS, picture), reasoning: 'r' }, chat('hi', said));
    expect(r.success).toBe(true);
    expect(await readModelBrief('lantern')).toMatchObject({ kind: 'prop', picture, pictureFrom: 'chat', status: 'proposed' });
  });

  it('checks every piece, ignores case and curly quotes, and reads only what they said', () => {
    expect(quotesThem('OLD LANTERN … It\u2019s warm', chat('an old lantern', "it's warm"))).toBe(true);
    expect(quotesThem('an old lantern … a brass handle', chat('an old lantern'))).toBe(false);
    const hers = { sharedState: { recallTranscript: [{ role: 'assistant', content: 'a brass handle' }] } } as unknown as ToolExecutionContext;
    expect(quotesThem('a brass handle', hers)).toBe(false);
    expect(quotesThem('anything', undefined)).toBeNull();
    // One of their sentences left out is still them.
    expect(quotesThem('A campfire. Warm orange flame.', chat('A campfire. It is for an app. Warm orange flame.'))).toBe(true);
    // What they answered to her question, in this same turn, is theirs too (26 Dec 2026).
    const asked = chat('make me an icon');
    (asked.sharedState as Record<string, unknown>).askAnswers = ['a folded paper map with a red pin'];
    expect(quotesThem('a folded paper map', asked)).toBe(true);
  });

  it('a refusal gives her their own words to quote, so she does not ask twice', async () => {
    const said = 'a rusty lantern with a cracked pane and warm light';
    const res = await new DesignProposeModelBriefTool().execute({ name: 'Lamp', kind: 'prop', ...fill(PROP_FIELDS, 'An evocative beacon of hope'), reasoning: 'r' }, chat(said, 'yes'));
    expect(res.success).toBe(false);
    expect(res.output).toContain(`"${said}"`);
    expect(res.output).toContain("don't ask them to repeat it");
    expect(res.output).not.toContain('"yes"');
  });
});

describe('two kinds', () => {
  it('a character has its own fields, and asks for them', async () => {
    const said = 'a tired dock worker, big hands, always a bit hunched';
    const keys = CHARACTER_FIELDS.map(([k]) => k);
    expect(keys).toEqual(expect.arrayContaining(['picture', 'body', 'skeleton', 'clothing', 'movement']));
    expect(keys).not.toContain('dimensions');

    const short = await new DesignProposeModelBriefTool().execute(
      { name: 'Dock Worker', kind: 'character', ...fill(PROP_FIELDS, said), reasoning: 'r' }, chat(said));
    expect(short.success).toBe(false);
    expect(short.output).toContain('a character is missing');
    expect(short.output).toContain('Skeleton');

    const ok = await new DesignProposeModelBriefTool().execute(
      { name: 'Dock Worker', kind: 'character', ...fill(CHARACTER_FIELDS, said), reasoning: 'r' }, chat(said));
    expect(ok.success).toBe(true);
    const b = (await readModelBrief('dock-worker'))!;
    expect(b).toMatchObject({ kind: 'character', body: 'the body', skeleton: 'the skeleton' });
    expect(briefFieldsFor(b)[1][1]).toBe('Who they are');
    expect(formatModelBrief(b)).toContain('Making: a character');
    expect(formatModelBrief(b)).toContain(`THEIR words, what everything serves): ${said}`);
  });

  it('a brief written before kinds still reads, with their picture not given yet', async () => {
    const path = briefPath('old-crate');
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify({
      name: 'Old Crate', what: 'a crate', where: 'a dock', style: 'low-poly', dimensions: '1 m', references: 'r',
      target: 'Unreal', budget: '2k', condition: 'worn', movement: 'none', extras: 'none', purpose: 'mine',
      reasoning: 'r', status: 'agreed', proposedAt: '2026-11-01T00:00:00.000Z', agreedAt: '2026-11-01T00:00:00.000Z',
    }), 'utf-8');
    const b = (await readModelBrief('old-crate'))!;
    expect(b.kind).toBeUndefined();
    expect(briefFieldsFor(b).map(([k]) => k)).toEqual(['picture', 'what', 'where', 'style', 'dimensions', 'references', 'target', 'budget', 'condition', 'movement', 'extras', 'purpose']);
    expect(formatModelBrief(b)).toContain('not given yet — ask them');
  });

  it('their picture typed on the card is theirs', async () => {
    const b = await saveModelBriefEdits('old-crate', { picture: 'a crate that has fallen off a lorry' });
    expect(b).toMatchObject({ picture: 'a crate that has fallen off a lorry', pictureFrom: 'card', status: 'proposed', editedByPerson: true });
    expect((await readModelBrief('old-crate'))!.pictureFrom).toBe('card');
  });
});
