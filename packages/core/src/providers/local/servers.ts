/* ── Local servers: find them, keep several, test them (plan 2026-12-08-local-models, part 6) ──
 *
 * The list lives in ~/.ava/local-servers.json, so the extension, the IDE and
 * the CLI all see the same servers (his rule: everything about the user
 * follows them between the apps). API keys are NOT in it: they stay in the
 * shared OS keychain, one entry per server.
 *
 * Every app registers ONE provider for all of them (`generic`), which sends
 * each request to the server that serves the model. So a model's key stays
 * `generic:<id>` (model profiles, the picker) however many servers there are.
 */

import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import type { CompletionResponse, ModelDefinition, StreamChunk } from '../../core/types.js';
import type { ChatCompletionRequest, Provider } from '../types.js';
import { AVA_HOME } from '../../core/constants.js';
import { createLocalProvider } from './provider.js';
import { probeLocalServer, readLocalServerInfo, saveLocalServerInfo } from './index.js';

export interface LocalServerEntry {
  baseUrl: string;
  /** The models the user ticked to show in the picker. */
  models: string[];
  /** A name for the model when only one is ticked (the old single-model "display name"). */
  label?: string;
}

interface ServersFile { version: 1; servers: LocalServerEntry[] }

export const localServersFile = () => process.env.AVA_LOCAL_SERVERS_FILE || join(AVA_HOME, 'local-servers.json');

/** Normalised so the same server is never listed twice (`/v1/` = `/v1`). */
export function normaliseBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function clean(list: unknown): LocalServerEntry[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: LocalServerEntry[] = [];
  for (const s of list as Array<Partial<LocalServerEntry>>) {
    if (!s || typeof s.baseUrl !== 'string' || !s.baseUrl.trim()) continue;
    const baseUrl = normaliseBaseUrl(s.baseUrl);
    if (seen.has(baseUrl)) continue;
    seen.add(baseUrl);
    const models = Array.isArray(s.models) ? [...new Set(s.models.filter((m): m is string => typeof m === 'string' && m.trim().length > 0).map((m) => m.trim()))] : [];
    out.push({ baseUrl, models, ...(typeof s.label === 'string' && s.label.trim() ? { label: s.label.trim() } : {}) });
  }
  return out;
}

/** The saved servers, or null when the file has never been written (an app then moves its old settings in). */
export function readLocalServers(): LocalServerEntry[] | null {
  const file = localServersFile();
  if (!existsSync(file)) return null;
  try {
    return clean((JSON.parse(readFileSync(file, 'utf-8')) as Partial<ServersFile>).servers);
  } catch {
    return [];
  }
}

export async function saveLocalServers(servers: LocalServerEntry[]): Promise<LocalServerEntry[]> {
  const list = clean(servers);
  const file = localServersFile();
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify({ version: 1, servers: list } satisfies ServersFile, null, 2), 'utf-8');
  await rename(tmp, file);
  return list;
}

/** The keychain account for a server's API key, by its address, so removing
 *  one server never moves another's key. (Before part 6 there was one entry,
 *  LEGACY_LOCAL_KEY_ACCOUNT; an app copies it to the first server once.) */
export function localServerKeyAccount(baseUrl: string): string {
  return `local.apiKey.${normaliseBaseUrl(baseUrl).replace(/[^a-zA-Z0-9]+/g, '_')}`;
}

/** The single local-server key entry from before part 6. */
export const LEGACY_LOCAL_KEY_ACCOUNT = 'local.apiKey';

// ── Finding servers ──────────────────────────────────────────────────────────

/** The usual ports of local model servers. Only this machine is asked. */
export const LOCAL_SERVER_PORTS: ReadonlyArray<{ port: number; name: string }> = [
  { port: 11434, name: 'Ollama' },
  { port: 1234, name: 'LM Studio' },
  { port: 8080, name: 'llama.cpp / LocalAI' },
  { port: 8000, name: 'vLLM' },
  { port: 1337, name: 'Jan' },
  { port: 5000, name: 'text-generation-webui' },
  { port: 5001, name: 'KoboldCpp' },
  { port: 4891, name: 'GPT4All' },
];

export interface FoundServer { baseUrl: string; name: string; models: string[] }

/**
 * Ask each usual port on this machine for its model list, all at once, each
 * with a short wait. A port nobody answers on costs nothing; a port that
 * answers with something that is not a model list is not a model server.
 */
