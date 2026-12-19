/**
 * Pictures Ava finds (brief plan, Phase 2, 18 Dec 2026).
 *
 * The network is a stand-in here: no request leaves the machine. What it
 * proves: only real pictures are kept (by their bytes), one site cannot fill
 * the set, each keeps its credit, a source that is down is named and the rest
 * carry on, they show in the room and can be taken off, the making record
 * says they were looked at and not used, and in Blender a found picture comes
 * in only to build against. Scratch folder (AVA_CREATIVE_DIR) only.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DesignFindReferencesTool, readFoundPictures, removeFoundPicture, pictureType } from '../src/tools/blender/found-pictures.js';
import { DesignLookAtArtTool } from '../src/tools/blender/references.js';
import { DesignProposeModelBriefTool, agreeModelBrief, BRIEF_FIELDS, listModels } from '../src/tools/blender/model-brief.js';
import { DesignBuildModelTool } from '../src/tools/blender/build-model.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { readMaking } from '../src/tools/making-record.js';
import { DesignProposeImageBriefTool, DesignBuildImageTool, agreeImageBrief, listImageWork, IMAGE_BRIEF_FIELDS } from '../src/tools/gimp/build-image.js';
import { findGimp } from '../src/tools/gimp/find-gimp.js';

/** A real 2×2 PNG, so Blender can open it. */
function png(): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.from([0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 0]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9]);

let commonsDown = false;
const asked: string[] = [];
function fakeFetch(input: string | URL | Request): Promise<Response> {
  const url = String(input);
  asked.push(url);
  const ok = (body: BodyInit, type: string) => Promise.resolve(new Response(body, { status: 200, headers: { 'content-type': type } }));
  if (url.startsWith('https://commons.wikimedia.org/')) {
    if (commonsDown) return ok(JSON.stringify({ error: { code: 'cirrussearch-too-busy-error' } }), 'application/json');
    return ok(JSON.stringify({ query: { pages: {
      '1': { title: 'File:Oak barrel.jpg', index: 1, imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://upload.test/oak.jpg', descriptionurl: 'https://commons.test/oak',
        extmetadata: { ObjectName: { value: 'Oak barrel' }, Artist: { value: '<a href="x">Jo Cooper</a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' } } }] },
      '2': { title: 'File:Barrel hoops.png', index: 2, imageinfo: [{ mime: 'image/png', thumburl: 'https://upload.test/hoops.png', descriptionurl: 'https://commons.test/hoops',
        extmetadata: { LicenseShortName: { value: 'Public domain' } } }] },
    } } }), 'application/json');
  }
  if (url.startsWith('https://api.openverse.org/')) {
    return ok(JSON.stringify({ results: [
      { title: 'Wine barrels', thumbnail: 'https://ov.test/wine.png', foreign_landing_url: 'https://flickr.test/wine', creator: 'Sam', license: 'by', license_version: '2.0', source: 'flickr' },
      { title: 'Not a picture', thumbnail: 'https://ov.test/page.jpg', foreign_landing_url: 'https://flickr.test/page', creator: 'X', license: 'cc0', source: 'flickr' },
      { title: 'Oak barrel again', thumbnail: 'https://ov.test/dupe.jpg', foreign_landing_url: 'https://commons.test/oak', creator: 'Jo', license: 'by-sa', license_version: '4.0', source: 'wikimedia' },
    ] }), 'application/json');
  }
  if (url === 'https://ov.test/page.jpg') return ok('<html>not a picture</html>', 'image/jpeg');
  if (url.endsWith('.jpg')) return ok(JPEG, 'image/jpeg');
  if (url.endsWith('.png')) return ok(png(), 'image/png');
  return Promise.resolve(new Response('', { status: 404 }));
}

let dir = '';
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ava-found-'));
  process.env.AVA_CREATIVE_DIR = dir;
  vi.stubGlobal('fetch', fakeFetch);
});
afterAll(async () => { vi.unstubAllGlobals(); delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });

