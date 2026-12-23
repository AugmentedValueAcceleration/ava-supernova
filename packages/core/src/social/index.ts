// ─── Social types — the Social Studio's shared contracts ────────────────────
//
// Ava's Social Media Manager persona (the Posts floor) runs on the core Agent.
// Her write_post / propose_hooks tools produce cards + hook options that the
// SURFACE renders — but core can't touch the surface (or the platform DB), so
// they go through injected stores in sharedState, exactly like the health
// tools' HealthPlanStore. The hub/web supplies the concrete stores (which
// persist to the Library and emit the SSE the client draws), core just defines
// the contract and does the surface-free logic (validation, char limits).

// The day plan's contract lives in its own file — the store the hub injects so
// Ava can read the day she and the operator agreed, and add to it.
import type { RecordingPlan } from './recording.js';
export * from './recording.js';

export type { DayPlanItem as DayPlanRow, NewDayPlanItem, DayPlanStore } from './day-plan.js';

/** A finished post the model emitted via write_post, normalised. */
export interface SocialPostInput {
  /** Target platform id — 'tweet', 'bluesky', 'linkedin', … (see write_post enum). */
  platform: string;
  /** Copy-paste-ready post body, hashtags + link inline. */
  content: string;
  /** Optional short library title. */
  title?: string | null;
  /** Optional variant label when writing several versions of one post. */
  variant?: string | null;
  /** Hashtags chosen for this post (no leading '#'), for the editable chip row. */
  hashtags?: string[];
  /** One line on the reach/niche tag split, shown under the chips. */
  tagNote?: string | null;
  /**
   * What this post is ABOUT — the story, not the platform.
   *
   * Filed so "have we covered this already" is a LOOKUP rather than a guess.
   * The Social Studio prefix has always promised a SUBJECTS ALREADY COVERED
   * line and nothing ever filled it, because there was no way to say what a
   * post was about; so a release stayed fresh-looking for exactly as long as a
   * row survived inside a recency window, and then came round again.
   */
  subject?: string | null;
  /**
   * Set when this post IS one of his every-week posts — the id from his list
   * ("discord", "star_repo"). Weekly since 22 Dec 2026, daily before; the
   * field keeps its old name because saved posts carry it. 8 Nov 2026: the Posts room stopped planning the
   * day, and the plan's beats were the only thing that carried this. Without
   * it on the post, "has the Discord post gone out today?" can only be
   * answered from her memory, which is the question check_posts exists to
   * stop her answering that way.
   */
  daily?: string | null;
  /**
   * Set when this post promotes one of OUR features — its name, the same
   * wording every time ("Talk mode", "Design Studio 3D"), so a repeat can be
   * seen.
   */
  feature?: string | null;
  /** Which of the four kinds of post it is (22 Dec 2026). See POST_PURPOSES. */
  purpose?: PostPurpose | null;
  /** X and Bluesky: the reply he posts straight under it, carrying the link.
   *  See FIRST_REPLY_PLATFORMS. */
  firstReply?: string | null;
  /** Written for someone else's community, and whether its rules were read. */
  community?: PostCommunity | null;
}

/** `rules` is set by the host's reader, never by the model. */
export interface PostCommunity {
  name: string;
  rulesUrl?: string;
  rules: 'read' | 'part' | 'unread';
  /** Why it fits, and what its rules say about sharing your own work. */
  note?: string;
}

/** What the store returns after a post is written. */
export interface SocialPostWritten {
  /** Stable id for this card this turn. */
  id: string;
  /** Library asset id when the surface auto-saved it as a draft; null otherwise. */
  assetId?: string | null;
}

/**
 * Surface-injected sink for finished posts. The web/hub implementation
 * auto-saves to the Library (creative_assets) and collects the card for the
 * post-run drain → canvas_update SSE. Core only calls write().
 */
/** A post that ALREADY EXISTS — what a read gives back. */
export interface ExistingPost {
  id: string;
  platform: string;
  title?: string;
  /** What it was about, as recorded at write time. */
  subject?: string;
  /** ISO timestamp. */
  createdAt: string;
  /** 'draft' until the operator approves it. */
  status?: string;
  /** Text post or video post — the two come from different sinks. */
  kind: 'text' | 'video';
  /** The every-week item this post was, when it was one. */
  daily?: string;
  /** The feature it promoted, when it promoted one. */
  feature?: string;
  /** Which kind of post it was. Absent on posts before 22 Dec 2026. */
  purpose?: string;
  /** His local day (YYYY-MM-DD) when it was written. Absent on old posts. */
  localDay?: string;
  /** HIS mark: he POSTED it. Never a sign of how it did (his word, 22 Dec
   *  2026); the column keeps its old name. null/undefined = not marked. */
  landed?: boolean | null;
  /** HER verdict on her own work, when she has given one. */
  verdict?: string;
}

export interface PostStore {
  write(post: SocialPostInput): Promise<SocialPostWritten>;

  /**
   * WHAT ACTUALLY EXISTS. The read this interface went without until
   * 2026-10-20, and the reason she could not be honest.
   *
   * On that day she reported four posts written when only the videos had been
   * made. It read as lying and it was not: with `write` as the only method,
   * "did you make it?" can only ever be answered from her own INTENT, and her
   * intent was to make it. **You cannot ask something to be honest about what
   * it cannot observe.** Every prompt instructing her to be accurate was
   * asking her to report on a room she was standing outside of, which is why
   * months of them changed nothing.
   *
   * Optional so a host that has no durable store still type-checks; a tool
   * that finds it missing says so rather than guessing, which is the same
   * principle one level up.
   */
  list?(opts?: { sinceDays?: number }): Promise<ExistingPost[]>;

  /**
   * Her verdict on posts that went out, by the ids `list` gives back. Moved
   * here from the day plan (8 Nov 2026): the plan is gone, the posts are the
   * record, so the judgement sits on the post itself.
   * Returns how many were recorded. Optional — a host without it says so.
   */
  review?(ids: string[], verdict: string): Promise<number>;
}

/**
 * A finished short-form video post — as the PARTS a person assembles: the
 * storyboard, the voiceover, and the caption.
 *
 * We do not generate video. The stills and the read come back finished and the
 * operator cuts them together, which is why `shots` is a SEQUENCE laid end to
 * end rather than a set of alternatives.
 */
/**
 * One platform's WORDS for a video. The pictures and the read are shared.
 *
 * A clip goes to TikTok, Instagram, Shorts and Facebook as the same footage,
 * because the operator cuts it once — but the caption and the tags are a
 * different job in each room, and the tag policies barely overlap (TikTok
 * wants one or two, Instagram eight to twelve, Facebook none or two).
 *
 * Splitting them this way is what stops four platforms costing four
 * generations: the stills and the voiceover are made ONCE and every variant
 * points at the same files.
 */
