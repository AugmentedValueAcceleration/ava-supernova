/**
 * Blender animation plan, Phase 4 (17 Dec 2026): a clip on a game skeleton has
 * a Library card of its own (agreed 16 Dec). Blender writes what each card says
 * into the model's anims/ folder; core turns that into entries, keeps them in
 * step with the model, and lets them go with it.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { refreshLibraryClips, syncAnimationCards } from '../src/creative/library-clips.js';
import { removeLibraryEntries } from '../src/creative/library-index.js';
import { readLibrary } from '../src/tools/browse-library.js';

describe('animations that stand on their own', () => {
  let root: string; let list: string;
  const entries = async () => JSON.parse(await readFile(list, 'utf-8')) as Array<Record<string, unknown>>;
  const cards = (c: unknown[]) => writeFile(join(root, 'blender', 'dawn', 'anims', 'cards.json'), JSON.stringify({ cards: c }));
  const walk = { name: 'Walk', seconds: 1.07, loop: true, skeleton: 'Unreal 5 (Manny / Quinn)', travel_m: 1.39, preview: 'anims/Walk.png', fbx: 'unreal/A_Dawn_Walk.fbx' };
  const swing = { name: 'Swing', seconds: 1.1, loop: false, skeleton: 'Unreal 5 (Manny / Quinn)', travel_m: 0, preview: 'anims/Swing.png', fbx: 'unreal/A_Dawn_Swing.fbx' };
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'ava-anim-cards-')); list = join(root, 'metadata.json');
    process.env.AVA_CREATIVE_DIR = root;
    const dawn = join(root, 'blender', 'dawn');
    await mkdir(join(dawn, 'anims'), { recursive: true }); await mkdir(join(dawn, 'unreal'), { recursive: true });
    for (const f of ['anims/Walk.png', 'anims/Swing.png']) await writeFile(join(dawn, f), Buffer.alloc(3000, 1));
    for (const f of ['unreal/A_Dawn_Walk.fbx', 'unreal/A_Dawn_Swing.fbx', 'dawn.glb', 'preview.png']) await writeFile(join(dawn, f), 'x');
    await writeFile(list, JSON.stringify([
      { id: 'model_dawn', kind: 'model', title: 'Dawn', folder: 'blender/dawn', absoluteFolder: dawn, glb: 'blender/dawn/dawn.glb', files: ['dawn.glb'] },
    ]));
  });
  afterEach(async () => { delete process.env.AVA_CREATIVE_DIR; await rm(root, { recursive: true, force: true }); });

  it('gives each its own card, says on the model which ones have one, and follows the model as it changes', async () => {
    await cards([walk, swing]);
    await syncAnimationCards('dawn', 'Dawn', list);
    let all = await entries();
    const card = all.find((e) => e.id === 'anim_dawn__Walk')!;
    expect(card).toMatchObject({
      kind: 'animation', of: 'model_dawn', ofTitle: 'Dawn', title: 'Walk', clip: 'Walk', seconds: 1.07, loop: true, travelM: 1.39,
      skeleton: 'Unreal 5 (Manny / Quinn)', path: 'blender/dawn/anims/Walk.png', hasMovie: false, poster: 'blender/dawn/preview.png', glb: 'blender/dawn/dawn.glb', fbx: 'blender/dawn/unreal/A_Dawn_Walk.fbx', bytes: 3000,
    });
    expect(all.find((e) => e.id === 'model_dawn')!.clipCards).toEqual(['Walk', 'Swing']);
    // A folder they put it in, a name they gave it, and when it was made, stay when it is made again.
    all = all.map((e) => (e.id === 'anim_dawn__Walk' ? { ...e, folderId: 'f1', title: 'Dawn strolls' } : e));
    await writeFile(list, JSON.stringify(all));
    await cards([walk]);                                                  // the swing is gone from the model
    await syncAnimationCards('dawn', 'Dawn', list);
    all = await entries();
    expect(all.filter((e) => e.kind === 'animation').map((e) => e.id)).toEqual(['anim_dawn__Walk']);
    expect(all.find((e) => e.id === 'anim_dawn__Walk')).toMatchObject({ folderId: 'f1', title: 'Dawn strolls', createdAt: card.createdAt });
    expect(all.find((e) => e.id === 'model_dawn')!.clipCards).toEqual(['Walk']);
  });

  it('lets the cards go with their model', async () => {
    await cards([walk, swing]);
    await syncAnimationCards('dawn', 'Dawn', list);
    await writeFile(list, JSON.stringify((await entries()).filter((e) => e.id !== 'model_dawn')));   // the model deleted, as the Library does it
    expect(await refreshLibraryClips(list)).toBe(true);
    expect((await entries()).filter((e) => e.kind === 'animation')).toEqual([]);
  });

  it('a card is not removed on its own, and goes when its model is removed', async () => {
    await cards([walk, swing]);
    await syncAnimationCards('dawn', 'Dawn', list);
    await removeLibraryEntries(['anim_dawn__Walk'], list);
    expect((await entries()).filter((e) => e.kind === 'animation')).toHaveLength(2);
    await removeLibraryEntries(['model_dawn'], list);
    expect(await entries()).toEqual([]);
  });

  it('a card with no moving picture yet shows the model\'s picture', async () => {
    await cards([{ ...walk, preview: null }]);
    await syncAnimationCards('dawn', 'Dawn', list);
    expect((await entries()).find((e) => e.id === 'anim_dawn__Walk')).toMatchObject({ path: 'blender/dawn/preview.png', hasMovie: false });
  });

  it('browse_library tells Ava what each one is, its engine file first', async () => {
    await cards([walk, swing]);
    await syncAnimationCards('dawn', 'Dawn', list);
    const { items } = await readLibrary(root);
    const got = items.find((i) => i.key === 'anim_dawn__Walk')!;
    expect(got.kind).toBe('animation');
    expect(got.detail).toBe('on Dawn · 1.07 s · loops · Unreal 5 (Manny / Quinn) skeleton · moves 1.39 m forward (root motion)');
    expect(got.main.replace(/\\/g, '/')).toMatch(/blender\/dawn\/unreal\/A_Dawn_Walk\.fbx$/);
    expect(items.find((i) => i.key === 'anim_dawn__Swing')!.detail).toBe('on Dawn · 1.1 s · plays once · Unreal 5 (Manny / Quinn) skeleton');
  });
});
