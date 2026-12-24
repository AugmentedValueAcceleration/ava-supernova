/**
 * The mode tags, in one place.
 *
 * A mode announces itself by a literal bracket tag at the head of the USER's
 * message — `[Plan Mode]`, `[Write Mode]`. Everything downstream reads that
 * tag: which tools the turn may use, which personas run, what the saved
 * conversation is called, which mode the captured dataset row is labelled.
 *
 * Until this file existed, nine hand-written copies of that list disagreed
 * with each other, and the disagreements were invisible because nothing
 * fails when a list is short — it just quietly does less:
 *
 * - `dataset/capture.ts` knew 5 tags where the agent knew 11, so Write,
 *   Desktop, Health, Design, Social and Newsroom turns were all captured
 *   with `mode: 'work'`. Six modes of training data labelled as code.
 * - The extension sidebar's strip list carried the LEGACY `[Security Mode]`
 *   spelling and not the live `[Security Audit Mode]`, so a restored
 *   security conversation showed the user the whole internal briefing where
 *   their own message should have been. Same for Write, Health and Design.
 *
 * So this is a leaf: it imports nothing, which is what lets the Node hosts,
 * the browser bundles and the IDE's sidecar all read the same list instead
 * of each keeping a copy. Same pattern as `auto/routing-modes.ts`.
 *
 * Adding a mode means adding one entry here. If you find yourself typing a
 * bracket tag anywhere else in the codebase, that is the bug.
 */

/**
 * Every mode that answers to a tag.
 *
 * Core carried three different `AvaMode` unions before this — 6 modes in
 * dataset/capture.ts, 10 in dataset/events.ts, 7 in memory/types.ts — none
 * of them agreeing and none of them complete. This is the one that matches
 * what the agent actually detects.
 */
export type AvaModeId =
  | 'work' | 'plan' | 'chat' | 'brainstorm' | 'write' | 'teach'
  | 'security' | 'desktop' | 'health' | 'design' | 'social' | 'news'
  | 'pantry' | 'gym' | 'classroom'
  // A room with the making taken away — same tools minus everything that
  // produces an artefact, so she can be asked about a mistake without
  // answering it by making something. See TALKING_MODE_SUFFIX in agent.ts.
  | 'social:talking'
  // Code mode with the Talk switch on — reading, searching and the web stay,
  // nothing that changes the project runs. Verbal planning (1 Nov 2026).
  | 'work:talking'
  // The Creative Studio with its own Talk switch on (17 Dec 2026).
  | 'design:talking'
  // The Learning and Health rooms with theirs on (24 Dec 2026): she answers and
  // explains; no lesson, course or plan is made, marked or changed.
  | 'teach:talking' | 'health:talking'
  // The library desks with their Talk switch on (19 Dec 2026): reading and
  // checking stay; writing, revising and proposing are withheld.
  | 'classroom:talking' | 'gym:talking' | 'pantry:talking' | 'news:talking';

export interface ModeTag {
  /** Canonical mode id — the key used by MODE_ALLOWED_TOOLS, personas and the dataset. */
  readonly mode: AvaModeId;
  /** The spelling written into new messages. Exactly one per mode. */
  readonly tag: string;
  /**
   * Historical spellings. Still detected and stripped so old transcripts
   * read correctly, but never emitted.
   */
  readonly legacyTags?: readonly string[];
}

