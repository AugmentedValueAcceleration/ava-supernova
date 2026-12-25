/**
 * Icons in the GIMP room, part 3 (25 Dec 2026): the picture maker paints, the
 * art is cut out, and every size is one tile. No key is used here: the maker is
 * a stand-in that hands back pictures made in the test.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { cutOut, cutOutPixels } from '../src/creative/cut-out.js';
import { groupFinals, iconSizeOf } from '../src/creative/icon-sizes.js';
import { decodeImage, encodePng, type RawImage } from '../src/creative/image-local.js';
import { DesignMakeIconArtTool } from '../src/tools/gimp/icon-art.js';
import { DesignProposeImageBriefTool, IMAGE_BRIEF_FIELDS, agreeImageBrief, imageSizesReport, parseImageSizes, readImageFinals, removeImageFinal, type ImageBrief } from '../src/tools/gimp/build-image.js';
import { getDesignStudioPrefix } from '../src/agent/system-prompt.js';

type RGB = [number, number, number];
const WHITE: RGB = [255, 255, 255], RED: RGB = [200, 40, 30], BLACK: RGB = [0, 0, 0];
/** A picture drawn by a rule: colour at each pixel. */
const paint = (w: number, h: number, at: (x: number, y: number) => RGB): RawImage => {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([...at(x, y), 255], (y * w + x) * 4);
  return { width: w, height: h, data };
};
const far = (x: number, y: number, cx: number, cy: number) => Math.hypot(x - cx, y - cy);
const alpha = (img: RawImage, x: number, y: number) => img.data[(y * img.width + x) * 4 + 3];
/** A red disc on white with a soft edge, and a small white highlight. */
const disc = (size = 200, r = 70, cx = size / 2) => paint(size, size, (x, y) => {
  if (far(x, y, cx - 20, size / 2 - 20) < 5) return WHITE;
  const a = Math.min(1, Math.max(0, r - far(x, y, cx, size / 2) + 0.5));
  return RED.map((c, i) => Math.round(c * a + WHITE[i] * (1 - a))) as RGB;
});

