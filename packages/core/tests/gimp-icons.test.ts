/**
 * Finishing an icon in real GIMP (plan 2026-12-25, part 3): every size and the
 * .ico from one call, centred, and the small version used only where asked.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DesignBuildImageTool, DesignProposeImageBriefTool, IMAGE_BRIEF_FIELDS, agreeImageBrief, readImageFinals } from '../src/tools/gimp/build-image.js';
import { decodeImage, encodePng, type RawImage } from '../src/creative/image-local.js';
import { findGimp } from '../src/tools/gimp/find-gimp.js';

const block = (w: number, h: number, c: [number, number, number]): RawImage => {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([...c, 255], i * 4);
  return { width: w, height: h, data };
};

describe.skipIf(!(await findGimp()))('an icon finished in GIMP', () => {
  let dir: string, work: string;
  const run = (script: string) => new DesignBuildImageTool().execute({ name: 'Camp Icons', script }, { cwd: '.' });
  const final = async (f: string) => decodeImage(await readFile(join(work, 'final', f)));
  const px = (img: RawImage, x: number, y: number) => [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-gimp-icons-'));
    process.env.AVA_CREATIVE_DIR = dir;
    work = join(dir, 'gimp', 'camp-icons');
    await new DesignProposeImageBriefTool().execute({ name: 'Camp Icons', ...Object.fromEntries(IMAGE_BRIEF_FIELDS.map(([k]) => [k, k === 'sizes' ? '512×512 PNG, transparent' : `the ${k}`])), reasoning: 'because' }, { cwd: '.' });
    await agreeImageBrief('camp-icons');
    await mkdir(join(work, 'art'), { recursive: true });
    await writeFile(join(work, 'art', 'red.png'), await encodePng(block(900, 450, [200, 40, 30])));
    await writeFile(join(work, 'art', 'blue.png'), await encodePng(block(800, 800, [30, 60, 200])));
  }, 60_000);
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

  it('makes every size and the .ico, centred, with a simpler one at 32 and under', async () => {
    const res = await run(`red = ava_icon("campfire", "art/red.png")
blue = ava_icon("campfire small", "art/blue.png")
ava_icon_set(red, "campfire", small=blue)`);
    expect(res.success, res.output).toBe(true);
    expect((await readImageFinals('camp-icons')).sort()).toEqual([1024, 128, 16, 256, 32, 512, 64].map((s) => `final/campfire-${s}.png`).concat('final/campfire.ico').sort());
    expect(res.output).not.toContain('MISSES');
    for (const s of [1024, 512, 256, 128, 64, 32, 16]) {
      const img = await final(`campfire-${s}.png`);
      expect([img.width, img.height]).toEqual([s, s]);
      expect(px(img, 0, 0)[3], `${s} corner`).toBe(0);
      const [r, , b, a] = px(img, s / 2, s / 2);
      expect(a).toBe(255);
      expect(s <= 32 ? b > r : r > b, `${s} is the right picture`).toBe(true);
    }
    // Centred, with 6% clear each side of the wide one.
    const big = await final('campfire-1024.png');
    const row = Array.from({ length: 1024 }, (_, x) => px(big, x, 512)[3] > 128);
    expect(Math.abs(row.indexOf(true) - 61)).toBeLessThan(3);
    expect(Math.abs(row.lastIndexOf(true) - 962)).toBeLessThan(3);
    const ico = await readFile(join(work, 'final', 'campfire.ico'));
    expect(ico.readUInt16LE(4)).toBe(7);
    // She sees the small ones blown up, and the stage shows one picture, not eight.
    expect(res.metadata?.base64_image).toBeTruthy();
  }, 180_000);

  it('new art swaps into the same icon, and small art is said to be soft', async () => {
    await writeFile(join(work, 'art', 'tiny.png'), await encodePng(block(100, 100, [40, 160, 60])));
    const res = await run(`img = ava_icon("campfire", "art/tiny.png")
print("LAYERS", len(img.get_layers()), img.get_layers()[0].get_name())
ava_icon_set(img, "campfire", sizes=(256, 64), ico=False)`);
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('LAYERS 1 Art');
    expect(res.output).toContain('will look soft');
    const [r, g] = px(await final('campfire-256.png'), 128, 128);
    expect(g).toBeGreaterThan(r);
  }, 180_000);

  it('a glow sits behind the art, and the art itself is untouched', async () => {
    const res = await run(`img = ava_icon("ember", "art/blue.png", glow="#ff8800")
img = ava_icon("ember", "art/red.png", glow="#ff8800")
print("ORDER", [l.get_name() for l in img.get_layers()])
ava_icon_set(img, "ember", sizes=(512, 64), ico=False)`);
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain("ORDER ['Art', 'Glow']");
    const img = await final('ember-512.png');
    const mid = px(img, 256, 256);
    expect(Math.abs(mid[0] - 200) + Math.abs(mid[1] - 40) + Math.abs(mid[2] - 30)).toBeLessThan(8);
    expect(mid[3]).toBe(255);
    const halo = px(img, 256, 145);   // just above the art, which is 410 by 205
    expect(halo[3]).toBeGreaterThan(20);
    expect(halo[3]).toBeLessThan(200);
    expect(halo[0]).toBeGreaterThan(halo[2] + 100);
    expect(px(img, 0, 0)[3]).toBeLessThan(6);
  }, 180_000);

  it('a setting out of range is an error that says the range, not an effect that does nothing', async () => {
    const res = await run('ava_filter(ava_find(ava_image("campfire"), "Art"), "gimp:hue-saturation", saturation=20)');
    expect(res.success).toBe(false);
    expect(res.output).toContain('goes from -1 to 1, so 20 is not possible');
  }, 120_000);

  it('a run that wipes the art saves nothing: the good files stay', async () => {
    const before = await readFile(join(work, 'final', 'ember-512.png'));
    const res = await run(`img = ava_image("ember")
for l in list(img.get_layers()):
    Gimp.Selection.none(img)
    l.edit_clear()
ava_icon_set(img, "ember", sizes=(512, 64), ico=False)`);
    expect(res.success).toBe(false);
    expect(res.output).toContain('completely empty');
    expect((await readFile(join(work, 'final', 'ember-512.png'))).equals(before)).toBe(true);
  }, 120_000);

  it('says when an icon is not square, or sits small in its frame', async () => {
    expect((await run('ava_icon_set(ava_image("wide", 200, 100), "wide")')).output).toContain('An icon is square');
    const res = await run(`img = ava_image("dot", 256, 256)
ava_fill(ava_layer(img, "Dot"), dict(ellipse=(100, 100, 56, 56)), "#ff8800")
ava_icon_set(img, "dot", sizes=(256, 64), ico=False)`);
    expect(res.output).toContain('fills only');
  }, 180_000);
});
