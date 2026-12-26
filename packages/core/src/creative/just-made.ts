/**
 * What Ava has just made on the Open Canvas (26 Dec 2026).
 *
 * A picture, clip or voiceover is saved to the Library by the app a moment
 * AFTER the tool that made it has answered: a clip has to download first. So
 * "put it in my pack" straight afterwards could find nothing, or worse, find
 * the take before it under the same name. The makers note when they started,
 * and filing waits for a piece at least that new.
 */

export type CanvasKind = 'image' | 'video' | 'voice';

export interface Made { kind: CanvasKind; name?: string; since: number; at: number }

const made = new Map<CanvasKind, Made>();

export function noteMade(kind: CanvasKind, name: string | undefined, since: number): void {
  made.set(kind, { kind, name, since, at: Date.now() });
}

/** The last piece of this kind made here, or undefined when none has been. */
export function lastMade(kind: CanvasKind): Made | undefined {
  return made.get(kind);
}

/** Everything made here, newest first. */
export function allMade(): Made[] {
  return [...made.values()].sort((a, b) => b.at - a.at);
}

export function forgetMade(): void { made.clear(); }