describe('cutting art out of its background', () => {
  it('clears the background, keeps a highlight of the same colour, and leaves no pale rim', () => {
    const cut = cutOutPixels(disc())!;
    expect(cut.holes).toBe(0);
    expect(cut.cropped).toBe(false);
    expect(alpha(cut.img, 2, 2)).toBe(0);
    expect(alpha(cut.img, 100, 100)).toBe(255);
    expect(alpha(cut.img, 80, 80)).toBe(255);
    // Soft edge pixels are the disc's own red, thinner, not pink.
    let soft = 0;
    for (let i = 0; i < cut.img.data.length; i += 4) {
      const [r, g, b, a] = cut.img.data.subarray(i, i + 4);
      if (a > 25 && a < 230) { soft++; expect(Math.abs(r - RED[0]) + Math.abs(g - RED[1]) + Math.abs(b - RED[2])).toBeLessThan(60); }
    }
    expect(soft).toBeGreaterThan(50);
  });

  it('clears a big closed-in gap, like the inside of a handle, and says so', () => {
    const cut = cutOutPixels(paint(200, 200, (x, y) => { const d = far(x, y, 100, 100); return d < 80 && d > 40 ? RED : WHITE; }))!;
    expect(cut.holes).toBe(1);
    expect(alpha(cut.img, 100, 100)).toBe(0);
    expect(alpha(cut.img, 100, 40)).toBe(255);
  });

  it('works on black too, refuses an uneven background, and notices art running off the edge', () => {
    const dark = cutOutPixels(paint(120, 120, (x, y) => (far(x, y, 60, 60) < 40 ? RED : BLACK)))!;
    expect(alpha(dark.img, 3, 3)).toBe(0);
    expect(cutOutPixels(paint(120, 120, (x, y) => (far(x, y, 60, 60) < 40 ? RED : [x * 2, x * 2, 255 - x] as RGB)))).toBeNull();
    expect(cutOutPixels(disc(200, 70, 30))!.cropped).toBe(true);
  });

  it('takes off a glow painted round it, up to the piece\'s own edge', () => {
    // As Ava's campfire really came back, 25 Dec 2026: cream, one step a pixel, then the flame.
    const glow = cutOutPixels(paint(300, 300, (x, y) => { const d = far(x, y, 150, 150); return d < 70 ? RED : d < 130 ? [255, Math.round(255 - (130 - d) * 0.3), Math.round(255 - (130 - d))] : WHITE; }))!;
    expect(glow.haze).toBe('removed');
    expect(alpha(glow.img, 150, 150)).toBe(255);
    expect(alpha(glow.img, 150, 72)).toBe(0);
    expect(alpha(glow.img, 150, 90)).toBe(255);
    expect(cutOutPixels(disc())!.haze).toBe('none');
  });

  it('never eats a pale piece that shades off smoothly: it says so instead', () => {
    const egg = cutOutPixels(paint(300, 300, (x, y) => { const v = Math.round(255 - Math.max(0, 100 - far(x, y, 150, 150)) * 0.6); return [v, v, v]; }))!;
    expect(egg.haze).toBe('left');
    expect(alpha(egg.img, 150, 150)).toBe(255);
  });

  it('keeps a pale bevel that has its own edge, even with a soft spot in it', () => {
    // A cream strip down a red block, as MiniMax painted one. Its outline fades at one place.
    const cut = cutOutPixels(paint(300, 300, (x, y) => {
      if (y < 60 || y > 240) return WHITE;
      if (x >= 100 && x < 220) return RED;
      if (x >= 80 && x < 100) return [250, 225, 215];
      if (y > 148 && y < 153 && x >= 60 && x < 80) return [255 - (x - 60) / 4, 255 - (x - 60) * 1.5, 255 - (x - 60) * 2].map(Math.round) as RGB;
      return WHITE;
    }))!;
    expect(cut.haze).not.toBe('removed');
    expect(alpha(cut.img, 90, 100)).toBe(255);
    expect(alpha(cut.img, 90, 200)).toBe(255);
  });

  it('leaves nothing of a green backdrop: no crumbs, no notch, no green edge', async () => {
    // Her second campfire, 25 Dec 2026: seven stray pixels cost 14 minutes.
    const green = paint(300, 300, (x, y) => {
      if ((x === 0 || x === 299) && y === 299) return [26, 160, 60];
      if (x > 140 && x < 146 && y > 140 && y < 146) return [18, 211, 14];
      const a = Math.min(1, Math.max(0, 80 - far(x, y, 150, 150) + 0.5));
      return RED.map((c, i) => Math.round(c * a + [18, 211, 12][i] * (1 - a))) as RGB;
    });
    const cut = cutOutPixels(green)!;
    for (let i = 0; i < cut.img.data.length; i += 4) {
      const [r, g, b, a] = cut.img.data.subarray(i, i + 4);
      if (a > 0) expect(g <= Math.max(r, b)).toBe(true);
    }
    expect(alpha(cut.img, 143, 143)).toBe(0);
    expect((await cutOut(await encodePng(green)))!.width).toBeLessThan(170);
  });

  it('comes back trimmed to the art', async () => {
    const cut = (await cutOut(await encodePng(disc())))!;
    expect(Math.abs(cut.width - 141)).toBeLessThan(5);
    expect(Math.abs(cut.height - 141)).toBeLessThan(5);
  });
});

describe('an icon\'s sizes are one thing', () => {
  const files = (...f: string[]) => f.map((file) => ({ file: `final/${file}` }));
  it('one tile, shown by its largest, holding every file', () => {
    const tiles = groupFinals(files('fire-64.png', 'fire-1024.png', 'fire-16.png', 'fire.ico', 'axe-1024.png', 'axe-32.png', 'poster.pdf'));
    expect(tiles.map((t) => [t.item.file, t.files.length])).toEqual([['final/fire-1024.png', 4], ['final/axe-1024.png', 2], ['final/poster.pdf', 1]]);
  });
  it('never merges two ideas, two pictures, or a lone file', () => {
    expect(groupFinals(files('idea-1.png', 'idea-2.png', 'idea-12.png', 'badge-512.png', 'badge.png', 'logo.ico'))).toHaveLength(6);
    expect(iconSizeOf('final/hero-1920x1080.png')).toBeNull();
    expect(iconSizeOf('final/app-64x64.png')?.size).toBe(64);
  });
});

