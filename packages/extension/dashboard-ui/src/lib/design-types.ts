// ─── Creative Studio asset taxonomy (single source of truth) ─────────────────
//
// The rooms in the Studio's sidebar, and the groups the Library sorts by. Both
// come from here, so there is one list to maintain, never two to keep in sync.
// 'icon' and 'logo' are Library types only: their tabs went on 26 Dec 2026 (GIMP
// makes both now), and what people made in them is still there to find.

export type ViewId =
  | 'model' | 'gimp'
  | 'image' | 'video' | 'voice' | 'brandkit';

/** Everything the Library sorts by: the rooms, and the two that no longer have one. */
export type DesignTypeId = ViewId | 'icon' | 'logo';

export interface DesignTypeItem { id: DesignTypeId; label: string; badge?: string }
export interface DesignGroup { labelKey: string; label: string; accent: string; items: DesignTypeItem[] }

// The groups (his call, 3 Nov 2026): Open Canvas · Brand & Web · 2D · 3D. No
// "Game Dev" — a 3D model is as much for a product shot or a 3D print as for a
// game; rooms that really are game-specific say so in their own description.
//
// ONLY rooms that work are listed. The SOON placeholders are gone: thirteen
// greyed-out promises read as things we had not done. A room is added here the
// day its pipeline is real, and a group with no live room is not shown at all,
// so 2D and 3D appear with their first room. Planned rooms: see
// Decisions/plans/2026-10-28-design-studio-3d-headless.md (decision 6).
//
// Accents: Open Canvas blue, Brand & Web purple (as Web / App was), 2D and 3D
// the orange Game Dev had.
/** Every group, empty or not — the Library always shows all four (his call,
 *  3 Nov 2026), so where a thing will live is visible before it exists. */
export const ALL_DESIGN_GROUPS: DesignGroup[] = [
  { labelKey: 'dash.studio.group.open_canvas', label: 'Open Canvas', accent: '#6aa9ff', items: [
    { id: 'video', label: 'Video' },
    { id: 'voice', label: 'Voiceover' },
    { id: 'image', label: 'Image' },
  ] },
  { labelKey: 'dash.studio.group.brand_web', label: 'Brand & Web', accent: 'var(--accent)', items: [
    { id: 'icon', label: 'Icon' },
    { id: 'logo', label: 'Logo' },
  ] },
  { labelKey: 'dash.studio.group.2d', label: '2D', accent: '#f0a24b', items: [
    { id: 'gimp', label: 'GIMP' },
  ] },
  { labelKey: 'dash.studio.group.3d', label: '3D', accent: '#f0a24b', items: [
    { id: 'model', label: 'Blender' },
  ] },
];

/** The Studio's sidebar: the rooms, without the Library-only types. */
export const DESIGN_GROUPS = ALL_DESIGN_GROUPS
  .map((g) => ({ ...g, items: g.items.filter((i): i is DesignTypeItem & { id: ViewId } => i.id !== 'icon' && i.id !== 'logo') }))
  .filter((g) => g.items.length > 0);

/** The lanes that generate on the user's Qwen or MiniMax key. With neither they
 *  are greyed out. GIMP, Blender and Brand Kit need no key. */
export const KEY_VIEWS: readonly ViewId[] = ['video', 'voice', 'image'];

// Flat id → { label, group } lookup, built once from the groups above.
const TYPE_INDEX: Record<string, { label: string; group: string }> = (() => {
  const idx: Record<string, { label: string; group: string }> = {
    // Made by Ava's tools before their room is in the sidebar — still sorted
    // into the group they belong to. 3D models come from design_build_model.
    // An animation that stands on its own (a walk for any character) is made
    // with a model, in the Blender room, and found under 3D.
    animation: { label: 'Animations', group: '3D' },
  };
  for (const g of ALL_DESIGN_GROUPS) for (const it of g.items) idx[it.id] = { label: it.label, group: g.label };
  return idx;
})();

/** Group label + display label for a design type id, or null if it isn't a
 *  gallery type (e.g. 'brandkit', or an unknown/legacy value). */
export function designTypeMeta(id?: string | null): { label: string; group: string } | null {
  return id ? (TYPE_INDEX[id] ?? null) : null;
}

/** Map a coarse creative kind (image/video/voice/music) to the Open-Canvas type
 *  id used when an asset has no fine-grained designType (legacy / workspace
 *  files). Everything that isn't clearly video or audio is treated as an image. */
export function coarseKindToType(kind?: string | null): ViewId {
  const k = (kind ?? '').toLowerCase();
  if (k === 'video') return 'video';
  if (k === 'voice' || k === 'music' || k === 'audio' || k === 'sfx') return 'voice';
  return 'image';
}
