/** Phase 5 of the Blender room: which Blender is found, and which one opens a file. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync, zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import { allBlenders, blenderMissingMessage, findBlender, olderSeries, unpackedPlaces } from '../src/tools/blender/find-blender.js';
import { blendSavedIn, blenderFor } from '../src/tools/blender/blender-for-file.js';
import { DesignBuildModelTool, DesignDuplicateModelTool } from '../src/tools/blender/build-model.js';
import { DesignModelOptionsTool } from '../src/tools/blender/options.js';
import { DesignLiveOpenModelTool, DesignLiveSaveTool } from '../src/tools/blender/live-tools.js';
import { BlenderLive } from '../src/tools/blender/live.js';
import { DesignProposeModelBriefTool, agreeModelBrief, BRIEF_FIELDS } from '../src/tools/blender/model-brief.js';
import { exportModel } from '../src/creative/folder-export.js';
import { realBlenderConnection } from './fixtures/real-blender.js';

const ctx = { cwd: '.' } as never;
let dir: string;
const before = process.env.AVA_BLENDER;
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'ava-versions-')); process.env.AVA_CREATIVE_DIR = dir; });
afterAll(async () => {
  delete process.env.AVA_CREATIVE_DIR;
  if (before === undefined) delete process.env.AVA_BLENDER; else process.env.AVA_BLENDER = before;
  await rm(dir, { recursive: true, force: true });
});
const home = (slug: string) => join(dir, 'blender', slug);
const ready = async (name: string) => {
  await new DesignProposeModelBriefTool().execute({ name, ...Object.fromEntries(BRIEF_FIELDS.map(([k]) => [k, k])), measures: 'size 1 × 1 × 1 m; height 1.8 m; up to 1,000,000 triangles', reasoning: 'r' });
  const slug = name.toLowerCase().replace(/ /g, '-');
  await agreeModelBrief(slug);
  return slug;
};

describe('the version a file was saved in', () => {
  it.each([
    ['BLENDER17-01v0503REND', '5.3'], ['BLENDER-v405REND', '4.5'], ['BLENDER_v279REND', '2.79'], ['not a blend at all', null], ['', null],
  ])('%s → %s', async (head, version) => {
    const f = join(dir, 'x.blend');
    await writeFile(f, head); expect(await blendSavedIn(f)).toBe(version);
    await writeFile(f, gzipSync(head)); expect(await blendSavedIn(f)).toBe(version);
    await writeFile(f, zstdCompressSync(Buffer.from(head))); expect(await blendSavedIn(f)).toBe(version);
    await writeFile(f, gzipSync(head).subarray(0, 14)); await blendSavedIn(f); // cut short: answers
  });
  it('a file that is not there', async () => { expect(await blendSavedIn(join(dir, 'none.blend'))).toBeNull(); });
  it('only the series counts', () => {
    expect(olderSeries('5.2.2 LTS', '5.3')).toBe(true);
    expect(olderSeries('5.3.0', '5.3.1')).toBe(false);
    expect(olderSeries('5.10.0', '5.9')).toBe(false);
    expect(olderSeries('4.5', '5.0')).toBe(true);
  });
});

describe('finding Blender', () => {
  const exe = process.platform === 'win32' ? 'blender.exe' : 'blender';
  it.skipIf(process.platform === 'darwin')('an unpacked download, also one folder down, but never a stray program', async () => {
    const put = async (p: string, real: boolean) => {
      const d = join(dir, 'Downloads', p); await mkdir(real ? join(d, '5.3') : d, { recursive: true }); await writeFile(join(d, exe), ''); return join(d, exe);
    };
    const one = await put('blender-5.3.1-windows-x64', true);
    const two = await put('blender-5.2.2/blender-5.2.2', true);
    await put('blender-free-download', false);
    await put('other', true);
    expect(unpackedPlaces([join(dir, 'Downloads')]).sort()).toEqual([one, two].sort());
  });
  it('a Flatpak is named, not used', () => {
    expect(blenderMissingMessage(true)).toContain('Flatpak');
    expect(blenderMissingMessage(false)).toContain('Settings');
  });
});

describe('the MCP add-on in their Blender', () => {
  it.each([['1.0.0', { have: '1.0.0', latest: '1.0.3' }], ['1.0.3', undefined], [undefined, undefined]])('%s beside server 1.0.3', async (addon, behind) => {
    const live = BlenderLive.current();
    const text = JSON.stringify({ status: 'ok', result: { version: '5.2.2 LTS', ...(addon ? { addon } : {}) } });
    live.launch = async () => ({ isOpen: true, onClose: () => {}, tools: () => [], call: async () => ({ text, isError: false, images: [] }), close: async () => {} }) as never;
    try {
      await live.connect();
      const s = await live.refresh('1.0.3');
      expect(s.state).toBe('ready');
      expect(s.addonBehind).toEqual(behind);
      expect(s.message.includes('1.0.3 is out')).toBe(!!behind);
    } finally { await live.disconnect(); live.launch = undefined; }
  });
});

const all = await allBlenders();
const newest = all[0];
const older = all.find((b) => newest && olderSeries(b.version, newest.version) && !olderSeries(b.version, '5.1'));

describe.skipIf(!older)('two Blenders side by side', () => {
  const build = (name: string, script: string, more = {}) => new DesignBuildModelTool().execute({ name, script, description: 'x', ...more }, ctx);
  const CUBE = 'bpy.ops.mesh.primitive_cube_add(size=1)';
  const use = async (b: { path: string }) => { process.env.AVA_BLENDER = b.path; await findBlender({ refresh: true }); };
  const blend = (slug: string) => join(home(slug), `${slug}.blend`);
  /** Says it was saved in a Blender that doesn't exist yet. */
  const fromTheFuture = async (slug: string) => {
    const b = zstdDecompressSync(await readFile(blend(slug)));
    expect(b.toString('latin1', 0, 12)).toBe('BLENDER17-01');
    b.write('0599', 13, 'latin1'); await writeFile(blend(slug), b);
  };

  it('a newer file gets the newer Blender, on every path', async () => {
    const slug = await ready('Side Box');
    await use(newest);
    expect((await build('Side Box', CUBE)).success).toBe(true);
    const saved = await blendSavedIn(blend(slug));
    expect(newest.version.startsWith(saved!)).toBe(true);

    await use(older!);
    const r = await build('Side Box', 'bpy.context.scene.objects[0].scale.x = 1');
    expect(r.output).toContain(`Used Blender ${newest.version} instead of their usual ${older!.version}`);
    expect(await blendSavedIn(blend(slug))).toBe(saved);

    const o = await new DesignModelOptionsTool().execute({ name: 'Side Box', question: 'q', options: [{ label: 'A', script: CUBE }, { label: 'B', script: CUBE }] }, ctx);
    expect(o.output).toContain(`Used Blender ${newest.version}`);

    await new DesignDuplicateModelTool().execute({ from: 'Side Box', to: 'Side Box Two' }, ctx);
    expect(await blendSavedIn(blend('side-box-two'))).toBe(saved);

    const warnings: never[] = [];
    await exportModel({ label: 'Side Box', folder: home(slug), slug, to: 'Out', name: 'Out', engines: [] }, dir, older!.path, warnings);
    expect(await blendSavedIn(join(dir, 'Out', 'Out.blend'))).toBe(saved);
    expect(warnings).toEqual([]);

    // A new canvas has nothing to lose: their usual Blender is used.
    await ready('Fresh Box');
    const f = await build('Fresh Box', CUBE);
    expect(f.output).toContain(`with Blender ${older!.version}`);
  }, 240_000);

  it('newer than every Blender here: nothing happens until they say so', async () => {
    const slug = await ready('Future Box');
    await use(newest);
    expect((await build('Future Box', CUBE)).success).toBe(true);
    await fromTheFuture(slug);
    const was = await readFile(blend(slug));
    expect(await blenderFor(blend(slug))).toMatchObject({ tooNew: '5.99' });
    const r = await build('Future Box', CUBE);
    expect(r.success).toBe(false);
    expect(r.output).toContain('last saved in Blender 5.99');
    const o = await new DesignModelOptionsTool().execute({ name: 'Future Box', question: 'q', options: [{ label: 'A', script: CUBE }, { label: 'B', script: CUBE }] }, ctx);
    expect(o.output).toContain('last saved in Blender 5.99');
    expect((await readFile(blend(slug))).equals(was)).toBe(true);
    const yes = await build('Future Box', 'bpy.context.scene.objects[0].location.x = 1', { older_blender_ok: true });
    expect(yes.success, yes.output).toBe(true);
    expect(newest.version.startsWith((await blendSavedIn(blend(slug)))!)).toBe(true);
  }, 240_000);

  it('through MCP: their older open Blender asks before it opens, and before it saves', async () => {
    const slug = await ready('Live Box');
    await use(newest);
    expect((await build('Live Box', CUBE)).success).toBe(true);
    const saved = await blendSavedIn(blend(slug));
    const conn = await realBlenderConnection(older!.path, dir);
    const live = BlenderLive.current();
    live.launch = async () => conn as never;
    try {
      expect((await live.connect()).state).toBe('ready');
      const open = (args = {}) => new DesignLiveOpenModelTool().execute({ name: 'Live Box', ...args }, ctx);
      const no = await open();
      expect(no.success).toBe(false);
      expect(no.output).toContain(`Blender ${newest.version} is on this computer too`);
      expect((await open({ older_blender_ok: true })).success).toBe(true);
      // Put back to a newer step behind its back: the save still stops.
      live.openModel = { ...live.openModel!, olderOk: false };
      const stopped = await new DesignLiveSaveTool().execute({}, ctx);
      expect(stopped.success).toBe(false);
      expect(stopped.output).toContain('could lose what the newer one added');
      expect(await blendSavedIn(blend(slug))).toBe(saved);
      live.openModel = { ...live.openModel!, olderOk: true };
      const done = await new DesignLiveSaveTool().execute({}, ctx);
      expect(done.success, done.output).toBe(true);
      expect(older!.version.startsWith((await blendSavedIn(blend(slug)))!)).toBe(true);
    } finally {
      await live.disconnect(); live.launch = undefined;
    }
    expect(existsSync(blend(slug))).toBe(true);
  }, 240_000);
});
