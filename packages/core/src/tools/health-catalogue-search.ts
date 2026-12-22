import type { Tool, ToolResult, ToolExecutionContext, ToolRiskLevel } from './types.js';
import type { FunctionSchema } from '../providers/types.js';
import { allowedCostTiers, withinBudget } from '../health/cost.js';
import { getLocale } from '../i18n/index.js';
import { RECIPE_SHELVES, isRecipeShelfSlug } from '../health/recipe-shelves.js';
import { EXERCISE_SHELVES, EXERCISE_BODY_PARTS, isExerciseShelfSlug, isExerciseBodyPartSlug } from '../health/exercise-shelves.js';
import { CUISINE_GROUPS, cuisineName, neighbourCuisines, resolveCuisines } from '../health/cuisines.js';
import { orderByPreference } from '../health/library-fit.js';
import { FEW_HOME_DISHES, orderExercises } from '../health/ways-in.js';
import { isHated } from '../health/taste.js';
import { loadSafetyProfile, hasHardRules, fetchSafetyFacts, checkRecipe, checkExercise, type SafetyResult } from '../health/safety.js';

/**
 * Search the exercise or recipe catalogue by query. Returns the canonical
 * slugs Ava passes as `ref.slug` when creating or updating plan days.
 *
 * Wraps the same endpoints the UI Plans picker already calls —
 * `/api/health/exercises` and `/api/health/recipes` — so Ava-driven and
 * UI-driven catalogue access share one path. Endpoints are anon-read
 * (RLS-gated public); using the platform key when available unlocks the
 * caller's own pending/rejected submission rows alongside the public set.
 *
 * See COMMAND_PALETTE_PLAN.md §10 (Corrective addendum).
 */

const DEFAULT_API_BASE = 'https://avasupernova.com';
const DIET_LADDER: Record<string, string[]> = {
  vegan:        ['vegan'],
  vegetarian:   ['vegetarian', 'vegan'],
  pescatarian:  ['pescatarian', 'vegetarian', 'vegan'],
  // No restriction at all — the whole library is fair game, so send no filter
  // rather than the 'omnivore' tag, which would exclude every vegan dish.
  omnivore:     [],
};

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 50;

/** The part an exercise plays in a session. Passed as `category`, sent as session_role. */
const SESSION_ROLES = new Set(['warmup', 'main', 'accessory', 'finisher', 'cooldown']);

interface ExerciseSummary {
  slug: string;
  name: string;
  workout_type?: string;
  exercise_type?: string;
  difficulty?: number;
}

interface RecipeSummary {
  slug: string;
  name: string;
  course?: string | null;
  cuisine_name?: string | null;
  origin_country?: string | null;
  cost_tier?: string | null;
}

