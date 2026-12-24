// Pure converter: a public Learning-Library path → a local Curriculum.
//
// Forking a curated/community course used to require a signed-in Ava account
// (the server fork bumps learner counts). But the course CONTENT is public, so
// there is no reason a BYOK / not-signed-in user can't start one. This builds
// the curriculum locally from the public path detail; the host writes it to
// ~/.ava/learning.json so it shows up in My Courses like any other course.
// Local-first; the server fork (analytics) becomes a best-effort extra.
//
// Pure + cross-env (extension host = node, IDE renderer = browser): uses only
// globalThis.crypto + Date, no node built-ins.

import { upNext } from './lesson-progress.js';
import type { Curriculum, Module, Lesson, LessonStep, QuizQuestion } from '../tools/learning.js';

/** Minimal shape of a public library path detail (matches the /learning/library/:id payload). */
export interface LibraryPathInput {
  id?: string;
  title: string;
  description: string | null;
  subject: string;
  level: string;
  tags?: string[];
  goal: string | null;
  prerequisites?: string | null;
  estimated_hours: number | null;
  learning_objectives?: string[];
  target_audience?: string | null;
  content?: {
    modules: Array<{
      title: string;
      description?: string;
      lessons: Array<LibraryLessonInput>;
    }>;
  };
}

export interface LibraryLessonInput {
  title: string;
  type?: string;
  difficulty?: string;
  content?: string | null;
  estimated_minutes?: number | null;
  learning_objectives?: string[];
  /** The steps standard — teach → do → check. What the Classroom writes. */
  steps?: Array<Pick<LessonStep, 'teach' | 'interaction'> & Partial<Pick<LessonStep, 'id' | 'feedback'>>> | null;
  /** Legacy read-then-quiz shape. */
  quiz_questions?: Array<Pick<QuizQuestion, 'question' | 'correct_answer'> & Partial<Pick<QuizQuestion, 'options' | 'explanation'>>> | null;
}

/**
 * A step as the learner will run it: the authored half as written, the
 * progress half reset. Until 20 Sep 2026 this converter copied `content` only,
 * so a course written to the steps standard reached the learner as a blob —
 * the standard the players have run since June was unreachable from the
 * library. The id is regenerated: two learners forking the same course must
 * not share step ids with each other's progress.
 */
function forkStep(s: NonNullable<LibraryLessonInput['steps']>[number]): LessonStep {
  return {
    id: uid(),
    teach: s.teach,
    interaction: { ...s.interaction },
    feedback: s.feedback,
    status: 'not_started',
    attempts: 0,
    last_attempt: null,
  };
}

