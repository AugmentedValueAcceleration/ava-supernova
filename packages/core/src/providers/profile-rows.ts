/* ── The model-profile editor's rows (plan 2026-12-07-model-profiles) ───────
 * One list for both apps' editors: the fleets, then every single model the
 * pickers show, grouped by provider as the pickers group them. Pure data
 * (catalogue + fleet list), so the IDE's renderer can import it through the
 * `@ava/core/models` subpath, and the extension host through `@ava/core`.
 * ────────────────────────────────────────────────────────────────────────── */

import type { ModelDefinition } from '../core/types.js';
import { ALL_MODELS } from './catalog.js';
import { VISIBLE_ROUTING_MODES, type RoutingMode } from '../auto/routing-modes.js';

export interface ProfileModelRow {
  /** `provider:modelId`, the key a profile stores the setting under. */
  key: string;
  name: string;
  provider: string;
  providerLabel: string;
  maxOutputTokens: number;
  thinking: boolean;
  /** `{min,max}` settable; `{fixed}` not, with the reason; null = not confirmed. */
  temperature: NonNullable<ModelDefinition['temperature']> | null;
}

export interface ProfileFleetRow {
  key: RoutingMode;
  name: string;
  /** What the fleet's one temperature actually reaches. */
  note: string;
}

/** The pickers' labels (webview-ui ModelSelector), so the groups read the same. */
const PROVIDER_LABEL: Record<string, string> = {
  qwen: 'Qwen', kimi: 'Kimi', deepseek: 'DeepSeek', zhipu: 'GLM', mistral: 'Mistral', minimax: 'MiniMax',
};
const providerLabel = (p: string) => PROVIDER_LABEL[p] ?? p.charAt(0).toUpperCase() + p.slice(1);

const FLEET: Record<RoutingMode, { name: string; note: string }> = {
  auto: { name: 'Maestro', note: 'Reaches every Qwen model Maestro uses; each keeps to its own range (Qwen 3.8 Flash stays at 0.6 or above).' },
  supernova: { name: 'Supernova', note: 'Supernova runs mostly on DeepSeek, which ignores temperature while thinking, so this reaches only its Qwen parts (images and backups).' },
  aurora: { name: 'Aurora', note: 'Reaches both Mistral models Aurora uses.' },
  longxiang: { name: 'Longxiang', note: 'Kimi fixes its own temperature, so only the max tokens apply.' },
};

export function profileFleetRows(): ProfileFleetRow[] {
  return VISIBLE_ROUTING_MODES.map(key => ({ key, ...FLEET[key] }));
}

export function profileModelRows(): ProfileModelRow[] {
  const rows: ProfileModelRow[] = [];
  for (const [provider, models] of Object.entries(ALL_MODELS)) {
    for (const m of models) {
      if (m.disabled || m.hiddenFromPicker) continue;
      rows.push({
        key: `${provider}:${m.id}`,
        name: m.name,
        provider,
        providerLabel: providerLabel(provider),
        maxOutputTokens: m.maxOutputTokens,
        thinking: !!m.supportsThinking,
        temperature: m.temperature ?? null,
      });
    }
  }
  return rows.sort((a, b) => a.providerLabel.localeCompare(b.providerLabel) || a.name.localeCompare(b.name));
}