export class HealthCatalogueSearchTool implements Tool {
  readonly name = 'health_catalogue_search';
  readonly description = 'Search the exercise or recipe catalogue for slugs to pass as `ref` when creating health plan days.';
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'health_catalogue_search',
    description:
      'Search the user\'s exercise or recipe library for items to put in a health plan. ' +
      'Returns summary rows with canonical `slug` values — pass those slugs as `ref.slug` on the ' +
      'matching `training[]` or `meals[]` entry when calling `health_plan_create` or ' +
      '`health_plan_update_day`, so the UI can render technique guides / demos (exercises) and ' +
      'derive live per-serving nutrition (recipes). Always search the catalogue first when ' +
      'building a plan; only fall back to a free-text entry (no ref) when no catalogue row fits — ' +
      'and when you do, tell the user that entry isn\'t linked to the library, so they know it ' +
      'won\'t have a technique guide or live nutrition.',
    parameters: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: ['exercise', 'recipe'],
          description: 'Which catalogue to search.',
        },
        query: {
          type: 'string',
          description:
            'Optional free-text search by name. Omit it when you only want to enumerate a whole ' +
            'class via `category` / `exercise_type` — e.g. every bodyweight exercise.',
        },
        category: {
          type: 'string',
          description:
            'Optional category filter. For kind=exercise this maps to workout_type (e.g. strength, ' +
            'hypertrophy, conditioning, mobility, hybrid, yoga, pilates, running, cycling, recovery, ' +
            'hiit), or to a session role: warmup, main, accessory, finisher or cooldown — use those to fill ' +
            'each part of a training day (every one needs a warm-up and a cool-down). For kind=recipe this maps to course (e.g. breakfast, starter, main, side, ' +
            'dessert, snack, beverage, sauce, bread).',
        },
        exercise_type: {
          type: 'string',
          enum: ['compound', 'isolation', 'bodyweight', 'plyometric', 'mobility', 'cardio', 'isometric', 'stretching', 'breathing'],
          description:
            'kind=exercise only. Filter by exercise_type — the axis that holds "bodyweight". Use this ' +
            'to pull a whole class with no name query (e.g. exercise_type="bodyweight" returns every ' +
            'bodyweight movement; raise `limit` to see them all). Ignored for recipes.',
        },
        diet: {
          type: 'string',
          enum: ['vegan', 'vegetarian', 'pescatarian', 'omnivore', 'keto', 'low_carb', 'paleo', 'mediterranean', 'whole30'],
          description:
            'kind=recipe only. Only return recipes that satisfy this diet. Diets NEST and this ' +
            'handles that for you: asking for vegetarian also returns vegan dishes, pescatarian ' +
            'returns those plus fish, and omnivore filters nothing out. Use this rather than judging ' +
            'a diet from a recipe name — a name cannot tell you there is fish sauce in it. Ignored ' +
            'for exercises.',
        },
        equipment: {
          type: 'array',
          items: { type: 'string' },
          description:
            'kind=exercise only. The equipment the person actually has, as slugs from their ' +
            'profile (constraints.equipment_available) — e.g. ["bodyweight","dumbbells","bench"]. ' +
            'Only exercises they can do are returned: EVERY piece a movement needs must be kit ' +
            'they have, so a bench press is not offered to someone with no bench. Pass ' +
            '"gym_full" for a gym membership and it expands to the gym floor. ' +
            'PASS THIS WHENEVER YOU KNOW THEIR KIT — without it you will be shown movements ' +
            'they cannot perform, and a plan built from those is one they cannot do. Leave it ' +
            'out only when their profile genuinely does not say.',
        },
        with_kit: {
          type: 'boolean',
          description:
            'kind=exercise, category warmup or cooldown only. Warm-ups and cool-downs are ' +
            'equipment-free for everyone, gym or home, so by default only bodyweight/mat moves ' +
            'come back. Set true ONLY when the person has asked for kit in their warm-up or ' +
            'cool-down (e.g. "finish on the bike"); then their `equipment` applies as usual.',
        },
        shelf: {
          type: 'string',
          enum: [...RECIPE_SHELVES.map((s) => s.slug), ...EXERCISE_SHELVES.map((s) => s.slug)],
          description:
            'One of the library\'s everyday shelves, the same ones the person sees in their tabs. ' +
            'Recipes: "quick" = 30-minute main meals (beginner version, prep + cook), ' +
            '"budget" = budget main meals, "freezer" = main meals that keep in the freezer; use them when ' +
            'they ask for something quick, cheap, or to batch and freeze. ' +
            'Exercises: "no_equipment" = needs nothing beyond bodyweight or a mat, "beginner" = difficulty 1-2, ' +
            '"sweat" = the moves that use the most energy (conditioning, HIIT, cardio, jumps). For fat loss, ' +
            '"sweat" helps, but say honestly that food does most of the work and no exercise burns fat from one place. ' +
            'A shelf only applies to its own kind. Combines with the other filters.',
        },
        body_part: {
          type: 'string',
          enum: EXERCISE_BODY_PARTS.map((b) => b.slug),
          description:
            'kind=exercise only. Exercises whose main muscles are in this part of the body: ' +
            '"upper" (chest, back, shoulders, arms), "lower" (glutes, legs, calves), "core" (abs, obliques, ' +
            'lower back, hip flexors), "full_body" (works the upper and lower body together). ' +
            'Use it for "something for my legs" or "a full-body move".',
        },
        cuisine: {
          type: 'array',
          items: { type: 'string' },
          description:
            'kind=recipe only. Only dishes from these cuisines. Pass "home" for their own home cooking ' +
            '(from their profile), a cuisine ("polish", "west_african"), or a whole region: ' +
            CUISINE_GROUPS.map((g) => g.slug).join(', ') + '. Several are allowed. When a cuisine has ' +
            'few dishes the result names its neighbours: say so and offer them, rather than repeating dishes. ' +
            'Works with every other recipe filter.',
        },
        max_minutes: {
          type: 'number',
          description:
            'kind=recipe only. Only recipes with a version ready in this many minutes or fewer ' +
            '(prep + cook). For "quick main meals" prefer shelf="quick".',
        },
        any_cost: {
          type: 'boolean',
          description:
            'kind=recipe only. Recipes are kept within the food budget in their profile ' +
            '(kitchen.cost_tier) by default. Set true ONLY when the person asks for something ' +
            'beyond it (a treat, a special occasion, a named dish they want anyway).',
        },
        any_exercise: {
          type: 'boolean',
          description:
            'kind=exercise only. Exercises they hate (from their profile) are left out by default. ' +
            'Set true ONLY when they ask for one of them.',
        },
        limit: {
          type: 'number',
          description: `Max results to return (default ${DEFAULT_LIMIT}, hard cap ${MAX_LIMIT}).`,
        },
        offset: {
          type: 'number',
          description: 'Skip this many results. The result says which offset to use when there are more.',
        },
      },
      required: ['kind'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const kind = args.kind as 'exercise' | 'recipe' | undefined;
    const query = (args.query as string | undefined)?.trim();
    const category = (args.category as string | undefined)?.trim();
    const exerciseType = kind === 'exercise' ? (args.exercise_type as string | undefined)?.trim() : undefined;
    const diet = kind === 'recipe' ? (args.diet as string | undefined)?.trim() : undefined;
    const shelf = (kind === 'recipe' && isRecipeShelfSlug(args.shelf)) || (kind === 'exercise' && isExerciseShelfSlug(args.shelf))
      ? args.shelf as string : undefined;
    const bodyPart = kind === 'exercise' && isExerciseBodyPartSlug(args.body_part) ? args.body_part : undefined;
    const maxMinutes = kind === 'recipe' && typeof args.max_minutes === 'number' && args.max_minutes > 0
      ? Math.round(args.max_minutes) : undefined;
    // Accepts the array the schema asks for, and a comma-separated string,
    // because models produce both and refusing one is a silent empty filter.
    const equipment = kind === 'exercise'
      ? (Array.isArray(args.equipment)
          ? (args.equipment as unknown[]).map((e) => String(e).trim()).filter(Boolean)
          : typeof args.equipment === 'string'
            ? args.equipment.split(',').map((e) => e.trim()).filter(Boolean)
            : [])
      : [];
    // An array as the schema asks, or one string: models produce both.
    const cuisineAsked = kind !== 'recipe' ? []
      : (Array.isArray(args.cuisine) ? args.cuisine.map(String) : typeof args.cuisine === 'string' ? args.cuisine.split(',') : [])
        .map((c) => c.trim()).filter(Boolean);
    const rawLimit = args.limit as number | undefined;
    const limit = Math.max(1, Math.min(MAX_LIMIT, typeof rawLimit === 'number' ? rawLimit : DEFAULT_LIMIT));

    const offset = Math.max(0, Math.floor(Number(args.offset) || 0));

    if (kind !== 'exercise' && kind !== 'recipe') {
      return { success: false, output: 'Missing or invalid `kind` — must be "exercise" or "recipe".' };
    }
    if (!query && !category && !exerciseType && !diet && !shelf && !bodyPart && !cuisineAsked.length && maxMinutes == null && equipment.length === 0) {
      return { success: false, output: 'Give a `query`, a `category`, a `shelf`, a `cuisine`, `diet` or `max_minutes` (recipes), or an `exercise_type`, `body_part` or `equipment` (exercises) to search by.' };
    }

    // Human-readable description of what we searched for — works whether the
    // search was by name, by filter, or both.
    const criteria = [query ? `"${query}"` : null, category, exerciseType, diet,
      cuisineAsked.length ? `cuisine: ${cuisineAsked.join(', ')}` : null, shelf ? `shelf: ${shelf}` : null, bodyPart ? `body part: ${bodyPart}` : null, maxMinutes != null ? `≤ ${maxMinutes} min` : null,
      equipment.length ? `kit: ${equipment.join(', ')}` : null].filter(Boolean).join(' · ') || 'your filters';

    const apiBase = (context.sharedState?.platformApiBase as string) || DEFAULT_API_BASE;
    const path = kind === 'exercise' ? '/api/health/exercises' : '/api/health/recipes';
    const url = new URL(`${apiBase}${path}`);
    if (query) url.searchParams.set('q', query);
    // Names and details in the user's language — the catalogue is translated,
    // and Ava answers in that language.
    { const locale = getLocale(); if (locale && locale !== 'en') url.searchParams.set('locale', locale); }
    // Their hard rules (Part 1, 11 Nov 2026): results that break them are left
    // out, so ask for more than we show and trim after the check.
    const { profile: safety, level, costTier, taste } = await loadSafetyProfile();
    const cuisine = resolveCuisines(cuisineAsked, taste.food?.home_cuisines);
    if (cuisine.unknown.length) {
      return { success: false, output: `Not a cuisine in the library: ${cuisine.unknown.join(', ')}. Cuisines by region: ${CUISINE_GROUPS.map((g) => `${g.slug} (${g.cuisines.map((c) => c.slug).join(', ')})`).join('; ')}.` };
    }
    if (cuisineAsked.length && !cuisine.slugs.length) {
      return { success: false, output: 'Their home cooking is not in their profile yet. Ask with health_profile_ask (field home_cuisines), or name a cuisine.' };
    }
    // Exercises they hate stay out unless they ask (22 Dec 2026).
    const skipHated = kind === 'exercise' && args.any_exercise !== true && !!taste.training?.exercises_disliked?.length;
    // Their food budget (6 Dec 2026): kept to by default, stepped past only
    // when they ask. Not a hard rule, so it is applied here, not in the check.
    const costCeiling = kind === 'recipe' && args.any_cost !== true ? costTier : null;
    const costAllowed = allowedCostTiers(costCeiling);
    const screening = hasHardRules(safety);
    const asked = screening || skipHated ? Math.min(MAX_LIMIT, limit * 3) : limit;
    url.searchParams.set('limit', String(asked));
    if (offset) url.searchParams.set('offset', String(offset));
    if (category) {
      // Endpoint param names differ — exercises filter by workout_type,
      // recipes by course.
      // Warm-up, main, cool-down… are session roles, not workout types.
      if (kind === 'exercise' && SESSION_ROLES.has(category)) url.searchParams.set('session_role', category);
      else url.searchParams.set(kind === 'exercise' ? 'workout_type' : 'course', category);
    }
    if (exerciseType) url.searchParams.set('exercise_type', exerciseType);
    if (cuisine.slugs.length) url.searchParams.set('cuisine', cuisine.slugs.join(','));
    if (shelf) url.searchParams.set('shelf', shelf);
    if (bodyPart) url.searchParams.set('body_part', bodyPart);
    if (maxMinutes != null) url.searchParams.set('max_time', String(maxMinutes));
    if (costAllowed) url.searchParams.set('cost', costAllowed.join(','));
    // Warm-ups and cool-downs need no kit (his rule, 5 Dec 2026): bodyweight or
    // a mat, gym or home, unless the person asked for kit in them.
    const bookend = kind === 'exercise' && (category === 'warmup' || category === 'cooldown');
    const noKitOnly = bookend && args.with_kit !== true;
    if (noKitOnly) url.searchParams.set('equipment', 'bodyweight,mat');
    else if (equipment.length) url.searchParams.set('equipment', equipment.join(','));
    if (diet) {
      // Anything not on the ladder (keto, paleo, whole30 …) is a flat category
      // with nothing beneath it, so it filters on itself.
      const wanted = DIET_LADDER[diet] ?? [diet];
      if (wanted.length) url.searchParams.set('diet', wanted.join(','));
    }

    // The catalogue is public — no key, no account.
    const headers: Record<string, string> = { Accept: 'application/json' };

    try {
      const response = await fetch(url.toString(), { headers });
      if (!response.ok) {
        return { success: false, output: `Catalogue search failed: HTTP ${response.status}.` };
      }
      const data = (await response.json()) as {
        exercises?: ExerciseSummary[];
        recipes?: RecipeSummary[];
        total?: number;
      };
      let results = kind === 'exercise' ? (data.exercises ?? []) : (data.recipes ?? []);
      const fetched = results.length;
      // The server applies the budget; checked again here so an older server
      // that ignores `cost` still cannot hand back a dish they cannot afford.
      if (costAllowed) results = results.filter((r) => withinBudget((r as RecipeSummary).cost_tier, costCeiling));

      const hated = skipHated ? results.filter((r) => isHated(r.name, taste)).map((r) => r.name) : [];
      if (hated.length) results = results.filter((r) => !hated.includes(r.name));

      // Screen against their allergies, diets, injuries and kit — in code, on
      // their computer; only slugs leave it. A hidden result is counted and
      // explained, never silently dropped.
      let safetyLine = '';
      const cautions = new Map<string, SafetyResult>();
      if (screening && results.length) {
        try {
          const slugs = results.map((r) => r.slug);
          const facts = await fetchSafetyFacts(kind === 'exercise' ? { exercises: slugs, level } : { recipes: slugs, level },
            context.sharedState?.fetchImpl as typeof fetch | undefined);
          const hidden: SafetyResult[] = [];
          const unverified = new Set<string>();
          results = results.filter((r) => {
            const f = kind === 'exercise' ? facts.exercises[r.slug] : facts.recipes[r.slug];
            if (!f) return true;
            const v = kind === 'exercise' ? checkExercise(f as never, safety) : checkRecipe(f as never, safety);
            v.unverified.forEach((a) => unverified.add(a));
            if (v.verdict === 'blocked') { hidden.push(v); return false; }
            if (v.verdict === 'warn') cautions.set(r.slug, v);
            return true;
          });
          const why = [...new Set(hidden.flatMap((h) => h.reasons))].slice(0, 4).join('; ');
          if (hidden.length) safetyLine += `\n${hidden.length} left out because they break their hard rules (${why}).`;
          if (unverified.size) safetyLine += `\nNot checkable for ${[...unverified].join(', ')}: the library cannot confirm a dish is free from ${unverified.size === 1 ? 'it' : 'them'} — say so, never call it clear.`;
        } catch {
          safetyLine = '\nNOT CHECKED against their allergies, diet, injuries and kit (the safety check could not be reached). Do not offer these as safe; health_plan_create will check before saving.';
        }
      }
      if (hated.length) safetyLine += `\n${hated.length} left out because they hate them (${hated.slice(0, 4).join(', ')}). Only if they ask for one: search again with any_exercise: true.`;
      // What they enjoy first. A search by name keeps the library's own order.
      if (!query) results = kind === 'exercise' ? orderExercises(results as ExerciseSummary[], taste) : orderByPreference(results as RecipeSummary[], taste);
      const usable = results.length;
      results = results.slice(0, limit);

      // A small cuisine would repeat itself across a week, so its neighbours are named.
      const near = cuisine.region ? [] : neighbourCuisines(cuisine.slugs);
      if (near.length && (data.total ?? results.length) < FEW_HOME_DISHES) {
        safetyLine += `\nThe library has only ${data.total ?? results.length} for this search in ${cuisine.slugs.map(cuisineName).join(', ')}. Neighbouring cuisines: ${near.join(', ')}. Say so and offer them rather than repeating dishes.`;
      }

      if (results.length === 0) {
        return {
          success: true,
          output: `No ${kind === 'exercise' ? 'exercises' : 'recipes'} found for ${criteria}.${safetyLine} You can fall back to a free-text entry (no ref) if nothing in the library fits, but try a different query or filter first.`,
          metadata: { kind, count: 0, slugs: [] },
        };
      }

      const lines = results.map((row, i) => {
        if (kind === 'exercise') {
          const e = row as ExerciseSummary;
          const tags: string[] = [];
          if (e.workout_type) tags.push(e.workout_type);
          if (e.exercise_type) tags.push(e.exercise_type);
          if (typeof e.difficulty === 'number') tags.push(`difficulty ${e.difficulty}`);
          const care = cautions.get(e.slug);
          return `${i + 1}. ${e.name}  ·  slug: \`${e.slug}\`${tags.length ? `  ·  ${tags.join(' · ')}` : ''}${care ? `  ·  ⚠ ${care.reasons.join('; ')}${care.alternatives?.length ? ` (easier: ${care.alternatives.map((a) => a.slug).join(', ')})` : ''}` : ''}`;
        }
        const m = row as RecipeSummary;
        const tags: string[] = [];
        if (m.course) tags.push(m.course);
        if (m.cuisine_name) tags.push(m.cuisine_name);
        if (m.cost_tier) tags.push(m.cost_tier);
        return `${i + 1}. ${m.name}  ·  slug: \`${m.slug}\`${tags.length ? `  ·  ${tags.join(' · ')}` : ''}`;
      });

      const total = typeof data.total === 'number' ? data.total : results.length;
      // How to see the rest, or that there is no rest. It used to say "raise
      // limit" at the cap too, so she searched name after name for moves the
      // library does not have (22 Dec 2026).
      const rest = usable > results.length
        ? (limit < MAX_LIMIT ? 'raise `limit` to see more' : null)
        : offset + fetched < total ? `search again with offset: ${offset + fetched} for the rest` : null;
      const more = rest ? ` (${total} in the library; ${rest})`
        : offset + fetched >= total && usable === results.length ? ' (that is every one the library has for this search)' : '';

      return {
        success: true,
        output:
          `Found ${results.length} ${kind === 'exercise' ? 'exercise' : 'recipe'}${results.length === 1 ? '' : 's'} for ${criteria}${more}:\n` +
          lines.join('\n') + safetyLine +
          (costAllowed ? `\nAll within their food budget (${costCeiling}). Something dearer only if they ask for it: then search again with any_cost: true.` : '') +
          (noKitOnly ? '\nAll equipment-free (bodyweight or a mat). Kit in a warm-up or cool-down only if they ask for it: then search again with with_kit: true.' : '') +
          `\n\nPass the slug as \`ref.slug\` on the relevant ${kind === 'exercise' ? '`training[]`' : '`meals[]`'} entry when calling health_plan_create or health_plan_update_day.`,
        metadata: {
          kind,
          count: results.length,
          total,
          slugs: results.map((r) => r.slug),
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, output: `Catalogue search failed: ${msg}` };
    }
  }
}
