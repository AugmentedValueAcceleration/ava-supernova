import { useState, useCallback, useRef, useEffect } from 'react';
import { todayLocal } from '@ava/core/dates';
import { t, tt, useLocale } from '../../i18n';
import { Icon } from '../../components/Icon';
import type { TodayTaskUI, PlanRecordUI } from '../../types/messages';


/** Payload for a manually created task from the panel's quick-add. */
export interface CreateTaskInput {
  title: string;
  priority?: string;
  category?: string;
  due_date?: string;
  due_time?: string;
  recurrence?: string;
  reminder_lead?: number;
  subtasks?: string[];
  /** Which list it goes on: the open project's, or his own. */
  scope?: 'project' | 'personal';
}

/** Fields the detail editor can change on an existing task. */
export interface UpdateTaskInput {
  title?: string;
  priority?: string;
  category?: string;
  due_date?: string;
  due_time?: string;
  recurrence?: string;
  reminder_lead?: number;
}

/** Preset categories that seed the picker. Default is neutral, not coding —
 *  and the field is free-form, so a user can type ANY label (fitness, garden…). */
const CATEGORY_OPTIONS = ['personal', 'coding', 'admin', 'meeting', 'health', 'finance', 'errands', 'study', 'home'] as const;
const PRIORITY_OPTIONS = ['low', 'medium', 'high', 'urgent'] as const;
const RECURRENCE_OPTIONS = ['none', 'daily', 'weekdays', 'weekly', 'monthly'] as const;
/** Reminder lead presets — minutes before due. 0 = at the due time.
 *  `key` is the stable i18n key (shared with the IDE panel); `label` is the
 *  English fallback used when a locale hasn't translated it yet. */
const REMINDER_OPTIONS: { value: number; key: string; label: string }[] = [
  { value: -1, key: 'tasks.reminder_none', label: 'No reminder' },
  { value: 0, key: 'tasks.reminder_at_time', label: 'At time' },
  { value: 10, key: 'tasks.reminder_10m', label: '10 min before' },
  { value: 30, key: 'tasks.reminder_30m', label: '30 min before' },
  { value: 60, key: 'tasks.reminder_1h', label: '1 hour before' },
  { value: 1440, key: 'tasks.reminder_1d', label: '1 day before' },
];

const MIN_WIDTH = 200;
const MAX_WIDTH = 500;
const DEFAULT_WIDTH = 260;

interface TasksPanelProps {
  /** The project's decision records, newest first. */
  planRecords: PlanRecordUI[];
  /** Re-read the folder — it is the user's to edit by hand. */
  onRefreshPlans: () => void;
  /** Open one record in the editor. */
  onOpenPlan: (path: string) => void;
  todayTasks: TodayTaskUI[];
  allTasks: TodayTaskUI[];
  onClose: () => void;
  onToggleTask: (taskId: string) => void;
  onCreateTask: (task: CreateTaskInput) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onUpdateTask: (taskId: string, updates: UpdateTaskInput) => void;
  onOpenFolder: () => void;
  width: number;
  onWidthChange: (width: number) => void;
  /** The open project's folder name, or null with none open. */
  projectName?: string | null;
}

/* ── Project / Personal ──────────────────────────────────────────────── */

export type TaskSide = 'project' | 'personal';
const SIDE_KEY = 'ava-tasks-side';

/** The side he last looked at; a convenience, so storage may fail. */
function loadSide(): TaskSide {
  try { return localStorage.getItem(SIDE_KEY) === 'personal' ? 'personal' : 'project'; } catch { return 'project'; }
}

/**
 * Project / Personal (30 Nov 2026, his call). The open project's tasks and his
 * own are two lists, chosen here, and "Add a task" adds to the one showing —
 * so where a task goes is never a hidden rule. With no project open there is
 * only the personal list, and no switch.
 */
function SideSwitch({ projectName, side, onChange }: { projectName: string; side: TaskSide; onChange: (s: TaskSide) => void }) {
  return (
    <div className="flex items-center gap-1 px-3 pt-2 pb-2">
      {(['project', 'personal'] as const).map(s => (
        <button
          key={s}
          onClick={() => onChange(s)}
          title={s === 'project' ? projectName : t('tasks.personal')}
          className={`flex-1 min-w-0 truncate px-2 py-1 rounded-md text-[10px] font-medium border cursor-pointer transition-all
            ${side === s ? 'text-white border-transparent' : 'text-[var(--text-secondary)] opacity-60 hover:opacity-90 bg-transparent border-[var(--accent)]/20'}`}
          style={side === s ? { background: 'var(--accent)' } : undefined}
        >
          {s === 'project' ? projectName : t('tasks.personal')}
        </button>
      ))}
    </div>
  );
}