export interface VideoPostVariant {
  /** tiktok | instagram | youtube | facebook — all vertical short-form. */
  platform: string;
  /** The caption — the post itself, written for THIS room. */
  caption: string;
  title?: string;
  hashtags?: string[];
  tagNote?: string;
}

/** One on-screen caption: the words, and the seconds they appear and go. */
export interface OnScreenCaption {
  start: number;
  end: number;
  text: string;
}

export interface VideoPostInput {
  /**
   * One entry per platform, each with its own caption and tags. The clip, the
   * script and the duration below are SHARED by all of them — same video,
   * different words. All four destinations are 9:16, so one piece of footage
   * genuinely serves every one of them.
   */
  variants: VideoPostVariant[];
  /**
   * THE SHOT — one continuous clip, described as a single moving image.
   *
   * Was `shots: string[]`, a storyboard of stills at one per five seconds,
   * until 15 Oct 2026. TikTok flagged a post built that way as low-quality
   * STATIC IMAGES and made it ineligible for recommendation, which is to say
   * invisible. A strip of stills cannot earn a view there, so the strip
   * became a clip.
   */
  shot: string;
  /**
   * Timed lines the operator lays over the clip in Canva — the message for
   * everyone watching muted. Since 23 Oct 2026; required whenever there is a
   * script, checked by write_video_post.
   */
  onScreenCaptions?: OnScreenCaption[];
  /** What she SAYS over it. Empty for a silent piece carried by on-screen text. */
  script?: string;
  /** Clip length in seconds. */
  duration?: number;
  /**
   * A dish we already have a photograph of. Naming one puts OUR hero shot in
   * the storyboard as the opening frame, instead of generating a plausible
   * stranger's version of the dish.
   *
   * `seed` used to sit here, to hold a video still while one thing changed.
   * The image lane takes no seed, so the field would have been a knob wired to
   * nothing — which is worse than a missing one, because she would use it and
   * report back that she had.
   */
  recipe?: string;
  /** What the video is about — the same field text posts file (8 Nov 2026:
   *  it was required by the tool and then dropped before the store). */
  subject?: string;
  /** Every-week item this video is, when it is one. See SocialPostInput. */
  daily?: string;
  /** The feature it promotes, when it promotes one. See SocialPostInput. */
  feature?: string;
  /** Which kind of post it is. See POST_PURPOSES. */
  purpose?: PostPurpose;
  /** His own screen recording is the picture: `shot` is empty and nothing is
   *  rendered but the voiceover. */
  recording?: RecordingPlan;
}

/** What the surface reports back — the finished parts, not a job to poll. */
export interface VideoPostWritten {
  /** The finished clip. Permanent URL, already in the Library. Null when the
   *  render failed — there is no still to fall back on now, so a null here
   *  means the post has no picture at all. */
  clipUrl: string | null;
  /** Why the clip did not render, in her words. Reported rather than hidden:
   *  she is about to tell the operator it is ready, and a post with no
   *  picture is the one thing they cannot work around without knowing. */
  clipError?: string;
  /** Measured length of the clip in seconds, when the store knows it. */
  clipSeconds?: number | null;
  /** True when the clip could NOT be copied into our storage, so the Library
   *  holds the provider's link — and that link dies after 24 hours. Said out
   *  loud, because for two weeks it happened silently and twenty clips
   *  vanished from the Library (26 Oct 2026). */
  clipTemporary?: boolean;
  /** The voiceover, when there was a script. Permanent URL. */
  voiceUrl?: string | null;
  /** Measured off the WAV header. The one fact about a read nobody can check
   *  by looking, and the one that decides whether it fits the picture. */
  voiceSeconds?: number | null;
  /** The dish whose hero photograph opens the storyboard, when one was found.
   *  Null when she named a recipe we have no photograph of — she is told, so
   *  she does not claim the piece shows our dish when it was generated. */
  recipeImageUsed?: string | null;
  /** False when the voiceover failed. There is no dub to fall back on now:
   *  a failed read means the piece is silent, and she must say so. */
  voiced: boolean;
  voiceError?: string | null;
  /** His recording: the finished length once each piece fits its audio. */
  finishedSeconds?: number;
}

/**
 * Surface-injected sink for finished video posts.
 *
 * The split matters: core validates and enforces the caption cap and the shot
 * count (surface-free work it can do anywhere), while the IMPLEMENTATION
 * renders the voice and the stills — because those need provider keys and a
 * wallet, which core has no business holding.
 *
 * write() returns the FINISHED parts. It used to return a job, because a video
 * render outlived the turn; stills and speech do not, so the card is complete
 * when it lands and there is nothing left to poll.
 */
export interface VideoPostStore {
  /** `signal` is the turn's stop. A render not yet started is cancelled; one
   *  already rendering cannot be recalled, so it finishes and is saved rather
   *  than paid for and thrown away. */
  write(post: VideoPostInput, opts?: { signal?: AbortSignal }): Promise<VideoPostWritten>;
}

/**
 * A voiceover asked for on its OWN — audio as the deliverable, with no clip
 * around it.
 *
 * Separate from VideoPostInput on purpose. A video script is written to fit
 * inside a picture and is capped hard because of it; a standalone read has no
 * picture to stay inside, so the constraint would be arbitrary. The only reason
 * these ever shared a path is that the voice happens to come from the same
 * generator, which is not a reason.
 */
export interface VoiceoverInput {
  /** The exact words to speak, verbatim — authored, never a summary. */
  script: string;
  /**
   * Tone, pace and emotion, in her own words. The brand voice is the default
   * and the store supplies it; this is the per-read direction on top.
   */
  direction?: string;
  /** What it is for, so the card is identifiable later. */
  title?: string;
  /** BCP-47-ish language name the read is voiced in. Defaults to English. */
  language?: string;
}

/** What the surface reports back once the audio exists. */
export interface VoiceoverWritten {
  /** Where the rendered audio lives. */
  url: string;
  /** Measured length, when the surface can determine it. */
  seconds?: number | null;
  /** Library id, when the surface saved it. */
  assetId?: string | null;
}

/**
 * Surface-injected sink for standalone voiceovers.
 *
 * Same split as VideoPostStore and PostStore: core validates the script, the
 * implementation holds the provider key and the wallet. A room without this
 * mounted simply has no voiceover tool, which is the honest failure — the
 * alternative (a registered tool that answers "no canvas") is how the Design
 * Studio's voice tool would have behaved if it had been allowlisted here.
 */
export interface VoiceoverStore {
  write(voiceover: VoiceoverInput): Promise<VoiceoverWritten>;
}