describe('finding pictures', () => {
  it('knows a picture by its bytes, not its name', () => {
    expect(pictureType(png())).toBe('png');
    expect(pictureType(JPEG)).toBe('jpg');
    expect(pictureType(Buffer.from('<html>not a picture</html>'))).toBeNull();
  });

  it('keeps real pictures, takes turns between sites, credits each, and shows them to her', async () => {
    const r = await new DesignFindReferencesTool().execute({ name: 'Oak Barrel', query: 'oak barrel', count: 4 });
    expect(r.success).toBe(true);
    const found = await readFoundPictures('oak-barrel');
    // Commons 1, Openverse 1, Commons 2; the HTML page refused; the same page twice kept once.
    expect(found.map((p) => p.title)).toEqual(['Oak barrel', 'Wine barrels', 'Barrel hoops']);
    expect(found[0]).toMatchObject({ source: 'Wikimedia Commons', author: 'Jo Cooper', licence: 'CC BY-SA 4.0', page: 'https://commons.test/oak', query: 'oak barrel' });
    expect(found[1]).toMatchObject({ source: 'Openverse (flickr)', author: 'Sam', licence: 'CC BY 2.0' });
    expect(found[2]).toMatchObject({ author: 'unknown', licence: 'Public domain' });
    expect(found.map((p) => p.file)).toEqual(['01-oak-barrel.jpg', '02-wine-barrels.png', '03-barrel-hoops.png']);
    expect(r.output).toContain('LOOK at each one');
    expect(r.metadata?.base64_image).toBeTruthy();
    expect((r.metadata?.more_images as string[]).length).toBe(2);
    expect(asked.some((u) => u.includes('search.brave.com'))).toBe(false);   // no Brave key, no Brave
  });

  it('records them as looked at, not used, and lists them in the room apart from their art', async () => {
    const ev = (await readMaking(join(dir, 'blender', 'oak-barrel'))).filter((e) => e.event === 'found_reference');
    expect(ev).toHaveLength(3);
    expect(ev[0]).toMatchObject({ by: 'ava', file: 'references/found/01-oak-barrel.jpg', licence: 'CC BY-SA 4.0', use: 'looked at, not used in the model' });
    const m = (await listModels()).find((x) => x.slug === 'oak-barrel')!;
    expect(m.found.map((p) => p.file)).toHaveLength(3);
    expect(m.references).toEqual([]);
  });

  it('names a site that is down and carries on with the rest; numbering carries on', async () => {
    commonsDown = true;
    asked.length = 0;
    const r = await new DesignFindReferencesTool().execute({ name: 'Oak Barrel', query: 'barrel', count: 2 });
    commonsDown = false;
    expect(r.success).toBe(true);
    expect(r.output).toContain('Wikimedia Commons could not be reached');
    // Openverse's pictures already on the card are not fetched again.
    const files = (await readFoundPictures('oak-barrel')).map((p) => p.file);
    expect(files).toHaveLength(3);
    expect(r.output).toContain('No pictures came back');
  });

  it('she can look again, and either of them can take one off', async () => {
    const look = await new DesignLookAtArtTool().execute({ name: 'Oak Barrel', file: 'found/02-wine-barrels.png' });
    expect(look.success).toBe(true);
    expect(look.output).toContain('A picture you found');

    expect(await removeFoundPicture('oak-barrel', '02-wine-barrels.png')).toBe(true);
    const off = await new DesignFindReferencesTool().execute({ name: 'Oak Barrel', remove: 'found/03-barrel-hoops.png' });
    expect(off.success).toBe(true);
    expect((await readFoundPictures('oak-barrel')).map((p) => p.file)).toEqual(['01-oak-barrel.jpg']);
    expect(existsSync(join(dir, 'blender', 'oak-barrel', 'references', 'found', '02-wine-barrels.png'))).toBe(false);
    const ev = (await readMaking(join(dir, 'blender', 'oak-barrel'))).filter((e) => e.event === 'found_removed');
    expect(ev.map((e) => e.by)).toEqual(['person', 'ava']);
    expect(await removeFoundPicture('oak-barrel', '../brief.json')).toBe(false);
  });
});

