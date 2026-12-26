/**
 * A finished logo set outside GIMP: how it is shown, measured against the brief,
 * saved to a brand kit, and what Ava is told (part 4, 25 Dec 2026).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { groupFinals, logoSetsIn } from '../src/creative/icon-sizes.js';
import { imageSizesProblem, imageSizesReport, parseImageSizes, type ImageBrief } from '../src/tools/gimp/build-image.js';
import { getDesignStudioPrefix } from '../src/agent/system-prompt.js';

const SET = ['logo', 'side', 'mark'].flatMap((p) => ['on-light', 'on-dark'].flatMap((l) => ['svg', 'png'].map((t) => `final/fern-${p}-${l}.${t}`)));

describe('a logo set is a few things, not thirty', () => {
  it('one tile for each piece, shown by the picture for light backgrounds', () => {
    const tiles = groupFinals([...SET, 'final/fern-favicon-512.png', 'final/fern-favicon-16.png', 'final/fern-favicon.ico'].map((file) => ({ file })));
    expect(tiles.map((t) => [t.item.file, t.files.length])).toEqual([
      ['final/fern-logo-on-light.png', 4], ['final/fern-side-on-light.png', 4], ['final/fern-mark-on-light.png', 4], ['final/fern-favicon-512.png', 3],
    ]);
  });
  it('leaves other files with such names alone', () => {
    expect(logoSetsIn(['final/fern-logo-on-light.png'])).toEqual([]);
    expect(groupFinals(['final/car-side-black.png', 'final/car-side-white.png'].map((file) => ({ file })))).toHaveLength(2);
  });
});

describe('the brief\'s sizes for a logo', () => {
  const said = 'SVG and PNG, 2048 px on the long side, transparent; favicon 512, 192, 180, 48, 32 and 16 px PNG and ICO';
  const facts = (w: number) => SET.map((file) => ({ file, type: file.slice(-3), w, h: 700, alpha: true, clear_corners: 4 }));
  it('reads a long side, and can measure it', () => {
    expect(parseImageSizes(said)).toMatchObject({ long: [2048], transparent: true, formats: ['png', 'ico', 'svg'] });
    expect(parseImageSizes(said).sizes.map(([w]) => w).sort((a, b) => a - b)).toEqual([16, 32, 48, 180, 192, 512]);
    expect(imageSizesProblem('PNG, 2048 px on the longest side')).toBeNull();
  });
  it('one line when the set is right, each file named when it is not', () => {
    expect(imageSizesReport({ sizes: said } as ImageBrief, facts(2048))).toContain('final/fern: the logo set, 12 files, all right.');
    expect(imageSizesReport({ sizes: said } as ImageBrief, facts(900))).toContain('final/fern-logo-on-light.png: MISSES — 900×700');
  });
  it('a shape the brief names and the set lacks is said once', () => {
    const report = imageSizesReport({ sizes: 'SVG and 1600×480 PNG, transparent' } as ImageBrief, facts(2048));
    expect(report).toContain('The brief also asks for 1600×480');
    expect(report.match(/MISSES —/g)).toBeNull();
  });
  it('a size the logo lacks is never blamed on its favicon', () => {
    const icons = [512, 192, 32, 16].map((n) => ({ file: `final/fern-favicon-${n}.png`, type: 'png', w: n, h: n, alpha: true, clear_corners: 4 }));
    const report = imageSizesReport({ sizes: 'SVG and 1024×1024 PNG, transparent' } as ImageBrief, [...facts(2048), ...icons]);
    expect(report).toContain('The brief also asks for 1024×1024, and the logo set has none that size');
    expect(report).not.toContain('ava_icon_set');
  });
});

describe('saving the set to a brand kit', () => {
  let dir: string, was: string | undefined;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-logo-kit-'));
    was = process.env.AVA_BRAND_KITS_DIR;
    process.env.AVA_CREATIVE_DIR = dir;
    process.env.AVA_BRAND_KITS_DIR = join(dir, 'kits');
    await mkdir(join(dir, 'gimp', 'fern-logo', 'final'), { recursive: true });
    const files = [...SET, 'final/fern-favicon-512.png', 'final/fern-favicon.ico'];
    for (const f of files) await writeFile(join(dir, 'gimp', 'fern-logo', f), f);
    await writeFile(join(dir, 'gimp', 'fern-logo', 'finals.json'), JSON.stringify(files));
  });
  afterAll(async () => {
    delete process.env.AVA_CREATIVE_DIR;
    if (was === undefined) delete process.env.AVA_BRAND_KITS_DIR; else process.env.AVA_BRAND_KITS_DIR = was;
    await rm(dir, { recursive: true, force: true });
  });
  it('one call fills every logo slot, named for the background it goes on', async () => {
    const { createBrandKit, brandLogoPath, readBrandKit } = await import('../src/brand/brand-kits.js');
    const { DesignSaveToKitTool } = await import('../src/tools/design-studio-tools.js');
    const { readFile } = await import('node:fs/promises');
    const kit = await createBrandKit({ name: 'Fern', kind: 'website' } as never);
    const ctx = { cwd: '.', sharedState: {} } as never;
    const tool = new DesignSaveToKitTool();
    const no = await tool.execute({ kit_id: kit.id, tool: 'gimp', work: 'Fern Logo', logo_set: 'final/oak' }, ctx);
    expect(no.output).toContain('It has: final/fern');
    const res = await tool.execute({ kit_id: kit.id, tool: 'gimp', work: 'Fern Logo', logo_set: 'fern' }, ctx);
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('primary, light, dark, mark logos are filled');
    const now = (await readBrandKit(kit.id))!;
    const holds = async (slot: 'primary' | 'mark' | 'light' | 'dark') => readFile(brandLogoPath(now, slot)!, 'utf-8');
    expect(await Promise.all((['primary', 'mark', 'light', 'dark'] as const).map(holds))).toEqual(
      ['final/fern-logo-on-light.png', 'final/fern-mark-on-light.png', 'final/fern-logo-on-light.png', 'final/fern-logo-on-dark.png']);
    expect(now.pieces?.logo?.state).toBe('agreed');
    expect(now.pieces?.logo?.files?.some((f) => f.endsWith('fern-logo-on-light.svg'))).toBe(true);
    expect(now.pieces?.favicon?.state).toBe('agreed');
    expect(existsSync(join(dir, 'gimp', 'fern-logo', 'final', 'fern-logo-on-light.png'))).toBe(true);
  });
});

describe('what she is told about logos', () => {
  const gimp = getDesignStudioPrefix('Make a logo.', undefined, 'gimp'), logo = getDesignStudioPrefix('Make a logo.', undefined, 'logo');
  it('the GIMP room has the steps, and the Logo room keeps its own', () => {
    expect(gimp).toContain('\n## Logos in GIMP\n');
    expect(gimp).toContain('Three or four ideas, in ONE run');
    expect(logo).not.toContain('\n## Logos in GIMP\n');
    expect(logo).toContain('## Constructing a mark');
    expect(getDesignStudioPrefix('Make a chest.', undefined, 'model')).not.toContain('NEGATIVE SPACE');
  });
  it('both are told the same about what makes a mark and its lettering good', () => {
    for (const line of ['NEGATIVE SPACE is the strongest device you have', 'VARY THE CONSTRUCTION', '## The wordmark and its voice', 'USE THE EXPRESSIVE END'])
      for (const p of [gimp, logo]) expect(p.split(line)).toHaveLength(2);
  });
});
