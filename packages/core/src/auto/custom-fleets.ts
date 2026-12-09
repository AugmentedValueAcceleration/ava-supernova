/* ── Your own fleets (plan 2026-12-09-custom-fleets, part 1) ──────────────────
 *
 * A fleet the user builds from any model they can run: their keys, their
 * local servers, or a mix. It lives in ~/.ava/fleets.json, so the extension,
 * the IDE and the CLI all see the same fleets (everything about the user
 * follows them between the apps).
 *
 * Four seats (his call, 9 Dec 2026): Coordinator, Builder, Vision, Quick, with
 * per-task overrides under Advanced. Each seat holds a model KEY, the same
 * `provider:modelId` the model list and model profiles use
 * (`qwen:qwen3.7-plus`, `generic:qwen3:8b` for a local model). One model may
 * fill several seats; with one model everywhere nothing swaps, which matters
 * on a single graphics card.
 */

import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AVA_HOME } from '../core/constants.js';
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

interface FleetsFile { version: 1; fleets: CustomFleet[] }

export const fleetsFile = () => process.env.AVA_FLEETS_FILE || join(AVA_HOME, 'fleets.json');

/** The prefix a custom fleet carries in the model list and the saved choice. */
export const CUSTOM_FLEET_PREFIX = 'fleet:';
export const isCustomFleetId = (id: string | null | undefined): boolean => typeof id === 'string' && id.startsWith(CUSTOM_FLEET_PREFIX);
export const customFleetKey = (fleet: Pick<CustomFleet, 'id'>): string => `${CUSTOM_FLEET_PREFIX}${fleet.id}`;
export const customFleetIdFromKey = (key: string): string => key.slice(CUSTOM_FLEET_PREFIX.length);

/** A local model's key: every local server sits behind the one `generic` provider. */
export const isLocalModelKey = (key: string): boolean => key.startsWith('generic:');

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const isModelKey = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9_-]+:.+/i.test(v.trim());

function clean(list: unknown): CustomFleet[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: CustomFleet[] = [];
  for (const raw of list as Array<Partial<CustomFleet>>) {
    if (!raw || typeof raw !== 'object') continue;
    const id = str(raw.id);
    const name = str(raw.name);
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const seatsIn = (raw.seats ?? {}) as Partial<Record<FleetSeat, unknown>>;
    const seats = Object.fromEntries(FLEET_SEATS.map((s) => [s, isModelKey(seatsIn[s]) ? (seatsIn[s] as string).trim() : null])) as Record<FleetSeat, string | null>;
    const overrides: Partial<Record<TaskCategory, string>> = {};
    for (const t of FLEET_OVERRIDE_TASKS) {
      const v = (raw.overrides as Record<string, unknown> | undefined)?.[t];
      if (isModelKey(v)) overrides[t] = v.trim();
    }
    const now = new Date().toISOString();
    out.push({
      id, name,
      ...(str(raw.goodFor) ? { goodFor: str(raw.goodFor)! } : {}),
      seats,
      ...(Object.keys(overrides).length ? { overrides } : {}),
      team: raw.team === true,
      createdAt: str(raw.createdAt) ?? now,
      updatedAt: str(raw.updatedAt) ?? now,
    });
  }
  return out;
}

/** The saved fleets; empty when there is no file or it is damaged. */
export function readCustomFleets(): CustomFleet[] {
  const file = fleetsFile();
  if (!existsSync(file)) return [];
  try {
    return clean((JSON.parse(readFileSync(file, 'utf-8')) as Partial<FleetsFile>).fleets);
  } catch {
    return [];
  }
}

export async function saveCustomFleets(fleets: CustomFleet[]): Promise<CustomFleet[]> {
  const list = clean(fleets);
  const file = fleetsFile();
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify({ version: 1, fleets: list } satisfies FleetsFile, null, 2), 'utf-8');
  await rename(tmp, file);
  return list;
}

export function findCustomFleet(idOrKey: string): CustomFleet | undefined {
  const id = isCustomFleetId(idOrKey) ? customFleetIdFromKey(idOrKey) : idOrKey;
  return readCustomFleets().find((f) => f.id === id);
}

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

/** A new fleet, ready to save. */
export function newCustomFleet(name: string, seats: Partial<Record<FleetSeat, string | null>> = {}, overrides?: Partial<Record<TaskCategory, string>>): CustomFleet {
  const now = new Date().toISOString();
  const filled = Object.fromEntries(FLEET_SEATS.map((s) => [s, seats[s] ?? null])) as Record<FleetSeat, string | null>;
  const fleet = { seats: filled, ...(overrides && Object.keys(overrides).length ? { overrides } : {}) };
  return { id: `fleet-${randomUUID().slice(0, 8)}`, name: name.trim(), ...fleet, team: defaultTeamFor(fleet), createdAt: now, updatedAt: now };
}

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
