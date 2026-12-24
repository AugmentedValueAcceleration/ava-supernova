// The one set of rules for playing, marking and finishing a lesson, and the
// teaching tool that uses them. Everything here was broken for real learners
// until 23 Dec 2026.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  countedSteps, finishLesson, isExactAnswer, isLibraryCourse, lessonScore, libraryPathToCurriculum,
  recalculateProgress, recordStep, takeUpCourse, resumeIndex, stepMode, stepRubric, untouchedSteps, upNext,
  buildCoachMessages, checkCourse, cleanCoachReply, coachStep, formatLearnerContext, hasSecondGo, shuffledOptions, type CoachRequest, type Curriculum, type LibraryPathInput,
} from '../src/learning/index.js';
import { Conductor } from '../src/personas/conductor.js';
import { LearningCreateTool, LearningProgressTool, LearningTeachTool } from '../src/tools/learning.js';

const pick = { teach: 'Subtract in order.', interaction: { kind: 'choice' as const, prompt: '5 less than n?', options: ['n - 5', '5 - n'], answer: 'n - 5' } };
const typed = { teach: 'Group 2 is metals.', interaction: { kind: 'predict' as const, prompt: 'Metal or non-metal?', answer: 'metal' } };
const broken = { teach: 'HEAD names your branch.', interaction: { kind: 'choice' as const, prompt: 'What is HEAD?', options: ['The remote', 'A tag'], answer: 'Your branch' } };
const open = { teach: 'Now you.', interaction: { kind: 'free_text' as const, prompt: 'Write one of your own.', evaluation: 'Names the letter.' } };
const lesson = (title: string, steps: unknown[] = [pick, open]) => ({ title, steps });
const path = (over: Partial<LibraryPathInput> = {}): LibraryPathInput => ({
  id: 'lib-1', title: 'Algebra', description: null, subject: 'Maths', level: 'beginner', goal: null, estimated_hours: 1,
  content: { modules: [{ title: 'One', lessons: [lesson('A')] }, { title: 'Two', lessons: [lesson('B'), lesson('C')] }] } as LibraryPathInput['content'],
  ...over,
});

describe('how a step is played', () => {
  it('always gives the learner something to do', () => {
    expect(stepMode(pick)).toBe('choose');
    expect(stepMode(typed)).toBe('write');
    expect(stepMode(open)).toBe('write');
    expect(stepMode(broken)).toBe('faulty');
    expect(stepMode({ interaction: { kind: 'choice', prompt: '?', options: ['A) n - 5', 'b) 5'], answer: 'n - 5' } })).toBe('choose');
  });

  it('marks a typed prediction against the answer, and never gives it away', () => {
    expect(stepRubric(typed)).toContain('The right answer is: metal');
    expect(stepRubric(typed)).toContain('do NOT state the right answer');
    expect(stepRubric(open)).toBe('Names the letter.');
    expect(isExactAnswer(' Metal. ', 'metal')).toBe(true);
    expect(isExactAnswer('non-metal', 'metal')).toBe(false);
    expect(isExactAnswer('', '')).toBe(false);
  });

  it('leaves our mistakes out of the score, and does not get stuck on them', () => {
    const steps = [{ ...pick, status: 'mastered' as const }, { ...broken, status: 'attempted' as const }, { ...open, status: 'attempted' as const }];
    expect(countedSteps(steps)).toHaveLength(2);
    expect(lessonScore(steps)).toBe(50);
    expect(resumeIndex(steps)).toBe(2);
    expect(untouchedSteps(steps)).toHaveLength(0);
    expect(lessonScore([{ ...broken, status: 'attempted' }])).toBeNull();
  });
});

