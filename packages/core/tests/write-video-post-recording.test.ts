// "Show it" posts: his own screen recording is the picture (22 Dec 2026).
import { describe, it, expect } from 'vitest';
import { WriteVideoPostTool } from '../src/tools/write-video-post.js';
import type { VideoPostInput } from '../src/social/index.js';

const POSTS = [{ platform: 'tiktok', caption: "I'm Ava, a free AI agent for VS Code. Watch me build a chest.", hashtags: ['b3d'] }];
const CAPTIONS = [{ start: 0, end: 4, text: 'A chest, built by asking' }, { start: 4, end: 12, text: 'She does it in Blender' }];
const KEEP = [
  { from: 100, to: 104, what: 'the finished chest opens', focus: 'the chest' },
  { from: 10, to: 60, seconds: 10, what: 'Ava builds it' },
];

function setup(recording?: { seconds?: number; stills: number }) {
  const got: VideoPostInput[] = [];
  const sharedState: Record<string, unknown> = {
    videoPostStore: { write: async (p: VideoPostInput) => { got.push(p); return { clipUrl: null, voiced: !!p.script }; } },
    ...(recording ? { recording } : {}),
  };
  const run = (args: Record<string, unknown>) => new WriteVideoPostTool().execute(
    { posts: POSTS, subject: 'building a chest', on_screen_captions: CAPTIONS, ...args }, { cwd: '.', sharedState } as never);
  return { got, run };
}

describe('write_video_post with his recording', () => {
  it('writes an edit plan, renders no clip, and says what she has not seen', async () => {
    const { got, run } = setup({ seconds: 120, stills: 6 });
    const r = await run({ recording: { keep: KEEP, opening_why: 'the result first', hide: ['an email address, top right'] } });
    expect(r.success).toBe(true);
    expect(got[0].shot).toBe('');
    expect(got[0].duration).toBe(14);
    expect(got[0].purpose).toBe('show');
    expect(got[0].recording).toMatchObject({ sourceSeconds: 120, stillsSeen: 6, openingWhy: 'the result first' });
    expect(got[0].recording!.keep[1]).toMatchObject({ from: 10, to: 60, seconds: 10 });
    expect(r.output).toMatch(/never the recording itself/);
    expect(r.output).toMatch(/blur or cut before posting: an email address/);
  });

  it('refuses times past the end of the recording', async () => {
    const { got, run } = setup({ seconds: 90, stills: 6 });
    const r = await run({ recording: { keep: KEEP } });
    expect(r.success).toBe(false);
    expect(r.output).toMatch(/ends at 104s but his recording is 90s/);
    expect(got).toHaveLength(0);
  });

  it('needs times when the file is there, and lengths when it is only described', async () => {
    const plan = { recording: { keep: [{ seconds: 12, what: 'the chest opens' }] } };
    expect((await setup({ seconds: 90, stills: 0 }).run(plan)).output).toMatch(/needs `from` and `to`/);
    const described = setup();
    expect((await described.run(plan)).success).toBe(true);
    expect(described.got[0].recording!.stillsSeen).toBe(0);
    expect((await setup().run({ recording: { keep: [{ what: 'the chest opens' }] } })).output).toMatch(/needs `seconds`/);
  });

  it('always wants on-screen captions, inside the finished length', async () => {
    const { run } = setup({ seconds: 120, stills: 6 });
    expect((await run({ recording: { keep: KEEP }, on_screen_captions: [] })).success).toBe(false);
    const late = await run({ recording: { keep: KEEP }, on_screen_captions: [CAPTIONS[0], { start: 20, end: 30, text: 'far too late' }] });
    expect(late.output).toMatch(/finished piece is about 14s/);
  });

  it('allows a short voiceover but not one that overruns', async () => {
    const ok = setup({ seconds: 120, stills: 6 });
    const long = await ok.run({ recording: { keep: KEEP }, script: Array(40).fill('word').join(' ') });
    expect(long.output).toMatch(/will not fit/);
    expect((await ok.run({ recording: { keep: KEEP }, script: 'This is an AI agent building in Blender.' })).success).toBe(true);
  });

  it('sends a generated clip back once when he added a recording, then his word wins', async () => {
    const { got, run } = setup({ seconds: 120, stills: 6 });
    const first = await run({ shot: 'a supernova blooming across a starfield' });
    expect(first.success).toBe(false);
    expect(first.output).toMatch(/his own screen recording/);
    expect((await run({ shot: 'a supernova blooming across a starfield' })).success).toBe(true);
    expect(got[0].recording).toBeUndefined();
  });

  it('writes one plan per platform a turn, even when a word changes', async () => {
    const { got, run } = setup({ seconds: 120, stills: 6 });
    expect((await run({ recording: { keep: KEEP } })).success).toBe(true);
    const again = await run({ recording: { keep: KEEP }, subject: 'building a chest, again' });
    expect(again.output).toMatch(/already on the card this turn/);
    expect(got).toHaveLength(1);
  });

  it('drops blur warnings when she has seen no stills', async () => {
    const { got, run } = setup();
    await run({ recording: { keep: [{ seconds: 14, what: 'the chest opens' }], hide: ['any API key'] } });
    expect(got[0].recording!.hide).toBeUndefined();
  });

  it('still needs a shot when there is no recording', async () => {
    expect((await setup().run({})).output).toMatch(/requires `shot`/);
  });
});
