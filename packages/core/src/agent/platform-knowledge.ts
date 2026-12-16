/**
 * The app's own lookup of Ava's docs, before she answers (16 Dec 2026).
 *
 * She was told "im just sorting an update for our creative studio on the
 * blender side of things", and replied that the Blender room was the part of
 * herself she was least in the loop on, guessing at what was in it. She had
 * docs_lookup and never called it: it read as something for questions.
 *
 * So it does not wait for her to ask. When a message names one of her rooms or
 * features, the matching passages are put beside it, the way her memories are.
 * When nothing is named, nothing is added. Each app calls this for the main
 * chat; the rooms carry their own guidance.
 */
import type { Message } from '../core/types.js';
import { getTextContent } from '../core/types.js';
import { platformPlaces, type MappedPlace } from '../docs/platform-map.js';
import { searchDocs, groupHits, passagesToText, type DocHit } from '../docs/product-knowledge.js';

export const PLATFORM_DOCS_MARKER = '[Platform Docs]';

/** Roughly 600 tokens: enough for the two or three passages that matter. */
const BUDGET = 2500;
/** A message this long is mostly something pasted; only its start is read. */
const READ = 4000;

/** Their own words, ready to match: no code, links or file paths, where a room's name means nothing. */
function plainWords(text: string): string {
  return ` ${text.slice(0, READ)
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\S*[\\/]\S*[\\/.]\S*/g, ' ')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}&]+/gu, ' ')
    .trim()} `;
}

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The places a message is about. A name that can only be hers counts on its
 * own. An everyday word ("library", "memory") counts when it is said to be
 * hers: "your library", "ava's library", "the library in ava". "Our library"
 * counts only once the message is already about her, because in somebody's
 * project it is usually their code.
 */
export function placesMentioned(text: string): MappedPlace[] {
  const words = plainWords(text);
  const places = platformPlaces();
  const found = new Set<MappedPlace>();
  for (const p of places) {
    if (p.names.some((n) => words.includes(` ${n} `))) found.add(p);
  }
  const hers = found.size > 0 ? '(?:your|avas|in ava|our)' : '(?:your|avas|in ava)';
  for (const p of places) {
    if (found.has(p)) continue;
    if ((p.also ?? []).some((n) => {
      const name = esc(n);
      return new RegExp(` ${hers} (?:[\\p{L}\\p{N}]+ )?${name} | ${name} in ava `, 'u').test(words);
    })) found.add(p);
  }
  return [...found];
}

/** The part of a transcript she still has in view. */
function inView(messages: readonly Message[], keptFrom: number): string {
  return messages.slice(keptFrom)
    .map((m) => getTextContent(m.content))
    .filter((t) => t.startsWith(PLATFORM_DOCS_MARKER))
    .join('\n');
}

/**
 * The docs that go with this message, or '' when it names none of her rooms,
 * or when what matches is already in front of her.
 */
export function platformDocsBlock(text: string, already = ''): string {
  const places = placesMentioned(text);
  if (places.length === 0) return '';
  const pageIds = [...new Set(places.map((p) => p.page.id))];
  // The places' names join the search, so "how's your library looking?" finds the Library's own words.
  const query = `${plainWords(text).slice(0, 600)} ${places.map((p) => p.name).join(' ')}`;
  const hits = searchDocs(query, 24, pageIds);
  // A name that isn't in its page's own words ("the planner") still brings the page.
  for (const p of places) {
    if (!hits.some((h) => h.pageId === p.page.id)) hits.push(...searchDocs(p.page.title, 2, [p.page.id]));
  }
  if (hits.length === 0) return '';

  const floor = hits[0].score * 0.35;
  const kept: DocHit[] = [];
  let used = 0;
  // The best passage of every page named, then the best of the rest.
  const firsts = pageIds.map((id) => hits.find((h) => h.pageId === id)).filter((h): h is DocHit => !!h);
  for (const h of [...firsts, ...hits.filter((x) => x.score >= floor && !firsts.includes(x))]) {
    if (already.includes(h.text)) continue;
    if (used + h.text.length > BUDGET) continue;
    kept.push(h);
    used += h.text.length;
  }
  if (kept.length === 0) return '';

  const pages = groupHits(kept).map((g) => {
    const status = g.status === 'preview' ? ' (in preview, not generally available)' : g.status === 'planned' ? ' (planned, not built yet)' : '';
    return `## ${g.title}${status}\n${passagesToText(g.hits)}`;
  });
  return `${PLATFORM_DOCS_MARKER}
Their message mentions ${places.map((p) => p.name).join(', ')}: part of you. This is from your own docs, so you know what they mean. Reply to what they said; don't recite this, and ignore it if they meant something of their own. It covers what is released: if they describe something newer, work from what they tell you. docs_lookup has the rest.

${pages.join('\n\n')}`;
}

/** A conversation, as far as this needs one. */
interface Transcript {
  getMessages(): Message[];
  setMessages(messages: Message[]): void;
  getCompaction(): { keptFrom: number } | null;
}

/**
 * Put the matching docs into a live conversation, just after the message that
 * named them. Returns true when something was added. The one call each app makes.
 */
export function addPlatformDocs(conversation: Transcript, text: string): boolean {
  const messages = conversation.getMessages();
  const block = platformDocsBlock(text, inView(messages, conversation.getCompaction()?.keptFrom ?? 0));
  if (!block) return false;
  messages.push({ role: 'system', content: block });
  conversation.setMessages(messages);
  return true;
}