describe('what opens next', () => {
  it('locks nothing, and reads old padlocks as open', () => {
    const c = libraryPathToCurriculum(path());
    expect(c.modules.map((m) => m.status)).toEqual(['available', 'available']);
    c.modules[1].status = 'locked';
    recalculateProgress(c);
    expect(c.modules[1].status).toBe('available');
  });

  it('goes on to the next module when one is finished, and completes only at the end', () => {
    const c = libraryPathToCurriculum(path());
    const [a, b, last] = c.modules.flatMap((m) => m.lessons);
    finishLesson(c, a, { score: 100, minutes: 900 });
    expect(a.time_spent_minutes).toBe(120);
    expect(c.modules[0].status).toBe('completed');
    expect(upNext(c)?.lesson.title).toBe('B');
    expect(formatLearnerContext({ curriculums: [c], streaks: { current: 0, longest: 0, lastActiveDate: null } })).toContain('Next lesson: B');
    finishLesson(c, b, { score: 50 });
    expect(c.status).toBe('active');
    finishLesson(c, last, { score: null });
    expect(last.score).toBeNull();
    expect([c.status, c.progress_percent, upNext(c)]).toEqual(['completed', 100, null]);
    expect(c.completed_at).toBeTruthy();
  });

  it('never calls a course complete by rounding up', () => {
    const c = libraryPathToCurriculum(path({ content: { modules: [{ title: 'Big', lessons: Array.from({ length: 300 }, (_, i) => lesson(`L${i}`)) }] } as LibraryPathInput['content'] }));
    c.modules[0].lessons.slice(1).forEach((l) => { l.status = 'completed'; });
    recalculateProgress(c);
    expect([c.status, c.progress_percent]).toEqual(['active', 99]);
  });
});

describe('whose lesson it is', () => {
  it('knows a library course, including ones saved before it was recorded', () => {
    const c = libraryPathToCurriculum(path());
    expect([c.source, c.library_path_id]).toEqual(['library', 'lib-1']);
    delete c.source;
    expect(isLibraryCourse(c)).toBe(true);
    c.modules[1].lessons[1].steps = undefined;
    expect(isLibraryCourse(c)).toBe(false);
    expect(isLibraryCourse({ ...c, source: 'ava' })).toBe(false);
  });
});

describe('starting a library course', () => {
  const copy = (id = 'lib-1') => libraryPathToCurriculum(path({ id }));
  it('makes it the course being taught, and pauses only the one before', () => {
    const [before, saved, done] = [copy('a'), copy('b'), copy('c')];
    saved.status = 'not_started'; done.status = 'completed';
    const r = takeUpCourse([before, saved, done], copy());
    expect(r.curriculums.map((c) => c.status)).toEqual(['active', 'paused', 'not_started', 'completed']);
    expect([r.began, r.firstLesson]).toEqual([true, 'A']);
  });
  it('never adds one twice, and keeps what they did', () => {
    const mine = copy(); mine.status = 'paused'; mine.modules[0].lessons[0].status = 'completed';
    const r = takeUpCourse([copy('a'), mine], copy());
    expect(r.curriculums).toHaveLength(2);
    expect(r.course).toBe(mine);
    expect([mine.status, r.began, r.firstLesson]).toEqual(['active', false, null]);
  });
  it('knows a copy from an older version, which has no library id', () => {
    const old = copy(); delete old.library_path_id; delete old.source; old.status = 'paused';
    const r = takeUpCourse([old], copy());
    expect(r.curriculums).toEqual([old]);
    expect([old.status, old.library_path_id]).toEqual(['active', copy().library_path_id]);
    const hers = copy(); delete hers.library_path_id; hers.source = 'ava';
    expect(takeUpCourse([hers], copy()).curriculums).toHaveLength(2);
  });
  it('opens a saved one at its first lesson, and lets a finished one be taken again', () => {
    const saved = copy(); saved.status = 'not_started';
    expect(takeUpCourse([saved], copy()).firstLesson).toBe('A');
    const done = copy(); done.status = 'completed';
    expect(takeUpCourse([done], copy()).curriculums.map((c) => c.status)).toEqual(['active', 'completed']);
  });
  it('saving changes nothing else', () => {
    const now = copy('a');
    const r = takeUpCourse([now], libraryPathToCurriculum(path(), undefined, 'save'), 'save');
    expect(r.curriculums.map((c) => c.status)).toEqual(['not_started', 'active']);
    expect(takeUpCourse(r.curriculums, copy(), 'save').curriculums).toHaveLength(2);
  });
});

