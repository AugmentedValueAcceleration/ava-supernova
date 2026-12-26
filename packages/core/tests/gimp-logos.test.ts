/**
 * Logos in the GIMP room (plan 2026-12-25-gimp-then-blender, part 4): one idea is
 * one call, the finished set is one call, and a logo with something wrong is not
 * finished. In real GIMP, in a scratch folder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DesignBuildImageTool, DesignProposeImageBriefTool, IMAGE_BRIEF_FIELDS, agreeImageBrief, readImageFinals } from '../src/tools/gimp/build-image.js';
import { decodeImage } from '../src/creative/image-local.js';
import { groupFinals } from '../src/creative/icon-sizes.js';
import { OUR_FONTS, ourFontName } from '../src/tools/gimp/our-fonts.js';
import { findGimp } from '../src/tools/gimp/find-gimp.js';

const INK = [47, 93, 80], CREAM = [244, 233, 216];
const LOOK = 'font="Bitter SemiBold", colour="#2F5D50", paper="#F4E9D8"';

describe.skipIf(!(await findGimp()))('a logo in GIMP', () => {
  let dir: string, work: string;
  const run = (script: string) => new DesignBuildImageTool().execute({ name: 'Fern', script }, { cwd: '.' });
  const raw = async (f: string) => {
    const img = (await decodeImage(await readFile(f)))!;
    return { w: img.width, h: img.height, at: (x: number, y: number) => { const i = (Math.round(y) * img.width + Math.round(x)) * 4; return [...img.data.subarray(i, i + 4)]; } };
  };
  const final = (f: string) => raw(join(work, 'final', f));
  const near = (got: number[], want: number[]) => expect(got.slice(0, 3).every((v, i) => Math.abs(v - want[i]) < 6), `${got} is not ${want}`).toBe(true);

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-gimp-logos-'));
    process.env.AVA_CREATIVE_DIR = dir;
    work = join(dir, 'gimp', 'fern');
    const sizes = 'SVG and PNG, 1024 px on the long side, transparent; favicon 512, 192, 180, 48, 32 and 16 px PNG and ICO';
    const res = await new DesignProposeImageBriefTool().execute({ name: 'Fern', ...Object.fromEntries(IMAGE_BRIEF_FIELDS.map(([k]) => [k, k === 'sizes' ? sizes : `the ${k}`])), reasoning: 'because' }, { cwd: '.' });
    expect(res.success, res.output).toBe(true);
    await agreeImageBrief('fern');
  }, 60_000);
  afterAll(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

  it('lays out four different ideas in one run, all shapes and real text, with nothing to fix', async () => {
    const res = await run(`
a = ava_image("Idea A", 1600, 1200)
ava_mark(a, [dict(kind="cut", shape=dict(kind="disc", r=10), hole=dict(kind="mirror", of=dict(kind="leaf", width=4, height=10, x=8, rotate=20)))], "#2F5D50")
ava_logo(a, "Fernhollow", line="Coffee roastery", ${LOOK})
b = ava_image("Idea B", 700, 900)
ava_stem(b, "M 300 800 C 320 560, 340 420, 400 280 C 460 140, 640 140, 640 280 C 640 380, 520 380, 520 300", width=(46, 8), fill="#2F5D50", name="Stem")
ava_leaf(b, base=(320, 660), tip=(180, 580), width=56, fill="#2F5D50", name="Leaf")
ava_logo(b, "FERNHOLLOW", line="COFFEE ROASTERY", form="badge", ${LOOK})
ava_logo("Idea C", "Fernhollow", line="Coffee roastery", form="block", mark="Idea B", ${LOOK})
ava_logo("Idea D", "Fernhollow", form="stacked", mark="Idea A", ${LOOK})
ava_logo("Idea D", "Fernhollow", form="stacked", ${LOOK})
for n in ("Idea A", "Idea B", "Idea C", "Idea D"):
    i = ava_image(n); print(n, [(l.get_name(), l.is_text_layer()) for l in i.get_layers()])`);
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain("Idea A [('Line', True), ('Name', True), ('Mark', False)]");
    expect(res.output).toContain("Idea B [('Mark', False), ('Line', False), ('Name', False), ('Plate', False)]");
    expect(res.output).toContain("Idea D [('Name', True), ('Mark', False)]");   // laid out twice, still one of each
    expect(res.output).not.toContain('CHECK THESE');
    // The curl is too fine for a favicon and the disc is not: she hears it now, before they pick.
    expect(res.output.match(/"Idea-[BC]": this mark is too fine for a 16px favicon/g)).toHaveLength(2);
    const c = await raw(join(work, 'Idea-C.png'));
    near(c.at(800, 150), INK);   // the block, with its mark and words turned pale
    expect(c.at(5, 5)[3]).toBe(0);
  }, 180_000);

  it('makes every file from the badge they picked: shapes only, the right colours, one ink cut out', async () => {
    const res = await run(`
s = ava_image("test-small", 400, 400)
ava_mark(s, dict(kind="leaf", width=11, height=20, rotate=30), "#2F5D50")
ava_logo("Idea C", "Fernhollow", line="Coffee roastery", form="block", ${LOOK})
ava_logo_set("Idea C", "Fernhollow", small="test-small", size=1024)`);
    expect(res.success, res.output).toBe(true);
    const finals = await readImageFinals('fern');
    const want = ['logo', 'side', 'stacked', 'mark', 'name'].flatMap((p) => ['on-light', 'on-dark', ...(p === 'logo' || p === 'mark' ? ['black', 'white'] : [])].flatMap((l) => ['png', 'svg'].map((t) => `final/fernhollow-${p}-${l}.${t}`)))
      .concat([512, 192, 180, 48, 32, 16].map((n) => `final/fernhollow-favicon-${n}.png`), 'final/fernhollow-favicon.ico');
    expect(finals.sort()).toEqual(want.sort());
    expect(res.output).toContain('final/fernhollow: the logo set, 28 files, all right.');
    expect(res.output).not.toContain('MISSES');
    expect(res.output).not.toContain('mush');
    expect(res.output).toContain('"fernhollow" is finished: 35 files');
    // Thirty-five files are six things to look at.
    expect(groupFinals(finals.map((file) => ({ file }))).map((t) => t.files.length).sort((a, b) => a - b)).toEqual([4, 4, 4, 7, 8, 8]);

    for (const f of want.filter((x) => x.endsWith('.svg'))) {
      const svg = await readFile(join(work, f), 'utf-8');
      expect(svg.includes('<image') || svg.includes('<text'), f).toBe(false);
      expect(svg).toContain('<title>Fernhollow</title>');
    }
    const light = await final('fernhollow-logo-on-light.png'), dark = await final('fernhollow-logo-on-dark.png');
    expect([light.w, light.h]).toEqual([1024, 1024]);
    near(light.at(512, 80), INK);
    near(dark.at(512, 80), CREAM);
    // In one ink the pale fern and words are holes in the block, not lost in it.
    const black = await final('fernhollow-logo-black.png');
    let solid = 0, holes = 0;
    for (let y = 60; y < 964; y += 6) for (let x = 60; x < 964; x += 6) {
      const [r, g, b, a] = black.at(x, y);
      if (a > 250) { solid++; expect(r + g + b).toBeLessThan(6); } else if (a < 5) holes++;
      const l = light.at(x, y);
      if (l[3] === 255 && Math.abs(l[0] - CREAM[0]) < 3) expect(a, `${x},${y}`).toBeLessThan(5);
    }
    expect(solid).toBeGreaterThan(15000);
    expect(holes).toBeGreaterThan(400);
    // The favicon: the full mark when large, the simple one at 32 and under.
    const f32 = await final('fernhollow-favicon-32.png');
    near(f32.at(16, 16), CREAM);
    near(f32.at(3, 16), INK);
    expect(f32.at(0, 0)[3]).toBeLessThan(40);
    expect((await readFile(join(work, 'final', 'fernhollow-favicon.ico'))).readUInt16LE(4)).toBe(7);
    // On the stage: one sheet of the lot, not thirty-five pictures.
    const stage = await raw(join(work, 'preview.png'));
    expect(stage.w / stage.h).toBeLessThan(1.8);
    expect(res.output).toContain('You are looking at, in order: fernhollow: the whole set on one sheet');
  }, 180_000);

  it('will not finish a logo with something wrong, and names each thing', async () => {
    const before = await readImageFinals('fern');
    const res = await run(`
i = ava_image("Idea A")
ava_text(i, "Fernhollow", font="Bitter SemiBold", size=60, colour="#2F5D50", x=20, y=20, name="Old name")
ava_shape(i, dict(rect=(480, 520, 300, 40)), fill="#2F5D50", name="Twig")
ava_move(ava_find(i, "Twig"), into="Mark")
ava_logo_set(i, "broken")`);
    expect(res.success).toBe(false);
    expect(res.output).toContain('The same words are there 2 times');
    expect(res.output).toContain('"Old name" is not part of the logo: a stray layer');
    expect(res.output).toContain('The mark runs into the words: "Twig" touches "Name"');
    expect(await readImageFinals('fern')).toEqual(before);
  }, 120_000);

  it('says so while it is still being drawn: a small mark, a lost colour, pixels', async () => {
    const res = await run(`
i = ava_image("By hand", 1000, 1000)
ava_group(i, "Plate", [ava_shape(i, dict(ellipse=(50, 50, 900, 900)), fill="#2F5D50", name="Disc")])
ava_group(i, "Mark", [ava_shape(i, dict(ellipse=(420, 420, 160, 160)), fill="#2F5D50", name="Dot")])
ava_text(i, "FERN", font="Bitter SemiBold", size=90, colour="#F4E9D8", x=380, y=700, name="Name")
p = ava_image("Painted", 400, 400)
ava_fill(ava_layer(p, "Mark"), dict(ellipse=(50, 50, 300, 300)), "#2F5D50")
try:
    ava_logo(p, "Fern", colour="#2F5D50")
except ValueError as e:
    print("PIXELS", e)`);
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('The mark is only 18% of the badge round it');
    expect(res.output).toContain('"Dot" (#2F5D50) is lost on a light background: it sits on #2F5D50');
    expect(res.output).toMatch(/PIXELS A logo is all shapes.*"Mark" is made of pixels/);
  }, 120_000);

  it('finishes one laid out by hand, and a name on its own', async () => {
    const res = await run(`
i = ava_image("By hand")
ava_remove(ava_find(i, "Mark"))
ava_group(i, "Mark", [ava_shape(i, dict(ellipse=(300, 220, 400, 400)), fill="#F4E9D8", name="Dot")])
ava_logo_set(i, "byhand", colour="#2F5D50", paper="#F4E9D8", size=400, only=("logo", "side", "mark"))
w = ava_logo("Word", "Fern", form="name", ${LOOK})
ava_logo_set(w, "word", size=400, only="logo")`);
    expect(res.success, res.output).toBe(true);
    const side = await final('byhand-side-on-light.png');
    near(side.at(60, side.h / 2), INK);   // off its disc, the pale dot is dark again
    expect((await readImageFinals('fern')).filter((f) => f.startsWith('final/byhand')).length).toBe(20);
    expect((await readImageFinals('fern')).filter((f) => f.startsWith('final/word')).length).toBe(8);
  }, 180_000);

  it('a badge can be solid, then redrawn as a ring: the mark is always the colour that shows', async () => {
    const mark = (c: string) => `ava_mark(b, dict(kind="leaf", width=9, height=20), "${c}")`;
    const badge = (solid: string) => `ava_logo(b, "Fernhollow", line="Coffee Roastery", form="badge", solid=${solid}, font="Fraunces SemiBold", colour="#2F5D50", paper="#F4E9D8")`;
    const gone = 'ava_remove(ava_find(b, "Mark")); ava_remove(ava_find(b, "Plate"))';
    const shared = {};
    const step = (name: string | undefined, script: string) => new DesignBuildImageTool().execute({ ...(name ? { name } : {}), script }, { cwd: '.', sharedState: shared } as never);
    // Drawn in cream for a solid badge: it stays cream on it.
    const first = await step('Fern', `b = ava_image("Badge", 1600, 1200)\n${mark('#F4E9D8')}\n${badge('True')}`);
    expect(first.success, first.output).toBe(true);
    near((await raw(join(work, 'Badge.png'))).at(800, 600), CREAM);
    // Redrawn in ink for a ring, and the work's name left out: it is still the open one.
    const second = await step(undefined, `b = ava_image("Badge")\n${gone}\n${mark('#2F5D50')}\n${badge('False')}`);
    expect(second.success, second.output).toBe(true);
    expect(second.output).toContain('Done on "Fern"');
    expect(second.output).not.toContain('is lost on');
    near((await raw(join(work, 'Badge.png'))).at(800, 600), INK);
    const third = await step(undefined, `b = ava_image("Badge")\n${badge('True')}`);
    expect(third.success, third.output).toBe(true);
    near((await raw(join(work, 'Badge.png'))).at(800, 600), CREAM);
    expect((await new DesignBuildImageTool().execute({ script: 'x' }, { cwd: '.', sharedState: {} } as never)).output).toContain('Missing `name`');
  }, 120_000);

  it('letters round a badge are solid, whatever parts the font draws them in', async () => {
    const res = await run(`
bad, fixed, seen = [], 0, 0
pad = ava_image("test-letters", 64, 64)
g = ava_curved_text.__globals__
join = g["_joined"]
def ink(strokes, solid, down=0):
    """How much ink 40 lines across the letter meet: counting parts laid over each other once, or as GIMP fills them."""
    segs = []
    for pts, closed in strokes:
        tri = [pts[j:j + 6] for j in range(0, len(pts) - 5, 6)]
        for a, b in zip(tri, tri[1:] + tri[:1]):
            line = []
            for n in range(9):
                t = n / 8; u = 1 - t
                line.append([u*u*u*a[2+k] + 3*u*u*t*a[4+k] + 3*u*t*t*b[k] + t*t*t*b[2+k] for k in (0, 1)])
            segs += list(zip(line, line[1:]))
    total = 0
    for n in range(40):
        y = 103.37 + down + n * 27.31
        at = sorted((a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]), 1 if b[1] > a[1] else -1) for a, b in segs if (a[1] <= y) != (b[1] <= y))
        w = 0
        for k, (x, d) in enumerate(at[:-1]):
            w += d
            if (w if solid else (k + 1) % 2):
                total += at[k + 1][0] - x
    return total
names = [f for f in ava_fonts() if f]
for name in names[::max(1, len(names) // 25)] + ${JSON.stringify(OUR_FONTS.map((o) => ourFontName(o)))}:
    f, used = g["_font"](name)
    for ch in "Fernholwkt&R8":
        g["_joined"] = lambda s: s
        plain = g["_glyph"](pad, ch, f)
        g["_joined"] = join
        one = join(plain)
        seen += 1; fixed += one is not plain
        # A line can run exactly along an edge, so a fault has to show on the line beside it too.
        if all(abs(ink(one, False, d) - ink(plain, True, d)) > 0.004 * ink(plain, True, d) + 4 for d in (0, 1.3)): bad.append((used, ch))
print("LETTERS", seen, "fixed", fixed, "wrong", bad)
i = ava_image("Round", 1200, 1200)
ava_curved_text(i, "Fernhollow", (600, 600), 420, font="Fraunces SemiBold", size=170, colour="#2F5D50", name="Name")`);
    expect(res.success, res.output).toBe(true);
    expect(res.output).toMatch(/LETTERS \d+ fixed [1-9]\d* wrong \[\]/);
  }, 180_000);

  it('a cut may run right across a shape or off its edge, and only the shape shows', async () => {
    const INKS = '"#2F5D50"';
    const res = await run(`
t = ava_image("Tide", 240, 240)
ava_mark(t, [dict(kind="cut", shape=dict(kind="disc", r=10), hole=dict(kind="wave", width=28, amplitude=1.9, thickness=2.5, cycles=1, y=13.0))], ${INKS})
m = ava_image("Bite", 240, 240)
ava_mark(m, dict(kind="cut", shape=dict(kind="disc", r=10.6), hole=dict(kind="disc", r=6.8, x=16.0, y=8.0)), ${INKS})
r = ava_image("Ringed", 240, 240)
ava_mark(r, dict(kind="cut", shape=dict(kind="ring", r=10, thickness=3), hole=dict(kind="bar", x=0, y=10.5, width=24, height=3)), ${INKS})
s = ava_image("Several", 240, 240)
ava_mark(s, dict(kind="cut", shape=dict(kind="disc", r=10), hole=dict(kind="radial", count=3, of=dict(kind="bar", x=11, y=-2, width=2, height=9))), ${INKS})`);
    expect(res.success, res.output).toBe(true);
    // The mark is drawn at 0.8 of the image, 24 units across: 8 pixels a unit here.
    const at = async (f: string, spots: Array<[number, number, boolean]>) => {
      const img = await raw(join(work, f));
      for (const [x, y, ink] of spots) expect(img.at(120 + (x - 12) * 8, 120 + (y - 12) * 8)[3] > 128, `${f} at ${x},${y}`).toBe(ink);
    };
    await at('Tide.png', [[12, 5, true], [12, 20, true], [12, 13, false], [0.5, 13, false], [23.5, 13, false], [6, 6, true]]);
    await at('Bite.png', [[7, 15, true], [16, 8, false], [21, 5, false], [12, 20, true], [22.5, 4, false]]);
    await at('Ringed.png', [[12, 3.5, true], [12, 12, false], [3.5, 12, false], [20.5, 12, false], [12, 20.5, true], [0.5, 12, false]]);
    await at('Several.png', [[12, 12, true], [12, 4, false], [12, 0.5, false], [12, 20, true]]);
  }, 120_000);

  it('dark= given as one colour is understood', async () => {
    const res = await run(`
i = ava_image("Dark One", 600, 600)
ava_mark(i, dict(kind="disc", r=10), "#2F5D50")
ava_logo(i, "Fernhollow", ${LOOK})
ava_logo_set(i, "darkone", size=1024, only=("mark",), dark="#2F5D50")
ava_logo_set(i, "darktwo", size=1024, only=("mark",), dark="#FFFFFF")`);
    expect(res.success, res.output).toBe(true);
    near((await final('darkone-mark-on-dark.png')).at(512, 512), CREAM);
    near((await final('darktwo-mark-on-dark.png')).at(512, 512), [255, 255, 255]);
  }, 60_000);

  it('a cut that would take the whole shape is refused in plain words', async () => {
    const res = await run('ava_mark(ava_image("Gone", 200, 200), dict(kind="cut", shape=dict(kind="disc", r=5), hole=dict(kind="disc", r=8)))');
    expect(res.success).toBe(false);
    expect(res.output).toContain('it takes all of it away');
  }, 60_000);

  it('runs that failed on her words now work: from=, an image by name, one group on its own', async () => {
    const res = await run(`
a = ava_image("Idea Z", 300, 300)
g = ava_mark(a, [dict(kind="arc", r=9.6, thickness=2.4, from=200, to=332)], "#2F5D50")
ava_show("Idea Z", label="by name")
ava_show(g, label="the group")
print("KIDS", len(g.get_children()))`);
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('KIDS 1');
    const again = await run('t = ava_image("Tide")\nava_show("Idea Z")');
    expect(again.success, again.output).toBe(true);
    expect((await run('x = 1\nimport from=2')).output).toContain('SyntaxError');
  }, 120_000);
});