export function TasksPanel({
  planRecords,
  onRefreshPlans,
  onOpenPlan,
  todayTasks,
  allTasks,
  onClose,
  onToggleTask,
  onCreateTask,
  onToggleSubtask,
  onUpdateTask,
  onOpenFolder,
  width,
  onWidthChange,
  projectName = null,
}: TasksPanelProps) {
  useLocale();
  // Project / Personal. Without a project open there is only Personal.
  const [sideChoice, setSideChoice] = useState<TaskSide>(loadSide);
  const side: TaskSide = projectName ? sideChoice : 'personal';
  const chooseSide = useCallback((s: TaskSide) => {
    setSideChoice(s);
    try { localStorage.setItem(SIDE_KEY, s); } catch { /* a convenience */ }
  }, []);
  const onSide = (x: TodayTaskUI) => (side === 'project' ? !!x.projectName : !x.projectName);
  const sideToday = todayTasks.filter(onSide);
  const sideAll = allTasks.filter(onSide);
  const createOnSide = useCallback((task: CreateTaskInput) => onCreateTask({ ...task, scope: side }), [onCreateTask, side]);

  // Your tasks are the home view; Ava's live work appears as a sticky band on
  // top only while she's working (no tabs — the relevant thing is just there).
  const [filter, setFilter] = useState<PersonalFilter>('today');

  // Load as soon as the panel opens. This used to fire ONLY when the filter
  // was already 'plans' — and the panel opens on 'today', so the tab sat empty
  // until you clicked it, which reads as "there are no plans" rather than
  // "nothing has been fetched yet".
  useEffect(() => {
    onRefreshPlans();
  }, [onRefreshPlans]);

  // And again on entering the tab: the Decisions folder is the user's to edit
  // by hand, so a list cached at open goes stale the moment they touch it
  // outside the app.
  useEffect(() => {
    if (filter === 'plans') onRefreshPlans();
  }, [filter, onRefreshPlans]);

  const panelRef = useRef<HTMLDivElement>(null);
  const isDragging = useRef(false);
  const startX = useRef(0);
  const startWidth = useRef(width);
  const [liveWidth, setLiveWidth] = useState(width);
  const liveWidthRef = useRef(liveWidth);
  const rafRef = useRef<number | null>(null);

  // Sync liveWidth when prop changes (e.g. restored from state)
  useEffect(() => { if (!isDragging.current) { setLiveWidth(width); liveWidthRef.current = width; } }, [width]);

  // ── Escape to close ──────────────────────────────────────────────────
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    },
    [onClose],
  );

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);


  // ── Drag resize — smooth with rAF, commit on mouseup ────────────────
  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDragging.current = true;
    startX.current = e.clientX;
    startWidth.current = liveWidth;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, [liveWidth]);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!isDragging.current) return;
      // A release OUTSIDE the panel never reaches this document, and the
      // drag (with selection switched off page-wide) used to outlive it — so
      // text could not be selected or copied anywhere until a reload (23 Oct
      // 2026). Back over the panel with no button held means it was let go.
      if (e.buttons === 0) { onMouseUp(); return; }
      if (rafRef.current !== null) return; // throttle to 1 rAF
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const delta = startX.current - e.clientX;
        const newWidth = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startWidth.current + delta));
        liveWidthRef.current = newWidth;
        setLiveWidth(newWidth);
      });
    };

    const onMouseUp = () => {
      if (isDragging.current) {
        isDragging.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        // Commit final width to parent (triggers persist)
        onWidthChange(liveWidthRef.current);
      }
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    // Focus leaving the window ends the drag too.
    window.addEventListener('blur', onMouseUp);
    return () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('blur', onMouseUp);
      // Unmounted mid-drag (e.g. switching pages): give selection back.
      if (isDragging.current) {
        isDragging.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      }
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [onWidthChange]);


  return (
    <div
      ref={panelRef}
      className="relative flex flex-col h-full"
      style={{
        width: liveWidth,
        minWidth: MIN_WIDTH,
        maxWidth: MAX_WIDTH,
        borderLeft: '1px solid var(--border-card)',
        background: 'radial-gradient(ellipse 90% 40% at 50% 0%, color-mix(in srgb, var(--accent) 10%, transparent) 0%, transparent 65%), linear-gradient(180deg, rgba(26,16,40,0.95) 0%, rgba(20,13,34,0.97) 100%)',
        backdropFilter: 'blur(12px)',
      }}
    >
      {/* Drag handle — left edge */}
      <div
        onMouseDown={onMouseDown}
        className="absolute left-0 top-0 bottom-0 z-10 hover:bg-[var(--accent)]/20 transition-colors"
        style={{ width: 4, cursor: 'col-resize' }}
      />

      {/* Persistent grip — same spot as the collapsed spine's, points right to
          collapse. The single, never-moving expand/collapse control. */}
      <button
        onClick={onClose}
        title={tt('tasks.collapse', 'Collapse')}
        aria-label={tt('tasks.collapse', 'Collapse')}
        className="absolute top-1/2 -translate-y-1/2 z-20 flex items-center justify-center w-6 h-6 rounded-full cursor-pointer transition hover:scale-110"
        style={{ left: -12, background: 'var(--bg-page)', border: '1px solid color-mix(in srgb, var(--accent) 35%, transparent)', color: 'var(--accent)', boxShadow: '0 1px 4px rgba(0,0,0,0.25)' }}
      >
        <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
          <path d="M5.646 3.646a.5.5 0 0 1 .708 0l4 4a.5.5 0 0 1 0 .708l-4 4a.5.5 0 0 1-.708-.708L9.293 8 5.646 4.354a.5.5 0 0 1 0-.708z" />
        </svg>
      </button>

      {/* Header — title only; collapse is the persistent grip on the border. */}
      <div
        className="flex items-center gap-2 px-3 py-2.5 flex-shrink-0"
        style={{ borderBottom: '1px solid var(--border-card)' }}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" style={{ color: 'var(--accent)' }} className="opacity-80">
          <path d="M3.75 4.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5zM6 3.5h8v1H6v-1zm-2.25 5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5zM6 7.5h8v1H6v-1zm-2.25 5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5zM6 11.5h8v1H6v-1z"/>
        </svg>
        <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{t('tasks.today')}</span>
        {/* Open the on-disk tasks folder — mirrors the Library's "Open save folder". */}
        <button
          onClick={onOpenFolder}
          title={tt('tasks.open_folder', 'Open the tasks folder on disk')}
          aria-label={tt('tasks.open_folder', 'Open the tasks folder on disk')}
          className="ml-auto mr-5 flex items-center justify-center w-6 h-6 rounded-md text-[var(--text-muted)] hover:text-[var(--accent)] hover:bg-[var(--accent)]/10 transition"
        >
          <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor">
            <path d="M1.75 3.5A1.75 1.75 0 0 1 3.5 1.75h2.19c.46 0 .9.18 1.23.51l.82.82h4.51c.97 0 1.75.78 1.75 1.75v7.41c0 .97-.78 1.75-1.75 1.75H3.5a1.75 1.75 0 0 1-1.75-1.75V3.5z"/>
          </svg>
        </button>
      </div>

      {/* Quick add — pinned under the header. The front door. */}
      {/* Quick-add belongs to your task list, not to the plan history. */}
      {filter !== 'plans' && (
        <div className="flex-shrink-0">
          {projectName && <SideSwitch projectName={projectName} side={side} onChange={chooseSide} />}
          <QuickAdd onCreate={createOnSide} defaultDueToday={filter === 'today'} />
        </div>
      )}

      {/* Body — your tasks, and only your tasks.
          Her live band pinned to the top and her recent-work history sat at the
          bottom, bracketing this list. Both are gone: her internal to-dos are
          working notes for one turn, not commitments you made, and mixing them
          in meant the panel could never be read as "what I have to do". Her
          progress lives on the chat card, where the work is happening. */}
      <div className="flex-1 overflow-y-auto">
        <YourTasks
          todayTasks={sideToday}
          allTasks={sideAll}
          filter={filter}
          onFilterChange={setFilter}
          onToggleTask={onToggleTask}
          onToggleSubtask={onToggleSubtask}
          onUpdateTask={onUpdateTask}
          planRecords={planRecords}
          onOpenPlan={onOpenPlan}
        />
      </div>
    </div>
  );
}

