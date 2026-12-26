/**
 * A whole UI set in one call (plan 2026-12-25, part 6, step 2): every piece at
 * every scale, a packed sheet for games, a measured design file for apps and
 * websites, and files that keep their names on the way into a project.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DesignBuildImageTool, DesignProposeImageBriefTool, IMAGE_BRIEF_FIELDS, agreeImageBrief, imageSizesReport, readImageFinals, type ImageBrief } from '../src/tools/gimp/build-image.js';
import { decodeImage, type RawImage } from '../src/creative/image-local.js';
import { groupFinals, sideFilesOf, uiScaleOf, uiStateOf } from '../src/creative/icon-sizes.js';
import { designFilesFor, safeStem } from '../src/creative/folder-export.js';
import { copyWorkToProject } from '../src/creative/project-copy.js';
import { findGimp } from '../src/tools/gimp/find-gimp.js';

describe('a set\'s files by name', () => {
  const at = (n: string) => [`final/${n}.png`, `final/${n}@2x.png`, `final/${n}@3x.png`];
  it('a piece at three scales is one tile, and so is a control with its states', () => {
    const files = [...at('play-hover'), ...at('play-normal'), 'final/play.svg', 'final/play-blank.svg', ...at('tick'), 'final/tick.svg', ...at('card').flatMap((f) => [f, f.replace('.png', '.9.png')]), 'final/logo.svg', 'final/logo.png'];
    expect(groupFinals(files.map((file) => ({ file }))).map((t) => [t.item.file, t.files.length])).toEqual([
      ['final/play-normal.png', 8], ['final/tick.png', 4], ['final/card.png', 6], ['final/logo.svg', 1], ['final/logo.png', 1],
    ]);
  });
  it('the scale is read off the name, and the borders are shared by every scale', () => {
    expect(uiScaleOf('final/card@3x.9.png')).toEqual({ base: 'final/card', scale: 3 });
    expect(uiScaleOf('final/card.png')).toEqual({ base: 'final/card', scale: 1 });
    expect(uiStateOf('final/play-blank-hover@2x.png')).toEqual({ control: 'final/play', state: 'hover', blank: true });
    expect(sideFilesOf('final/play-hover@2x.png')[1]).toBe('final/play-borders.json');
    expect(sideFilesOf('final/card@2x.png')[1]).toBe('final/card-borders.json');
    expect(sideFilesOf('final/hud-sheet@2x.png')[0]).toBe('final/hud-sheet@2x.json');
  });
  it('the @2x an app looks for survives being copied', () => {
    expect(['play-hover@2x', 'card@3x.9', 'My tick!', 'odd@home'].map(safeStem)).toEqual(['play-hover@2x', 'card@3x.9', 'My-tick', 'odd-home']);
  });
  it('the size report is a line a piece, and a size with clear space round it is not a miss', () => {
    const f = (file: string, w = 60, h = 40) => ({ file, type: 'png', w, h, ui: true, alpha: true, clear_corners: 4 });
    const said = imageSizesReport({ sizes: '48×32 PNG, transparent' } as ImageBrief, [...at('play-normal'), ...at('play-hover')].map((x) => f(x)).concat({ file: 'final/play.svg', type: 'svg', ui: true } as never, { file: 'final/a-sheet.png', type: 'png', ui: true, packed: true } as never));
    expect(said).toContain('final/play: 7 files, the picture is 60×40 at real size *');
    expect(said).toContain('final/a-sheet: the packed sheet');
    expect(said).not.toContain('MISSES');
    expect(imageSizesReport({ sizes: 'PNG, transparent' } as ImageBrief, [{ ...f('final/tick.png'), alpha: false }])).toContain('MISSES');
  });
});

describe.skipIf(!(await findGimp()))('a whole set in GIMP', () => {
  let dir: string;
  const run = (name: string, script: string) => new DesignBuildImageTool().execute({ name, script, timeout_seconds: 400 }, { cwd: '.' });
  const agree = async (name: string, slug: string) => {
    await new DesignProposeImageBriefTool().execute({ name, ...Object.fromEntries(IMAGE_BRIEF_FIELDS.map(([k]) => [k, k === 'sizes' ? '100×80 PNG, transparent' : `the ${k}`])), reasoning: 'because' }, { cwd: '.' });
    await agreeImageBrief(slug);
    return join(dir, 'gimp', slug);
  };
  const final = async (work: string, f: string) => decodeImage(await readFile(join(work, 'final', f)));
  const px = (img: RawImage, x: number, y: number) => [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-gimp-set-'));
    process.env.AVA_CREATIVE_DIR = dir;
    process.env.AVA_BRAND_KITS_DIR = join(dir, 'kits');
  });
  afterAll(async () => {
    delete process.env.AVA_CREATIVE_DIR; delete process.env.AVA_BRAND_KITS_DIR;
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it('a game set: every scale, one packed sheet, and a map that finds each piece in it', async () => {
    const work = await agree('Hud', 'hud');
    const res = await run('Hud', `b = ava_image("play", 360, 180)
ava_fill(ava_layer(b, "Face"), dict(rect=(30, 30, 300, 120), radius=24), "#D9903F")
ava_text(b, "Play", font="Sans-serif Bold", size=54, colour="#1A0F08", x=110, y=56, name="Word")
p = ava_image("frame", 300, 240)
ava_fill(ava_layer(p, "Frame"), dict(rect=(0, 0, 300, 240), radius=30), "#D9A441")
ava_fill(ava_layer(p, "Middle"), dict(rect=(24, 24, 252, 192), radius=15), "#24433B")
h = ava_image("heart", 90, 90)
ava_fill(ava_layer(h, "Heart"), dict(ellipse=(9, 9, 72, 72)), "#D9304C")
ava_ui_set("hud", [dict(name="play", image="play", label="Word", states=("normal", "hover", "disabled"), stretch=True),
  dict(name="frame", kind="panel"), dict(name="heart")], use="game", accent="#7FE0C3")`);
    expect(res.success, res.output).toBe(true);
    expect(res.output).not.toContain('CHECK THESE');
    expect(res.output).toContain('the set "hud", 3 pieces');
    for (const [n, w, h] of [['play-normal', 120, 60], ['play-blank-hover', 120, 60], ['frame', 100, 80], ['heart', 30, 30]] as const) {
      for (const f of [1, 2, 3]) { const i = await final(work, `${n}${f === 1 ? '' : `@${f}x`}.png`); expect([i.width, i.height], `${n} ${f}`).toEqual([w * f, h * f]); }
    }
    for (const at of ['', '@2x', '@3x']) {
      const sheet = await final(work, `hud-sheet${at}.png`);
      const { frames, meta } = JSON.parse(await readFile(join(work, 'final', `hud-sheet${at}.json`), 'utf-8'));
      expect(meta.image).toBe(`hud-sheet${at}.png`);
      expect(Object.keys(frames)).toHaveLength(8);
      for (const [n, { frame: r }] of Object.entries(frames) as Array<[string, { frame: { x: number; y: number; w: number; h: number } }]>) {
        const one = await final(work, `${n}${at}.png`);
        expect([one.width, one.height], n).toEqual([r.w, r.h]);
        let off = 0;
        for (let y = 0; y < r.h; y++) if (Buffer.compare(Buffer.from(one.data.subarray(y * r.w * 4, (y + 1) * r.w * 4)), Buffer.from(sheet.data.subarray(((y + r.y) * sheet.width + r.x) * 4, ((y + r.y) * sheet.width + r.x + r.w) * 4)))) off++;
        expect(off, `${n}${at} in the sheet`).toBe(0);
      }
      expect(frames['play-hover'].borders.left).toBeGreaterThan(frames['play-hover'].frame.w * 0.1);
      expect(frames.heart.borders).toBeUndefined();
    }
    const cut = JSON.parse(await readFile(join(work, 'final', 'frame-borders.json'), 'utf-8'));
    expect(cut.size).toEqual({ w: 100, h: 80 });
    expect(Math.abs(cut.borders_px_at['3x'].left - cut.borders_px.left * 3)).toBeLessThanOrEqual(3);
    expect(existsSync(join(work, 'final', 'hud-design.css'))).toBe(false);
    for (const f of ['hud-set.png', 'hud-set-states.png']) expect(existsSync(join(work, 'exports', f)), f).toBe(true);
    expect(groupFinals((await readImageFinals('hud')).map((file) => ({ file }))).map((t) => t.item.file).sort()).toEqual(['final/frame.png', 'final/heart.png', 'final/hud-sheet.png', 'final/play-normal.png']);
  }, 240_000);

  it('an app set: the design file says what was drawn, and it all goes into the project together', async () => {
    const work = await agree('Calm', 'calm');
    const res = await run('Calm', `b = ava_image("save", 480, 192)
ava_shape(b, dict(rect=(24, 24, 432, 144), radius=30), fill="#2456E6", name="Face")
ava_text(b, "Save", font="Sans-serif", size=54, colour="#FFFFFF", x=170, y=60, name="Word")
c = ava_image("cancel", 390, 192)
ava_shape(c, dict(rect=(26, 26, 338, 140), radius=28), fill="#FFFFFF", stroke="#5B6475", width=4, name="Face")
t = ava_image("small", 90, 90)
ava_shape(t, dict(rect=(12, 12, 66, 66), radius=9), fill="#2456E6", name="Face")
d = ava_image("card", 600, 420)
ava_shape(d, dict(rect=(24, 24, 552, 372), radius=48), fill="#FFFFFF", stroke="#5B6475", width=3, name="Card")
ava_ui_set("calm", [dict(name="save", image="save", label="Word"), dict(name="cancel", kind="control", states=("normal", "hover", "selected")), dict(name="small", kind="control", states=("normal", "disabled")),
  dict(name="card", kind="panel", android=True)], use="app", on="#F7F8FB", accent="#0B2E9E", tokens=dict(space=[4, 8], text=dict(body="16px")))`);
    expect(res.success, res.output).toBe(true);
    expect(res.output).toMatch(/small: it is 22x22 px at real size, and iPhone asks for 44/);
    expect(res.output).not.toMatch(/save: it is/);
    const { controls, panels, variables, pieces } = JSON.parse(await readFile(join(work, 'final', 'calm-design.json'), 'utf-8'));
    expect(pieces).toEqual(['save', 'cancel', 'small', 'card']);
    expect(variables).toEqual({ 'space-1': '4px', 'space-2': '8px', 'text-body': '16px' });
    expect(controls.save).toMatchObject({ size: { w: 144, h: 48 }, label: { colour: '#FFFFFF' }, states: { normal: { background: '#2456E6' }, disabled: { opacity: expect.any(Number) }, focused: { line: { colour: '#0B2E9E', width: 2 } } } });
    expect(Math.abs(controls.save.radius - 10)).toBeLessThanOrEqual(0.5);
    expect(controls.save.states.normal.border).toBeUndefined();
    expect(controls.cancel.states.normal).toMatchObject({ background: '#FFFFFF', border: { colour: '#5B6475' } });
    expect(Math.abs(panels.card.radius - 16.5)).toBeLessThanOrEqual(0.5);
    expect(panels.card.border).toEqual({ colour: '#5B6475', width: 1 });
    const css = await readFile(join(work, 'final', 'calm-design.css'), 'utf-8');
    for (const s of ['--space-1: 4px;', '.save:hover {', '.save:active {', '.save:focus-visible {', '.save:disabled {', 'min-height: 48px;', 'border: 1px solid #5B6475;']) expect(css, s).toContain(s);
    // Selected, an outlined button's own edge turns the accent: no grey left outside it.
    expect(css).toMatch(/\.cancel\[aria-pressed="true"\][^}]*border-color: #0B2E9E;\s*box-shadow: inset/);
    const svg = await readFile(join(work, 'final', 'save.svg'), 'utf-8');
    expect(svg).toMatch(/width="160" height="64"/);
    expect(svg).not.toMatch(/<image|<text/);
    const nine = await final(work, 'card@2x.9.png');
    expect([nine.width, nine.height]).toEqual([402, 282]);

    const project = join(dir, 'site');
    await mkdir(join(project, 'public'), { recursive: true });
    const copied = await copyWorkToProject({ id: 'gimp_calm', kind: 'gimp', title: 'Calm', absoluteFolder: work }, project);
    expect(copied.ok).toBe(true);
    const there = await readdir(copied.absPath!);
    for (const f of ['save-hover@2x.png', 'card@3x.9.png', 'card-borders.json', 'calm-design.css', 'calm-design.json', 'save-blank.svg']) expect(there, f).toContain(f);
    // Finals that are none of the set's pieces do not drag its design along.
    expect(await designFilesFor(work, ['final/other.png'])).toEqual([]);
  }, 240_000);

  it('pixel art goes up in whole pixels, and what cannot work is refused with nothing saved', async () => {
    const work = await agree('Pix', 'pix');
    // Words are judged at the size they are used: 15 px tall at 3x is 5 px, so pale on mid is too faint.
    const faint = await run('Pix', `f = ava_image("faint", 240, 120)
ava_fill(ava_layer(f, "Face"), dict(rect=(24, 24, 192, 72)), "#4F8F8F")
ava_text(f, "Go", font="Sans-serif Bold", size=36, colour="#FFFFFF", x=90, y=36, name="Word")
ava_ui_set("faint", [dict(name="faint", label="Word", states=("normal", "hover"))], use="website", on="#FFFFFF", final=False)`);
    expect(faint.output).toMatch(/label is hard to read when normal: contrast 3\.\d to 1, and it needs 4\.5/);
    const ok = await run('Pix', `p = ava_image("coin", 16, 16)
ava_pixel_art(p, palette=["#F4C430", "#8A5418"])
ava_fill(ava_layer(p, "Coin"), dict(rect=(2, 2, 12, 12)), "#F4C430")
ava_fill(ava_layer(p, "Mark"), dict(rect=(7, 5, 2, 6)), "#8A5418")
ava_ui_set("pix", [dict(name="coin")], scales=(1, 2, 3))`);
    expect(ok.success, ok.output).toBe(true);
    expect(ok.output).not.toContain('look soft');
    const [one, three] = [await final(work, 'coin.png'), await final(work, 'coin@3x.png')];
    expect([one.width, three.width]).toEqual([16, 48]);
    for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) if (String(px(three, x, y)) !== String(px(one, Math.floor(x / 3), Math.floor(y / 3)))) throw new Error(`pixel ${x},${y} was blurred`);
    const before = (await readImageFinals('pix')).length;
    const box = `q = ava_image("box", 90, 90)\nava_fill(ava_layer(q, "Box"), dict(rect=(9, 9, 72, 72)), "#335577")\n`;
    const said = await run('Pix', `${box}import re
for call in (dict(pieces=[dict(name="a", image="box"), dict(name="A", image="box")]), dict(pieces=[dict(name="a", image="nope")]), dict(pieces=[dict(name="a", image="box", colour=1)]),
             dict(pieces=[dict(name="a", image="box")], use="toaster"), dict(pieces=[]), dict(pieces=[dict(name="a", image="box"), dict(name="coin")])):
    try:
        ava_ui_set("bad", **call); print("WENT THROUGH", call)
    except ValueError as e:
        print("NO:", e)
try:
    ava_ui_set("bad", [dict(name="a", image="box")], use="website", drawn_at=3, tokens=dict(x="red; } body { display: none"))
except ValueError as e:
    print("NO:", e)
ava_show(q)`);
    expect(said.output).not.toContain('WENT THROUGH');
    for (const m of ['Two pieces are called', 'there is no image called "nope"', "takes no ['colour']", 'use is "game", "app" or "website"', 'Give the pieces', 'say drawn_at', 'not a plain CSS value']) expect(said.output).toContain(m);
    expect((await readImageFinals('pix')).length).toBe(before);
  }, 240_000);
});
