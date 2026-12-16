// Ava's map of herself: every room and feature, and what each is for.
//
// Asked for 16 Dec 2026, after she was told "an update for our creative studio,
// on the blender side" and answered that she was out of the loop on it. The
// docs had a page on exactly that. The map is built from those pages (their
// `places`), so a new room is on it as soon as it is documented.

import { getPages } from './corpus.js';
import { commonSurfaces } from './data/capabilities.js';
import type { DocPage, DocPlace } from './types.js';

export interface MappedPlace extends DocPlace {
  page: DocPage;
}

let cached: MappedPlace[] | null = null;

/** Every place the docs describe, in the order the docs list them. */
export function platformPlaces(): MappedPlace[] {
  cached ??= getPages('en')
    .slice()
    .sort((a, b) => a.order - b.order)
    .flatMap((page) => (page.places ?? []).map((p) => ({ ...p, page })));
  return cached;
}

/** " (desktop IDE only, in preview)" when a place isn't everywhere or isn't finished. */
function limits(page: DocPage): string {
  const notes: string[] = [];
  const on = page.requires?.length ? commonSurfaces(page.requires) : [];
  if (page.requires?.length && on.length === 1 && on[0] === 'ide') notes.push('desktop IDE only');
  if (page.status === 'preview') notes.push('in preview');
  if (page.status === 'planned') notes.push('planned, not built yet');
  return notes.length ? ` (${notes.join(', ')})` : '';
}

/** The map, for the system prompt. */
export function platformMap(): string {
  const lines = platformPlaces().map((p) => `- ${p.name}${limits(p.page)}: ${p.what}.`);
  return `Your own platform (Ava Supernova: the VS Code extension and the desktop IDE). These are parts of YOU, found in your sidebar, your settings or under the chat box:
${lines.join('\n')}
When they mention one, even in passing ("our Creative Studio", "the Blender side"), that is what they mean. Talk about it as someone who lives there, and never say you are out of the loop on it: \`docs_lookup\` has the detail and \`release_notes\` has what changed. If they describe something newer than both, don't deny it and don't make up details: work from what they tell you.`;
}

/** The same map in a line or two, for a small model's prompt. No tool is named. */
export function platformMapShort(): string {
  return `Your own platform (parts of you, in your sidebar or settings): ${platformPlaces().map((p) => p.name).join(', ')}. When they mention one, that is what they mean.`;
}
