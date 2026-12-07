import type { ModelDefinition } from '../core/types.js';
import { DEEPSEEK_MODELS, DEEPSEEK_RETIRED_IDS } from './deepseek/models.js';
import { MODEL_API_NAMES } from './request-shaping/model-ids.js';
import { KIMI_MODELS } from './kimi/models.js';
import { QWEN_MODELS } from './qwen/models.js';
import { ZHIPU_MODELS } from './zhipu/models.js';
import { MISTRAL_MODELS } from './mistral/models.js';
import { MINIMAX_MODELS } from './minimax/models.js';
import { XIAOMI_MODELS } from './xiaomi/models.js';
import { TENCENT_MODELS } from './tencent/models.js';
import { NVIDIA_MODELS } from './nvidia/models.js';

/**
 * Every model Ava supports, keyed by provider id.
 *
 * Pure data — this module imports only the per-provider model-definition
 * arrays (no provider classes, no Node built-ins), so it is safe to import
 * from a browser/renderer bundle (e.g. the Tauri IDE's model picker) via the
 * `@ava/core/models` subpath. The ProviderRegistry reads from here too, so the
 * extension host and the IDE renderer share ONE source of truth.
 */
export const ALL_MODELS: Record<string, ModelDefinition[]> = {
  deepseek: DEEPSEEK_MODELS,
  kimi: KIMI_MODELS,
  qwen: QWEN_MODELS,
  zhipu: ZHIPU_MODELS,
  mistral: MISTRAL_MODELS,
  minimax: MINIMAX_MODELS,
  xiaomi: XIAOMI_MODELS,
  tencent: TENCENT_MODELS,
  nvidia: NVIDIA_MODELS,
};

/** Flat list of every non-disabled model (each carries its `provider` id). */
export function listAllModelDefs(): ModelDefinition[] {
  const out: ModelDefinition[] = [];
  for (const models of Object.values(ALL_MODELS)) {
    for (const m of models) {
      if (m.disabled) continue;
      out.push(m);
    }
  }
  return out;
}

/**
 * Model ids we still accept but SEND ON to another model we list: retired or
 * rolled-forward ids (Qwen 3.7/3.8 Max → Qwen 4 Max, Kimi K2.6 → K3.1 Pro,
 * MiniMax M2.7 → M3.1 Flash, Hy3 → Hy4 …) and ones routed on purpose
 * (DeepSeek V4 Pro → V4.1 Flash, his call, 20 Nov 2026). Flat: ids are unique
 * across providers.
 *
 * Built from the two maps that actually do the routing (MODEL_API_NAMES and
 * DEEPSEEK_RETIRED_IDS), never kept by hand. Leaves out the old server's
 * `-platform` names and pure spellings of a listed model (Mistral's dated
 * snapshot ids): those are the same model, not a route. A model still in the
 * list but hidden from the picker counts as routed when its id rolls forward.
 *
 * Pure data beside ALL_MODELS, so anything comparing the market against our
 * list (the hub PA's model watch) knows a routed model is covered, not missing.
 */
export function routedModelIds(): Record<string, string> {
  const all = Object.values(ALL_MODELS).flat();
  const listed = new Set(all.map(m => m.id));
  // A retired model can stay in the list, hidden from the picker, while its id
  // rolls forward (Qwen 3.8 Max → Qwen 4 Max): that is a route, not an offer.
  const offered = new Set(all.filter(m => !m.hiddenFromPicker && !m.disabled).map(m => m.id));
  const out: Record<string, string> = {};
  const add = (from: string, to: string) => {
    if (from.endsWith('-platform') || offered.has(from) || !listed.has(to)) return;
    out[from] = to;
  };
  for (const [from, to] of Object.entries(DEEPSEEK_RETIRED_IDS)) add(from, to);
  for (const [from, to] of Object.entries(MODEL_API_NAMES)) add(from, to);
  return out;
}