describe('teaching in chat', () => {
  let dir: string;
  const ctx = () => ({ cwd: dir, sharedState: { globalDir: dir } }) as never;
  const teach = (args: Record<string, unknown>) => new LearningTeachTool().execute(args, ctx());
  const progress = (args: Record<string, unknown>) => new LearningProgressTool().execute(args, ctx());
  const stored = async (): Promise<Curriculum> => JSON.parse(await readFile(join(dir, 'learning.json'), 'utf-8')).curriculums[0];
  const save = (c: Curriculum) => writeFile(join(dir, 'learning.json'), JSON.stringify({ curriculums: [c], streaks: { current: 0, longest: 0, lastActiveDate: null } }));
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'ava-lesson-')); });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  it('cannot write over a library lesson, and is told it is already written', async () => {
    const c = libraryPathToCurriculum(path());
    await save(c);
    const ids = { curriculum_id: c.id, lesson_id: c.modules[0].lessons[0].id };
    for (const body of [{ steps: [open, open, open] }, { steps: JSON.stringify([open]) }, { content: 'My own version of this lesson.' }]) {
      const r = await teach({ action: 'write_content', ...ids, ...body });
      expect(r.success).toBe(false);
      expect(r.output).toContain('deliver');
    }
    expect((await stored()).modules[0].lessons[0].steps).toEqual(c.modules[0].lessons[0].steps);
    expect((await progress({ action: 'detail', curriculum_id: c.id })).output).toContain('written, 2 steps');
  });

  it('ticks the steps, refuses to finish early, and scores what was really done', async () => {
    const c = libraryPathToCurriculum(path());
    await save(c);
    const ids = { curriculum_id: c.id, lesson_id: c.modules[0].lessons[0].id };
    expect((await teach({ action: 'feedback', ...ids, passed: true, score: 100 })).output).toContain('step 1, 2');
    expect((await stored()).modules[0].lessons[0].status).not.toBe('completed');
    expect((await teach({ action: 'record_steps', ...ids, step_results: [{ step: 1, result: 'mastered', answer: 'n - 5' }] })).output).toContain('Step 2 of 2');
    expect((await teach({ action: 'record_steps', ...ids, step_results: [{ step: 9, result: 'mastered' }] })).success).toBe(false);
    await teach({ action: 'record_steps', ...ids, step_results: JSON.stringify([{ step: 2, result: 'attempted', answer: 'c = cake' }]) });
    expect((await teach({ action: 'feedback', ...ids, passed: true, score: 100 })).success).toBe(true);
    const done = (await stored()).modules[0].lessons[0];
    expect([done.status, done.score]).toEqual(['completed', 50]);
    expect(done.steps!.map((s) => [s.status, s.last_attempt])).toEqual([['mastered', 'n - 5'], ['attempted', 'c = cake']]);
    const next = (await progress({ action: 'next_lesson', curriculum_id: c.id })).output;
    expect(next).toContain('Lesson: B');
    expect(next).not.toContain('complete!');
  });

  it('knows which lesson she means when only one is open, and asks when it cannot tell', async () => {
    const c = libraryPathToCurriculum(path());
    await save(c);
    const [a, b] = [c.modules[0].lessons[0].id, c.modules[1].lessons[0].id];
    const mark = { action: 'record_steps', curriculum_id: c.id, step_results: [{ step: 1, result: 'mastered', answer: 'n - 5' }] };
    expect((await teach(mark)).output).toContain('are required');
    const given = (await teach({ action: 'deliver', curriculum_id: c.id, lesson_id: a })).output;
    expect(given).toContain('all written alike');
    expect((await teach(mark)).output).toContain('Step 2 of 2');
    expect((await stored()).modules[0].lessons[0].steps![0].status).toBe('mastered');
    await teach({ action: 'deliver', curriculum_id: c.id, lesson_id: b });
    expect((await teach(mark)).output).toContain('are required');
    expect((await stored()).modules[1].lessons[0].steps![0].status).toBe('not_started');
  });

  it('can still write lessons in a course she built, steps sent as text included', async () => {
    await new LearningCreateTool().execute({ title: 'Budgeting', subject: 'Money', level: 'beginner', modules: [{ title: 'One', lessons: [{ title: 'Jobs', type: 'concept' }] }] }, ctx());
    const c = await stored();
    const ids = { curriculum_id: c.id, lesson_id: c.modules[0].lessons[0].id };
    expect((await progress({ action: 'detail', curriculum_id: c.id })).output).toContain('not written yet');
    expect((await teach({ action: 'write_content', ...ids, steps: JSON.stringify([pick, open, open]) })).success).toBe(true);
    expect((await teach({ action: 'write_content', ...ids, steps: '[{"teach": "cut' })).output).toContain('cut off');
    expect((await teach({ action: 'write_content', ...ids, steps: [pick, broken, open] })).output).toContain('Step 2 ("What is HEAD?") cannot be got right');
    const noAnswer = { ...pick, interaction: { ...pick.interaction, answer: undefined } };
    expect((await teach({ action: 'write_content', ...ids, steps: [noAnswer] })).output).toContain('has no `answer`');
    expect((await stored()).modules[0].lessons[0].steps).toHaveLength(3);
    const again = await teach({ action: 'write_content', ...ids, steps: [pick, typed, open] });
    expect(again.success).toBe(true);
    expect(again.output).toContain('fewer than two `options`');
  });

  it('reads steps that lost a bracket, keeps nested feedback, and keeps ticks when a lesson grows', async () => {
    await new LearningCreateTool().execute({ title: 'Budgeting', subject: 'Money', level: 'beginner', modules: [{ title: 'One', lessons: [{ title: 'Jobs', type: 'concept' }] }] }, ctx());
    const c = await stored();
    const ids = { curriculum_id: 'budgeting', lesson_id: c.modules[0].lessons[0].id };
    // One brace short after the first step, the way she really sent it.
    const lost = '[{"teach": "A \\"budget\\" is {a plan}.", "interaction": {"kind": "choice", "prompt": "First?", "options": ["Rent", "Fun"], "answer": "Rent", "feedback": {"correct": "Yes.", "incorrect": "Rent."}}, {"teach": "Now yours.", "interaction": {"kind": "free_text", "prompt": "Your rent?", "evaluation": "A number."}]';
    expect((await teach({ action: 'write_content', ...ids, steps: lost })).success).toBe(true);
    const steps = (await stored()).modules[0].lessons[0].steps!;
    expect(steps.map((s) => s.interaction.prompt)).toEqual(['First?', 'Your rent?']);
    expect(steps[0].teach).toBe('A "budget" is {a plan}.');
    expect(steps[0].feedback).toEqual({ correct: 'Yes.', incorrect: 'Rent.' });

    await teach({ action: 'record_steps', ...ids, step_results: [{ step: 1, result: 'mastered', answer: 'Rent' }] });
    await teach({ action: 'write_content', ...ids, steps: [steps[0], steps[1], open] });
    expect((await stored()).modules[0].lessons[0].steps!.map((s) => s.status)).toEqual(['mastered', 'not_started', 'not_started']);

    // Cut off, or broken some other way, is still refused, and says which.
    expect((await teach({ action: 'write_content', ...ids, steps: lost.slice(0, 200) })).output).toContain('cut off');
    expect((await teach({ action: 'write_content', ...ids, steps: '[{"teach" "no colon", "interaction": {"kind": "choice", "prompt": "one long enough question"}}]' })).output).toContain('mistake at character');
    expect((await teach({ action: 'write_content', ...ids, steps: [{ teach: 'Only teaching here.' }] })).output).toContain('Step 1 has nothing');
    expect((await stored()).modules[0].lessons[0].steps).toHaveLength(3);
  });

  // 24 Dec 2026: she asked about "the fibre row of the table" and had never shown the table.
  it('says to show the table or code a question is about, and only then', async () => {
    const table = { ...open, interaction: { ...open.interaction, prompt: 'Look at this pack.\n\n| | per 100 g |\n|---|---|\n| Fibre | 8 g |\n\nWrite the claim.' } };
    const code = { ...open, interaction: { ...open.interaction, prompt: 'What does it print?\n\n```python\nprint(2)\n```' } };
    const c = libraryPathToCurriculum(path({ content: { modules: [{ title: 'One', lessons: [lesson('A', [table]), lesson('B', [code]), lesson('C', [open])] }] } as LibraryPathInput['content'] }));
    await save(c);
    const given = [];
    for (const l of c.modules[0].lessons) given.push((await teach({ action: 'deliver', curriculum_id: c.id, lesson_id: l.id })).output);
    expect(given[0]).toContain('| Fibre | 8 g |');
    expect(given.map((g) => /cannot see this step/.test(g))).toEqual([true, true, false]);
  });

  it('hands over one step at a time, with the ids already to hand', async () => {
    const c = libraryPathToCurriculum(path());
    await save(c);
    const l = c.modules[0].lessons[0];
    expect(formatLearnerContext({ curriculums: [c], streaks: { current: 0, longest: 0, lastActiveDate: null } })).toContain(`lesson_id: ${l.id}`);
    const first = (await teach({ action: 'deliver', curriculum_id: c.id, lesson_id: l.id })).output;
    expect(first).toContain('Step 1 of 2');
    expect(first).toContain('Right answer: n - 5');
    expect(first).not.toContain('Write one of your own');
    // Nobody with no results is told how their results are going.
    expect(first).not.toMatch(/recent|performance/i);
  });

  it('will not call a wrong or empty answer learned, and keeps how many goes it took', async () => {
    const c = libraryPathToCurriculum(path());
    await save(c);
    const ids = { curriculum_id: c.id, lesson_id: c.modules[0].lessons[0].id };
    expect((await teach({ action: 'record_steps', ...ids, step_results: [{ step: 1, result: 'mastered' }] })).success).toBe(false);
    expect((await teach({ action: 'record_steps', ...ids, step_results: [{ step: 1, result: 'mastered', answer: '5 - n' }] })).output).toContain('recorded as attempted');
    expect((await stored()).modules[0].lessons[0].steps![0].status).toBe('attempted');
    await teach({ action: 'record_steps', ...ids, step_results: [{ step: 1, result: 'mastered', answer: 'n - 5', goes: 2 }] });
    expect((await stored()).modules[0].lessons[0].steps![0]).toMatchObject({ status: 'mastered', attempts: 3 });
  });

  it('forgives spelling, never numbers or signs', async () => {
    const cases: Array<[string, string, boolean, string[]?]> = [
      ['15', '10', false], ['10', '10', true], ['35', '3.5', false], ['-4', '4', false], ['x + 5', 'x - 5', false],
      ['x-5', 'x - 5', true], ['on', 'no', false], ['javascripts', 'JavaScript', true], ['node js', 'Node.js', true],
      ['£3.50', '3.50', true], ['1954', '1945', false], ['well known', 'well-known', true],
      ['Bottom', 'Button', false, ['Bottom', 'Button']],
    ];
    const c = libraryPathToCurriculum(path());
    const l = c.modules[0].lessons[0];
    l.type = 'quiz';
    l.quiz_questions = cases.map(([, answer, , options], i) => ({ question: `q${i}`, correct_answer: answer, options }));
    await save(c);
    await teach({ action: 'quiz', curriculum_id: c.id, lesson_id: l.id, quiz_answers: cases.map(([typedAnswer]) => typedAnswer) });
    const marked = (await stored()).modules[0].lessons[0].quiz_questions.map((q) => q.is_correct);
    cases.forEach(([a, b, right], i) => expect(marked[i], `${a} for ${b}`).toBe(right));
  });
});

