// One set of rules for how a lesson is played, marked and finished.
//
// A lesson can be done on the cards (extension, IDE) or in chat with Ava. Each
// of those used to keep its own copy of "what counts" and "what opens next",
// and they had drifted: a module finished on the cards left the next one
// padlocked, and a lesson taught in chat left every step unticked. Everything
// that decides those things lives here, and all three import it.
//
// Pure and cross-environment: the extension's webview and the IDE renderer run
// this too, so no node built-ins.

import type { Curriculum, Lesson, LessonStep } from '../tools/learning.js';

/** `status` is a plain string because each app types its own copy of a step. */
type StepLike = { interaction: LessonStep['interaction']; status?: string };

/** Same option, ignoring case, outside spaces and a leading "a) ". */
export function sameOption(a: string, b: string): boolean {
  const norm = (s: string) => String(s ?? '').trim().toLowerCase().replace(/^[a-d]\)\s*/, '');
  return norm(a) === norm(b);
}

/**
 * How a step is played.
 *
 * - `choose`: click one of the options, checked against the answer.
 * - `write`: type something. Also a prediction whose author gave no options:
 *   until 23 Dec 2026 that drew nothing to click OR type, and Continue never
 *   lit up, so 106 published lessons could not be finished.
 * - `faulty`: the course's own mistake. There are options and none of them is
 *   the answer (or there is no answer at all), so whatever the learner picks
 *   would be marked wrong. It is played, explained, and left out of the score.
 */
export type StepMode = 'choose' | 'write' | 'faulty';

export function stepMode(step: StepLike): StepMode {
  const it = step.interaction;
  if (it.kind === 'free_text' || it.kind === 'code') return 'write';
  const answer = (it.answer ?? '').trim();
  const options = it.options ?? [];
  if (!answer) return 'faulty';
  if (options.length === 0) return 'write';
  return options.some((o) => sameOption(o, answer)) ? 'choose' : 'faulty';
}

/** A choice or prediction the learner has to type, because it came with no options. */
export function isTypedPrediction(step: StepLike): boolean {
  const kind = step.interaction.kind;
  return (kind === 'choice' || kind === 'predict') && stepMode(step) === 'write';
}

/** Whether a wrong first pick earns a second go. With two choices the second is no choice at all. */
export function hasSecondGo(step: StepLike): boolean {
  return stepMode(step) === 'choose' && (step.interaction.options?.length ?? 0) > 2;
}

/**
 * The options in a fresh order. In the published courses the right one is
 * first or second 91% of the time, so its place gave it away.
 *
 * Left alone when the order means something: lettered options, or a step that
 * talks about "the second one". "All of the above" stays last.
 */
export function shuffledOptions(step: StepLike & { teach?: string; feedback?: { correct?: string; incorrect?: string } }, random: () => number = Math.random): string[] {
  const options = [...(step.interaction.options ?? [])];
  const words = [step.teach, step.interaction.prompt, step.feedback?.correct, step.feedback?.incorrect].join(' ');
  if (options.length < 2
    || options.some((o) => /^[a-h][).:]\s/i.test(o.trim()))
    || /\b(first|second|third|fourth|last|top|bottom) (one|option|choice|answer)\b|\b(option|choice|answer) ([a-d1-4]|one|two|three|four)\b/i.test(words)) return options;
  const last = options.filter((o) => /\b(all|none|both|neither|either) of (the above|these|them)\b|\bthe above\b/i.test(o));
  const rest = options.filter((o) => !last.includes(o));
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [...rest, ...last];
}

/** What a typed answer is marked against. Empty means the course gave us nothing to mark with. */
export function stepRubric(step: StepLike): string {
  if (!isTypedPrediction(step)) return (step.interaction.evaluation ?? '').trim();
  return [
    `The right answer is: ${step.interaction.answer!.trim()}`,
    'It is right when it means the same thing, in any words. Reasoning that is missing or different does not make a right answer wrong, unless the question asked for the reason.',
    'If it is not right, do NOT state the right answer: say what to think about again.',
  ].join('\n');
}

/** A typed prediction that IS the answer, so no model needs asking. */
export function isExactAnswer(typed: string, answer: string): boolean {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!]+$/, '');
  return norm(typed).length > 0 && norm(typed) === norm(answer);
}

/** Steps that can be marked at all. A faulty one is ours, so it never counts for or against anyone. */
export function countedSteps<T extends StepLike>(steps: readonly T[]): T[] {
  return steps.filter((s) => stepMode(s) !== 'faulty');
}

/** Share of the countable steps that were mastered, 0 to 100. Null when none can be counted. */
export function lessonScore(steps: readonly StepLike[]): number | null {
  const counted = countedSteps(steps);
  if (counted.length === 0) return null;
  return Math.round((counted.filter((s) => s.status === 'mastered').length / counted.length) * 100);
}

/** Where to open a lesson: the first step still worth doing, or the top once all are done. */
export function resumeIndex(steps: readonly StepLike[]): number {
  const at = steps.findIndex((s) => (stepMode(s) === 'faulty' ? s.status !== 'attempted' : s.status !== 'mastered'));
  return at === -1 ? 0 : at;
}

