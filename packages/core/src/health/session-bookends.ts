/**
 * Every training day has a warm-up first and a cool-down last (5 Dec 2026).
 *
 * The website's plan generator adds them itself. A plan Ava writes in the
 * Health room is checked here instead, before it is saved or shown: a training
 * day without both goes back to her to fix, the same way a plan that breaks a
 * hard rule does. She picks the moves (from the library, for this person),
 * the check only makes sure she did.
 */
import { fetchSafetyFacts } from './safety.js';
import type { HealthPlanDay, HealthPlanExercise } from './types.js';

type Role = 'warmup' | 'cooldown' | 'other';

/** A move written in without a library link still counts when its name says
 *  what it is ("Warm-up: easy bike", "Cool-down walk", "Pigeon stretch"). */
function roleFromName(name: string): Role {
  if (/\bwarm[\s-]?up\b/i.test(name)) return 'warmup';
  if (/\bcool[\s-]?down\b|\bwarm[\s-]?down\b|\bstretch/i.test(name)) return 'cooldown';
  return 'other';
}

function toRole(r: string | null | undefined): Role | null {
  if (r === 'warmup' || r === 'cooldown') return r;
  return r ? 'other' : null;
}

/** What is wrong with each training day, in plain words; empty when none. */
export function bookendGaps(
  days: HealthPlanDay[],
  roleBySlug: Record<string, string | null | undefined>,
): string[] {
  const roleOf = (e: HealthPlanExercise): Role =>
    toRole(e.meta?.session_role)
    ?? (e.ref?.slug ? toRole(roleBySlug[e.ref.slug]) : null)
    ?? roleFromName(e.name);

  const gaps: string[] = [];
  for (const d of days) {
    if (d.kind !== 'training' || !d.training?.length) continue;
    const roles = d.training.map(roleOf);
    // A day that is nothing but mobility/stretching is its own session.
    if (!roles.includes('other')) continue;
    const problems: string[] = [];
    if (!roles.includes('warmup')) problems.push('no warm-up');
    else if (roles[0] !== 'warmup') problems.push('the warm-up is not first');
    if (!roles.includes('cooldown')) problems.push('no cool-down');
    else if (roles[roles.length - 1] !== 'cooldown') problems.push('the cool-down is not last');
    if (problems.length) gaps.push(`- Day ${d.day_index}${d.title ? ` (${d.title})` : ''}: ${problems.join(', ')}.`);
  }
  return gaps;
}

export interface BookendCheck {
  /** False: nothing may be saved; `message` tells Ava what to fix. */
  ok: boolean;
  message: string;
}

export async function checkSessionBookends(
  days: HealthPlanDay[],
  opts: { fetchImpl?: typeof fetch; resave?: 'plan' | 'day' } = {},
): Promise<BookendCheck> {
  const training = days.filter((d) => d.kind === 'training' && d.training?.length);
  if (!training.length) return { ok: true, message: '' };

  const slugs = [...new Set(training.flatMap((d) => d.training
    .filter((e) => !toRole(e.meta?.session_role) && e.ref?.slug)
    .map((e) => e.ref!.slug)))];

  let roles: Record<string, string | null | undefined> = {};
  let looked = true;
  if (slugs.length) {
    try {
      const facts = await fetchSafetyFacts({ exercises: slugs }, opts.fetchImpl);
      roles = Object.fromEntries(Object.entries(facts.exercises).map(([k, v]) => [k, v.session_role]));
      // An older website sends no roles at all; then only names can be read.
      if (!Object.values(facts.exercises).some((v) => v.session_role !== undefined)) looked = false;
    } catch {
      looked = false;
    }
  }

  const gaps = bookendGaps(days, roles);
  if (!gaps.length) return { ok: true, message: '' };
  if (!looked) {
    // Could not read the library, so a "gap" may only be a move whose role was
    // never fetched. Not a reason to refuse their plan; a reason to say so.
    return {
      ok: true,
      message: 'I could not confirm every training day has a warm-up first and a cool-down last (the library did not answer). Check it yourself before telling them it is done.',
    };
  }
  return {
    ok: false,
    message: [
      'Nothing was saved. Every training day needs a warm-up first and a cool-down last:',
      ...gaps,
      `Add them from the library (health_catalogue_search with category warmup or cooldown, picked to suit that day and their rules, equipment-free unless they asked for kit): 2-4 warm-up moves to open, 2-3 cool-down moves to close. Then save the ${opts.resave === 'day' ? 'day' : 'WHOLE plan'} again.`,
    ].join('\n'),
  };
}
