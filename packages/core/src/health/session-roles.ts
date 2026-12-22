/**
 * Warm-ups and cool-downs in a training day: what a move is, where it goes,
 * and what a day is missing (Health planning, Part 3, 22 Dec 2026; the role
 * reading moved here from session-bookends.ts, which Ava's plans use).
 *
 * Pure: safe to import from a browser bundle.
 */

export type SessionRole = 'warmup' | 'cooldown' | 'other';

interface RoleRow {
  name: string;
  ref?: { slug?: string | null } | null;
  meta?: { session_role?: string | null } | null;
}

/** Library roles by slug. A slug that is absent has not been looked up. */
export type RolesBySlug = Record<string, string | null | undefined>;

/** A move written in without a library link still counts when its name says
 *  what it is ("Warm-up: easy bike", "Cool-down walk", "Pigeon stretch"). */
function roleFromName(name: string): SessionRole {
  if (/\bwarm[\s-]?up\b/i.test(name)) return 'warmup';
  if (/\bcool[\s-]?down\b|\bwarm[\s-]?down\b|\bstretch/i.test(name)) return 'cooldown';
  return 'other';
}

/** The library's role as one of ours; null when there is none. */
export function toSessionRole(r: string | null | undefined): SessionRole | null {
  if (r === 'warmup' || r === 'cooldown') return r;
  return r ? 'other' : null;
}

export function sessionRoleOf(e: RoleRow, roles: RolesBySlug): SessionRole {
  return toSessionRole(e.meta?.session_role)
    ?? (e.ref?.slug ? toSessionRole(roles[e.ref.slug]) : null)
    ?? roleFromName(e.name);
}

/** Can this row's role be told yet? A library move nobody has looked up cannot. */
function roleKnown(e: RoleRow, roles: RolesBySlug): boolean {
  return !e.ref?.slug || !!e.meta?.session_role
    || Object.prototype.hasOwnProperty.call(roles, e.ref.slug) || roleFromName(e.name) !== 'other';
}

/**
 * Add moves to a day in the order it is trained: warm-ups go after the
 * warm-ups already there, cool-downs go last, and everything else goes before
 * the closing cool-downs. Rows already in the day keep their order.
 */
export function placeExercises<T extends RoleRow>(training: T[], added: T[], roles: RolesBySlug): T[] {
  let out = [...training];
  for (const e of added) {
    const role = sessionRoleOf(e, roles);
    let at = out.length;
    if (role === 'warmup') {
      at = 0;
      while (at < out.length && sessionRoleOf(out[at]!, roles) === 'warmup') at++;
    } else if (role === 'other') {
      while (at > 0 && sessionRoleOf(out[at - 1]!, roles) === 'cooldown') at--;
    }
    out = [...out.slice(0, at), e, ...out.slice(at)];
  }
  return out;
}

export interface MissingBookends { day_index: number; warmup: boolean; cooldown: boolean }

/**
 * Training days with no warm-up or no cool-down. It advises and never blocks:
 * it is their plan. A day holding a move nobody has looked up yet is left out,
 * because "no warm-up" could be wrong about it. A day of nothing but
 * stretching is its own session, the same rule Ava's plans follow.
 */
export function missingBookends(
  days: Array<{ day_index: number; training?: RoleRow[] | null }>,
  roles: RolesBySlug,
): MissingBookends[] {
  const out: MissingBookends[] = [];
  for (const d of days) {
    const rows = d.training ?? [];
    if (!rows.length || rows.some((e) => !roleKnown(e, roles))) continue;
    const have = rows.map((e) => sessionRoleOf(e, roles));
    if (!have.includes('other')) continue;
    const warmup = !have.includes('warmup'), cooldown = !have.includes('cooldown');
    if (warmup || cooldown) out.push({ day_index: d.day_index, warmup, cooldown });
  }
  return out;
}