// ── Personal Tab ──────────────────────────────────────────────────────────────

type PersonalFilter = 'today' | 'all' | 'plans';

// ── Quick add ─────────────────────────────────────────────────────────────────

const QUICK_INPUT_STYLE: React.CSSProperties = {
  background: 'var(--bg-input)',
  color: 'var(--text-primary)',
  border: '1px solid var(--border-input)',
};

function QuickAdd({
  onCreate,
  defaultDueToday,
}: {
  onCreate: (task: CreateTaskInput) => void;
  defaultDueToday: boolean;
}) {
  useLocale();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState('medium');
  const [category, setCategory] = useState('personal');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [recurrence, setRecurrence] = useState('none');
  const [reminderLead, setReminderLead] = useState(-1);
  const [subtasks, setSubtasks] = useState<string[]>([]);
  const [subInput, setSubInput] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 30);
  }, [open]);

  const reset = useCallback(() => {
    setTitle('');
    setPriority('medium');
    setCategory('personal');
    setDueDate('');
    setDueTime('');
    setRecurrence('none');
    setReminderLead(-1);
    setSubtasks([]);
    setSubInput('');
  }, []);

  const addSub = useCallback(() => {
    const v = subInput.trim();
    if (!v) return;
    setSubtasks((s) => [...s, v]);
    setSubInput('');
  }, [subInput]);

  const submit = useCallback(() => {
    const trimmed = title.trim();
    if (!trimmed) return;
    // "Today" view implies the task belongs to today unless a date is picked,
    // so it shows up where the user added it. The "All" view stays date-free.
    const due = dueDate || (defaultDueToday ? todayLocal() : undefined);
    onCreate({
      title: trimmed,
      priority,
      category,
      due_date: due,
      due_time: dueTime || undefined,
      recurrence: recurrence !== 'none' ? recurrence : undefined,
      reminder_lead: reminderLead >= 0 ? reminderLead : undefined,
      subtasks: subtasks.length ? subtasks : undefined,
    });
    reset();
    setOpen(false);
  }, [title, dueDate, defaultDueToday, priority, category, dueTime, recurrence, reminderLead, subtasks, onCreate, reset]);

  const cancel = useCallback(() => {
    reset();
    setOpen(false);
  }, [reset]);

  if (!open) {
    return (
      <div className="px-3 pt-2.5">
        <button
          onClick={() => setOpen(true)}
          className="flex items-center gap-1.5 w-full px-2.5 py-1.5 rounded-lg text-[11px] font-medium
                     border border-dashed cursor-pointer transition-all
                     text-[var(--text-secondary)] opacity-50 hover:opacity-90"
          style={{ borderColor: 'color-mix(in srgb, var(--accent) 25%, transparent)', background: 'transparent' }}
        >
          <span className="text-[13px] leading-none" style={{ color: 'var(--accent)' }}>+</span>
          {tt('tasks.add_task', 'Add a task')}
        </button>
      </div>
    );
  }

  const labelCls = 'mb-1.5 block text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]';
  const fieldCls = 'w-full px-2.5 py-2 rounded-md text-xs outline-none';

  // A clean, centred overlay — roomy, every field on show (no "More" toggle).
  return (
    <div
      onClick={cancel}
      className="fixed inset-0 z-[1000] flex items-center justify-center p-5"
      style={{ background: 'rgba(10,6,18,0.6)', backdropFilter: 'blur(4px)' }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex flex-col gap-4 rounded-2xl p-6 overflow-y-auto"
        style={{
          width: 'min(480px, 92vw)', maxHeight: '88vh',
          background: 'linear-gradient(180deg, rgba(30,18,46,0.99) 0%, rgba(22,14,36,1) 100%)',
          border: '1px solid color-mix(in srgb, var(--accent) 30%, transparent)', boxShadow: '0 24px 64px rgba(0,0,0,0.55)',
        }}
      >
        <div className="flex items-center gap-2">
          <span className="text-[15px] font-bold text-[var(--text-primary)]">{tt('tasks.new_task', 'New task')}</span>
          <button
            onClick={cancel}
            aria-label={tt('tasks.cancel', 'Cancel')}
            className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg border-none bg-white/[0.04] text-base leading-none text-[var(--text-secondary)] cursor-pointer hover:bg-white/[0.08]"
          >
            ×
          </button>
        </div>

        <input
          ref={inputRef}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') submit(); else if (e.key === 'Escape') cancel(); }}
          placeholder={tt('tasks.add_placeholder', 'What needs doing?')}
          className="w-full px-3 py-2.5 rounded-md text-sm outline-none"
          style={QUICK_INPUT_STYLE}
        />

        <div className="flex gap-2.5">
          <div className="flex-1 min-w-0">
            <span className={labelCls}>{tt('tasks.priority', 'Priority')}</span>
            <select value={priority} onChange={(e) => setPriority(e.target.value)} className={`${fieldCls} cursor-pointer`} style={QUICK_INPUT_STYLE}>
              {PRIORITY_OPTIONS.map((p) => <option key={p} value={p}>{tt(`tasks.priority_${p}`, p)}</option>)}
            </select>
          </div>
          <div className="flex-1 min-w-0">
            <span className={labelCls}>{tt('tasks.category', 'Category')}</span>
            <input list="quickadd-categories" value={category} onChange={(e) => setCategory(e.target.value)} className={fieldCls} style={QUICK_INPUT_STYLE} />
            <datalist id="quickadd-categories">{CATEGORY_OPTIONS.map((c) => <option key={c} value={c} />)}</datalist>
          </div>
        </div>

        <div className="flex gap-2.5">
          <div className="flex-1 min-w-0">
            <span className={labelCls}>{tt('tasks.due_date', 'Due date')}</span>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={`${fieldCls} cursor-pointer`} style={QUICK_INPUT_STYLE} />
          </div>
          <div className="flex-1 min-w-0">
            <span className={labelCls}>{tt('tasks.due_time', 'Time')}</span>
            <input type="time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} className={`${fieldCls} cursor-pointer`} style={QUICK_INPUT_STYLE} />
          </div>
        </div>

        <div className="flex gap-2.5">
          <div className="flex-1 min-w-0">
            <span className={labelCls}>{tt('tasks.recurrence', 'Repeat')}</span>
            <select value={recurrence} onChange={(e) => setRecurrence(e.target.value)} className={`${fieldCls} cursor-pointer`} style={QUICK_INPUT_STYLE}>
              {RECURRENCE_OPTIONS.map((r) => <option key={r} value={r}>{tt(`tasks.recurrence_${r}`, r)}</option>)}
            </select>
          </div>
          <div className="flex-1 min-w-0">
            <span className={labelCls}>{tt('tasks.reminder', 'Reminder')}</span>
            <select value={reminderLead} onChange={(e) => setReminderLead(Number(e.target.value))} className={`${fieldCls} cursor-pointer`} style={QUICK_INPUT_STYLE}>
              {REMINDER_OPTIONS.map((r) => <option key={r.value} value={r.value}>{tt(r.key, r.label)}</option>)}
            </select>
          </div>
        </div>

        <div>
          <span className={labelCls}>{tt('tasks.subtasks', 'Subtasks')}</span>
          {subtasks.length > 0 && (
            <div className="mb-2 flex flex-col gap-1">
              {subtasks.map((s, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="h-3.5 w-3.5 flex-shrink-0 rounded border border-white/20" />
                  <span className="flex-1 text-xs text-[var(--text-secondary)]">{s}</span>
                  <button onClick={() => setSubtasks((arr) => arr.filter((_, j) => j !== i))} aria-label={tt('dash.settings.remove','Remove')} className="border-none bg-transparent text-[15px] leading-none text-[var(--text-muted)] cursor-pointer hover:text-[var(--text-secondary)]">×</button>
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-1.5">
            <input
              value={subInput}
              onChange={(e) => setSubInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSub(); } }}
              placeholder={tt('tasks.add_step', 'Add a step…')}
              className={`${fieldCls} flex-1`}
              style={QUICK_INPUT_STYLE}
            />
            <button onClick={addSub} className="rounded-md border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-3.5 text-xs font-semibold text-[var(--accent)] cursor-pointer hover:bg-[var(--accent)]/20 transition">
              {tt('tasks.add', 'Add')}
            </button>
          </div>
        </div>

        <div className="mt-1 flex gap-2">
          <button
            onClick={submit}
            disabled={!title.trim()}
            className="flex-1 py-2.5 rounded-lg text-[13px] font-semibold border-none cursor-pointer transition disabled:opacity-40 disabled:cursor-default"
            style={{ background: 'var(--accent)', color: 'white' }}
          >
            {tt('tasks.create_task', 'Create task')}
          </button>
          <button
            onClick={cancel}
            className="px-4 py-2.5 rounded-lg text-[13px] font-medium border-none cursor-pointer bg-white/[0.05] text-[var(--text-secondary)] hover:bg-white/[0.08] transition"
          >
            {tt('tasks.cancel', 'Cancel')}
          </button>
        </div>
      </div>
    </div>
  );
}

function YourTasks({
  todayTasks,
  allTasks,
  filter,
  onFilterChange,
  onToggleTask,
  onToggleSubtask,
  onUpdateTask,
  planRecords,
  onOpenPlan,
}: {
  todayTasks: TodayTaskUI[];
  allTasks: TodayTaskUI[];
  filter: PersonalFilter;
  onFilterChange: (f: PersonalFilter) => void;
  onToggleTask: (id: string) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onUpdateTask: (taskId: string, updates: UpdateTaskInput) => void;
  planRecords: PlanRecordUI[];
  onOpenPlan: (path: string) => void;
}) {
  const tasks = filter === 'today' ? todayTasks : allTasks;
  const activeTasks = tasks.filter(t => t.status !== 'done');
  const doneTasks = tasks.filter(t => t.status === 'done');

  return (
    <div className="flex flex-col">
      {/* Today / All toggle */}
      <div className="flex items-center gap-1 px-3 pt-2 pb-1">
        {(['today', 'all', 'plans'] as const).map(f => (
          <button
            key={f}
            onClick={() => onFilterChange(f)}
            className={`px-2.5 py-1 rounded-md text-[10px] font-medium border-none cursor-pointer transition-all
              ${filter === f
                ? 'text-white'
                : 'text-[var(--text-secondary)] opacity-40 hover:opacity-60 bg-transparent'
              }`}
            style={filter === f ? { background: 'var(--accent)' } : undefined}
          >
            {f === 'today' ? t('tasks.filter_today')
              : f === 'all' ? t('tasks.filter_all')
              : t('tasks.filter_plans')}
            <span className="ml-1 opacity-60">
              {f === 'today' ? todayTasks.filter(t => t.status !== 'done').length
                : f === 'all' ? allTasks.filter(t => t.status !== 'done').length
                : planRecords.length}
            </span>
          </button>
        ))}
      </div>

      {/* Plans — the project's decision records. They live in git, so unlike
          the task list they come back with the project, not the session. */}
      {filter === 'plans' ? (
        <PlansList records={planRecords} onOpen={onOpenPlan} />
      ) : (

      /* Tasks */
      activeTasks.length === 0 && doneTasks.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 opacity-30 text-xs gap-2 px-4 text-center">
          <svg width="24" height="24" viewBox="0 0 16 16" fill="currentColor" className="opacity-40">
            <path d="M3.75 4.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5zM6 3.5h8v1H6v-1zm-2.25 5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5zM6 7.5h8v1H6v-1zm-2.25 5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5zM6 11.5h8v1H6v-1z"/>
          </svg>
          <span>{filter === 'today' ? t('tasks.no_tasks_today') : t('tasks.no_active_tasks')}</span>
          <span className="text-[10px] opacity-60">{t('tasks.add_hint')}</span>
        </div>
      ) : (
        <div className="px-2 pt-1 pb-3">
          {activeTasks.length > 0 && (
            <div className="flex flex-col gap-0.5">
              {activeTasks.map(task => (
                <TaskItem
                  key={task.id}
                  task={task}
                  onToggle={() => onToggleTask(task.id)}
                  onToggleSubtask={onToggleSubtask}
                  onUpdateTask={onUpdateTask}
                />
              ))}
            </div>
          )}

          {doneTasks.length > 0 && (
            <>
              {activeTasks.length > 0 && (
                <div className="mx-1 my-2" style={{ borderTop: '1px solid color-mix(in srgb, var(--accent) 6%, transparent)' }} />
              )}
              <div className="text-[9px] uppercase tracking-wider opacity-25 px-2 mb-1">
                {t('tasks.completed')}
              </div>
              <div className="flex flex-col gap-0.5">
                {doneTasks.map(task => (
                  <TaskItem
                    key={task.id}
                    task={task}
                    onToggle={() => onToggleTask(task.id)}
                    onToggleSubtask={onToggleSubtask}
                    onUpdateTask={onUpdateTask}
                    done
                  />
                ))}
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

/* ── Plans ──────────────────────────────────────────────────────────── */

/**
 * The project's decision records — the dashboard chat's Plans tab.
 *
 * THE SECOND COPY IN THIS PACKAGE. `TasksPanel` exists in both `webview-ui`
 * and `dashboard-ui/chat`, plus once more in the IDE. Adding the tab to one of
 * them is exactly what went wrong on 19 Aug 2026: the operator was looking at
 * THIS panel while I checked the other one's bundle and told him the tab was
 * there. It was — in a component he was not looking at.
 *
 * These are files in `Decisions/records/`, committed to git, so unlike the task
 * list they belong to the PROJECT and come back when it is reopened.
 */
function PlansList({ records, onOpen }: { records: PlanRecordUI[]; onOpen: (path: string) => void }) {
  useLocale();

  if (records.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 opacity-40 text-xs gap-2 px-4 text-center">
        <span className="text-2xl opacity-70">📐</span>
        <span className="leading-relaxed">{t('tasks.empty_plans')}</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 px-2 pt-1 pb-3">
      {records.map(rec => <PlanRow key={rec.path} rec={rec} onOpen={onOpen} />)}
    </div>
  );
}

/** One record. Collapsed it is a title and a shape; open it is the actual work. */
function PlanRow({ rec, onOpen }: { rec: PlanRecordUI; onOpen: (path: string) => void }) {
  useLocale();
  const [open, setOpen] = useState(rec.number > 0 && rec.steps.length > 0);

  return (
    <div className="rounded-lg" style={{
      background: 'color-mix(in srgb, var(--accent) 5%, transparent)',
      border: '1px solid color-mix(in srgb, var(--accent) 12%, transparent)',
    }}>
      <button
        onClick={() => setOpen(o => !o)}
        title={rec.relPath}
        aria-expanded={open}
        className="w-full text-left px-2.5 py-2 bg-transparent border-none cursor-pointer text-[var(--text-primary)]"
      >
        <div className="flex items-baseline gap-1.5">
          <span className="text-[9.5px] font-mono flex-shrink-0" style={{ color: 'var(--accent)' }}>
            {String(rec.number).padStart(4, '0')}
          </span>
          <span className="text-[11.5px] font-semibold leading-snug flex-1">{rec.title}</span>
          {rec.steps.length > 0 && (
            <span className="text-[9px] opacity-30 flex-shrink-0">{open ? '▲' : '▼'}</span>
          )}
        </div>
        {rec.chosen && (
          <div className="text-[10px] mt-0.5 opacity-70">
            {t('tasks.plan_chose')} <span style={{ color: 'var(--accent)' }}>{rec.chosen}</span>
          </div>
        )}
        <div className="flex gap-2 mt-1 text-[9.5px] opacity-40">
          {rec.date && <span>{rec.date}</span>}
          {rec.stepCount > 0 && <span>{rec.stepCount} {t('plan.steps')}</span>}
          {rec.status && <span>{rec.status}</span>}
        </div>
      </button>

      {open && rec.steps.length > 0 && (
        <div className="px-2.5 pb-2">
          <ol className="list-none m-0 p-0">
            {rec.steps.map((step: string, i: number) => (
              <li key={i} className="flex gap-1.5 mb-1">
                <span className="flex-shrink-0 w-[15px] h-[15px] rounded-full flex items-center justify-center text-[8.5px] font-bold mt-0.5"
                      style={{ background: 'color-mix(in srgb, var(--accent) 14%, transparent)', color: 'var(--accent)' }}>
                  {i + 1}
                </span>
                <span className="text-[10.5px] leading-relaxed opacity-70">{step}</span>
              </li>
            ))}
          </ol>
          <button
            onClick={() => onOpen(rec.path)}
            className="mt-1 px-2 py-0.5 rounded text-[9.5px] cursor-pointer bg-transparent opacity-50 hover:opacity-80 text-[var(--text-primary)]"
            style={{ border: '1px solid color-mix(in srgb, var(--accent) 12%, transparent)' }}
          >
            {t('tasks.plan_open')}
          </button>
        </div>
      )}
    </div>
  );
}

// ── Task Item ─────────────────────────────────────────────────────────────────

const PRIORITY_STYLES: Record<string, { bg: string; text: string }> = {
  urgent: { bg: 'rgba(239,68,68,0.12)', text: '#ef4444' },
  high: { bg: 'rgba(245,158,11,0.12)', text: '#f59e0b' },
};

// Subtle per-category tint so the board is scannable. Unknown / user-defined
// categories fall back to slate.
const CATEGORY_COLORS: Record<string, string> = {
  personal: '#38bdf8',
  coding: 'var(--accent)',
  admin: '#f59e0b',
  meeting: '#34d399',
  custom: '#94a3b8',
};
function categoryColor(cat: string): string {
  return CATEGORY_COLORS[cat] ?? '#94a3b8';
}
function formatDueShort(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
function recurrenceLabel(r?: string): string | null {
  if (!r || r === 'none') return null;
  return tt(`tasks.recurrence_${r}`, r);
}
function reminderLabel(lead?: number): string | null {
  if (lead === undefined || lead < 0) return null;
  const opt = REMINDER_OPTIONS.find(o => o.value === lead);
  return opt ? tt(opt.key, opt.label) : null;
}

function TaskItem({
  task,
  onToggle,
  onToggleSubtask,
  onUpdateTask,
  done,
}: {
  task: TodayTaskUI;
  onToggle: () => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onUpdateTask: (taskId: string, updates: UpdateTaskInput) => void;
  done?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const style = PRIORITY_STYLES[task.priority];
  const today = todayLocal();
  const overdue = !!task.dueDate && !done && task.dueDate < today;
  const dueToday = !!task.dueDate && !done && task.dueDate === today;
  const subs = task.subtasks ?? [];
  const subDone = subs.filter(s => s.done).length;
  const recurs = recurrenceLabel(task.recurrence);
  const remind = reminderLabel(task.reminderLead);
  const hasMeta = !done && (task.category || task.dueDate || task.dueTime || recurs || subs.length > 0 || remind || task.context);
  // Expandable when there's something to show, or it's editable.
  const expandable = !done || !!task.description || subs.length > 0 || !!task.context;

  return (
    <div className="rounded-lg hover:bg-white/[0.04] transition">
      <div className="group flex items-start gap-2 px-2 py-1.5">
        {/* Checkbox toggles complete; stop propagation so it doesn't also expand. */}
        <button
          onClick={(e) => { e.stopPropagation(); onToggle(); }}
          aria-label={tt('tasks.toggle_complete', 'Toggle complete')}
          className={`flex items-center justify-center w-4 h-4 rounded-full border flex-shrink-0 transition mt-px bg-transparent cursor-pointer
            ${done
              ? 'border-emerald-400/50 text-emerald-400'
              : 'border-white/[0.15] text-transparent group-hover:border-white/[0.3] group-hover:text-white/[0.15]'
            }`}
          style={{ fontSize: 9 }}
        >
          ✓
        </button>

        {/* Body — click to expand the detail. */}
        <div
          className={`flex-1 min-w-0 ${expandable ? 'cursor-pointer' : ''}`}
          onClick={() => expandable && setExpanded(x => !x)}
        >
          <div className="flex items-center gap-2">
            <span className={`text-xs flex-1 truncate transition ${done ? 'line-through opacity-30' : 'opacity-80'}`}>
              {task.title}
            </span>
            {style && !done && (
              <span
                className="text-[9px] px-1.5 py-0 rounded-full font-medium flex-shrink-0"
                style={{ backgroundColor: style.bg, color: style.text }}
              >
                {t(`dash.tasks.priority_${task.priority}`)}
              </span>
            )}
          </div>

          {hasMeta && (
            <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
              {task.category && (
                <span
                  className="text-[9px] px-1.5 rounded-full font-medium"
                  style={{ color: categoryColor(task.category), backgroundColor: `${categoryColor(task.category)}1a` }}
                >
                  {task.category}
                </span>
              )}
              {task.dueDate && (
                <span
                  className="text-[9px]"
                  style={{
                    color: overdue ? '#ef4444' : dueToday ? '#f59e0b' : 'var(--text-muted)',
                    opacity: overdue || dueToday ? 1 : 0.6,
                  }}
                >
                  {formatDueShort(task.dueDate)}{task.dueTime ? ` · ${task.dueTime}` : ''}{overdue ? ' · overdue' : ''}
                </span>
              )}
              {!task.dueDate && task.dueTime && (
                <span className="text-[9px] text-[var(--text-muted)] opacity-60">{task.dueTime}</span>
              )}
              {recurs && (
                <span className="text-[9px] text-[var(--text-muted)] opacity-70" title={tt('tasks.recurrence', 'Repeat')}>↻ {recurs}</span>
              )}
              {remind && (
                <span className="inline-flex items-center gap-1 text-[9px] text-[var(--text-muted)] opacity-70" title={tt('tasks.reminder', 'Reminder')}><Icon.bell size={9} /> {remind}</span>
              )}
              {subs.length > 0 && (
                <span className="text-[9px] text-[var(--text-muted)] opacity-70" title={tt('tasks.subtasks', 'Subtasks')}>
                  ☑ {subDone}/{subs.length}
                </span>
              )}
              {task.context && (
                <span className="inline-flex items-center gap-1 text-[9px] text-[var(--text-muted)] opacity-60 truncate max-w-[120px]" title={task.context.label || task.context.ref}>
                  <Icon.paperclip size={9} /> {task.context.label || task.context.kind}
                </span>
              )}
            </div>
          )}
        </div>

        {expandable && (
          <button
            onClick={() => setExpanded(x => !x)}
            className="flex-shrink-0 mt-0.5 opacity-30 hover:opacity-70 bg-transparent border-none cursor-pointer transition"
            aria-label={tt('tasks.expand', 'Expand')}
          >
            <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor"
              className="transition-transform" style={{ transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)' }}>
              <path d="M6 4l4 4-4 4V4z" />
            </svg>
          </button>
        )}
      </div>

      {expanded && (
        <div className="px-2 pb-2 pl-8 flex flex-col gap-2">
          {task.description && (
            <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] whitespace-pre-wrap">{task.description}</p>
          )}

          {subs.length > 0 && (
            <div className="flex flex-col gap-0.5">
              {subs.map(s => (
                <button
                  key={s.id}
                  onClick={() => onToggleSubtask(task.id, s.id)}
                  className="flex items-center gap-2 px-1 py-0.5 rounded text-left bg-transparent border-none cursor-pointer hover:bg-white/[0.03] transition"
                >
                  <span
                    className={`flex items-center justify-center w-3.5 h-3.5 rounded border flex-shrink-0 transition text-[8px]
                      ${s.done ? 'border-emerald-400/50 text-emerald-400' : 'border-white/[0.2] text-transparent'}`}
                  >
                    ✓
                  </span>
                  <span className={`text-[11px] ${s.done ? 'line-through opacity-40' : 'opacity-80'}`}>{s.title}</span>
                </button>
              ))}
            </div>
          )}

          {task.context && (
            <div className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)] opacity-70">
              <Icon.paperclip size={10} /> {tt('tasks.from', 'From')} {task.context.label || task.context.kind}
            </div>
          )}

          {!done && (
            editing ? (
              <TaskEditForm
                task={task}
                onSave={(u) => { onUpdateTask(task.id, u); setEditing(false); }}
                onCancel={() => setEditing(false)}
              />
            ) : (
              <button
                onClick={() => setEditing(true)}
                className="self-start text-[10px] font-medium px-2 py-0.5 rounded-md cursor-pointer border transition
                           text-[var(--accent)] border-[var(--accent)]/30 bg-[var(--accent)]/[0.06] hover:bg-[var(--accent)]/15"
              >
                {tt('tasks.edit', 'Edit')}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}

/** Inline editor for an existing task — priority, category, date, time,
 *  recurrence and reminder. Title is edited via the field at the top. */
function TaskEditForm({
  task,
  onSave,
  onCancel,
}: {
  task: TodayTaskUI;
  onSave: (updates: UpdateTaskInput) => void;
  onCancel: () => void;
}) {
  useLocale();
  const [title, setTitle] = useState(task.title);
  const [priority, setPriority] = useState(task.priority);
  const [category, setCategory] = useState(task.category || 'personal');
  const [dueDate, setDueDate] = useState(task.dueDate || '');
  const [dueTime, setDueTime] = useState(task.dueTime || '');
  const [recurrence, setRecurrence] = useState(task.recurrence || 'none');
  const [reminderLead, setReminderLead] = useState(task.reminderLead ?? -1);

  const save = useCallback(() => {
    onSave({
      title: title.trim() || task.title,
      priority,
      category,
      due_date: dueDate || undefined,
      due_time: dueTime || undefined,
      recurrence,
      reminder_lead: reminderLead,
    });
  }, [title, priority, category, dueDate, dueTime, recurrence, reminderLead, onSave, task.title]);

  return (
    <div className="p-2 rounded-lg flex flex-col gap-2" style={{ background: 'color-mix(in srgb, var(--accent) 5%, transparent)', border: '1px solid color-mix(in srgb, var(--accent) 15%, transparent)' }}>
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        className="w-full px-2 py-1 rounded-md text-[11px] outline-none"
        style={QUICK_INPUT_STYLE}
      />
      <div className="flex items-center gap-1.5">
        <select value={priority} onChange={(e) => setPriority(e.target.value as TodayTaskUI['priority'])} className="flex-1 min-w-0 px-1.5 py-1 rounded-md text-[10px] outline-none cursor-pointer" style={QUICK_INPUT_STYLE}>
          {PRIORITY_OPTIONS.map((p) => <option key={p} value={p}>{tt(`tasks.priority_${p}`, p)}</option>)}
        </select>
        <input list="edit-categories" value={category} onChange={(e) => setCategory(e.target.value)} className="flex-1 min-w-0 px-1.5 py-1 rounded-md text-[10px] outline-none" style={QUICK_INPUT_STYLE} />
        <datalist id="edit-categories">{CATEGORY_OPTIONS.map((c) => <option key={c} value={c} />)}</datalist>
      </div>
      <div className="flex items-center gap-1.5">
        <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="flex-1 min-w-0 px-1.5 py-1 rounded-md text-[10px] outline-none cursor-pointer" style={QUICK_INPUT_STYLE} />
        <input type="time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} className="flex-1 min-w-0 px-1.5 py-1 rounded-md text-[10px] outline-none cursor-pointer" style={QUICK_INPUT_STYLE} />
      </div>
      <div className="flex items-center gap-1.5">
        <select value={recurrence} onChange={(e) => setRecurrence(e.target.value as typeof RECURRENCE_OPTIONS[number])} className="flex-1 min-w-0 px-1.5 py-1 rounded-md text-[10px] outline-none cursor-pointer" style={QUICK_INPUT_STYLE}>
          {RECURRENCE_OPTIONS.map((r) => <option key={r} value={r}>{tt(`tasks.recurrence_${r}`, r)}</option>)}
        </select>
        <select value={reminderLead} onChange={(e) => setReminderLead(Number(e.target.value))} className="flex-1 min-w-0 px-1.5 py-1 rounded-md text-[10px] outline-none cursor-pointer" style={QUICK_INPUT_STYLE}>
          {REMINDER_OPTIONS.map((r) => <option key={r.value} value={r.value}>{tt(r.key, r.label)}</option>)}
        </select>
      </div>
      <div className="flex items-center gap-1.5">
        <button onClick={save} className="px-3 py-1 rounded-md text-[11px] font-semibold border-none cursor-pointer transition" style={{ background: 'var(--accent)', color: 'white' }}>
          {tt('tasks.save', 'Save')}
        </button>
        <button onClick={onCancel} className="px-2.5 py-1 rounded-md text-[11px] font-medium border-none cursor-pointer bg-transparent text-[var(--text-secondary)] opacity-50 hover:opacity-90 transition">
          {tt('tasks.cancel', 'Cancel')}
        </button>
      </div>
    </div>
  );
}

// ── Session Item ──────────────────────────────────────────────────────────────


export { DEFAULT_WIDTH };
