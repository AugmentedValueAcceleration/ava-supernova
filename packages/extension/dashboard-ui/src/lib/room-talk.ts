import { useCallback, useEffect, useState } from 'react';

/**
 * The Talk switch in the Learning and Health rooms (24 Dec 2026): Talk | Learn
 * and Talk | Plan. On Talk, Ava answers and explains, and no lesson, course or
 * plan is opened, marked, made or changed. Each room has its own setting, and
 * neither moves the main chat's or the Creative Studio's.
 *
 * A button that asks her to do something (Start learning, a lesson in the list,
 * Ask Ava for a plan) turns Talk off first: call setRoomTalk(room, false).
 */
export type TalkRoom = 'learning' | 'health';

const KEY: Record<TalkRoom, string> = { learning: 'ava-dashboard-learning-talk', health: 'ava-dashboard-health-talk' };
const CHANGED = 'ava-room-talk';

export function roomTalkOn(room: TalkRoom): boolean {
  try { return localStorage.getItem(KEY[room]) === '1'; } catch { return false; }
}

export function setRoomTalk(room: TalkRoom, on: boolean): void {
  try { localStorage.setItem(KEY[room], on ? '1' : '0'); } catch { /* quota / disabled */ }
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: { room, on } }));
}

/** The switch as it stands, kept in step wherever it is flipped from. */
export function useRoomTalk(room: TalkRoom | undefined): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => !!room && roomTalkOn(room));
  useEffect(() => {
    setOn(!!room && roomTalkOn(room));
    const onChanged = (e: Event) => {
      const d = (e as CustomEvent<{ room: TalkRoom; on: boolean }>).detail;
      if (d.room === room) setOn(d.on);
    };
    window.addEventListener(CHANGED, onChanged);
    return () => window.removeEventListener(CHANGED, onChanged);
  }, [room]);
  const flip = useCallback((next: boolean) => { if (room) setRoomTalk(room, next); }, [room]);
  return [on, flip];
}
