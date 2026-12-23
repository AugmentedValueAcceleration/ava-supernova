import { describe, it, expect } from 'vitest';
import { PostPerformanceTool, MIN_TO_COMPARE } from '../src/tools/post-performance.js';
import type { PostMetric, PostMetricsReader } from '../src/social/index.js';

/** 23 Dec 2026: real numbers on posts. The tool decides whether there is
 *  enough to compare, so a ranking out of three posts is never on offer. */

const post = (over: Partial<PostMetric> = {}): PostMetric => ({
  title: 'A post', platform: 'tweet', format: 'text', purpose: 'show',
  postedAt: '2026-12-01T10:00:00Z', numbersAt: '2026-12-08T10:00:00Z',
  views: null, likes: null, replies: null, reposts: null, ...over,
});
const run = async (posts: PostMetric[], months?: Awaited<ReturnType<NonNullable<PostMetricsReader['marketplace']>>>, args = {}) => {
  const postMetricsReader: PostMetricsReader = { recent: async () => posts, ...(months && { marketplace: async () => months }) };
  return new PostPerformanceTool().execute(args, { sharedState: { postMetricsReader } } as never);
};
const many = (n: number, over: Partial<PostMetric>) => Array.from({ length: n }, () => post(over));

describe('post_performance', () => {
  it('says too few to tell on three posts, and offers no comparison', async () => {
    const r = await run([post({ likes: 9 }), post({ likes: 1, purpose: 'news' }), post({ likes: 0, purpose: 'useful' })]);
    expect(r.output).toMatch(/TOO FEW TO TELL/);
    expect(r.output).not.toMatch(/Enough to compare/);
    expect(r.output).toContain('0 likes'); // a real zero is shown
  });

  it('compares two kinds only when each has enough settled posts', async () => {
    const r = await run([...many(MIN_TO_COMPARE, { likes: 10 }), ...many(MIN_TO_COMPARE, { likes: 2, purpose: 'news' })]);
    expect(r.output).toMatch(/likes, the middle post of each kind: show 10 \(5 posts\), news 2 \(5 posts\)/);
    const short = await run([...many(MIN_TO_COMPARE, { likes: 10 }), ...many(MIN_TO_COMPARE - 1, { likes: 2, purpose: 'news' })]);
    expect(short.output).toMatch(/TOO FEW TO TELL/);
  });

  it('never pools platforms, or text with video', async () => {
    const r = await run([
      ...many(3, { likes: 5 }), ...many(3, { likes: 5, platform: 'bluesky' }),
      ...many(3, { likes: 5, platform: 'facebook' }), ...many(3, { likes: 5, platform: 'facebook', format: 'video' }),
    ]);
    expect(r.output).toContain('X (3)');
    expect(r.output).toContain('Facebook (3)');
    expect(r.output).toContain('Facebook video (3)');
    expect(r.output.match(/TOO FEW TO TELL/g)).toHaveLength(4);
  });

  it('leaves numbers read too soon out of the comparison', async () => {
    const r = await run([...many(MIN_TO_COMPARE, { likes: 10 }), ...many(MIN_TO_COMPARE, { likes: 0, purpose: 'news', numbersAt: '2026-12-01T12:00:00Z' })]);
    expect(r.output).toContain('still climbing');
    expect(r.output).toMatch(/TOO FEW TO TELL/);
  });

  it('calls a blank unknown, not bad', async () => {
    const r = await run([post(), post(), post({ likes: 3 })]);
    expect(r.output).toMatch(/2 more posted with none: unknown, not bad/);
    expect((await run([post()])).output).toMatch(/unknown, not bad/);
  });

  it('gives the Marketplace months without crediting a post', async () => {
    const r = await run([], [{ month: '2026-12-01', pageViews: 58, installs: null }]);
    expect(r.output).toContain('2026-12: 58 page views in 30 days, installs unknown');
    expect(r.output).toMatch(/never credit one post, never rule one out/);
  });

  it('narrows to one platform, and takes "X"', async () => {
    const r = await run([post({ likes: 1 }), post({ likes: 1, platform: 'bluesky' })], undefined, { platform: 'X' });
    expect(r.output).toContain('X (1)');
    expect(r.output).not.toContain('Bluesky');
  });

  it('fails out loud when the read fails', async () => {
    const r = await new PostPerformanceTool().execute({}, { sharedState: { postMetricsReader: { recent: async () => { throw new Error('down'); } } } } as never);
    expect(r.success).toBe(false);
    expect(r.output).toContain('down');
  });
});
