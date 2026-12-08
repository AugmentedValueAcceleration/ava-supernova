/* ── Model profiles (plan 2026-12-07) ──────────────────────────────────────
 * A profile is a named set of per-model settings: a temperature and a
 * max-output-tokens cap for each single model, and one setting per fleet.
 * One profile is active, or none ("model defaults" = Ava's behaviour before
 * profiles existed).
 *
 * Stored in ~/.ava/model-profiles.json, read by core, so the extension and
 * the IDE share it with no sync. Read at call time (mtime-cached), so a
 * change applies from the next message with no restart.
 *
 * Applied in BaseProvider, to requests marked `profile` (user-facing calls
 * only), against the model that actually answers, so a failover backup gets
 * its own range and ceiling. Rules:
 *  - temperature: sent only when set, clamped into the model's documented
 *    range; never sent to a model whose temperature is fixed, ignored or
 *    rejected (ModelDefinition.temperature).
 *  - max tokens: a CAP, never a raise. Below the model's ceiling and the
 *    room the agent computed; on a thinking model never under
 *    THINKING_FLOOR, because reasoning counts against the cap and a small
 *    one returns an empty answer.
 * ────────────────────────────────────────────────────────────────────────── */

import { readFileSync, statSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AVA_HOME } from '../core/constants.js';
import type { ModelDefinition } from '../core/types.js';
import type { ChatCompletionRequest } from '../providers/types.js';

export interface ModelSetting {
  temperature?: number;
  maxTokens?: number;
}

export interface ModelProfile {
  id: string;
  name: string;
  /** Keyed by `provider:modelId`, as the model pickers name models. */
  models: Record<string, ModelSetting>;
  /** Keyed by fleet id ('auto' = Maestro, 'supernova', 'aurora', …). */
  fleets: Record<string, ModelSetting>;
  createdAt: number;
  updatedAt: number;
}

interface ProfileFile { version: 1; activeId: string | null; profiles: ModelProfile[] }

/** Reasoning counts against the cap on thinking models; below this they can return nothing. */
export const THINKING_FLOOR = 8_192;
const MAX_NAME = 60;

export const modelProfilesFile = () => process.env.AVA_MODEL_PROFILES_FILE || join(AVA_HOME, 'model-profiles.json');

const EMPTY = (): ProfileFile => ({ version: 1, activeId: null, profiles: [] });

function parse(raw: string): ProfileFile {
  const p = JSON.parse(raw) as Partial<ProfileFile>;
  return {
    version: 1,
    activeId: typeof p.activeId === 'string' ? p.activeId : null,
    profiles: Array.isArray(p.profiles) ? p.profiles.map(cleanProfile).filter((x): x is ModelProfile => !!x) : [],
  };
}

function cleanSetting(s: unknown): ModelSetting | null {
  if (!s || typeof s !== 'object') return null;
  const { temperature, maxTokens } = s as ModelSetting;
  const out: ModelSetting = {};
  if (typeof temperature === 'number' && Number.isFinite(temperature)) out.temperature = Math.min(2, Math.max(0, temperature));
  if (typeof maxTokens === 'number' && Number.isFinite(maxTokens) && maxTokens >= 1) out.maxTokens = Math.floor(maxTokens);
  return out.temperature === undefined && out.maxTokens === undefined ? null : out;
}

function cleanMap(m: unknown): Record<string, ModelSetting> {
  const out: Record<string, ModelSetting> = {};
  if (!m || typeof m !== 'object') return out;
  for (const [k, v] of Object.entries(m)) { const s = cleanSetting(v); if (s) out[k] = s; }
  return out;
}

function cleanProfile(p: unknown): ModelProfile | null {
  if (!p || typeof p !== 'object') return null;
  const r = p as Partial<ModelProfile>;
  if (typeof r.id !== 'string' || !r.id) return null;
  return {
    id: r.id,
    name: String(r.name ?? 'Profile').trim().slice(0, MAX_NAME) || 'Profile',
    models: cleanMap(r.models),
    fleets: cleanMap(r.fleets),
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
  };
}

// ── Reading (sync, cached on mtime: this runs on every user-facing call) ────

let cache: { file: string; mtimeMs: number; size: number; store: ProfileFile | null } | null = null;

function readSync(): ProfileFile | null {
  const file = modelProfilesFile();
  let st;
  try { st = statSync(file); } catch { cache = null; return null; }
  if (cache && cache.file === file && cache.mtimeMs === st.mtimeMs && cache.size === st.size) return cache.store;
  let store: ProfileFile | null;
  // A damaged file means "no profile", never a guess.
  try { store = parse(readFileSync(file, 'utf-8')); } catch { store = null; }
  cache = { file, mtimeMs: st.mtimeMs, size: st.size, store };
  return store;
}

