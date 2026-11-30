import { readFile, writeFile, rename, mkdir, unlink, stat, rmdir } from 'node:fs/promises';
import { existsSync, mkdirSync, renameSync, readFileSync, writeFileSync, unlinkSync, watch as fsWatch, type FSWatcher } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  TaskEntry,
  TaskStore,
  TaskStatus,
  TaskPriority,
  TaskCategory,
  TaskSource,
  TaskRecurrence,
  TaskSubtask,
  TaskReminderLead,
  TaskContext,
  TaskListOptions,
} from './types.js';
import { createEmptyTaskStore } from './types.js';
import { localYmd, todayLocal } from '../core/dates.js';
import { ProjectRegistry, projectIdForPath } from '../memory-v4/projects.js';
import { memoryV4Root } from '../memory-v4/reader.js';

const TASKS_FILENAME = 'tasks.json';

/**
 * One-time move of a scoped account's global task store into a dedicated
 * `tasks/` subfolder: `<scopedRoot>/tasks.json` → `<scopedRoot>/tasks/tasks.json`.
 * Mirrors the `creative/` layout so the panel's "Open save folder" button has a
 * clean target, and keeps the account root tidy. Safe to call on every startup —
 * it no-ops once moved. Callers then construct TaskManager with
 * `globalDir: join(scopedRoot, 'tasks')`.
 *
 * SYNCHRONOUS on purpose: TaskManager reads its store lazily, so the move must
 * finish before the manager is constructed — otherwise an empty store could be
 * written to the new path first and the move would silently skip (data loss).
 * Call it immediately before `new TaskManager(...)`.
 */
export function migrateGlobalTasksToSubfolder(scopedRoot: string): void {
  const oldFile = join(scopedRoot, TASKS_FILENAME);
  const newDir = join(scopedRoot, 'tasks');
  const newFile = join(newDir, TASKS_FILENAME);
  if (!existsSync(oldFile) || existsSync(newFile)) return;
  try {
    mkdirSync(newDir, { recursive: true });
    try {
      renameSync(oldFile, newFile);
    } catch {
      // Cross-device or locked: copy then remove.
      writeFileSync(newFile, readFileSync(oldFile, 'utf-8'), 'utf-8');
      try { unlinkSync(oldFile); } catch { /* leave the original */ }
    }
  } catch {
    /* leave the old file in place — TaskManager will still read the new dir empty */
  }
}

/**
 * The wall-clock moment a task's reminder should fire, in epoch ms — or null if
 * the task has no reminder (no `reminderLead`, or no `dueDate` to anchor to).
 * Date-only tasks default to a 09:00 local due time. Parsed as LOCAL time
 * (no trailing Z) so "18:00" means 6pm where the user is.
 * Pure + shared so the extension host and the IDE sidecar compute it identically.
 */
export function reminderFireTimeMs(entry: TaskEntry): number | null {
  if (entry.reminderLead === undefined || !entry.dueDate) return null;
  const time = entry.dueTime && /^\d{2}:\d{2}$/.test(entry.dueTime) ? entry.dueTime : '09:00';
  const dueMs = new Date(`${entry.dueDate}T${time}:00`).getTime();
  if (Number.isNaN(dueMs)) return null;
  return dueMs - entry.reminderLead * 60_000;
}

/** Options for creating a new task. */
export interface TaskCreateOptions {
  title: string;
  description?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  dueDate?: string;
  dueTime?: string;
  category?: TaskCategory;
  source?: TaskSource;
  project?: string;
  recurrence?: TaskRecurrence;
  subtasks?: TaskSubtask[];
  reminderLead?: TaskReminderLead;
  context?: TaskContext;
  scope?: 'global' | 'project';
}

/** Options for updating a task. */
export interface TaskUpdateOptions {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  dueDate?: string;
  dueTime?: string;
  category?: TaskCategory;
  recurrence?: TaskRecurrence;
  subtasks?: TaskSubtask[];
  reminderLead?: TaskReminderLead;
  context?: TaskContext;
  /** Scheduler bookkeeping — stamp when a reminder has fired. */
  reminderFiredAt?: string;
  /** Remove the due date and time (an undefined dueDate means "leave it"). */
  clearDue?: boolean;
  /** Remove the reminder (an undefined reminderLead means "leave it"). */
  clearReminder?: boolean;
}

