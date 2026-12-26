/**
 * Screens laid out from a finished set (plan 2026-12-25, part 6, step 3): pieces go
 * where their visible edge should be, words stay live, moving never leaves a copy,
 * and what is wrong with the screen is said. Then the set goes into a kit.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DesignBuildImageTool, DesignProposeImageBriefTool, IMAGE_BRIEF_FIELDS, agreeImageBrief, readUiSets } from '../src/tools/gimp/build-image.js';
import { DesignSaveToKitTool } from '../src/tools/design-studio-tools.js';
import { brandKitsForApps, createBrandKit, kitPieceDefs, readBrandKit } from '../src/brand/brand-kits.js';
import { decodeImage } from '../src/creative/image-local.js';
import { getDesignStudioPrefix } from '../src/agent/system-prompt.js';
import { findGimp } from '../src/tools/gimp/find-gimp.js';

describe('where UI lives', () => {
  it('app and website kits have a piece for controls, as games have frames', () => {
    for (const [kind, id] of [['app', 'ui_style'], ['website', 'ui_style'], ['game', 'ui_frames']] as const) expect(kitPieceDefs(kind).map((d) => d.id)).toContain(id);
  });
  it('only the GIMP room carries the UI craft', () => {
    expect(getDesignStudioPrefix('hi', undefined, 'gimp')).toContain('## Buttons, panels and screens in GIMP');
    expect(getDesignStudioPrefix('hi', undefined, 'voice')).not.toContain('## Buttons, panels and screens in GIMP');
  });
});

describe.skipIf(!(await findGimp()))('screens in GIMP', () => {
  let dir: string, work: string;
  const run = (script: string) => new DesignBuildImageTool().execute({ name: 'Calm', script, timeout_seconds: 400 }, { cwd: '.' });
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-gimp-screen-'));
    process.env.AVA_CREATIVE_DIR = dir; process.env.AVA_BRAND_KITS_DIR = join(dir, 'kits');
    work = join(dir, 'gimp', 'calm');
    await new DesignProposeImageBriefTool().execute({ name: 'Calm', ...Object.fromEntries(IMAGE_BRIEF_FIELDS.map(([k]) => [k, k === 'sizes' ? '393×852 PNG' : `the ${k}`])), reasoning: 'b' }, { cwd: '.' });
    await agreeImageBrief('calm');
    const set = await run(`b = ava_image("save", 480, 192)
ava_shape(b, dict(rect=(24, 24, 432, 144), radius=30), fill="#1D4ED8", name="Face")
ava_text(b, "Save", font="Sans-serif", size=54, colour="#FFFFFF", x=170, y=60, name="Word")
ava_ui_set("calm", [dict(name="save", image="save", label="Word", states=("normal", "disabled"), stretch=True)], use="app", on="#F7F8FB", accent="#0B2E9E")`);
    expect(set.success, set.output).toBe(true);
  }, 240_000);
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; delete process.env.AVA_BRAND_KITS_DIR; await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

  it('a piece lands on its visible edge, stretched, with live words, and moving it leaves no copy', async () => {
    const first = await run(`s = ava_ui_screen("home", "phone", on="#F7F8FB")
ava_ui_put(s, "save", 20, 100, w=300, words="Start now", called="go")
ava_ui_words(s, "Good morning", 20, 70, size=24, called="hello")
ava_final(s, "home.png")`);
    expect(first.success, first.output).toBe(true);
    expect(first.output).not.toContain('CHECK THESE:\n- home:');
    expect(first.output).toContain('final/home.png: right');
    expect(first.output).toContain('may cover in pink');
    const again = await run(`s = ava_ui_screen("home", "phone")
print("AT", ava_ui_put(s, "save", 20, 700, w=300, words="Start now", called="go"))
print("LAYERS", [l.get_name() for l in s.get_layers()], [l.is_text_layer() for l in s.get_layers()][:2])
ava_final(s, "home.png")`);
    expect(again.output).toContain('AT (20, 700, 300, 48)');
    expect(again.output).toContain("LAYERS ['hello', 'go-words'".replace('go-words', 'go words'));
    expect(again.output.match(/LAYERS \[(.*?)\]/)![1].split(', ')).toHaveLength(4);
    const img = await decodeImage(await readFile(join(work, 'final', 'home.png')));
    expect([img.width, img.height]).toEqual([786, 1704]);
    const at = (x: number, y: number) => [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 3)];
    const blue = [0x1d, 0x4e, 0xd8], page = [0xf7, 0xf8, 0xfb];
    expect(at(42, 1448)).toEqual(blue);      // just inside the left edge at x = 20
    expect(at(36, 1448)).toEqual(page);
    expect(at(637, 1448)).toEqual(blue);     // and the right edge at 320
    expect(at(644, 1448)).toEqual(page);
    expect(at(60, 224)).toEqual(page);       // nothing left where it was
  }, 240_000);

  it('says what is wrong: under the bars, off the edge, on top of each other, unreadable, covered, made up', async () => {
    const res = await run(`s = ava_ui_screen("bad", "phone", on="#FFFFFF")
ava_ui_put(s, "save", 20, 10, called="under the clock")
ava_ui_put(s, "save", 330, 200, called="off")
ava_ui_put(s, "save", 20, 300, called="one"); ava_ui_put(s, "save", 60, 320, called="two")
ava_ui_words(s, "Pale", 20, 450, colour="#D8D8D8")
ava_ui_words(s, "Hidden", 40, 520); ava_ui_put(s, "save", 20, 510, called="lid")
ava_ui_words(s, "Tiny", 20, 600, size=9)`);
    expect(res.success, res.output).toBe(true);
    for (const m of [/"under-the-clock" sits where the phone puts its own bars/, /"off" runs off the edge/, /"one" and "two" lie on top of each other/, /"Pale" is hard to read/, /"Hidden" cannot be seen/, /"Tiny" is 9 px/]) expect(res.output).toMatch(m);
    expect((await run('s = ava_ui_screen("bad", "phone")\nava_ui_words(s, "Lorem ipsum dolor sit amet", 20, 450, called="Pale")')).output).toContain('is lorem ipsum');
    const no = await run('s = ava_ui_screen("bad", "phone")\nava_ui_put(s, "nope", 0, 0)');
    expect(no.success).toBe(false);
    expect(no.output).toContain('The set has: save');
  }, 240_000);

  it('the set goes into a kit in one call, and its design file is not shown as a picture', async () => {
    expect(Object.keys(await readUiSets('calm'))).toEqual(['calm']);
    const kit = await createBrandKit({ name: 'Calm', kind: 'app' } as never);
    const save = (more: object) => new DesignSaveToKitTool().execute({ kit_id: kit!.id, tool: 'gimp', work: 'Calm', ...more }, { cwd: '.' });
    expect((await save({ ui_set: 'other' })).output).toContain('It has: calm');
    const res = await save({ ui_set: 'calm' });
    expect(res.success, res.output).toBe(true);
    const piece = (await readBrandKit(kit!.id))!.pieces!.ui_style;
    expect(piece).toMatchObject({ state: 'agreed', files: ['pieces/ui_style/calm-design.json', 'pieces/ui_style/calm-design.css', 'pieces/ui_style/calm-set.png'] });
    const shown = (await brandKitsForApps()).kits.find((k) => k.id === kit!.id)!;
    expect(Object.keys(shown.fileMap!)).toEqual(['pieces/ui_style/calm-set.png']);
  });

  it('measures contrast as people see it, and words on a piece keep its lettering (real Ava, 26 Dec 2026)', async () => {
    const res = await run(`b = ava_image("play", 480, 192)
ava_shape(b, dict(points=[(24, 24), (456, 24), (456, 168), (24, 168)]), fill="#3A322C", name="Face")
ava_text(b, "PLAY", font="Sans-serif Bold", size=54, colour="#F0E3CC", x=170, y=60, spacing=9, name="Word")
made = ava_ui_set("iron", [dict(name="play", image="play", label="Word", states=("normal",))], use="game", on="#120F0D")
ava_show(made)
s = ava_ui_screen("menu", (1920, 1080), on="#120F0D")
ava_ui_words(s, "The long ashfall", 164, 300, size=28, colour="#8A7A5C", called="kicker")
ava_ui_words(s, "Dim", 164, 500, size=28, colour="#4A4234", called="dim")
ava_ui_put(s, "play", 160, 600, words="New game", called="new")
ava_ui_put(s, "play", 160, 750, words="Quit", caps=False, called="quit")
glow = ava_layer(s, "Glow")
ava_fill(glow, dict(ellipse=(900, 800, 200, 100)), "#FF6A1F")
ava_filter(glow, "gauss", radius=14)
ava_filter(glow, "dropshadow", radius=8, opacity=28)
word = lambda n: next(l for l in s.get_layers() if l.get_name() == n + " words")
print("SAYS", word("new").get_text(), word("quit").get_text(), round(word("new").get_letter_spacing() / word("new").get_font_size()[0], 3))
print("GLOW", [f.get_name() for f in glow.get_filters()])
for i in range(4): ava_show(s, label=f"look {i}")`);
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('SAYS NEW GAME Quit 0.167');
    expect(res.output).toMatch(/GLOW \[.*Shadow/);
    expect(res.output).not.toContain('"kicker" is hard to read');       // 4.6 to 1; it was called 1.5
    expect(res.output).toMatch(/"dim" is hard to read: contrast 1\.9 to 1, and it needs 3/);
    expect(res.output).toContain('menu: the whole screen, with the edges');   // never dropped by the limit
    expect(res.output).not.toContain('"menu: the whole screen');
  }, 240_000);
});
