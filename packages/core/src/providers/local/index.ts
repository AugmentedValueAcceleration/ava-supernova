/* ── Local models (plan Decisions/plans/2026-12-08-local-models.md) ──────────
 *
 * Part 1: know each model. Ava used to register every local model with the same
 * guesses: 32,000 context, 4,096 output, tools on, vision off. A local server
 * can say what each model really is, so ask it:
 *
 *   Ollama     POST /api/show → `capabilities` (completion, tools, vision,
 *              thinking, embedding) and model_info["<arch>.context_length"],
 *              the model's own maximum. Read live from Ollama 0.40.21 on
 *              8 Dec 2026: qwen3:0.6b → tools + thinking, 40,960;
 *              gemma3:1b → completion only, 32,768; gemma3:4b → vision, 131,072.
 *   LM Studio  GET /api/v1/models → each model's `max_context_length`, the
 *              context it is loaded with (`loaded_instances[].config.
 *              context_length`), and `capabilities.vision` /
 *              `trained_for_tool_use` / `reasoning`. From LM Studio's REST
 *              docs (lmstudio.ai/docs/developer/rest/list), confirmed against
 *              the running app on 8 Dec 2026 (qwen/qwen3-0.6b: 32,768, tools,
 *              reasoning; /v1/models ids are the same as the keys).
 *   vLLM       GET /v1/models carries `max_model_len` on each entry.
 *   Anything   GET /v1/models for the names; abilities unknown, so the
 *   else       previous defaults stand until the user sets them.
 *
 * What was learned is kept in ~/.ava/local-models.json, so every Ava app
 * (extension, IDE, CLI) builds the same model from it without asking the
 * server again on every start, and a model still registers when its server
 * is not running yet.
 */

import { readFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { AVA_HOME } from '../../core/constants.js';
import type { ModelDefinition } from '../../core/types.js';

export type LocalServerKind = 'ollama' | 'lmstudio' | 'standard';

export interface LocalModelInfo {
  id: string;
  /** The model's own maximum context in tokens. */
  contextLength?: number;
  /** Where contextLength came from. A user's number is never overwritten by a probe that knows nothing. */
  contextSource?: 'server' | 'user';
  /** LM Studio: the window the model is loaded with right now, which can be far below its maximum. */
  loadedContext?: number;
  /** Undefined = the server did not say. */
  tools?: boolean;
  vision?: boolean;
  thinking?: boolean;
  /** False for embedding-only models: they cannot chat, so they are not offered. */
  chat?: boolean;
}

export interface LocalServerInfo {
  baseUrl: string;
  kind: LocalServerKind;
  models: LocalModelInfo[];
  probedAt: number;
}

/** Used only when nothing better is known. The same values Ava always used. */
export const LOCAL_DEFAULT_CONTEXT = 32_000;

const trimSlash = (u: string) => u.trim().replace(/\/+$/, '');
/** http://host:11434/v1 → http://host:11434 (Ollama's own API lives at the root). */
export const serverRoot = (baseUrl: string) => trimSlash(baseUrl).replace(/\/v1$/i, '');
const key = (baseUrl: string) => trimSlash(baseUrl).toLowerCase();

async function getJson(url: string, init: RequestInit = {}, timeoutMs = 5000): Promise<unknown | null> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const positive = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined);

/** Ollama's /api/show for one model, reduced to what Ava uses. */
async function ollamaModel(root: string, id: string, headers: Record<string, string>): Promise<LocalModelInfo> {
  const show = (await getJson(`${root}/api/show`, { method: 'POST', headers, body: JSON.stringify({ model: id }) }, 10_000)) as
    | { capabilities?: unknown; model_info?: Record<string, unknown> }
    | null;
  if (!show) return { id };
  const caps = Array.isArray(show.capabilities) ? show.capabilities.filter((c): c is string => typeof c === 'string') : null;
  const info = show.model_info ?? {};
  const arch = typeof info['general.architecture'] === 'string' ? (info['general.architecture'] as string) : '';
  const contextLength = positive(arch ? info[`${arch}.context_length`] : undefined);
  return {
    id,
    ...(contextLength ? { contextLength, contextSource: 'server' as const } : {}),
    ...(caps
      ? { tools: caps.includes('tools'), vision: caps.includes('vision'), thinking: caps.includes('thinking'), chat: caps.includes('completion') }
      : {}),
  };
}

