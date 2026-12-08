/**
 * What the CLI shares with the extension and the IDE.
 *
 * A user with more than one Ava app enters each key once and sets things up
 * once. Keys live in the OS keychain (Windows Credential Manager, macOS
 * Keychain, the Secret Service on Linux) in the entries the extension's
 * src/secrets/shared-keychain.ts and the IDE's src/lib/provider-keys.ts use:
 * service `com.augmentedvalueacceleration.ava`, account `byok.<Field>`, and
 * `local.apiKey` for a local model server. Everything else about the user is
 * in ~/.ava: settings.json (language, chat model, Ava's settings, the local
 * model), general.json (your name), personality.json (Ava's style).
 *
 * Keys used to sit in plaintext in ~/.ava/config.json. They are moved into
 * the keychain the first time the CLI runs — each one read back before the
 * plaintext copy is removed. With no keychain on the machine, config.json
 * stays the store, as before.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import {
  AVA_HOME, LEGACY_LOCAL_KEY_ACCOUNT, LocalServersProvider, localServerKeyAccount, normaliseBaseUrl,
  probeLocalServer, readLocalServerInfo, readLocalServers, saveLocalServerInfo, saveLocalServers,
  type LocalServerConnection, type LocalServerEntry, type ProviderRegistry,
} from '@ava/core';

const SERVICE = 'com.augmentedvalueacceleration.ava';
const CONFIG = join(AVA_HOME, 'config.json');
const SETTINGS = join(AVA_HOME, 'settings.json');
const GENERAL = join(AVA_HOME, 'general.json');

/** Provider id (as core's key test and the CLI use it) → shared keychain field. */
export const FIELDS: Record<string, string> = {
  qwen: 'Qwen',
  deepseek: 'DeepSeek',
  kimi: 'Moonshot',
  glm: 'Zhipu',
  mistral: 'Mistral',
  minimax: 'MiniMax',
  xiaomi: 'Xiaomi',
  tencent: 'Tencent',
  nvidia: 'NVIDIA',
  brave: 'Brave',
};

/** config.json names some of these differently (zhipu for glm). */
const CONFIG_ALIASES: Record<string, string> = { zhipu: 'glm' };

interface Entry { setPassword(p: string): void; getPassword(): string | null; deletePassword(): boolean }
interface Keyring { Entry: new (service: string, user: string) => Entry }

let keyring: Keyring | null | undefined;
function kr(): Keyring | null {
  if (keyring !== undefined) return keyring;
  // Tests that start the real program (tests/acp.test.ts) must never read his
  // keys: a stray metered call would spend them. No keychain = config.json only.
  if (process.env.AVA_TEST_NO_KEYCHAIN === '1') return (keyring = null);
  const req = createRequire(import.meta.url);
  try {
    keyring = req('@napi-rs/keyring') as Keyring;
  } catch {
    // Bundled (Ava in Unreal's panel, ~/.ava/bin): no node_modules, so this
    // machine's build sits in native/ beside the program, as in the extension.
    const target = nativeTarget();
    try {
      keyring = target ? req(join(dirname(fileURLToPath(import.meta.url)), 'native', `keyring.${target}.node`)) as Keyring : null;
    } catch {
      keyring = null; // no build for this machine — config.json stays the store
    }
  }
  return keyring;
}

/** The keychain build for this machine (the extension's shared-keychain.ts nativeTarget). */
export function nativeTarget(): string | undefined {
  const { platform, arch } = process;
  if (arch !== 'x64' && arch !== 'arm64') return undefined;
  if (platform === 'win32') return `win32-${arch}-msvc`;
  if (platform === 'darwin') return `darwin-${arch}`;
  if (platform === 'linux') {
    let musl = false;
    try {
      const report = process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined;
      musl = !report?.header?.glibcVersionRuntime;
    } catch { /* assume glibc */ }
    if (musl) return arch === 'x64' ? 'linux-x64-musl' : undefined;
    return `linux-${arch}-gnu`;
  }
  return undefined;
}

function entry(account: string): Entry | null {
  const k = kr();
  if (!k) return null;
  try { return new k.Entry(SERVICE, account); } catch { return null; }
}

function readJson(path: string): Record<string, unknown> {
  try {
    const d = JSON.parse(readFileSync(path, 'utf-8'));
    return d && typeof d === 'object' ? d as Record<string, unknown> : {};
  } catch { return {}; }
}

function writeJson(path: string, data: Record<string, unknown>): void {
  mkdirSync(AVA_HOME, { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2), 'utf-8');
}

/** Write a secret and read it back. False when the keychain did not keep it. */
function keep(account: string, value: string): boolean {
  const e = entry(account);
  if (!e) return false;
  try {
    e.setPassword(value);
    return e.getPassword() === value;
  } catch { return false; }
}

/**
 * Every provider key, by provider id. Moves any plaintext key in config.json
 * into the keychain on the way (read back before the plaintext is removed).
 */
export function loadProviderKeys(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, field] of Object.entries(FIELDS)) {
    try {
      const v = entry(`byok.${field}`)?.getPassword();
      if (v) out[id] = v;
    } catch { /* unreadable — try config.json below */ }
  }
  const raw = readJson(CONFIG);
  const providers = (raw.providers ?? {}) as Record<string, { apiKey?: string; baseUrl?: string } | unknown>;
  let changed = false;
  for (const [name, settings] of Object.entries(providers)) {
    const id = CONFIG_ALIASES[name] ?? name;
    const field = FIELDS[id];
    const key = settings && typeof settings === 'object' ? (settings as { apiKey?: string }).apiKey : undefined;
    if (!field || !key) continue;
    // The keychain wins a clash: a key there was set more recently, in any app.
    if (!out[id]) out[id] = key;
    if (out[id] === key ? keep(`byok.${field}`, key) : true) {
      delete providers[name];
      changed = true;
    }
  }
  if (changed) {
    raw.providers = providers;
    writeJson(CONFIG, raw);
  }
  return out;
}

