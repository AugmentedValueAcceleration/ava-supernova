// Asking before marking complete (30 Nov 2026, his call: "when working on a
// task and she sees its done she should ask if users want her to mark as
// complete"). She knows the open project's tasks, ticks one STEP at a time,
// and every tick is a card he answers — in every permission mode.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ToolRegistry } from '../src/tools/tool-registry.js';
import { TaskManageTool } from '../src/tools/task-manage.js';
import { TaskManager } from '../src/tasks/task-manager.js';
import { openTasksContext } from '../src/tasks/context.js';
import { getWorkModePrefix, getWorkTalkPrefix, getPlanModePrefix } from '../src/agent/system-prompt.js';

let base: string;
let tm: TaskManager;
const tool = new TaskManageTool();
const run = (args: Record<string, unknown>) => tool.execute(args, { cwd: base, sharedState: { taskManager: tm } } as never);

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'ava-complete-'));
  mkdirSync(join(base, 'project'), { recursive: true });
  tm = new TaskManager({ globalDir: join(base, 'home', 'tasks'), projectRoot: join(base, 'project'), memoryRoot: join(base, 'memory') });
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe('ticking always asks', () => {
  const registry = new ToolRegistry();
  registry.registerBuiltins();
  const manage = registry.getTool('task_manage')!;
  it('complete and complete_step show him a card, even in autonomous mode', () => {
    for (const action of ['complete', 'complete_step']) {
      expect(registry.needsConfirmation(manage, { action })).toBe(true);
    }
    registry.setPermissionMode('autonomous');
    expect(registry.needsConfirmation(manage, { action: 'complete_step' })).toBe(true);
    registry.setPermissionMode('default' as never);
  });
});

describe('complete_step', () => {
  const tree = () => tm.addTask({
    title: 'Build the tree',
    subtasks: [{ id: 's1', title: 'Store', done: false }, { id: 's2', title: 'Card', done: false }],
  });

  it('ticks a step by its title, and says what is next', async () => {
    const t = await tree();
    const r = await run({ action: 'complete_step', task_id: t.id, step: 'store' });
    expect(r.success).toBe(true);
    expect(r.output).toMatch(/1 step left; next: "Card"/);
    expect((await tm.getTask(t.id))!.subtasks.map(s => s.done)).toEqual([true, false]);
  });

  it('on the last step, tells her to ask about the whole task — and does not complete it itself', async () => {
    const t = await tree();
    await run({ action: 'complete_step', task_id: t.id, step: 's1' });
    const r = await run({ action: 'complete_step', task_id: t.id, step: 'Card' });
    expect(r.output).toMatch(/every step .* is done\. Ask them once whether to mark the whole task complete/);
    expect((await tm.getTask(t.id))!.status).toBe('todo');
  });

  it('names the real steps when she gets one wrong', async () => {
    const t = await tree();
    const r = await run({ action: 'complete_step', task_id: t.id, step: 'Deploy' });
    expect(r.success).toBe(false);
    expect(r.output).toContain('"Store", "Card"');
  });
});

describe('she knows the open project\'s tasks', () => {
  it('lists open tasks with their steps, day and id; done ones are left out', async () => {
    const open = await tm.addTask({ title: 'Build the tree', dueDate: '2026-12-01', subtasks: [{ id: 'a', title: 'Store', done: true }, { id: 'b', title: 'Card', done: false }] });
    const done = await tm.addTask({ title: 'Old work' });
    await tm.completeTask(done.id);
    await tm.addTask({ title: 'Personal thing', scope: 'global' });
    const ctx = (await openTasksContext(tm))!;
    expect(ctx).toContain(`- Build the tree (id ${open.id} · due 2026-12-01)`);
    expect(ctx).toContain('  - [x] Store');
    expect(ctx).toContain('  - [ ] Card');
    expect(ctx).not.toContain('Old work');
    expect(ctx).not.toContain('Personal thing'); // the project's list only
  });

  it('says nothing when there is nothing open', async () => {
    expect(await openTasksContext(tm)).toBeUndefined();
    expect(await openTasksContext(null)).toBeUndefined();
  });

  it('Code asks to tick; Talk and Plan tick nothing', () => {
    const ctx = '- Build the tree (id x)\n  - [ ] Card';
    expect(getWorkModePrefix('hi', undefined, ctx)).toMatch(/ask once to tick it: task_manage complete_step/);
    expect(getWorkTalkPrefix('hi', undefined, ctx)).toMatch(/ask to tick nothing/);
    expect(getPlanModePrefix('hi', undefined, ctx)).toMatch(/ask to tick nothing/);
    expect(getWorkModePrefix('hi')).not.toMatch(/Their tasks for this project/);
  });
});