/**
 * Ask a local (or remote, standard-API-format) server what it serves and what
 * each model can do. Throws when the server cannot be reached at all, so the
 * caller can say so; any detail it cannot learn is left undefined.
 */
export async function probeLocalServer(baseUrl: string, apiKey?: string): Promise<LocalServerInfo> {
  const base = trimSlash(baseUrl);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch(`${base}/models`, { headers, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Could not list models (HTTP ${res.status}) from ${base}/models`);
  const listed = ((await res.json()) as { data?: Array<Record<string, unknown>> })?.data ?? [];
  const entries = new Map<string, Record<string, unknown>>();
  for (const e of listed) if (typeof e?.id === 'string' && e.id.trim()) entries.set(e.id, e);
  const ids = [...entries.keys()].sort((a, b) => a.localeCompare(b));

  const root = serverRoot(base);
  const version = (await getJson(`${root}/api/version`, { headers }, 3000)) as { version?: unknown } | null;
  if (typeof version?.version === 'string') {
    const models = await Promise.all(ids.map((id) => ollamaModel(root, id, headers)));
    return { baseUrl: base, kind: 'ollama', models, probedAt: Date.now() };
  }

  const lms = (await getJson(`${root}/api/v1/models`, { headers }, 4000)) as { models?: Array<Record<string, unknown>> } | null;
  if (Array.isArray(lms?.models)) {
    const byKey = new Map<string, Record<string, unknown>>();
    for (const m of lms.models) {
      if (typeof m?.key === 'string') byKey.set(m.key, m);
      for (const inst of Array.isArray(m?.loaded_instances) ? (m.loaded_instances as Array<{ id?: unknown }>) : []) {
        if (typeof inst?.id === 'string') byKey.set(inst.id, m);
      }
    }
    const models = ids.map((id): LocalModelInfo => {
      const m = byKey.get(id);
      if (!m) return { id };
      const caps = (m.capabilities ?? null) as { vision?: unknown; trained_for_tool_use?: unknown; reasoning?: unknown } | null;
      const contextLength = positive(m.max_context_length);
      const loaded = (Array.isArray(m.loaded_instances) ? (m.loaded_instances as Array<{ config?: { context_length?: unknown } }>) : [])
        .map((i) => positive(i?.config?.context_length))
        .find((n) => n);
      return {
        id,
        ...(contextLength ? { contextLength, contextSource: 'server' as const } : {}),
        ...(loaded ? { loadedContext: loaded } : {}),
        ...(caps
          ? { tools: caps.trained_for_tool_use === true, vision: caps.vision === true, thinking: !!caps.reasoning }
          : {}),
        chat: m.type === 'llm',
      };
    });
    return { baseUrl: base, kind: 'lmstudio', models, probedAt: Date.now() };
  }

  // vLLM puts the served window on each /models entry.
  const models = ids.map((id): LocalModelInfo => {
    const contextLength = positive(entries.get(id)?.max_model_len);
    return contextLength ? { id, contextLength, contextSource: 'server' } : { id };
  });
  return { baseUrl: base, kind: 'standard', models, probedAt: Date.now() };
}

// ── What was learned, kept in ~/.ava ───────────────────────────────────────

interface CacheFile { version: 1; servers: Record<string, LocalServerInfo> }

export const localModelsFile = () => process.env.AVA_LOCAL_MODELS_FILE || join(AVA_HOME, 'local-models.json');

function readCacheSync(): CacheFile {
  try {
    const p = JSON.parse(readFileSync(localModelsFile(), 'utf-8')) as Partial<CacheFile>;
    return { version: 1, servers: p?.servers && typeof p.servers === 'object' ? p.servers : {} };
  } catch {
    return { version: 1, servers: {} };
  }
}

async function writeCache(cache: CacheFile): Promise<void> {
  const file = localModelsFile();
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(cache, null, 2), 'utf-8');
  await rename(tmp, file);
}

/** What is known about a server's models, or undefined if it was never probed. */
export function readLocalServerInfo(baseUrl: string): LocalServerInfo | undefined {
  return readCacheSync().servers[key(baseUrl)];
}

/**
 * Keep a probe's result. A context length the user typed is kept when the
 * server still cannot report one; a server's own number replaces it.
 */
export async function saveLocalServerInfo(info: LocalServerInfo): Promise<LocalServerInfo> {
  let raw: string | null = null;
  try { raw = await readFile(localModelsFile(), 'utf-8'); } catch { /* first save */ }
  const cache: CacheFile = raw ? (() => { try { const p = JSON.parse(raw) as CacheFile; return { version: 1, servers: p.servers ?? {} }; } catch { return { version: 1, servers: {} }; } })() : { version: 1, servers: {} };
  const before = cache.servers[key(info.baseUrl)];
  const merged: LocalServerInfo = {
    ...info,
    models: info.models.map((m) => {
      if (m.contextLength) return m;
      const old = before?.models.find((o) => o.id === m.id);
      return old?.contextSource === 'user' && old.contextLength ? { ...m, contextLength: old.contextLength, contextSource: 'user' } : m;
    }),
  };
  cache.servers[key(info.baseUrl)] = merged;
  await writeCache(cache);
  return merged;
}

/** The user's own context length for a model whose server cannot report one. */
export async function setLocalModelContext(baseUrl: string, id: string, contextLength: number | null): Promise<void> {
  const cache = readCacheSync();
  const k = key(baseUrl);
  const server = cache.servers[k] ?? { baseUrl: trimSlash(baseUrl), kind: 'standard' as const, models: [], probedAt: 0 };
  const rest = server.models.filter((m) => m.id !== id);
  const old = server.models.find((m) => m.id === id) ?? { id };
  const n = contextLength && contextLength > 0 ? Math.floor(contextLength) : undefined;
  const next: LocalModelInfo = n ? { ...old, contextLength: n, contextSource: 'user' } : { ...old, contextLength: undefined, contextSource: undefined };
  cache.servers[k] = { ...server, models: [...rest, next] };
  await writeCache(cache);
}

/**
 * Build the picker's models for a local server from what is known about them.
 * The same function in every app, so a model is the same model everywhere.
 */
export function localModelDefinitions(baseUrl: string, ids: string[], label?: string): ModelDefinition[] {
  const known = readLocalServerInfo(baseUrl);
  const single = label && ids.length === 1 ? label : undefined;
  return ids.map((id) => localModelDefinition(id, known?.models.find((m) => m.id === id), single));
}

/** The name a person reads: LM Studio's `qwen/qwen3-0.6b` is `qwen3-0.6b`
 *  (the part before the slash is who published it; the picker already says Local). */
export function localModelName(id: string): string {
  return id.split('/').filter(Boolean).pop() || id;
}

export function localModelDefinition(id: string, info?: LocalModelInfo, label?: string): ModelDefinition {
  const contextWindow = info?.contextLength ?? LOCAL_DEFAULT_CONTEXT;
  return {
    id,
    name: label ?? localModelName(id),
    provider: 'generic',
    contextWindow,
    // A quarter of the window, at least 4,096 (or half a tiny window) and at
    // most 16,384: room to answer without squeezing out the conversation.
    // Profiles can cap it lower (part 5).
    maxOutputTokens: Math.min(16_384, Math.max(Math.min(4_096, Math.floor(contextWindow / 2)), Math.floor(contextWindow / 4))),
    // Unknown stays as it always was: tools assumed, vision not.
    supportsToolCalls: info?.tools ?? true,
    supportsVision: info?.vision ?? false,
    supportsThinking: info?.thinking ?? false,
    supportsStreaming: true,
    temperature: { min: 0, max: 2 },
  };
}
