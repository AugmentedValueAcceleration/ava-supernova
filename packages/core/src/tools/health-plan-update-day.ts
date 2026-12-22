import type { Tool, ToolResult, ToolExecutionContext, ToolRiskLevel } from './types.js';
import type { FunctionSchema } from '../providers/types.js';
import type { HealthPlanStore, HealthPlanDay } from '../health/index.js';
import { normaliseDay } from './health-plan-create.js';
import { screenPlanDays } from '../health/safety.js';
import { refuseHated } from './health-plan-create.js';
import { checkSessionBookends } from '../health/session-bookends.js';

/**
 * Update or fill one day of an existing health plan. Used after
 * `health_plan_create` to iterate day-by-day on longer plans without one
 * mega-call. Not confirmation-gated — the plan itself was confirmed at
 * creation; per-day fills should not spam the operator with approvals.
 * See COMMAND_PALETTE_PLAN.md §10.
 */
export class HealthPlanUpdateDayTool implements Tool {
  readonly name = 'health_plan_update_day';
  readonly description = 'Fill or update one day of an existing health plan.';
  readonly riskLevel: ToolRiskLevel = 'write';
  // Plan creation already passed a confirmation gate. Per-day edits would
  // otherwise prompt the operator dozens of times for a 28-day fill.
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'health_plan_update_day',
    description:
      'Fill or update one day of an existing health plan. Call after `health_plan_create` to ' +
      'change a single day of an existing plan without rewriting it. Pass the `plan_id` returned by ' +
      'create and the 1-based `day_index` you are filling. Replaces the existing entry for ' +
      'that day.',
    parameters: {
      type: 'object',
      properties: {
        plan_id: { type: 'string', description: 'The id returned by health_plan_create.' },
        day_index: { type: 'number', description: '1-based day index within the plan.' },
        kind: { type: 'string', enum: ['training', 'rest', 'active_recovery'] },
        title: { type: 'string', description: 'e.g. "Upper body", "Long run", "Rest day".' },
        training: {
          type: 'array',
          description: 'Training exercises for the day. Empty for rest / meal-only days.',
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
              reps: { type: 'string' },
              weight: { type: 'string' },
              rest_seconds: { type: 'number' },
              tempo: { type: 'string' },
              notes: { type: 'string' },
            },
            required: ['name'],
          },
        },
        meals: {
          type: 'array',
          description: 'Meals for the day. Empty for fitness-only plans.',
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
        any_exercise: {
          type: 'boolean',
          description:
            'Exercises they hate (from their profile) are refused. Set true ONLY when they asked for one themselves.',
        },
      },
      required: ['plan_id', 'day_index', 'kind'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const store = context.sharedState?.healthPlanStore as HealthPlanStore | undefined;
    if (!store) {
      return { success: false, output: 'Health plan storage is not available in this context.' };
    }

    const plan_id = (args.plan_id as string | undefined)?.trim();
    if (!plan_id) return { success: false, output: 'Missing required field: `plan_id`.' };

    // Reuse the create tool's normaliser so the shape is identical to
    // initial-fill days. Returns null when day_index/kind are missing.
    const day: HealthPlanDay | null = normaliseDay(args);
    if (!day) {
      return { success: false, output: 'Invalid day input — `day_index` (>=1) and `kind` (training | rest | active_recovery) are required.' };
    }

    try {
      // Every store refuses a day past the end of the plan, and every store
      // says so by returning the same null it uses for "no such plan". Left
      // alone, asking for day 9 of a 7-day plan tells Ava the plan does not
      // exist — so she reports it missing, or writes it again. The summary
      // carries duration_days, so the difference can be established here once
      // rather than in four adapters.
      const summary = (await store.list()).find(p => p.id === plan_id);
      if (!summary) return { success: false, output: `Plan not found: ${plan_id}` };
      if (day.day_index > summary.duration_days) {
        return {
          success: false,
          output: `Day ${day.day_index} is past the end of "${summary.title}" — it runs ${summary.duration_days} day${summary.duration_days === 1 ? '' : 's'}. Plans are 1, 3 or 7 days; to cover more, finish this one and start the next.`,
        };
      }

      const before = (await store.get?.(plan_id))?.days.find((d) => d.day_index === day.day_index);
      const hated = await refuseHated([day], args, before?.training.map((e) => e.name));
      if (hated) return { success: false, output: hated };
      // Their hard rules, checked in code before the day is saved (Part 1).
      const screen = await screenPlanDays([day], { fetchImpl: context.sharedState?.fetchImpl as typeof fetch | undefined });
      if (!screen.ok) return { success: false, output: screen.message };
      // Every training day: warm-up first, cool-down last (5 Dec 2026).
      const ends = await checkSessionBookends([day], { fetchImpl: context.sharedState?.fetchImpl as typeof fetch | undefined, resave: 'day' });
      if (!ends.ok) return { success: false, output: ends.message };

      const result = await store.updateDay(plan_id, day);
      if (!result) return { success: false, output: `Plan not found: ${plan_id}` };

      // The plan is named so a wrong plan_id shows at once (22 Dec 2026).
      const parts = [`Day ${result.day_index} of "${summary.title}" updated (${day.kind})`];
      if (day.title) parts.push(`"${day.title}"`);
      if (day.training.length > 0) parts.push(`${day.training.length} exercise${day.training.length === 1 ? '' : 's'}`);
      if (day.meals.length > 0) parts.push(`${day.meals.length} meal${day.meals.length === 1 ? '' : 's'}`);
      return {
        success: true,
        output: parts.join(' · ') + (result.note ? `\n${result.note}` : '') + (screen.message ? `\n${screen.message}` : ''),
        metadata: { plan_id: result.plan_id, day_index: result.day_index },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, output: `Failed to update day: ${msg}` };
    }
  }
}