/** Steps nobody has worked through yet. A lesson is not finished while there are any. */
export function untouchedSteps<T extends StepLike>(steps: readonly T[]): T[] {
  return countedSteps(steps).filter((s) => s.status !== 'attempted' && s.status !== 'mastered');
}

/** Record one step, and how many goes it took. Returns false when the lesson has no such step. */
export function recordStep(
  lesson: Pick<Lesson, 'steps' | 'status' | 'started_at'>,
  stepId: string,
  status: 'attempted' | 'mastered',
  lastAttempt: string | null,
  goes = 1,
  nowIso: string = new Date().toISOString(),
): boolean {
  const step = lesson.steps?.find((s) => s.id === stepId);
  if (!step) return false;
  step.status = status;
  step.attempts = (step.attempts ?? 0) + (Number.isFinite(goes) ? Math.min(Math.max(1, Math.round(goes)), 20) : 1);
  step.last_attempt = lastAttempt;
  if (lesson.status === 'not_started') lesson.status = 'in_progress';
  lesson.started_at = lesson.started_at ?? nowIso;
  return true;
}

/** Finish a lesson: its status, score and time, then everything above it. */
export function finishLesson(
  curriculum: Curriculum,
  lesson: Lesson,
  opts: { score: number | null; minutes?: number; nowIso?: string },
): void {
  const now = opts.nowIso ?? new Date().toISOString();
  lesson.status = 'completed';
  lesson.completed_at = now;
  if (opts.score !== null) {
    lesson.score = opts.score;
    lesson.best_score = Math.max(lesson.best_score ?? 0, opts.score);
  }
  // Two hours at most for one lesson, so a window left open overnight does
  // not become a 14-hour lesson.
  if (typeof opts.minutes === 'number' && opts.minutes > 0) {
    lesson.time_spent_minutes = (lesson.time_spent_minutes ?? 0) + Math.min(opts.minutes, 120);
  }
  curriculum.updated_at = now;
  recalculateProgress(curriculum, now);
}

/**
 * Recompute every module and the course from the lessons.
 *
 * Modules are never locked (decided 23 Dec 2026): the padlock was drawn but
 * stopped nobody, and an adult may skip what they already know. `locked` still
 * exists in files saved before that, and reads as `available`.
 */
export function recalculateProgress(curriculum: Curriculum, nowIso: string = new Date().toISOString()): void {
  const modules = curriculum.modules ?? [];
  for (const mod of modules) {
    const lessons = mod.lessons ?? [];
    if (mod.status === 'locked') mod.status = 'available';
    if (lessons.length === 0) continue;
    const completed = lessons.filter((l) => l.status === 'completed').length;
    mod.progress_percent = Math.round((completed / lessons.length) * 100);
    mod.status = completed === lessons.length ? 'completed'
      : completed > 0 || lessons.some((l) => l.status !== 'not_started') ? 'in_progress'
      : 'available';
    const timed = lessons.filter((l) => l.estimated_minutes);
    if (timed.length > 0) mod.estimated_minutes = timed.reduce((sum, l) => sum + (l.estimated_minutes || 0), 0);
  }
  if (modules.length === 0) return;

  const all = modules.flatMap((m) => m.lessons ?? []);
  const finished = all.length > 0 && all.every((l) => l.status === 'completed');
  const average = Math.round(modules.reduce((sum, m) => sum + (m.progress_percent ?? 0), 0) / modules.length);
  // Rounding alone must not finish a course that still has a lesson left.
  curriculum.progress_percent = finished ? 100 : Math.min(average, 99);
  if (finished) {
    curriculum.status = 'completed';
    // Certificates are dated from this and fold it into their check code.
    if (!curriculum.completed_at) curriculum.completed_at = nowIso;
  } else if (curriculum.status === 'completed') {
    curriculum.status = 'active';
  }
}

/** The next lesson to do, in order, whatever module it is in. Null once every lesson is done. */
export function upNext<L extends { status?: string }, M extends { lessons?: L[] }>(
  curriculum: { modules?: Array<M & { lessons?: L[] }> },
): { module: M; lesson: L } | null {
  for (const module of curriculum.modules ?? []) {
    const lesson = (module.lessons ?? []).find((l) => l.status !== 'completed');
    if (lesson) return { module, lesson };
  }
  return null;
}

/** Whether a lesson already has something to teach. */
export function isWritten(lesson: Pick<Lesson, 'steps' | 'content'>): boolean {
  return (lesson.steps?.length ?? 0) > 0 || !!lesson.content?.trim();
}

/**
 * Whether the course came from the library, so its written lessons are not
 * Ava's to replace. Courses saved before `source` existed are told apart by
 * the one thing that is always true of a library copy: every lesson is written.
 */
export function isLibraryCourse(curriculum: Pick<Curriculum, 'source' | 'modules'>): boolean {
  if (curriculum.source) return curriculum.source === 'library';
  const lessons = (curriculum.modules ?? []).flatMap((m) => m.lessons ?? []);
  return lessons.length > 0 && lessons.every(isWritten);
}
