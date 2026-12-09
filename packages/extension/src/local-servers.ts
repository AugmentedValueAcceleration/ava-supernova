/**
 * Your local model servers, in the extension (plan 2026-12-08-local-models, part 6).
 *
 * The list is ~/.ava/local-servers.json (core), read by the extension, the IDE
 * and the CLI alike, so a server added in one app is there in the others. It
 * replaces the single server the apps used to mirror through settings.json
 * (`local_model`). Each server's API key is in the shared OS keychain under
 * `local.apiKey.<address>` (secrets/shared-keychain.ts), never in the file.
 */
import { readFileSync, watch } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import * as vscode from 'vscode';
import {
  AVA_HOME, readLocalServers, saveLocalServers, localServersFile, localServerKeyAccount,
  type LocalServerEntry, type LocalServerConnection,
} from '@ava/core';

const OLD = 'ava-supernova.provider.local.';

/** The secret name of a server's API key (the keychain account, prefixed). */
export const localServerKeySecret = (baseUrl: string): string => `ava-supernova.provider.${localServerKeyAccount(baseUrl)}`;

/**
 * The saved servers. The first time, the one server saved the old way moves
 * in: from the copy both apps shared in ~/.ava/settings.json, else this app's
 * own, with its key. Nothing saved before means nothing is written, so the
 * IDE can still move its own in.
 */
export async function loadLocalServers(secrets: vscode.SecretStorage): Promise<LocalServerEntry[]> {
  const saved = readLocalServers();
  if (saved) return saved;
  type Old = { baseUrl?: string; modelName?: string; label?: string; models?: string[] };
  let old: Old | null = null;
  try {
    const doc = JSON.parse(readFileSync(join(AVA_HOME, 'settings.json'), 'utf-8')) as { local_model?: Old };
    if (doc.local_model?.baseUrl) old = doc.local_model;
  } catch { /* no shared copy */ }
  if (!old) {
    const baseUrl = await secrets.get(`${OLD}baseUrl`);
    if (baseUrl) {
      let models: string[] = [];
      try { const m = JSON.parse((await secrets.get(`${OLD}models`)) ?? '[]'); if (Array.isArray(m)) models = m; } catch { /* none */ }
      old = { baseUrl, modelName: (await secrets.get(`${OLD}modelName`)) ?? '', label: (await secrets.get(`${OLD}modelLabel`)) ?? '', models };
    }
  }
  if (!old?.baseUrl) return [];
  const models = old.models?.length ? old.models : old.modelName ? [old.modelName] : [];
  const key = await secrets.get(`${OLD}apiKey`);
  if (key) await secrets.store(localServerKeySecret(old.baseUrl), key);
  return saveLocalServers([{ baseUrl: old.baseUrl, models, ...(old.label ? { label: old.label } : {}) }]);
}

/** The saved servers with their keys, ready to register. */
export async function localServerConnections(secrets: vscode.SecretStorage): Promise<LocalServerConnection[]> {
  const servers = await loadLocalServers(secrets);
  return Promise.all(servers.map(async (s) => ({ ...s, apiKey: (await secrets.get(localServerKeySecret(s.baseUrl))) || undefined })));
}

/**
 * Call `onChange` when the list changes, here or in another app, so a change
 * takes effect without a restart. The file is replaced on every save (write
 * then rename), so the folder is watched, not the file.
 */
export function watchLocalServers(onChange: () => void): vscode.Disposable {
  return watchAvaFile(localServersFile(), onChange);
}

/** Watch one file in ~/.ava (written whole, by any app), settling 300ms after the last change. */
export function watchAvaFile(file: string, onChange: () => void): vscode.Disposable {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const w = watch(dirname(file), (_event, name) => {
      if (name && basename(String(name)) !== basename(file)) return;
      clearTimeout(timer);
      timer = setTimeout(onChange, 300);
    });
    return new vscode.Disposable(() => { clearTimeout(timer); w.close(); });
  } catch {
    return new vscode.Disposable(() => {});
  }
}