/** Returned by a change that turned out to have nothing to do: the file is left alone. */
const NO_CHANGE = Symbol('no change');

/** A store file that exists but cannot be read as a task store. Writing over it would lose every task in it. */
export class TaskStoreUnreadableError extends Error {
  constructor(readonly file: string) {
    super(`The task list at ${file} could not be read, so nothing was changed. Fix or move the file and try again.`);
    this.name = 'TaskStoreUnreadableError';
  }
}

type Scope = 'global' | 'project';

/**
 * The task list, on disk, shared by every surface (extension, IDE sidecar,
 * CLI) and by every manager inside one of them.
 *
 * Always current (30 Nov 2026). It used to load each file once and keep it
 * forever, writing that copy back on every change. The extension made three
 * managers (chat, sidebar, Tasks page) and the IDE wrote files beside its own,
 * so a view went stale the moment anyone else wrote, and a save from a stale
 * copy wiped out what the other had added. Now:
 * - every READ re-reads the file when it changed on disk since it was read;
 * - every WRITE reads the file fresh while holding the cross-process lock,
 *   applies the one change, and writes it back before letting go.
 */
export class TaskManager {
  private readonly globalDir: string;
  /** The open project's folder, or null. */
  private readonly projectRoot: string | null;
  /** Where memory keeps its project registry (the ids tasks share with memory). */
  private readonly memoryRoot: string;
  /** Resolved once: the project's task folder in Ava's home, and its id. */
  private projectP: Promise<{ dir: string; id: string } | null> | null = null;

  /** What each file held when last read, and the stamp it had then. */
  private readonly cache = new Map<string, { mtimeMs: number; size: number; store: TaskStore }>();

  // Session tasks — in-memory only (Ava's todo_write working notes).
  private sessionTasks: TaskEntry[] = [];

  // Tasks are local only — stored on disk, never sent anywhere.
  constructor(opts: { globalDir: string; projectRoot?: string; memoryRoot?: string }) {
    this.globalDir = opts.globalDir;
    this.projectRoot = opts.projectRoot || null;
    this.memoryRoot = opts.memoryRoot ?? memoryV4Root();
  }

  /** The open project's display name ('global' with none). */
  private get projectName(): string {
    return this.projectRoot ? basename(this.projectRoot) || 'global' : 'global';
  }

  /**
   * The open project's tasks live in Ava's home, keyed by the SAME id memory
   * gives the project (30 Nov 2026, his call): <globalDir>/projects/<id>/.
   * They used to sit in <project>/.ava/tasks.json, inside his repository,
   * known only by the folder's name. Memory's registry follows a project that
   * moves, so its tasks follow it too. An older .ava/tasks.json is folded in
   * the first time, and removed once it has been.
   */
  private project(): Promise<{ dir: string; id: string } | null> {
    if (!this.projectRoot) return Promise.resolve(null);
    if (!this.projectP) {
      const root = this.projectRoot;
      this.projectP = (async () => {
        let id: string;
        try {
          id = (await new ProjectRegistry(this.memoryRoot).find(root))?.id ?? projectIdForPath(root);
        } catch {
          id = projectIdForPath(root);
        }
        const dir = join(this.globalDir, 'projects', id);
        await this.foldInLegacy(join(root, '.ava', TASKS_FILENAME), dir, id).catch(() => { /* tried again next time */ });
        return { dir, id };
      })();
    }
    return this.projectP;
  }

  /** The two task files this manager uses (the project one null with no project open). */
  async files(): Promise<{ global: string; project: string | null; projectId: string | null }> {
    const p = await this.project();
    return { global: join(this.globalDir, TASKS_FILENAME), project: p ? join(p.dir, TASKS_FILENAME) : null, projectId: p?.id ?? null };
  }

  /** The open project's id (memory's), or null with no project open. */
  async projectId(): Promise<string | null> {
    return (await this.project())?.id ?? null;
  }