export async function findLocalServers(timeoutMs = 1500): Promise<FoundServer[]> {
  const found = await Promise.all(LOCAL_SERVER_PORTS.map(async ({ port, name }) => {
    const baseUrl = `http://localhost:${port}/v1`;
    try {
      const res = await fetch(`${baseUrl}/models`, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) return null;
      const body = (await res.json()) as { data?: Array<{ id?: unknown }> };
      if (!Array.isArray(body?.data)) return null;
      const listed = body.data.map((m) => m?.id).filter((id): id is string => typeof id === 'string' && id.length > 0);
      // Only the models that can chat: an embedding model is not one to
      // offer. The server says which (as Detect asks it); one that can't
      // say keeps its whole list.
      const probed = await probeLocalServer(baseUrl).catch(() => null);
      const chat = probed?.models.length ? probed.models.filter((m) => m.chat !== false).map((m) => m.id) : listed;
      return { baseUrl, name, models: chat };
    } catch {
      return null;
    }
  }));
  return found.filter((f): f is FoundServer => f !== null);
}

// ── LM Studio open, but its server off ───────────────────────────────────────

/** Is the LM Studio app running on this machine? Its window can be open
 *  while its model server is off, which looks exactly like "no models". */
export function lmStudioRunning(): Promise<boolean> {
  const [cmd, args]: [string, string[]] =
    process.platform === 'win32' ? ['tasklist', ['/FI', 'IMAGENAME eq LM Studio.exe', '/NH', '/FO', 'CSV']]
    : process.platform === 'darwin' ? ['pgrep', ['-x', 'LM Studio']]
    : ['pgrep', ['-if', 'lm.?studio']];
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 3000, windowsHide: true }, (err, stdout) => {
      if (process.platform === 'win32') resolve(!err && /LM Studio\.exe/i.test(String(stdout)));
      else resolve(!err && String(stdout).trim().length > 0);
    });
  });
}

const isLmStudioPort = (baseUrl: string) => {
  try { return new URL(baseUrl).port === '1234'; } catch { return false; }
};

/**
 * True when LM Studio is open but nothing answers on its port (1234): its
 * server is switched off. Pass what findLocalServers found to skip asking the
 * port again.
 */
export async function lmStudioServerOff(found?: FoundServer[]): Promise<boolean> {
  if (found ? found.some((f) => isLmStudioPort(f.baseUrl)) : (await findLocalServers()).some((f) => isLmStudioPort(f.baseUrl))) return false;
  return lmStudioRunning();
}

/** For a server that did not answer: is it LM Studio's port, with the app open? */
export async function lmStudioOffAt(baseUrl: string): Promise<boolean> {
  return isLmStudioPort(baseUrl) && lmStudioRunning();
}

// ── New models show up by themselves ─────────────────────────────────────────

let lastRefresh = 0;

/**
 * Ask every saved server again. A chat model it serves that Ava has never seen
 * there before (a model just downloaded) is added to the picker by itself; one
 * seen before and left unticked stays hidden, because unticking is the user's
 * choice. A server never asked before only gets its abilities recorded: what
 * it shows was chosen when it was added. Saves the list only when it changed,
 * so the apps' watchers do not loop. At most once every `minGapMs`.
 */
export async function refreshLocalServers(keys: Record<string, string | undefined> = {}, minGapMs = 10_000): Promise<{ added: string[] }> {
  const now = Date.now();
  if (now - lastRefresh < minGapMs) return { added: [] };
  lastRefresh = now;
  const servers = readLocalServers();
  if (!servers?.length) return { added: [] };
  const added: string[] = [];
  const next = await Promise.all(servers.map(async (s) => {
    const before = readLocalServerInfo(s.baseUrl);
    try {
      const info = await saveLocalServerInfo(await probeLocalServer(s.baseUrl, keys[s.baseUrl]));
      if (!before) return s;
      const known = new Set(before.models.map((m) => m.id));
      const fresh = info.models.filter((m) => m.chat !== false && !known.has(m.id) && !s.models.includes(m.id)).map((m) => m.id);
      if (fresh.length === 0) return s;
      added.push(...fresh);
      return { ...s, models: [...s.models, ...fresh] };
    } catch {
      return s; // not running right now
    }
  }));
  if (added.length) await saveLocalServers(next);
  return { added };
}

