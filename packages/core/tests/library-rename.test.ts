// library_rename (29 Nov 2026): only the Library's name changes, files never
// move, logo sets rename as a whole, and older unindexed work gets an entry in
// the shape the apps write. A made-up Library in a temp dir.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LibraryRenameTool } from '../src/tools/library-rename.js';
import { BrowseLibraryTool } from '../src/tools/browse-library.js';

let base: string;
let lib: string;
const rename = new LibraryRenameTool();
const browse = new BrowseLibraryTool();
const ctx = () => ({ cwd: base, sharedState: { creativeDir: lib } });
const put = (p: string) => { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, 'x'); };
const index = () => JSON.parse(readFileSync(join(lib, 'metadata.json'), 'utf-8')) as Array<Record<string, unknown>>;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'lib-rename-'));
  lib = join(base, 'creative');
  for (const f of ['crate.glb', 'crate.blend', 'preview.png']) put(join(lib, 'blender/crate', f));
  put(join(lib, 'blender/old-lamp/old-lamp.glb'));
  for (const v of ['primary', 'mono-dark', 'symbol']) put(join(lib, `logos/logo_200_${v}.svg`));
  put(join(lib, 'images/image_9.png'));
  put(join(lib, 'voice/voice_3.mp3'));
  writeFileSync(join(lib, 'metadata.json'), JSON.stringify([
    { id: 'model_crate', kind: 'model', designType: 'model', folder: 'blender/crate', title: 'Wooden Crate', prompt: '', files: ['crate.glb', 'crate.blend', 'preview.png'], createdAt: '2026-11-16T10:00:00Z' },
  ]));
});

afterEach(() => rmSync(base, { recursive: true, force: true }));

describe('library_rename', () => {
  it('renames an indexed work by its id, and leaves its files alone', async () => {
    const r = await rename.execute({ piece: 'model_crate', name: 'Tavern crate' }, ctx());
    expect(r.success).toBe(true);
    expect(r.output).toContain('Renamed "Wooden Crate" to "Tavern crate"');
    expect(index().find((e) => e.id === 'model_crate')?.title).toBe('Tavern crate');
    expect(existsSync(join(lib, 'blender/crate/crate.glb'))).toBe(true);
  });

  it('finds a piece by its current name', async () => {
    const r = await rename.execute({ piece: 'wooden crate', name: 'Crate' }, ctx());
    expect(r.success).toBe(true);
  });

  it('names a whole unindexed logo set, one entry per variant', async () => {
    const r = await rename.execute({ piece: 'logo_200', name: 'Dawn Co' }, ctx());
    expect(r.output).toContain('(all 3 variants)');
    const titles = index().filter((e) => String(e.id).startsWith('logo_200_')).map((e) => e.title).sort();
    expect(titles).toEqual(['Dawn Co — Mono dark', 'Dawn Co — Primary', 'Dawn Co — Symbol']);
    const primary = index().find((e) => e.id === 'logo_200_primary')!;
    expect(primary).toMatchObject({ kind: 'image', designType: 'logo', path: 'logos/logo_200_primary.svg' });
    // And the Library now shows it by name, as one set.
    expect((await browse.execute({ type: 'logo' }, ctx())).output).toContain('Dawn Co (logo · 3 variants');
  });

  it('names an unindexed loose file by its path, in the shape the apps write', async () => {
    const file = join(lib, 'voice/voice_3.mp3');
    const r = await rename.execute({ piece: file, name: 'Narration, chapter one' }, ctx());
    expect(r.success).toBe(true);
    expect(index().find((e) => e.id === 'voice_3')).toMatchObject({ kind: 'voice', path: 'voice/voice_3.mp3', title: 'Narration, chapter one' });
  });

  it('gives an unindexed model folder a card', async () => {
    await rename.execute({ piece: 'blender/old-lamp', name: 'Old lamp' }, ctx());
    expect(index().find((e) => e.id === 'model_old-lamp')).toMatchObject({ kind: 'model', folder: 'blender/old-lamp', glb: 'blender/old-lamp/old-lamp.glb', title: 'Old lamp' });
  });

  it('asks which one when a name matches several', async () => {
    await rename.execute({ piece: join(lib, 'images/image_9.png'), name: 'Hero shot' }, ctx());
    await rename.execute({ piece: 'model_crate', name: 'Hero shot crate' }, ctx());
    const r = await rename.execute({ piece: 'hero', name: 'Y' }, ctx());
    expect(r.success).toBe(false);
    expect(r.output).toContain('More than one piece matches');
    // An exact name wins over the partial match.
    const r2 = await rename.execute({ piece: 'hero shot', name: 'X' }, ctx());
    expect(r2.success).toBe(true);
    expect(index().find((e) => e.id === 'image_9')?.title).toBe('X');
  });

  it('changes nothing when the index cannot be read', async () => {
    writeFileSync(join(lib, 'metadata.json'), '{ not json');
    const r = await rename.execute({ piece: 'image_9', name: 'Hero' }, ctx());
    expect(r.success).toBe(false);
    expect(readFileSync(join(lib, 'metadata.json'), 'utf-8')).toBe('{ not json');
  });
});
