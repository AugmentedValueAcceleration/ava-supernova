import type { Tool, ToolResult, ToolExecutionContext, ToolRiskLevel } from './types.js';
import type { FunctionSchema } from '../providers/types.js';
import { POST_HARD_LIMITS, REDDIT_TITLE_LIMIT, type PostStore, type SocialPostInput, MODERATION_GUIDANCE, UNTAGGED_PLATFORMS, tagsIn, tagProblems, DAILY_PARAM_DESCRIPTION, FEATURE_PARAM_DESCRIPTION, PURPOSE_PARAM_DESCRIPTION, POST_PURPOSES, NAME_MISSING_MESSAGE, missesOurName, FIRST_REPLY_PLATFORMS, FIRST_REPLY_PARAM_DESCRIPTION, linkProblems, postMarker, postPurpose, COMMUNITY_PARAM_DESCRIPTION, COMMUNITY_NOTE_DESCRIPTION, MAX_COMMUNITIES, communityKey, communityProblems, toldStory, storyMessage, possibleNames, namesMessage, type PostCommunity } from '../social/index.js';

/**
 * Emit a finished social post to the Social Studio canvas — one call per post.
 * The card render + Library auto-save happen in the surface-injected
 * `postStore` (sharedState); this tool does the surface-free work: validate the
 * body and enforce the platform's hard character cap deterministically (LLMs
 * can't count reliably), rejecting an over-limit post with the exact overage so
 * Ava trims and re-calls in the same turn instead of shipping something that
 * won't publish.
 */