describe('an icon set against the brief\'s sizes', () => {
  const made = (sizes: number[], name = 'fire') => [
    ...sizes.map((s) => ({ file: `final/${name}-${s}.png`, type: 'png', w: s, h: s, alpha: true, clear_corners: 4 })),
    { file: `final/${name}.ico`, type: 'ico', sizes: [[16, 16], [256, 256]] as Array<[number, number]>, alpha: true, clear_corners: 4 },
  ];
  const brief = (sizes: string) => ({ sizes } as ImageBrief);
  it('reads sizes written as a list', () => {
    const all = [1024, 512, 256, 128, 64, 32, 16].map((n) => [n, n]);
    expect(parseImageSizes('1024, 512, 256, 128, 64, 32 and 16 px PNG, transparent, plus .ico').sizes.sort((a, b) => b[0] - a[0])).toEqual(all);
    expect(parseImageSizes('1024/512/256/128/64/32/16 PNG').sizes.sort((a, b) => b[0] - a[0])).toEqual(all);
    expect(parseImageSizes('1600×480, 64 px PNG').sizes).toEqual([[1600, 480], [64, 64]]);
    expect(parseImageSizes('64×64 PNG with 12, 16 px padding').sizes).toEqual([[64, 64]]);
  });
  it('extra sizes and the .ico are not misses', () => {
    const said = imageSizesReport(brief('512×512 PNG, transparent'), made([1024, 512, 256, 128, 64, 32, 16]));
    expect(said).not.toContain('MISSES');
  });
  it('a size the brief asks for and the set lacks is', () => {
    const said = imageSizesReport(brief('512×512 and 48×48 PNG, transparent'), made([1024, 512, 64]));
    expect(said).toContain('the brief also asks for 48×48');
    expect(said).toContain('FIX THE MISSES');
  });
  it('a file whose name lies about its size still misses', () => {
    const facts = made([512, 256, 64]);
    facts[0] = { ...facts[0], w: 500, h: 500 };
    expect(imageSizesReport(brief('512×512 PNG, transparent'), [...facts, { file: 'final/fire-128.png', type: 'png', w: 128, h: 128, alpha: true, clear_corners: 4 }])).toContain('MISSES');
  });
});

