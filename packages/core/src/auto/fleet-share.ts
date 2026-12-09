/* ── A fleet as text, and back (plan 2026-12-09-custom-fleets, part 6) ────────
 *
 * His call (9 Dec): sharing is TEXT. "Copy as text" writes a fleet as a few
 * readable lines anyone can paste into Discord; import reads those lines back.
 * No file, no link. The text carries only names and model ids: never a key, a
 * server address or anything personal.
 *
 * The line labels are a fixed format, in English, so a fleet written in one
 * language imports in every other. Each model is written with its id in
 * brackets at the end of its line; that is what import reads, so the name in
 * front can be anything.
 *
 * Local model names differ between servers (`qwen3:8b` in Ollama is
 * `qwen/qwen3-8b` in LM Studio), so import matches a local model by its
 * family and size when the exact name isn't on this computer.
 *
 * Pure: browser-safe (`@ava/core/fleets`), no files.
 */

import type { TaskCategory } from './types.js';
import { FLEET_SEATS, FLEET_OVERRIDE_TASKS, isLocalModelKey, type CustomFleet, type FleetSeat } from './fleet-shape.js';
import { findListedModel, type ListedModel } from './fleet-checks.js';

export const FLEET_TEXT_HEADER = 'Ava fleet';

const SEAT_LABEL: Record<FleetSeat, string> = { coordinator: 'Coordinator', builder: 'Builder', vision: 'Vision', quick: 'Quick' };
const TASK_LABEL: Record<string, string> = {
  coding: 'Coding', vision: 'Pictures', image_gen: 'Image making', design: 'Design', planning: 'Planning',
  chat: 'Chat', brainstorm: 'Brainstorming', security: 'Security', teach: 'Teaching', long_context: 'Long documents',
};

/** What a shared fleet carries: no id, no dates. */
export interface SharedFleet {
  name: string;
  goodFor?: string;
  seats: Record<FleetSeat, string | null>;
  overrides: Partial<Record<TaskCategory, string>>;
  team: boolean;
}

const LOCAL_ID = (key: string) => key.slice(key.indexOf(':') + 1);

function modelLine(label: string, key: string | null | undefined, models: readonly ListedModel[]): string {
  if (!key) return `${label}: empty`;
  const m = findListedModel(models, key);
  const name = m?.name ?? (isLocalModelKey(key) ? LOCAL_ID(key) : key);
  return `${label}: ${name}${isLocalModelKey(key) ? ', local' : ''} (${key})`;
}

