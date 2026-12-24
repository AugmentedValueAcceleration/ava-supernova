import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildCoachMessages, cleanCoachReply, coachStep, dueLessons, inlineParts, lessonMarkdown, offerWarmUp, pickWarmUp, recordWarmUp, warmUpLesson,
  formatLearnerContext, type CoachRequest, type Curriculum,
} from '../src/learning/index.js';
import { LearningTeachTool, LearningProgressTool } from '../src/tools/learning.js';

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const step = (id: string, status = 'mastered', attempts = 1, kind = 'choice') => ({
  id, teach: `Teach ${id}`, status, attempts, last_attempt: null,
  interaction: kind === 'choice' ? { kind, prompt: `Ask ${id}`, options: ['red', 'blue', 'green'], answer: 'blue' } : { kind, prompt: `Ask ${id}`, evaluation: 'says why' },
});
const lesson = (id: string, over: Record<string, unknown> = {}) => ({
  id, title: `Lesson ${id}`, content: null, type: 'concept', status: 'completed', difficulty: 'easy', estimated_minutes: 5,
  learning_objectives: [], prerequisites: [], resources: [], quiz_questions: [], score: 50, attempts: 1, best_score: 50, ava_feedback: null,
  completed_at: ago(2), last_reviewed_at: null, review_count: 0, tags: [], time_spent_minutes: 5, started_at: ago(2),
  steps: [step(`${id}1`), step(`${id}2`)], ...over,
});
const course = (lessons: unknown[]): Curriculum => ({
  id: 'c1', title: 'Course', description: null, subject: 'S', level: 'beginner', goal: null, estimated_hours: 1, status: 'active', progress_percent: 50,
  modules: [{ id: 'm1', title: 'Module', description: null, status: 'in_progress', progress_percent: 50, estimated_minutes: 5, learning_objectives: [], lessons }],
  tags: [], created_at: ago(5), updated_at: ago(1), completed_at: null, adaptive_level: null, milestones: [],
} as unknown as Curriculum);

describe('what a warm-up asks', () => {
  it('finds finished lessons that are due, most overdue first, and leaves the rest alone', () => {
    const c = course([lesson('a', { completed_at: ago(0.2) }), lesson('b'), lesson('d', { completed_at: ago(9) }),
      lesson('e', { completed_at: ago(20), last_reviewed_at: ago(2), review_count: 2 }), lesson('f', { status: 'in_progress' })]);
    expect(dueLessons(c).map((d) => d.lesson.id)).toEqual(['d', 'b']);
  });
  it('asks what they never got first, then one from each lesson in turn, three at most', () => {
    const c = course([lesson('a', { steps: [step('a1'), step('a2', 'mastered', 4)] }), lesson('b', { steps: [step('b1'), step('b2', 'attempted', 2)] })]);
    expect(pickWarmUp(c).map((i) => i.step_id)).toEqual(['b2', 'a2', 'a1']);
  });
  it('leaves written steps out while there are two quick ones', () => {
    const c = course([lesson('a', { steps: [step('a1'), step('a2', 'attempted', 3, 'free_text')] }), lesson('b', { steps: [step('b1')] })]);
    expect(pickWarmUp(c).map((i) => i.step_id)).toEqual(['a1', 'b1']);
    expect(pickWarmUp(course([lesson('a', { steps: [step('a2', 'attempted', 3, 'free_text')] })])).map((i) => i.step_id)).toEqual(['a2']);
  });
  it('never asks a question the course got wrong', () => {
    const bad = { ...step('x', 'attempted'), interaction: { kind: 'choice', prompt: 'p', options: ['one', 'two'], answer: 'three' } };
    expect(pickWarmUp(course([lesson('a', { steps: [bad] })]))).toEqual([]);
  });
  it('is offered once a day, and not when nothing is due', () => {
    const c = course([lesson('a')]);
    expect(offerWarmUp(c)).toHaveLength(2);
    c.warm_up = { at: ago(0.1), items: [], skipped: true };
    expect(offerWarmUp(c)).toBeNull();
    c.warm_up.at = ago(1.1);
    expect(offerWarmUp(c)).toHaveLength(2);
    expect(offerWarmUp(course([lesson('a', { completed_at: ago(0.1) })]))).toBeNull();
  });
  it('gives the cards fresh steps that cannot be mixed up', () => {
    const c = course([lesson('a', { steps: [step('s1', 'attempted')] }), lesson('b', { steps: [step('s1')] })]);
    const { steps } = warmUpLesson(c);
    expect(steps.map((s) => [s.id, s.status, s.last_attempt])).toEqual([['a:s1', 'not_started', null], ['b:s1', 'not_started', null]]);
    expect(c.modules[0].lessons[0].steps![0].status).toBe('attempted');
  });
});

