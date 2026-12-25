/* ── Starting points for your own fleet (plan 2026-12-09-custom-fleets, part 4) ──
 *
 * Three ways to start a fleet in Settings → Fleets:
 *   - copy Maestro, Supernova or Aurora: their real seats, and an Advanced
 *     override for every task their routing table sends somewhere else, so a
 *     copy runs exactly as the fleet does until you change it;
 *   - Ava suggests one from the keys and local models you have;
 *   - start empty (newCustomFleet with no seats).
 */

import type { TaskCategory } from './types.js';
import type { RoutingMode } from './routing-modes.js';
import { ALL_MODELS } from '../providers/catalog.js';
import { FLEET_PROVIDERS, MAESTRO_COORDINATOR_LADDER } from './coordinator-model.js';
import { DEFAULT_ROUTES } from './model-router.js';
import { SUPERNOVA_ROUTES, SUPERNOVA_COORDINATOR_ID, SUPERNOVA_BUILDER_ID, SUPERNOVA_VISION_ID } from './supernova-router.js';
import { AURORA_ROUTES, AURORA_COORDINATOR_ID, AURORA_BUILDER_ID, AURORA_VISION_ID, AURORA_INTENT_GATE_ID } from './aurora-router.js';
import { FLEET_OVERRIDE_TASKS, FLEET_SEATS, SEAT_FOR_TASK, isLocalModelKey, type FleetSeat } from './custom-fleets.js';
import { LEAN_CONTEXT_THRESHOLD } from '../agent/lean.js';
import type { ListedModel } from './fleet-checks.js';

/** The built-in fleets a fleet can be copied from. */
export const COPYABLE_FLEETS = ['auto', 'supernova', 'aurora'] as const;
export type CopyableFleet = typeof COPYABLE_FLEETS[number];

export interface FleetTemplate {
  seats: Record<FleetSeat, string | null>;
  overrides: Partial<Record<TaskCategory, string>>;
}

/** `provider:id` for a model id on one of the fleet's own providers. */
function qualify(mode: RoutingMode, id: string): string | null {
  for (const p of FLEET_PROVIDERS[mode] ?? []) {
    if ((ALL_MODELS[p] ?? []).some((m) => m.id === id)) return `${p}:${id}`;
  }
  return null;
}

/** Maestro, Supernova or Aurora as a fleet of your own: the same seats and routes. */
export function builtInFleetTemplate(mode: CopyableFleet): FleetTemplate {
  const ids: Record<FleetSeat, string> = mode === 'supernova'
    ? { coordinator: SUPERNOVA_COORDINATOR_ID, builder: SUPERNOVA_BUILDER_ID, vision: SUPERNOVA_VISION_ID, quick: SUPERNOVA_ROUTES.chat.modelId }
    : mode === 'aurora'
      ? { coordinator: AURORA_COORDINATOR_ID, builder: AURORA_BUILDER_ID, vision: AURORA_VISION_ID, quick: AURORA_INTENT_GATE_ID }
      : { coordinator: MAESTRO_COORDINATOR_LADDER[0], builder: 'qwen3.7-plus', vision: SUPERNOVA_VISION_ID, quick: DEFAULT_ROUTES.chat.modelId };
  const seats = Object.fromEntries(FLEET_SEATS.map((s) => [s, qualify(mode, ids[s])])) as Record<FleetSeat, string | null>;
  const routes: Record<TaskCategory, { modelId: string }> = mode === 'supernova' ? SUPERNOVA_ROUTES : mode === 'aurora' ? AURORA_ROUTES : DEFAULT_ROUTES;
  const overrides: Partial<Record<TaskCategory, string>> = {};
  for (const task of FLEET_OVERRIDE_TASKS) {
    // Pictures are made by the media tools on a Qwen or MiniMax key in every fleet, not by a seat.
    if (task === 'image_gen') continue;
    const key = routes[task] ? qualify(mode, routes[task].modelId) : null;
    if (key && key !== seats[SEAT_FOR_TASK[task]]) overrides[task] = key;
  }
  return { seats, overrides };
}

const keyOf = (m: ListedModel) => `${m.provider}:${m.id}`;
const outPrice = (m: ListedModel) => (isLocalModelKey(keyOf(m)) ? 0 : m.pricing?.outputPerMillion ?? 0);

/**
 * A fleet from what you have, for Ava to suggest:
 *   - Coordinator and Builder: your strongest model that uses tools — a cloud
 *     one if you hold a key (the priciest stands in for the strongest), else
 *     your local model with the biggest window;
 *   - Vision: the cheapest model you have that can see (a local one is free);
 *   - Quick: the cheapest model you have that uses tools.
 * Null when nothing you hold can coordinate.
 */
export function suggestFleet(models: readonly ListedModel[]): FleetTemplate | null {
  const usable = models.filter((m) => m.available && !m.hiddenFromPicker);
  const tools = usable.filter((m) => m.supportsToolCalls);
  const cloud = tools.filter((m) => !isLocalModelKey(keyOf(m)));
  const local = tools.filter((m) => isLocalModelKey(keyOf(m)));
  const strongest = cloud.length
    ? [...cloud].sort((a, b) => outPrice(b) - outPrice(a))[0]
    : [...local].sort((a, b) => b.contextWindow - a.contextWindow)[0];
  if (!strongest) return null;
  const cheapest = (list: ListedModel[]) => [...list].sort((a, b) => outPrice(a) - outPrice(b) || b.contextWindow - a.contextWindow)[0];
  const vision = cheapest(usable.filter((m) => m.supportsVision));
  // Quick talks in the rooms, so it should keep its tools (a small window drops them).
  const quick = cheapest(tools.filter((m) => m.contextWindow >= LEAN_CONTEXT_THRESHOLD)) ?? strongest;
  return {
    seats: {
      coordinator: keyOf(strongest),
      builder: keyOf(strongest),
      vision: vision ? keyOf(vision) : null,
      quick: keyOf(quick),
    },
    overrides: {},
  };
}
