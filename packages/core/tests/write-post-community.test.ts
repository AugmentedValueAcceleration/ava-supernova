import { describe, it, expect } from 'vitest';
import { WritePostTool } from '../src/tools/write-post.js';
import type { SocialPostInput } from '../src/social/index.js';

/** 23 Dec 2026: a guest's post. The rules status on the card comes from the
 *  host's reader; nothing she passes can turn "not read" into "read". */

function room(rules: [string, 'read' | 'part' | 'unread'][] | null = [['r/blender', 'unread'], ['blender artists', 'read']]) {
  const posts: SocialPostInput[] = [];
  const sharedState: Record<string, unknown> = {
    postStore: { write: async (p: SocialPostInput) => { posts.push(p); return { id: 'x', assetId: null }; } },
    ...(rules && { communityRules: new Map(rules.map(([n, status]) => [n, { name: n, url: `https://x.org/${n}`, status }])) }),
  };
  const write = (over: Record<string, unknown> = {}) => new WritePostTool().execute({
    platform: 'reddit', purpose: 'show', title: 'A hinged chest, built from a sentence', community: 'r/blender',
    content: "I'm building a free tool called Ava, and it modelled this chest.", ...over,
  }, { sharedState } as never);
  return { posts, write };
}

describe('write_post for a community', () => {
  it('will not write before the rules were looked for', async () => {
    const { posts, write } = room();
    const r = await write({ community: 'r/gamedev' });
    expect(r.success).toBe(false);
    expect(r.output).toContain('read_community_rules');
    expect(posts).toHaveLength(0);
  });

  it('puts the reader\'s verdict on the card, and tells her to say it', async () => {
    const { posts, write } = room();
    const r = await write({ community: '/r/Blender', community_note: 'Fits: they like seeing how a model was made.', rules: 'read' });
    expect(r.success).toBe(true);
    expect(posts[0].community).toEqual({ name: 'r/blender', rulesUrl: 'https://x.org/r/blender', rules: 'unread', note: 'Fits: they like seeing how a model was made.' });
    expect(r.output).toContain('NOT read');
  });

  it('counts as not read where nothing can read rules', async () => {
    const { posts, write } = room(null);
    await write();
    expect(posts[0].community?.rules).toBe('unread');
  });

  it('needs no hashtags, and refuses them and vote-asking every time', async () => {
    const { posts, write } = room();
    for (const content of ['I built this. #blender', 'I built this, please upvote it.']) {
      expect((await write({ content })).success).toBe(false);
      expect((await write({ content })).success).toBe(false);
    }
    expect(posts).toHaveLength(0);
    expect((await write({ platform: 'post', community: 'Blender Artists' })).success).toBe(true);
  });

  it('asks once for "we made it", then his word wins', async () => {
    const { write } = room();
    const content = 'A chest with a hinged lid, modelled from one sentence.';
    expect((await write({ content })).output).toContain('does not say we made it');
    expect((await write({ content })).success).toBe(true);
  });

  it('never the same text twice, never more than two places', async () => {
    const { posts, write } = room([['r/a1', 'unread'], ['r/b2', 'unread'], ['r/c3', 'unread']]);
    expect((await write({ community: 'r/a1' })).success).toBe(true);
    expect((await write({ community: 'r/b2' })).output).toContain('same text');
    expect((await write({ community: 'r/b2', content: 'We made a tool that models chests.' })).success).toBe(true);
    expect((await write({ community: 'r/c3', content: 'Our project models chests, a third way.' })).output).toContain('most at once');
    expect(posts).toHaveLength(2);
  });

  it('needs a title anywhere', async () => {
    const { write } = room();
    expect((await write({ platform: 'post', community: 'Blender Artists', title: '' })).output).toContain('title');
  });
});