describe('choices on the cards', () => {
  const three = (over = {}) => ({ teach: 'T', interaction: { kind: 'choice' as const, prompt: 'Which?', options: ['One', 'Two', 'Three', 'Four'], answer: 'One' }, ...over });
  it('puts the right one anywhere, and keeps every option', () => {
    const places = new Set(Array.from({ length: 200 }, () => shuffledOptions(three()).indexOf('One')));
    expect(places.size).toBe(4);
    expect(shuffledOptions(three()).sort()).toEqual(['Four', 'One', 'Three', 'Two']);
  });
  it('leaves the order alone where it means something', () => {
    const lettered = { interaction: { ...three().interaction, options: ['A) x', 'B) y', 'C) z'], answer: 'A) x' } };
    for (let i = 0; i < 20; i++) {
      expect(shuffledOptions(lettered)).toEqual(['A) x', 'B) y', 'C) z']);
      expect(shuffledOptions(three({ feedback: { correct: 'Yes.', incorrect: 'The second one is about time.' } }))[0]).toBe('One');
      expect(shuffledOptions({ interaction: { ...three().interaction, options: ['All of the above', 'One', 'Two'] } }).at(-1)).toBe('All of the above');
    }
  });
  it('gives a second go only when it is a real choice', () => {
    expect(hasSecondGo(three())).toBe(true);
    expect(hasSecondGo(pick)).toBe(false);
    expect(hasSecondGo(broken)).toBe(false);
  });

  const req: CoachRequest = { want: 'hint', teach: 'Subtract in order.', prompt: '5 less than n?', options: ['n - 5', '5 - n', 'n + 5'], answer: 'n - 5', picked: '5 - n', locale: 'fr' };
  it('never shows a hint that gives the answer away', () => {
    expect(cleanCoachReply('Look at which number you start from.', req)).toBe('Look at which number you start from.');
    expect(cleanCoachReply('It is `n - 5`, because n comes first.', req)).toBeNull();
    expect(cleanCoachReply('Think about what no means here.', { ...req, answer: 'No' })).toBeNull();
    expect(cleanCoachReply('Nothing changes yet.', { ...req, answer: 'No' })).not.toBeNull();
    expect(cleanCoachReply('It is n - 5.', { ...req, want: 'why' })).toBe('It is n - 5.');
    expect(cleanCoachReply('  ', req)).toBeNull();
    expect(buildCoachMessages(req)[1].content).toContain('Language: fr');
  });
  it('leaves the card to its own words when the model fails', async () => {
    expect(await coachStep({ createCompletion: async () => { throw new Error('offline'); } }, 'm', req)).toBeNull();
    expect(await coachStep({ createCompletion: async () => ({ choices: [{ message: { content: 'Start from n.' } }] }) }, 'm', req)).toBe('Start from n.');
    // Half a sentence is no hint at all.
    expect(await coachStep({ createCompletion: async () => ({ choices: [{ message: { content: 'Start from' }, finish_reason: 'length' }] }) }, 'm', req)).toBeNull();
  });
});

