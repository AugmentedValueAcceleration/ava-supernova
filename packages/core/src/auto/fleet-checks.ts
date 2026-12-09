/* ── Seat checks for your own fleets (plan 2026-12-09-custom-fleets, part 2) ──
 *
 * Every seat is checked against what its model can do, from the same library
 * the model list reads: the catalogue for cloud models, ~/.ava/local-models.json
 * (through the registered local provider) for local ones.
 *
 * Two levels:
 *   - block: the fleet cannot run this way (a model it can't reach, a
 *     Coordinator or Builder without tool use, a Vision model that can't see);
 *   - warn:  it runs, but the user should know (a small Coordinator window,
 *     a seat falling back to the Coordinator, local models swapping on one card).
 *
 * Problems are codes, not sentences, so each app words them in the user's
 * language (`dash.fleets.check.<code>`).
 */

import type { ModelDefinition } from '../core/types.js';
import type { TaskCategory } from './types.js';
import { FLEET_SEATS, isLocalModelKey, type CustomFleet, type FleetSeat } from './fleet-shape.js';
import { LEAN_CONTEXT_THRESHOLD } from '../agent/lean-threshold.js';

/** A model as the registry lists it: its definition, its provider, and whether its key is held. */
export type ListedModel = ModelDefinition & { provider: string; available: boolean };

export type FleetProblemCode =
  | 'empty'            // block: the Coordinator seat is empty
  | 'not_found'        // block: no such model (or the local model is not on your servers)
  | 'no_key'           // block: its provider's key is not held
  | 'needs_tools'      // block: the Coordinator, Builder or a coding task without tool use
  | 'needs_vision'     // block: the Vision seat (or a vision task) on a model that can't see
  | 'uses_coordinator' // warn: an empty Builder or Quick seat runs on the Coordinator
  | 'no_vision'        // warn: no seat can read pictures
  | 'small_window'     // warn: the Coordinator's window is under 64K
  | 'quick_no_tools'   // warn: Quick can't use tools, so rooms on it can talk but not save
  | 'local_swap'       // warn: several local models take turns on one graphics card
  | 'local_missing';   // warn: a local model not on your server now; its work goes to the seat, else the Coordinator

export interface FleetProblem { level: 'block' | 'warn'; code: FleetProblemCode; params?: Record<string, string | number> }

export interface FleetCheck {
  seats: Record<FleetSeat, FleetProblem[]>;
  overrides: Partial<Record<TaskCategory, FleetProblem[]>>;
  /** Problems of the fleet as a whole. */
  fleet: FleetProblem[];
  /** True when nothing blocks. */
  ok: boolean;
}

/** Tasks whose model must use tools: coding and design write files; image
 *  making calls the image tool (the picture itself is Qwen's image model). */
export const FLEET_TOOL_TASKS: ReadonlySet<TaskCategory> = new Set(['coding', 'design', 'image_gen']);
const TOOL_TASKS = FLEET_TOOL_TASKS;

/** Find a model by its `provider:id` key. Local ids may contain colons (`generic:qwen3:8b`). */
export function findListedModel(models: readonly ListedModel[], key: string): ListedModel | undefined {
  const at = key.indexOf(':');
  if (at < 0) return undefined;
  const provider = key.slice(0, at);
  const id = key.slice(at + 1);
  return models.find((m) => m.provider === provider && m.id === id);
}

/** Can this model be reached at all: known, and its key held. */
function reach(models: readonly ListedModel[], key: string): { model?: ListedModel; problems: FleetProblem[] } {
  const model = findListedModel(models, key);
  if (!model) return { problems: [{ level: 'block', code: 'not_found', params: { model: key } }] };
  if (!model.available) return { model, problems: [{ level: 'block', code: 'no_key', params: { provider: model.provider } }] };
  return { model, problems: [] };
}

export function checkFleet(fleet: Pick<CustomFleet, 'seats' | 'overrides'>, models: readonly ListedModel[]): FleetCheck {
  const seats = Object.fromEntries(FLEET_SEATS.map((s) => [s, [] as FleetProblem[]])) as Record<FleetSeat, FleetProblem[]>;
  const fleetProblems: FleetProblem[] = [];
  const resolved: Partial<Record<FleetSeat, ListedModel>> = {};

  for (const seat of FLEET_SEATS) {
    const key = fleet.seats[seat];
    if (!key) {
      if (seat === 'coordinator') seats[seat].push({ level: 'block', code: 'empty' });
      else if (seat !== 'vision') seats[seat].push({ level: 'warn', code: 'uses_coordinator' });
      continue;
    }
    const { model, problems } = reach(models, key);
    // A local model missing from your server (part 5): its name stays in the
    // seat; only the Coordinator can't do without it.
    if (!model && isLocalModelKey(key) && seat !== 'coordinator') {
      seats[seat].push({ level: 'warn', code: 'local_missing', params: { model: key.slice('generic:'.length) } });
      continue;
    }
    seats[seat].push(...problems);
    if (!model) continue;
    resolved[seat] = model;
    if ((seat === 'coordinator' || seat === 'builder') && model.supportsToolCalls === false) {
      seats[seat].push({ level: 'block', code: 'needs_tools' });
    }
    if (seat === 'vision' && model.supportsVision !== true) seats[seat].push({ level: 'block', code: 'needs_vision' });
    if (seat === 'coordinator' && model.contextWindow > 0 && model.contextWindow < LEAN_CONTEXT_THRESHOLD) {
      seats[seat].push({ level: 'warn', code: 'small_window', params: { window: model.contextWindow } });
    }
    if (seat === 'quick' && model.supportsToolCalls === false) seats[seat].push({ level: 'warn', code: 'quick_no_tools' });
  }

  // Pictures: the Vision seat, or the Coordinator when Vision is empty.
  if (!fleet.seats.vision && resolved.coordinator?.supportsVision !== true) {
    seats.vision.push({ level: 'warn', code: 'no_vision' });
  }

  const overrides: Partial<Record<TaskCategory, FleetProblem[]>> = {};
  for (const [task, key] of Object.entries(fleet.overrides ?? {}) as Array<[TaskCategory, string]>) {
    const { model, problems } = reach(models, key);
    if (!model && isLocalModelKey(key)) {
      overrides[task] = [{ level: 'warn', code: 'local_missing', params: { model: key.slice('generic:'.length) } }];
      continue;
    }
    if (model && TOOL_TASKS.has(task) && model.supportsToolCalls === false) problems.push({ level: 'block', code: 'needs_tools' });
    if (model && task === 'vision' && model.supportsVision !== true) problems.push({ level: 'block', code: 'needs_vision' });
    overrides[task] = problems;
  }

  const local = new Set([...FLEET_SEATS.map((s) => fleet.seats[s]), ...Object.values(fleet.overrides ?? {})].filter((k): k is string => !!k && isLocalModelKey(k)));
  if (local.size > 1) fleetProblems.push({ level: 'warn', code: 'local_swap', params: { count: local.size } });

  const all = [...Object.values(seats).flat(), ...Object.values(overrides).flat(), ...fleetProblems];
  return { seats, overrides, fleet: fleetProblems, ok: !all.some((p) => p.level === 'block') };
}

/** The models a seat may offer in its picker: reachable or not (locked ones show greyed), but able to do the seat's job. */
export function modelsForSeat(seat: FleetSeat, models: readonly ListedModel[]): ListedModel[] {
  return models.filter((m) => {
    if ((seat === 'coordinator' || seat === 'builder') && m.supportsToolCalls === false) return false;
    if (seat === 'vision' && m.supportsVision !== true) return false;
    return true;
  });
}