function uid(): string {
  const g = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (g?.randomUUID) return g.randomUUID();
  return `lp-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
}

const LESSON_TYPES = new Set<Lesson['type']>(['concept', 'exercise', 'project', 'quiz', 'recap', 'challenge']);
function coerceType(t?: string): Lesson['type'] {
  return t && (LESSON_TYPES as Set<string>).has(t) ? (t as Lesson['type']) : 'concept';
}
const DIFFS = new Set<Lesson['difficulty']>(['easy', 'medium', 'hard']);
function coerceDiff(d?: string): Lesson['difficulty'] {
  return d && (DIFFS as Set<string>).has(d) ? (d as Lesson['difficulty']) : 'medium';
}

/**
 * Build a local Curriculum from a public library path, in the shape the core
 * learning tools and the lesson players expect. Marked as the library's, so its
 * lessons are taught as written and never replaced.
 */
/**
 * @param intent — `'start'` opens the course now, `'save'` parks it for later.
 *   Defaults to `'start'`, so every existing caller behaves exactly as it
 *   did. The two differ ONLY in the status they land in; a saved course is
 *   a whole, playable curriculum, not a stub to be filled in later.
 */
export function libraryPathToCurriculum(
  path: LibraryPathInput,
  nowIso?: string,
  intent: 'start' | 'save' = 'start',
): Curriculum {
  const now = nowIso ?? new Date().toISOString();

  const modules: Module[] = (path.content?.modules ?? []).map((m) => ({
    id: uid(),
    title: m.title,
    description: m.description ?? null,
    status: 'available',
    progress_percent: 0,
    estimated_minutes: null,
    learning_objectives: [],
    lessons: (m.lessons ?? []).map((l) => ({
      id: uid(),
      title: l.title,
      content: l.content ?? null,
      steps: l.steps && l.steps.length ? l.steps.map(forkStep) : undefined,
      type: coerceType(l.type),
      status: 'not_started',
      difficulty: coerceDiff(l.difficulty),
      estimated_minutes: l.estimated_minutes ?? null,
      learning_objectives: l.learning_objectives ?? [],
      prerequisites: [],
      resources: [],
      // Legacy courses carry their quiz here; it was being dropped too.
      quiz_questions: (l.quiz_questions ?? []).map((q) => ({
        question: q.question, options: q.options, correct_answer: q.correct_answer, explanation: q.explanation,
      })),
      score: null,
      attempts: 0,
      best_score: null,
      ava_feedback: null,
      completed_at: null,
      last_reviewed_at: null,
      review_count: 0,
      tags: [],
      time_spent_minutes: 0,
      started_at: null,
    })),
  }));

  return {
    id: uid(),
    source: 'library',
    ...(path.id ? { library_path_id: path.id } : {}),
    title: path.title,
    description: path.description,
    subject: path.subject,
    level: path.level,
    goal: path.goal,
    estimated_hours: path.estimated_hours,
    status: intent === 'save' ? 'not_started' : 'active',
    progress_percent: 0,
    modules,
    tags: path.tags ?? [],
    created_at: now,
    updated_at: now,
    completed_at: null,
    adaptive_level: null,
    milestones: [
      { title: 'Quarter way!', at_percent: 25, reached: false, reached_at: null },
      { title: 'Halfway!', at_percent: 50, reached: false, reached_at: null },
      { title: 'Almost there!', at_percent: 75, reached: false, reached_at: null },
      { title: 'Complete!', at_percent: 100, reached: false, reached_at: null },
    ],
    curriculum_learning_objectives: path.learning_objectives ?? [],
    curriculum_prerequisites: path.prerequisites ?? '',
    target_audience: path.target_audience ?? '',
  };
}

/**
 * Put a library course among someone's courses, the same way in both apps.
 *
 * Starting makes it THE course (the one Ava teaches) and pauses the one before.
 * A course they already have and have not finished is picked up where it was,
 * never added twice. A copy from before 0.154.0 carries no library id, so it is
 * known by its exact title and subject, and given the id. `firstLesson` is the lesson to open with, and is only
 * there when the course is new to them: one they had going needs no opener.
 */
export function takeUpCourse<C extends Pick<Curriculum, 'id' | 'status' | 'library_path_id' | 'modules' | 'title' | 'subject' | 'source'>>(
  curriculums: C[],
  fresh: C,
  intent: 'start' | 'save' = 'start',
): { curriculums: C[]; course: C; began: boolean; firstLesson: string | null } {
  const open = curriculums.filter((c) => c.status !== 'completed');
  const had = !fresh.library_path_id ? undefined
    : open.find((c) => c.library_path_id === fresh.library_path_id)
      ?? open.find((c) => !c.library_path_id && c.source !== 'ava' && c.title === fresh.title && c.subject === fresh.subject);
  if (had) had.library_path_id = fresh.library_path_id;
  const course = had ?? fresh;
  const list = had ? curriculums : [fresh, ...curriculums];
  if (intent === 'save') return { curriculums: list, course, began: false, firstLesson: null };
  const began = !had || had.status === 'not_started';
  for (const c of list) if (c !== course && c.status === 'active') c.status = 'paused';
  course.status = 'active';
  return { curriculums: list, course, began, firstLesson: began ? upNext(course)?.lesson.title ?? null : null };
}
