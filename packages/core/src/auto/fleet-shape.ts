/* ── The shape of a fleet you build (plan 2026-12-09-custom-fleets) ──
 *
 * Pure: no files, no Node. The apps' settings screens import this (through
 * `@ava/core/fleets`) to check seats as you pick them, with the same rules
 * the host uses. Reading and writing ~/.ava/fleets.json is custom-fleets.ts.
 */

import type { TaskCategory } from './types.js';

export const FLEET_SEATS = ['coordinator', 'builder', 'vision', 'quick'] as const;
export type FleetSeat = typeof FLEET_SEATS[number];

/** The tasks a fleet can send somewhere other than its seat (Advanced). */
export const FLEET_OVERRIDE_TASKS: readonly TaskCategory[] = [
  'coding', 'vision', 'image_gen', 'design', 'planning', 'chat', 'brainstorm', 'security', 'teach', 'long_context',
];

export interface CustomFleet {
  /** `fleet-<random>`; the model list shows it as `fleet:<id>`. */
  id: string;
  name: string;
  /** One short line: what this fleet is good for. */
  goodFor?: string;
  /** A model key per seat, or null while the seat is empty. */
  seats: Record<FleetSeat, string | null>;
  /** Advanced: a task sent to a model other than its seat's. */
  overrides?: Partial<Record<TaskCategory, string>>;
  /** Run the specialist team for planning, security, brainstorm and teach. */
  team: boolean;
  createdAt: string;
  updatedAt: string;
}

/** The prefix a custom fleet carries in the model list and the saved choice. */
export const CUSTOM_FLEET_PREFIX = 'fleet:';
export const isCustomFleetId = (id: string | null | undefined): boolean => typeof id === 'string' && id.startsWith(CUSTOM_FLEET_PREFIX);
export const customFleetKey = (fleet: Pick<CustomFleet, 'id'>): string => `${CUSTOM_FLEET_PREFIX}${fleet.id}`;
export const customFleetIdFromKey = (key: string): string => key.slice(CUSTOM_FLEET_PREFIX.length);

/** A local model's key: every local server sits behind the one `generic` provider. */
export const isLocalModelKey = (key: string): boolean => key.startsWith('generic:');

/** Every model the fleet uses, seats then overrides, each once. */
export function fleetModelKeys(fleet: Pick<CustomFleet, 'seats' | 'overrides'>): string[] {
  const keys = [...FLEET_SEATS.map((s) => fleet.seats[s]), ...Object.values(fleet.overrides ?? {})];
  return [...new Set(keys.filter((k): k is string => !!k))];
}

export type FleetKind = 'cloud' | 'local' | 'mixed';

/** Cloud, Local or Mixed, by where its models run. An empty fleet counts as cloud. */
export function fleetKind(fleet: Pick<CustomFleet, 'seats' | 'overrides'>): FleetKind {
  const keys = fleetModelKeys(fleet);
  const local = keys.filter(isLocalModelKey).length;
  if (local === 0) return 'cloud';
  return local === keys.length ? 'local' : 'mixed';
}

/** One graphics card does one thing at a time: a fleet with any local seat starts on a single model (his call, 9 Dec). */
export const defaultTeamFor = (fleet: Pick<CustomFleet, 'seats' | 'overrides'>): boolean => fleetKind(fleet) === 'cloud';

/** Which seat a task goes to when it has no override. */
export const SEAT_FOR_TASK: Record<TaskCategory, FleetSeat> = {
  coding: 'builder',
  design: 'builder',
  vision: 'vision',
  image_gen: 'quick',
  chat: 'quick',
  brainstorm: 'quick',
  planning: 'coordinator',
  security: 'coordinator',
  teach: 'coordinator',
  long_context: 'coordinator',
};

/** The model key a task runs on in this fleet: its override, else its seat. */
export function modelKeyForTask(fleet: Pick<CustomFleet, 'seats' | 'overrides'>, task: TaskCategory): string | null {
  return fleet.overrides?.[task] ?? fleet.seats[SEAT_FOR_TASK[task]] ?? null;
}
