import type { Tool, ToolResult, ToolExecutionContext, ToolRiskLevel } from './types.js';
import type { FunctionSchema } from '../providers/types.js';
import { screenPlanDays, loadSafetyProfile } from '../health/safety.js';
import { hatedInDays } from '../health/taste.js';
import { PLAN_SEED_PROPERTY, PLAN_SHELF_PROPERTIES, planShelfFrom } from '../health/plan-shelf.js';
import { checkSessionBookends } from '../health/session-bookends.js';
import type {
  HealthPlanStore,
  HealthPlanCreateInput,
  HealthPlanType,
  HealthPlanStatus,
  HealthPlanDay,
  HealthPlanExercise,
  HealthPlanMeal,
} from '../health/index.js';

/**
 * Create a new health plan (meal / fitness / combined) and save it through
 * the surface-injected `healthPlanStore`. The palette-triggered path pre-
 * classifies `type` via the directive; if invoked from chat without a
 * palette click, Ava must ask the user for type, duration and status
 * before calling this tool — there's no default status per the locked spec
 * (see COMMAND_PALETTE_PLAN.md §10).
 */
export class HealthPlanCreateTool implements Tool {
  readonly name = 'health_plan_create';
  readonly description = 'Create a health plan — meal, fitness, or combined. Saves locally to the user\'s plan library.';
  readonly riskLevel: ToolRiskLevel = 'write';
  // Plan creation writes to the operator's library and (when status=active)
  // archives existing actives — confirm before running.
  readonly requiresConfirmation = true;

  /** `shelf`: the library desk, where plans are written for the shelf. */
  constructor(private readonly opts: { shelf?: boolean } = {}) {
    if (opts.shelf) {
      const p = this.schema.parameters as { properties: Record<string, unknown> };
      p.properties = { ...p.properties, ...PLAN_SHELF_PROPERTIES, ...PLAN_SEED_PROPERTY };
    }
  }

