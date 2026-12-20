// ─── The desks ───────────────────────────────────────────────────────────────
//
// Every news category, once. Four tools used to carry their own copy of this
// list, and the reader's tool (`news`) had drifted to names the site dropped
// months ago, so asking for a category quietly found nothing.
//
// Ids MUST match NEWS_CATEGORIES on the web (news-categories.ts) and the hub.

/** The desk that is about us. */
export const OWN_DESK = 'ava-supernova';

/** Where our own records live. A source here is us talking about ourselves. */
const OWN_HOST = /^https?:\/\/(?:[a-z0-9-]+\.)*avasupernova\.com(?:[/?#:]|$)/i;

/** The desks that report on the world: read from other newsrooms' front pages. */
export const WORLD_DESKS = [
  'world', 'ai', 'technology', 'open-source', 'security-privacy',
  'business', 'science', 'health', 'food', 'education', 'sport',
] as const;

/** Our own news is short: people came for the world's. She aims for 300 words. */
export const OWN_MAX_WORDS = 420;

/** All of them, ours last: World News leads, we don't. */
export const NEWS_DESKS: readonly string[] = [...WORLD_DESKS, OWN_DESK];

export function isOwnSource(url: string): boolean {
  return OWN_HOST.test(url.trim());
}

/**
 * What is wrong with an article for the Ava Supernova desk, or null.
 *
 * The other desks are trusted because they report on other people with their
 * evidence attached. This one is us talking about ourselves, so its rules are
 * different and are checked rather than asked for:
 *
 *   - every source is one of our own published records, read THIS turn: so a
 *     plan, or a feature she half-remembers, cannot reach the page;
 *   - it is in her own voice (his call, 20 Dec 2026): first person;
 *   - it is short;
 *   - no coverage spread and no separate read: nobody else reported it, and the
 *     whole piece is already hers.
 */
export function ownDeskProblem(
  article: { headline: string; body: string; sources: Array<{ url: string }> },
  seenUrls: ReadonlySet<string>,
): string | null {
  const unseen = article.sources.filter((s) => !isOwnSource(s.url) || !seenUrls.has(s.url));
  if (unseen.length > 0) {
    return (
      'REFUSED: this desk only reports what we have already released, and ' +
      `${unseen.length} of your sources is not one of our records read this turn: ${unseen.map((s) => s.url).join(', ')}. ` +
      `Call discover_news with category "${OWN_DESK}", and cite the entries that come back, copying their URLs exactly. If it is not in there, it is not released, so it does not run.`
    );
  }
  if (!/\b(?:I|I'm|I've|I'd|I'll|I’m|I’ve|I’d|I’ll|me|my)\b/.test(article.body)) {
    return 'REFUSED: this desk is written in your own voice, and nothing in the body is in the first person. Tell it as yourself ("I can now…", "I used to get this wrong…"), not as a company announcement.';
  }
  const words = article.body.trim().split(/\s+/).length;
  if (words > OWN_MAX_WORDS) {
    return `REFUSED: ${words} words, and our own news stops at ${OWN_MAX_WORDS}. Aim for about 300. Keep the one idea that matters to the reader and drop the rest, rather than squeezing every release in.`;
  }
  return null;
}