/** The fleet as text, ready to paste anywhere. */
export function fleetToText(fleet: Pick<CustomFleet, 'name' | 'goodFor' | 'seats' | 'overrides' | 'team'>, models: readonly ListedModel[]): string {
  const lines = [`${FLEET_TEXT_HEADER}: ${fleet.name}`];
  if (fleet.goodFor?.trim()) lines.push(`Good for: ${fleet.goodFor.trim()}`);
  for (const s of FLEET_SEATS) lines.push(modelLine(SEAT_LABEL[s], fleet.seats[s], models));
  for (const t of FLEET_OVERRIDE_TASKS) {
    const key = fleet.overrides?.[t];
    if (key) lines.push(modelLine(TASK_LABEL[t], key, models));
  }
  lines.push(`Specialist team: ${fleet.team ? 'on' : 'off'}`);
  return lines.join('\n');
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const SEAT_BY_LABEL = new Map(FLEET_SEATS.map((s) => [norm(SEAT_LABEL[s]), s]));
const TASK_BY_LABEL = new Map(FLEET_OVERRIDE_TASKS.map((t) => [norm(TASK_LABEL[t]), t]));
const KEY_AT_END = /\(\s*([a-z0-9_-]+:[^()\s][^()]*?)\s*\)\s*$/i;

/**
 * Read a shared fleet back. Lines it doesn't know are skipped (a pasted
 * Discord message may have chat around it, or bullets and bold in front).
 * Null when the text isn't a fleet.
 */
export function parseFleetText(text: string): SharedFleet | null {
  let name: string | null = null;
  let goodFor: string | undefined;
  let team: boolean | null = null;
  const seats = Object.fromEntries(FLEET_SEATS.map((s) => [s, null])) as Record<FleetSeat, string | null>;
  const overrides: Partial<Record<TaskCategory, string>> = {};
  let seen = 0;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    // Markdown a chat app may add: bullets, quotes, bold, code ticks.
    const line = raw.replace(/^[\s>*•\-`]+/, '').replace(/[*`_]+(?=\s*:)/, '').replace(/`+\s*$/, '').trim();
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    const label = norm(line.slice(0, colon).replace(/[*_]/g, ''));
    const value = line.slice(colon + 1).replace(/^[\s*_]+/, '').trim();
    if (label === norm(FLEET_TEXT_HEADER)) { name = value.slice(0, 60) || null; continue; }
    if (name === null) continue; // nothing counts before the header
    if (label === 'good for') { goodFor = value.slice(0, 120) || undefined; continue; }
    if (label === 'specialist team') { team = /^on\b/i.test(value); continue; }
    const seat = SEAT_BY_LABEL.get(label);
    const task = seat ? undefined : TASK_BY_LABEL.get(label);
    if (!seat && !task) continue;
    const key = KEY_AT_END.exec(value)?.[1] ?? null;
    if (seat) { seats[seat] = key; seen++; } else if (task && key) { overrides[task] = key; seen++; }
  }
  if (!name || !seen) return null;
  const any = [...Object.values(seats), ...Object.values(overrides)].some(Boolean);
  if (!any) return null;
  return { name, ...(goodFor ? { goodFor } : {}), seats, overrides, team: team ?? false };
}

// ── Local models across servers ─────────────────────────────────────────────

/** Tokens that say how a model was packed or tuned, not which model it is. */
const PACKING = /^(instruct|it|chat|latest|gguf|ggml|mlx|awq|gptq|exl2|fp\d+|bf16|f16|f32|int\d+|\d+bit|q\d.*|iq\d.*|k|m|s|l|xs|xl|ud|a\d+(\.\d+)?b)$/;
const SIZE = /^(\d+x)?\d+(\.\d+)?b$/;

/** Family and size of a local model, from its name on any server: `qwen3:8b` and `qwen/qwen3-8b` are both qwen3, 8b. */
export function localModelSignature(id: string): { family: string; size: string | null } {
  const last = id.toLowerCase().split('/').pop() ?? '';
  const tokens = last.replace(/\.gguf$/, '').split(/[:\-_\s]+/).filter(Boolean);
  let size: string | null = null;
  const family: string[] = [];
  for (const t of tokens) {
    if (!size && SIZE.test(t)) { size = t; continue; }
    if (PACKING.test(t)) continue;
    family.push(t);
  }
  return { family: family.join(''), size };
}

/** One local model a shared fleet names, and what it is on this computer. */
export interface LocalMatch {
  /** The key in the shared text. */
  from: string;
  /** The key on this computer: the same, one of the same family and size, or null when it isn't here. */
  to: string | null;
  family: string;
  size: string | null;
}

/**
 * Put this computer's local models in the shared fleet's local seats: the
 * exact name if you have it, else a model of the same family and size. A
 * model you don't have keeps its name, so the checks say which to download.
 */
export function matchLocalModels(shared: SharedFleet, models: readonly ListedModel[]): { fleet: SharedFleet; local: LocalMatch[] } {
  const mine = models.filter((m) => m.provider === 'generic');
  const found = new Map<string, LocalMatch>();
  const map = (key: string | null | undefined): string | null => {
    if (!key) return key ?? null;
    if (!isLocalModelKey(key)) return key;
    let m = found.get(key);
    if (!m) {
      const sig = localModelSignature(LOCAL_ID(key));
      const exact = mine.find((x) => `generic:${x.id}` === key);
      const same = exact ?? mine.find((x) => {
        const s = localModelSignature(x.id);
        return s.family === sig.family && s.size === sig.size && !!sig.family;
      });
      m = { from: key, to: same ? `generic:${same.id}` : null, ...sig };
      found.set(key, m);
    }
    return m.to ?? key;
  };
  const seats = Object.fromEntries(FLEET_SEATS.map((s) => [s, map(shared.seats[s])])) as Record<FleetSeat, string | null>;
  const overrides = Object.fromEntries(Object.entries(shared.overrides).map(([t, k]) => [t, map(k)!])) as Partial<Record<TaskCategory, string>>;
  return { fleet: { ...shared, seats, overrides }, local: [...found.values()] };
}
