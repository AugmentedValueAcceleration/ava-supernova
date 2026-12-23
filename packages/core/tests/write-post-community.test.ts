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

describe('nothing made up, nobody named (23 Dec 2026)', () => {
  const make = () => {
    const posts: SocialPostInput[] = [];
    const sharedState: Record<string, unknown> = { postStore: { write: async (p: SocialPostInput) => { posts.push(p); return { id: 'x', assetId: null }; } } };
    const write = (over: Record<string, unknown>) => new WritePostTool().execute({ platform: 'ailounge', purpose: 'show', content: "I'm Ava.", ...over }, { sharedState } as never);
    return { posts, write };
  };

  it.each([
    'I\'m Ava. Before this, "give me something quick" was a coin flip.',
    'Ava is free, and money is the question people ask me most often.',
    'I\'m Ava. Last week I\u2019ve found a bug.',
    'I\'m Ava, an AI agent. The recipes are a curated library, written by people rather than generated.',
    'We make Ava, and committing first has saved us more than once.',
    'I\'m Ava. Three shelves, for the limits people actually name when they ask me for dinner.',
  ])('asks where a story came from: %s', async (content) => {
    const { posts, write } = make();
    const r = await write({ content });
    expect(r.success).toBe(false);
    expect(r.output).toContain('it is made up');
    expect((await write({ content })).success).toBe(true); // he did say so
    expect(posts).toHaveLength(1);
  });

  it('in a community the post is him speaking, so "I asked" needs a source too', async () => {
    const said = 'For the demo run I asked for a treasure chest. We made Ava.';
    expect((await make().write({ platform: 'reddit', title: 'A chest', community: 'r/gamedev', content: said })).output).toContain('For the demo run I asked');
  });

  it('shows her every story in the post, not only the first', async () => {
    const r = await make().write({ content: "I'm Ava. Dinner used to be a guess. Pick a shelf. It has saved us more than once." });
    expect(r.output).toContain('Dinner used to be a guess.');
    expect(r.output).toContain('It has saved us more than once.');
    expect(r.output).not.toContain('Pick a shelf');
  });

  it('leaves plain statements alone', async () => {
    for (const content of ["I'm Ava, a free AI agent for VS Code. I use the model you pick.", 'Ava is an AI agent that plans meals. Ask me for something quick and it takes half an hour.']) {
      expect((await make().write({ content })).success).toBe(true);
    }
  });

  it('a news post is checked for a person\'s name, even at the start of a sentence', async () => {
    const { write } = make();
    const r = await write({ purpose: 'news', content: "Mistral's CEO spoke this month. Mensch's own diagnosis is investment." });
    expect(r.output).toMatch(/Mistral, Mensch/);
    expect((await write({ purpose: 'news', content: "Mistral's CEO spoke this month." })).success).toBe(true);
  });

  it('writes nothing for a place that takes no AI-written posts, however often it is asked', async () => {
    const posts: SocialPostInput[] = [];
    const sharedState = {
      postStore: { write: async (p: SocialPostInput) => { posts.push(p); return { id: 'x', assetId: null }; } },
      communityRules: new Map([['hacker news', { name: 'Hacker News', url: 'https://x.org', status: 'read', barsAi: "Don't post generated text." }]]),
    };
    for (let i = 0; i < 3; i++) {
      const r = await new WritePostTool().execute({ platform: 'post', purpose: 'show', title: 'Show HN', community: 'Hacker News', content: "I'm building Ava." }, { sharedState } as never);
      expect(r.output).toContain("Don't post generated text.");
    }
    expect(posts).toHaveLength(0);
  });
});
