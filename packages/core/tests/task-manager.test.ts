// The task list stays current (30 Nov 2026). The extension ran three managers
// on one file and the IDE wrote beside its own, each keeping the copy it read
// first and writing that back: views went stale and saves erased each other's
// tasks. Repeating tasks never repeated. A made-up task list in a temp dir.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TaskManager, TaskStoreUnreadableError } from '../src/tasks/task-manager.js';
import { localYmd } from '../src/core/dates.js';
import { runTaskOp } from '../src/tasks/task-ops.js';
import { projectIdForPath, normalizeProjectPath } from '../src/memory-v4/projects.js';

let base: string;
let globalDir: string;
let projectRoot: string;
const manager = (withProject = true) => new TaskManager({ globalDir, memoryRoot: join(base, 'memory'), ...(withProject ? { projectRoot } : {}) });
/** How memory's registry stores a path (memory-v4/projects.ts normalizeProjectPath). */
const normalizeLike = (p: string) => normalizeProjectPath(p);
const projDir = () => join(globalDir, 'projects', projectIdForPath(projectRoot));
const onDisk = (dir: string) => JSON.parse(readFileSync(join(dir, 'tasks.json'), 'utf-8')).entries as Array<Record<string, any>>;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'ava-tasks-'));
  globalDir = join(base, 'home', 'tasks');
  projectRoot = join(base, 'project');
  mkdirSync(projectRoot, { recursive: true });
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe('TaskManager stays current', () => {
  it('a second manager sees a task the first added, without being rebuilt', async () => {
    const chat = manager(), sidebar = manager();
    expect(await sidebar.listTasks()).toHaveLength(0); // read (and cached) before the add
    await chat.addTask({ title: 'Call the accountant', scope: 'global' });
    expect((await sidebar.listTasks()).map(t => t.title)).toEqual(['Call the accountant']);
  });

  it('two managers adding never erase each other', async () => {
    const a = manager(), b = manager();
    await a.listTasks(); await b.listTasks(); // both hold a copy, as the extension's three did
    await a.addTask({ title: 'From the chat', scope: 'global' });
    await b.addTask({ title: 'From the Tasks page', scope: 'global' });
    expect(onDisk(globalDir).map(e => e.title).sort()).toEqual(['From the Tasks page', 'From the chat']);
  });

  it('many writes at once from two managers all land', async () => {
    const a = manager(), b = manager();
    await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? a : b).addTask({ title: `t${i}`, scope: 'global' })));
    expect(onDisk(globalDir)).toHaveLength(10);
  });

  it('ticking a step keeps a step another surface added a moment before', async () => {
    const a = manager(), b = manager();
    const task = await a.addTask({ title: 'Build it', subtasks: [{ id: 's1', title: 'One', done: false }] });
    await b.addSubtask(task.id, 'Two'); // a still holds the one-step copy
    await a.toggleSubtask(task.id, 's1', true);
    const steps = onDisk(projDir())[0].subtasks;
    expect(steps.map((s: any) => [s.title, s.done])).toEqual([['One', true], ['Two', false]]);
  });

  it('an update from a stale manager keeps everything else as it is on disk', async () => {
    const a = manager(), b = manager();
    const t = await a.addTask({ title: 'Keep me', scope: 'global' });
    await b.listTasks();
    await a.addTask({ title: 'Added later', scope: 'global' });
    await b.updateTask(t.id, { priority: 'high' });
    expect(onDisk(globalDir).map(e => [e.title, e.priority])).toEqual([['Keep me', 'high'], ['Added later', 'medium']]);
  });

  it('refuses to write over a task list it cannot read, and leaves it untouched', async () => {
    mkdirSync(globalDir, { recursive: true });
    writeFileSync(join(globalDir, 'tasks.json'), '{ not json');
    await expect(manager().addTask({ title: 'x', scope: 'global' })).rejects.toBeInstanceOf(TaskStoreUnreadableError);
    expect(readFileSync(join(globalDir, 'tasks.json'), 'utf-8')).toBe('{ not json');
  });

  it('a project task with no project open lands in the global list instead of vanishing', async () => {
    const t = await manager(false).addTask({ title: 'No project', scope: 'project' });
    expect(onDisk(globalDir).map(e => e.id)).toEqual([t.id]);
  });
});

