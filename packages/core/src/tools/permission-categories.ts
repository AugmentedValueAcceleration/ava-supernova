// The permission categories, their presets, and what a saved set of choices
// means. Plain data and pure functions with no Node imports, so the Settings
// page in both apps and the registry read the SAME answer. Each page used to
// work it out for itself, and showed "Auto" for any category never touched —
// including Database, which always asks (20 Dec 2026).
import type { CategoryPermission, PermissionMode, ToolCategory } from './types.js';

export type PresetMode = Exclude<PermissionMode, 'custom'>;
export type SavedCategoryPermissions = Partial<Record<ToolCategory, CategoryPermission>>;

/** Every category, in the order Settings lists them. */
export const ALL_CATEGORIES: ToolCategory[] = [
  'file_ops', 'shell', 'git', 'web',
  'media', 'blender', 'design',
  'database', 'system', 'documents', 'memory', 'learning',
];

/**
 * What each Settings row covers. Literal tool words, not prose, so they are
 * not translated.
 */
export const CATEGORY_TOOL_HINTS: Record<ToolCategory, string> = {
  file_ops: 'read, write, edit, glob, grep',
  shell: 'bash, test_run, test_generate',
  git: 'status, diff, commit, PR, rollback',
  web: 'search, http_request, browser',
  media: 'generate_image, generate_video, generate_voice, remove_background',
  blender: 'build_model, stand_in, get_skeleton, live steps',
  design: 'GIMP, logo, icon, brand_kit, fonts, save',
  database: 'database_query',
  system: 'connections, curator, audit_dependencies',
  documents: 'docs, reports, posts, plans, tasks',
  memory: 'save, recall, update, delete',
  learning: 'create, teach, progress',
};

export const PRESET_CATEGORY_DEFAULTS: Record<PresetMode, Record<ToolCategory, CategoryPermission>> = {
  // Strict asks every time before it writes. These three said 'first_time'
  // until 20 Dec 2026, when first_time did not work and so asked every time
  // anyway; now that it remembers, Strict says what it always did.
  strict: {
    file_ops: 'always_ask',
    shell: 'always_ask',
    git: 'always_ask',
    web: 'always_ask',
    media: 'always_ask',
    blender: 'always_ask',
    design: 'always_ask',
    database: 'always_ask',
    system: 'always_ask',
    documents: 'always_ask',
    memory: 'auto',
    learning: 'auto',
  },
  balanced: {
    file_ops: 'auto',
    shell: 'always_ask',
    git: 'first_time',
    web: 'first_time',
    media: 'auto',
    // It runs scripts, live ones in the person's own open Blender.
    blender: 'first_time',
    design: 'auto',
    database: 'always_ask',
    system: 'always_ask',
    documents: 'auto',
    memory: 'auto',
    learning: 'auto',
  },
  autonomous: {
    file_ops: 'auto',
    shell: 'auto',
    git: 'auto',
    web: 'auto',
    media: 'auto',
    blender: 'auto',
    design: 'auto',
    database: 'auto',
    system: 'auto',
    documents: 'auto',
    memory: 'auto',
    learning: 'auto',
  },
};

const LEVELS: readonly string[] = ['auto', 'first_time', 'always_ask'];

/**
 * A saved set, made safe to use: unknown names and levels dropped, and Media's
 * choice carried to Blender and Design when it was saved before those were
 * categories of their own (20 Dec 2026).
 */
export function normalizeCategoryPermissions(saved: Record<string, unknown> | null | undefined): SavedCategoryPermissions {
  const out: SavedCategoryPermissions = {};
  for (const cat of ALL_CATEGORIES) {
    const v = saved?.[cat];
    if (typeof v === 'string' && LEVELS.includes(v)) out[cat] = v as CategoryPermission;
  }
  if (out.media && !out.blender && !out.design) {
    out.blender = out.media;
    out.design = out.media;
  }
  return out;
}

const presetOf = (mode: string | undefined): PresetMode =>
  mode === 'balanced' || mode === 'autonomous' ? mode : 'strict';

/** What every category really does: the person's own choice, else the mode's. */
export function effectiveCategoryPermissions(
  mode: string | undefined,
  saved: Record<string, unknown> | null | undefined,
): Record<ToolCategory, CategoryPermission> {
  return { ...PRESET_CATEGORY_DEFAULTS[presetOf(mode)], ...normalizeCategoryPermissions(saved) };
}

/** The mode to show as chosen: the one all the categories match, else 'custom'. */
export function shownPermissionMode(
  mode: string | undefined,
  saved: Record<string, unknown> | null | undefined,
): PermissionMode {
  const now = effectiveCategoryPermissions(mode, saved);
  const matches = (p: PresetMode) => ALL_CATEGORIES.every((c) => now[c] === PRESET_CATEGORY_DEFAULTS[p][c]);
  const own = presetOf(mode);
  if (matches(own)) return own;
  return (['strict', 'balanced', 'autonomous'] as const).find(matches) ?? 'custom';
}

/** The saved set after one change. Media alone never moves Blender or Design. */
export function withCategoryPermission(
  mode: string | undefined,
  saved: Record<string, unknown> | null | undefined,
  category: string,
  permission: string,
): SavedCategoryPermissions {
  const next = normalizeCategoryPermissions(saved);
  if (!(ALL_CATEGORIES as string[]).includes(category) || !LEVELS.includes(permission)) return next;
  if (category === 'media') {
    const now = effectiveCategoryPermissions(mode, saved);
    next.blender ??= now.blender;
    next.design ??= now.design;
  }
  next[category as ToolCategory] = permission as CategoryPermission;
  return next;
}
