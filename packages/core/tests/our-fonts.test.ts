/**
 * Ava's own fonts in GIMP (plan 2026-12-25-gimp-then-blender, part 2): they work
 * with nothing installed, and the person's GIMP settings are never changed.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { OUR_FONTS, gimpProfileDir, gimprcWithFonts, ourFont, ourFontName, ourFontsDir, withOurFonts } from '../src/tools/gimp/our-fonts.js';
import { fontLicences, readMaking } from '../src/tools/making-record.js';
import { DesignBuildImageTool, DesignProposeImageBriefTool, agreeImageBrief, IMAGE_BRIEF_FIELDS } from '../src/tools/gimp/build-image.js';
import { findGimp } from '../src/tools/gimp/find-gimp.js';

describe('the files', () => {
  it('all twenty are there, each with its licence', () => {
    const dir = ourFontsDir()!;
    expect(OUR_FONTS).toHaveLength(20);
    const licences = readdirSync(join(dir, 'licenses')).map((f) => f.toLowerCase());
    for (const f of OUR_FONTS) {
      expect(existsSync(join(dir, f.file)), f.file).toBe(true);
      const stem = f.family.toLowerCase().replace(/ /g, '');
      const text = licences.find((l) => l.startsWith(stem));
      expect(text, f.family).toBeTruthy();
      expect(readFileSync(join(dir, 'licenses', text!), 'utf-8')).toContain('SIL OPEN FONT LICENSE');
    }
  });
  it('are the same files the Logo room uses, in both apps', () => {
    for (const app of ['../../extension/dashboard-ui/public/fonts', '../../ide/public/fonts']) {
      const dir = join(import.meta.dirname, app);
      if (!existsSync(dir)) continue;
      for (const f of OUR_FONTS) expect(readFileSync(join(dir, f.file)).equals(readFileSync(join(ourFontsDir()!, f.file))), `${app} ${f.file}`).toBe(true);
      expect(readdirSync(join(dir, 'licenses')).length).toBe(20);
    }
  });
  it('answer to the names people use, and GIMP\'s', () => {
    for (const n of ['Bitter', 'bitter semibold', 'Bitter Thin SemiBold']) expect(ourFont(n)?.file).toBe('Bitter-SemiBold.ttf');
    expect(ourFont('Bitter Light')).toBeNull();
  });
  it('are recorded as OFL without asking anyone', async () => {
    expect(await fontLicences(OUR_FONTS.map((f) => f.gimp))).toEqual(OUR_FONTS.map((f) => ({ name: ourFontName(f), licence: 'OFL' })));
  });
});

describe('the settings GIMP is started with', () => {
  it('keeps theirs and adds the folder to GIMP\'s own', () => {
    const rc = gimprcWithFonts('(monitor-xresolution 82)\n', 'C:\\My Fonts', ';');
    expect(rc).toContain('(monitor-xresolution 82)');
    expect(rc).toContain('(font-path "${gimp_dir}/fonts;${gimp_data_dir}/fonts;C:/My Fonts")');
  });
  it('adds to a font folder they chose themselves, and keeps one entry', () => {
    const rc = gimprcWithFonts('(font-path "D:\\\\Type")\n(theme "Dark")\n', '/ava', ';');
    expect(rc.match(/font-path/g)).toHaveLength(1);
    expect(rc).toContain('(font-path "D:\\\\Type;/ava")');
    expect(rc).toContain('(theme "Dark")');
  });
  it('knows where GIMP keeps them on each system', () => {
    const at = (p: NodeJS.Platform, env = {}) => gimpProfileDir('3.2.8', p, env, '/home/a').replace(/\\/g, '/');
    expect(at('win32', { APPDATA: 'C:/R' })).toBe('C:/R/GIMP/3.2');
    expect(at('darwin')).toBe('/home/a/Library/Application Support/GIMP/3.2');
    expect(at('linux')).toBe('/home/a/.config/GIMP/3.2');
    expect(at('linux', { GIMP3_DIRECTORY: '/mine' })).toBe('/mine');
  });
  it('writes a copy, never theirs, and clears it away', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ava-gimprc-test-'));
    process.env.GIMP3_DIRECTORY = dir;
    try {
      await writeFile(join(dir, 'gimprc'), '(theme "Dark")\n');
      const { args, done } = await withOurFonts('3.2.8');
      expect(args[0]).toBe('--gimprc');
      expect(await readFile(args[1], 'utf-8')).toContain('(theme "Dark")');
      await done();
      expect(existsSync(args[1])).toBe(false);
      expect(await readFile(join(dir, 'gimprc'), 'utf-8')).toBe('(theme "Dark")\n');
      // Settings that can't be read: leave GIMP alone rather than run without them.
      await rm(join(dir, 'gimprc'));
      await mkdir(join(dir, 'gimprc'));
      expect((await withOurFonts('3.2.8')).args).toEqual([]);
    } finally {
      delete process.env.GIMP3_DIRECTORY;
      await rm(dir, { recursive: true, force: true });
    }
  });
});

const gimp = await findGimp();
describe.skipIf(!gimp)('in real GIMP', () => {
  let dir: string;
  const run = (script: string) => new DesignBuildImageTool().execute({ name: 'Fern Logo', script }, { cwd: '.' });
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-our-fonts-'));
    process.env.AVA_CREATIVE_DIR = dir;
    const brief = Object.fromEntries(IMAGE_BRIEF_FIELDS.map(([k]) => [k, k === 'sizes' ? '512×512 PNG' : `the ${k}`]));
    await new DesignProposeImageBriefTool().execute({ name: 'Fern Logo', ...brief, reasoning: 'because' });
    await agreeImageBrief('fern-logo');
  });
  afterAll(async () => {
    delete process.env.AVA_CREATIVE_DIR;
    await rm(dir, { recursive: true, force: true });
  });

  it('every one draws by its plain name, and their GIMP settings are untouched', async () => {
    const theirs = join(gimpProfileDir(gimp!.version), 'gimprc');
    const before = existsSync(theirs) ? readFileSync(theirs) : null;
    const res = await run(`
img = ava_image("all", 900, 1100)
ava_layer(img, "back", fill="#ffffff")
for i, n in enumerate(${JSON.stringify(OUR_FONTS.map(ourFontName))}):
    t = ava_text(img, n, font=n, size=40, colour="#101014", x=20, y=10 + i * 54)
    print("GOT", n, "|", t.get_font().get_name())
missing = [n for n in ${JSON.stringify(OUR_FONTS.map(ourFontName))} if n not in ava_fonts()]
print("MISSING", missing, "FOUND", ava_fonts("bitter"))`);
    expect(res.success, res.output).toBe(true);
    for (const f of OUR_FONTS) expect(res.output).toContain(`GOT ${ourFontName(f)} | ${f.gimp}`);
    expect(res.output).toContain('MISSING []');
    expect(res.output).toContain("'Bitter SemiBold'");
    expect(res.output).not.toContain('FONTS:');   // nothing finished yet
    if (before) expect(readFileSync(theirs).equals(before)).toBe(true);
  }, 120_000);

  it('a family name says which weight it drew, a curve takes them, and a final says what retyping would do', async () => {
    const res = await run(`
img = ava_image("mark", 512, 512)
ava_layer(img, "back", fill="#ffffff")
ava_text(img, "Fern", font="Bricolage Grotesque", size=60, colour="#101014", x=20, y=20)
ava_curved_text(img, "HOLLOW", centre=(256, 300), radius=150, font="Zilla Slab SemiBold", size=40, colour="#101014")
ava_final(img, "mark.png")`);
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('drawn as "Bricolage Grotesque Bold"');
    // The curved words are shapes already, so only the typed ones could change.
    expect(res.output).toMatch(/FONTS: Bricolage Grotesque Bold comes with you/);
    const step = (await readMaking(join(dir, 'gimp', 'fern-logo'))).at(-1) as unknown as { fonts: unknown[] };
    expect(step.fonts).toContainEqual({ name: 'Zilla Slab SemiBold', licence: 'OFL' });
  }, 120_000);

  it('a weight she doesn\'t bring is refused with what she has, not swapped', async () => {
    const res = await run('img = ava_image("w", 200, 80)\nava_text(img, "Hi", font="Great Vibes Black", size=30)');
    expect(res.success).toBe(false);
    expect(res.output).toContain('No font called "Great Vibes Black"');
    expect(res.output).toContain('Great Vibes Regular');
  }, 120_000);
});