describe('design_make_icon_art', () => {
  let dir: string;
  let calls: Array<{ prompt: string; referenceImage?: string }>;
  let shared: Record<string, unknown>;
  let picture: RawImage;
  const deps = {
    make: (async (maker: { maker: string }, o: { prompt: string; referenceImage?: string }) => {
      calls.push({ prompt: o.prompt, referenceImage: o.referenceImage });
      if (o.prompt.includes('BROKEN')) throw new Error('the maker said no');
      return { url: `x://${calls.length}`, model: `${maker.maker}-image` };
    }) as never,
    get: async () => Buffer.from(await encodePng(picture)),
    gimp: async () => ({}),
  };
  const tool = new DesignMakeIconArtTool(deps);
  const go = (args: Record<string, unknown>) => tool.execute({ name: 'Camp Icons', look: 'clay, light from top left', ...args }, { cwd: '.', sharedState: shared } as never);
  const icon = (name: string, subject = `a ${name}`) => ({ name, subject });
  const work = () => join(dir, 'gimp', 'camp-icons');

  beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'ava-icon-art-')); process.env.AVA_CREATIVE_DIR = dir; process.env.AVA_MEDIA_MAKERS_FILE = join(dir, 'makers.json'); });
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; delete process.env.AVA_MEDIA_MAKERS_FILE; await rm(dir, { recursive: true, force: true }); });
  beforeEach(() => { calls = []; picture = disc(640, 300); shared = { designTurnId: {}, qwenApiKey: 'q' }; });

  it('paints nothing until they have agreed the brief', async () => {
    expect((await go({ icons: [icon('fire')] })).output).toContain('has no brief');
    await new DesignProposeImageBriefTool().execute({ name: 'Camp Icons', ...Object.fromEntries(IMAGE_BRIEF_FIELDS.map(([k]) => [k, k === 'sizes' ? '512×512 PNG' : `the ${k}`])), reasoning: 'because' }, { cwd: '.' } as never);
    expect((await go({ icons: [icon('fire')] })).output).toContain('still waiting for them');
    expect(calls).toHaveLength(0);
    await agreeImageBrief('camp-icons');
  });

  it('with no key it says so, and offers to draw it instead', async () => {
    shared = { designTurnId: {} };
    const res = await go({ icons: [icon('fire')] });
    expect(res.success).toBe(false);
    expect(res.output).toContain('Qwen or a MiniMax key');
    expect(res.output).toContain('draw it with shapes');
    expect(calls).toHaveLength(0);
  });

  it('with no GIMP on the computer nothing is painted or charged, and it says where to get it', async () => {
    const res = await new DesignMakeIconArtTool({ ...deps, gimp: async () => null }).execute({ name: 'Camp Icons', look: 'clay', icons: [icon('fire')] }, { cwd: '.', sharedState: shared } as never);
    expect(res.success).toBe(false);
    expect(res.output).toContain('Nothing was made or charged');
    expect(res.output).toContain('gimp.org/downloads');
    expect(calls).toHaveLength(0);
  });

  it('the first sets the look and the rest are painted to match it', async () => {
    const res = await go({ icons: [icon('fire'), icon('axe'), icon('tent')] });
    expect(res.success, res.output).toBe(true);
    expect(calls[0].referenceImage).toBeUndefined();
    expect(calls.slice(1).every((c) => c.referenceImage?.startsWith('data:image/png') && c.prompt.includes('same set'))).toBe(true);
    for (const f of ['fire', 'axe', 'tent']) {
      const cut = await decodeImage(await readFile(join(work(), 'art', `${f}.png`)));
      expect(cut.width).toBeLessThan(620);
      expect(existsSync(join(work(), 'art', 'uncut', `${f}.png`))).toBe(true);
    }
    expect(res.output).toContain('3 pictures painted by Qwen');
    expect(res.output).toContain('ava_icon_set(i_axe, "axe")');
    expect(res.metadata?.more_images).toHaveLength(2);
    const record = await readFile(join(work(), 'making.jsonl'), 'utf-8').catch(() => '');
    expect(record.match(/art_generated/g)).toHaveLength(3);
  });

  it('redoes one to match another, and uses MiniMax when that is their key', async () => {
    shared = { designTurnId: {}, minimaxApiKey: 'm' };
    const res = await go({ icons: [icon('kettle')], match: 'art/fire.png' });
    expect(res.output).toContain('MiniMax');
    expect(calls).toHaveLength(1);
    expect(calls[0].referenceImage).toContain('data:image/png');
    expect((await go({ icons: [icon('kettle')], match: 'art/nothing.png' })).output).toContain('Nothing was made or charged');
    expect(calls).toHaveLength(1);
  });

  it('if the first fails, the others are never paid for', async () => {
    const res = await go({ icons: [icon('fire', 'BROKEN'), icon('axe')] });
    expect(res.success).toBe(false);
    expect(calls).toHaveLength(1);
    expect(res.output).toContain('The others were not started');
  });

  it('stops at sixteen pictures until they speak', async () => {
    const twelve = Array.from({ length: 12 }, (_, i) => icon(`i${i}`));
    expect((await go({ icons: twelve })).success).toBe(true);
    const res = await go({ icons: twelve.slice(0, 5) });
    expect(res.output).toContain('Nothing was made or charged');
    expect(calls).toHaveLength(12);
    shared.designTurnId = {};
    expect((await go({ icons: twelve.slice(0, 5) })).success).toBe(true);
  }, 60_000);

  it('art it could not cut out is shown to her, not saved as ready', async () => {
    picture = paint(640, 640, (x, y) => [x / 3, y / 3, 120] as RGB);
    const res = await go({ icons: [icon('lamp')] });
    expect(res.success).toBe(false);
    expect(res.output).toContain('NOT cut out');
    expect(existsSync(join(work(), 'art', 'lamp.png'))).toBe(false);
  });

  it('one click takes a whole icon off the finals', async () => {
    const finals = ['art/fire.png', 'art/axe.png', 'art/tent.png'];
    await writeFile(join(work(), 'finals.json'), JSON.stringify(finals));
    await removeImageFinal('camp-icons', finals.slice(0, 2));
    expect(await readImageFinals('camp-icons')).toEqual(['art/tent.png']);
    expect(existsSync(join(work(), 'art', 'fire.png'))).toBe(true);
  });
});

describe('what she is told', () => {
  it('the GIMP room has the icon route, and says what a key would add', () => {
    const p = getDesignStudioPrefix('Make an icon.', undefined, 'gimp');
    expect(p).toContain('design_make_icon_art (icons only');
    expect(p).toContain('Icons: choose the way it is made');
    expect(p).toContain('No Qwen or MiniMax key?');
    expect(getDesignStudioPrefix('Make a chest.', undefined, 'model')).not.toContain('design_make_icon_art (icons only');
  });
});