/** Save a key where every Ava app finds it; config.json only without a keychain. */
export function saveProviderKey(id: string, key: string): void {
  const field = FIELDS[id];
  if (field && keep(`byok.${field}`, key)) return;
  const raw = readJson(CONFIG);
  const providers = (raw.providers ?? {}) as Record<string, unknown>;
  providers[id] = { apiKey: key };
  raw.providers = providers;
  writeJson(CONFIG, raw);
}

export function removeProviderKey(id: string): void {
  const field = FIELDS[id];
  try { if (field) entry(`byok.${field}`)?.deletePassword(); } catch { /* gone */ }
  const raw = readJson(CONFIG);
  const providers = (raw.providers ?? {}) as Record<string, unknown>;
  for (const name of Object.keys(providers)) if ((CONFIG_ALIASES[name] ?? name) === id) delete providers[name];
  raw.providers = providers;
  writeJson(CONFIG, raw);
}

// ── Local model servers (Ollama, LM Studio…), plan 2026-12-08-local-models ───
//
// The same list the extension and the IDE use (~/.ava/local-servers.json),
// each server's key in the shared keychain under its own address. Before
// part 6 there was one server, in settings.json (`local_model`), with one key.

/** The saved servers. The first time, the one server saved the old way moves in, with its key. */
export async function loadLocalServerList(): Promise<LocalServerEntry[]> {
  const saved = readLocalServers();
  if (saved) return saved;
  const old = readJson(SETTINGS).local_model as { baseUrl?: string; modelName?: string; label?: string; models?: unknown } | undefined;
  if (!old?.baseUrl) return [];
  const listed = Array.isArray(old.models) ? old.models.filter((x): x is string => typeof x === 'string') : [];
  const models = listed.length ? listed : old.modelName ? [old.modelName] : [];
  try {
    const key = entry(LEGACY_LOCAL_KEY_ACCOUNT)?.getPassword();
    if (key) keep(localServerKeyAccount(old.baseUrl), key);
  } catch { /* no old key */ }
  return saveLocalServers([{ baseUrl: old.baseUrl, models, ...(old.label ? { label: old.label } : {}) }]);
}

/** A server's API key, or undefined when it needs none. */
export function localServerKey(baseUrl: string): string | undefined {
  try { return entry(localServerKeyAccount(baseUrl))?.getPassword() || undefined; } catch { return undefined; }
}

/** Add a server and its models (to any already chosen for it in another app), and keep its key. */
export async function addLocalServer(server: LocalServerEntry, apiKey?: string): Promise<void> {
  const url = normaliseBaseUrl(server.baseUrl);
  const list = await loadLocalServerList();
  const at = list.findIndex((s) => s.baseUrl === url);
  await saveLocalServers(at >= 0
    ? list.map((s, i) => (i === at ? { ...s, models: [...new Set([...s.models, ...server.models])] } : s))
    : [...list, { ...server, baseUrl: url }]);
  if (apiKey) keep(localServerKeyAccount(server.baseUrl), apiKey);
}

/**
 * Register every saved server as the one `generic` provider, as the other apps
 * do. A server never asked what its models can do is asked once here; one
 * that is not running keeps safe defaults. Returns how many models it added.
 */
export async function registerLocalServers(registry: ProviderRegistry): Promise<number> {
  const servers = (await loadLocalServerList()).filter((s) => s.models.length > 0);
  if (!servers.length) return 0;
  const connections: LocalServerConnection[] = servers.map((s) => ({ ...s, apiKey: localServerKey(s.baseUrl) }));
  await Promise.all(connections.filter((s) => !readLocalServerInfo(s.baseUrl)).map((s) =>
    probeLocalServer(s.baseUrl, s.apiKey).then(saveLocalServerInfo).catch(() => { /* not running: defaults */ })));
  const provider = new LocalServersProvider(connections);
  registry.registerCustom('generic', provider);
  return provider.listModels().length;
}

// ── Settings, name ─────────────────────────────────────────────────────────

/** A field of ~/.ava/settings.json, as the other apps last wrote it. */
export function sharedSetting<T>(id: string): T | undefined {
  const v = readJson(SETTINGS)[id];
  return v === undefined || v === null ? undefined : v as T;
}

/** Record a change made here, so the other apps follow it. */
export function setSharedSetting(id: string, value: unknown): void {
  const doc = readJson(SETTINGS);
  doc.schema_version = 1;
  if (value === undefined || value === null) delete doc[id]; else doc[id] = value;
  writeJson(SETTINGS, doc);
}

/** Your name, as you gave it in any Ava app. */
export function sharedUserName(): string | undefined {
  const n = readJson(GENERAL).display_name;
  return typeof n === 'string' && n.trim() ? n.trim() : undefined;
}

/** The account-era platform key is dead; clear it so nothing routes on it. */
export function clearPlatformKey(): void {
  const raw = readJson(CONFIG);
  if (!('platformKey' in raw)) return;
  delete raw.platformKey;
  writeJson(CONFIG, raw);
}