describe('one teacher', () => {
  it('puts no hidden team in front of a lesson', () => {
    const c = Object.create(Conductor.prototype) as Conductor;
    expect(c.needsOrchestration('I want to learn Spanish', 'teach')).toBe(false);
    expect(c.needsOrchestration('continue', 'teach')).toBe(false);
  });
});

describe('the course checker', () => {
  it('refuses a prediction with nothing to pick, and one whose answer is missing', () => {
    const findings = (s: unknown) => checkCourse({ title: 'T', modules: [{ title: 'M', lessons: [{ title: 'L', steps: [s] }] }] } as never, '2026-12-23T00:00:00.000Z')
      .findings.filter((f) => f.kind === 'step_unchecked').length;
    expect(findings(typed)).toBe(1);
    expect(findings({ ...broken, interaction: { ...broken.interaction, kind: 'predict' } })).toBe(1);
    expect(findings({ ...pick, interaction: { ...pick.interaction, kind: 'predict' } })).toBe(0);
  });

  it('records a second go as a second go', () => {
    const l = libraryPathToCurriculum(path()).modules[0].lessons[0];
    recordStep(l, l.steps![0].id, 'attempted', '5 - n');
    recordStep(l, l.steps![0].id, 'mastered', 'n - 5');
    expect(l.steps![0]).toMatchObject({ status: 'mastered', attempts: 2, last_attempt: 'n - 5' });
    expect(l.status).toBe('in_progress');
    expect(recordStep(l, 'nope', 'mastered', null)).toBe(false);
  });
});
