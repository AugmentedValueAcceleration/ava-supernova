/**
 * The task operations a screen asks for, by name (30 Nov 2026).
 *
 * The IDE's screens used to write the task files themselves, beside the
 * sidecar's TaskManager: no lock, no atomic save, and a file that failed to
 * parse was read as empty and then saved that way — every task gone. Now a
 * screen names the operation and core does it through TaskManager, the same
 * code the extension and Ava use. The IDE runs it in its sidecar, or in a
 * one-shot job when there is no sidecar yet (no key).
 */

import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { TaskManager, migrateGlobalTasksToSubfolder } from './task-manager.js';
import type { TaskEntry, TaskPriority, TaskRecurrence, TaskReminderLead } from './types.js';

/** What a screen sends to create a task (the IDE's quick-add and editor). */
export interface ScreenTaskInput {
  title?: string;
  description?: string;
  priority?: string;
  category?: string;
  due_date?: string;
  due_time?: string;
  recurrence?: string;
  /** Minutes before due; a negative number means "no reminder". */
  reminder_lead?: number;
  subtasks?: string[];
}

const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const RECURRENCES = ['none', 'daily', 'weekdays', 'weekly', 'monthly'];
const LEADS = [0, 10, 30, 60, 1440];

const priority = (v?: string) => (v && PRIORITIES.includes(v) ? (v as TaskPriority) : undefined);
const recurrence = (v?: string) => (v && RECURRENCES.includes(v) ? (v as TaskRecurrence) : undefined);
const lead = (v?: number) => (typeof v === 'number' && LEADS.includes(v) ? (v as TaskReminderLead) : undefined);

/** A TaskManager for Ava's home and (optionally) one project. */
export function taskManagerFor(avaHome: string, projectRoot?: string | null): TaskManager {
  migrateGlobalTasksToSubfolder(avaHome);
  return new TaskManager({ globalDir: join(avaHome, 'tasks'), ...(projectRoot ? { projectRoot } : {}) });
}

/**
 * Run one named operation. Throws on an unknown operation or a missing task,
 * so the screen can say so rather than look as if it worked.
 */
export async function runTaskOp(
  tm: TaskManager,
  op: string,
  args: { id?: string; stepId?: string; input?: ScreenTaskInput; now?: number; projectRoot?: string | null; personal?: boolean } = {},
): Promise<unknown> {
  const need = async (r: Promise<TaskEntry | null>) => {
    const t = await r;
    if (!t) throw new Error('That task is no longer on the list.');
    return t;
  };
  switch (op) {
    case 'list':
      return tm.listTasks({});
    case 'where':
      // Where the files are, so a screen can READ them itself (and folds an
      // old <project>/.ava/tasks.json in first).
      return tm.files();
    case 'create': {
      const i = args.input ?? {};
      const title = (i.title ?? '').trim();
      if (!title) throw new Error('A task needs a title.');
      return tm.addTask({
        title,
        description: i.description || undefined,
        priority: priority(i.priority),
        category: i.category || undefined,
        dueDate: i.due_date || undefined,
        dueTime: i.due_time || undefined,
        recurrence: recurrence(i.recurrence),
        reminderLead: lead(i.reminder_lead),
        subtasks: (i.subtasks ?? []).filter(Boolean).map((t) => ({ id: randomUUID(), title: t, done: false })),
        source: 'user',
        // The chat's task panel adds to the open project; the Planner's Tasks
        // page adds to the personal list (personal: true). Both apps alike.
        scope: args.projectRoot && !args.personal ? 'project' : 'global',
      });
    }
    case 'toggle': {
      const t = await need(tm.getTask(args.id ?? ''));
      return t.status === 'done' ? need(tm.updateTask(t.id, { status: 'todo' })) : need(tm.completeTask(t.id));
    }
    case 'toggle_step':
      return need(tm.toggleSubtask(args.id ?? '', args.stepId ?? ''));
    case 'update': {
      const u = args.input ?? {};
      return need(tm.updateTask(args.id ?? '', {
        ...(u.title !== undefined ? { title: u.title } : {}),
        ...(u.description !== undefined ? { description: u.description } : {}),
        ...(priority(u.priority) ? { priority: priority(u.priority) } : {}),
        ...(u.category !== undefined ? { category: u.category } : {}),
        ...(u.due_date !== undefined ? (u.due_date ? { dueDate: u.due_date } : { clearDue: true }) : {}),
        ...(u.due_time !== undefined && u.due_date !== '' ? (u.due_time ? { dueTime: u.due_time } : {}) : {}),
        ...(recurrence(u.recurrence) ? { recurrence: recurrence(u.recurrence) } : {}),
        ...(u.reminder_lead !== undefined ? (lead(u.reminder_lead) !== undefined ? { reminderLead: lead(u.reminder_lead) } : { clearReminder: true }) : {}),
      }));
    }
    case 'archive':
      return need(tm.archiveTask(args.id ?? ''));
    case 'due_reminders':
      return tm.getDueReminders(args.now ?? Date.now());
    case 'reminder_fired':
      return need(tm.markReminderFired(args.id ?? ''));
    default:
      throw new Error(`Unknown task operation: ${op}`);
  }
}
