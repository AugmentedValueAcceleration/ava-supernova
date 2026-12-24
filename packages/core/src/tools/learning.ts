import type { Tool, ToolResult, ToolExecutionContext, ToolRiskLevel } from './types.js';
import { getLocale } from '../i18n/index.js';

/** `&locale=xx` for the course library, or '' in English. */
function libraryLocaleQs(): string {
  const l = getLocale();
  return l && l !== 'en' ? `&locale=${encodeURIComponent(l)}` : '';
}
import type { FunctionSchema } from '../providers/types.js';

/**
 * Learning tools — Ava creates, teaches, and tracks learning paths through conversation.
 * Data is stored locally in ~/.ava/learning.json and synced to platform when connected.
 */

// ── Types ────────────────────────────────────────────────────────────

export interface QuizQuestion {
  question: string;
  options?: string[];
  correct_answer: string;
  user_answer?: string;
  is_correct?: boolean;
  explanation?: string;
}

/**
 * A single interactive step in a lesson — the Brilliant-style atom: teach a
 * bite, the learner does something, Ava checks it live, then advances. This is
 * the teach→do→check loop that replaces the old read-then-test model (a
 * `content` blob + `quiz_questions` at the end).
 *
 * `interaction.evaluation` is the agent-native part: for open input
 * (free_text / code) there is no single right answer, so Ava grades the
 * learner's *actual* attempt against the rubric — e.g. "did they write a prompt
 * with context + task + constraint, for a real situation of their own?". That
 * live grading of novel input is what Brilliant's fixed widgets can't do, and
 * what makes "a tutor for whatever you wish to learn" hold.
 */
export interface LessonStep {
  id: string;
  /** The bite Ava presents before the learner acts — short concept, markdown. */
  teach: string;
  interaction: {
    kind: 'choice' | 'free_text' | 'code' | 'predict';
    /** What Ava asks the learner to do. */
    prompt: string;
    /** For 'choice' — the options shown. */
    options?: string[];
    /** Canonical answer for a deterministic check (choice / predict). */
    answer?: string;
    /** Rubric/intent for Ava to grade OPEN input (free_text / code), where
     *  there is no single right answer. The agent reads the learner's real
     *  attempt against this. */
    evaluation?: string;
    /** Starter code for 'code' interactions (real sandbox execution). */
    starter?: string;
  };
  /** Deterministic feedback for choice / predict checks. */
  feedback?: { correct: string; incorrect: string };
  // ── Per-step progress ──
  status: 'not_started' | 'attempted' | 'mastered';
  attempts: number;
  /** The learner's last typed answer / code — for resume + spaced recall. */
  last_attempt: string | null;
}

export interface Lesson {
  id: string;
  title: string;
  content: string | null;
  // Brilliant-style interactive steps — the teach→do→check loop. When present
  // these supersede `content` + `quiz_questions` (the legacy read-then-test
  // shape). Optional for backward-compat: legacy lessons keep content + quiz;
  // new and re-authored lessons use steps. Delivery runs steps when set, and
  // falls back to content/quiz when not.
  steps?: LessonStep[];
  type: 'concept' | 'exercise' | 'project' | 'quiz' | 'recap' | 'challenge';
  status: 'not_started' | 'in_progress' | 'completed' | 'needs_review';
  difficulty: 'easy' | 'medium' | 'hard';
  estimated_minutes: number | null;
  learning_objectives: string[];
  prerequisites: string[];
  resources: Array<{ title: string; url?: string; type: 'doc' | 'video' | 'article' | 'tool' }>;
  quiz_questions: QuizQuestion[];
  score: number | null;
  attempts: number;
  best_score: number | null;
  ava_feedback: string | null;
  completed_at: string | null;
  last_reviewed_at: string | null;
  review_count: number;
  tags: string[];
  // v0.18 — Time tracking
  time_spent_minutes: number;
  started_at: string | null;
}

export interface Milestone {
  title: string;
  at_percent: number;
  reached: boolean;
  reached_at: string | null;
}

export interface Module {
  id: string;
  title: string;
  description: string | null;
  /** `locked` is only found in files saved before 23 Dec 2026; read it as `available`. */
  status: 'locked' | 'available' | 'in_progress' | 'completed';
  progress_percent: number;
  estimated_minutes: number | null;
  learning_objectives: string[];
  lessons: Lesson[];
}

export interface Curriculum {
  id: string;
  /** Where it came from. A library course's written lessons are never
   *  replaced. Missing on courses saved before 23 Dec 2026. */
  source?: 'library' | 'ava';
  library_path_id?: string;
  title: string;
  description: string | null;
  subject: string;
  level: string;
  goal: string | null;
  estimated_hours: number | null;
  /**
   * Where the course sits for this learner.
   *
   * `not_started` is a course taken for LATER — someone saw it, wanted it,
   * and has not opened a lesson yet. It is a real state rather than a
   * separate saved-courses list because everything a saved course needs
   * (its modules, its place in My Courses, Ava being able to see it) is
   * what a curriculum already is. A second subsystem would duplicate all
   * of it to store one bit.
   *
   * It flips to `active` the first time a lesson is opened, which is also
   * what keeps "N learners" honest: saving is not learning.
   */
  status: 'not_started' | 'active' | 'completed' | 'paused';
  progress_percent: number;
  modules: Module[];
  tags: string[];
  created_at: string;
  updated_at: string;
  // v0.18 — Enhanced fields
  completed_at: string | null;
  /** The last warm-up: when, its questions, and how each went. */
  warm_up?: WarmUp;
  adaptive_level: 'easy' | 'medium' | 'hard' | null;
  milestones: Milestone[];
  curriculum_learning_objectives: string[];
  curriculum_prerequisites: string;
  target_audience: string;
}

export interface LearningStore {
  curriculums: Curriculum[];
  // v0.18 — Learning streaks
  streaks: {
    current: number;
    longest: number;
    lastActiveDate: string | null;
  };
}

// ── Storage helpers ──────────────────────────────────────────────────

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { closeLostBraces, parseJsonForgivingly } from '../utils/json-repair.js';
import { findWarmUpLesson, offerWarmUp, openWarmUp, pickWarmUp, recordWarmUp, dueLessons, type WarmUp } from '../learning/warm-up.js';
import { finishLesson, isLibraryCourse, isWritten, lessonScore, recalculateProgress, recordStep, resumeIndex, sameOption, shuffledOptions, stepMode, untouchedSteps, upNext } from '../learning/lesson-progress.js';

const LEARNING_FILENAME = 'learning.json';

const DEFAULT_MILESTONES: Milestone[] = [
  { title: 'Quarter way!', at_percent: 25, reached: false, reached_at: null },
  { title: 'Halfway!', at_percent: 50, reached: false, reached_at: null },
  { title: 'Almost there!', at_percent: 75, reached: false, reached_at: null },
  { title: 'Complete!', at_percent: 100, reached: false, reached_at: null },
];

async function loadStore(globalDir: string): Promise<LearningStore> {
  try {
    const raw = await readFile(join(globalDir, LEARNING_FILENAME), 'utf-8');
    const store = JSON.parse(raw) as LearningStore;
    // Migrate: add streaks if missing
    if (!store.streaks) store.streaks = { current: 0, longest: 0, lastActiveDate: null };
    // Migrate: add new fields to existing curriculums
    for (const c of store.curriculums) {
      if (!c.completed_at) c.completed_at = c.status === 'completed' ? c.updated_at : null;
      if (!c.adaptive_level) c.adaptive_level = null;
      if (!c.milestones) c.milestones = DEFAULT_MILESTONES.map(m => ({ ...m }));
      if (!c.curriculum_learning_objectives) c.curriculum_learning_objectives = [];
      if (!c.curriculum_prerequisites) c.curriculum_prerequisites = '';
      if (!c.target_audience) c.target_audience = '';
      for (const mod of c.modules) {
        if (mod.status === 'locked') mod.status = 'available';
        for (const l of mod.lessons) {
          if (l.time_spent_minutes === undefined) l.time_spent_minutes = 0;
          if (l.started_at === undefined) l.started_at = null;
        }
      }
    }
    return store;
  } catch {
    return { curriculums: [], streaks: { current: 0, longest: 0, lastActiveDate: null } };
  }
}

async function saveStore(globalDir: string, store: LearningStore): Promise<void> {
  await mkdir(globalDir, { recursive: true });
  await writeFile(join(globalDir, LEARNING_FILENAME), JSON.stringify(store, null, 2), 'utf-8');
}

/**
 * Save the learning store to disk. Learning is local only — curriculums and
 * progress live in ~/.ava/learning.json and never leave the machine.
 */
async function persist(
  globalDir: string,
  store: LearningStore,
  _context: ToolExecutionContext,
): Promise<void> {
  // (Previously this POSTed the store to /api/learning/sync for signed-in
  // users — removed with the rest of cloud sync.)
  await saveStore(globalDir, store);
}

function generateId(): string {
  return crypto.randomUUID();
}

/** Check milestones and return any newly reached ones */
function checkMilestones(curriculum: Curriculum): string[] {
  const reached: string[] = [];
  for (const m of curriculum.milestones) {
    if (!m.reached && curriculum.progress_percent >= m.at_percent) {
      m.reached = true;
      m.reached_at = new Date().toISOString();
      reached.push(m.title);
    }
  }
  return reached;
}

/** Get adaptive difficulty based on recent performance */
function getAdaptiveDifficulty(curriculum: Curriculum): 'easy' | 'medium' | 'hard' {
  const scored: number[] = [];
  for (const mod of curriculum.modules) {
    for (const l of mod.lessons) {
      if (l.best_score !== null) scored.push(l.best_score);
    }
  }
  const recent = scored.slice(-3);
  if (recent.length === 0) return 'medium';
  const avg = recent.reduce((a, b) => a + b, 0) / recent.length;
  if (avg >= 90) return 'hard';
  if (avg >= 70) return 'medium';
  return 'easy';
}

