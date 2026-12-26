/**
 * design_build_image — Ava makes images in GIMP with no window.
 *
 * The GIMP runs happen only where GIMP 3 is installed, always in a scratch
 * folder (AVA_CREATIVE_DIR), never the real Library. They prove the same rules
 * as Blender: nothing before an agreed brief, saved work is reopened, a failed
 * run saves nothing, duplicate leaves the original alone, and the guard refuses
 * programs, network, native code and writes outside the folder.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdir, mkdtemp, rm, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PNG } from 'pngjs';
import {
  checkGimpScript, gimpApiHint, DesignBuildImageTool, DesignDuplicateImageTool, DesignProposeImageBriefTool,
  agreeImageBrief, saveImageBriefEdits, readImageBrief, listImageWork, IMAGE_BRIEF_FIELDS,
  DesignShowOptionsTool, DesignMarkFinalTool, pickImageOption, addImageReference, readImageFinals, removeImageFinal, scriptOutput,
} from '../src/tools/gimp/build-image.js';
import { findGimp, setGimpPath, gimpInstallDirs, findSandboxedGimp, gimpMissingMessage, isSandboxedPath } from '../src/tools/gimp/find-gimp.js';
import { deleteDesignWork } from '../src/tools/blender/paths.js';
import { createBrandKit, linkBrandKit, readBrandKit } from '../src/brand/brand-kits.js';
import { DesignSaveToKitTool } from '../src/tools/design-studio-tools.js';
import { designRunRefusal, recordDesignRun, RUNS_WHEN_TOLD_TO_KEEP_GOING, toldToKeepGoing } from '../src/tools/design-checkin.js';
import { DesignRestoreImageTool, chooseImageMain } from '../src/tools/gimp/build-image.js';

const BRIEF = Object.fromEntries(IMAGE_BRIEF_FIELDS.map(([k]) => [k, k === 'sizes' ? '128×128 and 64×64 PNG' : `the ${k}`]));
const proposeBrief = (name: string) => new DesignProposeImageBriefTool().execute({ name, ...BRIEF, reasoning: 'because' });

describe('the GIMP script check', () => {
  it('lets an ordinary step through', () => {
    expect(checkGimpScript('img = ava_image("a", 64, 64)\nava_layer(img, "Base", fill="#112233")')).toBeNull();
  });
  it.each([
    ['import subprocess', 'starts other programs'],
    ['import urllib.request', 'uses the network'],
    ['import ctypes', 'native code'],
    ['Gimp.file_save(1, img, f, None)', 'the tool saves your images'],
    ['open(r"C:\\Users\\me\\x.txt", "w")', 'absolute path'],
    ['open("../../x.txt", "w")', '".."'],
  ])('refuses %s', (script, why) => {
    expect(checkGimpScript(script)).toContain(why);
  });
});

describe('GIMP 2 habits get a plain hint', () => {
  it.each([
    ["TypeError: Gimp.Image.select_ellipse() takes exactly 6 arguments (3 given)", 'separate numbers'],
    ["AttributeError: type object 'ChannelOps' has no attribute 'ADD_EXCLUDE'", 'ava_cut'],
    ["AttributeError: 'Layer' object has no attribute 'name'", 'get_name'],
  ])('%s', (error, want) => {
    expect(gimpApiHint(error)).toContain(want);
  });
  it.each([
    ["AttributeError: 'Layer' object has no attribute 'duplicate'", 'ava_copy_layer'],
    ["AttributeError: 'Image' object has no attribute 'lower_layer'", 'ava_move'],
    ["AttributeError: 'Layer' object has no attribute 'remove'", 'ava_remove'],
    ["AttributeError: 'Image' object has no attribute 'get_children'", 'get_layers'],
    ["AttributeError: 'gi.repository.Gimp' object has no attribute 'get_app'", 'brand new GIMP'],
    ["ValueError: too many values to unpack (expected 2)", 'ok, x, y'],
    ["TypeError: Object constructor cannot be used to create instances of a subclass Color", 'Gegl.Color.new'],
    ["Trying to add item 'x' (24) to wrong image", 'ava_copy_layer'],
    ["Cannot flatten an image without any visible layer.", 'hidden'],
  ])('%s', (error, want) => {
    expect(gimpApiHint(error)).toContain(want);
  });
  it('stays quiet on anything else', () => {
    expect(gimpApiHint('ValueError: broken on purpose')).toBeNull();
  });
  it('the end of every batch is not reported as a crash; a real one still is', () => {
    const out = [
      'my line',
      'C:\\GIMP\\gimp-console.exe: LibGimpBase-WARNING: gimp: gimp_wire_read(): unexpected EOF',
      'GIMP-Error: Plug-in crashed: "python-eval.py"',
      '(C:\\GIMP\\plug-ins\\python-eval\\python-eval.py)',
      'The dying plug-in may have messed up GIMP\'s internal state.',
      'EEEEeEeek! 1 GeglBuffers leaked',
      'GIMP-Error: Plug-in crashed: "file-png.exe"',
    ].join('\n');
    expect(scriptOutput(out)).toBe('my line\nGIMP-Error: Plug-in crashed: "file-png.exe"');
  });
});

describe('when she has to stop', () => {
  const room = () => {
    const sharedState: Record<string, unknown> = { designTurnId: 't1' };
    return { cwd: '.', sharedState } as never as Parameters<typeof recordDesignRun>[0];
  };
  const good = (ctx: Parameters<typeof recordDesignRun>[0], times: number) => { for (let i = 0; i < times; i++) recordDesignRun(ctx, true); };

  it('stops after three good runs, and the next is refused', () => {
    const ctx = room();
    expect(designRunRefusal(ctx)).toBeNull();
    expect(recordDesignRun(ctx, true)).toBeNull();
    expect(recordDesignRun(ctx, true)).toBeNull();
    expect(recordDesignRun(ctx, true)).toContain('STOP');
    expect(designRunRefusal(ctx)).toContain('Not run');
  });

  it('anything they say starts the count again', () => {
    const ctx = room();
    good(ctx, 3);
    ctx.sharedState!.designTurnId = 't2';
    expect(designRunRefusal(ctx)).toBeNull();
  });

  it('a different name is not a way round it: the count is the conversation', () => {
    const ctx = room();
    good(ctx, 3);
    expect(designRunRefusal(ctx)).toContain('Not run');
  });

  it('three failures in a row stop her too, and a success clears them', () => {
    const ctx = room();
    recordDesignRun(ctx, false);
    recordDesignRun(ctx, false);
    expect(recordDesignRun(ctx, true)).toBeNull();
    recordDesignRun(ctx, false);
    recordDesignRun(ctx, false);
    expect(recordDesignRun(ctx, false)).toContain("Don't try again");
    expect(designRunRefusal(ctx)).toContain('failures in a row');
  });

  it('being told to keep going gives her longer, not for ever', () => {
    const ctx = room();
    ctx.sharedState!.designKeepGoing = true;
    good(ctx, RUNS_WHEN_TOLD_TO_KEEP_GOING - 1);
    expect(designRunRefusal(ctx)).toBeNull();
    good(ctx, 1);
    expect(designRunRefusal(ctx)).toContain('Not run');
  });

  it('only their own words count as keep going', () => {
    expect(toldToKeepGoing('Looks good, keep going')).toBe(true);
    expect(toldToKeepGoing("carry on until it's done")).toBe(true);
    expect(toldToKeepGoing('Make the gold warmer')).toBe(false);
    expect(toldToKeepGoing('Keep going when stuck is a rule.\n## Their request\nMake it warmer')).toBe(false);
  });

  it('with no conversation to count against, nothing is held up', () => {
    expect(designRunRefusal({ cwd: '.' })).toBeNull();
    expect(recordDesignRun({ cwd: '.' }, true)).toBeNull();
  });
});

describe('choosing GIMP in Settings', () => {
  it('refuses a path with no file, and a program that is not GIMP 3', async () => {
    expect(await setGimpPath(join(tmpdir(), 'no-such-gimp.exe'))).toMatchObject({ ok: false, error: 'There is no file at that path.' });
    expect((await setGimpPath(process.execPath)).error).toContain('did not answer as GIMP 3');
  }, 60_000);
});

describe('where GIMP is looked for', () => {
  it('Linux: a Flatpak or Snap GIMP is never used, and she says why and what to install', () => {
    const home = '/home/sam';
    const has = (...paths: string[]) => (p: string) => paths.includes(p.replace(/\\/g, '/'));
    expect(findSandboxedGimp('linux', home, has('/var/lib/flatpak/app/org.gimp.GIMP'))).toBe('flatpak');
    expect(findSandboxedGimp('linux', home, has('/home/sam/.local/share/flatpak/app/org.gimp.GIMP'))).toBe('flatpak');
    expect(findSandboxedGimp('linux', home, has('/snap/bin/gimp'))).toBe('snap');
    expect(findSandboxedGimp('linux', home, has())).toBeNull();
    expect(findSandboxedGimp('win32', home, () => true)).toBeNull();
    // Ubuntu puts /snap/bin on PATH; that gimp is skipped, a regular one is not.
    expect(isSandboxedPath('/snap/bin/gimp')).toBe(true);
    expect(isSandboxedPath('/var/lib/flatpak/exports/bin/org.gimp.GIMP')).toBe(true);
    expect(isSandboxedPath('/usr/bin/gimp-console-3.0')).toBe(false);
    const snap = gimpMissingMessage('snap');
    expect(snap).toMatch(/as a Snap/);
    expect(snap).toMatch(/can't reach the files/);
    expect(snap).toMatch(/gimp\.org\/downloads/);
    expect(gimpMissingMessage('flatpak')).toMatch(/as a Flatpak/);
    expect(gimpMissingMessage(null)).toMatch(/isn't installed/);
  });

  it('Windows: per-user, all-users, (x86) and Scoop, newest GIMP folder first', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ava-gimp-dirs-'));
    try {
      const pf86 = join(root, 'pf86');
      for (const d of ['GIMP 3', 'GIMP 3.2', 'Other']) await mkdir(join(pf86, d), { recursive: true });
      const dirs = gimpInstallDirs('win32', { ProgramFiles: join(root, 'none'), 'ProgramFiles(x86)': pf86, SCOOP: join(root, 'scoop') }, root);
      expect(dirs).toContain(join(pf86, 'GIMP 3.2', 'bin'));
      expect(dirs.indexOf(join(pf86, 'GIMP 3.2', 'bin'))).toBeLessThan(dirs.indexOf(join(pf86, 'GIMP 3', 'bin')));
      expect(dirs).not.toContain(join(pf86, 'Other', 'bin'));
      expect(dirs).toContain(join(root, 'scoop', 'apps', 'gimp', 'current', 'bin'));
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('macOS: any GIMP app, in /Applications or their own Applications folder', async () => {
    const home = await mkdtemp(join(tmpdir(), 'ava-gimp-mac-'));
    try {
      for (const d of ['GIMP-3.2.app', 'GIMP.app', 'Other.app']) await mkdir(join(home, 'Applications', d), { recursive: true });
      const dirs = gimpInstallDirs('darwin', {}, home);
      expect(dirs).toEqual(expect.arrayContaining([join(home, 'Applications', 'GIMP-3.2.app', 'Contents', 'MacOS'), join(home, 'Applications', 'GIMP.app', 'Contents', 'MacOS')]));
      expect(dirs.some((d) => d.includes('Other.app'))).toBe(false);
    } finally { await rm(home, { recursive: true, force: true }); }
  });
});

const gimp = await findGimp();

describe.skipIf(!gimp)('in GIMP', () => {
  let dir: string;
  const tool = new DesignBuildImageTool();
  const ctx = { cwd: '.' };
  const run = (args: Record<string, unknown>) => tool.execute(args, ctx);

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-gimp-test-'));
    process.env.AVA_CREATIVE_DIR = dir;
  });
  afterAll(async () => {
    delete process.env.AVA_CREATIVE_DIR;
    await rm(dir, { recursive: true, force: true });
  });

  it('makes nothing until the person has agreed the brief', async () => {
    expect((await run({ name: 'Stat Icons', script: 'pass' })).output).toContain('has no brief yet');
    const missing = await new DesignProposeImageBriefTool().execute({ name: 'Stat Icons', picture: 'icons', what: 'x', reasoning: 'y' });
    expect(missing.output).toContain('Exact sizes');
    expect((await proposeBrief('Stat Icons')).success).toBe(true);
    expect((await run({ name: 'Stat Icons', script: 'pass' })).output).toContain('waiting for the person to agree');
    expect((await listImageWork())[0]).toMatchObject({ slug: 'stat-icons', built: false });
    expect((await agreeImageBrief('stat-icons'))?.status).toBe('agreed');
  });

  it('makes an image, saves the layered source, exports an exact size and returns the preview', async () => {
    const res = await run({
      name: 'Stat Icons', description: 'stat icons', timeout_seconds: 120,
      script: `img = ava_image("integrity", 128, 128)\nava_layer(img, "Plate", fill="#12343b")\nava_export(img, "integrity-64.png", size=(64, 64))\nprint("made it")`,
    });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('integrity 128×128 (1 layer)');
    expect(res.output).toContain('made it');
    expect(res.metadata?.base64_image).toBeTruthy();
    const folder = join(dir, 'gimp', 'stat-icons');
    for (const f of ['integrity.xcf', 'integrity.png', 'preview.png', 'script.py', 'exports/integrity-64.png']) {
      expect(existsSync(join(folder, f)), f).toBe(true);
    }
    expect(existsSync(join(folder, '.tmp'))).toBe(false);
    const lib = JSON.parse(await readFile(join(dir, 'metadata.json'), 'utf-8'));
    expect(lib[0]).toMatchObject({ id: 'gimp_stat-icons', kind: 'gimp', title: 'Stat Icons', imageCount: 1 });
  }, 120_000);

  it('a later run reopens the saved image and adds to it; a set is more names', async () => {
    const res = await run({ name: 'Stat Icons', script: `img = ava_image("integrity")\nava_layer(img, "Rim")\nb = ava_image("plating", 128, 128)\nava_layer(b, "Plate", fill="#334455")` });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('integrity 128×128 (2 layers)');
    expect(res.output).toContain('2 images in this work');
    expect((await readdir(join(dir, 'gimp', 'stat-icons', 'versions'))).length).toBe(1);
  }, 120_000);

  it('a failed run saves nothing', async () => {
    const xcf = join(dir, 'gimp', 'stat-icons', 'integrity.xcf');
    const before = await readFile(xcf);
    const res = await run({ name: 'Stat Icons', script: `img = ava_image("integrity")\nava_layer(img, "Oops")\nraise ValueError("broken on purpose")` });
    expect(res.success).toBe(false);
    expect(res.output).toContain('Nothing was saved');
    expect(res.output).toContain('broken on purpose');
    expect((await readFile(xcf)).equals(before)).toBe(true);
  }, 120_000);

  // Phase 1 of the GIMP room upgrade (13 Dec 2026): a failed run left its
  // exports and finals behind, and GIMP 3.2.6 fails a save in silence.
  it('a failed run leaves no exports or finals behind either', async () => {
    const folder = join(dir, 'gimp', 'stat-icons');
    const res = await run({ name: 'Stat Icons', script: 'img = ava_image("integrity")\nava_export(img, "left-behind.png")\nava_final(img, "left-final.png")\nraise ValueError("broken after exporting")' });
    expect(res.success).toBe(false);
    expect(res.output).toContain('Nothing was saved');
    expect(existsSync(join(folder, 'exports', 'left-behind.png'))).toBe(false);
    expect(existsSync(join(folder, 'final', 'left-final.png'))).toBe(false);
    expect(existsSync(join(folder, '.stage'))).toBe(false);
  }, 120_000);

  it('a save GIMP cannot make stops the run instead of passing in silence', async () => {
    const res = await run({ name: 'Stat Icons', script: 'img = ava_image("integrity")\nava_export(img, "integrity.nope")' });
    expect(res.success).toBe(false);
    expect(res.output).toContain('exports/integrity.nope');
    expect(existsSync(join(dir, 'gimp', 'stat-icons', 'exports', 'integrity.nope'))).toBe(false);
  }, 120_000);

  it('an export name is a file name, so a folder in it is dropped and said', async () => {
    const res = await run({ name: 'Stat Icons', script: 'img = ava_image("integrity")\nava_export(img, "sub/x.png")' });
    expect(res.output).toContain('it is called "x.png"');
    expect(existsSync(join(dir, 'gimp', 'stat-icons', 'exports', 'x.png'))).toBe(true);
    expect((await run({ name: 'Stat Icons', script: 'img = ava_image("integrity")\nava_export(img, "C:/x.png")' })).success).toBe(false);
  }, 120_000);

  it.each([
    // Paths built at run time, so only the guard inside GIMP can catch them.
    ['import os\nimg = ava_image("integrity")\nava_place(img, os.path.join(os.path.dirname(ASSET_DIR), "x.png"))', 'opening a file outside this work'],
    ['import os\nGimp.file_load(Gimp.RunMode.NONINTERACTIVE, Gio.File.new_for_path(os.path.join(os.path.dirname(ASSET_DIR), "x.xcf")))', 'opening a file outside this work'],
    ['import os\nimg = ava_image("integrity")\ngetattr(Gimp, "file_" + "save")(Gimp.RunMode.NONINTERACTIVE, img, Gio.File.new_for_path(os.path.join(os.path.dirname(ASSET_DIR), "x.png")), None)', 'saving outside this work'],
    ['Gimp.get_pdb().lookup_procedure("file-" + "png-export")', 'running "file-png-export" directly'],
    ['Gimp.get_pdb().lookup_procedure("python-fu-" + "eval")', 'running "python-fu-eval" directly'],
  ])('GIMP itself only opens and saves inside the work: %s', async (script, why) => {
    const res = await run({ name: 'Stat Icons', script });
    expect(res.success).toBe(false);
    expect(res.output).toContain(`Blocked by the Design Studio guard: ${why}`);
  }, 120_000);

  it('a wrong filter or setting name says what is right', async () => {
    const op = await run({ name: 'Stat Icons', script: 'img = ava_image("integrity")\nava_filter(img.get_layers()[0], "gegl:dropshade")' });
    expect(op.output).toContain('There is no filter called "gegl:dropshade"');
    expect(op.output).toContain('gegl:dropshadow');
    const prop = await run({ name: 'Stat Icons', script: 'img = ava_image("integrity")\nava_filter(img.get_layers()[0], "gegl:dropshadow", blur=3.0)' });
    expect(prop.output).toContain('has no setting "blur"');
    expect(prop.output).toContain('radius');
  }, 200_000);

  // Phase 2 (13 Dec 2026, his call): effects stay editable by default.
  it('an effect stays live and named, shows in the report, and still renders in the export', async () => {
    const res = await run({ name: 'Stat Icons', script: [
      'img = ava_image("fx", 256, 256)',
      'box = ava_layer(img, "Box")',
      'ava_fill(box, dict(rect=(60, 60, 100, 100)), "#3366ff")',
      'ava_filter(box, "gegl:dropshadow", x=30.0, y=30.0, radius=2.0, opacity=1.0)',
      'print("FX", ava_effects(box))',
      'print("PX", ava_pixel(img, 180, 180))',
    ].join('\n') });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain("FX [('Shadow', 'gegl:dropshadow', True)]");
    expect(res.output).toMatch(/PX #000000/);
    expect(res.output).toContain('effects: Shadow (dropshadow)');
  }, 120_000);

  it('next run changes one setting, switches it off and on, and removes it', async () => {
    const change = await run({ name: 'Stat Icons', script: 'img = ava_image("fx")\nbox = ava_find(img, "Box")\nava_effect(box, "Shadow", x=0.0, y=0.0)\nprint("PX", ava_pixel(img, 180, 180))' });
    expect(change.success, change.output).toBe(true);
    expect(change.output).toContain('PX #00000000');
    const off = await run({ name: 'Stat Icons', script: 'img = ava_image("fx")\nava_effect_off(ava_find(img, "Box"), "Shadow")' });
    expect(off.output).toContain('effects: Shadow (dropshadow, off)');
    const kept = await run({ name: 'Stat Icons', script: 'img = ava_image("fx")\nbox = ava_find(img, "Box")\nprint("FX", ava_effects(box))\nava_effect_on(box, "Shadow")\nava_filter(box, "gegl:dropshadow")\nprint("TWO", [e[0] for e in ava_effects(box)])\nava_effect_remove(box, "Shadow 2")' });
    expect(kept.output).toContain("FX [('Shadow', 'gegl:dropshadow', False)]");
    expect(kept.output).toContain("TWO ['Shadow 2', 'Shadow']");
    expect(kept.output).toContain('effects: Shadow (dropshadow)');
    expect(kept.output).not.toContain('Shadow 2 (');
    const wrong = await run({ name: 'Stat Icons', script: 'img = ava_image("fx")\nava_effect(ava_find(img, "Box"), "Glow", radius=2.0)' });
    expect(wrong.output).toContain('has no effect called "Glow"');
  }, 300_000);

  it('apply=True bakes an effect in, and an old colour call gets a note', async () => {
    const res = await run({ name: 'Stat Icons', script: 'img = ava_image("fx")\nt = ava_layer(img, "Tint", fill="#808080")\nava_filter(t, "gimp:hue-saturation", apply=True)\nprint("FX", ava_effects(t))\nt.desaturate(Gimp.DesaturateMode.LUMINANCE)' });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('FX []');
    expect(res.output).toContain('"desaturate()" is deprecated in GIMP 3.2');
  }, 120_000);

  it('a run stopped while putting files in place is noticed by the next one', async () => {
    const stage = join(dir, 'gimp', 'stat-icons', '.stage');
    await mkdir(stage, { recursive: true });
    await writeFile(join(stage, '.committing'), '');
    const res = await run({ name: 'Stat Icons', script: 'img = ava_image("integrity")' });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('stopped while its files were being put in place');
    expect(existsSync(stage)).toBe(false);
  }, 120_000);

  // Phase 3 (13 Dec 2026): vector shapes and SVG/PDF.
  it('ava_shape makes vector layers that become real shapes in an SVG, text as outlines', async () => {
    await proposeBrief('Vector Badge');
    await agreeImageBrief('vector-badge');
    const res = await run({ name: 'Vector Badge', script: [
      'img = ava_image("badge", 200, 100)',
      'ava_shape(img, dict(rect=(10, 10, 180, 80), radius=20), fill="#f0a24b", name="Plate")',
      'ava_shape(img, (dict(ellipse=(20, 20, 60, 60)), dict(ellipse=(35, 35, 30, 30))), fill=None, stroke="#112233", width=3.0, name="Ring")',
      'ava_shape(img, [100, 20, 180, 20, 140, 80], fill="#3366ff", name="Tri")',
      'ava_text(img, "GO", size=40, colour="#ffffff", x=110, y=30, name="Word")',
      'print("PX", ava_pixel(img, 50, 15))',
      'ava_final(img, "badge.svg")',
      'ava_export(img, "badge-big.svg", size=(800, 400))',
    ].join('\n') });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('PX #F0A24B');
    expect(res.output).toContain('"Plate" vector shape, ');
    expect(res.output).not.toContain('not shapes');
    const folder = join(dir, 'gimp', 'vector-badge');
    const svg = await readFile(join(folder, 'final', 'badge.svg'), 'utf-8');
    expect(svg).toMatch(/<svg[^>]*\swidth="200"\s+height="100"/);
    expect(svg.match(/<path /g)?.length).toBe(4);   // three shapes + the word as outlines
    expect(svg).toContain('fill="#F0A24B"');
    expect(svg).toMatch(/fill="none"\s+stroke="#112233"/);
    expect(svg).not.toContain('<text');
    expect(svg).not.toContain('<image');
    const big = await readFile(join(folder, 'exports', 'badge-big.svg'), 'utf-8');
    expect(big).toMatch(/<svg[^>]*\swidth="800"\s+height="400"[^>]*viewBox="0 0 200 100"/);
    expect(await readImageFinals('vector-badge')).toContain('final/badge.svg');
    // The saved .xcf still has the real text and the shapes.
    const again = await run({ name: 'Vector Badge', script: 'img = ava_image("badge")' });
    expect(again.output).toContain('"Word" text, ');
    expect(again.output).toContain('"Ring" vector shape, ');
  }, 200_000);

  it('a shape is changed with ava_shape_style, and pixel tools refuse it', async () => {
    const style = await run({ name: 'Vector Badge', script: 'img = ava_image("badge")\nava_shape_style(ava_find(img, "Plate"), fill="#00aa55")\nava_export(img, "restyled.svg")' });
    expect(style.success, style.output).toBe(true);
    expect(await readFile(join(dir, 'gimp', 'vector-badge', 'exports', 'restyled.svg'), 'utf-8')).toContain('fill="#00AA55"');
    for (const call of ['ava_fill(p, dict(rect=(0, 0, 5, 5)), "#ffffff")', 'ava_cut(p, dict(rect=(0, 0, 5, 5)))', 'ava_filter(p, "gegl:gaussian-blur", apply=True)']) {
      const res = await run({ name: 'Vector Badge', script: `img = ava_image("badge")\np = ava_find(img, "Plate")\n${call}` });
      expect(res.success).toBe(false);
      expect(res.output).toContain('"Plate" is a vector shape');
    }
    const none = await run({ name: 'Vector Badge', script: 'img = ava_image("badge")\nava_shape(img, dict(rect=(0, 0, 5, 5)), fill=None)' });
    expect(none.output).toContain('shows nothing');
  }, 300_000);

  it('an SVG says plainly which parts went in as pictures, and a PDF keeps its size', async () => {
    const res = await run({ name: 'Vector Badge', script: [
      'img = ava_image("badge")',
      'ava_filter(ava_find(img, "Tri"), "gegl:dropshadow", name="Shadow")',
      'paint = ava_layer(img, "Paint")',
      'ava_fill(paint, dict(ellipse=(150, 60, 30, 30)), "#ff0000")',
      'paint.set_mode(Gimp.LayerMode.SCREEN)',
      'ava_export(img, "mixed.svg")',
      'ava_final(img, "badge.pdf")',
    ].join('\n') });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('exports/mixed.svg has pictures inside it, not shapes: "Paint", "Tri" (it has an effect)');
    expect(res.output).toContain('SVG has no blend modes, so "Paint" (screen)');
    const folder = join(dir, 'gimp', 'vector-badge');
    expect((await readFile(join(folder, 'final', 'badge.pdf'))).subarray(0, 5).toString()).toBe('%PDF-');
    const sized = await run({ name: 'Vector Badge', script: 'img = ava_image("badge")\nava_export(img, "x.pdf", size=(10, 10))' });
    expect(sized.output).toContain("A PDF keeps the image's own size");
    // Finals: an SVG or PDF can be marked; only an SVG can be shown as an option.
    expect((await new DesignMarkFinalTool().execute({ name: 'Vector Badge', files: ['exports/mixed.svg'] })).success).toBe(true);
    const opts = await new DesignShowOptionsTool().execute({ name: 'Vector Badge', question: 'Which?', options: [{ label: 'A', file: 'exports/mixed.svg' }, { label: 'B', file: 'final/badge.pdf' }] });
    expect(opts.output).toContain('"final/badge.pdf" is not an image');
    await removeImageFinal('vector-badge', 'exports/mixed.svg');
  }, 300_000);

  it.each([
    // Disguised so the script check misses them — this is the guard INSIDE GIMP.
    ['__import__("sub" + "process").run(["cmd"])', 'starting other programs'],
    ['__import__("so" + "cket").create_connection(("1.1.1.1", 80))', 'network access'],
    ['import os\nos.mkdir(os.path.join(os.path.dirname(ASSET_DIR), "escape"))', 'changing files outside the folder'],
  ])('the guard inside GIMP refuses %s', async (script, why) => {
    const res = await run({ name: 'Stat Icons', script });
    expect(res.success).toBe(false);
    expect(res.output).toContain(`Blocked by the Design Studio guard: ${why}`);
    expect(existsSync(join(dir, 'gimp', 'escape'))).toBe(false);
  }, 120_000);

  it('draws with the helpers: curves, cuts, gradient, editable text, filters', async () => {
    const res = await run({ name: 'Stat Icons', script: [
      'img = ava_image("helpers", 256, 256)',
      'a = ava_layer(img, "Curve")',
      'ava_gradient(a, dict(svg="M 128 20 C 170 80, 170 140, 128 200 C 86 140, 86 80, 128 20 Z"), "#ffffff", "#3fe8ff", 20, 200)',
      'b = ava_layer(img, "Ring")',
      'ava_fill(b, dict(ellipse=(40, 40, 176, 176)), "#3fe8ff")',
      'ava_cut(b, dict(ellipse=(56, 56, 144, 144)))',
      'c = ava_layer(img, "Plate")',
      'ava_fill(c, (dict(rect=(10, 10, 60, 60), radius=8), [100, 10, 160, 10, 130, 60]), "#112233")',
      't = ava_text(img, "DS", size=48, colour="#ffffff", x=10, y=180, spacing=2.0)',
      'ava_filter(a, "gegl:dropshadow", x=0.0, y=0.0, radius=8.0, opacity=0.8)',
      'print("KIND", type(t).__name__, len(ava_fonts()) > 0)',
    ].join('\n') });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('KIND TextLayer True');
    expect(res.output).toContain('helpers 256×256 (4 layers)');
  }, 120_000);

  it('a bad shape, a missing font and a GIMP 2 habit each say what to do', async () => {
    const shape = await run({ name: 'Stat Icons', script: 'img = ava_image("helpers")\nava_fill(ava_layer(img, "X"), [1, 2, 3], "#fff")' });
    expect(shape.output).toContain('flat list');
    const font = await run({ name: 'Stat Icons', script: 'img = ava_image("helpers")\nava_text(img, "x", font="Sans Nope Bold")' });
    expect(font.output).toContain('No font called');
    const old = await run({ name: 'Stat Icons', script: 'img = ava_image("helpers")\nimg.select_all()' });
    expect(old.output).toContain('Hint: Select all is Gimp.Selection.all(image)');
  }, 200_000);

  it('a changed brief has to be agreed again', async () => {
    await saveImageBriefEdits('stat-icons', { palette: '#000000' });
    expect(await readImageBrief('stat-icons')).toMatchObject({ status: 'proposed', editedByPerson: true, palette: '#000000' });
    expect((await run({ name: 'Stat Icons', script: 'pass' })).output).toContain('they edited it');
    await agreeImageBrief('stat-icons');
  });

  it('duplicates without touching the original', async () => {
    const res = await new DesignDuplicateImageTool().execute({ from: 'Stat Icons', to: 'Stat Icons Gold' });
    expect(res.success, res.output).toBe(true);
    const copy = join(dir, 'gimp', 'stat-icons-gold');
    expect(existsSync(join(copy, 'integrity.xcf'))).toBe(true);
    expect(existsSync(join(copy, 'versions'))).toBe(false);
    expect(await readImageBrief('stat-icons-gold')).toMatchObject({ name: 'Stat Icons Gold', status: 'agreed' });
  });

  it('shows in the Studio rail while GIMP runs, but a refused run does not', async () => {
    const seen: string[] = [];
    const manager = {
      create: (j: { type: string; prompt: string }) => seen.push(`create ${j.type} ${j.prompt}`),
      update: (_: string, p: { status?: string }) => seen.push(`update ${p.status}`),
      complete: () => seen.push('complete'),
      fail: () => seen.push('fail'),
    };
    const ctx2 = { cwd: '.', sharedState: { generationManager: manager } };
    await tool.execute({ name: 'No Brief', script: 'pass' }, ctx2);
    expect(seen).toEqual([]);
    await tool.execute({ name: 'Stat Icons', script: 'img = ava_image("integrity")' }, ctx2);
    expect(seen).toEqual(['create gimp Stat Icons', 'update generating', 'complete']);
  }, 120_000);

  it('the report shows what the file really is, and says what looks wrong', async () => {
    await proposeBrief('Report');
    await agreeImageBrief('report');
    const res = await tool.execute({ name: 'Report', script: `
img = ava_image("r", 200, 100)
a = ava_layer(img, "Faint"); ava_fill(a, dict(rect=(0, 0, 50, 50)), "#ff0000"); a.set_opacity(0.55)
ava_layer(img, "Nothing here")
b = ava_layer(img, "Away"); ava_fill(b, dict(rect=(0, 0, 50, 50)), "#00ff00"); b.set_offsets(500, 0)
s = ava_image("s", 100, 100)
ava_fill(ava_layer(s, "Under"), dict(rect=(0, 0, 9, 9)), "#00ff00")
ava_layer(s, "Lid", fill="#112233")
` }, { cwd: '.' });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('"Faint" opacity is 0.55, and the scale is 0-100');
    expect(res.output).toContain('Did you mean 55?');
    expect(res.output).toContain('"Nothing here" is empty');
    expect(res.output).toContain('"Away" is completely off the canvas');
    expect(res.output).toContain('"Under" cannot be seen: "Lid"');
  }, 120_000);

  it('an empty image is not saved, and a near name is the same image', async () => {
    await proposeBrief('Names');
    await agreeImageBrief('names');
    const empty = await tool.execute({ name: 'Names', script: 'img = ava_image("Blank", 64, 64)' }, { cwd: '.' });
    expect(empty.success).toBe(false);
    expect(empty.output).toContain('Nothing to save');
    await tool.execute({ name: 'Names', script: 'ava_layer(ava_image("Title Logo", 64, 64), "A", fill="#ffffff")' }, { cwd: '.' });
    const near = await tool.execute({ name: 'Names', script: 'print(len(ava_image("title-logo").get_layers()), len(ava_image().get_layers()))' }, { cwd: '.' });
    expect(near.output).toContain('1 1');
    expect(near.output).not.toContain('started a NEW image');
    const other = await tool.execute({ name: 'Names', script: 'ava_layer(ava_image("Second", 64, 64), "A", fill="#ffffff")' }, { cwd: '.' });
    expect(other.output).toContain('started a NEW image');
  }, 120_000);

  it('copies, moves and removes layers, reads true colours, and makes a real glow', async () => {
    await proposeBrief('Layers');
    await agreeImageBrief('layers');
    const res = await tool.execute({ name: 'Layers', script: `
img = ava_image("l", 200, 200)
base = ava_layer(img, "Base", fill="#07262C")
mark = ava_layer(img, "Mark"); ava_fill(mark, dict(rect=(80, 80, 40, 40)), "#3FE8FF")
copy = ava_copy_layer(mark, "Copy"); ava_move(copy, below="Base")
print("order", [l.get_name() for l in img.get_layers()])
ava_remove(copy)
print("true", ava_pixel(img, 100, 100), ava_pixel(img, 10, 10))
before = ava_pixel(img, 70, 100)
ava_glow(img, ["Mark"], radius=10.0, opacity=80.0, name="Glow")
print("glow lifted", before != ava_pixel(img, 70, 100))
print("names", [l.get_name() for l in img.get_layers()])
` }, { cwd: '.' });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain("order ['Mark', 'Base', 'Copy']");
    expect(res.output).toContain('true #3FE8FF #07262C');
    expect(res.output).toContain('glow lifted True');
    expect(res.output).toContain("names ['Glow', 'Mark', 'Base']");
    const bad = await tool.execute({ name: 'Layers', script: 'ava_glow(ava_image("l"), None, opacity=0.5)' }, { cwd: '.' });
    expect(bad.output).toContain('Did you mean 50?');
  }, 120_000);

  it('pixel art stays hard-edged on its palette, run after run, and scales by whole pixels', async () => {
    await proposeBrief('Game Kit');
    await agreeImageBrief('game-kit');
    const PALETTE = ['#000000', '#FF8800', '#FFFFFF'];
    const res = await tool.execute({ name: 'Game Kit', script: `
p = ava_image("hero", 16, 16)
ava_pixel_art(p, palette=${JSON.stringify(PALETTE)})
body = ava_layer(p, "Body")
ava_fill(body, dict(ellipse=(2, 2, 12, 12)), "#f08020")
ava_stroke(body, dict(rect=(1, 1, 14, 14)), "#101010", 1, join="sharp")
print("hard", body.histogram(Gimp.HistogramChannel.ALPHA, 1 / 255, 254 / 255)[6] == 0)
ava_final(p, "hero-64.png", size=(64, 64))
ava_export(p, "odd.png", size=(40, 40))
try:
    ava_shape(p, dict(rect=(0, 0, 4, 4)))
except ValueError as e:
    print("refused:", str(e)[:40])
` }, { cwd: '.' });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('hard True');
    expect(res.output).toContain('refused: This image is pixel art, and a vector');
    expect(res.output).toContain('40×40 is not a whole-number multiple of the 16×16 pixel art');
    expect(res.output).toContain('pixel art: hard edges, whole-pixel scaling, palette 3 colours');
    const folder = join(dir, 'gimp', 'game-kit');
    const png = PNG.sync.read(await readFile(join(folder, 'final', 'hero-64.png')));
    expect([png.width, png.height]).toEqual([64, 64]);
    const colours = new Set<string>();
    for (let i = 0; i < png.data.length; i += 4) {
      const a = png.data[i + 3];
      expect([0, 255]).toContain(a);
      if (a) colours.add('#' + [0, 1, 2].map((k) => png.data[i + k].toString(16).padStart(2, '0')).join('').toUpperCase());
    }
    expect([...colours].every((c) => PALETTE.includes(c)), [...colours].join()).toBe(true);
    expect(colours.has('#FF8800')).toBe(true);   // #f08020 snapped to the palette
    // Still pixel art next run, with nothing said about it.
    const again = await tool.execute({ name: 'Game Kit', script: 'p = ava_image("hero")\nl = ava_layer(p, "More")\nava_fill(l, dict(ellipse=(3, 3, 9, 9)), "#ffffff")\nprint("hard", l.histogram(Gimp.HistogramChannel.ALPHA, 1 / 255, 254 / 255)[6] == 0)' }, { cwd: '.' });
    expect(again.output).toContain('hard True');
    expect(again.output).toContain('pixel art: hard edges');
  }, 180_000);

  it('sprite sheets with a map engines read, and ICO, GIF, PSD, WebP and AVIF files', async () => {
    const res = await tool.execute({ name: 'Game Kit', script: `
s = ava_image("walk", 16, 16)
for i, c in enumerate(["#ff0000", "#00ff00", "#0000ff"]):
    ava_fill(ava_layer(s, f"walk-{i + 1}"), dict(rect=(4, 4, 8, 8)), c)
ava_sheet(s, "walk.png", cols=2, padding=1, final=True)
ava_sheet(["hero", "walk"], "both.webp")
p = ava_image("hero")
ava_final(p, "hero.ico", sizes=(16, 32))
ava_export(p, "hero.gif")
ava_final(p, "hero.psd")
ava_export(p, "hero-q.webp", quality=50)
ava_export(p, "hero.avif", lossless=True)
for bad in ('ava_export(p, "x.png", quality=80)', 'ava_export(p, "x.png", sizes=(16,))', 'ava_sheet(s, "x.jpg")', 'ava_sheet(["nobody"], "x.png")'):
    try:
        exec(bad); print("NO ERROR", bad)
    except ValueError as e:
        print("refused:", str(e)[:50])
` }, { cwd: '.' });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('final/walk.png + walk.json (3 frames, 2x2 of 16x16)');
    expect(res.output).toContain('refused: quality= and lossless= are for .webp and .avif');
    expect(res.output).toContain('refused: sizes= is for .ico');
    expect(res.output).toContain('refused: A sprite sheet is .png or .webp');
    expect(res.output).toContain('refused: No image called "nobody"');
    expect(res.output).not.toContain('NO ERROR');
    const folder = join(dir, 'gimp', 'game-kit');
    const sheet = PNG.sync.read(await readFile(join(folder, 'final', 'walk.png')));
    expect([sheet.width, sheet.height]).toEqual([35, 35]);
    const map = JSON.parse(await readFile(join(folder, 'final', 'walk.json'), 'utf-8'));
    expect(Object.keys(map.frames)).toEqual(['walk-1', 'walk-2', 'walk-3']);   // bottom layer is frame 1
    expect(map.frames['walk-2'].frame).toEqual({ x: 18, y: 1, w: 16, h: 16 });
    expect(map.meta).toMatchObject({ image: 'walk.png', size: { w: 35, h: 35 } });
    const at = (x: number, y: number) => [0, 1, 2].map((k) => sheet.data[(y * 35 + x) * 4 + k]);
    expect(at(9, 9)).toEqual([255, 0, 0]);
    expect(at(26, 9)).toEqual([0, 255, 0]);
    expect(at(9, 26)).toEqual([0, 0, 255]);
    expect(existsSync(join(folder, 'exports', 'both.json'))).toBe(true);
    const bytes = async (f: string) => readFile(join(folder, f));
    const ico = await bytes('final/hero.ico');
    expect(ico.readUInt16LE(4)).toBe(2);
    expect((await bytes('final/hero.psd')).subarray(0, 4).toString()).toBe('8BPS');
    expect((await bytes('exports/hero.gif')).subarray(0, 4).toString()).toBe('GIF8');
    expect((await bytes('exports/hero-q.webp')).subarray(8, 12).toString()).toBe('WEBP');
    expect((await bytes('exports/hero.avif')).subarray(4, 12).toString()).toBe('ftypavif');
    expect(await readImageFinals('game-kit')).toEqual(expect.arrayContaining(['final/hero-64.png', 'final/walk.png', 'final/hero.ico', 'final/hero.psd']));
    // Any of them can be marked final; a PSD can't be shown as an option to pick by eye.
    expect((await new DesignMarkFinalTool().execute({ name: 'Game Kit', files: ['exports/hero.gif', 'exports/hero.avif'] })).success).toBe(true);
    const opts = await new DesignShowOptionsTool().execute({ name: 'Game Kit', question: 'Which?', options: [{ label: 'A', file: 'exports/hero.gif' }, { label: 'B', file: 'final/hero.psd' }] });
    expect(opts.output).toContain('"final/hero.psd" is not an image');
  }, 240_000);

  it('groups, blend modes, masks, strokes, any-direction gradients and wrapped outlined text', async () => {
    await proposeBrief('Toolkit');
    await agreeImageBrief('toolkit');
    const res = await tool.execute({ name: 'Toolkit', script: `
img = ava_image("kit", 300, 200)
ava_layer(img, "Bg", fill="#ffffff")
a = ava_layer(img, "A"); ava_fill(a, dict(rect=(20, 20, 60, 60)), "#ff0000")
b = ava_layer(img, "B"); ava_fill(b, dict(rect=(40, 40, 60, 60)), "#0000ff")
g = ava_group(img, "Badge", ["A", "B"])
ava_filter(g, "gegl:dropshadow", x=6.0, y=6.0, radius=1.0, opacity=1.0)
print("top", [l.get_name() for l in img.get_layers()], "in", [l.get_name() for l in g.get_children()])
ava_move(ava_find(img, "B"), to="top")
print("blue on top", ava_pixel(img, 50, 50))
ava_move(ava_find(img, "A"), above="B")
print("red on top", ava_pixel(img, 50, 50), "shadow", ava_pixel(img, 103, 70) != "#FFFFFF")
only = ava_merged(img, ["A"], name="OnlyA")
print("merged A", only.histogram(Gimp.HistogramChannel.ALPHA, 0.0, 1.0)[1] > 0)
ava_remove(only)
m = ava_layer(img, "Mul", fill="#808080", mode="multiply")
ava_mask(m, show=dict(rect=(200, 0, 100, 100)))
print("mask", ava_pixel(img, 250, 50), ava_pixel(img, 250, 150), m.get_mode().value_nick)
s = ava_layer(img, "Frame")
ava_stroke(s, dict(rect=(150, 120, 100, 60)), "#00ff00", 6)
print("stroke", ava_pixel(img, 150, 150), ava_pixel(img, 200, 150))
for bad in ('ava_fill(g, dict(rect=(0, 0, 5, 5)), "#000")', 'ava_mode(a, "sparkle")', 'ava_fill(s, dict(rect=(400, 400, 5, 5)), "#000")'):
    try:
        exec(bad); print("NO ERROR", bad)
    except ValueError as e:
        print("refused:", str(e)[:70])
ava_mode(a, "pass through")
print("alone", a.get_mode().value_nick)
f = ava_image("fade", 100, 100)
ava_layer(f, "White", fill="#ffffff")
dark = ava_layer(f, "Dark", fill="#000000")
ava_mask(dark, fade=(0, 0, 100, 0))
fl, fm, fr = ava_pixel(f, 3, 50), ava_pixel(f, 50, 50), ava_pixel(f, 97, 50)
print("fade", fl < "#60" and fl < fm < fr, fr)
r = ava_image("grad", 100, 100)
gl = ava_layer(r, "G")
ava_gradient(gl, dict(rect=(0, 0, 100, 100)), "#ffffff", "#000000", line=(50, 50, 100, 50), radial=True)
print("radial", ava_pixel(r, 50, 50), ava_pixel(r, 2, 2))
ava_gradient(gl, dict(rect=(0, 0, 100, 100)), "#ff0000", "#0000ff", line=(0, 0, 100, 100))
d1, d2 = ava_pixel(r, 2, 2), ava_pixel(r, 97, 97)
print("diagonal", d1[1:3] > "F0" and d1[5:7] < "10", d2[5:7] > "F0" and d2[1:3] < "10", ava_pixel(r, 97, 2) == ava_pixel(r, 2, 97))
t = ava_text(img, "one two three four five six", size=20, colour="#ffffff", x=150, y=0, width=90, align="centre", line_spacing=4, outline="#000000", outline_width=3, name="Words")
print("text", t.get_width(), t.get_height() > 60, t.get_justification().value_nick, t.get_outline().value_nick, t.get_outline_direction().value_nick)
ava_export(img, "kit.svg")
` }, { cwd: '.' });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain("top ['Badge', 'Bg'] in ['B', 'A']");
    expect(res.output).toContain('blue on top #0000FF');
    expect(res.output).toContain('red on top #FF0000 shadow True');
    expect(res.output).toContain('merged A True');
    expect(res.output).toContain('mask #808080 #FFFFFF multiply');
    expect(res.output).toContain('stroke #00FF00 #FFFFFF');
    expect(res.output).toContain('refused: "Badge" is a group, which has no pixels');
    expect(res.output).toContain('so "A" was left as Normal');
    expect(res.output).toContain('alone normal');
    expect(res.output).toContain('refused: No blend mode called "sparkle"');
    expect(res.output).toContain('refused: That shape covers nothing on the canvas');
    expect(res.output).not.toContain('NO ERROR');
    expect(res.output).toContain('fade True #FFFFFF');
    expect(res.output).toMatch(/radial #F[0-9A-F]{5} #000000/);
    expect(res.output).toContain('diagonal True True True');
    expect(res.output).toContain('text 90 True center stroke-fill outer');
    // The report is a tree, and says what has a mask.
    expect(res.output).toMatch(/\n\s+"Badge" group of 2, .*effects: Shadow/);
    expect(res.output).toMatch(/\n\s{4,}"A" /);
    expect(res.output).toMatch(/"Mul" .*multiply.* · mask/);
    // SVG leaves out masks and group effects, so those parts go in as pictures of how they look.
    expect(res.output).toContain('"Badge" (its group has an effect or a mask)');
    expect(res.output).toContain('"Mul" (it has a mask)');
    // All of it is still there, editable, next run.
    const again = await tool.execute({ name: 'Toolkit', script: `
img = ava_image("kit")
print("again", ava_find(img, "A").get_parent().get_name(), ava_find(img, "Mul").get_mask() is not None, ava_find(img, "Words").is_text_layer())
ava_mask_remove(ava_find(img, "Mul"))
ava_move(ava_find(img, "A"), into=img)
print("out", [l.get_name() for l in img.get_layers()][:2])
` }, { cwd: '.' });
    expect(again.success, again.output).toBe(true);
    expect(again.output).toContain('again Badge True True');
    expect(again.output).toContain("out ['A', 'Words']");
  }, 180_000);

  it('she sees what she asks to see: exports, close-ups, and the proof sheet', async () => {
    await proposeBrief('Looks');
    await agreeImageBrief('looks');
    const res = await tool.execute({ name: 'Looks', script: `
img = ava_image("logo", 800, 400)
ava_fill(ava_layer(img, "Mark"), dict(ellipse=(300, 100, 200, 200)), "#3FE8FF")
ava_export(img, "logo.png")
ava_show("exports/logo.png", label="the export")
ava_show(img, crop=(300, 100, 100, 100), on="#101014", label="close-up")
ava_proof(img, on=("#ffffff", "#000000"), widths=(64, 32))
` }, { cwd: '.' });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('You are looking at, in order: the export; close-up; proof sheet');
    expect(res.metadata?.base64_image).toBeTruthy();
    expect(res.metadata?.more_images).toHaveLength(2);
    expect(existsSync(join(dir, 'gimp', 'looks', 'exports', 'proof.png'))).toBe(true);
    const auto = await tool.execute({ name: 'Looks', script: 'ava_image("logo")' }, { cwd: '.' });
    expect(auto.output).toContain('You are looking at, in order: logo.');
    expect(auto.metadata?.more_images).toHaveLength(0);
  }, 120_000);

  it('options go on the stage, and only their pick closes them', async () => {
    await proposeBrief('Choice');
    await agreeImageBrief('choice');
    await tool.execute({ name: 'Choice', script: `
img = ava_image("c", 64, 64)
ava_layer(img, "A", fill="#ffffff")
ava_export(img, "a.png"); ava_export(img, "b.png")
` }, { cwd: '.' });
    const show = new DesignShowOptionsTool();
    const two = [{ label: 'A', file: 'exports/a.png', note: 'One' }, { label: 'B', file: 'exports/b.png' }];
    expect((await show.execute({ name: 'Choice', question: 'Which?', options: two.slice(0, 1) })).success).toBe(false);
    expect((await show.execute({ name: 'Choice', question: 'Which?', options: [two[0], { label: 'X', file: '../looks/logo.png' }] })).output).toContain('not an image inside this work');
    expect((await show.execute({ name: 'Choice', question: 'Which?', options: [two[0], { label: 'X', file: 'exports/none.png' }] })).output).toContain('Export it first');
    const ok = await show.execute({ name: 'Choice', question: 'Which?', options: two });
    expect(ok.output).toContain('Stop here and wait');
    const find = async () => (await listImageWork()).find((w) => w.slug === 'choice')!;
    expect((await find()).options?.options).toHaveLength(2);
    expect(await pickImageOption('choice', 9)).toBeNull();
    expect((await pickImageOption('choice', 1))?.label).toBe('B');
    expect((await find()).options).toBeNull();
    expect(await pickImageOption('choice', 0)).toBeNull();
  }, 120_000);

  it('delete removes a brief with nothing made, and made work with its Library entry', async () => {
    await proposeBrief('Never Made');
    expect((await listImageWork()).some((w) => w.slug === 'never-made')).toBe(true);
    expect(await deleteDesignWork('gimp', 'never-made')).toBe(true);
    expect((await listImageWork()).some((w) => w.slug === 'never-made')).toBe(false);

    await proposeBrief('Made');
    await agreeImageBrief('made');
    await tool.execute({ name: 'Made', script: 'ava_layer(ava_image("m", 64, 64), "A", fill="#ffffff")' }, { cwd: '.' });
    const library = async () => JSON.parse(await readFile(join(dir, 'metadata.json'), 'utf-8')) as Array<{ id: string }>;
    expect((await library()).some((i) => i.id === 'gimp_made')).toBe(true);
    const others = (await library()).length;
    await deleteDesignWork('gimp', 'made');
    expect(existsSync(join(dir, 'gimp', 'made'))).toBe(false);
    expect((await library()).some((i) => i.id === 'gimp_made')).toBe(false);
    expect((await library()).length).toBe(others - 1);
  }, 120_000);

  it('delete refuses anything that is not one piece of work', async () => {
    expect(await deleteDesignWork('gimp', '..')).toBe(false);
    expect(await deleteDesignWork('gimp', '../gimp')).toBe(false);
    expect(await deleteDesignWork('gimp', '')).toBe(false);
    expect(existsSync(join(dir, 'gimp'))).toBe(true);
  });

  it('every step is saved, and going back really changes the file', async () => {
    await proposeBrief('Steps');
    await agreeImageBrief('steps');
    const first = await tool.execute({ name: 'Steps', description: 'The base', script: 'img = ava_image("s", 64, 64)\nava_layer(img, "A", fill="#ffffff")' }, { cwd: '.' });
    expect(first.output).toContain('Saved as step 1.');
    const second = await tool.execute({ name: 'Steps', script: 'img = ava_image("s")\nava_layer(img, "B", fill="#000000")' }, { cwd: '.' });
    expect(second.output).toContain('Saved as step 2.');
    expect(second.output).toContain('2 layers');

    const back = await new DesignRestoreImageTool().execute({ name: 'Steps', step: 1 });
    expect(back.success, back.output).toBe(true);
    expect(back.metadata?.base64_image).toBeTruthy();
    const after = await tool.execute({ name: 'Steps', script: 'ava_layer(ava_image("s"), "C", fill="#ff0000")' }, { cwd: '.' });
    expect(after.success, after.output).toBe(true);
    expect(after.output).toContain('2 layers');
    const history = (await listImageWork()).find((w) => w.slug === 'steps')!.history;
    expect(history.map((h) => [h.number, h.label])).toEqual([[1, 'The base'], [2, 'Step 2'], [3, 'Back to step 1'], [4, 'Step 4']]);
  }, 120_000);

  it('going back also brings back the main design, the options shown and which designs there were', async () => {
    await proposeBrief('Versions');
    await agreeImageBrief('versions');
    const one = await tool.execute({ name: 'Versions', script: [
      'for n, c in (("a", "#ff0000"), ("b", "#00ff00")):',
      '    i = ava_image(n, 32, 32); ava_layer(i, "L", fill=c); ava_export(i, f"opt-{n}.png")',
    ].join('\n') }, { cwd: '.' });
    expect(one.output).toContain('Saved as step 1.');
    expect(await chooseImageMain('versions', 'a')).toBe(true);
    const asked = await new DesignShowOptionsTool().execute({ name: 'Versions', question: 'Which?', options: [{ label: 'A', file: 'exports/opt-a.png' }, { label: 'B', file: 'exports/opt-b.png' }] });
    expect(asked.success, asked.output).toBe(true);
    const two = await tool.execute({ name: 'Versions', script: 'ava_layer(ava_image("c", 32, 32), "L", fill="#0000ff")' }, { cwd: '.' });
    expect(two.output).toContain('Saved as step 2.');
    expect(await chooseImageMain('versions', 'b')).toBe(true);
    expect(await pickImageOption('versions', 1)).toBeTruthy();
    const work = async () => (await listImageWork()).find((w) => w.slug === 'versions')!;
    expect(await work()).toMatchObject({ main: 'b', options: null });   // a picked question leaves the stage

    expect((await new DesignRestoreImageTool().execute({ name: 'Versions', step: 2 })).success).toBe(true);
    expect(await work()).toMatchObject({ main: 'a', versions: ['a', 'b', 'c'], options: { status: 'waiting', question: 'Which?' } });

    expect((await new DesignRestoreImageTool().execute({ name: 'Versions', step: 1 })).success).toBe(true);
    const back = await work();
    expect(back).toMatchObject({ main: null, versions: ['a', 'b'], options: null });
    const folder = join(dir, 'gimp', 'versions');
    expect(existsSync(join(folder, 'c.xcf')) || existsSync(join(folder, 'c.png'))).toBe(false);
    // And forward again: later steps are still there.
    expect((await new DesignRestoreImageTool().execute({ name: 'Versions', step: 2 })).success).toBe(true);
    expect(await work()).toMatchObject({ main: 'a', versions: ['a', 'b', 'c'] });
  }, 180_000);

  it('only marked files are final, and they can take one back off', async () => {
    await proposeBrief('Finals');
    await agreeImageBrief('finals');
    await tool.execute({ name: 'Finals', script: `
img = ava_image("f", 64, 64)
ava_layer(img, "A", fill="#ffffff")
ava_export(img, "logo.png"); ava_export(img, "test.png")
` }, { cwd: '.' });
    const mark = new DesignMarkFinalTool();
    expect(await readImageFinals('finals')).toEqual([]);
    expect((await mark.execute({ name: 'Finals', files: ['../art/a.png'] })).output).toContain('not an image inside this work');
    expect((await mark.execute({ name: 'Finals', files: ['exports/none.png'] })).output).toContain('no file at');
    expect((await mark.execute({ name: 'Finals', files: [] })).success).toBe(false);
    await mark.execute({ name: 'Finals', files: ['exports/logo.png'] });
    await mark.execute({ name: 'Finals', files: ['exports/test.png', 'exports/logo.png'] });
    expect((await listImageWork()).find((w) => w.slug === 'finals')?.finals).toEqual(['exports/logo.png', 'exports/test.png']);
    await removeImageFinal('finals', 'exports/test.png');
    expect(await readImageFinals('finals')).toEqual(['exports/logo.png']);
    await rm(join(dir, 'gimp', 'finals', 'exports', 'logo.png'));
    expect(await readImageFinals('finals')).toEqual([]);
  }, 120_000);

  it('a piece is nudged until it has a final, and then the preview shows the final', async () => {
    await proposeBrief('Ending');
    await agreeImageBrief('ending');
    const first = await tool.execute({ name: 'Ending', script: `
img = ava_image("logo", 64, 64)
ava_fill(ava_layer(img, "A"), dict(rect=(0, 0, 64, 64)), "#ff0000")
ava_export(img, "test.png")
` }, { cwd: '.' });
    expect(first.output).toContain('NO FINAL YET');
    const folder = join(dir, 'gimp', 'ending');
    const before = await readFile(join(folder, 'preview.png'));

    const failed = await tool.execute({ name: 'Ending', script: 'ava_final(ava_image("logo"), "lost.png")\nraise ValueError("no")' }, { cwd: '.' });
    expect(failed.success).toBe(false);
    expect(await readImageFinals('ending')).toEqual([]);

    const done = await tool.execute({ name: 'Ending', script: `
img = ava_image("logo")
ava_fill(ava_layer(img, "B"), dict(rect=(0, 0, 64, 64)), "#00ff00")
ava_final(img, "logo.png", size=(32, 32))
ava_export(img, "later-test.png")
` }, { cwd: '.' });
    expect(done.success, done.output).toBe(true);
    expect(done.output).not.toContain('NO FINAL YET');
    expect(await readImageFinals('ending')).toEqual(['final/logo.png']);
    expect(existsSync(join(folder, 'final', 'logo.png'))).toBe(true);
    expect((await readFile(join(folder, 'preview.png'))).equals(before)).toBe(false);
    const again = await tool.execute({ name: 'Ending', script: 'ava_final(ava_image("logo"), "logo.png")' }, { cwd: '.' });
    expect(again.success, again.output).toBe(true);
    expect(await readImageFinals('ending')).toEqual(['final/logo.png']);
  }, 120_000);

  it('the stage shows the piece being worked on, not her tests', async () => {
    await proposeBrief('Focus');
    await agreeImageBrief('focus');
    const folder = join(dir, 'gimp', 'focus');
    const size = async () => PNG.sync.read(await readFile(join(folder, 'preview.png')));
    const made = await tool.execute({ name: 'Focus', script: `
main = ava_image("focus-logo", 300, 100)
ava_layer(main, "A", fill="#ffffff")
for name in ("test-a", "compare-b", "thumb-c"):
    ava_layer(ava_image(name, 100, 100), "B", fill="#ff0000")
` }, { cwd: '.' });
    expect(made.success, made.output).toBe(true);
    // One image gets the 768 cell; the old sheet of four was 1536 wide.
    expect((await size()).width).toBe(768);
    const touchedTest = await tool.execute({ name: 'Focus', script: 'ava_layer(ava_image("test-a"), "C", fill="#00ff00")' }, { cwd: '.' });
    expect(touchedTest.success, touchedTest.output).toBe(true);
    expect((await size()).width).toBe(768);
  }, 120_000);

  it('the preview keeps real transparency, so the room can show it', async () => {
    await proposeBrief('Clear');
    await agreeImageBrief('clear');
    const res = await tool.execute({ name: 'Clear', script: `
img = ava_image("c", 64, 64)
ava_fill(ava_layer(img, "A"), dict(rect=(20, 20, 24, 24)), "#ff0000")
` }, { cwd: '.' });
    expect(res.success, res.output).toBe(true);
    const png = PNG.sync.read(await readFile(join(dir, 'gimp', 'clear', 'preview.png')));
    const alpha = (x: number, y: number) => png.data[(png.width * y + x) * 4 + 3];
    expect(alpha(2, 2)).toBe(0);
    expect(alpha(png.width >> 1, png.height >> 1)).toBe(255);
  }, 120_000);

  it('scripts reach the kit for this project, and are told when there is none', async () => {
    await proposeBrief('Kitted');
    await agreeImageBrief('kitted');
    process.env.AVA_BRAND_KITS_DIR = dir;
    process.env.AVA_PROJECTS_DIR = join(dir, 'projects');
    const project = join(dir, 'projects', 'Some Game');
    await mkdir(project, { recursive: true });
    const kit = await createBrandKit({ name: 'Dawn', palette: { primary: '#3D52D8' } });
    const ctx = { cwd: '.', sharedState: { designProject: () => project } };
    const script = `
img = ava_image("k", 32, 32)
ava_layer(img, "A", fill="#ffffff")
print("kit", bool(KIT), KIT.name)
if KIT:
    print("colour", KIT.colour("primary"))
    ava_fill(ava_layer(img, "B"), dict(rect=(0, 0, 32, 32)), KIT.colour("primary"))
    print("reads", ava_pixel(img, 5, 5))
`;
    const none = await tool.execute({ name: 'Kitted', script }, ctx);
    expect(none.output).toContain('kit False None');
    await linkBrandKit(kit.id, project);
    const linked = await tool.execute({ name: 'Kitted', script }, ctx);
    expect(linked.output).toContain('kit True Dawn');
    expect(linked.output).toContain('reads #3D52D8');
    const missing = await tool.execute({ name: 'Kitted', script: 'ava_image("k"); KIT.logo("mark")' }, ctx);
    expect(missing.output).toContain('no "mark" logo');
    delete process.env.AVA_BRAND_KITS_DIR;
    delete process.env.AVA_PROJECTS_DIR;
  }, 120_000);

  it('a final can go to the kit, only a final, and the proof tests on the kit', async () => {
    await proposeBrief('Piece');
    await agreeImageBrief('piece');
    process.env.AVA_BRAND_KITS_DIR = dir;
    process.env.AVA_PROJECTS_DIR = join(dir, 'projects');
    const project = join(dir, 'projects', 'Kit Game');
    await mkdir(project, { recursive: true });
    const kit = await createBrandKit({ name: 'Dawn', kind: 'game', palette: { surface: '#102030' } });
    await linkBrandKit(kit.id, project);
    const ctx = { cwd: '.', sharedState: { designProject: () => project } };
    const res = await tool.execute({ name: 'Piece', script: `
img = ava_image("logo", 200, 100)
ava_fill(ava_layer(img, "A"), dict(rect=(20, 20, 160, 60)), "#ffffff")
ava_export(img, "test.png")
ava_proof(img)
ava_final(img, "logo.png")
` }, ctx);
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('ask whether to save it to the kit');
    expect(res.output).toContain('Title logo [title_logo]');
    const proof = PNG.sync.read(await readFile(join(dir, 'gimp', 'piece', 'exports', 'proof.png')));
    expect([...proof.data.subarray(0, 3)]).toEqual([0x10, 0x20, 0x30]);
    const save = new DesignSaveToKitTool();
    const base = { piece: 'title_logo', tool: 'gimp', work: 'Piece' };
    expect((await save.execute({ ...base, file: 'exports/test.png' }, ctx)).output).toContain("isn't a final");
    expect((await save.execute({ ...base, file: 'final/logo.png', logo_slot: 'primary' }, ctx)).output).toContain('Title logo is agreed');
    expect((await readBrandKit(kit.id))?.logo?.primary).toBe('logos/primary.png');
    delete process.env.AVA_BRAND_KITS_DIR;
    delete process.env.AVA_PROJECTS_DIR;
  }, 120_000);

  it('their art comes in by their own pick, and only images', async () => {
    await proposeBrief('Art');
    await agreeImageBrief('art');
    await tool.execute({ name: 'Art', script: `
img = ava_image("a", 64, 64)
ava_layer(img, "A", fill="#ffffff")
ava_export(img, "src.png")
` }, { cwd: '.' });
    const src = join(dir, 'gimp', 'art', 'exports', 'src.png');
    const added = await addImageReference('art', src);
    expect(added).toEqual({ ok: true, file: 'references/src.png' });
    expect((await listImageWork()).find((w) => w.slug === 'art')?.references).toEqual(['src.png']);
    expect((await addImageReference('art', join(dir, 'metadata.json'))).ok).toBe(false);
    expect((await addImageReference('../art', src)).ok).toBe(false);
    const used = await tool.execute({ name: 'Art', script: 'ava_show(ava_image("a"), on="references/src.png", label="on their art")' }, { cwd: '.' });
    expect(used.success, used.output).toBe(true);
  }, 120_000);
});