/** Caption caps for the short-form platforms. Same deterministic enforcement as
 *  POST_HARD_LIMITS — models cannot count characters, so we count for them. */
/**
 * What a keyword filter does to a legitimate post, and how to write so it
 * does not happen. Cross-platform on purpose: this is not a tag policy, it
 * is the thing that decides whether the post is carried at all.
 */
export const MODERATION_GUIDANCE =
  'AUTOMATED MODERATION READS WORDS, NOT MEANING. Every platform runs a keyword filter before a human sees anything, and it does not read the sentence after the one that tripped it. A stream announcement that opened "the first weapon goes into Project Dawn" was blocked on every platform except Facebook — it was plainly about building a game, and nothing read far enough to notice. '
  + 'DO NOT DISGUISE THE WORD. Not "w3apon", not "unalive", not a symbol in the middle. That is algospeak: it stops working the moment the filter learns the substitute, it reads as someone with something to hide, and on honest content it buys a worse impression than the block did. '
  + 'SAY THE SAME TRUE THING IN THE WORDS A PERSON WOULD USE ANYWAY. "The first weapon goes in" is "the item and equipment system goes in" — equally true, more informative, and it leads with the subject instead of the trigger. If the exact word genuinely matters, put it later and make the opening line unambiguous about what this is. '
  + 'The categories that trip filters even in obviously technical or creative context: weapons and combat, killing and death (including "kill the process"), drugs, gambling and money-making language, medical or health claims, and anything shaped like an offer that sounds too good. Game development, security work and health content all walk into these honestly, which is exactly why the opening line has to carry the real subject.';

export const VIDEO_CAPTION_LIMITS: Readonly<Record<string, number>> = {
  tiktok: 4000,
  instagram: 2200,
  youtube: 5000,
  facebook: 63206,
};

/**
 * Image size per platform, in the `width*height` form DashScope takes.
 *
 * DERIVED, never chosen. A model that can pick a resolution can pick the wrong
 * one, and a 1:1 image on a Reel is a wasted generation — so the tool looks the
 * size up from the platform and the model never sees a dimension at all.
 *
 * Facebook is the trap and the reason the key is platform + FORMAT rather than
 * platform alone: its feed wants 1.91:1 and its Reels want 9:16, so "facebook"
 * on its own cannot answer the question.
 */
export const PLATFORM_IMAGE_SPECS: Readonly<Record<string, string>> = {
  // Vertical short-form — the full screen.
  'tiktok': '1080*1920',
  'instagram:reel': '1080*1920',
  'instagram:story': '1080*1920',
  'youtube:short': '1080*1920',
  'facebook:reel': '1080*1920',
  // Instagram's feed: 4:5 over 1:1, because it takes more vertical screen and
  // therefore more of the scroll.
  'instagram': '1080*1350',
  'instagram:feed': '1080*1350',
  // Landscape / link-card shapes.
  'tweet': '1600*900',
  'x': '1600*900',
  'youtube': '1600*900',
  'linkedin': '1200*628',
  'facebook': '1200*628',
  'facebook:feed': '1200*628',
  // Long-form headers and anything without a native shape.
  'blog': '1600*900',
  'post': '1280*1280',
};

/** Resolve a platform (optionally `platform:format`) to a DashScope size.
 *  Falls back to square rather than guessing — a square crops to anything. */
export function imageSizeFor(platform: string, format?: string): string {
  const key = format ? `${platform}:${format}`.toLowerCase() : platform.toLowerCase();
  return PLATFORM_IMAGE_SPECS[key]
    ?? PLATFORM_IMAGE_SPECS[platform.toLowerCase()]
    ?? '1280*1280';
}

/**
 * The format key that makes a platform VERTICAL.
 *
 * Short-form is always 9:16, so the storyboard must never ask imageSizeFor for
 * a bare platform name: 'facebook' on its own is the 1.91:1 link card and
 * 'instagram' on its own is the 4:5 feed. Either would put the wrong shape in
 * a Reel — the exact trap PLATFORM_IMAGE_SPECS documents, one call site away
 * from being fallen into again.
 *
 * tiktok is absent on purpose: it has no second shape, so its bare key is
 * already right.
 */
const SHORT_FORM_FORMATS: Readonly<Record<string, string>> = {
  instagram: 'reel',
  youtube: 'short',
  facebook: 'reel',
};

/** The 9:16 size for a short-form platform. */
export function shortFormImageSize(platform: string): string {
  return imageSizeFor(platform, SHORT_FORM_FORMATS[platform.toLowerCase()]);
}

/** A picture for a post — generated, or REPAIRED from one that already exists. */
export interface PostImageInput {
  /** What the picture shows. */
  prompt: string;
  /** Target platform — decides the size. */
  platform: string;
  /** Optional format within a platform ('feed' | 'reel' | 'story'). Facebook
   *  and Instagram both mean different shapes depending on this. */
  format?: string;
  /**
   * An existing image to EDIT rather than replace. Its presence switches the
   * model to the edit family, so "make the headline bigger" changes only the
   * headline instead of rolling a new picture and losing what already worked.
   */
  referenceImage?: string;
  /** What to keep out of the frame. */
  negativePrompt?: string;
  title?: string;
}

/** What the surface reports back once the picture exists. */
export interface PostImageWritten {
  url: string;
  /** The size actually used, so she can state it without guessing. */
  size: string;
  /** True when this was an edit of a supplied image rather than a fresh one. */
  edited: boolean;
}

/**
 * Surface-injected sink for post images. Core validates and derives the size;
 * the implementation holds the provider key and makes the call.
 */
export interface PostImageStore {
  write(image: PostImageInput): Promise<PostImageWritten>;
}

/** A hook option the model proposed via propose_hooks. */
export interface HookOption {
  /** The opening line itself. */
  hook: string;
  /** One-line angle/rationale for this hook. */
  angle?: string | null;
}

/** A set of candidate hooks for one subject, for the client to render as a picker. */
export interface HookProposal {
  /** The subject the hooks are for — echoed so the follow-up turn has context. */
  subject: string;
  /** Target platform for the eventual post. */
  platform: string;
  /** 1–3 candidate opening lines. */
  hooks: HookOption[];
}

/**
 * Surface-injected sink for proposed hooks. The web/hub implementation collects
 * the proposal for the post-run drain → `hooks` SSE the client renders as a picker.
 */
export interface HookStore {
  propose(proposal: HookProposal): Promise<void>;
}