  readonly schema: FunctionSchema = {
    name: 'health_plan_create',
    description:
      'Create a new health plan and save it to the user\'s local plan library. Three types: ' +
      '`fitness` (training only), `meal` (nutrition only), `combined` (both woven together). ' +
      'The palette-triggered flow pre-classifies `type`; if invoked from chat without a palette ' +
      'click, ask the user which type they want before calling. Always ask the user for a clear ' +
      'title and an explicit status (`draft` vs `active`) before creating — never pick on their ' +
      'behalf. Plans are 1, 3 or 7 days and you populate `days` in this same call — they are ' +
      'short enough to write in one go, and the user places the sessions on their own calendar ' +
      'afterwards. Activating archives any existing active plan of the same type, so call ' +
      'health_plan_list first — if one is running, name it and the date it runs to, and ask ' +
      'whether to follow it or replace it. If nothing of that type is active, say nothing ' +
      'about conflicts and just build it.',
    parameters: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['fitness', 'meal', 'combined'],
          description: 'Plan type. fitness = training only; meal = nutrition only; combined = both.',
        },
        title: {
          type: 'string',
          description: 'Short user-facing title for the plan (e.g. "4-week cut", "First 5k").',
        },
        duration_days: {
          type: 'number',
          enum: [1, 3, 7],
          description:
            'Length of the plan in days: 1 (a single session), 3, or 7. Matches the curated ' +
            'shelf. Longer programmes are not written as one plan — the user places these on ' +
            'their calendar and starts the next when they are ready.',
        },
        any_exercise: {
          type: 'boolean',
          description:
            'Exercises they hate (from their profile) are refused. Set true ONLY when they asked for one themselves.',
        },
        start_date: {
          type: 'string',
          description:
            'YYYY-MM-DD — the day the plan begins. An active plan with no date given '
            + 'starts TODAY, so pass one whenever the user names a day. Call get_datetime '
            + 'and compute it rather than guessing what tomorrow is.',
        },
        goal: {
          type: 'string',
          description: 'Optional free-text goal — what the user wants to achieve (e.g. "lose 4kg", "first 5k").',
        },
        status: {
          type: 'string',
          enum: ['draft', 'active'],
          description:
            'Initial status. `draft` saves without starting; `active` begins today and archives ' +
            'any existing active plan. ASK the user which they want — never default.',
        },
        days: {
          type: 'array',
          description:
            'The days themselves, indexed 1..duration_days. Fill them in THIS call — at 7 ' +
            'days or fewer a plan is short enough to write in one go, and a skeleton with no ' +
            'days in it is not something anybody can look at and agree to. Mark days off as ' +
            'kind "rest": recovery is part of the prescription, not a gap in it.',
          items: {
            type: 'object',
            properties: {
              day_index: { type: 'number', description: '1-based day index within the plan.' },
              kind: { type: 'string', enum: ['training', 'rest', 'active_recovery'] },
              title: { type: 'string', description: 'e.g. "Upper body", "Long run", "Rest day".' },
              training: {
                type: 'array',
                description: 'Training exercises for the day. Empty on rest or meal-only plans.',
                items: {
                  type: 'object',
                  properties: {
                    ref: {
                      type: 'object',
                      description: 'Optional catalogue link from health_catalogue_search (kind=exercise). Set this when picking from the library so the UI can render technique guides and demos.',
                      properties: { slug: { type: 'string', description: 'Slug from a health_catalogue_search result.' } },
                      required: ['slug'],
                    },
                    name: { type: 'string' },
                    sets: { type: 'number' },
                    reps: { type: 'string', description: '"8-12", "AMRAP", "30s" — free-form.' },
                    weight: { type: 'string', description: '"bodyweight", "60kg", "RPE 7".' },
                    rest_seconds: { type: 'number' },
                    tempo: { type: 'string' },
                    notes: { type: 'string' },
                  },
                  required: ['name'],
                },
              },
              meals: {
                type: 'array',
                description: 'Meals for the day. Empty on fitness-only plans.',
                items: {
                  type: 'object',
                  properties: {
                    ref: {
                      type: 'object',
                      description: 'Optional catalogue link from health_catalogue_search (kind=recipe). Set this when picking from the library — the UI derives nutrition live from recipe per-serving × `servings`, so leave calories/protein_g/carbs_g/fat_g null when ref is set.',
                      properties: { slug: { type: 'string', description: 'Slug from a health_catalogue_search result.' } },
                      required: ['slug'],
                    },
                    slot: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack'] },
                    name: { type: 'string' },
                    servings: { type: 'number' },
                    calories: { type: 'number' },
                    protein_g: { type: 'number' },
                    carbs_g: { type: 'number' },
                    fat_g: { type: 'number' },
                    cook_time_minutes: { type: 'number', description: "The recipe's real cook/prep time in minutes. Set it to show the meal fits the user's cooking-time ceiling for that slot." },
                    notes: { type: 'string' },
                  },
                  required: ['slot', 'name'],
                },
              },
              notes: { type: 'string' },
            },
            required: ['day_index', 'kind'],
          },
        },
      },
      required: ['type', 'title', 'duration_days', 'status'],
    },
  };

  /**
   * Before they are asked: the plan is checked against their hard rules, so a
   * plan that breaks one goes back to Ava to fix and is never put in front of
   * them. What passes is handed to the preview — the whole plan, plus what is
   * worth knowing (12 Nov 2026: "so they can view each day").
   */
  async precheck(args: Record<string, unknown>, context: ToolExecutionContext): Promise<
    { ok: true; review: PlanReview } | { ok: false; output: string }
  > {
    const invalid = validateCreateArgs(args);
    if (invalid) return { ok: false, output: invalid };
    const days = daysFrom(args);
    const review: PlanReview = {
      type: args.type as HealthPlanType,
      title: String(args.title).trim(),
      duration_days: args.duration_days as number,
      status: args.status as HealthPlanStatus,
      start_date: typeof args.start_date === 'string' ? args.start_date : null,
      days: days ?? [],
      cautions: [], unverified: [], unknown: [],
      unchecked: [...new Set((days ?? []).flatMap((d) => [
        ...(d.training ?? []).filter((e) => !e.ref?.slug).map((e) => e.name),
        ...(d.meals ?? []).filter((m) => !m.ref?.slug).map((m) => m.name),
      ]))],
    };
    if (days?.length) {
      const hated = await refuseHated(days, args);
      if (hated) return { ok: false, output: `${hated}\n(They have not seen this plan: it was stopped before it reached them.)` };
      const screen = await screenPlanDays(days, { fetchImpl: context.sharedState?.fetchImpl as typeof fetch | undefined });
      if (!screen.ok) return { ok: false, output: `${screen.message}\n(They have not seen this plan: it was stopped before it reached them.)` };
      // Every training day: warm-up first, cool-down last (5 Dec 2026).
      const ends = await checkSessionBookends(days, { fetchImpl: context.sharedState?.fetchImpl as typeof fetch | undefined });
      if (!ends.ok) return { ok: false, output: `${ends.message}\n(They have not seen this plan: it was stopped before it reached them.)` };
      const r = screen.report;
      if (r) {
        review.cautions = r.warnings.map((w) => ({ slug: w.slug, name: w.name ?? w.slug, reasons: w.reasons, alternatives: w.alternatives ?? [] }));
        review.unverified = r.unverified;
        review.unknown = r.unknown;
      }
    }
    return { ok: true, review };
  }

  deniedMessage(reason: string | null): string {
    return reason
      ? `Nothing was saved. They looked at the plan and asked for changes: "${reason}"\n` +
        'Make exactly those changes (health_catalogue_search for any swap), keep everything else as it was, ' +
        'and call health_plan_create again with the WHOLE revised plan — they will see it again before it is saved. ' +
        'Say in one short line what you changed. If what they asked is unclear, ask first.'
      : 'Nothing was saved: they chose not to keep this plan. Do not save it another way. Ask, briefly, what they would like instead.';
  }

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const store = context.sharedState?.healthPlanStore as HealthPlanStore | undefined;
    if (!store) {
      return {
        success: false,
        output: 'Health plan storage is not available in this context. The host must inject `healthPlanStore` into shared state.',
      };
    }

    const type = args.type as HealthPlanType | undefined;
    const title = (args.title as string | undefined)?.trim();
    const duration_days = args.duration_days as number | undefined;
    const status = args.status as HealthPlanStatus | undefined;
    const goal = ((args.goal as string | undefined)?.trim()) || null;

    if (!type || !['fitness', 'meal', 'combined'].includes(type)) {
      return { success: false, output: 'Missing or invalid `type` (must be fitness | meal | combined).' };
    }
    if (!title) return { success: false, output: 'Missing required field: `title`.' };
    if (!duration_days || ![1, 3, 7].includes(duration_days)) {
      return { success: false, output: 'Invalid `duration_days` — must be 1, 3 or 7.' };
    }
    if (!status || !['draft', 'active'].includes(status)) {
      return { success: false, output: 'Missing or invalid `status` (must be `draft` or `active`). Ask the user explicitly — there is no default.' };
    }

    // Optional initial fill — normalise loose tool output into typed days.
    let days: HealthPlanDay[] | undefined;
    if (Array.isArray(args.days)) {
      days = (args.days as unknown[])
        .map((d) => normaliseDay(d))
        .filter((d): d is HealthPlanDay => d !== null);
      if (days.length === 0) days = undefined;
    }

    if (days) {
      const hated = await refuseHated(days, args);
      if (hated) return { success: false, output: hated };
    }

    // No inline days → generate the whole plan server-side via the injected
    // generator (the surface calls POST /api/health/generate/plan, which
    // returns the days — on the user's own key now; there are no credits). This replaces the old turn-by-turn fill. Falls
    // back to a blank skeleton (agent fills with health_plan_update_day) if no
    // generator is wired into shared state.
    if (!days) {
      const gen = context.sharedState?.generateHealthPlanDays as
        | ((i: { type: HealthPlanType; duration_days: number; goal: string | null; title: string })
            => Promise<{ days: HealthPlanDay[] } | null>)
        | undefined;
      if (typeof gen === 'function') {
        try {
          const result = await gen({ type, duration_days, goal, title });
          if (result?.days?.length) {
            days = result.days;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return { success: false, output: `Couldn't build the plan: ${msg}` };
        }
      }
    }

    // A date the store cannot read becomes null, which silently unschedules the
    // plan — worse than refusing, because it looks like it worked.
    let start_date: string | undefined;
    if (args.start_date !== undefined && args.start_date !== null) {
      const d = String(args.start_date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) {
        return { success: false, output: `Invalid \`start_date\` "${d}" — must be YYYY-MM-DD. Call get_datetime and compute the date rather than guessing.` };
      }
      start_date = d;
    }

    // Their hard rules — allergens, diets, injuries, kit — checked in code
    // before anything is saved (Part 1, 11 Nov 2026). Until now a plan built
    // here was checked only by a line in the prompt. Safety lives in
    // core/src/health/safety.ts; a breach refuses the whole save.
    let safetyNote = '';
    if (days?.length) {
      const screen = await screenPlanDays(days, { fetchImpl: context.sharedState?.fetchImpl as typeof fetch | undefined });
      if (!screen.ok) return { success: false, output: screen.message };
      safetyNote = screen.message;
      const ends = await checkSessionBookends(days, { fetchImpl: context.sharedState?.fetchImpl as typeof fetch | undefined });
      if (!ends.ok) return { success: false, output: ends.message };
      if (ends.message) safetyNote = [safetyNote, ends.message].filter(Boolean).join('\n');
    }

    const input: HealthPlanCreateInput = { type, title, goal, duration_days, status, days, start_date };
    if (this.opts.shelf) input.shelf = { ...planShelfFrom(args), seed_id: typeof args.seed_id === 'string' ? args.seed_id : null };

    try {
      const created = await store.create(input);
      const parts = [
        `Plan created: "${created.title}" (${created.type}, ${created.duration_days} days, ${created.status}). plan_id: ${created.id}.`,
      ];
      if (created.filled_days > 0) {
        parts.push(`${created.filled_days} day${created.filled_days === 1 ? '' : 's'} filled.`);
      }
      const remaining = created.duration_days - created.filled_days;
      if (remaining > 0) {
        parts.push(
          `${remaining} day${remaining === 1 ? '' : 's'} blank — use \`health_plan_update_day\` ` +
          `with that plan_id to fill them.`,
        );
      }
      if (created.note) parts.push(`\n${created.note}`);
      if (safetyNote) parts.push(`\n${safetyNote}`);
      return {
        success: true,
        output: parts.join(' '),
        metadata: {
          plan_id: created.id,
          type: created.type,
          status: created.status,
          duration_days: created.duration_days,
          filled_days: created.filled_days,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, output: `Failed to create plan: ${msg}` };
    }
  }
}

