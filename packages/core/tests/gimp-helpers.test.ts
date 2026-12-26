/**
 * GIMP room, stage 1 part 1 (25 Dec 2026): fewer failed runs. Each case here is
 * a run Ava really lost on her first full logo and icon, or the helper that now
 * does that job for her.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DesignBuildImageTool, DesignProposeImageBriefTool, agreeImageBrief, gimpApiHint, IMAGE_BRIEF_FIELDS } from '../src/tools/gimp/build-image.js';
import { gimpHelpers, lookupGimpHelper, HELPER_EXAMPLES } from '../src/tools/gimp/helper-docs.js';
import { GIMP_RUNNER_PY } from '../src/tools/gimp/runner-py.js';
import { DesignApiLookupTool } from '../src/tools/design-docs.js';
import { findGimp } from '../src/tools/gimp/find-gimp.js';

const BRIEF = Object.fromEntries(IMAGE_BRIEF_FIELDS.map(([k]) => [k, k === 'sizes' ? '512×512 PNG' : `the ${k}`]));
const agreed = async (name: string, slug: string) => {
  await new DesignProposeImageBriefTool().execute({ name, ...BRIEF, reasoning: 'because' });
  await agreeImageBrief(slug);
};

describe('looking up our own helpers', () => {
  it('every helper has its words and an example', () => {
    const all = gimpHelpers();
    expect(all.length).toBeGreaterThan(35);
    expect(all.map((h) => h.name).sort()).toEqual(Object.keys(HELPER_EXAMPLES).sort());
    for (const h of all) expect(h.about.length, h.name).toBeGreaterThan(10);
  });
  it('no two parts of the runner use one name: the later would quietly replace the earlier', () => {
    const names = [...GIMP_RUNNER_PY.matchAll(/^def (\w+)\(/gm)].map((m) => m[1]);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });
  it('answers for a helper without opening GIMP', async () => {
    const t0 = Date.now();
    const res = await new DesignApiLookupTool().execute({ tool: 'gimp', query: 'ava_shape' }, { cwd: '.' });
    expect(res.success).toBe(true);
    expect(res.output).toContain('ava_shape(image, shape');
    expect(res.output).toContain('Example:');
    expect(Date.now() - t0).toBeLessThan(1000);
  });
  it('lists them, finds near names, and leaves GIMP\'s own names to GIMP', () => {
    expect(lookupGimpHelper('ava')?.text).toContain('ava_curved_text(');
    expect(lookupGimpHelper('curved')?.text).toContain('ava_curved_text');
    expect(lookupGimpHelper('curved')?.exact).toBe(false);
    expect(lookupGimpHelper('ava_arc_words')?.text).toContain('no helper called');
    expect(lookupGimpHelper('gegl:dropshadow')).toBeNull();
  });
});

describe('a failed run says what to use instead', () => {
  it.each([
    ['ValueError: too many values to unpack (expected 2)', 'ava_curved_text'],
    ['IndexError: tuple index out of range', 'ava_stem'],
    ["NameError: name 'ava_arc_text' is not defined", 'design_api_lookup'],
    ["TypeError: ava_stem() got an unexpected keyword argument 'colour'", 'design_api_lookup'],
  ])('%s', (error, want) => { expect(gimpApiHint(error)).toContain(want); });
});

describe.skipIf(!(await findGimp()))('in real GIMP', () => {
  let dir: string;
  const run = (args: Record<string, unknown>) => new DesignBuildImageTool().execute(args, { cwd: '.' });
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-gimp-help-'));
    process.env.AVA_CREATIVE_DIR = dir;
    await agreed('Fern Logo', 'fern-logo');
  });
  afterAll(async () => {
    delete process.env.AVA_CREATIVE_DIR;
    await rm(dir, { recursive: true, force: true });
  });

  it('a test under its own name is sent to the work it belongs to', async () => {
    const res = await run({ name: 'test-frond', script: 'pass' });
    expect(res.output).toContain('run this again with name="Fern Logo"');
    expect((await run({ name: 'Another Thing', script: 'pass' })).output).toContain('Work with an agreed brief: "Fern Logo"');
  });

  it('a refused script is kept, and runs without being written again', async () => {
    const ctx = { cwd: '.', sharedState: {} } as never as Parameters<DesignBuildImageTool['execute']>[1];
    const tool = new DesignBuildImageTool();
    const no = await tool.execute({ name: 'Fern Logo Direction A', script: 'img = ava_image("Idea A", 64, 64)\nava_layer(img, "Base", fill="#112233")\nprint("kept one ran")' }, ctx);
    expect(no.output).toContain('KEPT');
    const yes = await tool.execute({ name: 'Fern Logo', use_kept_script: true }, ctx);
    expect(yes.success, yes.output).toBe(true);
    expect(yes.output).toContain('kept one ran');
    expect((await tool.execute({ name: 'Fern Logo', use_kept_script: true }, ctx)).output).toContain('Missing `script`');
  }, 120_000);

  it('the natural words work, and looking for a layer that is not there is not an error', async () => {
    const res = await run({ name: 'Fern Logo', script: `
img = ava_image("words", 200, 100)
l = ava_layer(img, "Base", fill="#112233")
s = ava_shape(img, dict(rect=(50, 20, 40, 30)), fill="#ffffff", name="Box")
t = ava_text(img, "Hi", size=20, x=5, y=6)
print("box", s.left, s.top, s.width, s.height, s.name, "text", t.left, t.top, "image", img.width, img.height, len(img.layers))
l.name = "Ground"; l.opacity = 50
print("now", l.get_name(), l.get_opacity())
old = ava_find(img, "Old")
if old: ava_remove(old)
ava_remove(ava_find(img, "Older"))
print("none", old)` });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toMatch(/box 50 20 4\d 3\d Box text 5 6 image 200 100 3/);
    expect(res.output).toContain('now Ground 50.0');
    expect(res.output).toContain('none None');
    const bad = await run({ name: 'Fern Logo', script: 'img = ava_image("words")\nx = ava_find(img, "Missing")\nx.set_visible(False)' });
    expect(bad.output).toContain('No layer called "Missing"');
  }, 120_000);

  it('every example runs as written', async () => {
    const res = await run({ name: 'Fern Logo', script: Object.values(HELPER_EXAMPLES).join('\n') });
    expect(res.success, res.output).toBe(true);
  }, 180_000);

  it('an SVG path works however it is written, and so do pairs of points', async () => {
    const res = await run({ name: 'Fern Logo', script: `
img = ava_image("paths", 200, 200)
D = "M 20 20 C 60 10, 90 40, 90 90 L 20 90 Z"
for i, s in enumerate((D, dict(svg=D), dict(d=D), dict(path=D), '<path fill="red" d="' + D + '"/>', "m20,20 h70 v70 h-70z", [(20, 20), (90, 20), (90, 90)], [20, 20, 90, 20, 90, 90], [dict(rect=(20, 20, 10, 10)), dict(rect=(50, 20, 10, 10))])):
    lay = ava_shape(img, s, fill="#ff0000", name=f"S{i}")
    print(i, lay.is_vector_layer())
    ava_remove(lay)
p = ava_layer(img, "Paint")
ava_fill(p, D, "#00ff00")
print("filled", ava_pixel(img, 50, 60))
ava_shape(img, dict(rect=(150, 150, 20, 20)), fill="#0000ff", name="M1")
ava_fill(p, "M1", "#0000ff")
try:
    ava_shape(img, "Paint", fill="#ff0000")
except ValueError as e:
    print("refused", e)` });
    expect(res.success, res.output).toBe(true);
    for (let i = 0; i < 9; i++) expect(res.output).toContain(`${i} True`);
    expect(res.output).toContain('filled #00FF00');
    expect(res.output).toContain('refused "Paint" is a layer');
  }, 120_000);

  it('text goes round a badge, centred, inside its band, and stays a shape in the SVG', async () => {
    const res = await run({ name: 'Fern Logo', script: `
img = ava_image("ring", 1000, 1000)
ava_layer(img, "Back", fill="#000000")
ava_curved_text(img, "FERNHOLLOW", (500, 500), 400, size=90, colour="#ffffff", spacing=10, name="Top")
ava_curved_text(img, "COFFEE ROASTERY", (500, 500), 400, size=60, colour="#ff0000", side="bottom", spacing=8, name="Under")
def box(n):
    l = ava_find(img, n)
    img.select_item(Gimp.ChannelOps.REPLACE, l)
    b = Gimp.Selection.bounds(img)
    Gimp.Selection.none(img)
    return b[2:6]
t, u = box("Top"), box("Under")
print("centred", abs((t[0] + t[2]) / 2 - 500) < 12, abs((u[0] + u[2]) / 2 - 500) < 12)
print("band", 55 <= t[1] <= 80, 920 <= u[3] <= 945, t[3] < 500, u[1] > 500)
ava_curved_text(img, "A VERY LONG NAME FOR A SMALL RING", (500, 500), 200, size=60, fit=180, name="Fit")
ava_export(img, "ring.svg")
for call in ('ava_curved_text(img, "TOO MUCH TEXT FOR THIS TINY RING", (500, 500), 60, size=90)', 'ava_curved_text(img, "X", (5, 5), 60, side="left")'):
    try:
        exec(call); print("NO ERROR")
    except ValueError as e:
        print("refused", e)` });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('centred True True');
    expect(res.output).toContain('band True True True True');
    expect(res.output).toContain('to fit 180');
    expect(res.output).toMatch(/refused .*Use size=\d+ or less/);
    expect(res.output).toContain("refused side is 'top' or 'bottom'");
    expect(res.output).not.toContain('NO ERROR');
    const svg = await readFile(join(dir, 'gimp', 'fern-logo', 'exports', 'ring.svg'), 'utf-8');
    expect((svg.match(/<path/g) ?? []).length).toBeGreaterThanOrEqual(3);
    const record = await readFile(join(dir, 'gimp', 'fern-logo', 'making.jsonl'), 'utf-8').catch(() => '');
    if (record) expect(record).toContain('Sans-serif Bold');
  }, 120_000);

  it('stems taper, curl and point; leaves join two points; nothing is left behind', async () => {
    const res = await run({ name: 'Fern Logo', script: `
img = ava_image("fern", 600, 600)
ava_layer(img, "Back", fill="#000000")
ava_stem(img, [(300, 560), (280, 400), (330, 260), (430, 200), (480, 270), (430, 330), (385, 290)], width=(40, 6), fill="#ffffff", name="Stem")
print("thick then thin", ava_pixel(img, 316, 552), ava_pixel(img, 300, 100))
ava_leaf(img, (290, 420), (170, 340), width=50, bend=12, fill="#00ff00", name="Leaf")
print("leaf", ava_pixel(img, 230, 380))
ava_stem(img, "M 60 60 L 200 60", width=20, ends="flat", fill="#ff0000", name="Flat")
print("flat", ava_pixel(img, 55, 60), ava_pixel(img, 100, 60))
ava_stem(img, "M 100 500 C 100 460, 104 460, 104 500", width=60, fill="#0000ff", name="Tight")
print("paths", len(img.get_paths()))
ava_final(img, "fern.svg")` });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('thick then thin #FFFFFF #000000');
    expect(res.output).toContain('leaf #00FF00');
    expect(res.output).toContain('flat #000000 #FF0000');
    expect(res.output).toContain('"Tight": a bend is tighter');
    expect(res.output).not.toContain('"Stem": a bend is tighter');
  }, 120_000);

  it('a font family with no weight is drawn in its regular one, and says so', async () => {
    const res = await run({ name: 'Fern Logo', script: `
img = ava_image("font", 300, 100)
fam = next((n[:-8] for n in ava_fonts(" Regular") if n.endswith(" Regular") and Gimp.Font.get_by_name(n[:-8]) is None and " " not in n[:-8]), None)
print("family", fam)
if fam:
    ava_text(img, "Hello", font=fam, size=40)
ava_layer(img, "x", fill="#ffffff")` });
    expect(res.success, res.output).toBe(true);
    if (!res.output.includes('family None')) expect(res.output).toMatch(/Font "[^"]+" was drawn as "[^"]+ Regular"/);
  }, 120_000);
});