/** Update learning streak */
function updateStreak(store: LearningStore): void {
  const today = new Date().toISOString().split('T')[0];
  if (store.streaks.lastActiveDate === today) return;

  const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
  if (store.streaks.lastActiveDate === yesterday) {
    store.streaks.current++;
  } else {
    store.streaks.current = 1;
  }
  store.streaks.longest = Math.max(store.streaks.longest, store.streaks.current);
  store.streaks.lastActiveDate = today;
}

/** Track time spent on a lesson */
function trackTime(lesson: Lesson): void {
  if (lesson.started_at) {
    const elapsed = (Date.now() - new Date(lesson.started_at).getTime()) / 60000;
    lesson.time_spent_minutes += Math.min(elapsed, 120); // Cap at 2 hours
    lesson.started_at = null;
  }
}

/** Generate recommendations based on completed curriculums */
function generateRecommendations(store: LearningStore): string[] {
  const recs: string[] = [];
  const completed = store.curriculums.filter(c => c.status === 'completed');
  const active = store.curriculums.filter(c => c.status === 'active');

  // Suggest next level for completed curriculums
  for (const c of completed) {
    if (c.level === 'beginner') recs.push(`You completed "${c.title}" (beginner). Consider an intermediate ${c.subject} curriculum.`);
    if (c.level === 'intermediate') recs.push(`You completed "${c.title}" (intermediate). Ready for advanced ${c.subject}?`);
  }

  // Find weak areas from quizzes
  for (const c of [...completed, ...active]) {
    for (const mod of c.modules) {
      for (const l of mod.lessons) {
        if (l.type === 'quiz' && l.best_score !== null && l.best_score < 70) {
          recs.push(`You scored ${l.best_score}% on "${l.title}" in ${c.title}. A focused review might help.`);
        }
      }
    }
  }

  // Suggest related topics based on tags
  const allTags = new Set(store.curriculums.flatMap(c => c.tags));
  if (allTags.has('python') && !allTags.has('data-science')) recs.push('You know Python — consider learning Data Science or Machine Learning.');
  if (allTags.has('javascript') && !allTags.has('typescript')) recs.push('You know JavaScript — TypeScript would be a natural next step.');
  if (allTags.has('react') && !allTags.has('nextjs')) recs.push('You know React — Next.js would expand your full-stack skills.');

  return recs.slice(0, 5);
}

/** Generate a completion certificate */
function generateCertificate(curriculum: Curriculum): string {
  const totalLessons = curriculum.modules.reduce((s, m) => s + m.lessons.length, 0);
  const totalQuizzes = curriculum.modules.reduce((s, m) => s + m.lessons.filter(l => l.type === 'quiz').length, 0);
  const totalTime = curriculum.modules.reduce((s, m) => s + m.lessons.reduce((ls, l) => ls + l.time_spent_minutes, 0), 0);
  const scores = curriculum.modules.flatMap(m => m.lessons.filter(l => l.best_score !== null).map(l => l.best_score!));
  const avgScore = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
  const hours = Math.floor(totalTime / 60);
  const mins = Math.round(totalTime % 60);

  return `# 🎓 Certificate of Completion\n\nThis certifies that you have successfully completed:\n\n` +
    `## **${curriculum.title}**\n\n` +
    `| | |\n|---|---|\n` +
    `| **Subject** | ${curriculum.subject} |\n` +
    `| **Level** | ${curriculum.level} |\n` +
    `| **Modules** | ${curriculum.modules.length} |\n` +
    `| **Lessons** | ${totalLessons} |\n` +
    `| **Quizzes** | ${totalQuizzes} |\n` +
    `| **Average Score** | ${avgScore}% |\n` +
    `| **Time Spent** | ${hours}h ${mins}m |\n` +
    `| **Completed** | ${curriculum.completed_at || new Date().toISOString()} |\n\n` +
    `---\n\n*Awarded by **Ava Supernova** — Your AI learning companion*`;
}

// ── Quiz answer matching helpers ─────────────────────────────────────
// Exact-string matching is too brittle for open-ended answers — "node js"
// fails against "Node.js", "javascripts" fails against "JavaScript". A
// typing learner shouldn't be marked wrong for a punctuation difference
// or a one-character typo. These helpers normalize formatting and allow
// a small edit-distance for short answers, while keeping the strict
// matcher for letter-keyed multiple choice.

/**
 * Normalize an answer for comparison: lowercase, collapse whitespace,
 * strip surrounding punctuation. Preserves alphanumerics and math/code
 * tokens (+, -, =, *, /, _) that often carry meaning in technical
 * answers ("a + b", "x = y").
 */
function normalizeAnswer(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\s.\-_]+/g, '')
    .replace(/[^\p{L}\p{N}+=*/]/gu, '')
    .trim();
}

/** Standard iterative Levenshtein distance. O(n·m). */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1).fill(0).map((_, j) => j);
  let curr = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

/**
 * Decide whether a user's answer matches the correct answer with a bit
 * of forgiveness for typos and formatting. Strategy:
 *  1. Exact lowercased trim match → pass.
 *  2. Normalized equality (drops punctuation, whitespace) → pass.
 *  3. For short answers (≤20 chars after normalization), allow a small
 *     edit-distance: ≤1 typo for ≤6 chars, ≤2 for ≤12 chars, ≤3 for ≤20.
 *     Rejects bigger differences so unrelated answers don't slip through.
 *
 * Multiple-choice grading still uses letter-to-option mapping in the
 * caller; this is the open-ended-text fallback.
 */
function answersMatch(userAnswer: string, correctAnswer: string): boolean {
  const u = userAnswer.trim().toLowerCase();
  const c = correctAnswer.trim().toLowerCase();
  if (u === c) return true;
  // Numbers and symbols are the answer, not spelling. "15" is one keystroke
  // from "10", and "x - 5" from "x + 5", and both used to pass as typos.
  const both = u + ' ' + c;
  if (/[+−=*/^<>%]|(^|\s)-|-(\s|$)/.test(both) || (/\d/.test(both) && /-/.test(both))) {
    const tidy = (s: string) => s.replace(/−/g, '-').replace(/\s+/g, '').replace(/[.!]+$/, '');
    return tidy(u).length > 0 && tidy(u) === tidy(c);
  }
  if (/\d/.test(both)) {
    const numbers = (s: string) => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).join(' ');
    const words = (s: string) => normalizeAnswer(s.replace(/\d+(?:[.,]\d+)*/g, ''));
    return numbers(u) === numbers(c) && words(u) === words(c);
  }
  const un = normalizeAnswer(userAnswer);
  const cn = normalizeAnswer(correctAnswer);
  if (un === cn && un.length > 0) return true;
  // Edit-distance forgiveness scaled by length so short-answer typos
  // don't fail the learner but unrelated long answers don't pass. Very short
  // words get none: one letter turns "no" into "on".
  if (un.length < 4 || cn.length < 4) return false;
  const refLen = Math.max(un.length, cn.length);
  if (refLen > 20) return false;
  const allowed = refLen <= 6 ? 1 : refLen <= 12 ? 2 : 3;
  return levenshtein(un, cn) <= allowed;
}

/** Tool arguments sometimes arrive as JSON text. Read either; null when it is neither. */
function readList<T>(value: unknown): T[] | null {
  if (Array.isArray(value)) return value as T[];
  if (typeof value !== 'string') return null;
  const text = value.trim();
  for (const attempt of [text, closeLostBraces(text)]) {
    const parsed = parseJsonForgivingly<unknown>(attempt);
    if (parsed.ok) return Array.isArray(parsed.value) ? parsed.value as T[] : null;
  }
  return null;
}

/** Why a list could not be read, pointing at the exact spot when there is one. */
function listProblem(field: string, value: unknown): string {
  if (typeof value !== 'string') return `\`${field}\` must be a list, and it arrived as ${typeof value}.`;
  const text = value.trim();
  const parsed = parseJsonForgivingly<unknown>(text);
  if (parsed.ok) return `\`${field}\` must be a list, and it arrived as something else. Send an array.`;
  const at = parsed.position;
  if (at === null || at >= text.length - 32) {
    return `\`${field}\` was cut off after ${text.length} characters, so nothing was saved. Send fewer items in one call.`;
  }
  return `\`${field}\` arrived as text with a mistake at character ${at}, near: …${text.slice(Math.max(0, at - 60), at + 40)}… Nothing was saved. ` +
    'Usually it is a bracket or a quote mark there. Send it as a real array rather than as text.';
}

/** A course by its id, or by its exact title when that is what was sent and only one has it. */
function findCourse(store: LearningStore, ref: string): Curriculum | undefined {
  const byId = store.curriculums.find((c) => c.id === ref);
  if (byId) return byId;
  const wanted = ref.trim().toLowerCase();
  const byTitle = store.curriculums.filter((c) => c.title.trim().toLowerCase() === wanted);
  return byTitle.length === 1 ? byTitle[0] : undefined;
}