describe('watch', () => {
  it('tells a view when another manager changes the list, once per burst', async () => {
    const view = manager(), writer = manager();
    let calls = 0;
    const stop = view.watch(() => { calls++; }, 100);
    try {
      await writer.addTask({ title: 'a', scope: 'global' });
      await writer.addTask({ title: 'b', scope: 'project' });
      await new Promise(r => setTimeout(r, 400));
      expect(calls).toBe(1);
      await writer.addTask({ title: 'c', scope: 'global' });
      await new Promise(r => setTimeout(r, 400));
      expect(calls).toBe(2);
    } finally {
      stop();
    }
  });
});

describe('project tasks live in Ava\'s home, under memory\'s project id', () => {
  const legacy = () => join(projectRoot, '.ava', 'tasks.json');
  const writeLegacy = (entries: unknown[]) => {
    mkdirSync(join(projectRoot, '.ava'), { recursive: true });
    writeFileSync(legacy(), JSON.stringify({ version: 2, lastModified: '', entries }));
  };
  const old = (id: string, title: string) => ({ id, title, priority: 'medium', status: 'todo', category: 'coding', source: 'ava', project: 'project', recurrence: 'none', subtasks: [], createdAt: '', updatedAt: '' });

  it('saves a project task there, with the project id, and nothing in the repository', async () => {
    const t = await manager().addTask({ title: 'Build the tree', scope: 'project' });
    expect(t.projectId).toBe(projectIdForPath(projectRoot));
    expect(onDisk(projDir()).map(e => e.title)).toEqual(['Build the tree']);
    expect(existsSync(join(projectRoot, '.ava'))).toBe(false);
  });

  it('uses the id memory already has for a project that moved', async () => {
    mkdirSync(join(base, 'memory'), { recursive: true });
    writeFileSync(join(base, 'memory', 'projects.json'), JSON.stringify({
      version: 1,
      projects: [{ id: 'dawnsets-abc123', name: 'Dawn', paths: ['/somewhere/old', normalizeLike(projectRoot)], links: [] }],
    }));
    const t = await manager().addTask({ title: 'Follows the project' });
    expect(t.projectId).toBe('dawnsets-abc123');
    expect(onDisk(join(globalDir, 'projects', 'dawnsets-abc123')).map(e => e.title)).toEqual(['Follows the project']);
  });

  it('folds an old .ava/tasks.json in once, tags it, and removes it', async () => {
    writeLegacy([old('a', 'Old one'), old('b', 'Old two')]);
    const tm = manager();
    expect((await tm.listTasks()).map(t => t.title).sort()).toEqual(['Old one', 'Old two']);
    expect(onDisk(projDir()).every(e => e.projectId === projectIdForPath(projectRoot))).toBe(true);
    expect(existsSync(legacy())).toBe(false);
    expect(existsSync(join(projectRoot, '.ava'))).toBe(false); // the empty folder goes too
  });

  it('folding in twice (the old file came back) adds nothing twice', async () => {
    writeLegacy([old('a', 'Old one')]);
    await manager().listTasks();
    writeLegacy([old('a', 'Old one'), old('c', 'New in the old file')]);
    await manager().listTasks();
    expect(onDisk(projDir()).map(e => e.id).sort()).toEqual(['a', 'c']);
  });

  it('leaves an old file it cannot read exactly where it is', async () => {
    mkdirSync(join(projectRoot, '.ava'), { recursive: true });
    writeFileSync(legacy(), '{ broken');
    await manager().listTasks();
    expect(readFileSync(legacy(), 'utf-8')).toBe('{ broken');
  });

  it('keeps anything else in the project\'s .ava folder', async () => {
    writeLegacy([old('a', 'Old one')]);
    writeFileSync(join(projectRoot, '.ava', 'other.json'), '{}');
    await manager().listTasks();
    expect(existsSync(join(projectRoot, '.ava', 'other.json'))).toBe(true);
  });

  it('watch sees a change to the project list', async () => {
    const view = manager(), writer = manager();
    let calls = 0;
    const stop = view.watch(() => { calls++; }, 50);
    try {
      await view.listTasks(); // the project folder is known once resolved
      await new Promise(r => setTimeout(r, 100));
      await writer.addTask({ title: 'p', scope: 'project' });
      await new Promise(r => setTimeout(r, 300));
      expect(calls).toBeGreaterThanOrEqual(1);
    } finally {
      stop();
    }
  });
});