describe('what a warm-up changes', () => {
  it('finishes what they had not got, raises the score, and comes back later', () => {
    const c = course([lesson('a', { steps: [step('a1', 'attempted'), step('a2')] })]);
    const items = pickWarmUp(c);
    recordWarmUp(c, items, 0, 'mastered', 'blue');
    const l = c.modules[0].lessons[0];
    expect(l.steps![0].status).toBe('mastered');
    expect(l.best_score).toBe(100);
    expect(l.last_reviewed_at).toBeNull();
    recordWarmUp(c, items, 1, 'mastered', 'blue');
    recordWarmUp(c, items, 1, 'mastered', 'blue');
    expect(l.review_count).toBe(1);
    expect(dueLessons(c)).toEqual([]);
  });
  it('never takes back what was learned, and brings a wobbly lesson back just as soon', () => {
    const c = course([lesson('a')]);
    const items = pickWarmUp(c);
    recordWarmUp(c, items, 0, 'attempted', 'red');
    recordWarmUp(c, items, 1, 'mastered', 'blue');
    const l = c.modules[0].lessons[0];
    expect(l.steps!.map((s) => s.status)).toEqual(['mastered', 'mastered']);
    expect(l.review_count).toBe(0);
    expect(l.last_reviewed_at).not.toBeNull();
  });
});

describe('the warm-up in chat', () => {
  let dir: string;
  const run = (args: Record<string, unknown>) => new LearningTeachTool().execute({ curriculum_id: 'c1', ...args }, { sharedState: { globalDir: dir } } as never);
  const read = async () => JSON.parse(await readFile(join(dir, 'learning.json'), 'utf8')).curriculums[0] as Curriculum;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'warm-'));
    const c = course([lesson('a', { steps: [step('a1', 'attempted'), step('a2')] }), lesson('n', { status: 'not_started', completed_at: null })]);
    await writeFile(join(dir, 'learning.json'), JSON.stringify({ curriculums: [c], streaks: { current: 0, longest: 0, lastActiveDate: null } }));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('asks one question at a time and then carries on', async () => {
    const first = await run({ action: 'review' });
    expect(first.output).toContain('question 1 of 2');
    expect(first.output).not.toContain('Ask a2');
    const second = await run({ action: 'review', step_results: [{ step: 1, result: 'mastered', answer: 'blue' }] });
    expect(second.output).toContain('Ask a2');
    const wrong = await run({ action: 'review', step_results: [{ step: 2, result: 'mastered', answer: 'red' }] });
    expect(wrong.output).toContain('not the right choice');
    expect(wrong.output).toContain('Lesson n');
    expect((await read()).warm_up!.items.map((i) => i.result)).toEqual(['mastered', 'attempted']);
  });
  it('skips without a fuss and does not ask again today', async () => {
    expect((await run({ action: 'review', skip: true })).output).toContain('Lesson n');
    expect(offerWarmUp(await read())).toBeNull();
  });
  it('keeps an answer given along with "no more"', async () => {
    await run({ action: 'review' });
    expect((await run({ action: 'review', skip: true, step_results: [{ step: 1, result: 'mastered', answer: 'blue' }] })).output).toContain('Lesson n');
    const c = await read();
    expect(c.modules[0].lessons[0].steps![0].status).toBe('mastered');
    expect(offerWarmUp(c)).toBeNull();
  });
  it('goes over one finished lesson when asked by name', async () => {
    await run({ action: 'review', skip: true });
    expect((await run({ action: 'review', lesson_id: 'a' })).output).toContain('Lesson a');
  });
  it('is told to her beside the next lesson, never in place of it', async () => {
    const store = { curriculums: [await read()], streaks: { current: 0, longest: 0, lastActiveDate: null } };
    expect(formatLearnerContext(store)).toMatch(/Next lesson: Lesson n[\s\S]*Warm-up ready: 2 questions/);
    const next = await new LearningProgressTool().execute({ action: 'next_lesson' }, { sharedState: { globalDir: dir } } as never);
    expect(next.output).toMatch(/Lesson: Lesson n[\s\S]*warm-up is ready first: 2 questions/);
  });
});

