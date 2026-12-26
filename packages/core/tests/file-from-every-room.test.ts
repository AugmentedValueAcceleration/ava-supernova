/**
 * Filing and brand kits from every room (26 Dec 2026): a picture, clip or
 * voiceover goes in a Library folder the way GIMP and Blender work does, even
 * when it has only just been made and is still being saved.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DesignFolderTool } from '../src/tools/design-folder.js';
import { readFolders, findFolder } from '../src/creative/library-folders.js';
import { noteMade, forgetMade } from '../src/creative/just-made.js';
import { DesignProposeKitTool } from '../src/tools/design-studio-tools.js';
import { getDesignStudioPrefix, type DesignRoom } from '../src/agent/system-prompt.js';

let scratch: string;
const creative = () => process.env.AVA_CREATIVE_DIR!;
const tool = new DesignFolderTool();
tool.settleMs = 1500;
const file = (args: Record<string, unknown>) => tool.execute({ action: 'file', folder: 'Pack', create: true, ...args });
const refs = async () => findFolder(await readFolders(), 'Pack')?.members ?? [];

const HOUR = 3_600_000;
const entry = (id: string, kind: string, title: string, ago: number) => ({
  id, kind, title, absolutePath: join(creative(), 'files', `${id}.bin`), createdAt: new Date(Date.now() - ago).toISOString(),
});
let rows: ReturnType<typeof entry>[];
const save = () => writeFile(join(creative(), 'metadata.json'), JSON.stringify(rows));

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'ava-every-room-'));
  process.env.AVA_CREATIVE_DIR = join(scratch, 'creative');
  await mkdir(join(creative(), 'files'), { recursive: true });
  for (const id of ['image_1', 'image_2', 'video_1', 'video_2', 'voice_1', 'image_3', 'image_4', 'video_3']) {
    await writeFile(join(creative(), 'files', `${id}.bin`), 'x');
  }
});
beforeEach(async () => {
  forgetMade();
  await rm(join(creative(), 'folders.json'), { force: true });
  rows = [
    entry('image_1', 'image', 'Harbour', 3 * HOUR), entry('image_2', 'image', 'Harbour', 2 * HOUR),
    entry('video_1', 'video', 'Launch trailer', 2 * HOUR), entry('voice_1', 'voice', 'Welcome line', 2 * HOUR),
    entry('image_3', 'image', 'Forest dawn', HOUR), entry('image_4', 'image', 'Forest dusk', HOUR),
    entry('video_3', 'video', 'Forest dawn', HOUR),
  ];
  await save();
});
afterAll(async () => {
  delete process.env.AVA_CREATIVE_DIR;
  await rm(scratch, { recursive: true, force: true }).catch(() => {});
});

describe('filing from every room', () => {
  it.each([['image', 'Harbour', 'image_2'], ['video', 'launch trailer.mp4', 'video_1'], ['voice', 'Welcome line', 'voice_1']])(
    '%s: by name, the newest of that name', async (room, work, id) => {
      const r = await file({ work, tool: room });
      expect(r.output).toContain('is in "Pack"');
      expect(r.success).toBe(true);
      expect(JSON.stringify(await refs())).toContain(`creative:${id}`);
    });

  it('works without the room, and by id', async () => {
    expect((await file({ work: 'Welcome line' })).success).toBe(true);
    expect((await file({ work: 'image_1' })).success).toBe(true);
    expect(JSON.stringify(await refs())).toContain('creative:image_1');
  });

  it('asks which one when the name could be two things, and files nothing', async () => {
    const two = await file({ work: 'Forest dawn' });
    expect(two.success).toBe(false);
    expect(two.output).toContain('image_3');
    expect(two.output).toContain('video_3');
    const part = await file({ work: 'Forest', tool: 'image' });
    expect(part.success).toBe(false);
    expect(part.output).toContain('image_4');
    expect(await refs()).toEqual([]);
  });

  it.each([[{ tool: 'video' }], [{ tool: 'video', work: 'Launch trailer' }], [{ work: 'Launch trailer' }]])(
    'waits for a clip that is still being saved, never the older take: %j', async (args) => {
      noteMade('video', 'Launch trailer', Date.now());
      setTimeout(() => { rows.push(entry('video_2', 'video', 'Launch trailer', -5)); void save(); }, 500);
      expect((await file(args)).success).toBe(true);
      const got = JSON.stringify(await refs());
      expect(got).toContain('creative:video_2');
      expect(got).not.toContain('creative:video_1');
    });

  it('says so when it never arrives, and files nothing', async () => {
    noteMade('image', 'Harbour', Date.now());
    const r = await file({ work: 'Harbour', tool: 'image' });
    expect(r.success).toBe(false);
    expect(r.output).toContain('may still be saving');
    expect(await refs()).toEqual([]);
  });

  it('needs a name when nothing has just been made', async () => {
    expect((await file({ tool: 'image' })).output).toContain('Say which piece');
    expect((await file({ work: 'No such thing', tool: 'voice' })).output).toContain("isn't in the Library yet");
  });
});

describe('brand kits from every room', () => {
  const rooms: DesignRoom[] = ['image', 'video', 'voice', 'gimp', 'model', 'brandkit'];
  let kits: string;
  beforeAll(async () => { kits = await mkdtemp(join(tmpdir(), 'ava-kits-')); process.env.AVA_BRAND_KITS_DIR = kits; });
  afterAll(async () => { delete process.env.AVA_BRAND_KITS_DIR; await rm(kits, { recursive: true, force: true }).catch(() => {}); });

  it.each(rooms)('%s: she knows she can propose a kit and file work', (room) => {
    const text = getDesignStudioPrefix('hello', undefined, room);
    const tools = text.slice(text.indexOf('## Tools available')).split('\n')[1];
    for (const name of ['design_brand_kit', 'design_propose_kit', 'design_folder']) {
      expect(tools.split(name).length - 1, `${name} in ${room}`).toBe(1);
    }
  });

  it.each(rooms)('%s: she says where the kit really is', async (room) => {
    const res = await new DesignProposeKitTool().execute(
      { name: `Kit ${room}`, kind: 'app', palette: { primary: '#3D52D8' }, reasoning: 'Because' },
      { cwd: '.', sharedState: { designRoom: () => room } } as never,
    );
    expect(res.success, res.output).toBe(true);
    if (room === 'brandkit') expect(res.output).toContain('is in front of them');
    else { expect(res.output).toContain('waiting for them in Brand Kits'); expect(res.output).not.toContain('in front of them'); }
  });
});