  /**
   * Bring an old <project>/.ava/tasks.json into Ava's home. Merged by task
   * id, so running it twice (the old file could not be removed: Windows
   * locks a file an editor holds) changes nothing. An old file that cannot be
   * read is left exactly where it is.
   */
  private async foldInLegacy(legacyFile: string, dir: string, projectId: string): Promise<void> {
    if (!existsSync(legacyFile)) return;
    const legacy = await this.parseStore(legacyFile);
    if (!legacy) return;
    await this.mutateDir(dir, (store) => {
      const have = new Set(store.entries.map(e => e.id));
      let merged = 0;
      for (const e of legacy.entries) {
        if (have.has(e.id)) continue;
        store.entries.push({ ...e, projectId });
        merged++;
      }
      return merged ? true : NO_CHANGE;
    });
    try {
      await unlink(legacyFile);
      // The .ava folder too, only if nothing else lives there now.
      await rmdir(dirname(legacyFile)).catch(() => {});
    } catch { /* locked or read-only: merged anyway, removal retried next time */ }
  }

  // ── Public API — Load ──────────────────────────────────────────────────────

  /** The global task store, as it is on disk now. */
  async loadGlobalStore(): Promise<TaskStore> {
    return this.readCurrent(this.globalDir);
  }

  /** The project task store, as it is on disk now (null with no project open). */
  async loadProjectStore(): Promise<TaskStore | null> {
    const p = await this.project();
    return p ? this.readCurrent(p.dir) : null;
  }