describe('Ask Ava on a step', () => {
  const req: CoachRequest = { want: 'ask', teach: 'Group 2 loses two electrons.', prompt: 'Which ion does magnesium make?', options: ['Mg plus one', 'Mg two plus', 'Mg minus'], answer: 'Mg two plus', picked: '', question: 'what is an ion' };
  it('knows the step, their answer and what was said before', () => {
    const m = buildCoachMessages({ ...req, picked: 'Mg minus', before: [{ q: 'hi', a: 'hello' }] });
    expect(m.map((x) => x.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(m[0].content).toContain('Their answer so far: Mg minus');
    expect(m[0].content).toContain('(for you only)');
    expect(m[3].content).toBe('what is an ion');
  });
  it('never shows a reply that singles out the answer, until it is showing', () => {
    expect(cleanCoachReply('It is Mg two plus.', req)).toBeNull();
    expect(cleanCoachReply('It is Mg two plus.', { ...req, answered: true })).toContain('two plus');
    expect(cleanCoachReply('An ion has gained or lost electrons.', req)).toContain('ion');
    expect(cleanCoachReply('Compare Mg plus one with Mg two plus.', req)).toContain('Compare');
    expect(cleanCoachReply('Yes, that is what it means.', { ...req, options: ['Yes', 'No'], answer: 'Yes' })).toContain('Yes');
  });
  it('tries once more when the first reply gives it away', async () => {
    const said = ['Mg two plus', 'Count what it loses.'];
    let calls = 0;
    const provider = { createCompletion: async () => ({ choices: [{ message: { content: said[calls++] } }] }) };
    expect(await coachStep(provider, 'm', req)).toBe('Count what it loses.');
    expect(await coachStep({ createCompletion: async () => { throw new Error('x'); } }, 'm', req)).toBeNull();
  });
});

describe('lesson words', () => {
  it('keeps characters that were never formatting', () => {
    expect(lessonMarkdown('**bold** and __pycache__ and 2*n*3')).toBe('**bold** and \\_\\_pycache\\_\\_ and 2\\*n\\*3');
    expect(lessonMarkdown('run `__init__` now\n```\na*b*c __x__\n```')).toBe('run `__init__` now\n```\na*b*c __x__\n```');
    expect(lessonMarkdown('I moved ______ by')).toBe('I moved \\_\\_\\_\\_\\_\\_ by');
  });
  it('closes bold that runs into the next word, and touches nothing else', () => {
    expect(lessonMarkdown('**Hast du Zeit?**가 됩니다')).toBe('**Hast du Zeit?**\u200A가 됩니다');
    expect(lessonMarkdown('これは**「はい」**です。**Gut**は')).toBe('これは\u200A**「はい」**\u200Aです。**Gut**は');
    for (const same of ['**Hola, ¿qué tal?** (Hi). **Bien** means', 'A **bold** word', 'one alone?**x', '`**a?**b`', '```\n**a?**b\n```', '***a?***b']) expect(lessonMarkdown(same)).toBe(same);
  });
  it('reads a choice as one line', () => {
    expect(inlineParts('- 5')).toEqual([{ kind: 'text', text: '- 5' }]);
    expect(inlineParts('use `git add` **now**')).toEqual([{ kind: 'text', text: 'use ' }, { kind: 'code', text: 'git add' }, { kind: 'text', text: ' ' }, { kind: 'bold', text: 'now' }]);
    expect(inlineParts('2*3*4 and 2 * 3 * 4')).toEqual([{ kind: 'text', text: '2*3*4 and 2 * 3 * 4' }]);
  });
});