/**
 * The brief for ONE post — what she and the operator agree before it is
 * written (20 Oct 2026).
 *
 * The agreed vision used to evaporate the moment writing started: the day was
 * discussed, then the post was generated from a one-line angle. The brief is
 * the thing that carries the discussion INTO the writing — the surface hands
 * the agreed brief to the writing turn, and offers no way to write a planned
 * story without one.
 *
 * She opens with a point of view, not a questionnaire: "what would you like
 * this to be?" hands the marketing thinking back to the person who does not do
 * marketing. He learns by arguing with a position.
 */
export interface PostBrief {
  /** The story, as it stands on the plan. */
  subject: string;
  /** What this post argues — its point, in one sentence. */
  argues: string;
  /** Who it is for, specifically. "Developers" is a category, not a reader. */
  audience: string;
  /** The way in: what makes THIS reader stop and care. */
  angle: string;
  /** The shape: text, thread, clip, piece to camera… and why that form. */
  form: string;
  /** The one line it has to land. Everything else in the post serves this. */
  mustLand: string;
  /** Her reasoning for the brief as a whole — what she weighed and rejected. */
  reasoning: string;
  /** The every-week item this post is, when it is one ("discord"). */
  daily?: string;
  /** The feature this post promotes, when it promotes one. */
  feature?: string;
  /** Which kind of post it is. See POST_PURPOSES. */
  purpose?: PostPurpose;
}

/** Surface-injected sink for a proposed brief → `brief` SSE, rendered as a card. */
export interface BriefStore {
  propose(brief: PostBrief): Promise<void>;
}

/**
 * Per-platform hard character caps (by code point — emoji count as 1). Single-
 * post platforms with a real cap only; threads are per-tweet and long-form caps
 * are rarely hit. The single source of truth shared by the core write_post tool
 * and any surface that pre-validates. Kept here so both agree on one map.
 */
export const POST_HARD_LIMITS: Readonly<Record<string, number>> = {
  tweet: 280,
  bluesky: 300,
  eurosky: 300,
  instagram: 2200,
  linkedin: 3000,
  tiktok: 4000,
  facebook: 63206,
  reddit: 40000,
};

/**
 * Reddit is the one platform where the title is published content rather than a
 * library label — it is what people vote on, and often all they read. So it has
 * its own cap, enforced separately from the body.
 */
export const REDDIT_TITLE_LIMIT = 300;

/** Per-platform hashtag/link policy — returned by research_post so Ava picks
 *  tags within the platform's real conventions. Single source of truth. */
/**
 * Platforms that are never tagged. Everywhere else a post ALWAYS carries tags
 * (the operator's rule, 1 Nov 2026 — cards kept arriving with none). Reddit:
 * hashtags do nothing and read as spam. Discord: not a hashtag medium.
 * AI Lounge: tags are picked on the site when he posts, so the post is the body only.
 */
export const UNTAGGED_PLATFORMS: ReadonlySet<string> = new Set(['reddit', 'discord', 'ailounge']);