/** One step, with what is needed to teach and mark it, and nothing about the ones after. */
function stepForTeaching(steps: LessonStep[], at: number, warmUp?: { heading: string; ending: string }): string {
  const s = steps[at];
  const it = s.interaction;
  const mode = stepMode(s);
  const lines = [warmUp?.heading ?? `**Step ${at + 1} of ${steps.length}**`];
  if (mode === 'faulty') lines.push('FAULTY: the course left the right answer out of the choices. Say so, teach the point, and record it as attempted. It does not count against them.');
  if (!warmUp) lines.push(`Teach: ${s.teach}`);
  lines.push(`Ask (${it.kind}): ${it.prompt}`);
  if (it.options?.length) lines.push(`Choices, in this order, all written alike (no bold, tick or comment on any one of them): ${shuffledOptions(s).join(' | ')}`);
  if (it.starter) lines.push(`Starter code: ${it.starter}`);
  // A table or code in the question is part of the question, and in chat it is easy to ask about it without showing it.
  if (it.starter || /```|^\s*\|.*\|\s*$/m.test(it.prompt)) lines.push('They cannot see this step, only your messages. Put the whole table or code from the question in your message, above the question, every row and line as it is here.');
  const marking = [
    warmUp && `What the lesson taught, for after they answer: ${s.teach}`,
    it.answer && `Right answer: ${it.answer}`,
    it.evaluation && `What a good answer has: ${it.evaluation}`,
    s.feedback?.incorrect && `Why the others are wrong: ${s.feedback.incorrect}`,
  ].filter(Boolean);
  if (marking.length) lines.push(`For you, not for them:\n${marking.map((m) => `- ${m}`).join('\n')}`);
  if (s.last_attempt && s.status !== 'not_started') lines.push(`Last time they answered: "${s.last_attempt}" (${s.status})`);
  if (!warmUp && s.interaction.kind !== 'choice') lines.push('If the teaching above works out the very thing they are about to be asked, leave that part out and use a different example, so the answer is still theirs to find.');
  if (/answer line/i.test(it.prompt)) lines.push('There is no "answer line" in chat: they just reply to you.');
  lines.push(warmUp?.ending ?? 'Teach this step only. Recording it with "record_steps" brings the next.');
  return lines.join('\n');
}

type StepResultInput = { step?: number; result?: string; answer?: string; goes?: number };

/** What a reported result may stand as. Their own words are the evidence: no answer, no mastered, and a wrong option is a wrong option however kindly it was meant. */
function settleResult(step: LessonStep | null, r: StepResultInput): { result?: 'mastered' | 'attempted'; answer: string; problem?: string } {
  const answer = typeof r.answer === 'string' ? r.answer.trim() : '';
  if (r.result !== 'mastered' && r.result !== 'attempted') return { answer, problem: 'result must be mastered or attempted.' };
  if (r.result === 'mastered' && !answer) return { answer, problem: 'mastered needs the answer they gave. Without one, record it as attempted.' };
  if (r.result === 'mastered' && step && stepMode(step) === 'choose' && !sameOption(answer, step.interaction.answer!) && step.interaction.options!.some((o) => sameOption(o, answer))) {
    return { result: 'attempted', answer, problem: `recorded as attempted: "${answer}" is not the right choice.` };
  }
  return { result: r.result, answer };
}

/** One warm-up question, or how the warm-up ended. */
function warmUpQuestion(curriculum: Curriculum, warm: WarmUp): string {
  const at = warm.items.findIndex((i) => !i.result);
  if (at === -1) {
    const next = upNext(curriculum);
    return 'That was the last warm-up question. Say in a few words how it went, no score, then ' + (next
      ? `carry straight on: "${next.lesson.title}" [lesson_id: ${next.lesson.id}].`
      : 'ask what they would like to do next.');
  }
  const found = findWarmUpLesson(curriculum, warm.items[at])!;
  const heading = `**Warm-up question ${at + 1} of ${warm.items.length}**, from "${found.lesson.title}"`;
  const ending = 'Ask this one only, from memory: no reminder first. Then call "review" again with step_results for this question number, which brings the next. If they would rather skip, call "review" with skip: true and move on without a word about it.';
  if (found.step) return stepForTeaching([found.step], 0, { heading, ending });
  return [heading, 'Ask one short question of your own about the main point of this, and judge what they say:', (found.lesson.content ?? '').slice(0, 6000), ending].join('\n');
}

/** How far a lesson is written and done, for the views Ava reads before teaching. */
function lessonState(lesson: Lesson): string {
  if (!isWritten(lesson)) return 'not written yet';
  if (!lesson.steps?.length) return 'written';
  const done = lesson.steps.filter((s) => s.status === 'mastered').length;
  return `written, ${lesson.steps.length} steps${done ? `, ${done} mastered` : ''}`;
}

// ── AVA_HOME resolution ──────────────────────────────────────────────

function getGlobalDir(context: ToolExecutionContext): string {
  const dir = context.sharedState?.globalDir as string | undefined;
  return dir ?? join(process.env.HOME || process.env.USERPROFILE || '.', '.ava');
}

// Pre-curriculum diagnostic. Runs before any curriculum exists, so it
// intentionally takes no curriculum/lesson arguments and returns a question
// set the Tutor can ask in chat. After answers are gathered, the model
// follows up with learning_create at the appropriate level.
function runAssessment(subject: string, claimedLevel: string): ToolResult {
  const ASSESSMENT_QUESTIONS: Record<'beginner' | 'intermediate' | 'advanced', string[]> = {
    beginner: [
      'What experience do you have with this topic?',
      'Have you built anything with it before?',
      'What do you want to be able to do after learning this?',
    ],
    intermediate: [
      "Describe a project you've built with this technology.",
      'What concepts do you find most challenging?',
      'What specific area do you want to deepen?',
    ],
    advanced: [
      "What's your experience with advanced patterns in this area?",
      'Have you contributed to open source projects using this?',
      'What specific edge cases or performance issues have you encountered?',
    ],
  };
  const level = (claimedLevel as 'beginner' | 'intermediate' | 'advanced') in ASSESSMENT_QUESTIONS
    ? (claimedLevel as 'beginner' | 'intermediate' | 'advanced')
    : 'beginner';
  const questions = ASSESSMENT_QUESTIONS[level];
  return {
    success: true,
    output:
      `**Assessment: ${subject}** (claimed level: ${level})\n\n` +
      `Find out what you still need, ONE question per message, and skip anything they have already told you:\n\n` +
      questions.map((q, i) => `${i + 1}. ${q}`).join('\n') +
      `\n\nTwo answers are usually enough. Then use learning_create to build the course at their level.`,
  };
}

// ══════════════════════════════════════════════════════════════════════
// Tool 1: learning_create — Ava builds a curriculum from conversation
// ══════════════════════════════════════════════════════════════════════

export class LearningCreateTool implements Tool {
  readonly name = 'learning_create';
  readonly description = 'Create a structured learning curriculum with modules and lessons for the user';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = true;

  readonly schema: FunctionSchema = {
    name: 'learning_create',
    description:
      'Create a learning curriculum skeleton. Ask the user what they want to learn, their level, and goals FIRST. ' +
      'Keep the tool call SMALL — just titles, types, and difficulty for each lesson. ' +
      'Do NOT include lesson content here — use learning_teach with action "write_content" to add content per-lesson after creation. ' +
      'This keeps the response fast and avoids timeouts.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Curriculum title (e.g., "Python Fundamentals")' },
        description: { type: 'string', description: 'Brief description' },
        subject: { type: 'string', description: 'Subject area' },
        level: { type: 'string', enum: ['beginner', 'intermediate', 'advanced', 'mixed'] },
        goal: { type: 'string', description: 'What the user wants to achieve' },
        estimated_hours: { type: 'number', description: 'Estimated total hours' },
        tags: { type: 'array', items: { type: 'string' } },
        learning_objectives: { type: 'array', items: { type: 'string' }, description: 'What the user will learn overall' },
        prerequisites: { type: 'string', description: 'What the user should already know' },
        target_audience: { type: 'string', description: 'Who this curriculum is designed for' },
        modules: {
          type: 'array',
          description: 'Ordered modules. Keep lessons lightweight — title, type, difficulty only. Content is added later via learning_teach.',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              description: { type: 'string' },
              lessons: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    type: { type: 'string', enum: ['concept', 'exercise', 'project', 'quiz', 'recap', 'challenge'] },
                    difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
                    estimated_minutes: { type: 'number' },
                  },
                  required: ['title', 'type'],
                },
              },
            },
            required: ['title', 'lessons'],
          },
        },
      },
      required: ['title', 'subject', 'level', 'modules'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const globalDir = getGlobalDir(context);
    const store = await loadStore(globalDir);

    const curriculum: Curriculum = {
      id: generateId(),
      source: 'ava',
      title: args.title as string,
      description: (args.description as string) ?? null,
      subject: args.subject as string,
      level: args.level as string,
      goal: (args.goal as string) ?? null,
      estimated_hours: (args.estimated_hours as number) ?? null,
      status: 'active',
      progress_percent: 0,
      tags: (args.tags as string[]) ?? [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      completed_at: null,
      adaptive_level: null,
      milestones: DEFAULT_MILESTONES.map(m => ({ ...m })),
      curriculum_learning_objectives: (args.learning_objectives as string[]) ?? [],
      curriculum_prerequisites: (args.prerequisites as string) ?? '',
      target_audience: (args.target_audience as string) ?? '',
      modules: ((args.modules as Array<Record<string, unknown>>) || []).map((mod) => ({
        id: generateId(),
        title: mod.title as string,
        description: (mod.description as string) ?? null,
        status: 'available' as const,
        progress_percent: 0,
        estimated_minutes: null,
        learning_objectives: (mod.learning_objectives as string[]) ?? [],
        lessons: ((mod.lessons as Array<Record<string, unknown>>) || []).map(lesson => ({
          id: generateId(),
          title: lesson.title as string,
          content: (lesson.content as string) ?? null,
          type: (lesson.type as Lesson['type']) || 'concept',
          status: 'not_started' as const,
          difficulty: (lesson.difficulty as Lesson['difficulty']) || 'medium',
          estimated_minutes: (lesson.estimated_minutes as number) ?? null,
          learning_objectives: [],
          prerequisites: [],
          resources: [],
          quiz_questions: [],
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
      })),
    };

    // Auto difficulty progression within modules
    for (const mod of curriculum.modules) {
      const lessonCount = mod.lessons.length;
      if (lessonCount >= 3) {
        mod.lessons.forEach((l, i) => {
          if (!l.difficulty || l.difficulty === 'medium') {
            const position = i / (lessonCount - 1);
            if (position < 0.33) l.difficulty = 'easy';
            else if (position < 0.67) l.difficulty = 'medium';
            else l.difficulty = 'hard';
          }
        });
      }
    }

    // Auto-calculate estimated_hours from lesson minutes if not provided
    if (!curriculum.estimated_hours) {
      const totalMins = curriculum.modules.reduce((s, m) =>
        s + m.lessons.reduce((ls, l) => ls + (l.estimated_minutes || 15), 0), 0);
      curriculum.estimated_hours = Math.round(totalMins / 60 * 10) / 10;
    }

    // Check prior curriculums for adaptive difficulty
    if (store.curriculums.length > 0) {
      const priorLevel = getAdaptiveDifficulty(store.curriculums[0]);
      curriculum.adaptive_level = priorLevel;
    }

    // Recalculate module estimated times
    recalculateProgress(curriculum);

    // Enforce single-active: a freshly created course becomes THE active one;
    // pause any previously-active course (its progress is kept).
    //
    // Only `active` is touched, so a course SAVED for later stays saved. It
    // was never opened, and calling it paused would read as abandoned.
    for (const c of store.curriculums) {
      if (c.status === 'active') c.status = 'paused';
    }
    store.curriculums.unshift(curriculum);
    await persist(globalDir, store, context);

    // Record what they're learning to memory so Ava knows across EVERY mode —
    // the main chat (which doesn't load the Teach learning-context) can recall
    // "they're currently learning X" and weave it into help / brainstorming.
    // Best-effort: never fail the course creation if memory is unavailable.
    try {
      const learning = `Currently learning ${curriculum.subject} — taking the course "${curriculum.title}" (${curriculum.level})` +
        (curriculum.goal ? `. Goal: ${curriculum.goal}` : '') + '.';
      const memorySession = context.sharedState?.memorySession as
        | { mem: { addFact: (f: Record<string, unknown>) => Promise<unknown> } }
        | undefined;
      // A fact about them (they started the course), from the tool itself.
      await memorySession?.mem.addFact({ text: learning, kind: 'event', scope: 'everywhere', source: 'tool', tags: ['learning', curriculum.subject] });
    } catch { /* memory is additive — course creation must still succeed */ }

    const totalLessons = curriculum.modules.reduce((sum, m) => sum + m.lessons.length, 0);
    const totalQuizzes = curriculum.modules.reduce((sum, m) => sum + m.lessons.filter(l => l.type === 'quiz').length, 0);
    const totalMinutes = curriculum.modules.reduce((sum, m) =>
      sum + m.lessons.reduce((s, l) => s + (l.estimated_minutes || 0), 0), 0);

    return {
      success: true,
      output: `Created curriculum: "${curriculum.title}"\n` +
        `Subject: ${curriculum.subject} | Level: ${curriculum.level}\n` +
        `${curriculum.modules.length} modules, ${totalLessons} lessons, ${totalQuizzes} quizzes` +
        (totalMinutes > 0 ? ` (~${Math.round(totalMinutes / 60)}h ${totalMinutes % 60}m)` : '') +
        (curriculum.goal ? `\nGoal: ${curriculum.goal}` : '') +
        `\n\nModules:\n${curriculum.modules.map((m, i) => {
          const time = m.estimated_minutes ? ` (~${m.estimated_minutes}m)` : '';
          return `  ${i + 1}. ${m.title} (${m.lessons.length} lessons${time})`;
        }).join('\n')}` +
        `\n\nNow use learning_teach with action "write_content" to add ` +
        `teaching content to the first lesson, then deliver it. Build content as the user progresses — ` +
        `don't try to write all lessons at once.`,
      metadata: { id: curriculum.id, modules: curriculum.modules.length, lessons: totalLessons },
    };
  }

}