// ─── The preview's shape, and the checks both paths share ────────────────────

/** What the person sees before the plan is saved (both apps' PlanReview). */
export interface PlanReview {
  type: HealthPlanType;
  title: string;
  duration_days: number;
  status: HealthPlanStatus;
  start_date: string | null;
  days: HealthPlanDay[];
  cautions: Array<{ slug: string; name: string; reasons: string[]; alternatives: Array<{ slug: string; name: string }> }>;
  /** Allergens the library cannot confirm a dish is free from. */
  unverified: string[];
  /** Library slugs that were not found, so not checked. */
  unknown: string[];
  /** Written in without a library entry, so not checked. */
  unchecked: string[];
}

/**
 * Exercises they hate do not go in a plan unless they asked for one
 * (22 Dec 2026). Checked in code on every save Ava makes, like the hard rules,
 * with `any_exercise` as the way past it. One the day `already` holds stays:
 * they chose it, and changing a meal must not cost them it. Null when there is nothing to stop.
 */
export async function refuseHated(days: HealthPlanDay[], args: Record<string, unknown>, already: readonly string[] = []): Promise<string | null> {
  if (args.any_exercise === true) return null;
  const hated = hatedInDays(days, (await loadSafetyProfile()).taste).filter((n) => !already.includes(n));
  return hated.length
    ? `Nothing was saved. They hate these, from their profile: ${hated.join(', ')}. Swap each for something that does the same job (health_catalogue_search leaves them out), then save again. Only if they asked for one themselves: save with any_exercise: true.`
    : null;
}

