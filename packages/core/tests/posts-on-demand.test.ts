// Posts on demand (8 Nov 2026).
//
// "We never plan out anything, it's all done on demand." Without a day plan,
// the post itself has to carry what the plan used to: whether it was one of
// the every-day posts, which feature it promoted, his Landed mark and her
// verdict.

import { describe, it, expect } from 'vitest';
import { WritePostTool } from '../src/tools/write-post.js';
import { CheckPostsTool } from '../src/tools/check-posts.js';
import { ReviewPostTool } from '../src/tools/review-post.js';
import { ProposeBriefTool } from '../src/tools/propose-brief.js';
import { modeAllowedTools, toolPassesModeGate } from '../src/agent/agent.js';
import { ToolRegistry } from '../src/tools/tool-registry.js';
import type { ExistingPost, PostStore, SocialPostInput, PostBrief } from '../src/social/index.js';

const ctx = (store: Partial<PostStore>, extra: Record<string, unknown> = {}) =>
  ({ cwd: '.', sharedState: { postStore: { write: async () => ({ id: 'p1' }), ...store }, ...extra } }) as never;

describe('write_post records the markers', () => {
  it('passes daily and feature through to the store', async () => {
    let got: SocialPostInput | null = null;
    const r = await new WritePostTool().execute(
      { platform: 'discord', content: 'Come and build with us in the Discord.', daily: ' discord ', feature: '' },
      ctx({ write: async (p) => { got = p; return { id: 'p1' }; } }),
    );
    expect(r.success).toBe(true);
    expect(got!.daily).toBe('discord');
    expect(got!.feature).toBeNull();
  });
});

describe('check_posts shows what the room is run on', () => {
  const posts: ExistingPost[] = [
    { id: 'a', platform: 'tweet', subject: 'join the discord', createdAt: '2026-11-08T09:00:00Z', kind: 'text', daily: 'discord', landed: true, verdict: 'the invite line was too soft' },
    { id: 'b', platform: 'bluesky', subject: 'talk mode', createdAt: '2026-11-08T10:00:00Z', kind: 'text', feature: 'Talk mode' },
  ];

  it('lists markers, his mark, her verdict and the ids', async () => {
    const r = await new CheckPostsTool().execute({}, ctx({ list: async () => posts }));
    expect(r.output).toMatch(/every week: discord/);
    expect(r.output).toMatch(/feature: Talk mode/);
    expect(r.output).toMatch(/he posted it/);
    expect(r.output).toMatch(/your verdict: the invite line was too soft/);
    expect(r.output).toMatch(/id: a/);
    expect(r.output).toMatch(/Every-week posts in this window: discord\./);
    expect(r.output).toMatch(/Features promoted in this window: Talk mode\./);
  });

  it('says none when no every-day post went out', async () => {
    const r = await new CheckPostsTool().execute({}, ctx({ list: async () => [posts[1]] }));
    expect(r.output).toMatch(/Every-week posts in this window: none\./);
  });
});

describe('review_post', () => {
  it('records her verdict on the posts named', async () => {
    let seen: [string[], string] | null = null;
    const r = await new ReviewPostTool().execute(
      { ids: ['a', ' b '], verdict: 'Strong hook, weak close.' },
      ctx({ review: async (ids, v) => { seen = [ids, v]; return 2; } }),
    );
    expect(r.success).toBe(true);
    expect(seen).toEqual([['a', 'b'], 'Strong hook, weak close.']);
  });

  it('refuses an empty verdict', async () => {
    const r = await new ReviewPostTool().execute({ ids: ['a'], verdict: '  ' }, ctx({ review: async () => 1 }));
    expect(r.success).toBe(false);
  });

  it('says so when the host cannot record one', async () => {
    const r = await new ReviewPostTool().execute({ ids: ['a'], verdict: 'fine' }, ctx({}));
    expect(r.success).toBe(false);
    expect(r.output).toMatch(/cannot record a verdict/);
  });

  it('reports unknown ids rather than claiming success', async () => {
    const r = await new ReviewPostTool().execute({ ids: ['zz'], verdict: 'fine' }, ctx({ review: async () => 0 }));
    expect(r.success).toBe(false);
  });
});