describe('runTaskOp (what the IDE screens ask for)', () => {
  it('creates in the project when one is open, otherwise the personal list', async () => {
    await runTaskOp(manager(), 'create', { input: { title: 'Project one', reminder_lead: -1 }, projectRoot });
    await runTaskOp(manager(false), 'create', { input: { title: 'Personal one' }, projectRoot: null });
    expect(onDisk(projDir()).map(e => [e.title, e.source, e.reminderLead])).toEqual([['Project one', 'user', undefined]]);
    expect(onDisk(globalDir).map(e => e.title)).toEqual(['Personal one']);
  });

  it('toggles, ticks a step, edits, clears a date and a reminder, archives', async () => {
    const tm = manager();
    const t = await runTaskOp(tm, 'create', {
      input: { title: 'Ship it', due_date: '2026-12-01', due_time: '09:00', reminder_lead: 30, subtasks: ['Build', 'Test'] }, projectRoot,
    }) as any;
    await runTaskOp(tm, 'toggle_step', { id: t.id, stepId: t.subtasks[0].id });
    await runTaskOp(tm, 'update', { id: t.id, input: { title: 'Ship it now', due_date: '', reminder_lead: -1 } });
    let e = onDisk(projDir())[0];
    expect([e.title, e.dueDate, e.dueTime, e.reminderLead, e.subtasks.map((s: any) => s.done)]).toEqual(['Ship it now', undefined, undefined, undefined, [true, false]]);
    await runTaskOp(tm, 'toggle', { id: t.id });
    expect(onDisk(projDir())[0].status).toBe('done');
    await runTaskOp(tm, 'toggle', { id: t.id });
    expect(onDisk(projDir())[0].status).toBe('todo');
    await runTaskOp(tm, 'archive', { id: t.id });
    expect(await runTaskOp(tm, 'list')).toEqual([]);
    e = onDisk(projDir())[0];
    expect(e.status).toBe('archived'); // kept on disk, never hard-deleted from a screen
  });

  it('the Tasks page asks for the personal list even with a project open', async () => {
    await runTaskOp(manager(), 'create', { input: { title: 'Dentist' }, projectRoot, personal: true });
    expect(onDisk(globalDir).map(e => e.title)).toEqual(['Dentist']);
  });

  it('says where the files are, so a screen can read them itself', async () => {
    const w = await runTaskOp(manager(), 'where') as any;
    expect(w).toEqual({ global: join(globalDir, 'tasks.json'), project: join(projDir(), 'tasks.json'), projectId: projectIdForPath(projectRoot) });
    expect(await runTaskOp(manager(false), 'where')).toMatchObject({ project: null, projectId: null });
  });

  it('says so when a task is gone or the operation is unknown', async () => {
    await expect(runTaskOp(manager(), 'toggle', { id: 'nope' })).rejects.toThrow(/no longer on the list/);
    await expect(runTaskOp(manager(), 'explode')).rejects.toThrow(/Unknown task operation/);
    await expect(runTaskOp(manager(), 'create', { input: { title: '  ' } })).rejects.toThrow(/needs a title/);
  });
});

describe('repeating tasks repeat', () => {
  it('completing a daily task makes tomorrow\'s, and the done one is archived', async () => {
    const tm = manager();
    const t = await tm.addTask({ title: 'Stretch', recurrence: 'daily', scope: 'global', dueDate: localYmd(new Date()) });
    await tm.completeTask(t.id);
    const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
    const entries = onDisk(globalDir);
    expect(entries.find(e => e.id === t.id)?.status).toBe('archived');
    expect(entries.filter(e => e.status === 'todo').map(e => [e.title, e.dueDate])).toEqual([['Stretch', localYmd(tomorrow)]]);
  });

  it('a tick from the sidebar (status done through updateTask) repeats too, once', async () => {
    const tm = manager();
    const t = await tm.addTask({ title: 'Weekly review', recurrence: 'weekly', scope: 'project' });
    await tm.updateTask(t.id, { status: 'done' });
    const todos = () => onDisk(projDir()).filter(e => e.status === 'todo');
    expect(todos()).toHaveLength(1);
    await tm.processRecurrence(); // a second pass makes nothing new
    expect(todos()).toHaveLength(1);
  });

  it('a one-off task does not repeat', async () => {
    const tm = manager();
    const t = await tm.addTask({ title: 'Once', scope: 'global' });
    await tm.completeTask(t.id);
    expect(onDisk(globalDir).map(e => e.status)).toEqual(['done']);
  });
});
