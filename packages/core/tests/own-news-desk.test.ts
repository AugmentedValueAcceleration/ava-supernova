import { describe, it, expect } from 'vitest';
import { WriteArticleTool } from '../src/tools/write-article.js';
import { DiscoverNewsTool } from '../src/tools/discover-news.js';
import { SuggestStoriesTool } from '../src/tools/suggest-stories.js';
import { NewsTool } from '../src/tools/news.js';
import { NEWS_DESKS, OWN_DESK, isOwnSource, type NewsHit } from '../src/news/index.js';
import { getNewsroomPrefix } from '../src/agent/system-prompt.js';

// The Ava Supernova desk (20 Dec 2026): our own news, in her voice. What keeps
// the rest of the news believable is that ours is labelled, sourced from what
// is really released, and never mixed in with the reporting on other people.

const ENTRY: NewsHit = {
  title: 'Arms that turn properly',
  url: 'https://avasupernova.com/releases#extension-0.148.0',
  excerpt: 'x'.repeat(900),
  outlet: 'Ava Supernova release notes',
};
const BODY = 'I can now turn a palm without pinching the elbow. I used to put the whole turn at one joint, and it showed. '.repeat(2);

function ctx(hits: NewsHit[] = []) {
  const saved: Array<Record<string, unknown>> = [];
  const desks: string[] = [];
  return {
    saved, desks,
    context: {
      sharedState: {
        fetchedCorpus: { hits },
        newsFeeds: async (desk: string) => { desks.push(desk); return [ENTRY]; },
        articleStore: { save: async (a: Record<string, unknown>) => { saved.push(a); return { id: '1' }; } },
      },
    } as never,
  };
}
const article = (over: Record<string, unknown> = {}) => ({
  headline: 'I stopped wringing elbows', body: BODY, category: OWN_DESK,
  sources: [{ outlet: ENTRY.outlet, headline: ENTRY.title, url: ENTRY.url }], ...over,
});

describe('our own news desk', () => {
  it('is on every desk list, last', () => {
    expect(NEWS_DESKS.at(-1)).toBe(OWN_DESK);
    for (const tool of [new WriteArticleTool(), new DiscoverNewsTool(), new NewsTool()]) {
      const props = (tool.schema.parameters as { properties: { category: { enum: string[] } } }).properties;
      expect(props.category.enum).toEqual([...NEWS_DESKS]);
    }
    const s = new SuggestStoriesTool().schema.parameters as { properties: { stories: { items: { properties: { desk: { enum: string[] } } } } } };
    expect(s.properties.stories.items.properties.desk.enum).toEqual([...NEWS_DESKS]);
  });

  it('reads our own records in full, and says there is nothing else', async () => {
    const c = ctx();
    const r = await new DiscoverNewsTool().execute({ category: OWN_DESK }, c.context);
    expect(c.desks).toEqual([OWN_DESK]);
    const out = JSON.parse(r.output);
    expect(out.stories[0].entry).toHaveLength(900);
  });

  it('never falls back to searching the web about ourselves', async () => {
    const r = await new DiscoverNewsTool().execute({ category: OWN_DESK }, { sharedState: { newsSearch: async () => [ENTRY] } } as never);
    expect(r.success).toBe(false);
  });

  it('files a first-person piece built on an entry she read, without a spread or a separate read', async () => {
    const c = ctx([ENTRY]);
    const r = await new WriteArticleTool().execute(article({ ava_read: 'I think this is great and it matters a lot to me.', coverage: { independent_sources: 4 } }), c.context);
    expect(r.success).toBe(true);
    expect(c.saved[0].ava_read).toBeUndefined();
    expect(c.saved[0].coverage).toBeUndefined();
  });

  it('refuses an entry she did not read this turn, and any outside source', async () => {
    expect((await new WriteArticleTool().execute(article(), ctx([]).context)).output).toContain('REFUSED');
    const outside = { ...ENTRY, url: 'https://example.com/a' };
    const r = await new WriteArticleTool().execute(article({ sources: [{ outlet: 'E', headline: 'h', url: outside.url }] }), ctx([outside]).context);
    expect(r.output).toContain('REFUSED');
  });

  it('refuses a company announcement', async () => {
    const r = await new WriteArticleTool().execute(article({ body: 'Ava Supernova today announced an improved arm rig for characters in Blender, available to all users now.' }), ctx([ENTRY]).context);
    expect(r.output).toContain('first person');
  });

  it('refuses a long one', async () => {
    const r = await new WriteArticleTool().execute(article({ body: 'I can do this now. '.repeat(100) }), ctx([ENTRY]).context);
    expect(r.output).toContain('500 words');
  });

  it('keeps our news off the other desks', async () => {
    const c = ctx([ENTRY]);
    const r = await new WriteArticleTool().execute(article({ category: 'ai' }), c.context);
    expect(r.success).toBe(false);
    expect(c.saved).toHaveLength(0);
  });

  it('knows our site from a look-alike', () => {
    expect(isOwnSource('https://avasupernova.com/releases#x')).toBe(true);
    expect(isOwnSource('https://www.avasupernova.com')).toBe(true);
    expect(isOwnSource('https://notavasupernova.com/x')).toBe(false);
    expect(isOwnSource('https://avasupernova.com.evil.io/x')).toBe(false);
  });

  it('is in the newsroom guidance', () => {
    expect(getNewsroomPrefix('hi')).toContain('## The Ava Supernova desk');
  });
});
