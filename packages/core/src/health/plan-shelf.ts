/**
 * What the library desk adds to the plan tools (22 Dec 2026).
 *
 * In the hub's Gym, Ava writes ready-made plans for strangers, and those need
 * a line for the card, a level and a focus. In everyone's Health room the same
 * tools save a person's own plan, where these fields would only be noise. So
 * the tools take them as an option, and only the desk turns it on.
 */
import { EXERCISE_BODY_PARTS } from './exercise-shelves.js';
import type { PlanShelfFields } from './types.js';

export const PLAN_LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
const FOCUS = EXERCISE_BODY_PARTS.map((b) => b.slug as string);

export const PLAN_SHELF_PROPERTIES = {
  summary: {
    type: 'string',
    description: 'One plain sentence for the card: who the plan is for and what it does. No hype.',
  },
  level: { type: 'string', enum: [...PLAN_LEVELS], description: 'Who can start it.' },
  focus: {
    type: 'array', items: { type: 'string', enum: FOCUS },
    description: 'The body parts it leans towards. Read from what you programmed, not from the title.',
  },
};

export const PLAN_SEED_PROPERTY = {
  seed_id: { type: 'string', description: 'If written from a plan seed, its id, so the seed leaves the list.' },
};

/** Tidy what the model sent. Unknown values are dropped, never stored. */
export function planShelfFrom(args: Record<string, unknown>): PlanShelfFields {
  const out: PlanShelfFields = {};
  if (typeof args.summary === 'string' && args.summary.trim()) out.summary = args.summary.trim().slice(0, 240);
  const level = PLAN_LEVELS.find((l) => l === args.level);
  if (level) out.level = level;
  const focus = (Array.isArray(args.focus) ? args.focus : typeof args.focus === 'string' ? args.focus.split(',') : [])
    .map((f) => String(f).trim()).filter((f) => FOCUS.includes(f));
  if (focus.length) out.focus = [...new Set(focus)];
  return out;
}