export class WritePostTool implements Tool {
  readonly name = 'write_post';
  readonly description =
    'Emit a finalized social media post to the Social Studio canvas. Call this ONCE PER POST — for 4 variants, call it 4 times. Never write post content in your narration; only call this tool. Your reply stays brief narration ("Wrote 3 Monday tweets — see canvas").';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'write_post',
    description:
      MODERATION_GUIDANCE + ' Emit a finalized social media post to the Social Studio canvas. Call this ONCE PER POST. When you generate 4 post variants, call write_post 4 times. Never write post content in your narration — only call this tool. Your text reply should be brief narration ("Wrote 3 Monday tweets — see canvas").',
    parameters: {
      type: 'object',
      properties: {
        platform: {
          type: 'string',
          enum: ['tweet', 'linkedin', 'thread', 'facebook', 'instagram', 'bluesky', 'eurosky', 'reddit', 'discord', 'ailounge', 'youtube', 'tiktok', 'producthunt', 'blog', 'post'],
          description: 'Target platform. "tweet" for X, "bluesky" for Bluesky (300 char cap), "tiktok" for TikTok, "youtube" for YouTube Shorts, "ailounge" for AI Lounge (body only, no tags). "post" only if none of the above fit.',
        },
        content: { type: 'string', description: 'The finalized post content, ready to publish. Include the hashtags inline per the platform tag policy, and the link inline on LinkedIn and Facebook; on X and Bluesky the link goes in first_reply — content must be copy-paste ready.' },
        title: { type: 'string', description: 'Short title for the library (e.g. "Monday Motivation v1"). Auto-generated if omitted — EXCEPT on Reddit, where the title is published content, is REQUIRED, caps at 300 characters, and does most of the work of the post.' },
        subject: { type: 'string', description: 'What this post is ABOUT, in 2-5 words — the STORY, not the platform and not the format. "recipe shelves", "Blender model checks", "Unreal stream tonight". ALWAYS set it. It is how you find out later whether we have already covered something: a subject you did not record is a story you will offer again in a fortnight as though it were new. The SAME story going to four platforms takes the SAME subject — that is the point, it is one story.' },
        first_reply: { type: 'string', description: FIRST_REPLY_PARAM_DESCRIPTION },
        variant: { type: 'string', description: 'Optional variant label when writing multiple versions of the same post (e.g. "punchy", "deeper", "hopeful").' },
        hashtags: { type: 'array', items: { type: 'string' }, description: 'The hashtags you chose for this post (the same ones present in content), so the UI can show them as an editable chip row. Pulled from research_post and kept within the platform tag policy. Omit for platforms that take no tags (e.g. blog).' },
        tag_note: { type: 'string', description: 'One short line on why these tags — e.g. "#buildinpublic + #aitools for reach, #localfirst niche". Shown under the chips.' },
        daily: { type: 'string', description: DAILY_PARAM_DESCRIPTION },
        feature: { type: 'string', description: FEATURE_PARAM_DESCRIPTION },
        purpose: { type: 'string', enum: [...POST_PURPOSES], description: PURPOSE_PARAM_DESCRIPTION },
        community: { type: 'string', description: COMMUNITY_PARAM_DESCRIPTION },
        community_note: { type: 'string', description: COMMUNITY_NOTE_DESCRIPTION },
      },
      required: ['platform', 'content', 'purpose'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const store = context.sharedState?.postStore as PostStore | undefined;
    if (!store) {
      return {
        success: false,
        output: 'Post storage is not available in this context. The host must inject `postStore` into shared state.',
      };
    }

    const platform = ((args.platform as string | undefined) || '').trim();
    // A call with no platform used to be filed as "post" and land as a stray
    // extra card (10 Nov 2026: Qwen Flash dropped the field on a set of three).
    if (!platform) {
      return { success: false, output: 'write_post needs `platform` (tweet, bluesky, linkedin, facebook, …). Nothing was written; call it again with the platform.' };
    }
    const content = ((args.content as string | undefined) || '').trim();
    if (!content || content.length < 2) {
      return { success: false, output: 'write_post requires non-empty content.' };
    }

    // A post for someone else's community. The host keeps what its rules reader
    // found; with none (no reader here) the rules count as not read.
    const communityName = postMarker(args.community, 80);
    const rulesSeen = context.sharedState?.communityRules as Map<string, { name: string; url: string; status: PostCommunity['rules']; barsAi?: string }> | undefined;
    const written = (context.sharedState?.communityPosts as Map<string, string> | undefined) ?? new Map<string, string>();
    let community: PostCommunity | null = null;
    if (communityName) {
      if (context.sharedState) context.sharedState.communityPosts = written;
      const key = communityKey(communityName);
      const rules = rulesSeen?.get(key);
      if (rulesSeen && !rules) {
        return { success: false, output: `Look at the rules first: call read_community_rules for ${communityName}, then write_post again with the same community name. Nothing was written.` };
      }
      if (rules?.barsAi) {
        return { success: false, output: `${rules.name} does not take posts written with AI. Its own page says: "${rules.barsAi}" So nothing was written, and nothing should be. Tell him that in a line, and that he can write one himself. If he asked for this place by name, write nothing in its stead: offer one other place and let him choose.` };
      }
      if (!written.has(key) && written.size >= MAX_COMMUNITIES) {
        return { success: false, output: `That is ${MAX_COMMUNITIES} communities already, which is the most at once. Nothing was written; tell him about this one in a line if it matters.` };
      }
      const same = content.replace(/\s+/g, ' ').toLowerCase();
      if ([...written].some(([k, text]) => k !== key && text === same)) {
        return { success: false, output: 'That is the same text you wrote for the other community. Write it for the people in this one. Nothing was written.' };
      }
      if (!postMarker(args.title)) return { success: false, output: 'A community post needs a title: a plain statement in the words someone there would search. Call write_post again with one.' };
      community = {
        name: rules?.name ?? communityName,
        ...(rules?.url && { rulesUrl: rules.url }),
        rules: rules?.status ?? 'unread',
        ...(typeof args.community_note === 'string' && args.community_note.trim() && { note: args.community_note.trim().slice(0, 400) }),
      };
    }

    // Deterministic char-limit enforcement — count by code point (emoji = 1),
    // reject over-limit with the exact overage so Ava trims and re-calls.
    const hardLimit = POST_HARD_LIMITS[platform];
    if (hardLimit) {
      const len = Array.from(content).length;
      if (len > hardLimit) {
        const over = len - hardLimit;
        return {
          success: false,
          output:
            `This ${platform} post is ${len} characters — ${over} over the ${hardLimit} limit. ` +
            `Trim ${over}+ characters and call write_post again. Keep the hook and the point; cut ` +
            `filler, not substance. (Hashtags and any link count toward the limit.)`,
        };
      }
    }

    // The first reply is its own post, with the same cap. Only X and Bluesky
    // have one: anywhere else it is dropped, because the link is in the post.
    const firstReply = FIRST_REPLY_PLATFORMS.has(platform) && typeof args.first_reply === 'string'
      ? args.first_reply.trim() : '';
    const replyLimit = POST_HARD_LIMITS[platform === 'thread' ? 'tweet' : platform];
    if (firstReply && replyLimit && Array.from(firstReply).length > replyLimit) {
      return {
        success: false,
        output: `The first_reply is ${Array.from(firstReply).length} characters, over the ${replyLimit} limit. One short line and the link; call write_post again.`,
      };
    }

    // Reddit's title is not a library label — it is the headline people vote on,
    // and a Reddit post without one is not a post. Enforced here rather than left
    // to the prompt, so the failure is a corrective message Ava can act on.
    if (platform === 'reddit') {
      const title = ((args.title as string | undefined) || '').trim();
      if (!title) {
        return {
          success: false,
          output:
            'A Reddit post needs a title — on Reddit the title is published content, not a library ' +
            'label. It is what people vote on and often all they read. Write a plain, specific title ' +
            '(max 300 characters, no hashtags) and call write_post again.',
        };
      }
      const titleLen = Array.from(title).length;
      if (titleLen > REDDIT_TITLE_LIMIT) {
        const over = titleLen - REDDIT_TITLE_LIMIT;
        return {
          success: false,
          output:
            `This Reddit title is ${titleLen} characters — ${over} over the ${REDDIT_TITLE_LIMIT} limit. ` +
            `Trim ${over}+ characters and call write_post again.`,
        };
      }
    }

    const declaredTags = Array.isArray(args.hashtags)
      ? (args.hashtags as unknown[]).map(h => String(h).trim().replace(/^#/, '')).filter(Boolean)
      : [];
    // Tags written into the text count too, and are carried into the array so
    // the Library keeps them as tags rather than only as words in the body.
    const hashtags = tagsIn(declaredTags, content);
    if (!community && !UNTAGGED_PLATFORMS.has(platform) && hashtags.length === 0) {
      return {
        success: false,
        output:
          `This ${platform} post has no hashtags. Posts always carry tags (the operator's rule) — every platform ` +
          'except Reddit, Discord and AI Lounge. Pick them from research for THIS post\'s subject (research_post gives ' +
          'measured Bluesky use), within the platform tag policy, put them in the content AND in `hashtags`, ' +
          'and call write_post again.',
      };
    }

    const problems = community || UNTAGGED_PLATFORMS.has(platform) ? [] : tagProblems(hashtags, content);
    if (problems.length) {
      return {
        success: false,
        output: `Fix these tags and call write_post again: ${problems.join(' ')}`,
      };
    }

    // The same post twice (10 Nov 2026: one LinkedIn post was written three
    // times on 4 Nov, and in testing a whole set was written twice with the
    // subject reworded). A second post for the same PLATFORM in this session
    // within ten minutes is refused unless it is a named other version. On the
    // website every turn starts a fresh session, so "write another one for X"
    // in his next message still works.
    const variantArg = ((args.variant as string | undefined)?.trim()) || '';
    const recent = (context.sharedState?.recentPostWrites as Map<string, number> | undefined) ?? new Map<string, number>();
    if (context.sharedState) context.sharedState.recentPostWrites = recent;
    const dupKey = `${platform}|${variantArg.toLowerCase()}${community ? `|${communityKey(community.name)}` : ''}`;
    const last = recent.get(dupKey);
    if (last && Date.now() - last < 10 * 60_000) {
      return {
        success: false,
        output: `You already wrote the ${platform} post a moment ago, and it is on his screen. ` +
          'Do not write it again. If he asked for another version, pass a `variant` name.',
      };
    }

    // A post about us that never names us, or with its link in the wrong place
    // (22 Dec 2026). Each is sent back ONCE: if he wants it that way, the
    // second call goes through. His word wins.
    const purpose = postPurpose(args.purpose);
    const about = { purpose, feature: postMarker(args.feature), daily: postMarker(args.daily, 40) };
    const nudged = (context.sharedState?.postNudges as Set<string> | undefined) ?? new Set<string>();
    if (context.sharedState) context.sharedState.postNudges = nudged;
    const story = purpose === 'news' ? [] : toldStory(`${content}\n${firstReply}`, !!community);
    const names = purpose === 'news' ? possibleNames(`${content}\n${firstReply}`) : [];
    const guest = community ? communityProblems(content) : [];
    const fixes = [
      ...guest,
      ...(!community && missesOurName(platform, content, about) ? [{ kind: 'name', message: NAME_MISSING_MESSAGE }] : []),
      ...linkProblems(platform, content, firstReply || undefined, about),
      ...(story.length ? [{ kind: 'story', message: storyMessage(story) }] : []),
      ...(names.length ? [{ kind: 'names', message: namesMessage(names) }] : []),
    ].filter(f => ('soft' in f && !f.soft) || !nudged.has(`${dupKey}|${f.kind}`));
    if (fixes.length) {
      for (const f of fixes) nudged.add(`${dupKey}|${f.kind}`);
      return {
        success: false,
        output: `This ${platform} post ${fixes.map(f => f.message).join(' It also ')} Nothing was written: fix it and call write_post again. `
          + (fixes.some(f => 'soft' in f && !f.soft) ? '' : 'If he asked for it exactly this way, call again with the same text.'),
      };
    }

    const post: SocialPostInput = {
      platform,
      content,
      title: ((args.title as string | undefined)?.trim()) || null,
      subject: ((args.subject as string | undefined)?.trim()) || null,
      variant: ((args.variant as string | undefined)?.trim()) || null,
      hashtags,
      tagNote: ((args.tag_note as string | undefined)?.trim()) || null,
      daily: postMarker(args.daily, 40) ?? null,
      feature: postMarker(args.feature) ?? null,
      purpose: purpose ?? null,
      firstReply: firstReply || null,
      community,
    };

    try {
      const saved = await store.write(post);
      recent.set(dupKey, Date.now());
      if (community) written.set(communityKey(community.name), content.replace(/\s+/g, ' ').toLowerCase());
      const label = post.variant ? ` (${post.variant})` : '';
      return {
        success: true,
        output: `Posted a ${community ? community.name : platform} card${label} to the canvas${saved.assetId ? ' — saved to the Library' : ''}.`
          + (community?.rules === 'unread' ? ` Its rules were NOT read: say so in your reply, and that he checks them before posting. The card has the button that opens them, so do not write the address.` : ''),
        metadata: { id: saved.id, platform, assetId: saved.assetId ?? null },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, output: `Failed to write the post: ${msg}` };
    }
  }
}