describe('the brief carries the markers to the writing turn', () => {
  it('keeps daily and feature on the brief', async () => {
    let got: PostBrief | null = null;
    const r = await new ProposeBriefTool().execute({
      subject: 'star the repo', argues: 'a', audience: 'b', angle: 'c', form: 'd', mustLand: 'e', reasoning: 'f', daily: 'star_repo',
    }, { cwd: '.', sharedState: { briefStore: { propose: async (b: PostBrief) => { got = b; } } } } as never);
    expect(r.success).toBe(true);
    expect(got!.daily).toBe('star_repo');
    expect(got!.feature).toBeUndefined();
  });
});

describe('the room no longer plans the day', () => {
  it('offers review_post and none of the planning tools', () => {
    const social = modeAllowedTools('social')!;
    expect(social.has('review_post')).toBe(true);
    expect(social.has('check_posts')).toBe(true);
    for (const gone of ['suggest_beats', 'day_plan_read', 'day_plan_write', 'day_plan_item_status', 'day_plan_review']) {
      expect(social.has(gone)).toBe(false);
    }
  });
});

// Posts about us (22 Dec 2026): a stranger has to be able to tell whose it is.
describe('a post about us names Ava', () => {
  const store = () => {
    const got: SocialPostInput[] = [];
    return { got, c: ctx({ write: async (p) => { got.push(p); return { id: 'p1' }; } }) };
  };
  const base = { platform: 'tweet', hashtags: ['MealPrep'] };
  const LINK = 'Install her free: https://marketplace.visualstudio.com/items?itemName=augmentedvalueacceleration.ava-supernova';

  it('sends a nameless one back once, then lets his choice through', async () => {
    const { got, c } = store();
    const args = { ...base, purpose: 'show', content: 'A shelf is a test, not a list. #MealPrep', first_reply: LINK };
    const first = await new WritePostTool().execute(args, c);
    expect(first.success).toBe(false);
    expect(first.output).toMatch(/never says whose this is/);
    expect(got).toHaveLength(0);
    expect((await new WritePostTool().execute(args, c)).success).toBe(true);
  });

  it('the name alone is not enough: she says what she is', async () => {
    const { c } = store();
    const r = await new WritePostTool().execute({ ...base, purpose: 'show', content: "I'm Ava, free and open source. #MealPrep", first_reply: LINK }, c);
    expect(r.output).toMatch(/never says what she is/);
  });

  it('a link or a tag is not a name', async () => {
    const { c } = store();
    const r = await new WritePostTool().execute({ ...base, purpose: 'join', content: 'Star it: https://x.com/Ava #Ava', first_reply: LINK }, c);
    expect(r.output).toMatch(/never says whose this is/);
  });

  it('records the kind, and catches a missing kind through the feature', async () => {
    const { got, c } = store();
    expect((await new WritePostTool().execute({ ...base, purpose: 'show', content: "I'm Ava, a free AI agent for VS Code. #MealPrep", first_reply: LINK }, c)).success).toBe(true);
    expect(got[0].purpose).toBe('show');
    const r = await new WritePostTool().execute({ ...base, platform: 'bluesky', feature: 'Recipe shelves', content: 'Shelves fill themselves. #MealPrep' }, c);
    expect(r.success).toBe(false);
  });

  it('leaves useful posts, news, Reddit and Discord alone', async () => {
    const { c } = store();
    const ok = async (a: Record<string, unknown>) => (await new WritePostTool().execute(a, c)).success;
    expect(await ok({ ...base, purpose: 'useful', content: 'Freeze rice flat. #MealPrep' })).toBe(true);
    expect(await ok({ ...base, platform: 'bluesky', purpose: 'news', content: 'Europe has 3% of the compute. #AI', hashtags: ['AI'] })).toBe(true);
    expect(await ok({ platform: 'reddit', purpose: 'show', title: 'How I rigged an arm', content: 'The forearm rolls.' })).toBe(true);
    expect(await ok({ platform: 'discord', purpose: 'join', content: 'Stream tonight.' })).toBe(true);
  });
});

