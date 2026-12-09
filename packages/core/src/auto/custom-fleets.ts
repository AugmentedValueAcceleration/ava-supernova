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
import {
  FLEET_SEATS, FLEET_OVERRIDE_TASKS, isCustomFleetId, customFleetIdFromKey, defaultTeamFor,
  type CustomFleet, type FleetSeat,
} from './fleet-shape.js';

export * from './fleet-shape.js';
import { rollForwardFleet } from './fleet-retirements.js';

interface FleetsFile { version: 1; fleets: CustomFleet[] }

export const fleetsFile = () => process.env.AVA_FLEETS_FILE || join(AVA_HOME, 'fleets.json');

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
  try {
    // Retired cloud models already moved on (fleet-retirements), so the
    // router and the model lists use what actually runs.
    return readCustomFleetsStrict().map((f) => rollForwardFleet(f).fleet);
  } catch {
    return [];
  }
}

/** The saved fleets, throwing when the file is there but can't be read, so
 *  an edit never writes over fleets that are only damaged. */
export function readCustomFleetsStrict(): CustomFleet[] {
  const file = fleetsFile();
  if (!existsSync(file)) return [];
  return clean((JSON.parse(readFileSync(file, 'utf-8')) as Partial<FleetsFile>).fleets);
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

/** A new fleet, ready to save. */
export function newCustomFleet(name: string, seats: Partial<Record<FleetSeat, string | null>> = {}, overrides?: Partial<Record<TaskCategory, string>>): CustomFleet {
  const now = new Date().toISOString();
  const filled = Object.fromEntries(FLEET_SEATS.map((s) => [s, seats[s] ?? null])) as Record<FleetSeat, string | null>;
  const fleet = { seats: filled, ...(overrides && Object.keys(overrides).length ? { overrides } : {}) };
  return { id: `fleet-${randomUUID().slice(0, 8)}`, name: name.trim(), ...fleet, team: defaultTeamFor(fleet), createdAt: now, updatedAt: now };
}

