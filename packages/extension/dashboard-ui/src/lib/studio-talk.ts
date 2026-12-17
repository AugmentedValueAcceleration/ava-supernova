/**
 * The Creative Studio's Talk switch (17 Dec 2026): on, Ava talks it through and
 * puts briefs on the card, and makes or changes nothing. Its own setting, so
 * flipping it here never moves the main chat's.
 */
const KEY = 'ava-dashboard-design-talk';

export function studioTalkOn(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function setStudioTalk(on: boolean): void {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* quota / disabled */ }
}
