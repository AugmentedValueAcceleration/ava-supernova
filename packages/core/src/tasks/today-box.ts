/**
 * What the Command Centre's "Today's tasks" box shows — one rule for the
 * extension and the desktop app.
 *
 * It used to show only tasks due today, overdue or started, so three new tasks
 * without a date read as "No tasks today. Enjoy the clear board!" (23 Dec 2026).
 * Undated tasks now fill the room that is left, and the clear board is kept for
 * when nothing at all is waiting.
 */

export const TODAY_BOX_SIZE = 6;

/** The fields the box needs, as both apps' screens already hold them. */
export interface BoxTask {
  status: string;
  priority: string;
  due_date?: string | null;
}

export interface TodayBox<T> {
  /** Overdue first, then due today or started. */
  today: T[];
  /** Waiting, with no date. Only as many as fit after today's. */
  undated: T[];
  /** Nothing is waiting at all, not even for a later day. */
  clear: boolean;
}

const RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
const rank = (t: BoxTask) => RANK[t.priority] ?? RANK.medium;

/** `today` is the person's own day, YYYY-MM-DD (todayLocal). */
export function todayBox<T extends BoxTask>(tasks: readonly T[], today: string): TodayBox<T> {
  const open = tasks.filter((t) => t.status !== 'done' && t.status !== 'archived');
  const overdue = (t: T) => (t.due_date && t.due_date < today ? 0 : 1);
  const now = open
    .filter((t) => t.status === 'in-progress' || (t.due_date && t.due_date <= today))
    .sort((a, b) => overdue(a) - overdue(b) || rank(a) - rank(b))
    .slice(0, TODAY_BOX_SIZE);
  const undated = open
    .filter((t) => !t.due_date && t.status !== 'in-progress')
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, TODAY_BOX_SIZE - now.length);
  return { today: now, undated, clear: open.length === 0 };
}