// A tool on no mode's list passes the gate in EVERY mode. Taking the planning
// tools off the Posts list on 8 Nov therefore opened them everywhere (found
// 22 Dec 2026). Anything new here must be put on a mode's list, or named below
// because every mode is meant to have it.
describe('no tool is open in every mode by accident', () => {
  it('only the known ones pass a gate that lists nothing', () => {
    const registry = new ToolRegistry();
    registry.registerBuiltins();
    const open = registry.getSchemas().map(s => s.function.name)
      .filter(n => toolPassesModeGate(n, new Set(), 'social')).sort();
    expect(open).toEqual(['conversation_recall', 'memory_delete', 'profile_lookup', 'self_inspect']);
  });
});

// Where the link goes (22 Dec 2026): in the first reply on X and Bluesky, in
// the post on LinkedIn and Facebook.
describe('the link is where it belongs', () => {
  const LINK = 'Install her free: https://marketplace.visualstudio.com/items?itemName=augmentedvalueacceleration.ava-supernova';
  const run = async (args: Record<string, unknown>, twice = false) => {
    const got: SocialPostInput[] = [];
    const c = ctx({ write: async (p) => { got.push(p); return { id: 'p1' }; } });
    let r = await new WritePostTool().execute({ hashtags: ['AI'], purpose: 'show', ...args }, c);
    const first = r;
    if (twice) r = await new WritePostTool().execute({ hashtags: ['AI'], purpose: 'show', ...args }, c);
    return { first, r, got };
  };
  const body = "I'm Ava, a free AI agent for VS Code. #AI";

  it('X and Bluesky: a reply with a link goes through and is saved', async () => {
    for (const platform of ['tweet', 'bluesky']) {
      const { r, got } = await run({ platform, content: body, first_reply: LINK });
      expect(r.success).toBe(true);
      expect(got[0].firstReply).toBe(LINK);
    }
  });

  it('sends back a missing reply, a link in the post and "link in bio", in one go', async () => {
    const { first, got } = await run({ platform: 'tweet', content: `${body} Link in bio. avasupernova.com` });
    expect(first.success).toBe(false);
    expect(first.output).toMatch(/link in the post/);
    expect(first.output).toMatch(/link in bio/);
    expect(first.output).toMatch(/needs a `first_reply`/);
    expect(got).toHaveLength(0);
  });

  it('raises each thing once, then his word wins', async () => {
    const { r, got } = await run({ platform: 'tweet', content: body }, true);
    expect(r.success).toBe(true);
    expect(got[0].firstReply).toBeNull();
  });

  it('a marked gap counts as a link; a reply without one does not', async () => {
    expect((await run({ platform: 'bluesky', content: body, first_reply: 'Watch here: [STREAM LINK]' })).r.success).toBe(true);
    expect((await run({ platform: 'bluesky', content: body, first_reply: 'Watch here' })).r.success).toBe(false);
  });

  it('a reply over the limit is always refused', async () => {
    expect((await run({ platform: 'tweet', content: body, first_reply: `${LINK} ${'x'.repeat(280)}` }, true)).r.success).toBe(false);
  });

  it('LinkedIn and Facebook need it in the post, and never keep a reply', async () => {
    expect((await run({ platform: 'linkedin', content: body })).r.success).toBe(false);
    const { r, got } = await run({ platform: 'facebook', content: `${body} ${LINK}`, first_reply: LINK });
    expect(r.success).toBe(true);
    expect(got[0].firstReply).toBeNull();
  });

  it('useful posts, building posts and news need no link', async () => {
    for (const purpose of ['useful', 'building', 'news']) {
      expect((await run({ platform: 'tweet', purpose, content: body })).r.success).toBe(true);
    }
  });
});
