/* ── The model-profile editor's rows (plan 2026-12-07-model-profiles) ───────
 * One list for both apps' editors: the fleets, then every single model the
 * pickers show, grouped by provider as the pickers group them. Pure data
 * (catalogue + fleet list), so the IDE's renderer can import it through the
 * `@ava/core/models` subpath, and the extension host through `@ava/core`.
 * ────────────────────────────────────────────────────────────────────────── */

import type { ModelDefinition } from '../core/types.js';
import { ALL_MODELS } from './catalog.js';
import { VISIBLE_ROUTING_MODES, type RoutingMode } from '../auto/routing-modes.js';
import type { CustomFleet } from '../auto/fleet-shape.js';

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
  /** A fleet of ours, or one you built (`fleet:<id>`, plan 2026-12-09-custom-fleets). */
  key: RoutingMode | `fleet:${string}`;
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

/** The note on a fleet you built: its one setting reaches each of its models. */
export const CUSTOM_FLEET_PROFILE_NOTE = 'Reaches every model in this fleet; each keeps to its own range, and a model that ignores temperature keeps only the max tokens.';

/** Ours, then the fleets you built (the host passes them in: this module can't read ~/.ava). */
export function profileFleetRows(custom: ReadonlyArray<Pick<CustomFleet, 'id' | 'name'>> = []): ProfileFleetRow[] {
  return [
    ...VISIBLE_ROUTING_MODES.map((key): ProfileFleetRow => ({ key, ...FLEET[key] })),
    ...custom.map((f): ProfileFleetRow => ({ key: `fleet:${f.id}`, name: `✦ ${f.name}`, note: CUSTOM_FLEET_PROFILE_NOTE })),
  ];
}

/**
 * Every catalogue model, then the user's local models (plan 2026-12-08-local-models,
 * part 5): the host passes their definitions (local/index.ts localModelDefinitions),
 * since what they are lives in ~/.ava, which this pure module cannot read. They
 * key as `generic:<id>`, the key applyModelProfile looks up.
 */
export function profileModelRows(local: ModelDefinition[] = []): ProfileModelRow[] {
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
  rows.sort((a, b) => a.providerLabel.localeCompare(b.providerLabel) || a.name.localeCompare(b.name));
  // Local models last, as their own group: they are not a vendor.
  const localRows = local.map((m): ProfileModelRow => ({
    key: `generic:${m.id}`,
    name: m.name,
    provider: 'generic',
    providerLabel: 'Local',
    maxOutputTokens: m.maxOutputTokens,
    thinking: !!m.supportsThinking,
    temperature: m.temperature ?? { min: 0, max: 2 },
  })).sort((a, b) => a.name.localeCompare(b.name));
  return [...rows, ...localRows];
}
