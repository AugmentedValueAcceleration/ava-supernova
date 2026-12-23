import type { Tool, ToolResult, ToolExecutionContext, ToolRiskLevel } from './types.js';
import type { FunctionSchema } from '../providers/types.js';
import type { PostMetric, PostMetricsReader } from '../social/index.js';

/**
 * How posts really did, from the numbers he read off each platform (Bluesky's
 * come from the link). Rewritten 23 Dec 2026: it covered Bluesky only and
 * sorted "top" posts out of a handful, which reads as a finding when it is
 * noise.
 *
 * The comparing is done HERE, not left to her: same platform, same format, and
 * only between kinds that each have enough posts. Below that the output says
 * it is too few to tell, so there is no ranking for her to repeat.
 */

/** Posts of ONE kind on ONE platform before a comparison means anything. */
export const MIN_TO_COMPARE = 5;
/** Numbers read sooner than this after posting are still climbing. */
const SETTLE_HOURS = 48;

const NUMBERS = ['views', 'likes', 'replies', 'reposts'] as const;
type NumberKey = (typeof NUMBERS)[number];

const PLATFORM_NAMES: Record<string, string> = {
  tweet: 'X', bluesky: 'Bluesky', linkedin: 'LinkedIn', facebook: 'Facebook', reddit: 'Reddit',
  ailounge: 'AI Lounge', discord: 'Discord', instagram: 'Instagram', youtube: 'YouTube', tiktok: 'TikTok', threads: 'Threads',
};

const known = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n);
const hasNumbers = (p: PostMetric) => NUMBERS.some((k) => known(p[k]));

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

function stillClimbing(p: PostMetric): boolean {
  if (!p.postedAt || !p.numbersAt) return false;
  return Date.parse(p.numbersAt) - Date.parse(p.postedAt) < SETTLE_HOURS * 3_600_000;
}

/** Kinds on one platform that can be compared on one number, or null. */
function compare(posts: PostMetric[], key: NumberKey): string | null {
  const byKind = new Map<string, number[]>();
  for (const p of posts) {
    const n = p[key];
    if (!p.purpose || !known(n) || stillClimbing(p)) continue;
    byKind.set(p.purpose, [...(byKind.get(p.purpose) ?? []), n]);
  }
  const enough = [...byKind].filter(([, v]) => v.length >= MIN_TO_COMPARE);
  if (enough.length < 2) return null;
  return `${key}, the middle post of each kind: ${enough.map(([kind, v]) => `${kind} ${median(v)} (${v.length} posts)`).join(', ')}`;
}

export class PostPerformanceTool implements Tool {
  readonly name = 'post_performance';
  readonly description =
    'How our posts really did: views, likes, replies and reposts he recorded, by platform, and the monthly Marketplace numbers.';
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'post_performance',
    description:
      'How our posts really did: the views, likes, replies and reposts he recorded, grouped by platform, plus the monthly Marketplace page views and installs. '
      + 'Call it when he asks how a post did or what is working, and before suggesting what to post. '
      + 'It says when there are too few posts to compare: pass that on, and draw no pattern of your own. A post with no numbers is unknown, never bad.',
    parameters: {
      type: 'object',
      properties: {
        platform: { type: 'string', description: 'Only this platform, e.g. "tweet", "bluesky", "linkedin". Leave out for all of them.' },
      },
      required: [],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const reader = context.sharedState?.postMetricsReader as PostMetricsReader | undefined;
    if (!reader) {
      return {
        success: false,
        output: 'Post results are not available in this context. The host must inject `postMetricsReader` into shared state.',
      };
    }

    let posts: PostMetric[];
    let months: Awaited<ReturnType<NonNullable<PostMetricsReader['marketplace']>>> = [];
    try {
      posts = await reader.recent();
      months = (await reader.marketplace?.()) ?? [];
    } catch (err) {
      return { success: false, output: `Could not read the results: ${err instanceof Error ? err.message : String(err)}. How the posts did is unknown.` };
    }

    const asked = typeof args.platform === 'string' ? args.platform.trim().toLowerCase() : '';
    const wanted = asked === 'x' || asked === 'twitter' ? 'tweet' : asked;
    if (wanted) posts = posts.filter((p) => p.platform === wanted);

    const measured = posts.filter(hasNumbers);
    const blank = posts.length - measured.length;
    const parts: string[] = [];

    if (measured.length === 0) {
      parts.push(
        `No results recorded${wanted ? ` for ${PLATFORM_NAMES[wanted] ?? wanted}` : ''} yet.`
        + `${blank ? ` ${blank} posted with no numbers: how they did is unknown, not bad.` : ''}`
        + ' So nothing can be said about what works.',
      );
    } else {
      parts.push(
        `${measured.length} post${measured.length === 1 ? ' has' : 's have'} numbers.`
        + `${blank ? ` ${blank} more posted with none: unknown, not bad.` : ''}`,
      );
      // Like with like: a video and a text post on one platform are read by
      // different people in different places.
      const groups = new Map<string, PostMetric[]>();
      for (const p of measured) {
        const key = `${p.community ?? PLATFORM_NAMES[p.platform] ?? p.platform}${p.format === 'video' ? ' video' : ''}`;
        groups.set(key, [...(groups.get(key) ?? []), p]);
      }
      for (const [name, list] of groups) {
        const lines = list.slice(0, 12).map((p) => {
          const nums = NUMBERS.filter((k) => known(p[k])).map((k) => `${p[k]} ${k}`).join(', ');
          const day = p.postedAt ? `, posted ${p.postedAt.slice(0, 10)}` : '';
          return `  • "${p.title.slice(0, 80)}" [${p.purpose ?? 'kind not recorded'}${day}]: ${nums}${stillClimbing(p) ? ' (read within two days, still climbing)' : ''}`;
        });
        if (list.length > 12) lines.push(`  • and ${list.length - 12} older`);
        const compared = NUMBERS.map((k) => compare(list, k)).filter((c): c is string => !!c);
        parts.push(
          `\n${name} (${list.length}):\n${lines.join('\n')}\n`
          + (compared.length
            ? `  Enough to compare: ${compared.join('; ')}. A lean, not proof.`
            : `  TOO FEW TO TELL which kind works on ${name}: it takes ${MIN_TO_COMPARE} settled posts each of two kinds. Say so, and do not rank these.`),
        );
      }
      if (groups.size > 1) parts.push('\nNever compare one platform\'s numbers with another\'s.');
    }

    if (months.length) {
      parts.push(
        '\nMarketplace, entered once a month:\n'
        + months.map((m) => `  • ${m.month.slice(0, 7)}: ${known(m.pageViews) ? `${m.pageViews} page views in 30 days` : 'page views unknown'}, ${known(m.installs) ? `${m.installs} installs in all` : 'installs unknown'}`).join('\n')
        + '\n  Nothing shows what moved these: never credit one post, never rule one out, and offer no other cause. Asked what moved them, say it is not known in two or three sentences and stop.',
      );
    }

    return {
      success: true,
      output: parts.join('\n'),
      metadata: { measured: measured.length, unknown: blank, months: months.length },
    };
  }
}
