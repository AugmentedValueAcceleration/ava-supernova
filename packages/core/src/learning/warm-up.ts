// Remembering: which finished lessons are worth another look, and the two or
// three questions a warm-up asks about them.
//
// Used by Ava in chat (tools/learning.ts) and by the lesson cards in both apps,
// so a warm-up done in one place is done everywhere. Pure, no node built-ins.
//
// It never nags: Ava offers one at most once a day, skipping it costs nothing,
// and a wrong answer never takes back something already learned.

import type { Curriculum, Lesson, LessonStep, Module } from '../tools/learning.js';
import { lessonScore, stepMode } from './lesson-progress.js';

const DAY = 86_400_000;
/** Days until a lesson is worth another look, longer each time it goes well. */
const INTERVALS = [1, 3, 7, 14, 30];
/** Skipped or done, the next one is not offered before this. */
const OFFER_EVERY = 20 * 3_600_000;

export interface WarmUpItem {
  lesson_id: string;
  /** Null for a lesson with no steps, only text: Ava asks a question of her own. */
  step_id: string | null;
  result?: 'mastered' | 'attempted';
}

export interface WarmUp {
  at: string;
  items: WarmUpItem[];
  skipped?: boolean;
}

function daysOverdue(lesson: Lesson, now: number): number {
  const since = Date.parse(lesson.last_reviewed_at || lesson.completed_at || '');
  if (!Number.isFinite(since)) return -1;
  return (now - since) / DAY - INTERVALS[Math.min(lesson.review_count ?? 0, INTERVALS.length - 1)];
}

/**
 * Finished lessons due for another look, the most overdue first. Only finished
 * ones: a lesson still being learned comes up as the next lesson instead.
 */
export function dueLessons(curriculum: { modules?: Array<{ lessons?: unknown[] }> }, now: number = Date.now()): Array<{ module: Module; lesson: Lesson }> {
  return ((curriculum as Curriculum).modules ?? [])
    .flatMap((module) => (module.lessons ?? []).map((lesson) => ({ module, lesson })))
    .filter(({ lesson }) => lesson.status === 'completed' && daysOverdue(lesson, now) >= 0)
    .sort((a, b) => daysOverdue(b.lesson, now) - daysOverdue(a.lesson, now));
}

/** How much a step is worth asking again: not got last time, then the ones that took several goes. */
function hardness(step: LessonStep): number {
  return (step.status === 'attempted' ? 100 : 0) + Math.min(Math.max(0, (step.attempts ?? 0) - 1), 9) * 5;
}

/** Answered in a moment and on its own. Written steps often lean on what was on the desk at the time ("your five sentences"). */
const isQuick = (step: LessonStep) => step.interaction.kind === 'choice' || step.interaction.kind === 'predict';

/**
 * The questions for a warm-up: two or three, hardest first, from what is due.
 * With `lessonId`, from that lesson only, due or not (they asked to see it again).
 */
export function pickWarmUp(
  curriculum: { modules?: Array<{ lessons?: unknown[] }> },
  opts: { now?: number; lessonId?: string; max?: number } = {},
): WarmUpItem[] {
  const max = opts.max ?? 3;
  const lessons = opts.lessonId
    ? ((curriculum as Curriculum).modules ?? []).flatMap((m) => m.lessons ?? []).filter((l) => l.id === opts.lessonId)
    : dueLessons(curriculum, opts.now).map((d) => d.lesson);
  const usable = (l: Lesson) => (l.steps ?? []).filter((s) => stepMode(s) !== 'faulty');
  // Written ones only when there are not two quick ones to be had.
  const quickOnly = lessons.flatMap(usable).filter(isQuick).length >= 2;
  const queues = lessons.map((lesson) => {
    if (quickOnly && usable(lesson).length > 0 && !usable(lesson).some(isQuick)) return [];
    const steps = usable(lesson).filter((s) => !quickOnly || isQuick(s));
    if (steps.length === 0) return lesson.content?.trim() ? [{ item: { lesson_id: lesson.id, step_id: null } as WarmUpItem, hard: 0 }] : [];
    return [...steps].sort((a, b) => hardness(b) - hardness(a)).map((s) => ({ item: { lesson_id: lesson.id, step_id: s.id } as WarmUpItem, hard: hardness(s) }));
  }).filter((q) => q.length > 0);
  // What they never got, wherever it is, then one from each lesson in turn.
  const picked = queues.flat().filter((q) => q.hard >= 100).slice(0, max).map((q) => q.item);
  for (let round = 0; picked.length < max && queues.some((q) => q.length > round); round++) {
    for (const q of queues) {
      const next = q[round]?.item;
      if (next && picked.length < max && !picked.includes(next)) picked.push(next);
    }
  }
  return picked;
}