// ── One provider for every server ────────────────────────────────────────────

export interface LocalServerConnection extends LocalServerEntry { apiKey?: string }

/**
 * Every saved server behind one provider. Each model goes to the server that
 * serves it; if two servers serve the same id, the first in the list wins.
 */
export class LocalServersProvider implements Provider {
  readonly name = 'generic';
  readonly displayName = 'Local';
  private readonly routes: Array<{ server: LocalServerConnection; provider: Provider }>;

  constructor(servers: LocalServerConnection[]) {
    this.routes = servers
      .filter((s) => s.models.length > 0)
      .map((server) => ({ server, provider: createLocalProvider({ baseUrl: server.baseUrl, apiKey: server.apiKey, modelIds: server.models, label: server.label }) }));
  }

  listModels(): ModelDefinition[] {
    const seen = new Set<string>();
    return this.routes.flatMap((r) => r.provider.listModels()).filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));
  }

  /** The server for a model, for things that need its address (the vision describer). */
  serverFor(modelId: string): { baseUrl: string; apiKey?: string } | null {
    const r = this.route(modelId);
    return r ? { baseUrl: r.server.baseUrl, apiKey: r.server.apiKey } : null;
  }

  /** Every server, in the user's order. */
  servers(): Array<{ baseUrl: string; apiKey?: string }> {
    return this.routes.map((r) => ({ baseUrl: r.server.baseUrl, apiKey: r.server.apiKey }));
  }

  private route(modelId: string) {
    return this.routes.find((r) => r.provider.listModels().some((m) => m.id === modelId));
  }

  private providerFor(modelId: string): Provider {
    const r = this.route(modelId);
    if (!r) throw new Error(`No local server serves "${modelId}". Check Settings → Custom Model.`);
    return r.provider;
  }

  // Both are async so a missing server arrives as a failed request, like any
  // other provider error, never as a throw at the call.
  async createCompletion(request: ChatCompletionRequest, signal?: AbortSignal): Promise<CompletionResponse> {
    return this.providerFor(request.model).createCompletion(request, signal);
  }

  async *createStreamingCompletion(request: ChatCompletionRequest, signal?: AbortSignal): AsyncGenerator<StreamChunk, void, unknown> {
    yield* this.providerFor(request.model).createStreamingCompletion(request, signal);
  }
}

// ── Testing a model ──────────────────────────────────────────────────────────

export interface LocalModelTest {
  ok: boolean;
  reply?: string;
  /** Seconds until the first word (includes loading the model). */
  firstTokenSeconds?: number;
  /** Words per second while answering, from the server's own token count when it gives one. */
  tokensPerSecond?: number;
  seconds?: number;
  error?: string;
}

/** Send one short real message and time it. */
export async function testLocalModel(opts: { baseUrl: string; apiKey?: string; modelId: string; timeoutMs?: number }): Promise<LocalModelTest> {
  const provider = createLocalProvider({ baseUrl: normaliseBaseUrl(opts.baseUrl), apiKey: opts.apiKey, modelIds: [opts.modelId] });
  const t0 = performance.now();
  let first = 0;
  let reply = '';
  let tokens = 0;
  let pieces = 0;
  try {
    const stream = provider.createStreamingCompletion(
      { model: opts.modelId, messages: [{ role: 'user', content: 'Say hello, then in two or three sentences say what you can help with.' }], max_tokens: 256, enable_thinking: false },
      AbortSignal.timeout(opts.timeoutMs ?? 300_000),
    );
    for await (const c of stream) {
      const d = c.choices?.[0]?.delta;
      const text = (d?.content ?? '') + (d?.reasoning_content ?? '');
      if (text) {
        if (!first) first = performance.now();
        pieces++;
        if (d?.content) reply += d.content;
      }
      if (c.usage?.completion_tokens) tokens = c.usage.completion_tokens;
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err), seconds: (performance.now() - t0) / 1000 };
  }
  const end = performance.now();
  const answering = first ? (end - first) / 1000 : 0;
  const count = tokens || pieces;
  return {
    ok: reply.trim().length > 0 || count > 0,
    reply: reply.trim(),
    firstTokenSeconds: first ? (first - t0) / 1000 : undefined,
    tokensPerSecond: answering > 0.05 && count > 1 ? Math.round((count / answering) * 10) / 10 : undefined,
    seconds: (end - t0) / 1000,
  };
}
