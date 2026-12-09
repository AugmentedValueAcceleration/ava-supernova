/* ── Settings → Fleets, for both apps (plan 2026-12-09-custom-fleets, part 4) ──
 *
 * One place for what the builder shows and does, so the extension and the IDE
 * can't drift: the extension's dashboard and the IDE's sidecar each hand in
 * the keys they hold and the local models they know, and post the result.
 */

import type { ModelDefinition } from '../core/types.js';
import type { TaskCategory } from './types.js';
import { ALL_MODELS } from '../providers/catalog.js';
import { readCustomFleetsStrict as readCustomFleets, saveCustomFleets, newCustomFleet, type CustomFleet } from './custom-fleets.js';
import { FLEET_SEATS, FLEET_OVERRIDE_TASKS, type FleetSeat } from './fleet-shape.js';
import { COPYABLE_FLEETS, builtInFleetTemplate, suggestFleet, type CopyableFleet, type FleetTemplate } from './fleet-templates.js';
import type { ListedModel } from './fleet-checks.js';
import { rollForwardFleet, type FleetRetirement } from './fleet-retirements.js';
import { parseFleetText, matchLocalModels, type SharedFleet, type LocalMatch } from './fleet-share.js';

/** The key names the apps store, where they differ from the catalogue's. */
const KEY_ALIASES: Record<string, string> = { glm: 'zhipu', moonshot: 'kimi' };

/** Every model a seat could take: the catalogue, available where you hold the key, then your local models. */
export function fleetSeatModels(keyedProviders: Iterable<string>, local: readonly ModelDefinition[] = []): ListedModel[] {
  const keyed = new Set([...keyedProviders].map((k) => KEY_ALIASES[k.toLowerCase()] ?? k.toLowerCase()));
  const cloud = Object.entries(ALL_MODELS).flatMap(([provider, models]) =>
    models.filter((m) => !m.disabled).map((m) => ({ ...m, provider, available: keyed.has(provider) })));
  const seen = new Set<string>();
  const mine = local
    .filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)))
    .map((m) => ({ ...m, provider: 'generic', available: true }));
  return [...cloud, ...mine];
}

/** Everything the builder shows. */
export interface FleetsState {
  fleets: CustomFleet[];
  models: ListedModel[];
  /** Maestro, Supernova and Aurora as fleets of your own, to copy. */
  templates: Record<CopyableFleet, FleetTemplate>;
  /** Ava's suggestion from what you hold; null when nothing can coordinate. */
  suggestion: FleetTemplate | null;
  /** By fleet id: retired models moved to their replacement, shown until the fleet is next saved. */
  retired: Record<string, FleetRetirement[]>;
}

export function fleetsState(models: ListedModel[]): FleetsState {
  const templates = Object.fromEntries(COPYABLE_FLEETS.map((f) => [f, builtInFleetTemplate(f)])) as Record<CopyableFleet, FleetTemplate>;
  const rolled = readCustomFleets().map(rollForwardFleet);
  const retired = Object.fromEntries(rolled.filter((r) => r.retired.length).map((r) => [r.fleet.id, r.retired]));
  return { fleets: rolled.map((r) => r.fleet), models, templates, suggestion: suggestFleet(models), retired };
}

export type FleetStart = CopyableFleet | 'suggest' | 'empty';

/** A new fleet from a starting point, saved. Returns it, so the screen can open it. */
export async function createCustomFleet(name: string, from: FleetStart, models: readonly ListedModel[]): Promise<CustomFleet> {
  const t: FleetTemplate | null = from === 'empty' ? null
    : from === 'suggest' ? suggestFleet(models)
    : builtInFleetTemplate(from);
  const fleet = newCustomFleet(name.trim() || 'My fleet', t?.seats ?? {}, t?.overrides);
  await saveCustomFleets([...readCustomFleets(), fleet]);
  return fleet;
}

/** Save an edited fleet over the one with its id; its id and creation date are kept. */
export async function updateCustomFleet(edit: Pick<CustomFleet, 'id' | 'name' | 'seats' | 'team'> & { goodFor?: string; overrides?: Partial<Record<TaskCategory, string>> }): Promise<void> {
  const fleets = readCustomFleets();
  const at = fleets.findIndex((f) => f.id === edit.id);
  if (at < 0) throw new Error('That fleet no longer exists.');
  const seats = Object.fromEntries(FLEET_SEATS.map((s) => [s, edit.seats?.[s] || null])) as Record<FleetSeat, string | null>;
  const overrides = Object.fromEntries(FLEET_OVERRIDE_TASKS.filter((t) => edit.overrides?.[t]).map((t) => [t, edit.overrides![t]!]));
  fleets[at] = {
    ...fleets[at],
    name: edit.name.trim() || fleets[at].name,
    ...(edit.goodFor?.trim() ? { goodFor: edit.goodFor.trim() } : { goodFor: undefined }),
    seats,
    overrides: Object.keys(overrides).length ? overrides : undefined,
    team: edit.team === true,
    updatedAt: new Date().toISOString(),
  };
  await saveCustomFleets(fleets);
}

export async function deleteCustomFleet(id: string): Promise<void> {
  await saveCustomFleets(readCustomFleets().filter((f) => f.id !== id));
}

// ── Import (part 6): a fleet shared as text ─────────────────────────────────

/** What a pasted fleet becomes on this computer, before it is saved. */
export interface FleetImportPreview {
  /** Null when the text isn't a fleet. */
  fleet: SharedFleet | null;
  /** Each local model it names, and what it is here (null: not on this computer). */
  local: LocalMatch[];
  /** Retired cloud models moved to their replacement. */
  retired: FleetRetirement[];
}

/** Read a pasted fleet, match its local models to yours and move retired cloud ones on. Saves nothing. */
export function previewFleetImport(text: string, models: readonly ListedModel[]): FleetImportPreview {
  const parsed = parseFleetText(text);
  if (!parsed) return { fleet: null, local: [], retired: [] };
  const { fleet: matched, local } = matchLocalModels(parsed, models);
  const rolled = rollForwardFleet({ ...matched, id: '', createdAt: '', updatedAt: '' });
  const { seats, overrides } = rolled.fleet;
  return { fleet: { ...matched, seats, overrides: overrides ?? {} }, local, retired: rolled.retired };
}

/** Save an imported fleet as a new one of yours. A name you already use gets a number. */
export async function importCustomFleet(shared: SharedFleet): Promise<CustomFleet> {
  const fleets = readCustomFleets();
  const base = String(shared.name ?? '').trim().slice(0, 60) || 'My fleet';
  const taken = new Set(fleets.map((f) => f.name.toLowerCase()));
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})`;
  const fleet = { ...newCustomFleet(name, shared.seats ?? {}, shared.overrides), team: shared.team === true };
  if (shared.goodFor?.trim()) fleet.goodFor = shared.goodFor.trim().slice(0, 120);
  await saveCustomFleets([...fleets, fleet]);
  return fleet;
}
