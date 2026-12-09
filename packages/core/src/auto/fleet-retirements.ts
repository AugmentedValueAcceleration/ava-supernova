/* ── Retired models in your own fleets (plan 2026-12-09-custom-fleets, part 5) ──
 *
 * A cloud model retired upstream moves to its replacement, the same route a
 * request takes (routedModelIds: MODEL_API_NAMES and DeepSeek's retired ids),
 * so a fleet keeps working and says what changed. This happens when the fleet
 * is read, never written behind your back: Settings shows a one-line note
 * until you next save the fleet, which keeps the new model.
 *
 * Local models are never moved: one missing from your server is left in its
 * seat and reported (fleet-checks: local_missing), since a server that is off
 * would otherwise empty every seat.
 */

import type { TaskCategory } from './types.js';
import { ALL_MODELS, routedModelIds } from '../providers/catalog.js';
import { FLEET_SEATS, isLocalModelKey, type CustomFleet, type FleetSeat } from './fleet-shape.js';

/** One model in a fleet that moved to its replacement. */
export interface FleetRetirement {
  /** The seat, or the Advanced task. */
  where: FleetSeat | TaskCategory;
  from: string;
  to: string;
  fromName: string;
  toName: string;
}

const nameOf = (id: string): string => Object.values(ALL_MODELS).flat().find((m) => m.id === id)?.name ?? id;
const providerOf = (id: string): string | undefined => Object.entries(ALL_MODELS).find(([, ms]) => ms.some((m) => m.id === id))?.[0];

/** The fleet with every retired cloud model moved on, and what moved. */
export function rollForwardFleet(fleet: CustomFleet): { fleet: CustomFleet; retired: FleetRetirement[] } {
  const routes = routedModelIds();
  const retired: FleetRetirement[] = [];
  const move = (key: string | null | undefined, where: FleetSeat | TaskCategory): string | null => {
    if (!key || isLocalModelKey(key)) return key ?? null;
    const at = key.indexOf(':');
    const id = at < 0 ? key : key.slice(at + 1);
    let to = routes[id];
    // A chain (3.7 Max → 3.8 Max → 4 Max) ends at a model that is offered.
    for (let i = 0; to && routes[to] && i < 5; i++) to = routes[to];
    const provider = to ? providerOf(to) : undefined;
    if (!to || !provider) return key;
    const next = `${provider}:${to}`;
    retired.push({ where, from: key, to: next, fromName: nameOf(id), toName: nameOf(to) });
    return next;
  };
  const seats = Object.fromEntries(FLEET_SEATS.map((s) => [s, move(fleet.seats[s], s)])) as Record<FleetSeat, string | null>;
  const overrides = fleet.overrides
    ? Object.fromEntries(Object.entries(fleet.overrides).map(([t, k]) => [t, move(k, t as TaskCategory)!])) as Partial<Record<TaskCategory, string>>
    : undefined;
  return { fleet: retired.length ? { ...fleet, seats, ...(overrides ? { overrides } : {}) } : fleet, retired };
}