export const MODE_TAGS: readonly ModeTag[] = [
  // Code mode. It carried a tag once, lost it, and spent the intervening
  // months as the untagged default — which is why its tool allowlist never
  // ran. `[Work Mode]` was still sitting in the sidebar's strip list and in
  // SCAFFOLD_TAGS under "legacy" the whole time.
  { mode: 'work', tag: '[Work Mode]' },
  // The Talk switch next to Send. Its own tag rather than a flag on the
  // message, so everything that already reads tags — the tool gate, the
  // Builder hand-off, the persona ceiling, the strip lists — reads this too.
  { mode: 'work:talking', tag: '[Work Mode: Talk]' },
  { mode: 'plan', tag: '[Plan Mode]' },
  { mode: 'chat', tag: '[Chat Mode]' },
  // [Brainstorm Room]: the same mode in its own room (plan 2026-11-17-brainstorm) —
  // brainstorm tools, and the conversation belongs to the room, not the main chat.
  { mode: 'brainstorm', tag: '[Brainstorm Mode]', legacyTags: ['[Brainstorm Room]'] },
  { mode: 'write', tag: '[Write Mode]' },
  { mode: 'teach', tag: '[Teach Mode]' },
  { mode: 'teach:talking', tag: '[Teach Mode: Talk]' },
  { mode: 'security', tag: '[Security Audit Mode]', legacyTags: ['[Security Mode]'] },
  { mode: 'desktop', tag: '[Desktop Automation Mode]' },
  { mode: 'health', tag: '[Health Room]' },
  { mode: 'health:talking', tag: '[Health Room: Talk]' },
  { mode: 'design', tag: '[Design Studio]' },
  { mode: 'design:talking', tag: '[Design Studio: Talk]' },
  { mode: 'social', tag: '[Social Studio]' },
  { mode: 'news', tag: '[Newsroom]' },
  // The two desks. Untagged until 2026-09-18, so both fell through to code
  // mode and were handed every tool in the registry (~120) to find their
  // dozen in; in the Pantry the model then announced read_recipe "can't be
  // called" while holding it. A desk gets its own list, like the Newsroom.
  { mode: 'pantry', tag: '[Pantry]' },
  { mode: 'gym', tag: '[Gym]' },
  // The third desk — the curated course library. 20 Sep 2026.
  { mode: 'classroom', tag: '[Classroom]' },
];

/**
 * Scaffolding that must be peeled off a stored message but that never meant
 * a mode.
 *
 * `[Learning Room]` survives in saved transcripts and in the
 * conversation-surface mapping, but no prefix function emits it and no
 * mode answers to it. Detecting it would silently change which tools an old
 * conversation replays with, so it strips and nothing more.
 *
 * `[Language]` opened every message the extension saved in a language other
 * than English until 24 Dec 2026 (see withNoteAfterTag). Those chats still have
 * to show the person's words, not the briefing.
 */
export const SCAFFOLD_ONLY_TAGS: readonly string[] = ['[Learning Room]', '[Language]'];

/** Every spelling that can appear at the head of a stored user message. */
export const ALL_SCAFFOLD_TAGS: readonly string[] = [
  ...MODE_TAGS.flatMap((m) => [m.tag, ...(m.legacyTags ?? [])]),
  ...SCAFFOLD_ONLY_TAGS,
];

/**
 * Add a host's own note (the reply language, the open document) to a message
 * without hiding which mode it is in.
 *
 * Every reader looks for the tag at the very start. The extension put its
 * language note in front of it, so in any language but English no mode or room
 * was recognised from July to 24 Dec 2026: Plan could edit files, Talk held
 * nothing back, and lessons were routed as code. The note goes after the tag.
 */
export function withNoteAfterTag(text: string, note: string): string {
  if (!note) return text;
  const tag = ALL_SCAFFOLD_TAGS.find((t) => text.startsWith(t));
  return tag ? `${tag}\n${note}\n\n${text.slice(tag.length).trimStart()}` : `${note}\n\n${text}`;
}

/** The tag a surface should write for this mode, or null if the mode has none. */
export function tagForMode(mode: string): string | null {
  return MODE_TAGS.find((m) => m.mode === mode)?.tag ?? null;
}

/**
 * The mode a message announces, or null if it carries no tag.
 *
 * Null is not "unknown" — every mode including code now tags itself, so an
 * untagged message is one that predates tagging or came from a surface that
 * doesn't set modes (the CLI). Callers that need a mode regardless should
 * read null as 'work', which is what the agent and the coordinator both do.
 */
export function modeForTaggedText(text: string): AvaModeId | null {
  for (const m of MODE_TAGS) {
    if (text.startsWith(m.tag)) return m.mode;
    for (const legacy of m.legacyTags ?? []) {
      if (text.startsWith(legacy)) return m.mode;
    }
  }
  return null;
}