const blender = await findBlender();
describe.skipIf(!blender)('in Blender', () => {
  it('a found picture comes in only to build against', async () => {
    await new DesignProposeModelBriefTool().execute({ name: 'Oak Barrel', ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', reasoning: 'r' });
    await agreeModelBrief('oak-barrel');
    await new DesignFindReferencesTool().execute({ name: 'Oak Barrel', query: 'hoops', count: 1 });
    const file = (await readFoundPictures('oak-barrel')).find((p) => p.file.endsWith('.png'))!.file;
    const build = (script: string) => new DesignBuildModelTool().execute({ name: 'Oak Barrel', script }, {} as never);

    const into = await build(`import bpy\nbpy.ops.mesh.primitive_cylinder_add()\nava_bring_in("found/${file}")`);
    expect(into.success).toBe(false);
    expect(into.output).toContain('for looking only');

    const guide = await build(`import bpy\nbpy.ops.mesh.primitive_cylinder_add()\nava_bring_in("found/${file}", as_guide=True)`);
    expect(guide.success, guide.output).toBe(true);
    expect((await readdir(join(dir, 'blender', 'oak-barrel'))).some((f) => f.endsWith('.blend'))).toBe(true);
    expect(await readFile(join(dir, 'blender', 'oak-barrel', 'references', 'found', 'found.json'), 'utf-8')).toContain(file);
  }, 300_000);
});

// ── GIMP (brief plan, GIMP G2, 19 Dec 2026) ─────────────────────────────────

const gimp = await findGimp();

describe('pictures she finds for a GIMP work', () => {
  it('are kept with the work, credited, on its card, apart from their art; either can take one off', async () => {
    await new DesignProposeImageBriefTool().execute({ name: 'Rune Icon', ...Object.fromEntries(IMAGE_BRIEF_FIELDS.map(([k]) => [k, k === 'sizes' ? '128×128 and 64×64 PNG' : `the ${k}`])), reasoning: 'r' });
    // No room named: the work with this name is a GIMP one.
    const res = await new DesignFindReferencesTool().execute({ name: 'Rune Icon', query: 'rune icon', count: 2 }, { cwd: '.' });
    expect(res.success, res.output).toBe(true);
    expect(res.output).toContain('for this image');
    expect(res.output).toContain('nothing from them goes into the image');
    const found = await readFoundPictures('rune-icon', 'gimp');
    expect(found).toHaveLength(2);
    expect(existsSync(join(dir, 'gimp', 'rune-icon', 'references', 'found', found[0].file))).toBe(true);
    expect(await readFoundPictures('rune-icon')).toEqual([]);                        // not a model's
    const work = (await listImageWork()).find((w) => w.slug === 'rune-icon')!;
    expect(work.found.map((p) => p.file)).toEqual(found.map((p) => p.file));
    expect(work.references).toEqual([]);                                            // their art stays theirs
    const ev = (await readMaking(join(dir, 'gimp', 'rune-icon'))).filter((e) => e.event === 'found_reference');
    expect(ev[0]).toMatchObject({ tool: 'gimp', use: 'looked at, not used in the image' });

    expect(await removeFoundPicture('rune-icon', found[0].file, 'person', undefined, 'gimp')).toBe(true);
    expect((await readFoundPictures('rune-icon', 'gimp')).map((p) => p.file)).toEqual([found[1].file]);
  });

  it.skipIf(!gimp)('in GIMP, a found picture is for comparing, never placed into the work', async () => {
    await agreeImageBrief('rune-icon');
    const [p] = await readFoundPictures('rune-icon', 'gimp');
    const run = (script: string) => new DesignBuildImageTool().execute({ name: 'Rune Icon', script }, { cwd: '.' });
    const placed = await run(`img = ava_image("rune", 64, 64)\nava_place(img, "references/found/${p.file}")`);
    expect(placed.success).toBe(false);
    expect(placed.output).toContain('for looking, not for putting into the work');
    const shown = await run(`img = ava_image("rune", 64, 64)\nava_layer(img, "Plate", fill="#12343b")\nava_show(img, on="references/found/${p.file}")`);
    expect(shown.success, shown.output).toBe(true);
  }, 240_000);
});