  /**
   * Call `onChange` whenever either task file changes on disk — whoever wrote
   * it: Ava, a view, the other app, the CLI. Hosts refresh every task view
   * from this one signal, so no view depends on being told by the writer.
   * Bursts are folded into one call. Returns the function that stops it.
   */
  watch(onChange: () => void, debounceMs = 200): () => void {
    const watchers: FSWatcher[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    const fire = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; onChange(); }, debounceMs);
    };
    let stopped = false;
    const start = (dir: string) => {
      if (stopped) return;
      try {
        mkdirSync(dir, { recursive: true });
        const w = fsWatch(dir, (_event, name) => {
          // A save is a write to tasks.json.tmp then a rename onto tasks.json;
          // some platforms name neither, so an unnamed event counts too.
          if (!name || String(name) === TASKS_FILENAME) fire();
        });
        w.on('error', () => { /* folder removed: nothing more to watch there */ });
        watchers.push(w);
      } catch { /* cannot watch here: views still refresh on their own reads */ }
    };
    start(this.globalDir);
    void this.project().then((p) => { if (p) start(p.dir); }).catch(() => {});
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      for (const w of watchers) { try { w.close(); } catch { /* already closed */ } }
    };
  }

  // ── Public API — CRUD ──────────────────────────────────────────────────────

  /** Add a new task. Returns the created entry. */
  async addTask(opts: TaskCreateOptions): Promise<TaskEntry> {
    // A project task with no project open used to go into a store that was
    // never saved: the task was reported added and then vanished. It goes to
    // the global list instead.
    const scope: Scope = (opts.scope ?? 'project') === 'project' && this.projectRoot ? 'project' : 'global';
    const projectId = scope === 'project' ? await this.projectId() : null;

    const now = new Date().toISOString();
    const entry: TaskEntry = {
      id: randomUUID(),
      title: opts.title,
      description: opts.description,
      priority: opts.priority ?? 'medium',
      status: opts.status ?? 'todo',
      dueDate: opts.dueDate,
      dueTime: opts.dueTime,
      // Neutral default — not everyone uses Ava to build software.
      category: opts.category ?? 'personal',
      source: opts.source ?? 'user',
      project: opts.project ?? (scope === 'project' ? this.projectName : 'global'),
      ...(projectId ? { projectId } : {}),
      recurrence: opts.recurrence ?? 'none',
      subtasks: opts.subtasks ?? [],
      reminderLead: opts.reminderLead,
      context: opts.context,
      createdAt: now,
      updatedAt: now,
    };

    await this.mutate(scope, (store) => {
      store.entries.push(entry);
      return true;
    });
    return entry;
  }

  /** Update an existing task by ID. Searches both stores. */
  async updateTask(id: string, updates: TaskUpdateOptions): Promise<TaskEntry | null> {
    let result = await this.updateInStore('global', id, updates);
    if (!result) result = await this.updateInStore('project', id, updates);
    // A repeating task makes its next one when it is done, however it was
    // done (Ava, the sidebar tick, the Tasks page). processRecurrence existed
    // and nothing ever called it, so repeating tasks never repeated.
    if (result && updates.status === 'done' && result.recurrence !== 'none') {
      await this.processRecurrence();
    }
    return result;
  }

  /** Delete a task by ID. Returns true if found and deleted. */
  async deleteTask(id: string): Promise<boolean> {
    const deletedGlobal = await this.deleteFromStore('global', id);
    if (deletedGlobal) return true;
    return this.deleteFromStore('project', id);
  }

  /** Get a single task by ID. */
  async getTask(id: string): Promise<TaskEntry | null> {
    const globalStore = await this.loadGlobalStore();
    const found = globalStore.entries.find(e => e.id === id);
    if (found) return found;

    const projectStore = await this.loadProjectStore();
    return projectStore?.entries.find(e => e.id === id) ?? null;
  }

  /** List tasks with optional filters. Returns from both stores. */
  async listTasks(opts?: TaskListOptions): Promise<TaskEntry[]> {
    const globalStore = await this.loadGlobalStore();
    const projectStore = await this.loadProjectStore();

    let all = [
      ...globalStore.entries,
      ...(projectStore?.entries ?? []),
    ];

    if (opts) {
      if (!opts.includeArchived) {
        all = all.filter(e => e.status !== 'archived');
      }
      if (opts.status) {
        const statuses = Array.isArray(opts.status) ? opts.status : [opts.status];
        all = all.filter(e => statuses.includes(e.status));
      }
      if (opts.priority) {
        all = all.filter(e => e.priority === opts.priority);
      }
      if (opts.category) {
        all = all.filter(e => e.category === opts.category);
      }
      if (opts.source) {
        all = all.filter(e => e.source === opts.source);
      }
    }

    // Sort by priority (urgent first) then by creation date (newest first)
    const priorityOrder: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
    all.sort((a, b) => {
      const pDiff = (priorityOrder[a.priority] ?? 2) - (priorityOrder[b.priority] ?? 2);
      if (pDiff !== 0) return pDiff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return all;
  }

  /** Get today's tasks — due today OR status in-progress. */
  async getTodayTasks(): Promise<TaskEntry[]> {
    // Due dates are calendar days, so 'today' must be the user's. In UTC
    // this hid today's tasks and showed tomorrow's for anyone west of
    // Greenwich after early evening.
    const today = todayLocal();
    const all = await this.listTasks();
    return all.filter(e =>
      e.status === 'in-progress' ||
      (e.dueDate && e.dueDate === today && e.status !== 'done' && e.status !== 'archived')
    );
  }

  /**
   * Reminders that are due to fire right now and haven't yet — for the
   * host/sidecar scheduler. Skips done/archived tasks and anything already
   * stamped (`reminderFiredAt`). Caps catch-up so a task due more than 24h ago
   * doesn't nag on next launch.
   */
  async getDueReminders(nowMs: number = Date.now()): Promise<TaskEntry[]> {
    const all = await this.listTasks();
    const DAY = 24 * 60 * 60_000;
    return all.filter(e => {
      if (e.status === 'done' || e.status === 'archived') return false;
      if (e.reminderFiredAt) return false;
      const fire = reminderFireTimeMs(e);
      if (fire === null || nowMs < fire) return false;
      const time = e.dueTime && /^\d{2}:\d{2}$/.test(e.dueTime) ? e.dueTime : '09:00';
      const dueMs = new Date(`${e.dueDate}T${time}:00`).getTime();
      if (Number.isNaN(dueMs) || nowMs > dueMs + DAY) return false;
      return true;
    });
  }

  /** Stamp a task's reminder as fired (dedupe guard for the scheduler). */
  async markReminderFired(id: string): Promise<TaskEntry | null> {
    return this.updateTask(id, { reminderFiredAt: new Date().toISOString() });
  }

  /** Complete a task — sets status to 'done' and records completedAt. */
  async completeTask(id: string): Promise<TaskEntry | null> {
    return this.updateTask(id, { status: 'done' });
  }

  /** Archive a task. */
  async archiveTask(id: string): Promise<TaskEntry | null> {
    return this.updateTask(id, { status: 'archived' });
  }

  /** Restore an archived task to todo. */
  async restoreTask(id: string): Promise<TaskEntry | null> {
    return this.updateTask(id, { status: 'todo' });
  }

  /** Add a subtask to a task. Returns the updated task. */
  async addSubtask(taskId: string, title: string): Promise<TaskEntry | null> {
    const step = { id: randomUUID(), title, done: false };
    return this.editEntry(taskId, (e) => { e.subtasks = [...e.subtasks, step]; });
  }

  /** Toggle (or set) a subtask's done state. Returns the updated task. */
  async toggleSubtask(taskId: string, subtaskId: string, done?: boolean): Promise<TaskEntry | null> {
    // Inside the lock, on the file as it is now: a step another surface
    // added a second ago is kept, not overwritten by an older list.
    return this.editEntry(taskId, (e) => {
      e.subtasks = e.subtasks.map(s => (s.id === subtaskId ? { ...s, done: done ?? !s.done } : s));
    });
  }

  // ── Session Tasks (in-memory) ──────────────────────────────────────────────

  /** Add a session task (in-memory only, from Ava's todo_write). */
  addSessionTask(task: { id: string; title: string; status: TaskStatus }): void {
    const existing = this.sessionTasks.find(t => t.id === task.id);
    if (existing) {
      existing.title = task.title;
      existing.status = task.status;
      existing.updatedAt = new Date().toISOString();
      if (task.status === 'done' && !existing.completedAt) {
        existing.completedAt = new Date().toISOString();
      }
      return;
    }

    const now = new Date().toISOString();
    this.sessionTasks.push({
      id: task.id,
      title: task.title,
      priority: 'medium',
      status: task.status,
      category: 'coding',
      source: 'ava',
      project: this.projectName,
      recurrence: 'none',
      subtasks: [],
      createdAt: now,
      updatedAt: now,
      completedAt: task.status === 'done' ? now : undefined,
    });
  }

  /** Update a session task status. */
  updateSessionTask(id: string, status: TaskStatus): void {
    const task = this.sessionTasks.find(t => t.id === id);
    if (task) {
      task.status = status;
      task.updatedAt = new Date().toISOString();
      if (status === 'done' && !task.completedAt) {
        task.completedAt = new Date().toISOString();
      }
    }
  }

  /** Get all session tasks. */
  getSessionTasks(): TaskEntry[] {
    return [...this.sessionTasks];
  }

  /**
   * No-op by design. Session tasks (Ava's todo_write working notes) are
   * EPHEMERAL — they live in memory and surface only in the live "Ava's
   * Progress" band. They are deliberately NOT persisted into the user's task
   * store: flushing them polluted real task lists with dozens of stale `ava`
   * todos that couldn't be cleared. The method is kept (callers across the
   * extension, IDE, CLI and auto-executor invoke it) but does nothing.
   */
  async flushSessionTasks(): Promise<void> {
    /* intentionally empty — session todos never persist */
  }

  /** Clear session tasks from memory. */
  clearSessionTasks(): void {
    this.sessionTasks = [];
  }

  /**
   * Hard-wipe EVERY stored task from both the global and project stores
   * (active, done, archived alike) plus the in-memory session tasks. Empties
   * the entry arrays directly — no per-id matching — so it clears reliably even
   * for entries the per-id delete can't resolve (e.g. flushed `session-*` todos).
   */
  async clearAllStored(): Promise<void> {
    await this.mutate('global', (store) => { store.entries = []; return true; });
    if (this.projectRoot) await this.mutate('project', (store) => { store.entries = []; return true; });
    this.clearSessionTasks();
  }

  // ── Recurrence ─────────────────────────────────────────────────────────────

  /** Process recurring tasks — create new instances for completed recurring tasks. */
  async processRecurrence(): Promise<number> {
    const today = new Date();
    let created = 0;

    for (const scope of ['global', 'project'] as const) {
      if (scope === 'project' && !this.projectRoot) continue;
      created += await this.mutate(scope, (store) => {
        const toArchive: string[] = [];
        const toAdd: TaskEntry[] = [];

        for (const entry of store.entries) {
          if (entry.recurrence === 'none' || entry.status !== 'done') continue;
          if (!entry.completedAt) continue;

          // Calculate next due date
          const completedDate = new Date(entry.completedAt);
          const nextDue = new Date(completedDate);

          switch (entry.recurrence) {
            case 'daily':
              nextDue.setDate(nextDue.getDate() + 1);
              break;
            case 'weekdays': {
              // Next Mon–Fri: step a day, then skip the weekend.
              nextDue.setDate(nextDue.getDate() + 1);
              const day = nextDue.getDay(); // 0 Sun … 6 Sat
              if (day === 6) nextDue.setDate(nextDue.getDate() + 2);
              else if (day === 0) nextDue.setDate(nextDue.getDate() + 1);
              break;
            }
            case 'monthly':
              nextDue.setMonth(nextDue.getMonth() + 1);
              break;
            case 'weekly':
            default:
              nextDue.setDate(nextDue.getDate() + 7);
              break;
          }

          // Cap at 7 days catchup
          const diffDays = Math.floor((today.getTime() - nextDue.getTime()) / (1000 * 60 * 60 * 24));
          if (diffDays > 7) continue;

          // Only create if not already existing for this due date
          const nextDueStr = localYmd(nextDue);
          const alreadyExists = store.entries.some(e =>
            e.title === entry.title && e.dueDate === nextDueStr && e.status !== 'archived'
          );
          if (alreadyExists) continue;

          const now = new Date().toISOString();
          toAdd.push({
            id: randomUUID(),
            title: entry.title,
            description: entry.description,
            priority: entry.priority,
            status: 'todo',
            dueDate: nextDueStr,
            dueTime: entry.dueTime,
            category: entry.category,
            source: entry.source,
            project: entry.project,
            ...(entry.projectId ? { projectId: entry.projectId } : {}),
            recurrence: entry.recurrence,
            subtasks: entry.subtasks.map(s => ({ ...s, done: false })),
            reminderLead: entry.reminderLead,
            // Fresh instance — no reminder has fired for it yet.
            context: entry.context,
            createdAt: now,
            updatedAt: now,
          });

          toArchive.push(entry.id);
        }

        if (toAdd.length === 0 && toArchive.length === 0) return NO_CHANGE;
        for (const id of toArchive) {
          const entry = store.entries.find(e => e.id === id);
          if (entry) entry.status = 'archived';
        }
        store.entries.push(...toAdd);
        return toAdd.length;
      }, 0);
    }

    return created;
  }

  // ── Private — Store I/O ────────────────────────────────────────────────────

  private async dirFor(scope: Scope): Promise<string | null> {
    return scope === 'global' ? this.globalDir : (await this.project())?.dir ?? null;
  }

  /** The store as it is on disk now: re-read when the file changed since last read. */
  private async readCurrent(dir: string): Promise<TaskStore> {
    const file = join(dir, TASKS_FILENAME);
    let st;
    try {
      st = await stat(file);
    } catch {
      this.cache.delete(dir);
      return createEmptyTaskStore();
    }
    const hit = this.cache.get(dir);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.store;
    const store = (await this.parseStore(file)) ?? createEmptyTaskStore();
    this.cache.set(dir, { mtimeMs: st.mtimeMs, size: st.size, store });
    return store;
  }

  /** The file parsed as a task store: null when there is no file, undefined when it cannot be read. */
  private async parseStore(file: string): Promise<TaskStore | null | undefined> {
    if (!existsSync(file)) return null;
    try {
      const data = JSON.parse(await readFile(file, 'utf-8')) as TaskStore;
      if ((data.version === 1 || data.version === 2) && Array.isArray(data.entries)) {
        // Forward-migrate v1 → v2 in memory. All v2 additions are optional, so
        // existing entries are already valid; we just bump the version stamp.
        data.version = 2;
        return data;
      }
      return undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * One change to one store, safely: under the cross-process lock, read the
   * file as it is NOW, apply the change, write it back. `change` returns
   * NO_CHANGE to leave the file alone. A file that exists but cannot be read
   * is refused, never replaced with an empty list.
   */
  private async mutate<T>(scope: Scope, change: (store: TaskStore) => T | typeof NO_CHANGE, unchanged?: T): Promise<T> {
    const dir = await this.dirFor(scope);
    if (!dir) throw new Error('No project is open, so there is no project task list.');
    return this.mutateDir(dir, change, unchanged);
  }

  /** mutate() for a folder already known. */
  private async mutateDir<T>(dir: string, change: (store: TaskStore) => T | typeof NO_CHANGE, unchanged?: T): Promise<T> {
    await mkdir(dir, { recursive: true });
    const file = join(dir, TASKS_FILENAME);
    const { withLock } = await import('../core/file-lock.js');
    return withLock(file, async () => {
      const parsed = await this.parseStore(file);
      if (parsed === undefined) throw new TaskStoreUnreadableError(file);
      const store = parsed ?? createEmptyTaskStore();
      const result = change(store);
      if (result === NO_CHANGE) return unchanged as T;
      store.lastModified = new Date().toISOString();
      const tmpPath = file + '.tmp';
      await writeFile(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
      try {
        await rename(tmpPath, file);
      } catch (err) {
        await unlink(tmpPath).catch(() => {});
        throw err;
      }
      const st = await stat(file);
      this.cache.set(dir, { mtimeMs: st.mtimeMs, size: st.size, store });
      return result;
    });
  }

  /** Edit one entry wherever it lives; null when no store has it. */
  private async editEntry(id: string, edit: (entry: TaskEntry) => void): Promise<TaskEntry | null> {
    for (const scope of ['global', 'project'] as const) {
      if (!(await this.dirFor(scope))) continue;
      const found = await this.mutate<TaskEntry | null>(scope, (store) => {
        const entry = store.entries.find(e => e.id === id);
        if (!entry) return NO_CHANGE;
        edit(entry);
        entry.updatedAt = new Date().toISOString();
        return entry;
      }, null);
      if (found) return found;
    }
    return null;
  }

  private async updateInStore(scope: Scope, id: string, updates: TaskUpdateOptions): Promise<TaskEntry | null> {
    if (!(await this.dirFor(scope))) return null;
    // Read first, lock only when the entry is here: most updates hit one store.
    const current = scope === 'global' ? await this.loadGlobalStore() : await this.loadProjectStore();
    if (!current?.entries.some(e => e.id === id)) return null;

    return this.mutate<TaskEntry | null>(scope, (store) => {
      const entry = store.entries.find(e => e.id === id);
      if (!entry) return NO_CHANGE;

      if (updates.title !== undefined) entry.title = updates.title;
      if (updates.description !== undefined) entry.description = updates.description;
      if (updates.priority !== undefined) entry.priority = updates.priority;
      if (updates.status !== undefined) {
        const wasNotDone = entry.status !== 'done';
        entry.status = updates.status;
        if (updates.status === 'done' && wasNotDone) {
          entry.completedAt = new Date().toISOString();
        } else if (updates.status !== 'done') {
          entry.completedAt = undefined;
        }
      }
      // Changing when a task is due re-arms its reminder (so a moved task fires
      // again), unless the caller is explicitly stamping reminderFiredAt itself.
      const timingChanged =
        (updates.dueDate !== undefined && updates.dueDate !== entry.dueDate) ||
        (updates.dueTime !== undefined && updates.dueTime !== entry.dueTime) ||
        (updates.reminderLead !== undefined && updates.reminderLead !== entry.reminderLead);

      if (updates.dueDate !== undefined) entry.dueDate = updates.dueDate;
      if (updates.dueTime !== undefined) entry.dueTime = updates.dueTime;
      if (updates.category !== undefined) entry.category = updates.category;
      if (updates.recurrence !== undefined) entry.recurrence = updates.recurrence;
      if (updates.subtasks !== undefined) entry.subtasks = updates.subtasks;
      if (updates.reminderLead !== undefined) entry.reminderLead = updates.reminderLead;
      if (updates.context !== undefined) entry.context = updates.context;
      const cleared =
        (updates.clearDue && (entry.dueDate !== undefined || entry.dueTime !== undefined)) ||
        (updates.clearReminder && entry.reminderLead !== undefined);
      if (updates.clearDue) { entry.dueDate = undefined; entry.dueTime = undefined; }
      if (updates.clearReminder) entry.reminderLead = undefined;
      if (updates.reminderFiredAt !== undefined) {
        entry.reminderFiredAt = updates.reminderFiredAt;
      } else if (timingChanged || cleared) {
        entry.reminderFiredAt = undefined;
      }
      entry.updatedAt = new Date().toISOString();
      return entry;
    }, null);
  }

  private async deleteFromStore(scope: Scope, id: string): Promise<boolean> {
    if (!(await this.dirFor(scope))) return false;
    const current = scope === 'global' ? await this.loadGlobalStore() : await this.loadProjectStore();
    if (!current?.entries.some(e => e.id === id)) return false;

    return this.mutate(scope, (store) => {
      const idx = store.entries.findIndex(e => e.id === id);
      if (idx === -1) return NO_CHANGE;
      store.entries.splice(idx, 1);
      return true;
    }, false);
  }
}

