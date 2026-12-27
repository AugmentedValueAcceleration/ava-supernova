/**
 * Controls and panels in real GIMP (plan 2026-12-25, part 6, step 1): states
 * that line up, and panels whose corners survive being stretched.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DesignBuildImageTool, DesignProposeImageBriefTool, IMAGE_BRIEF_FIELDS, agreeImageBrief, readImageFinals } from '../src/tools/gimp/build-image.js';
import { decodeImage, type RawImage } from '../src/creative/image-local.js';
import { groupFinals, sideFilesOf, uiControlsIn } from '../src/creative/icon-sizes.js';
import { copyWorkToProject } from '../src/creative/project-copy.js';
import { findGimp } from '../src/tools/gimp/find-gimp.js';

const STATES = ['normal', 'hover', 'pressed', 'disabled', 'focused', 'selected'];

describe('a control is one thing to look at', () => {
  const files = STATES.flatMap((s) => [`final/play-blank-${s}.png`, `final/play-${s}.png`]);
  it('its states are one tile, shown by the normal one', () => {
    const tiles = groupFinals([...files, 'final/panel.png'].map((file) => ({ file })));
    expect(tiles.map((t) => [t.item.file, t.files.length])).toEqual([['final/play-normal.png', 12], ['final/panel.png', 1]]);
    expect(uiControlsIn(files)).toEqual(['final/play']);
  });
  it('a lone file with a state word in its name stays itself', () => {
    expect(groupFinals(['final/flower-pressed.png', 'final/sky-normal.png'].map((file) => ({ file })))).toHaveLength(2);
  });
  it('the borders belong to every state', () => {
    expect(sideFilesOf('final/play-blank-hover.png')[1]).toBe('final/play-borders.json');
    expect(sideFilesOf('final/panel.9.png')[1]).toBe('final/panel-borders.json');
  });
});

describe.skipIf(!(await findGimp()))('controls and panels in GIMP', () => {
  let dir: string, work: string;
  const run = (script: string) => new DesignBuildImageTool().execute({ name: 'Ui Kit', script }, { cwd: '.' });
  const final = async (f: string) => decodeImage(await readFile(join(work, 'final', f)));
  const px = (img: RawImage, x: number, y: number) => [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];
  const face = 'dict(rect=(20, 16, 200, 68), radius=16)';
  const button = (name: string, colour = '#2F5D50') => `b = ava_image("${name}", 240, 100)
ava_fill(ava_layer(b, "Face"), ${face}, "${colour}")
ava_text(b, "Play", font="Sans-serif Bold", size=36, colour="#FFFFFF", x=80, y=28, name="Word")
`;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-gimp-ui-'));
    process.env.AVA_CREATIVE_DIR = dir;
    work = join(dir, 'gimp', 'ui-kit');
    await new DesignProposeImageBriefTool().execute({ name: 'Ui Kit', ...Object.fromEntries(IMAGE_BRIEF_FIELDS.map(([k]) => [k, k === 'sizes' ? '240×100 PNG, transparent' : `the ${k}`])), reasoning: 'because' }, { cwd: '.' });
    await agreeImageBrief('ui-kit');
  }, 60_000);
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

  it('makes every state from one drawing, lined up, with and without the words', async () => {
    const res = await run(`${button('play')}ava_ui_states(b, "play", label="Word", accent="#F97316", on="#F4F4F4", change=dict(pressed=dict(move=4)), stretch=True)`);
    expect(res.success, res.output).toBe(true);
    expect((await readImageFinals('ui-kit')).filter((f) => f.startsWith('final/play-'))).toHaveLength(12);
    expect(res.output).toContain('final/play: 12 state files, all right');
    expect(res.output).not.toContain('CHECK THESE');
    const img = Object.fromEntries(await Promise.all(STATES.flatMap((s) => [s, `blank-${s}`]).map(async (s) => [s, await final(`play-${s}.png`)]))) as Record<string, RawImage>;
    for (const [s, i] of Object.entries(img)) {
      expect([i.width, i.height], s).toEqual([240, 100]);
      expect(px(i, 1, 1)[3], `${s} corner`).toBe(0);
    }
    const light = (s: string) => px(img[s], 40, 50).slice(0, 3).reduce((a, b) => a + b, 0);
    expect(light('hover')).toBeGreaterThan(light('normal') + 20);
    expect(light('pressed')).toBeLessThan(light('normal') - 20);
    // The left edge is where it was in every state; pressed dropped by exactly 4.
    const top = (s: string) => Array.from({ length: 100 }, (_, y) => px(img[s], 120, y)[3] > 200).indexOf(true);
    expect(top('blank-hover')).toBe(top('blank-normal'));
    expect(top('blank-pressed')).toBe(top('blank-normal') + 4);
    // Switched off: faint and grey.
    const [r, g, b, a] = px(img.disabled, 40, 50);
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(20);
    expect(a).toBeLessThan(140);
    // The ring is outside the piece, the selected line inside it, both in the accent.
    const orange = ([R, G, B, A]: number[]) => R > 200 && G > 80 && G < 160 && B < 80 && A > 200;
    expect(Array.from({ length: 20 }, (_, x) => orange(px(img.focused, x, 50))).some(Boolean)).toBe(true);
    expect(orange(px(img.selected, 21, 50))).toBe(true);
    expect(px(img.selected, 17, 50)[3]).toBeLessThan(10);
    // The words are as bright pressed as they were, and gone from the blank one.
    const bright = (s: string) => { let n = 0; for (let i = 0; i < img[s].data.length; i += 4) if (img[s].data[i] > 245 && img[s].data[i + 1] > 245 && img[s].data[i + 3] > 245) n++; return n; };
    expect(Math.abs(bright('pressed') - bright('normal'))).toBeLessThan(20);
    expect(bright('normal')).toBeGreaterThan(300);
    expect(bright('blank-normal')).toBe(0);
    expect(res.metadata?.base64_image).toBeTruthy();
  }, 180_000);

  it('writes the borders the way each engine wants them, and they go to the project too', async () => {
    const j = JSON.parse(await readFile(join(work, 'final', 'play-borders.json'), 'utf-8'));
    const { left, top, right, bottom } = j.borders_px;
    expect(left).toBeGreaterThanOrEqual(36);   // 20 clear, then a corner of 16
    expect(left).toBeLessThan(60);
    expect(j.unity.spriteBorder_left_bottom_right_top).toEqual([left, bottom, right, top]);
    expect(j.unreal.margin.left).toBeCloseTo(left / 240, 4);
    expect(j.unreal.margin.top).toBeCloseTo(top / 100, 4);
    expect(j.unreal.texture.compressionSettings).toBe('UserInterface2D (RGBA)');
    expect(j.godot.NinePatchRect.patch_margin_bottom).toBe(bottom);
    expect(j.css['border-image-slice']).toBe(`${top} ${right} ${bottom} ${left} fill`);
    const project = await mkdtemp(join(tmpdir(), 'ava-ui-project-'));
    const copied = await copyWorkToProject({ id: 'gimp_ui-kit', kind: 'gimp', title: 'Ui Kit', absoluteFolder: work }, project);
    expect(copied.ok).toBe(true);
    expect(existsSync(join(copied.absPath!, 'play-borders.json'))).toBe(true);
    await rm(project, { recursive: true, force: true });
  }, 60_000);

  it('says what is wrong with a control: unreadable words, twins, colour alone, a jump', async () => {
    const res = await run(`${button('pale', '#D8E4DF')}ava_ui_states(b, "pale", label="Word", states=("normal", "hover"), change=dict(hover=dict(light=0, saturation=0)), final=False)
r = ava_image("red", 240, 100)
ava_fill(ava_layer(r, "Face"), ${face}, "#C83C3C")
g = ava_image("green", 240, 100)
ava_fill(ava_layer(g, "Face"), ${face}, "#3C643C")
ava_ui_states(r, "tab", states=("normal", "selected"), own=dict(selected="green"), final=False)
m = ava_image("moved", 240, 100)
ava_fill(ava_layer(m, "Face"), dict(rect=(24, 16, 200, 68), radius=16), "#F2B8B8")
ava_ui_states(r, "slot", states=("normal", "hover"), own=dict(hover=m), final=False)`);
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('pale: the label is hard to read when normal');
    expect(res.output).toContain('pale: "normal" and "hover" look the same');
    expect(res.output).toContain('tab: "selected" differs from "normal" only in colour');
    expect(res.output).toContain('slot: your own "hover" is not in the same place');
    expect(res.output).toContain('No label was named');
  }, 180_000);

  it('works to the edge, on pixel art, and on near-black and near-white', async () => {
    const res = await run(`e = ava_image("edge", 200, 60)
ava_fill(ava_layer(e, "Face"), dict(rect=(0, 0, 200, 60)), "#101014")
ava_ui_states(e, "edge", on="#F4F4F4")
w = ava_image("white", 240, 100)
ava_fill(ava_layer(w, "Face"), ${face}, "#FAFAFA")
ava_ui_states(w, "white")
p = ava_image("px", 32, 16)
ava_pixel_art(p)
ava_fill(ava_layer(p, "Face"), dict(rect=(4, 4, 24, 8)), "#3A6EA5")
ava_ui_states(p, "px", states=("focused",))`);
    expect(res.success, res.output).toBe(true);
    expect(res.output).not.toContain('look the same');
    // No room outside, so the ring goes inside, and the size never changes.
    const ring = await final('edge-focused.png');
    expect([ring.width, ring.height]).toEqual([200, 60]);
    expect(Array.from({ length: 12 }, (_, x) => px(ring, x, 30)[0] > 200).some(Boolean)).toBe(true);
    const pixel = await final('px-focused.png');
    for (let i = 3; i < pixel.data.length; i += 4) expect([0, 255]).toContain(pixel.data[i]);
  }, 180_000);

  it('styles that broke it: a pill grows one way, glass turns more solid, outlined words read, an accent never vanishes', async () => {
    const res = await run(`c = ava_image("pill", 240, 100)
ava_fill(ava_layer(c, "Face"), dict(rect=(20, 18, 200, 64), radius=32), "#43BF33")
ava_text(c, "Go!", font="Sans-serif Bold", size=40, colour="#FFFFFF", x=80, y=24, name="Word", outline="#123C16", outline_width=6.0)
ava_ui_states(c, "pill", label="Word", on="#123C16", accent="#43BF33", stretch=True)
g = ava_image("glass", 240, 100)
ava_layer(g, "Face", opacity=28)
ava_fill(ava_find(g, "Face"), ${face}, "#FFFFFF")
ava_ui_states(g, "glass", on="#101430")`);
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('gets wider but not taller, so keep it 100 px high');
    expect(res.output).toContain('is the same colour as the piece');
    expect(res.output).not.toMatch(/hard to read|look the same/);
    const j = JSON.parse(await readFile(join(work, 'final', 'pill-borders.json'), 'utf-8'));
    expect(j.stretches).toBe('width only');
    expect(j.borders_px.top + j.borders_px.bottom).toBe(98);
    const alpha = async (s: string) => px(await final(`glass-${s}.png`), 120, 50)[3];
    expect(await alpha('normal')).toBeLessThan(90);
    expect(await alpha('hover')).toBeGreaterThan((await alpha('normal')) + 20);
    // The ring goes round the glass itself, clear of its corners.
    expect(px(await final('glass-focused.png'), 1, 1)[3]).toBe(0);
    expect(Array.from({ length: 20 }, (_, x) => x)).toContain((await Promise.all([final('glass-focused.png')])).map((i) => Array.from({ length: 20 }, (_, x) => px(i, x, 50)[3] > 200).indexOf(true))[0]);
  }, 180_000);

  it('refuses what would be cut off or the wrong size, and saves nothing', async () => {
    const far = await run(`${button('far')}ava_ui_states(b, "far", change=dict(pressed=dict(move=40)))`);
    expect(far.success).toBe(false);
    expect(far.output).toContain('only 16px clear below');
    const odd = await run(`${button('odd')}ava_fill(ava_layer(ava_image("small", 100, 100), "Face"), ${face}, "#884422")
ava_ui_states(b, "odd", own=dict(hover="small"))`);
    expect(odd.success).toBe(false);
    expect(odd.output).toContain('States share one size');
    expect(existsSync(join(work, 'final', 'odd-normal.png'))).toBe(false);
    expect((await run(`${button('no')}ava_ui_states(b, "no", states=("sleeping",))`)).output).toContain('is not a state');
  }, 180_000);

  it('a panel keeps its corners, and Android gets its guide lines', async () => {
    const res = await run(`p = ava_image("panel", 200, 160)
ava_shape(p, dict(rect=(4, 4, 192, 152), radius=24), fill="#24433B", stroke="#F4E9D8", width=6, name="Frame")
print("GOT", ava_ui_panel(p, "panel", android=True))`);
    expect(res.success, res.output).toBe(true);
    expect(res.output).not.toContain('dragged out of shape');
    const j = JSON.parse(await readFile(join(work, 'final', 'panel-borders.json'), 'utf-8'));
    for (const v of Object.values(j.borders_px) as number[]) { expect(v).toBeGreaterThan(24); expect(v).toBeLessThan(40); }
    const nine = await final('panel.9.png');
    expect([nine.width, nine.height]).toEqual([202, 162]);
    const { left, top, right, bottom } = j.borders_px;
    for (let x = 0; x < 202; x++) expect(px(nine, x, 0), `top ${x}`).toEqual(x > left && x < 201 - right ? [0, 0, 0, 255] : [expect.any(Number), expect.any(Number), expect.any(Number), 0]);
    for (let y = 0; y < 162; y++) expect(px(nine, 0, y)[3], `left ${y}`).toBe(y > top && y < 161 - bottom ? 255 : 0);
    for (let x = 0; x < 202; x++) expect(px(nine, x, 161)[3]).toBe(0);
    expect(existsSync(join(work, 'exports', 'panel-stretched.png'))).toBe(true);
  }, 180_000);

  it('says where stretching would spoil it, or that there is nothing plain to stretch', async () => {
    const gem = `ava_fill(ava_layer(p, "Gem"), dict(ellipse=(90, 0, 20, 20)), "#E9C46A")`;
    const base = `p = ava_image("NAME", 200, 160)\nava_fill(ava_layer(p, "Frame"), dict(rect=(0, 0, 200, 160)), "#24433B")\n`;
    const res = await run(`${base.replace('NAME', 'gem')}${gem}\nava_ui_panel(p, "gem", borders=30, final=False)`);
    expect(res.success, res.output).toBe(true);
    expect(res.output).toMatch(/between x = \d+ and x = \d+ gets dragged out of shape when it is made wider/);
    const busy = await run(`${base.replace('NAME', 'busy')}for i in range(0, 200, 4):
    ava_fill(ava_find(p, "Frame"), dict(rect=(i, 0, 2, 160)), "#F4E9D8")
for i in range(0, 160, 4):
    ava_fill(ava_find(p, "Frame"), dict(rect=(0, i, 200, 2)), "#8A5418")
ava_ui_panel(p, "busy")`);
    expect(busy.success).toBe(false);
    expect(busy.output).toContain('nothing in the middle is the same side to side or up and down');
    expect((await run(`${base.replace('NAME', 'thin')}ava_ui_panel(p, "thin", borders=(100, 10, 100, 10))`)).output).toContain('leave no middle to stretch');
  }, 180_000);
});
