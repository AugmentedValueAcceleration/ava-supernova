/**
 * The open project's open tasks, as Ava reads them in Code and Plan
 * (30 Nov 2026). She cannot ask to tick a step she does not know is there:
 * the list, its steps (done or not), each task's day, and the ids she passes
 * to task_manage. Read fresh every turn, as the brainstormed plans are.
 */

import type { TaskManager } from './task-manager.js';

/** At most this many tasks, newest work first: the list is a reminder, not a report. */
const MAX_TASKS = 12;

export async function openTasksContext(tm: TaskManager | null | undefined): Promise<string | undefined> {
  if (!tm) return undefined;
  try {
    const store = await tm.loadProjectStore();
    const open = (store?.entries ?? []).filter(t => t.status === 'todo' || t.status === 'in-progress' || t.status === 'blocked');
    if (open.length === 0) return undefined;
    open.sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || b.updatedAt.localeCompare(a.updatedAt));
    const lines: string[] = [];
    for (const t of open.slice(0, MAX_TASKS)) {
      const bits = [`- ${t.title}`, `(id ${t.id}`];
      if (t.dueDate) bits.push(`· due ${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ''}`);
      if (t.status !== 'todo') bits.push(`· ${t.status}`);
      lines.push(bits.join(' ') + ')');
      for (const s of t.subtasks) lines.push(`  - [${s.done ? 'x' : ' '}] ${s.title}`);
    }
    if (open.length > MAX_TASKS) lines.push(`- …and ${open.length - MAX_TASKS} more (task_manage list).`);
    return lines.join('\n');
  } catch {
    return undefined;
  }
}