function validateCreateArgs(args: Record<string, unknown>): string | null {
  const type = args.type;
  if (typeof type !== 'string' || !['fitness', 'meal', 'combined'].includes(type)) return 'Missing or invalid `type` (must be fitness | meal | combined).';
  if (typeof args.title !== 'string' || !args.title.trim()) return 'Missing required field: `title`.';
  if (typeof args.duration_days !== 'number' || ![1, 3, 7].includes(args.duration_days)) return 'Invalid `duration_days` — must be 1, 3 or 7.';
  if (typeof args.status !== 'string' || !['draft', 'active'].includes(args.status)) return 'Missing or invalid `status` (must be `draft` or `active`). Ask the user explicitly — there is no default.';
  return null;
}

function daysFrom(args: Record<string, unknown>): HealthPlanDay[] | undefined {
  if (!Array.isArray(args.days)) return undefined;
  const days = (args.days as unknown[]).map((d) => normaliseDay(d)).filter((d): d is HealthPlanDay => d !== null);
  return days.length ? days : undefined;
}

// ─── Day-shape normalisers ───────────────────────────────────────────────────
// The model's tool output is `Record<string, unknown>`. Coerce it into the
// canonical core types — drop entries we can't validate; mint ids the adapter
// would otherwise have to back-fill.

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `hp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function normaliseExercise(raw: unknown): HealthPlanExercise | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.trim() : '';
  if (!name) return null;
  let ref: HealthPlanExercise['ref'] = null;
  if (r.ref && typeof r.ref === 'object') {
    const rr = r.ref as Record<string, unknown>;
    const slug = typeof rr.slug === 'string' ? rr.slug.trim() : '';
    if (slug) ref = { kind: 'exercise', slug };
  }
  return {
    id: newId(),
    ref,
    name,
    sets: typeof r.sets === 'number' ? r.sets : null,
    reps: typeof r.reps === 'string' ? r.reps : null,
    weight: typeof r.weight === 'string' ? r.weight : null,
    rest_seconds: typeof r.rest_seconds === 'number' ? r.rest_seconds : null,
    tempo: typeof r.tempo === 'string' ? r.tempo : null,
    notes: typeof r.notes === 'string' ? r.notes : null,
  };
}

function normaliseMeal(raw: unknown): HealthPlanMeal | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const slot = typeof r.slot === 'string' && ['breakfast', 'lunch', 'dinner', 'snack'].includes(r.slot)
    ? (r.slot as HealthPlanMeal['slot'])
    : null;
  const name = typeof r.name === 'string' ? r.name.trim() : '';
  if (!slot || !name) return null;
  let ref: HealthPlanMeal['ref'] = null;
  if (r.ref && typeof r.ref === 'object') {
    const rr = r.ref as Record<string, unknown>;
    const slug = typeof rr.slug === 'string' ? rr.slug.trim() : '';
    if (slug) ref = { kind: 'recipe', slug };
  }
  return {
    id: newId(),
    ref,
    slot,
    name,
    servings: typeof r.servings === 'number' ? r.servings : null,
    calories: typeof r.calories === 'number' ? r.calories : null,
    protein_g: typeof r.protein_g === 'number' ? r.protein_g : null,
    carbs_g: typeof r.carbs_g === 'number' ? r.carbs_g : null,
    fat_g: typeof r.fat_g === 'number' ? r.fat_g : null,
    cook_time_minutes: typeof r.cook_time_minutes === 'number' ? r.cook_time_minutes : null,
    notes: typeof r.notes === 'string' ? r.notes : null,
  };
}

function normaliseDay(raw: unknown): HealthPlanDay | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const day_index = typeof r.day_index === 'number' && r.day_index >= 1 ? r.day_index : null;
  const kind = typeof r.kind === 'string' && ['training', 'rest', 'active_recovery'].includes(r.kind)
    ? (r.kind as HealthPlanDay['kind'])
    : null;
  if (day_index === null || kind === null) return null;
  return {
    day_index,
    kind,
    title: typeof r.title === 'string' ? r.title.trim() || null : null,
    training: Array.isArray(r.training)
      ? (r.training as unknown[]).map(normaliseExercise).filter((x): x is HealthPlanExercise => x !== null)
      : [],
    meals: Array.isArray(r.meals)
      ? (r.meals as unknown[]).map(normaliseMeal).filter((m): m is HealthPlanMeal => m !== null)
      : [],
    notes: typeof r.notes === 'string' ? r.notes.trim() || null : null,
  };
}

// Re-export the normalisers so health_plan_update_day can share them.
export { normaliseDay, normaliseExercise, normaliseMeal };