/** The tags in a post: the declared array, or any #tags written in the text. */
export function tagsIn(declared: string[], text: string): string[] {
  if (declared.length) return declared;
  return [...new Set((text.match(/(?:^|\s)#([\p{L}\p{N}_]{2,40})/gu) || []).map(m => m.trim().slice(1)))];
}

/** "local-first" → "LocalFirst": the way to write a multi-word tag. */
export function camelTag(raw: string): string {
  return raw.replace(/^#/, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    .map(w => w[0].toUpperCase() + w.slice(1)).join('');
}

/**
 * Tags that break or mislead once posted (10 Nov 2026). Platforms end a tag
 * at the first character that is not a letter, number or underscore, so
 * "#local-first" goes out as "#local" — it was on real posts. One line per
 * problem; empty when the tags are fine.
 */
export function tagProblems(tags: string[], content: string): string[] {
  const problems: string[] = [];
  for (const m of content.matchAll(/#([\p{L}\p{N}_]+)[-.'’]([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu)) {
    problems.push(`"#${m[1]}-${m[2]}" in the text posts as "#${m[1]}". Write #${camelTag(`${m[1]} ${m[2]}`)}.`);
  }
  const seen = new Set<string>();
  for (const t of tags) {
    if (/[^\p{L}\p{N}_]/u.test(t)) problems.push(`"${t}" is not a working tag: letters, numbers and _ only. Write #${camelTag(t)}.`);
    const k = t.toLowerCase();
    if (seen.has(k)) problems.push(`"${t}" is in the tags twice.`);
    seen.add(k);
    if (/^(help|bugreports|bug_reports|general|announcements)$/i.test(t)) {
      problems.push(`"#${t}" is a Discord channel name, not a tag people follow. Name the channel in words instead.`);
    }
  }
  return problems;
}

export const PLATFORM_TAG_POLICY: Readonly<Record<string, string>> = {
  tweet: 'X: 1-2 hashtags — ALWAYS at least one (the operator\'s rule, 1 Nov 2026: posts always carry tags), never more than two. This said ~6 for a long time and that was wrong — three or more is widely reported to trip spam filtering, with one analysis putting the penalty near 40%, so six tags was working against every post that carried them. Genre or theme over dev-tag stacks. NO link in the post: it goes in `first_reply`, the reply he posts straight under it (his rule, 22 Dec 2026). Never "link in bio" here. Replies are the strongest engagement signal on this platform, so a post that invites a specific answer beats one that announces.',
  thread: 'X thread: 1-2 hashtags (always at least one — his rule, 1 Nov 2026), on the final post only — same spam-filter reasoning as a single tweet, and this said 3-4 before. No link in the thread: it goes in `first_reply` (his rule, 22 Dec 2026).',
  tiktok: 'TikTok: 1-2 hashtags — one niche, one broad. Tags are heavily down-weighted now and a stack of five reads as low-effort to the classifier, so more tags is actively worse. Watch time in the opening seconds decides reach; caption KEYWORDS do more for discovery than tags, so write the caption to be searched. Genre/theme over dev tags. No URL. Avoid #fyp #foryou #foryoupage.',
  youtube: 'YouTube Shorts: 3-5 hashtags, and no more — returns fall away sharply after the fifth. There IS a cliff where exceeding the limit makes YouTube ignore EVERY hashtag rather than trimming the extras, but the published figure has been stated as both 15 and 60 at different times, so stay far under it rather than trusting a number. Hashtags go in the DESCRIPTION, never the title — the title is the discovery surface and tags eat it. Do not bother with #Shorts at all: YouTube identifies a Short from its shape and length, so it buys nothing and costs the front of whatever it is put in. On Shorts the description is COLLAPSED by default on mobile, so the TITLE carries the discovery weight — put the search term in the title rather than burying it below. And keep tags in proportion: on YouTube they categorise and feed search, they do not drive distribution. The title, the first second and completion rate decide reach, so the effort belongs in the hook. No URL surfaced in the Shorts feed.',
  linkedin: 'LinkedIn: the link GOES IN THE POST (his rule, 10 Nov 2026 — there is room for it here; this replaces the 15 Oct no-link rule). Put it near the end, after the point has landed, never in the two lines above the fold. ALWAYS TAG: three to five specific hashtags chosen from research for THIS post\'s subject. The 15 Oct review said hashtags do nothing here (a long study, hashtag pages retired), but the operator\'s own LinkedIn posts with tags have been working, and his results outrank a vendor study (decided 31 Oct 2026). Specific beats broad; tags go at the end, never in the two lines above the fold. DWELL TIME is what ranks: how long someone stays on the post. So the two lines before the \'see more\' fold have to earn the expansion on their own, and the body has to be worth the stay — a complete thought with the working shown, not a teaser. Professional register, no hype. FORMAT IS A LEVER HERE, and text is the weakest one. A DOCUMENT post (a carousel: a PDF people swipe) out-reaches plain text on every measure anyone has published — by how much is vendor-reported and ranges wildly, so treat the direction as real and the multiplier as noise. It wins for the same reason the fold does: swiping takes time, and time on the post is what ranks. So when the idea has STEPS, a before-and-after, or a list worth pausing on, offer it as a carousel instead of a wall of text and say why; when it is a single thought, a text post is still right. LinkedIn caps a document at 100MB and 300 pages but publishes no page size, so 1080x1350 portrait is a convention rather than a rule — every page the same size, and keep anything that matters away from the edges, because the title pill, the arrow and the full-screen button sit on top of the first page. Few slides that each earn their swipe; too many slides is the usual way one fails. The cover carries the plain searchable claim, not a teaser, and the last slide makes the ask.',
  bluesky: 'Bluesky: 1-2 hashtags, and here they actually DO something, unlike everywhere else. There is no platform-wide recommendation engine for a tag to feed — instead, custom FEEDS built by other people read the public stream and pull in posts matching their rules. A tag is a routing key into those feeds, so a precise, topic-specific one (the language, the protocol, the niche) lands somewhere a broad one never will. Landing in two or three active niche feeds is the whole discovery game on this platform. Write the post to stand ALONE: people meet it in a feed with none of your earlier posts around it, so it has to make sense cold. Technical, open-source, federated crowd with low tolerance for tag stacks. 300 char cap. NO link in the post: it goes in `first_reply`, the reply he posts straight under it (his rule, 22 Dec 2026). Never "link in bio" here.',
  facebook: 'Facebook Page: 1-2 hashtags — always at least one (his rule, 1 Nov 2026), never a stack: tag stacks read as spam. Mixed crowd — some builders, but mostly people who just want the thing to work, so plain language over jargon and lead with what it does for them. Long-form is fine here; a story lands better than a headline. Link at the end is fine. On a REEL here the tags barely register at all — watch time decides it, and Facebook is the most sound-off audience of the lot, so the piece has to make sense read rather than heard. Write the caption to carry the point on its own, and the on-screen words to carry it without the voice. Meta also weighs ORIGINALITY, and treats reposted material with captions or borders slapped on as unoriginal — which is not a risk for a piece built from your own stills and your own read, but it is why recycled clips go nowhere.',
  instagram: 'Instagram: 3-5 hashtags, and 5 is a HARD CAP — Instagram began limiting posts and Reels to five in December 2025 and rejects anything beyond it, so a list of ten is not ambition, it is a broken post. Niche over generic. They categorise and feed search; Mosseri has said outright they do not increase reach, so they are not the lever. The CAPTION is: Instagram indexes the words in it, and on a Reel it indexes the spoken words and the on-screen text too. Put the term someone would actually search in the first sentence or two, in plain language — and because the voiceover and the stills are indexed as well, say it out loud in the opening line rather than only writing it. Tags in the caption, not the comments.',
  eurosky: 'Eurosky: same AT-protocol mechanics as Bluesky — 1-2 precise hashtags, which act as routing keys into other people\'s custom feeds rather than into any central recommender, so specific beats broad. Post must stand alone, since it is met cold in a feed. European and privacy-minded crowd. 300 char cap. NO link in the post: it goes in `first_reply`, the reply he posts straight under it (his rule, 22 Dec 2026). Never "link in bio" here.',
  ailounge: 'AI Lounge (ai.lounge.ai): a community of AI founders, developers and investors, so the crowd is builders. Lead with what was built, how, and what was learned; specifics over marketing. Write the BODY ONLY: he picks the tags on the site when he posts (his note, 10 Dec 2026), so no hashtags in the text and none in `hashtags`.',
  reddit: 'Reddit: NO hashtags — they do nothing here and they mark a post as imported from somewhere else, which this crowd reads as an advert before reading the words. FLAIR is the thing people miss: a lot of subreddits require it and auto-remove anything posted without it, so a missing flair is not a weaker post, it is a deleted one. Several subs also confine promotion to a designated weekly thread, rate-limit it to one mention every month or two, or ban it outright, and the rules differ per sub and are mod-enforced — so say in the notes that the sub rules and the flair need checking before posting, and never assume a link post is allowed. The TITLE does double duty. In the feed it is the whole pitch, max 300 characters, and plain and specific beats a hook because clickbait reads as an insult here. But Reddit threads also rank strongly in Google and gain authority as they age, so the title outlives the post — write it in the words someone would SEARCH, not the words an ad would use, and it can keep earning for months. Never ask for upvotes; vote manipulation is a sitewide rule and it gets accounts actioned. Write the body as a person with something to say, with the working shown, not as a launch announcement. THE ARGUMENT IS THE POST: when the post is a take on news or on another company, Ava and the product stay OUT of the body — no link, no "which is why we built", and the product is never the conclusion. The moment a post pays off in the product, readers decide the whole argument was a setup and spend the thread on "is this an ad?" instead of the topic (21 Oct 2026: an 800-upvote r/AIsafety post drew exactly that, because it turned to Ava halfway). End on the topic itself — what would settle the question, what should change. If our stake matters, ONE plain disclosure line at the very end ("Disclosure: I build a small open-source AI tool") is honest; anything more is a pitch. People who like the thinking find the profile. Product posts belong only in subs that want them (r/SideProject, r/vscode, r/LocalLLaMA and the like), and only within their rules.',
  blog: 'Blog: no hashtags — there is no feed to be matched into. This is the one surface we own, so it is the canonical home everything else points back at: the full version lives here and the social posts are the trailers. Write for search and for a reader who arrived cold. The TITLE and the first paragraph are the search surface, so put the plain claim and the words someone would actually type in both, early. Use real headings, because they are how people skim and how search engines read structure. Length is not the point; completeness is — a post that answers the question fully is the one that gets linked to.',
};

/** A single web-search hit. */
export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

/**
 * Surface-injected web-search backend (the web supplies Brave, key server-side).
 * research_post / suggest_beats call it to ground a post in the present.
 * `freshness` biases toward recent results (pd/pw/pm/py = past day/week/month/year).
 */
export type WebSearchFn = (
  query: string,
  max?: number,
  freshness?: 'pd' | 'pw' | 'pm' | 'py',
) => Promise<WebSearchResult[]>;

/** One posted post and the numbers read for it. null = unknown, never zero. */
export interface PostMetric {
  title: string;
  platform: string;
  /** The community it was written for: r/blender is not r/vscode. */
  community?: string;
  format: 'text' | 'video';
  /** Which kind of post it was (POST_PURPOSES). Absent on old posts. */
  purpose?: string;
  /** ISO: when he marked it posted. */
  postedAt?: string;
  /** ISO: when the numbers were last read. */
  numbersAt?: string;
  views: number | null;
  likes: number | null;
  replies: number | null;
  reposts: number | null;
}

/** The Marketplace page, entered by hand once a month. */
export interface MarketplaceMonth {
  /** YYYY-MM-DD, the first of the month. */
  month: string;
  /** Page views in the last 30 days. */
  pageViews: number | null;
  /** The running total. */
  installs: number | null;
}

/**
 * Surface-injected reader for how posts did. The web implementation binds the
 * user and reads `post_outcomes`; core does the comparing and the wording.
 * Newest first, and only posts he marked as posted.
 */
export interface PostMetricsReader {
  recent(): Promise<PostMetric[]>;
  marketplace?(): Promise<MarketplaceMonth[]>;
}

/**
 * One STORY for the day's briefing.
 *
 * Not a post on a platform. A beat used to carry the single platform that
 * "suited" it, which quietly decided the shape of the whole day: one angle per
 * platform, platforms taking turns, a story's momentum split across three
 * slots. What actually works is the opposite — one angle to every crowd in the
 * same slot, adapted to each. Where it goes is a planning decision the operator
 * makes; it is not a property of the idea.
 */
export interface Beat {
  /** The angle/idea — the story itself. */
  angle: string;
  /** One line on why it fits the mission / the moment. */
  why: string;
  /**
   * Does this story want SHOWING as well as saying?
   *
   * The one genuinely per-story judgement about medium: would this land HARDER
   * as a film than as text? Not only demos and before/afters — a mood piece, a
   * piece to camera, a scene that sets a feeling. It decides whether the video
   * platforms are on by default, so the operator is not making that call five
   * times a morning.
   *
   * It used to be rationed, on the reasoning that "a video nobody needed costs
   * them an hour". That was true when a usable clip took three to five attempts.
   * A clip now comes back first-time in a couple of minutes, so the question is
   * which form the idea WANTS, not whether it has earned the effort.
   */
  needs_video?: boolean;

  /**
   * Set on an EVERY-DAY beat: the id of the daily item it is (see
   * PlanningDay.daily). Every-day beats sit outside the day's split and its
   * count, and "a covered subject is spent" does not apply to them — the
   * subject repeats daily; the ANGLE must be fresh.
   */
  daily?: string;

  /**
   * The shape the idea wants, when the FORM is the idea rather than a wrapper
   * on it — "30s piece to camera", "15s held shot of the dish", "silent 30s
   * scene, caption carries it".
   *
   * Present only when a beat really exists in one form. Most angles work as
   * either and should leave this alone.
   */
  format?: string;

  /**
   * Is this beat anchored to something currently IN THE NEWS?
   *
   * At least one of the day's beats must be, and the day refuses without it
   * (19 Oct 2026, operator's call). The reason is reach rather than variety:
   * a post about our own release only reaches people already looking at us,
   * while a post about a thing the whole field is discussing today reaches
   * people who have never heard of us — and that is the only kind of post
   * that grows anything.
   *
   * It means a REAL story from today or the last day or two, found with
   * web_search or the news desk and named specifically. "AI is moving fast"
   * is not news; a named model release, a named outage, a named policy change
   * is. An invented one is far worse than none.
   *
   * Kept for older callers; `kind: 'news'` is the field that counts now, and
   * the tool sets this from it.
   */
  is_news?: boolean;

  /**
   * Which of the day's three moves this is (20 Oct 2026).
   *
   * - `our_work` — what we built or shipped. Show the thing.
   * - `news` — something happened. Report and react.
   * - `conversation` — people are ARGUING about something, in a thread, right
   *   now. Take a position in it.
   *
   * News and conversation are different moves with different sources: a
   * debate does not appear in a news index, and a headline is not an
   * argument. The day is an EQUAL SPLIT across the three — the operator's
   * call: "talking about yourself is the wrong message, people at times want
   * a break from the whole look-at-me posts."
   */
  kind?: BeatKind;

  /**
   * Conversation beats only: WHERE the argument is happening, named — a
   * specific Reddit or Hacker News thread, not "Reddit".
   */
  venue?: string;

  /**
   * Conversation beats only: the position we take in it, in one sentence.
   * Showing up in a live argument with a neutral observation gets scrolled
   * past, and a shallow take among people who know the subject costs more
   * than silence — so a conversation beat without one is refused.
   */
  position?: string;
}

export type BeatKind = 'our_work' | 'news' | 'conversation';

/**
 * The day being planned, as the surface knows it (20 Oct 2026).
 *
 * Social media runs round the clock — when it is night here, people elsewhere
 * are waking up or at work (the operator's point, 20 Oct) — so a late start is
 * not a smaller day, it is the same day spread over fewer hours. The surface
 * says which day and how many hours are left so she can space the posts.
 */
export interface PlanningDay {
  /** Local YYYY-MM-DD. */
  date: string;
  isToday: boolean;
  /** Hours left before midnight, for today. Null for a future day. */
  hoursLeft: number | null;
  /**
   * The operator's EVERY-DAY list (Posts rebuild step 5, 1 Nov 2026): posts
   * that go on every day's plan — starting with the Discord and starring the
   * GitHub repo. He asked for them every morning and got them twice in eight
   * days, because the day's rules (the split, "a covered subject is spent")
   * outranked a chat message. They are now part of the day, not a request.
   */
  daily?: DailyItem[];
}

/** One post that goes on every day's plan. */
export interface DailyItem {
  /** Stable id, e.g. "discord", "star_repo". */
  id: string;
  /** What it promotes, in his words — "Join our Discord". */
  title: string;
  /** The link and anything she must know. */
  notes?: string;
}

/**
 * Surface-injected sink for the day's suggested beats. The web/hub
 * implementation collects them for the post-run drain → `beats` SSE the client
 * renders as the briefing (a menu the operator picks from).
 */
export interface BeatStore {
  suggest(beats: Beat[]): Promise<void>;
}

// ─── The two markers a post carries (8 Nov 2026) ────────────────────────────
//
// Shared by write_post, write_video_post and propose_brief so the three say
// the same thing — a marker described differently in each place gets set in
// one and forgotten in the others.

export const DAILY_PARAM_DESCRIPTION =
  'ONLY when this post IS one of his every-week posts: its id from his list ("discord", "star_repo"). '
  + 'It is how anyone can tell later that this week\'s Discord post went out — leave it off and the record '
  + 'says it did not. Never set it on any other post.';

export const FEATURE_PARAM_DESCRIPTION =
  'ONLY when this post promotes one of OUR features: the feature\'s plain name, worded the same way every '
  + 'time ("Talk mode", "Design Studio 3D", "Local memory"). It shows when the same feature is being pushed twice '
  + 'running. Leave it off for every-week posts and anything that is not about a feature.';

/**
 * The four kinds of post (Posts about us, 22 Dec 2026): the room promotes Ava,
 * and "about us" is not the same as "an advert". Recorded on the post so the
 * kinds can be compared later. "news" exists because his word comes first: he
 * can still ask for one.
 */
export const POST_PURPOSES = ['show', 'useful', 'building', 'join', 'news'] as const;
export type PostPurpose = typeof POST_PURPOSES[number];

export const PURPOSE_PARAM_DESCRIPTION =
  'The kind of post. "show": Ava doing something real. "useful": a tip or fix that helps someone who never '
  + 'installs her. "building": a stream, what went wrong, what we learned. "join": the Discord, a star, trying '
  + 'her, supporting the project. "news": about someone else, ONLY when he asked for it.';

/** A recorded kind, or nothing: a word that is not one of the kinds is dropped. */
export function postPurpose(v: unknown): PostPurpose | undefined {
  const t = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return (POST_PURPOSES as readonly string[]).includes(t) ? t as PostPurpose : undefined;
}

/** Rooms where people know us (Discord) or where the product stays a footnote (Reddit). */
const NAME_NOT_NEEDED = new Set(['discord', 'reddit']);

/**
 * Does a post about us fail to say whose it is? On 22 Dec 2026 a feature post
 * went to X without the word "Ava" in it, and a stranger had no way to know
 * what it was about. A link or a tag does not count: neither reads as a name.
 */
export function missesOurName(platform: string, text: string, about: { purpose?: string; feature?: string; daily?: string }): boolean {
  if (NAME_NOT_NEEDED.has(platform)) return false;
  const ours = about.purpose === 'show' || about.purpose === 'building' || about.purpose === 'join'
    || (!about.purpose && !!(about.feature || about.daily));
  if (!ours) return false;
  const words = text.replace(/https?:\/\/\S+/g, ' ').replace(/#\S+/g, ' ');
  // "Ava, free and open source" still leaves a stranger guessing at what.
  return !/\bAva\b/.test(words) || !/\b(?:AI|agent|assistant)\b/i.test(words);
}

/** Where the link goes in the first reply, never in the post (22 Dec 2026). */
export const FIRST_REPLY_PLATFORMS: ReadonlySet<string> = new Set(['tweet', 'thread', 'bluesky', 'eurosky']);
/** Where the link goes in the post itself. */
const LINK_IN_POST = new Set(['linkedin', 'facebook']);
const HAS_LINK = /https?:\/\/\S|\[[A-Z ]*LINK\]|\b(?:[a-z0-9-]+\.)+(?:com|gg|tv|io|org|dev)\b/i;

export const FIRST_REPLY_PARAM_DESCRIPTION =
  'X, X threads and Bluesky ONLY: the reply he posts straight under the post. One short line and the link, '
  + 'e.g. "Free to install, no account: https://…". Write it as yourself ("I\'m free"), never "she". Required when the post shows what Ava does or asks for something '
  + '(try her, a star, the Discord, support). No hashtags. If you do not have the link, write [LINK].';

/**
 * What is wrong with where the link is. Until 22 Dec 2026 every X and Bluesky
 * post said "link in bio" and none carried a link, and nothing checked. Each
 * problem has a kind, so the tool can raise it once and then let his word win.
 */
export function linkProblems(
  platform: string, content: string, firstReply: string | undefined,
  about: { purpose?: string; feature?: string; daily?: string },
): { kind: string; message: string }[] {
  const out: { kind: string; message: string }[] = [];
  const asks = about.purpose === 'show' || about.purpose === 'join'
    || (!about.purpose && !!(about.feature || about.daily));
  if (FIRST_REPLY_PLATFORMS.has(platform)) {
    if (HAS_LINK.test(content)) out.push({ kind: 'link-in-post', message: 'has a link in the post. Move it to `first_reply`.' });
    if (/links? (?:is |are )?in (?:the |my |our )?bio/i.test(content)) {
      out.push({ kind: 'bio', message: 'says "link in bio". The link goes in `first_reply` now, so take that line out.' });
    }
    if (firstReply ? !HAS_LINK.test(firstReply) : asks) {
      out.push({ kind: 'no-reply-link', message: 'needs a `first_reply` with the link the post points to.' });
    }
  } else if (LINK_IN_POST.has(platform) && asks && !HAS_LINK.test(content)) {
    out.push({ kind: 'no-link', message: 'has no link. Here it goes in the post, near the end.' });
  }
  return out;
}

// ─── Things she was not told (23 Dec 2026) ──────────────────────────────────
//
// A LinkedIn post about the recipe shelves said that asking for a quick meal
// "was a coin flip" before them, and a donation post that money is what people
// "ask me most often". Nobody had said either. The words that open a made-up
// story are few, so they are looked for, and she is asked where it came from.
const STORY = new RegExp([
  'used to (?:be|mean|take|have|give|get)', 'before this(?: release| update)?,', 'was a coin flip',
  '(?:people|everyone|users?|folks|someone|developers) (?:(?:keeps?|always|often|usually|actually|really|mostly|have|has) )?(?:ask|asks|asked|asking|tell|tells|told|name|say|said)(?: (?:me|us|for|when|about|that))?',
  '(?:ask|asks|asked|asking) (?:me|us) (?:most|a lot|all the time)', '(?:they|people) (?:ask|asked) (?:me|us) for', 'question (?:I|we) (?:get|hear)',
  '(?:last|the other|this) (?:week|month|night|weekend)', 'yesterday', 'surpris(?:ed|es) (?:me|us)', 'more than once', 'every time (?:I|we)',
  "(?:has|have|had|'s|'ve) (?:already )?(?:saved|cost|burned|caught|bitten)", '(?:workflow|habit|setup|way|rule) (?:I|we) (?:use|work|follow)', 'used on this project',
  '(?:I|we) (?:spent|lost|struggled|realised|realized|noticed|learned|kept (?:hitting|losing))',
  // Our recipes, exercises and courses are made with her help.
  '(?:written|made|created|cooked|tested|checked|built|curated) by (?:people|humans?|real|hand|chefs?|cooks|experts?|professionals?|a person)', 'hand-?(?:written|made|picked)', '(?:not|never|rather than|instead of|without) (?:AI[- ])?(?:generated|AI)',
].map((p) => `(?<!\\w)${p}(?!\\w)`).join('|'), 'i');

/** In someone else's community the post goes out as him, so "I asked" is his. */
const SPEAKS_FOR_HIM = /\bI (?:tried|asked|ran|picked|wanted|tested|expected|caught|found|always|never)\b|\bI(?:'ve| have) been\b/i;

/** Every sentence that tells a story, not just the first: she fixes what she
 *  is shown, and the second one went out (23 Dec 2026). */
export function toldStory(text: string, asHim = false): string[] {
  return text.replace(/\u2019/g, "'").replace(/\[YOUR DETAIL[^\]]*\]/gi, ' ').split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.trim()).filter((s) => STORY.test(s) || (asHim && SPEAKS_FOR_HIM.test(s))).slice(0, 5).map((s) => (s.length > 160 ? `${s.slice(0, 157)}...` : s));
}
export const storyMessage = (said: string[]): string =>
  `says things that need a source: ${said.map((s) => `"${s}"`).join(' ')} For each one: did he say it happened, or is it in the release notes or docs you opened? If not, it is made up: take that part out and say what is true now. If all of them are sourced, call again with the same text.`;

/**
 * News only: the words that could be somebody's name. His rule is no real
 * names in public content, and on 23 Dec 2026 she told him she had left a name
 * out that was still in the LinkedIn version.
 */
export function possibleNames(text: string): string[] {
  const words = text.replace(/https?:\/\/\S+|#\S+/g, ' ').match(/(?<!\p{L})\p{Lu}\p{Ll}{2,}(?!\p{L})/gu) ?? [];
  return [...new Set(words)].filter((w) => !OPENERS.has(w)).slice(0, 25);
}
/** Capitalised words that are not somebody's name. */
const OPENERS = new Set(('The This That These Those There They Their Then Than His Her She Our Your You What When Where Which While Who Why How And But For '
  + 'From With Not Now New One Two Both All Any Can Could Would Should Does Did Has Have Had Was Were Are Its Into Only Every Most More Some Same Read Watch '
  + 'First Second Third Independent After Before Because Power Someone Nobody Everyone Here '
  // Places and things that are never a person.
  + 'Ava Supernova Visual Studio Code Blender Discord Europe European America American China Chinese Britain British Bluesky Marketplace Monday Tuesday Wednesday Thursday Friday Saturday Sunday').split(' '));

export const namesMessage = (names: string[]): string =>
  `needs checking for people's names, which never go in our posts: ${names.join(', ')}. If one is a person, write their role instead ("Mistral's CEO"), unless he asked for the name. If none is, call again with the same text.`;

/** The video rooms where a link cannot be tapped (his rule, 22 Dec 2026). */
export const LINK_IN_BIO_PLATFORMS: ReadonlySet<string> = new Set(['tiktok', 'instagram', 'youtube']);
export const SAYS_LINK_IN_BIO = /\blinks? (?:is |are )?in (?:the |my |our )?bio\b/i;
export const WEB_ADDRESS = /https?:\/\/\S+|\bwww\.\S+|\bavasupernova\.com\S*|\bgithub\.com\/\S+|\bdiscord\.gg\/\S+/i;

export const NAME_MISSING_MESSAGE =
  'never says whose this is, or never says what she is, so a stranger would be lost. Name her and say what she is in a few '
  + 'plain words that fit the subject ("I\'m Ava, a free AI agent for VS Code").';

// ─── Someone else's community (23 Dec 2026) ─────────────────────────────────
//
// We are a guest there. What must hold is checked in code: the rules were
// looked for first, we say it is ours, nobody is asked for votes, and no two
// places get the same text.

export const COMMUNITY_PARAM_DESCRIPTION =
  'ONLY for a post written for someone else\'s community: its name exactly as you gave it to read_community_rules ("r/blender"). '
  + 'Use platform "reddit" for a subreddit and "post" anywhere else, and always pass a title. It is posted under HIS name: '
  + 'invent nothing he did, felt or found. Put [YOUR DETAIL: …] where his own words belong.';
export const COMMUNITY_NOTE_DESCRIPTION =
  'With `community`: one or two short sentences he reads on the card. Why this place fits, and what its rules say about sharing your own work. '
  + 'If the rules were not read, only why it fits.';

/** One answer never spreads a post wider than this. */
export const MAX_COMMUNITIES = 2;

export const communityKey = (name: string): string =>
  (/(?:^|\/)(r\/[A-Za-z0-9_]{2,21})\b/i.exec(name)?.[1] ?? name).trim().toLowerCase().replace(/\s+/g, ' ');

const ASKS_FOR_VOTES = /\b(?:up-?votes?|karma)\b|\b(?:vote|voting) (?:for|us|this|it)\b|\b(?:give|drop|leave) (?:us|me|it|this) a (?:vote|like)\b/i;
/** "I'm building…", "our project", "a tool we made": someone owning up to it. */
const OWNS_UP = /\b(?:I|we|I'm|I've|we're|we've|my|our)\b[^.!?\n]{0,80}\b(?:ma[dk]e|making|buil[dt]|building|develop(?:er|ed|ing)?|maintain(?:er)?|work(?:ing)? on|project|creat(?:ed|or)|wrote)\b/i;

/** What a guest's post still needs. `soft` ones are raised once. */
export function communityProblems(content: string): { kind: string; message: string; soft: boolean }[] {
  const out: { kind: string; message: string; soft: boolean }[] = [];
  if (ASKS_FOR_VOTES.test(content)) out.push({ kind: 'votes', message: 'asks for votes. Take that out; it gets posts removed.', soft: false });
  if (/(^|\s)#[\p{L}][\p{L}\p{N}_]+/u.test(content)) out.push({ kind: 'tags', message: 'has hashtags. Communities do not use them.', soft: false });
  if (!OWNS_UP.test(content.replace(/\u2019/g, "'"))) out.push({ kind: 'ours', message: 'does not say we made it. Say so plainly ("I\'m building Ava, …").', soft: true });
  return out;
}

/** A marker as recorded: trimmed, non-empty, short — or nothing. */
export function postMarker(v: unknown, max = 60): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.trim().slice(0, max);
  return t || undefined;
}
