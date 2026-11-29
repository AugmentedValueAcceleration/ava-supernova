// browse_library reads the Library as works (29 Nov 2026): models and GIMP
// designs with their files, logo sets, unindexed older files, folders,
// search, type, folder filter and paging. A made-up Library in a temp dir.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BrowseLibraryTool } from '../src/tools/browse-library.js';

let base: string;
let lib: string;
let proj: string;
const tool = new BrowseLibraryTool();
const run = async (args: Record<string, unknown> = {}) =>
  (await tool.execute(args, { cwd: proj, sharedState: { creativeDir: lib } })).output;

const put = (p: string, body = 'x') => { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, body); };

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'browse-lib-'));
  lib = join(base, 'creative');
  proj = join(base, 'project');

  // A 3D model, indexed.
  for (const f of ['barrel.blend', 'barrel.glb', 'barrel.fbx', 'textures/barrel_BaseColor.png', 'preview.png', 'build.py']) put(join(lib, 'blender/barrel', f));
  // A GIMP work, indexed, with a chosen final.
  for (const f of ['Sun-Mark.xcf', 'Sun-Mark.png', 'final/Sun_Mark_Light.png', 'history/1/old.png', 'preview.png']) put(join(lib, 'gimp/sun-mark', f));
  writeFileSync(join(lib, 'gimp/sun-mark/finals.json'), JSON.stringify(['final/Sun_Mark_Light.png']));
  // A model folder with no index entry.
  put(join(lib, 'blender/old-lamp/old-lamp.glb'));
  // A logo set, three variants, indexed.
  for (const v of ['primary', 'wordmark', 'symbol']) put(join(lib, `logos/logo_100_${v}.svg`));
  // Older loose files with no index entry.
  put(join(lib, 'images/image_1.png'));
  put(join(lib, 'video/video_1.mp4'));
  put(join(lib, 'icons/gear.svg'));

  writeFileSync(join(lib, 'metadata.json'), JSON.stringify([
    { id: 'model_barrel', kind: 'model', designType: 'model', folder: 'blender/barrel', title: 'Wooden Barrel', prompt: 'an oak barrel with iron hoops',
      files: ['barrel.blend', 'barrel.glb', 'barrel.fbx', 'textures/barrel_BaseColor.png', 'preview.png'], triangles: 2848, sizeM: [0.6, 0.6, 0.9], createdAt: '2026-11-16T10:00:00Z' },
    { id: 'gimp_sun-mark', kind: 'gimp', designType: 'gimp', folder: 'gimp/sun-mark', title: 'Sun Mark',
      files: ['Sun-Mark.xcf', 'Sun-Mark.png', 'final/Sun_Mark_Light.png', 'preview.png'], createdAt: '2026-11-10T10:00:00Z' },
    ...['primary', 'wordmark', 'symbol'].map((v) => ({ id: `logo_100_${v}`, kind: 'image', designType: 'logo', path: `logos/logo_100_${v}.svg`, title: `Dawn Co — ${v}`, createdAt: '2026-11-01T10:00:00Z' })),
  ]));
  writeFileSync(join(lib, 'folders.json'), JSON.stringify({ version: 1, folders: [
    { id: 'f1', name: 'Tavern Pack', parentId: null, createdAt: '', updatedAt: '', members: [{ ref: 'creative:model_barrel', addedAt: '' }], note: 'hand-painted, warm' },
    { id: 'f2', name: 'Branding', parentId: null, createdAt: '', updatedAt: '', members: [{ ref: 'logo:logo_100', addedAt: '' }, { ref: 'creative:gimp_sun-mark', addedAt: '' }] },
  ] }));

  put(join(proj, 'public/hero.png'));
  put(join(proj, 'assets/ship.glb'));
});

afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('browse_library', () => {
  it('lists a 3D model as one work, by name, with its usable file and its folder', async () => {
    const out = await run({ type: 'model' });
    expect(out).toContain('Wooden Barrel (3D model · 2,848 triangles · 0.6 × 0.6 × 0.9 m');
    expect(out).toMatch(/use: .*barrel\.glb/);
    expect(out).toContain('barrel.blend');
    expect(out).toContain('in folder: "Tavern Pack"');
    expect(out).not.toContain('build.py');
  });

  it('lists a model folder with no index entry too', async () => {
    expect(await run({ type: 'model' })).toMatch(/old lamp[\s\S]*use: .*old-lamp\.glb/);
  });

  it('gives a GIMP work its signed-off final and keeps history out', async () => {
    const out = await run({ type: 'design' });
    expect(out).toMatch(/use: .*final[\\/]Sun_Mark_Light\.png/);
    expect(out).toContain('Sun-Mark.xcf');
    expect(out).not.toContain('old.png');
  });

  it('groups logo variants into one set named without the variant, primary first', async () => {
    const out = await run({ type: 'logo' });
    expect(out).toContain('Dawn Co (logo · 3 variants');
    expect(out).toMatch(/use: .*logo_100_primary\.svg/);
    expect(out.match(/^• /gm)).toHaveLength(1);
  });

  it('still lists older files that have no index entry', async () => {
    const out = await run();
    expect(out).toContain('image_1.png');
    expect(out).toContain('video_1.mp4');
    expect(out).toMatch(/gear\.svg \(icon/);
  });

  it('searches names, prompts and folders', async () => {
    expect(await run({ query: 'oak' })).toContain('Wooden Barrel');
    expect(await run({ query: 'tavern' })).toContain('Wooden Barrel');
    expect(await run({ query: 'nothing-like-this' })).toMatch(/^Nothing/);
  });

  it('filters by Library folder, and says which folders exist when the name is wrong', async () => {
    const out = await run({ folder: 'branding' });
    expect(out).toContain('Sun Mark');
    expect(out).toContain('Dawn Co');
    expect(out).not.toContain('Wooden Barrel');
    expect(out).not.toContain('hero.png');
    expect(await run({ folder: 'Nope' })).toContain('"Tavern Pack"');
  });

  it('shows the folders and their notes', async () => {
    expect(await run()).toContain('"Tavern Pack" (1) — hand-painted, warm');
  });

  it('finds project files, 3D included, with project-relative paths', async () => {
    const out = await run({ where: 'project' });
    expect(out).toContain('public/hero.png');
    expect(out).toContain('assets/ship.glb');
    expect(out).not.toContain('Wooden Barrel');
  });

  it('pages instead of cutting the list short', async () => {
    for (let i = 0; i < 45; i++) put(join(lib, `images/extra_${i}.png`));
    const first = await run({ type: 'image', where: 'library' });
    expect(first).toMatch(/Showing 1–40 of \d+\. For more, call again with offset 40/);
    const second = await run({ type: 'image', where: 'library', offset: 40 });
    expect(second).toContain('that is the end');
  });

  it('refuses a directory outside the project', async () => {
    const r = await tool.execute({ directory: '../creative' }, { cwd: proj, sharedState: { creativeDir: lib } });
    expect(r.success).toBe(false);
  });
});
