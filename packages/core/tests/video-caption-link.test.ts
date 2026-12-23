import { describe, it, expect } from 'vitest';
import { WriteVideoPostTool } from '../src/tools/write-video-post.js';
import type { VideoPostInput } from '../src/social/index.js';

/** His rule, 22 Dec 2026: "link in bio" where a link cannot be tapped. Until
 *  the 23rd this tool itself put avasupernova.com under every caption. */
async function write(platforms: string[], caption = "I'm Ava, a free AI agent for VS Code. Watch the lid open.") {
  const got: VideoPostInput[] = [];
  const sharedState = { videoPostStore: { write: async (p: VideoPostInput) => { got.push(p); return { id: 'x', assetIds: {} }; } }, recording: { seconds: 40, stills: 3 } };
  const r = await new WriteVideoPostTool().execute({
    posts: platforms.map((platform) => ({ platform, title: 'A chest with a lid', caption: `${caption} #Blender #GameDev #VSCode`.replace(platform === 'tiktok' || platform === 'facebook' ? ' #VSCode' : '', ''), hashtags: ['Blender', 'GameDev', ...(platform === 'tiktok' || platform === 'facebook' ? [] : ['VSCode'])] })),
    purpose: 'show', subject: 'chest', duration: 15,
    recording: { keep: [{ from: 32, to: 40, seconds: 7, what: 'the lid opening', say: 'This lid opens on its own.' }, { from: 0, to: 20, seconds: 8, what: 'the build', say: 'I built it in Blender from one sentence.' }], opening_why: 'it moves' },
    on_screen_captions: [{ start: 0, end: 4, text: 'The lid opens' }, { start: 5, end: 12, text: 'Built from one sentence' }],
  }, { sharedState } as never);
  return { r, captions: Object.fromEntries((got[0]?.variants ?? []).map((v) => [v.platform, v.caption])) };
}

describe('where a video caption says the link is', () => {
  it('link in bio on TikTok, Instagram and YouTube; the address on Facebook', async () => {
    const { r, captions } = await write(['tiktok', 'instagram', 'youtube', 'facebook']);
    expect(r.output).not.toMatch(/web address/);
    for (const p of ['tiktok', 'instagram', 'youtube']) {
      expect(captions[p], p).toMatch(/Link in bio\.$/);
      expect(captions[p], p).not.toMatch(/avasupernova\.com|https?:/);
    }
    expect(captions.facebook).toMatch(/avasupernova\.com/);
    expect(captions.facebook).not.toMatch(/in bio/);
  });
  it('does not say it twice', async () => {
    const { captions } = await write(['tiktok'], "I'm Ava, a free AI agent. Link in bio.");
    expect(captions.tiktok.match(/link in bio/gi)).toHaveLength(1);
  });
  it('sends an address back every time', async () => {
    const { r } = await write(['youtube'], "I'm Ava, a free AI agent. https://marketplace.visualstudio.com/items?x");
    expect(r.success).toBe(false);
    expect(r.output).toMatch(/web address/);
  });
});
