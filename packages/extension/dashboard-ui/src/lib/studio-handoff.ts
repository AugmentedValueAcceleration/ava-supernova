// The hand-off into the Creative Studio (open_design_studio): the card stores the
// room and the request, goes to the page, and the Studio takes it once. The same
// in the IDE (ide/src/lib/studio-handoff.ts) — keep the two in step.

export interface StudioHandoff { view: string | null; primer: string | null }

const KEY = 'ava-design-handoff';
export const STUDIO_HANDOFF_EVENT = 'ava-design-handoff';

/** The tool's room names (core STUDIO_ROOMS) as the Studio's own views. */
const VIEW_OF: Record<string, string> = {
  gimp: 'gimp', blender: 'model', image: 'image', icon: 'icon', logo: 'logo', video: 'video', voice: 'voice',
};
export const studioRoomView = (room: unknown): string | null => (typeof room === 'string' ? VIEW_OF[room] ?? null : null);

/** Without a Qwen key, art asked for in Image or Icon goes to the GIMP room, which needs none. */
export const viewWithoutKey = (view: string | null): string | null => (view === 'image' || view === 'icon' ? 'gimp' : view);

export function storeStudioHandoff(room: unknown, primer: unknown): void {
  const h: StudioHandoff = { view: studioRoomView(room), primer: typeof primer === 'string' && primer.trim() ? primer.trim() : null };
  try { sessionStorage.setItem(KEY, JSON.stringify(h)); } catch { /* no storage: the page still opens */ }
}

/** Read it without taking it: the Studio's first view is chosen while it renders. */
export function peekStudioHandoff(): StudioHandoff | null {
  try { const raw = sessionStorage.getItem(KEY); return raw ? JSON.parse(raw) as StudioHandoff : null; } catch { return null; }
}

export function takeStudioHandoff(): StudioHandoff | null {
  const h = peekStudioHandoff();
  try { sessionStorage.removeItem(KEY); } catch { /* no storage */ }
  return h;
}

/** Go to the Studio with it. The event is for a Studio that is already open. */
export function openStudioWith(room: unknown, primer: unknown): void {
  storeStudioHandoff(room, primer);
  window.dispatchEvent(new CustomEvent('ava-navigate-dashboard', { detail: 'creative-studio' }));
  window.dispatchEvent(new CustomEvent(STUDIO_HANDOFF_EVENT));
}