/** What Ava may offer when they come back: null when nothing is due, or one was offered today. */
export function offerWarmUp(curriculum: Curriculum, now: number = Date.now()): WarmUpItem[] | null {
  const last = Date.parse(curriculum.warm_up?.at ?? '');
  if (Number.isFinite(last) && now - last < OFFER_EVERY) return null;
  const items = pickWarmUp(curriculum, { now });
  return items.length > 0 ? items : null;
}

export function findWarmUpLesson(curriculum: { modules?: Array<{ lessons?: unknown[] }> }, item: WarmUpItem): { lesson: Lesson; step: LessonStep | null } | null {
  const lesson = ((curriculum as Curriculum).modules ?? []).flatMap((m) => m.lessons ?? []).find((l) => l.id === item.lesson_id);
  if (!lesson) return null;
  return { lesson, step: lesson.steps?.find((s) => s.id === item.step_id) ?? null };
}

/** Questions in a warm-up already open, or null. */
export function openWarmUp(curriculum: Curriculum): WarmUp | null {
  const w = curriculum.warm_up;
  return w && !w.skipped && w.items.some((i) => !i.result) ? w : null;
}

/**
 * Record one warm-up answer.
 *
 * Getting it right can finish something they had not got before, and never the
 * other way round. When a lesson's questions are all answered it is looked at:
 * all right, and it comes back later than last time; otherwise just as soon.
 */
export function recordWarmUp(
  curriculum: Curriculum,
  items: WarmUpItem[],
  index: number,
  result: 'mastered' | 'attempted',
  answer: string | null,
  nowIso: string = new Date().toISOString(),
): boolean {
  const same = (a: WarmUpItem[], b: WarmUpItem[]) => a.length === b.length && a.every((x, i) => x.lesson_id === b[i].lesson_id && x.step_id === b[i].step_id);
  // A finished one with the same questions is a new sitting, so it starts clean.
  if (!openWarmUp(curriculum) || !same(curriculum.warm_up!.items, items)) {
    curriculum.warm_up = { at: nowIso, items: items.map(({ lesson_id, step_id }) => ({ lesson_id, step_id })) };
  }
  const warm = curriculum.warm_up!;
  const item = warm.items[index];
  const found = item && findWarmUpLesson(curriculum, item);
  if (!found) return false;
  // Told twice about the same question: the first answer stands.
  if (item.result) return true;
  const { lesson, step } = found;
  item.result = result;
  if (step) {
    step.last_attempt = answer ?? step.last_attempt;
    if (result === 'mastered' && step.status !== 'mastered') {
      step.status = 'mastered';
      const score = lessonScore(lesson.steps ?? []);
      if (score !== null) {
        lesson.score = Math.max(lesson.score ?? 0, score);
        lesson.best_score = Math.max(lesson.best_score ?? 0, score);
      }
    }
  }
  const mine = warm.items.filter((i) => i.lesson_id === lesson.id);
  if (mine.every((i) => i.result)) {
    lesson.last_reviewed_at = nowIso;
    if (mine.every((i) => i.result === 'mastered')) lesson.review_count = (lesson.review_count ?? 0) + 1;
  }
  curriculum.updated_at = nowIso;
  return true;
}

/** The questions as a lesson the cards can play. Text-only lessons have nothing to play, so they are left to Ava. */
export function warmUpLesson(
  curriculum: { modules?: Array<{ lessons?: unknown[] }> },
  opts: { now?: number } = {},
): { items: WarmUpItem[]; steps: LessonStep[] } {
  const items = pickWarmUp(curriculum, { now: opts.now }).filter((i) => i.step_id !== null);
  const steps = items.map((i) => ({
    ...findWarmUpLesson(curriculum, i)!.step!,
    // Two lessons can both have a step called "s1".
    id: `${i.lesson_id}:${i.step_id}`,
    status: 'not_started' as const, attempts: 0, last_attempt: null,
  }));
  return { items, steps };
}
