import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clipsLine, readGlbClips, refreshLibraryClips } from '../src/creative/library-clips.js';
import { readLibrary } from '../src/tools/browse-library.js';

/** A .glb with only the parts that say what moves. */
function glb(clips: Array<[string | undefined, number, number]>): Buffer {
  const json = Buffer.from(JSON.stringify({
    asset: { version: '2.0' },
    animations: clips.map(([name], i) => ({ name, samplers: [{ input: i }], channels: [] })),
    accessors: clips.map(([, from, to]) => ({ min: [from], max: [to] })),
  }));
  const body = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + body.length, 8);
  head.writeUInt32LE(body.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([head, body]);
}

describe('the animations a model holds', () => {
  let root: string; let list: string;
  const entries = async () => JSON.parse(await readFile(list, 'utf-8')) as Array<Record<string, unknown>>;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'ava-clips-')); list = join(root, 'metadata.json');
    await mkdir(join(root, 'blender', 'crate'), { recursive: true });
    await writeFile(join(root, 'blender', 'crate', 'crate.glb'), glb([['Open', 0, 0.6667], ['Close', 0, 0.5833]]));
    await writeFile(list, JSON.stringify([
      { id: 'model_crate', kind: 'model', title: 'Crate', folder: 'blender/crate', glb: 'blender/crate/crate.glb', files: ['crate.glb'] },
      { id: 'image_1', kind: 'image', title: 'Pic' },
      { id: 'model_gone', kind: 'model', title: 'Gone', glb: 'blender/gone/gone.glb' },
      { id: 'model_out', kind: 'model', title: 'Out', glb: '../../outside.glb' },
    ]));
  });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  it('reads names and lengths, and leaves out what stands still or cannot be read', async () => {
    const f = join(root, 'a.glb');
    await writeFile(f, glb([['Spin', 1, 3], [undefined, 0, 1], ['Still', 0, 0]]));
    expect(await readGlbClips(f)).toEqual([{ name: 'Spin', seconds: 2 }, { name: 'Animation 2', seconds: 1 }]);
    await writeFile(f, 'not a model');
    expect(await readGlbClips(f)).toEqual([]);
    expect(await readGlbClips(join(root, 'none.glb'))).toEqual([]);
  });

  it('a model made before this gets its animations, once, and nothing else changes', async () => {
    expect(await refreshLibraryClips(list)).toBe(true);
    const [crate, pic, gone, out] = await entries();
    expect(crate.clips).toEqual([{ name: 'Open', seconds: 0.67 }, { name: 'Close', seconds: 0.58 }]);
    expect(pic).toEqual({ id: 'image_1', kind: 'image', title: 'Pic' });
    expect(gone.clips).toEqual([]);
    expect(out).not.toHaveProperty('clips');          // outside the creative folder: never read
    expect(await refreshLibraryClips(list)).toBe(false); // so a watch on the list does not go round and round
  });

  it('follows the file when a step is added or gone back to', async () => {
    await refreshLibraryClips(list);
    const f = join(root, 'blender', 'crate', 'crate.glb');
    await writeFile(f, glb([['Open', 0, 1]])); await utimes(f, new Date(), new Date(Date.now() + 5000));
    expect(await refreshLibraryClips(list)).toBe(true);
    expect((await entries())[0].clips).toEqual([{ name: 'Open', seconds: 1 }]);
  });

  it('Ava reads the same list', async () => {
    const { items } = await readLibrary(root);
    expect(items.find((i) => i.key === 'model_crate')?.detail).toContain(`animations: ${clipsLine([{ name: 'Open', seconds: 0.67 }, { name: 'Close', seconds: 0.58 }])}`);
  });
});
