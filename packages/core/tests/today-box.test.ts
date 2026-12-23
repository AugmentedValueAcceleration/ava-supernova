// The Command Centre's task box. Three new tasks without dates once showed as
// "Enjoy the clear board!" — the box must never say that while work is waiting.

import { describe, it, expect } from 'vitest';
import { todayBox, TODAY_BOX_SIZE, type BoxTask } from '../src/tasks/today-box.js';

const TODAY = '2026-12-23';
const task = (id: string, over: Partial<BoxTask> = {}) => ({ id, status: 'todo', priority: 'medium', ...over });
const ids = (l: Array<{ id: string }>) => l.map((t) => t.id);

describe("today's tasks box", () => {
  it('shows open tasks that have no date', () => {
    const box = todayBox([task('a'), task('b', { priority: 'high' }), task('c')], TODAY);
    expect(box.today).toEqual([]);
    expect(ids(box.undated)).toEqual(['b', 'a', 'c']);
    expect(box.clear).toBe(false);
  });

  it('puts overdue first, then due today and started, then undated', () => {
    const box = todayBox([
      task('undated', { priority: 'urgent' }),
      task('today', { due_date: TODAY }),
      task('started', { status: 'in-progress', priority: 'low' }),
      task('late', { due_date: '2026-12-20', priority: 'low' }),
    ], TODAY);
    expect(ids(box.today)).toEqual(['late', 'today', 'started']);
    expect(ids(box.undated)).toEqual(['undated']);
  });

  it('never lets undated tasks push out today\'s, or grow the box', () => {
    const due = Array.from({ length: 5 }, (_, i) => task(`d${i}`, { due_date: TODAY }));
    const loose = Array.from({ length: 5 }, (_, i) => task(`u${i}`, { priority: 'urgent' }));
    const box = todayBox([...loose, ...due], TODAY);
    expect(box.today).toHaveLength(5);
    expect(box.undated).toHaveLength(TODAY_BOX_SIZE - 5);
    expect(todayBox([...loose, ...due, ...due], TODAY).undated).toEqual([]);
  });

  it('leaves later tasks out, but does not call the board clear', () => {
    const box = todayBox([task('later', { due_date: '2026-12-30' })], TODAY);
    expect([...box.today, ...box.undated]).toEqual([]);
    expect(box.clear).toBe(false);
  });

  it('is clear only when nothing is waiting', () => {
    expect(todayBox([], TODAY).clear).toBe(true);
    expect(todayBox([task('x', { status: 'done' }), task('y', { status: 'archived' })], TODAY)).toEqual({ today: [], undated: [], clear: true });
  });
});
