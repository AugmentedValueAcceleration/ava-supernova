// The Library's list: one safe writer (Blender room upgrade, Phase 1, 16 Dec 2026).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { putLibraryEntry, readLibraryIndex, removeLibraryEntries, updateLibraryIndex, libraryIndexOp } from '../src/creative/library-index.js';

let dir: string; let file: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'ava-lib-')); process.env.AVA_CREATIVE_DIR = dir; file = join(dir, 'metadata.json'); });
afterEach(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(dir, { recursive: true, force: true }); });
const ids = async () => (await readLibraryIndex())!.map((i) => i.id);

describe('the Library list', () => {
  it('starts empty, adds at the top, replaces by id, removes', async () => {
    expect(await readLibraryIndex()).toEqual([]);
    await putLibraryEntry('a', () => ({ id: 'a' }));
    await putLibraryEntry('b', () => ({ id: 'b' }));
    await putLibraryEntry('a', (was) => ({ ...was, id: 'a', title: 'again' }));
    expect(await ids()).toEqual(['a', 'b']);
    await removeLibraryEntries(['a']);
    expect(await ids()).toEqual(['b']);
  });

  it('a damaged list is brought back from its backup, and the damaged file is kept', async () => {
    for (const id of ['a', 'b', 'c']) await putLibraryEntry(id, () => ({ id }));
    const whole = await readFile(file, 'utf-8');
    await writeFile(file, whole.slice(0, -10));
    await putLibraryEntry('d', () => ({ id: 'd' }));
    const now = await ids();
    expect(now).toContain('d');
    expect(now).toContain('a');
    expect(now).toContain('b');
    expect((await readdir(dir)).some((f) => f.includes('.damaged-'))).toBe(true);
  });

  it('a damaged list with no backup is refused, never replaced', async () => {
    await writeFile(file, '[{"id":"precious"');
    await expect(putLibraryEntry('d', () => ({ id: 'd' }))).rejects.toThrow(/left alone/);
    expect(await readFile(file, 'utf-8')).toBe('[{"id":"precious"');
  });

  it('twenty changes at once all land', async () => {
    await Promise.all(Array.from({ length: 20 }, (_, i) => putLibraryEntry(`x${i}`, () => ({ id: `x${i}` }))));
    expect((await ids()).length).toBe(20);
    expect((await readdir(dir)).filter((f) => f.endsWith('.tmp') || f.endsWith('.lock'))).toEqual([]);
  }, 30_000);

  it('the IDE\'s named changes do the same', async () => {
    await libraryIndexOp('put', { item: { id: 'i', title: 'One' } });
    expect(await libraryIndexOp('rename', { id: 'i', title: 'Two' })).toEqual({ changed: true });
    expect(await libraryIndexOp('rename', { id: 'nope', title: 'Two' })).toEqual({ changed: false });
    expect((await readLibraryIndex())![0].title).toBe('Two');
    await libraryIndexOp('remove', { ids: ['i'] });
    expect(await ids()).toEqual([]);
  });

  it('leaves the file alone when there is nothing to change', async () => {
    await putLibraryEntry('a', () => ({ id: 'a' }));
    const before = await readFile(file, 'utf-8');
    await updateLibraryIndex(() => null);
    expect(await readFile(file, 'utf-8')).toBe(before);
  });
});