/** The active profile, or null for model defaults. */
export function activeModelProfile(): ModelProfile | null {
  const s = readSync();
  return s?.activeId ? s.profiles.find(p => p.id === s.activeId) ?? null : null;
}

// ── Applying ────────────────────────────────────────────────────────────────

/** The value that will actually be sent for this model, or undefined. Exported for the editor's preview. */
export function effectiveTemperature(model: ModelDefinition, wanted: number | undefined): number | undefined {
  const t = model.temperature;
  if (wanted === undefined || !t || 'fixed' in t) return undefined;
  return Math.min(t.max, Math.max(t.min, wanted));
}

/** The cap that will actually be sent: never above the model or the room, never under the thinking floor. */
export function effectiveMaxTokens(model: ModelDefinition, wanted: number | undefined, room: number | undefined): number | undefined {
  const ceiling = Math.min(model.maxOutputTokens, room ?? Infinity);
  if (wanted === undefined) return room === undefined ? undefined : ceiling;
  const floor = model.supportsThinking ? THINKING_FLOOR : 1;
  return Math.min(ceiling, Math.max(floor, wanted));
}

/**
 * The request with the active profile applied, for `model` (the one that
 * will answer). On a user-facing call it also clamps max_tokens to that
 * model's ceiling, profile or not: the agent sized the budget for the model
 * it was given, and a failover backup with a lower ceiling must not be
 * over-asked. Internal calls (unmarked) pass through untouched.
 */
export function applyModelProfile(request: ChatCompletionRequest, model: ModelDefinition | undefined): ChatCompletionRequest {
  if (!model || !request.profile) return request;
  let out = request;
  if (request.max_tokens !== undefined && request.max_tokens > model.maxOutputTokens) {
    out = { ...out, max_tokens: model.maxOutputTokens };
  }
  const profile = activeModelProfile();
  if (!profile) return out;
  const fleet = request.profile.fleet;
  const setting = fleet ? profile.fleets[fleet] : profile.models[`${model.provider}:${model.id}`];
  if (!setting) return out;
  const temperature = effectiveTemperature(model, setting.temperature);
  const max_tokens = setting.maxTokens === undefined ? out.max_tokens : effectiveMaxTokens(model, setting.maxTokens, out.max_tokens);
  return {
    ...out,
    ...(temperature !== undefined && { temperature }),
    ...(max_tokens !== undefined && { max_tokens }),
  };
}

// ── Writing (the editors) ───────────────────────────────────────────────────

async function readStore(): Promise<ProfileFile> {
  let raw: string;
  try { raw = await readFile(modelProfilesFile(), 'utf-8'); } catch { return EMPTY(); }
  return parse(raw);   // a damaged file throws here and is never overwritten
}

async function writeStore(store: ProfileFile): Promise<void> {
  const file = modelProfilesFile();
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify(store, null, 2), 'utf-8');
  await rename(tmp, file);
  cache = null;
}

let queue: Promise<unknown> = Promise.resolve();
function change<T>(fn: (store: ProfileFile) => T): Promise<T> {
  const run = queue.then(async () => {
    const store = await readStore();
    const out = fn(store);
    await writeStore(store);
    return out;
  });
  queue = run.catch(() => {});
  return run;
}

export async function listModelProfiles(): Promise<{ activeId: string | null; profiles: ModelProfile[] }> {
  const s = await readStore();
  return { activeId: s.activeId, profiles: s.profiles };
}

/** Create (no id) or replace (id) a profile. Returns the saved profile. */
export function saveModelProfile(input: { id?: string; name: string; models?: Record<string, ModelSetting>; fleets?: Record<string, ModelSetting> }): Promise<ModelProfile> {
  const name = String(input.name ?? '').trim().slice(0, MAX_NAME);
  if (!name) return Promise.reject(new Error('A profile needs a name.'));
  return change(store => {
    const now = Date.now();
    const existing = input.id ? store.profiles.find(p => p.id === input.id) : undefined;
    if (input.id && !existing) throw new Error('That profile no longer exists.');
    if (store.profiles.some(p => p.id !== input.id && p.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is already a profile called "${name}".`);
    const saved: ModelProfile = {
      id: existing?.id ?? randomUUID(),
      name,
      models: cleanMap(input.models ?? existing?.models),
      fleets: cleanMap(input.fleets ?? existing?.fleets),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    store.profiles = existing ? store.profiles.map(p => (p.id === saved.id ? saved : p)) : [...store.profiles, saved];
    return saved;
  });
}

export function deleteModelProfile(id: string): Promise<void> {
  return change(store => {
    store.profiles = store.profiles.filter(p => p.id !== id);
    if (store.activeId === id) store.activeId = null;
  });
}

/** null = model defaults. */
export function setActiveModelProfile(id: string | null): Promise<void> {
  return change(store => {
    if (id !== null && !store.profiles.some(p => p.id === id)) throw new Error('That profile no longer exists.');
    store.activeId = id;
  });
}
