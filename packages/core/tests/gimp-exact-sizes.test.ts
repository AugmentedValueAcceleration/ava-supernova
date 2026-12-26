/**
 * Every finished GIMP file is measured against the brief's exact sizes (brief
 * plan, GIMP G3, 19 Dec 2026): its pixel size (a sprite sheet by its cell),
 * its file type, and whether the background is see-through, read from the
 * file itself in GIMP. A miss comes back to her with the numbers. Scratch
 * folder (AVA_CREATIVE_DIR) only.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  DesignProposeImageBriefTool, DesignBuildImageTool, agreeImageBrief, readImageBrief, parseImageSizes, imageSizesProblem, imageSizesReport,
  IMAGE_BRIEF_FIELDS, type ImageBrief,
} from '../src/tools/gimp/build-image.js';
import { findGimp } from '../src/tools/gimp/find-gimp.js';

const gimp = await findGimp();
const propose = (name: string, sizes: string) => new DesignProposeImageBriefTool().execute(
  { name, ...Object.fromEntries(IMAGE_BRIEF_FIELDS.map(([k]) => [k, `the ${k}`])), sizes, reasoning: 'r' });

let dir = '';
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'ava-gimp-sizes-')); process.env.AVA_CREATIVE_DIR = dir; });
afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

describe('the exact sizes, read', () => {
  it('reads sizes, file types and the background the ways it is written', () => {
    expect(parseImageSizes('64×64 and 128×128 PNG, transparent')).toEqual({ sizes: [[64, 64], [128, 128]], formats: ['png'], transparent: true });
    expect(parseImageSizes('1920x1080 JPEG, opaque')).toEqual({ sizes: [[1920, 1080]], formats: ['jpg'], transparent: false });
    expect(parseImageSizes('512 px square WebP, no transparency')).toEqual({ sizes: [[512, 512]], formats: ['webp'], transparent: false });
    // Her own brief, 25 Dec 2026: right-sized favicons were reported as misses.
    expect(parseImageSizes('Logo: 1600×480 PNG. favicons.ico containing 16/32/48/256, plus favicon-32.png, favicon-180.png (touch) and favicon-512.png').sizes).toEqual([[1600, 480], [32, 32], [180, 180], [512, 512]]);
    expect(parseImageSizes('1024 x 1024 px PNG with a 20px border, and 48px').sizes).toEqual([[1024, 1024], [48, 48]]);
    // Her brief, 26 Dec 2026: "opaque" there is the drawing, and eight right files were called misses.
    for (const [words, want] of [
      ['1024 px PNG. Opaque artwork, transparent background', true], ['64 px PNG, no solid background', true], ['64 px PNG, transparent, never an opaque tile', true],
      ['64 px PNG, transparent mark on an opaque background', false], ['64 px PNG, solid background', false], ['64 px PNG, opaque', false], ['64 px PNG, not transparent', false],
      ['PNG 64 px transparent, JPG 64 px opaque', undefined],
    ] as const) expect(parseImageSizes(words).transparent, words).toBe(want);
    expect(parseImageSizes('SVG, any size')).toEqual({ sizes: [], formats: ['svg'] });
  });

  it('is refused when it cannot be measured', async () => {
    expect(imageSizesProblem('64×64 PNG')).toBeNull();
    expect(imageSizesProblem('SVG logo, scales to anything')).toBeNull();
    expect(imageSizesProblem('small and crisp')).toContain('the pixel sizes (e.g. 64×64) and the file type');
    expect(imageSizesProblem('64×64, crisp')).toContain('the file type');
    const bad = await propose('Rune Icon', 'small and crisp');
    expect(bad.success).toBe(false);
    expect(bad.output).toContain('"64×64 and 128×128 PNG, transparent"');
    expect(await readImageBrief('rune-icon')).toBeNull();
    const ok = await propose('Rune Icon', '64×64 PNG, transparent');
    expect(ok.success, ok.output).toBe(true);
    expect(ok.output).toContain('measured against "Exact sizes"');
  });

  it('says what is right and what misses, file by file', () => {
    const brief = { sizes: '64×64 and 128×128 PNG, transparent' } as ImageBrief;
    const right = imageSizesReport(brief, [{ file: 'final/rune.png', type: 'png', w: 64, h: 64, alpha: true, clear_corners: 4 }]);
    expect(right).toContain('final/rune.png: right — PNG, 64×64, see-through background.');
    expect(right).not.toContain('FIX THE MISSES');
    const wrong = imageSizesReport(brief, [
      { file: 'final/rune.jpg', type: 'jpg', w: 100, h: 100, alpha: false, clear_corners: 0 },
      { file: 'final/rune-solid.png', type: 'png', w: 128, h: 128, alpha: true, clear_corners: 0 },
      { file: 'final/walk.png', type: 'png', w: 64, h: 64, sheet: true, alpha: true, clear_corners: 4 },
    ]);
    expect(wrong).toContain('it is JPG, the brief says PNG');
    expect(wrong).toContain('100×100, the brief says 64×64 or 128×128');
    expect(wrong).toContain('JPG cannot be see-through');
    expect(wrong).toContain('final/rune-solid.png: MISSES — its corners are solid');
    expect(wrong).toContain('final/walk.png: right — PNG, each cell 64×64');
    expect(wrong).toContain('FIX THE MISSES');
    expect(imageSizesReport({ sizes: '1920x1080 JPG, opaque' } as ImageBrief, [{ file: 'final/bg.png', type: 'png', w: 1920, h: 1080, alpha: true, clear_corners: 2 }]))
      .toContain('2 of its corners are see-through, and the brief asks for a solid background');
    expect(imageSizesReport(brief, [])).toBe('');
  });
});

describe.skipIf(!gimp)('in GIMP, every new final is measured', () => {
  const run = (script: string) => new DesignBuildImageTool().execute({ name: 'Rune Icon', script }, { cwd: '.' });

  it('a right final, then a wrong one', async () => {
    await agreeImageBrief('rune-icon');
    const right = await run([
      'img = ava_image("rune", 128, 128)',
      'p = ava_layer(img, "Rune")',
      'ava_fill(p, dict(ellipse=(24, 24, 80, 80)), "#3a7bff")',
      'ava_final(img, "rune.png", size=(64, 64))',
    ].join('\n'));
    expect(right.success, right.output).toBe(true);
    expect(right.output).toContain('MEASURED AGAINST THE AGREED BRIEF\'S EXACT SIZES');
    expect(right.output).toContain('final/rune.png: right — PNG, 64×64, see-through background.');
    const wrong = await run([
      'img = ava_image("rune")',
      'ava_layer(img, "Back", fill="#101014")',
      'ava_final(img, "rune-big.jpg", size=(100, 100))',
    ].join('\n'));
    expect(wrong.success, wrong.output).toBe(true);                               // a miss does not stop the save
    expect(wrong.output).toContain('final/rune-big.jpg: MISSES');
    expect(wrong.output).toContain('100×100, the brief says 64×64');
    expect(wrong.output).toContain('FIX THE MISSES');
    expect(wrong.output).not.toContain('final/rune.png');                          // only this run's new finals
  }, 300_000);
});