// ══════════════════════════════════════════════════════════════════════
// Tool 2: learning_teach — Ava delivers a lesson or quiz
// ══════════════════════════════════════════════════════════════════════

export class LearningTeachTool implements Tool {
  readonly name = 'learning_teach';
  readonly description = 'Deliver a lesson, write teaching content, give feedback, run a quiz, or trigger a review for the user\'s active curriculum';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'learning_teach',
    description:
      'Teach the user by delivering lesson content, providing feedback, running quizzes, or triggering reviews. ' +
      'Use this after the user says they want to continue learning or asks about a specific topic. ' +
      'Actions: assess (diagnostic before creating curriculum — pass subject + assessment_level only, no curriculum_id needed), deliver (present lesson), write_content (author the lesson — pass `steps` for the interactive teach→do→check loop (preferred), following the step template returned for the lesson type), ' +
      'record_steps (tick off steps as the learner does them, so their lesson cards agree with the chat), ' +
      'set_quiz (persist quiz questions on a lesson — call this when you generate quiz questions so they survive restarts), ' +
      'feedback (give feedback — pass or fail), quiz (run quiz questions and grade), review (a short warm-up on finished lessons, one question at a time).',
    parameters: {
      type: 'object',
      properties: {
        curriculum_id: { type: 'string', description: 'ID of the curriculum' },
        lesson_id: { type: 'string', description: 'ID of the lesson to teach or update' },
        action: {
          type: 'string',
          enum: ['assess', 'set_active', 'deliver', 'record_steps', 'feedback', 'write_content', 'set_quiz', 'quiz', 'review'],
          description: 'assess = diagnostic before curriculum creation (pass subject+assessment_level, no curriculum_id required), set_active = make this the ONE active course Ava is teaching (pass curriculum_id only — pauses the others, keeps their progress; use when the learner wants to switch courses), deliver = open a written lesson and teach it, record_steps = tick off the steps the learner has just done (pass step_results), feedback = pass/fail once every step is recorded, write_content = author a lesson that is not written yet, as interactive `steps` (preferred) or legacy `content` (refused on a library lesson that is already written), set_quiz = persist quiz questions on a lesson, quiz = run quiz, review = the warm-up: two or three questions from finished lessons, one at a time. Pass curriculum_id to start it, or lesson_id too when they ask to go over one finished lesson; then step_results for the question just answered brings the next; skip: true leaves it',
        },
        subject: { type: 'string', description: 'For assess: the subject to assess knowledge in' },
        assessment_level: { type: 'string', enum: ['beginner', 'intermediate', 'advanced'], description: 'For assess: claimed level to verify' },
        content: { type: 'string', description: 'For write_content (legacy fallback — prefer `steps`): markdown teaching content. For feedback: Ava\'s feedback text.' },
        passed: { type: 'boolean', description: 'For feedback: did the user pass? true = completed, false = needs_review (retry)' },
        score: { type: 'number', description: 'For feedback/quiz: score 0-100. Ignored on a lesson with steps, which is scored from its recorded steps.' },
        skip: { type: 'boolean', description: 'For review: they would rather not do the warm-up' },
        step_results: {
          type: 'array',
          description: 'For record_steps, and for review with the question number as step: what the learner did on each step, one entry per step they have just worked through.',
          items: {
            type: 'object',
            properties: {
              step: { type: 'number', description: 'The step number as deliver listed it, starting at 1' },
              result: { type: 'string', enum: ['mastered', 'attempted'], description: 'mastered = they gave a right answer themselves, a second go after a hint included. attempted = anything else: not there yet, shown the answer, "I get it now" with nothing to show for it, too tired or too much today.' },
              answer: { type: 'string', description: 'What the learner actually answered, in their words. For a question with choices, the choice they ended on. Needed for mastered.' },
              goes: { type: 'number', description: 'How many goes it took, 1 if right first time' },
            },
            required: ['step', 'result'],
          },
        },
        quiz_answers: {
          type: 'array',
          items: { type: 'string' },
          description: 'For quiz: user\'s answers in order matching quiz_questions',
        },
        questions: {
          type: 'array',
          description: 'For set_quiz: the quiz questions to persist on this lesson. Replaces any existing questions. Fails if the array is empty.',
          items: {
            type: 'object',
            properties: {
              question: { type: 'string', description: 'The question text' },
              options: { type: 'array', items: { type: 'string' }, description: 'Multiple-choice options (optional for open-ended questions)' },
              correct_answer: { type: 'string', description: 'The correct answer. For multiple-choice, either the letter (A/B/C/D) or the full option text.' },
              explanation: { type: 'string', description: 'Why this answer is correct — shown to the learner after grading. Makes the quiz itself teach.' },
            },
            required: ['question', 'correct_answer'],
          },
        },
        steps: {
          type: 'array',
          description: 'For write_content: the interactive teach→do→check steps (the Brilliant-style loop). PREFERRED over `content`. Each step teaches one small bite, then has the learner DO something you check live. Aim for 3-6 steps that build to the learner doing the whole skill on their own example. Follow the step template returned for the lesson type.',
          items: {
            type: 'object',
            properties: {
              teach: { type: 'string', description: 'The bite of concept to present before the learner acts — ONE idea, ~1-2 sentences, markdown. Not a wall of text.' },
              interaction: {
                type: 'object',
                properties: {
                  kind: { type: 'string', enum: ['choice', 'free_text', 'code', 'predict'], description: 'choice = pick an option; free_text = type an answer Ava grades; code = write + run real code; predict = guess an outcome, then see it.' },
                  prompt: { type: 'string', description: 'What you ask the learner to DO — concrete and small.' },
                  options: { type: 'array', items: { type: 'string' }, description: 'For kind=choice and kind=predict: the options shown. One of them must be the answer, word for word.' },
                  answer: { type: 'string', description: 'For choice/predict: the canonical correct answer (deterministic check).' },
                  evaluation: { type: 'string', description: 'For free_text/code where there is no single right answer: the rubric you grade the learner\'s REAL attempt against, e.g. "has context + a task + a constraint, applied to a situation of their own". This is what lets Ava tutor open answers — always set it on free_text/code steps.' },
                  starter: { type: 'string', description: 'For kind=code: starter code placed in the sandbox.' },
                },
                required: ['kind', 'prompt'],
              },
              feedback: {
                type: 'object',
                description: 'For choice/predict deterministic checks: what to say on right vs wrong.',
                properties: {
                  correct: { type: 'string' },
                  incorrect: { type: 'string' },
                },
              },
            },
            required: ['teach', 'interaction'],
          },
        },
      },
      required: ['action'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const globalDir = getGlobalDir(context);
    const store = await loadStore(globalDir);

    const currId = args.curriculum_id as string | undefined;
    const action = args.action as string;
    let lessonId = args.lesson_id as string | undefined;
    // Marking the lesson that is open, without naming it: fine when only one can be meant.
    if (!lessonId && currId && (action === 'record_steps' || action === 'feedback')) {
      const open = findCourse(store, currId)?.modules.flatMap((m) => m.lessons).filter((l) => l.status === 'in_progress') ?? [];
      if (open.length === 1) lessonId = open[0].id;
    }
    const content = args.content as string | undefined;
    const passed = args.passed as boolean | undefined;
    const quizAnswers = readList<string>(args.quiz_answers) ?? undefined;
    const questions = readList(args.questions) as Array<{
      question: string;
      options?: string[];
      correct_answer: string;
      explanation?: string;
    }> | null;
    const steps = readList(args.steps) as Array<{
      teach: string;
      interaction: {
        kind: 'choice' | 'free_text' | 'code' | 'predict';
        prompt: string;
        options?: string[];
        answer?: string;
        evaluation?: string;
        starter?: string;
        feedback?: { correct?: string; incorrect?: string };
      };
      feedback?: { correct?: string; incorrect?: string };
    }> | null;

    // The 'assess' action runs BEFORE a curriculum exists — it generates
    // diagnostic questions for a subject the learner is about to start.
    // Skip the curriculum/lesson lookup that every other action needs.
    if (action === 'assess') {
      const subject = args.subject as string || 'general';
      const claimedLevel = args.assessment_level as string || 'beginner';
      return runAssessment(subject, claimedLevel);
    }

    // set_active makes ONE course the active one Ava teaches — pauses the rest
    // (their progress is kept). Needs only curriculum_id, so handle it before the
    // lesson lookup. Completed courses stay completed.
    if (action === 'set_active') {
      if (!currId) return { success: false, output: 'curriculum_id is required for set_active' };
      const target = findCourse(store, currId);
      if (!target) return { success: false, output: `Curriculum not found: ${currId}` };
      for (const c of store.curriculums) {
        if (c.status === 'completed') continue;
        // A course saved for later is left alone unless it IS the target.
        // Pausing something never opened would turn every saved course into
        // an abandoned one the first time the learner switched courses.
        if (c.status === 'not_started' && c.id !== target.id) continue;
        c.status = c.id === target.id ? 'active' : 'paused';
      }
      if (target.status === 'completed') target.status = 'active'; // re-activating a finished course to revisit
      await persist(globalDir, store, context);
      return { success: true, output: `Active course is now **${target.title}**. The others are paused (progress kept).` };
    }

    if (!currId || (!lessonId && action !== 'review')) {
      return { success: false, output: `curriculum_id and lesson_id are required for action "${action}"` };
    }

    const curriculum = findCourse(store, currId);
    if (!curriculum) return { success: false, output: `Curriculum not found: ${currId}` };

    // The warm-up: two or three questions from earlier lessons, one at a time.
    if (action === 'review') {
      const skipping = args.skip === true || args.skip === 'true';
      if (skipping && !readList(args.step_results)?.length) {
        curriculum.warm_up = { ...(openWarmUp(curriculum) ?? { items: [] }), at: new Date().toISOString(), skipped: true };
        await persist(globalDir, store, context);
        const next = upNext(curriculum);
        return { success: true, output: 'Skipped. Say nothing about it and carry on' + (next ? ` with "${next.lesson.title}" [lesson_id: ${next.lesson.id}].` : '.') };
      }
      let warm = openWarmUp(curriculum);
      const results = readList<StepResultInput>(args.step_results);
      if (results?.length) {
        if (!warm) return { success: false, output: 'There is no warm-up open. Call "review" without step_results to start one.' };
        const problems: string[] = [];
        for (const r of results) {
          const at = Number(r.step) - 1;
          const item = warm.items[at];
          if (!openWarmUp(curriculum)) break;
          if (!item) { problems.push(`There is no question ${r.step}; this warm-up has ${warm.items.length}.`); continue; }
          const { result, answer, problem } = settleResult(findWarmUpLesson(curriculum, item)?.step ?? null, r);
          if (problem) problems.push(`Question ${at + 1}: ${problem}`);
          if (result) recordWarmUp(curriculum, warm.items, at, result, answer || null);
        }
        // Answered this one and wants no more: the answer counts, the rest goes.
        if (skipping) curriculum.warm_up!.skipped = true;
        await persist(globalDir, store, context);
        if (skipping) {
          const next = upNext(curriculum);
          return { success: true, output: [...problems, 'Recorded, and the rest is skipped. Carry on' + (next ? ` with "${next.lesson.title}" [lesson_id: ${next.lesson.id}].` : '.')].join('\n') };
        }
        return { success: problems.length < results.length, output: [...problems, warmUpQuestion(curriculum, curriculum.warm_up!)].join('\n') };
      }
      // One left half way today picks up where it was, unless they asked for a lesson by name.
      if (!warm || lessonId || Date.now() - Date.parse(warm.at) > 12 * 3_600_000) {
        const items = pickWarmUp(curriculum, { lessonId });
        if (items.length === 0) {
          return { success: true, output: lessonId ? 'That lesson has nothing to ask about yet. Teach it with action "deliver".' : 'Nothing is due for another look. Carry on with the course.' };
        }
        warm = { at: new Date().toISOString(), items };
        curriculum.warm_up = warm;
        await persist(globalDir, store, context);
      }
      return { success: true, output: warmUpQuestion(curriculum, warm) };
    }

    let lesson: Lesson | undefined;
    let parentModule: Module | undefined;
    for (const mod of curriculum.modules) {
      lesson = mod.lessons.find(l => l.id === lessonId);
      if (lesson) { parentModule = mod; break; }
    }
    if (!lesson || !parentModule) return { success: false, output: `Lesson not found: ${lessonId}` };

    switch (action) {

      case 'deliver': {
        // Check prerequisites
        if (lesson.prerequisites.length > 0) {
          const allLessons = curriculum.modules.flatMap(m => m.lessons);
          const unmet = lesson.prerequisites.filter(pre => {
            const prereq = allLessons.find(l => l.title.toLowerCase() === pre.toLowerCase());
            return !prereq || prereq.status !== 'completed';
          });
          if (unmet.length > 0) {
            return { success: false, output: `Prerequisites not met: ${unmet.join(', ')}. Complete these first.` };
          }
        }

        lesson.status = 'in_progress';
        lesson.started_at = new Date().toISOString();
        curriculum.updated_at = new Date().toISOString();
        // Refresh the adaptive signal from recent quiz performance so the
        // Tutor's delivery this turn matches where the learner actually
        // is, not where they were when the curriculum was created.
        curriculum.adaptive_level = getAdaptiveDifficulty(curriculum);
        updateStreak(store);
        recalculateProgress(curriculum);
        await persist(globalDir, store, context);

        let out = `**${lesson.title}** (${lesson.type} · ${lesson.difficulty})`;
        if (lesson.estimated_minutes) out += ` · ~${lesson.estimated_minutes} min`;
        out += '\n';

        // How they are getting on, only once there is something to go on. A
        // brand-new learner used to be told their results were "solid".
        const pace = curriculum.modules.flatMap((m) => m.lessons).filter((l) => l.best_score !== null).length < 2 ? ''
          : curriculum.adaptive_level === 'easy' ? 'Their recent lessons were hard going: smaller steps and more worked examples.'
          : curriculum.adaptive_level === 'hard' ? 'Their recent lessons went very well: you can move quicker and ask for more of the why.'
          : '';
        if (pace) out += `\n_${pace}_\n`;

        if (lesson.steps && lesson.steps.length > 0) {
          // One step at a time, for real: the next arrives when this one is
          // recorded. Given all of them, she put two or three in one message.
          const mastered = lesson.steps.filter((s) => s.status === 'mastered').length;
          if (mastered > 0 && mastered < lesson.steps.length) out += `\n_They have already learned ${mastered} of the ${lesson.steps.length} steps. Pick up from here._\n`;
          out += `\n${stepForTeaching(lesson.steps, resumeIndex(lesson.steps))}`;
        } else if (lesson.content) {
          out += `\n${lesson.content}`;
        } else {
          out += `\nThis lesson has no content yet. Use action "write_content" to add teaching material.`;
        }

        if (lesson.resources.length > 0) {
          out += '\n\n**Resources:**\n';
          out += lesson.resources.map(r => `- ${r.title}${r.url ? ` — ${r.url}` : ''} [${r.type}]`).join('\n');
        }

        if (lesson.quiz_questions.length > 0 && lesson.type === 'quiz') {
          out += '\n\n**Quiz:**\n';
          out += lesson.quiz_questions.map((q, i) => {
            let qStr = `${i + 1}. ${q.question}`;
            if (q.options) qStr += '\n' + q.options.map((o, j) => `   ${String.fromCharCode(65 + j)}) ${o}`).join('\n');
            return qStr;
          }).join('\n\n');
        }

        return { success: true, output: out };
      }

      case 'write_content': {
        // Step templates — the Brilliant-style teach→do→check loop. This is the
        // guidance that makes a *generated* lesson feel crafted: small bites,
        // the learner doing the thing immediately, Ava grading their real
        // answer. Returned to the writer when the steps are thin or missing.
        const stepTemplates: Record<string, string> = {
          concept: '**Step template — Concept (teach→do→check loop)**\n' +
            'Break the idea into 3-6 small steps. Each: teach ONE bite (≤2 sentences), then have the learner USE it right away.\n' +
            '1. Open with a `predict` or `choice` that makes them FEEL the idea before you name it. Make the options about the same length, and give `feedback.incorrect` the reason a wrong pick is wrong.\n' +
            '2. Then `free_text` steps where they apply it to THEIR OWN example — set an `evaluation` rubric so you grade their real answer (e.g. "has X, Y and Z").\n' +
            '3. End on a synthesis step: they do the whole skill unaided on something real to them — that is the mastery check.\n' +
            'They learn by doing, not reading — never more than a bite of teach before an interaction.',
          exercise: '**Step template — Exercise**\n' +
            'Walk them INTO the solution, do not hand it over. `teach` the goal + first sub-step, then a `code`/`free_text` step for it (with `answer` or an `evaluation` rubric). Build up one checked sub-step at a time; final step assembles the whole thing, graded against acceptance criteria in `evaluation`.',
          project: '**Step template — Project**\n' +
            'A sequence of build milestones, each a `code` step the learner runs. `teach` the requirement + provide `starter` code; each milestone is a `code` interaction with an `evaluation` rubric ("does it do X?"); final step: it all works together.',
          challenge: '**Step template — Challenge**\n' +
            'Less scaffolding — they apply what they learned. One `teach` setting the problem + constraints, then a `code`/`free_text` step where they solve it with a tough `evaluation` rubric (and a bonus criterion). Hints only on a wrong attempt.',
          recap: '**Step template — Recap**\n' +
            'Active recall, not a summary to read. `predict`/`choice`/`free_text` steps that make them RETRIEVE each key idea from earlier lessons (with `answer` or `evaluation`), then an open step connecting them.',
          quiz: '**Quiz lessons** use action "set_quiz" for the questions; `write_content` only sets a short intro shown above them.',
        };

        // A library lesson is the course the learner chose, translated and
        // reviewed, with their progress on its steps. Until 23 Dec 2026 nothing
        // said it was already written and nothing stopped her writing over it.
        if (isLibraryCourse(curriculum) && isWritten(lesson)) {
          return {
            success: false,
            output: `"${lesson.title}" is already written (${lessonState(lesson)}) and belongs to a library course, so it stays as it is. ` +
              'Teach it with action "deliver". Explain it your own way, add examples or slow down in the conversation: that never needs the lesson rewritten.',
          };
        }
        if (args.steps !== undefined && !steps) {
          return { success: false, output: listProblem('steps', args.steps) };
        }
        const shapeless = (steps ?? []).findIndex((s) => !s?.interaction?.kind || !s.interaction.prompt?.trim());
        if (shapeless !== -1) {
          return { success: false, output: `Step ${shapeless + 1} has nothing for the learner to do, so nothing was saved. Every step needs \`teach\` and an \`interaction\` with a \`kind\` and a \`prompt\`.` };
        }

        // A question nobody can get right is refused, not warned about: she
        // saved them past the warning, and the learner was marked wrong.
        const unanswerable = (steps ?? []).findIndex((s) => stepMode(s as LessonStep) === 'faulty');
        if (unanswerable !== -1) {
          const it = steps![unanswerable].interaction;
          return {
            success: false,
            output: `Step ${unanswerable + 1} ("${it.prompt.trim().slice(0, 80)}") cannot be got right, so nothing was saved: ` +
              (it.answer?.trim() ? `its answer "${it.answer.trim().slice(0, 80)}" is not one of its options. Make one option match the answer word for word.` : 'it has no `answer`. Say which option is right, word for word, or make it a free_text step with an `evaluation`.'),
          };
        }

        // ── Preferred path: interactive steps (teach→do→check) ──
        if (steps && steps.length > 0) {
          const w: string[] = [];
          if (steps.length < 3 && lesson.type !== 'quiz') w.push('A lesson is a loop, not a card or two — aim for 3-6 steps that build to the learner doing the whole skill.');
          if (steps.some(s => !s.teach || s.teach.trim().length < 8)) w.push('Every step should teach a bite before it asks the learner to act.');
          const openNoRubric = steps.filter(s => (s.interaction?.kind === 'free_text' || s.interaction?.kind === 'code') && !s.interaction?.evaluation?.trim());
          if (openNoRubric.length) w.push(`${openNoRubric.length} open step(s) have no \`evaluation\` rubric — without it you can't grade the learner's real answer. That is the whole point; add one to each.`);
          const typedOnly = steps.filter(s => (s.interaction.kind === 'choice' || s.interaction.kind === 'predict') && (s.interaction.options ?? []).length < 2);
          if (typedOnly.length) w.push(`${typedOnly.length} choice/predict step(s) have fewer than two \`options\`, so the learner has little to pick from. Give at least three, one of them the \`answer\` word for word.`);
          const noReason = steps.filter(s => (s.interaction.kind === 'choice' || s.interaction.kind === 'predict') && !(s.feedback ?? s.interaction.feedback)?.incorrect?.trim());
          if (noReason.length) w.push(`${noReason.length} choice/predict step(s) do not say why a wrong pick is wrong. Give each a \`feedback.incorrect\`.`);
          if (!steps.some(s => s.interaction?.kind === 'free_text' || s.interaction?.kind === 'code')) w.push('No open step where the learner applies the skill to their OWN example — add at least one free_text/code step with an evaluation rubric. That is what makes it more than a clickthrough.');

          // Adding to a lesson she is half way through must not untick what the
          // learner has already done.
          const before = lesson.steps ?? [];
          lesson.steps = steps.map(s => {
            const kept = before.find((b) => b.interaction.prompt.trim() === s.interaction.prompt.trim());
            // Often sent one level too deep, where it used to be dropped.
            const feedback = s.feedback ?? s.interaction.feedback;
            return {
            id: kept?.id ?? generateId(),
            teach: s.teach,
            interaction: {
              kind: s.interaction.kind,
              prompt: s.interaction.prompt,
              options: s.interaction.options,
              answer: s.interaction.answer,
              evaluation: s.interaction.evaluation,
              starter: s.interaction.starter,
            },
            feedback: feedback && (feedback.correct || feedback.incorrect)
              ? { correct: feedback.correct ?? '', incorrect: feedback.incorrect ?? '' }
              : undefined,
            status: kept?.status ?? 'not_started' as const,
            attempts: kept?.attempts ?? 0,
            last_attempt: kept?.last_attempt ?? null,
            };
          });
          curriculum.updated_at = new Date().toISOString();
          await persist(globalDir, store, context);

          let out = `Wrote ${steps.length} interactive step${steps.length === 1 ? '' : 's'} for "${lesson.title}".`;
          if (w.length) out += `\n\n⚠️ Make it land:\n${w.map(x => `- ${x}`).join('\n')}\n\n${stepTemplates[lesson.type] || stepTemplates.concept}`;
          return { success: true, output: out };
        }

        // ── Legacy path: markdown content blob (read-then-test) ──
        if (!content) return { success: false, output: 'Provide `steps` (preferred — the interactive teach→do→check loop) or `content` (legacy markdown).' };

        const warnings: string[] = [];
        if (content.length < 100 && lesson.type !== 'quiz') warnings.push('Content seems short. Good lessons have depth — examples, explanations, edge cases.');
        if (lesson.type === 'concept' && !content.includes('example') && !content.includes('Example') && !content.includes('```')) {
          warnings.push('Concept lessons should include examples. Add code samples or real-world analogies.');
        }
        if (lesson.type === 'exercise' && !content.includes('expected') && !content.includes('output') && !content.includes('should')) {
          warnings.push('Exercises should have clear expected outcomes. What should the result look like?');
        }
        warnings.push('Prefer `steps` — an interactive teach→do→check loop the learner works through, not a blob they read.');

        lesson.content = content;
        curriculum.updated_at = new Date().toISOString();
        await persist(globalDir, store, context);

        let out = `Updated content for "${lesson.title}" (${content.length} chars)`;
        if (warnings.length > 0) {
          out += `\n\n⚠️ Quality notes:\n${warnings.map(x => `- ${x}`).join('\n')}`;
          out += `\n\n${stepTemplates[lesson.type] || ''}`;
        }
        return { success: true, output: out };
      }

      case 'record_steps': {
        const results = readList<StepResultInput>(args.step_results);
        if (!results?.length) return { success: false, output: 'record_steps needs `step_results`: a list of { step, result, answer }.' };
        const lessonSteps = lesson.steps ?? [];
        if (lessonSteps.length === 0) return { success: false, output: `"${lesson.title}" has no steps to record.` };
        const problems: string[] = [];
        for (const r of results) {
          const at = Number(r.step);
          const target = lessonSteps[at - 1];
          if (!target) { problems.push(`There is no step ${r.step}; this lesson has ${lessonSteps.length}.`); continue; }
          const { result, answer, problem } = settleResult(target, r);
          if (problem) problems.push(`Step ${at}: ${problem}`);
          if (!result) continue;
          recordStep(lesson, target.id, result, answer || null, Number(r.goes ?? 1));
        }
        curriculum.updated_at = new Date().toISOString();
        updateStreak(store);
        recalculateProgress(curriculum);
        await persist(globalDir, store, context);
        const next = lessonSteps.findIndex((s) => s.status !== 'attempted' && s.status !== 'mastered');
        return {
          success: problems.length < results.length,
          output: [
            ...problems,
            next === -1 ? 'Recorded. Every step has been worked through: finish with action "feedback".'
              : `Recorded. The next one:\n\n${stepForTeaching(lessonSteps, next)}`,
          ].join('\n'),
        };
      }

      case 'set_quiz': {
        if (isLibraryCourse(curriculum) && lesson.quiz_questions.length > 0) {
          return { success: false, output: `"${lesson.title}" already has its quiz, from the library. Run it with action "quiz".` };
        }
        if (!questions || questions.length === 0) {
          return { success: false, output: 'set_quiz requires at least one question. Pass `questions` as a non-empty array.' };
        }
        // Validate each question has the required fields. Fail loudly on
        // malformed input so the Quiz Master notices rather than silently
        // persisting an unusable quiz.
        for (let i = 0; i < questions.length; i++) {
          const q = questions[i];
          if (!q.question || !q.correct_answer) {
            return { success: false, output: `Question ${i + 1} is missing question or correct_answer.` };
          }
        }
        lesson.quiz_questions = questions.map(q => ({
          question: q.question,
          options: q.options,
          correct_answer: q.correct_answer,
          explanation: q.explanation,
        }));
        curriculum.updated_at = new Date().toISOString();
        await persist(globalDir, store, context);
        return {
          success: true,
          output: `Persisted ${questions.length} quiz question${questions.length === 1 ? '' : 's'} on "${lesson.title}". ` +
            `They are saved on this machine and survive restarts.`,
        };
      }

      case 'feedback': {
        // A lesson with steps is finished by doing them, not by saying so. The
        // cards read the same steps, so finishing over untouched ones left the
        // learner with a completed lesson and nothing ticked.
        const hasSteps = (lesson.steps?.length ?? 0) > 0;
        if (hasSteps && passed !== false) {
          const left = untouchedSteps(lesson.steps!).map((s) => lesson!.steps!.indexOf(s) + 1);
          if (left.length) {
            return {
              success: false,
              output: `Not finished yet: step ${left.join(', ')} of "${lesson.title}" ${left.length === 1 ? 'has' : 'have'} no result. ` +
                'If the learner has done them here, record them with action "record_steps". If not, do them together first.',
            };
          }
        }
        const score = hasSteps ? lessonScore(lesson.steps!) ?? undefined : args.score as number | undefined;
        if (content) lesson.ava_feedback = content;
        if (score !== undefined) {
          lesson.score = score;
          lesson.best_score = Math.max(lesson.best_score ?? 0, score);
        }
        lesson.attempts++;
        trackTime(lesson);
        updateStreak(store);

        if (passed === false) {
          lesson.status = 'needs_review';
          curriculum.updated_at = new Date().toISOString();
          curriculum.adaptive_level = getAdaptiveDifficulty(curriculum);
          recalculateProgress(curriculum);
          await persist(globalDir, store, context);
          return {
            success: true,
            output: `"${lesson.title}" — needs more work.` +
              (score !== undefined ? ` Score: ${score}% (attempt ${lesson.attempts})` : '') +
              (lesson.time_spent_minutes > 0 ? ` Time: ${Math.round(lesson.time_spent_minutes)}m` : '') +
              `\n${content || 'Review the material and try again when ready.'}` +
              `\nThe lesson stays unlocked — tell the user they can retry anytime.` +
              (store.streaks.current > 1 ? `\n🔥 Learning streak: ${store.streaks.current} days!` : ''),
          };
        }

        // Passed
        finishLesson(curriculum, lesson, { score: score ?? null });
        curriculum.adaptive_level = getAdaptiveDifficulty(curriculum);
        const newMilestones = checkMilestones(curriculum);
        await persist(globalDir, store, context);

        let feedbackOut = `"${lesson.title}" — completed!` +
          (score !== undefined ? ` Score: ${score}%` : '') +
          (lesson.attempts > 1 ? ` (${lesson.attempts} attempts)` : '') +
          (lesson.time_spent_minutes > 0 ? ` Time: ${Math.round(lesson.time_spent_minutes)}m` : '') +
          `\nCurriculum progress: ${curriculum.progress_percent}%`;
        if (newMilestones.length > 0) feedbackOut += `\n🎯 Milestone: ${newMilestones.join(', ')}`;
        if (store.streaks.current > 1) feedbackOut += `\n🔥 Learning streak: ${store.streaks.current} days!`;
        if (content) feedbackOut += `\n\n${content}`;
        return { success: true, output: feedbackOut };
      }

      case 'quiz': {
        if (!quizAnswers || quizAnswers.length === 0) {
          // No answers yet — deliver the quiz
          if (lesson.quiz_questions.length === 0) {
            return { success: false, output: 'This lesson has no quiz questions. Add them with write_content or create a new quiz lesson.' };
          }
          lesson.status = 'in_progress';
          curriculum.updated_at = new Date().toISOString();
          await persist(globalDir, store, context);

          let out = `**Quiz: ${lesson.title}**\n\n`;
          out += lesson.quiz_questions.map((q, i) => {
            let qStr = `**${i + 1}.** ${q.question}`;
            if (q.options) qStr += '\n' + q.options.map((o, j) => `   ${String.fromCharCode(65 + j)}) ${o}`).join('\n');
            return qStr;
          }).join('\n\n');
          out += '\n\nAsk the user to answer each question. Then call this tool again with quiz_answers to grade.';
          return { success: true, output: out };
        }

        // Grade the quiz
        let correct = 0;
        const results: string[] = [];
        for (let i = 0; i < lesson.quiz_questions.length; i++) {
          const q = lesson.quiz_questions[i];
          const userAnswer = quizAnswers[i] || '';
          q.user_answer = userAnswer;

          // Multiple-choice: user can answer with the letter (A/B/C/D)
          // or the option text. Stays strict on the letter mapping.
          let isCorrect = false;
          const typedOption = q.options?.find((o) => o.trim().toLowerCase() === userAnswer.trim().toLowerCase());
          if (q.options && /^[a-d]$/i.test(userAnswer.trim())) {
            const idx = userAnswer.trim().toUpperCase().charCodeAt(0) - 65;
            if (idx >= 0 && idx < q.options.length) {
              isCorrect = answersMatch(q.options[idx], q.correct_answer);
            }
          }
          // Open-ended (or option text typed out): forgiving match —
          // case / punctuation / whitespace insensitive plus a small
          // edit-distance budget for typos on short answers. See
          // answersMatch above for the strategy.
          // Someone who typed a WRONG option in full made a choice, not a typo.
          if (!isCorrect && !(typedOption && !answersMatch(typedOption, q.correct_answer))) {
            isCorrect = answersMatch(userAnswer, q.correct_answer);
          }

          q.is_correct = isCorrect;
          if (isCorrect) correct++;

          results.push(
            `${i + 1}. ${isCorrect ? '✓' : '✗'} ${q.question}\n` +
            `   Your answer: ${userAnswer}\n` +
            (isCorrect ? '' : `   Correct: ${q.correct_answer}\n`) +
            (q.explanation ? `   ${q.explanation}` : '')
          );
        }

        const quizScore = Math.round((correct / lesson.quiz_questions.length) * 100);
        lesson.score = quizScore;
        lesson.best_score = Math.max(lesson.best_score ?? 0, quizScore);
        lesson.attempts++;

        const passThreshold = 70;
        if (quizScore >= passThreshold) {
          lesson.status = 'completed';
          lesson.completed_at = new Date().toISOString();
        } else {
          lesson.status = 'needs_review';
        }

        curriculum.updated_at = new Date().toISOString();
        recalculateProgress(curriculum);
        await persist(globalDir, store, context);

        return {
          success: true,
          output: `**Quiz Results: ${lesson.title}**\n` +
            `Score: ${quizScore}% (${correct}/${lesson.quiz_questions.length})` +
            (lesson.attempts > 1 ? ` · Attempt ${lesson.attempts} · Best: ${lesson.best_score}%` : '') +
            `\n${quizScore >= passThreshold ? '🎉 Passed!' : '📚 Needs review — 70% required to pass.'}\n\n` +
            results.join('\n\n') +
            `\n\nCurriculum progress: ${curriculum.progress_percent}%`,
        };
      }

      default:
        return { success: false, output: `Unknown action: ${action}` };
    }
  }
}

// ══════════════════════════════════════════════════════════════════════
// Tool 3: learning_progress — View and manage learning progress
// ══════════════════════════════════════════════════════════════════════

export class LearningProgressTool implements Tool {
  readonly name = 'learning_progress';
  readonly description = 'View learning progress, list curriculums, find next lesson, check review schedule, or search across learning content';
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'learning_progress',
    description:
      'Check the user\'s learning progress. Can list all curriculums, show details of a specific one, ' +
      'find the next available lesson, check what needs review (spaced repetition), or search across ' +
      'all learning content by keyword/tag.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'detail', 'next_lesson', 'needs_review', 'search', 'stats', 'recommend', 'certificate', 'library_search', 'library_recommend'],
          description: 'list = all curriculums, detail = specific curriculum, next_lesson = next available, needs_review = spaced repetition due, search = keyword/tag search, stats = learning statistics, recommend = suggest what to learn next, certificate = completion certificate, library_search = search public Learning Library, library_recommend = get library recommendations based on your learning history',
        },
        curriculum_id: { type: 'string', description: 'For detail/next_lesson: which curriculum' },
        query: { type: 'string', description: 'For search: keyword or tag to search for' },
      },
      required: ['action'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const globalDir = getGlobalDir(context);
    const store = await loadStore(globalDir);

    const action = args.action as string;
    const currId = args.curriculum_id as string | undefined;
    const query = args.query as string | undefined;

    switch (action) {
      case 'list': {
        if (store.curriculums.length === 0) {
          return { success: true, output: 'No learning paths yet. Ask the user what they want to learn and create one with learning_create.' };
        }
        const list = store.curriculums.map(c => {
          const totalLessons = c.modules.reduce((s, m) => s + m.lessons.length, 0);
          const completedLessons = c.modules.reduce((s, m) => s + m.lessons.filter(l => l.status === 'completed').length, 0);
          return `- **${c.title}** (${c.subject}, ${c.level}) — ${completedLessons}/${totalLessons} lessons, ${Math.round(c.progress_percent)}% [${c.status}]\n  ${c.tags.length > 0 ? `Tags: ${c.tags.join(', ')} · ` : ''}ID: ${c.id}`;
        }).join('\n');
        return { success: true, output: `**Learning paths:**\n${list}` };
      }

      case 'detail': {
        if (!currId) return { success: false, output: 'curriculum_id is required for detail action' };
        const curriculum = findCourse(store, currId);
        if (!curriculum) return { success: false, output: `Curriculum not found: ${currId}` };

        let out = `# ${curriculum.title}\n`;
        out += `Subject: ${curriculum.subject} | Level: ${curriculum.level} | Progress: ${Math.round(curriculum.progress_percent)}%\n`;
        if (curriculum.goal) out += `Goal: ${curriculum.goal}\n`;
        if (curriculum.tags.length > 0) out += `Tags: ${curriculum.tags.join(', ')}\n`;
        if (isLibraryCourse(curriculum)) out += 'From the library: its written lessons are taught as they are, with action "deliver".\n';
        out += '\n';

        for (const mod of curriculum.modules) {
          const icon = mod.status === 'completed' ? '✓' : '▶';
          const time = mod.estimated_minutes ? ` (~${mod.estimated_minutes}m)` : '';
          out += `${icon} **${mod.title}** (${Math.round(mod.progress_percent)}%${time})\n`;
          if (mod.learning_objectives.length > 0) {
            out += `  Objectives: ${mod.learning_objectives.join(', ')}\n`;
          }
          for (const lesson of mod.lessons) {
            const lIcon = lesson.status === 'completed' ? '  ✓'
              : lesson.status === 'needs_review' ? '  ⟳'
              : lesson.status === 'in_progress' ? '  ▶' : '  ○';
            const scoreStr = lesson.best_score !== null ? ` (best: ${lesson.best_score}%)` : '';
            const timeStr = lesson.estimated_minutes ? ` ~${lesson.estimated_minutes}m` : '';
            out += `${lIcon} ${lesson.title} [${lesson.type}·${lesson.difficulty}${timeStr}]${scoreStr} — ${lessonState(lesson)} [id: ${lesson.id}]\n`;
          }
          out += '\n';
        }

        return { success: true, output: out, metadata: { id: curriculum.id } };
      }

      case 'next_lesson': {
        const curriculum = currId
          ? findCourse(store, currId)
          : store.curriculums.find(c => c.status === 'active');

        if (!curriculum) return { success: true, output: 'No active curriculum found.' };

        // Beside the next lesson, never in place of it.
        const warm = offerWarmUp(curriculum);
        const warmNote = warm ? `\n\nA warm-up is ready first: ${warm.length} question${warm.length === 1 ? '' : 's'} from earlier lessons (learning_teach action "review").` : '';

        const found = upNext(curriculum);
        if (found) {
          const { module: mod, lesson: next } = found;
          return {
            success: true,
            output: `Next lesson in "${curriculum.title}":\n` +
              `Module: ${mod.title}\n` +
              `Lesson: ${next.title} (${next.type} · ${next.difficulty})` +
              (next.estimated_minutes ? ` ~${next.estimated_minutes}m` : '') +
              (next.status === 'needs_review' ? ' ⟳ RETRY' : '') +
              `\n[curriculum_id: ${curriculum.id}, lesson_id: ${next.id}]\n` +
              // `steps` OR `content` — a steps lesson was being reported to
              // the learner as having nothing in it.
              (isWritten(next)
                ? `\n\nReady to start? It is ${lessonState(next)}: use learning_teach with action "deliver".`
                : '\nNo content yet — use learning_teach with action "write_content" first.') + warmNote,
            metadata: { curriculum_id: curriculum.id, lesson_id: next.id, type: next.type },
          };
        }

        return { success: true, output: `"${curriculum.title}" is complete! 🎉 Congratulations to the user.` };
      }

      case 'needs_review': {
        const results: string[] = [];
        for (const curr of store.curriculums) {
          if (curr.status !== 'active') continue;
          const reviews = dueLessons(curr);
          if (reviews.length > 0) {
            results.push(`**${curr.title}:**`);
            for (const r of reviews) {
              results.push(`  - ${r.lesson.title} (${r.module.title}) — ${r.lesson.review_count} reviews done`);
            }
          }
        }

        if (results.length === 0) {
          return { success: true, output: 'No lessons due for review. The spaced repetition schedule is on track.' };
        }

        return { success: true, output: `**Lessons due for review:**\n${results.join('\n')}` };
      }

      case 'search': {
        if (!query) return { success: false, output: 'query is required for search action' };
        const q = query.toLowerCase();
        const results: string[] = [];

        for (const curr of store.curriculums) {
          for (const mod of curr.modules) {
            for (const lesson of mod.lessons) {
              // Search the steps as well as the prose, or a Classroom course
              // is unfindable by anything except its title.
              const stepText = (lesson.steps ?? [])
                .map(st => `${st.teach} ${st.interaction?.prompt ?? ''}`)
                .join(' ')
                .toLowerCase();
              const matches =
                lesson.title.toLowerCase().includes(q) ||
                (lesson.content || '').toLowerCase().includes(q) ||
                stepText.includes(q) ||
                lesson.tags.some(t => t.toLowerCase().includes(q));

              if (matches) {
                results.push(`- **${lesson.title}** [${lesson.type}] in ${curr.title} > ${mod.title} [id: ${lesson.id}]`);
              }
            }
          }
        }

        if (results.length === 0) {
          return { success: true, output: `No lessons found matching "${query}".` };
        }

        return { success: true, output: `**Search results for "${query}":**\n${results.join('\n')}` };
      }

      case 'stats': {
        let totalLessons = 0;
        let completedLessons = 0;
        let totalQuizzes = 0;
        let totalScore = 0;
        let scoredQuizzes = 0;
        let totalMinutesEstimated = 0;
        let totalReviews = 0;

        for (const curr of store.curriculums) {
          for (const mod of curr.modules) {
            for (const lesson of mod.lessons) {
              totalLessons++;
              if (lesson.status === 'completed') completedLessons++;
              if (lesson.type === 'quiz') totalQuizzes++;
              if (lesson.best_score !== null) { totalScore += lesson.best_score; scoredQuizzes++; }
              if (lesson.estimated_minutes) totalMinutesEstimated += lesson.estimated_minutes;
              totalReviews += lesson.review_count;
            }
          }
        }

        let totalTimeSpent = 0;
        for (const curr of store.curriculums) {
          for (const mod of curr.modules) {
            for (const lesson of mod.lessons) {
              totalTimeSpent += lesson.time_spent_minutes;
            }
          }
        }
        const spentH = Math.floor(totalTimeSpent / 60);
        const spentM = Math.round(totalTimeSpent % 60);

        return {
          success: true,
          output: `**Learning Statistics:**\n` +
            `Curriculums: ${store.curriculums.length} (${store.curriculums.filter(c => c.status === 'active').length} active)\n` +
            `Lessons: ${completedLessons}/${totalLessons} completed\n` +
            `Quizzes: ${totalQuizzes} (avg score: ${scoredQuizzes > 0 ? Math.round(totalScore / scoredQuizzes) : 'N/A'}%)\n` +
            `Estimated time: ~${Math.round(totalMinutesEstimated / 60)}h ${totalMinutesEstimated % 60}m\n` +
            `Actual time spent: ${spentH}h ${spentM}m\n` +
            `Reviews completed: ${totalReviews}\n` +
            `Current streak: ${store.streaks.current} days (longest: ${store.streaks.longest})`,
        };
      }

      case 'recommend': {
        const recs = generateRecommendations(store);
        if (recs.length === 0) {
          return { success: true, output: 'No recommendations yet. Complete some lessons and I\'ll suggest what to learn next.' };
        }
        return { success: true, output: `**Recommendations:**\n${recs.map((r, i) => `${i + 1}. ${r}`).join('\n')}` };
      }

      case 'certificate': {
        if (!currId) return { success: false, output: 'curriculum_id is required for certificate action' };
        const cert = findCourse(store, currId);
        if (!cert) return { success: false, output: `Curriculum not found: ${currId}` };
        if (cert.progress_percent < 100) {
          return { success: false, output: `Curriculum is ${Math.round(cert.progress_percent)}% complete. Finish all lessons to earn your certificate.` };
        }
        return { success: true, output: generateCertificate(cert) };
      }

      case 'library_search': {
        const query = args.query as string;
        if (!query) return { success: false, output: 'query is required for library_search' };

        // The Library is public — no account needed (1 Nov 2026). This used to
        // refuse without one, though the server never asked for it.
        try {
          // In the user's language — the platform translates every course, and
          // Ava answers in that language; fetching English made her translate on the fly.
          const res = await fetch(`https://avasupernova.com/api/learning/library?search=${encodeURIComponent(query)}&limit=5${libraryLocaleQs()}`, {
            signal: AbortSignal.timeout(8000),
          });
          if (!res.ok) return { success: false, output: 'Failed to search library' };
          const data = await res.json() as { paths: Array<{ title: string; subject: string; level: string; description: string; fork_count: number; rating_sum: number; rating_count: number; estimated_hours: number; source: string; id: string }> };
          if (!data.paths?.length) return { success: true, output: `No library paths found for "${query}". Try a different search term, or I can create a custom learning path for you.` };

          const results = data.paths.map((p, i) => {
            const rating = p.rating_count > 0 ? `${(p.rating_sum / p.rating_count).toFixed(1)}/5` : 'No ratings yet';
            const badge = p.source === 'curated' ? ' [Curated by Ava]' : '';
            return `${i + 1}. **${p.title}**${badge}\n   ${p.subject} · ${p.level} · ${p.estimated_hours || '?'}h · ${p.fork_count} learners · ${rating}\n   ${p.description?.slice(0, 120) || ''}`;
          }).join('\n\n');

          return { success: true, output: `**Learning Library — "${query}"**\n\n${results}\n\nSay "start [title]" to fork a path and begin learning, or I can create a custom one.` };
        } catch {
          return { success: false, output: 'Library search timed out. Try again, or I can create a custom learning path.' };
        }
      }

      case 'library_recommend': {
        const localRecs = generateRecommendations(store);
        let libraryRecs = '';

        // Public — everyone gets the Library's picks, not only account holders.
        {
          try {
            const completedLevels = store.curriculums
              .filter(c => c.status === 'completed')
              .map(c => c.level);
            const nextLevel = completedLevels.includes('beginner') && !completedLevels.includes('intermediate')
              ? 'intermediate'
              : completedLevels.includes('intermediate') && !completedLevels.includes('advanced')
                ? 'advanced'
                : 'beginner';

            const res = await fetch(`https://avasupernova.com/api/learning/library?sort=popular&level=${nextLevel}&limit=3${libraryLocaleQs()}`, {
              signal: AbortSignal.timeout(5000),
            });
            if (res.ok) {
              const data = await res.json() as { paths: Array<{ title: string; subject: string; level: string; fork_count: number; source: string }> };
              if (data.paths?.length) {
                libraryRecs = '\n\n**From the Learning Library:**\n' + data.paths.map((p, i) => {
                  const badge = p.source === 'curated' ? ' [Curated]' : '';
                  return `${i + 1}. ${p.title}${badge} (${p.level}, ${p.fork_count} learners)`;
                }).join('\n');
              }
            }
          } catch { /* non-fatal */ }
        }

        const output = localRecs.length > 0
          ? localRecs.join('\n') + libraryRecs
          : libraryRecs
            ? 'Based on your learning history:' + libraryRecs
            : 'Start your first learning path! Say "teach me [topic]" or browse the Learning Library in your dashboard.';

        return { success: true, output };
      }

      default:
        return { success: false, output: `Unknown action: ${action}` };
    }
  }
}
