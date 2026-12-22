import type { Tool, ToolResult, ToolExecutionContext, ToolRiskLevel } from './types.js';
import { RECIPE_SHELVES, isRecipeShelfSlug } from '../health/recipe-shelves.js';
import type { FunctionSchema } from '../providers/types.js';
import type { RecipeStore, SkillLevel } from '../recipes/index.js';
import { flagKey } from '../recipes/index.js';

const LEVELS: SkillLevel[] = ['beginner', 'intermediate', 'expert'];

/**
 * read_recipe — see the recipe before repairing it.
 *
 * The fix for blind repair. Working from the check findings alone, Ava cannot
 * tell a genuinely missing ingredient from one that is already there under
 * another name or another language ("flour" missing, when the list says
 * "harina"). The deterministic check cannot bridge that; Ava can, but only if
 * she can SEE the actual list. So: read first, then repair.
 */
export class ReadRecipeTool implements Tool {
  readonly name = 'read_recipe';
  readonly description =
    'Read an existing recipe by id — its full shopping list (shared and per skill level) and its method. Do this BEFORE repairing, so you can tell a truly missing ingredient from one already listed under another name or language. Read-only.';
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'read_recipe',
    description: 'Read an existing recipe: name, the ingredient list (marking which are shared vs level-specific), each version\'s steps, and its current check verdict. Read this before add_ingredient so you do not add something the recipe already has under a different name.',
    parameters: {
      type: 'object',
      properties: { recipe_id: { type: 'string' } },
      required: ['recipe_id'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const store = context.sharedState?.recipeStore as RecipeStore | undefined;
    if (!store) return { success: false, output: 'Recipe storage is not available in this context.' };

    // `id` is accepted alongside `recipe_id`: the model called read_recipe
    // with {"id": …} four times in a row and was refused each time (18 Sep
    // 2026). A tool that knows what was meant should not make her guess the
    // spelling.
    const recipeId = String(args.recipe_id ?? args.id ?? '').trim();
    if (!recipeId) return { success: false, output: 'read_recipe requires recipe_id.' };

    const snap = await store.readRecipe(recipeId);
    if (!snap) return { success: false, output: 'No such recipe, or it could not be read.' };

    const shared = snap.ingredients.filter((i) => !i.level).map((i) => i.name);
    const byLevel = (lvl: SkillLevel) => snap.ingredients.filter((i) => i.level === lvl).map((i) => i.name);

    return {
      success: true,
      output: JSON.stringify({
        id: snap.id,
        name: snap.name,
        ingredients: {
          shared,
          beginner: byLevel('beginner'),
          intermediate: byLevel('intermediate'),
          expert: byLevel('expert'),
        },
        methods: Object.fromEntries(snap.versions.map((v) => [v.level, v.steps])),
        check: snap.validation ? { status: snap.validation.status, missing: snap.validation.findings.map((f) => `${f.level}: ${f.term}`) } : 'not checked',
        note: 'This is the ACTUAL list. Before adding anything the check flagged, confirm it is not already here under another name or language — "flour" may be present as "harina". Add only what is genuinely absent.',
      }),
    };
  }
}

/**
 * find_recipe — does this dish already exist?
 *
 * The check that stops duplication before it starts. Before writing a dish, Ava
 * searches. If it already exists as the same dish, she associates the new
 * cuisine rather than making a second copy; if it is a genuine variant (fava vs
 * chickpea falafel), she writes a distinct one. And when a search turns up two
 * of the same, she can propose a merge. Read-only — it finds, it never changes
 * anything, and it never merges: the merge is the operator's click, not hers.
 */
export class FindRecipeTool implements Tool {
  readonly name = 'find_recipe';
  readonly description =
    'Search existing recipes by dish name BEFORE writing a new one. Returns matches with the cuisines each belongs to. If the dish already exists as the same dish, associate the cuisine instead of duplicating; if it is a genuine regional variant, write a distinct recipe. Read-only.';
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'find_recipe',
    description: 'Look at the recipe library. CALL IT WITH NO QUERY to browse what we actually have — do that whenever you need a dish and none has been named, before you ever suggest inventing one. Pass a query only to check whether one SPECIFIC dish already exists (the duplicate check before write_recipe). Returns the library total either way, plus id, name and cuisines. Read-only.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'OPTIONAL. A dish name, only when checking for that one dish. Omit it to browse the library.',
        },
        shelf: {
          type: 'string',
          enum: RECIPE_SHELVES.map((s) => s.slug),
          description: 'OPTIONAL, browsing only. Limit the browse to one of the everyday shelves people see in the recipe tab: "quick" = 30-minute main meals (beginner version), "budget" = budget main meals, "freezer" = main meals that keep in the freezer.',
        },
      },
      required: [],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const store = context.sharedState?.recipeStore as RecipeStore | undefined;
    if (!store) return { success: false, output: 'Recipe storage is not available in this context.' };

    const query = String(args.query ?? '').trim();

    // No query — BROWSE. This is the case that did not exist, and its absence
    // made Ava tell the operator we had no recipes while sitting on 934 of them:
    // she had no callable way to see the library, so a guessed name that missed
    // looked exactly like an empty shelf.
    if (!query) {
      const shelf = isRecipeShelfSlug(args.shelf) ? args.shelf : undefined;
      const { total, sample } = shelf ? await store.browseRecipes(30, { shelf }) : await store.browseRecipes(30);
      return {
        success: true,
        output: JSON.stringify({
          ...(shelf ? { shelf, shelf_total: total } : { library_total: total }),
          showing: sample.length,
          recipes: sample.map((m) => ({ id: m.id, name: m.name, cuisines: m.cuisines, live: m.visible })),
          note: total > sample.length
            ? `A sample of ${sample.length} from ${total} recipes. Pick from these, or query a name for a specific dish. Do NOT invent a dish — we have plenty.`
            : 'The whole library.',
        }),
      };
    }

    const matches = await store.findRecipe(query);
    // The total goes on EVERY response, including misses. Without it "no
    // matches" reads as "no recipes", which is precisely the misreading that
    // sent her off to generate a stranger's plate.
    const { total } = await store.browseRecipes(0);
    return {
      success: true,
      output: JSON.stringify({
        query,
        library_total: total,
        matches: matches.map((m) => ({ id: m.id, name: m.name, cuisines: m.cuisines, live: m.visible })),
        note: matches.length
          ? 'If one of these IS the same dish, do not write another — associate the cuisine to it. If two of these are the same dish, propose a merge (the operator confirms). Only write a new recipe if this is a genuine variant.'
          : `No recipe is NAMED "${query}". That is not an empty library — we have ${total}. `
            + 'Call find_recipe with no query to see what we do have. Only write this as a new recipe if you are authoring, never as a way to get a dish for a post.',
      }),
    };
  }
}

/**
 * add_ingredient — the targeted repair.
 *
 * This is the tool the whole "repair, don't re-roll" doctrine rests on. When a
 * recipe's method uses garlic and the list has none, the fix is to add garlic —
 * one line — not to regenerate the entire dish and gamble on the next roll being
 * clean. A full regeneration is a fresh recipe with fresh gaps; this is a needle
 * and thread.
 */
/** Re-shoot a hero that came from a superseded engine. Part of a repair, not a
 *  question to put to the operator — a recipe carrying a visibly older picture
 *  is half-fixed. */
export class RegenerateHeroTool implements Tool {
  readonly name = 'regenerate_hero';
  readonly description =
    'Re-shoot a recipe\'s hero photograph on the current image engine. Use it when read_recipe reports the hero is outdated, or when the recipe has none.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'regenerate_hero',
    description:
      'Re-shoot the hero photograph for an existing recipe and make it the primary image. The previous one stays in the gallery — nothing is deleted. You author the prompt: the finished dish, plated honestly, as it actually looks when cooked from THIS recipe. No garnish the method never mentions.',
    parameters: {
      type: 'object',
      properties: {
        recipe_id: { type: 'string' },
        image_prompt: { type: 'string', description: 'The subject of the photograph — the finished dish as this recipe actually produces it.' },
      },
      required: ['recipe_id', 'image_prompt'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const store = context.sharedState?.recipeStore as RecipeStore | undefined;
    if (!store) return { success: false, output: 'Recipe storage is not available in this context.' };

    const recipeId = String(args.recipe_id ?? args.id ?? '').trim();
    const prompt = String(args.image_prompt ?? '').trim();
    if (!recipeId || !prompt) return { success: false, output: 'regenerate_hero requires recipe_id and image_prompt.' };

    const result = await store.regenerateHero(recipeId, prompt);
    if (!result.ok) return { success: false, output: `Could not regenerate the hero: ${result.error ?? 'unknown error'}` };
    return { success: true, output: JSON.stringify({ ok: true, engine: result.engine, is_primary: true }) };
  }
}

/** The nutrition repair. Separate from add_ingredient because a missing figure
 *  is not a missing ingredient — the dish is cookable, the meal plan just can't
 *  count it. */
export class SetNutritionTool implements Tool {
  readonly name = 'set_nutrition';
  readonly description =
    'Fill in one version\'s per-serving nutrition on an existing recipe. Use it when read_recipe shows a version has none.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'set_nutrition',
    description:
      'Set the per-serving nutrition estimate for ONE skill level of an existing recipe. Total that version from its own ingredient quantities, then divide by its servings. Stored and shown as an estimate, never as a lab figure — so estimate carefully and round conservatively rather than leaving anything out.',
    parameters: {
      type: 'object',
      properties: {
        recipe_id: { type: 'string' },
        level: { type: 'string', enum: ['beginner', 'intermediate', 'expert'] },
        calories: { type: 'number', description: 'kcal per serving.' },
        protein_g: { type: 'number' },
        carbs_g: { type: 'number' },
        fat_g: { type: 'number' },
        fibre_g: { type: 'number' },
        sugar_g: { type: 'number' },
        saturated_fat_g: { type: 'number' },
        sodium_mg: { type: 'number' },
      },
      required: ['recipe_id', 'level', 'calories'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const store = context.sharedState?.recipeStore as RecipeStore | undefined;
    if (!store) return { success: false, output: 'Recipe storage is not available in this context.' };

    const recipeId = String(args.recipe_id ?? args.id ?? '').trim();
    const level = String(args.level ?? '').toLowerCase().trim();
    if (!recipeId || !(LEVELS as string[]).includes(level)) {
      return { success: false, output: 'set_nutrition requires recipe_id and a level of beginner, intermediate or expert.' };
    }

    const FIELDS = ['calories', 'protein_g', 'carbs_g', 'fat_g', 'fibre_g', 'sugar_g', 'saturated_fat_g', 'sodium_mg'];
    const nutrition: Record<string, number> = {};
    for (const f of FIELDS) if (typeof args[f] === 'number') nutrition[f] = args[f] as number;
    if (typeof nutrition.calories !== 'number') {
      return { success: false, output: 'set_nutrition needs at least calories — a version with no calories cannot be counted in a day\'s total.' };
    }

    const result = await store.setNutrition(recipeId, level as SkillLevel, nutrition);
    if (!result.ok) return { success: false, output: `Could not set nutrition: ${result.error ?? 'unknown error'}` };
    return { success: true, output: JSON.stringify({ ok: true, level, nutrition, stored_as: 'estimate' }) };
  }
}

export class AddIngredientTool implements Tool {
  readonly name = 'add_ingredient';
  readonly description =
    'Add ONE missing or level-specific ingredient to an existing recipe — the targeted fix for a shopping-list gap. Use this to repair a check failure; do NOT regenerate the whole recipe to chase away a single missing item.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'add_ingredient',
    description:
      'Add one ingredient to an existing recipe by id. Leave `level` unset for a shared ingredient, or set it when the item belongs to one skill level only. This is the repair for a check failure — reach for it before revise_section, and long before regenerating the whole dish.',
    parameters: {
      type: 'object',
      properties: {
        recipe_id: { type: 'string', description: 'The recipe to add the ingredient to.' },
        name: { type: 'string', description: 'Ingredient name, singular, no quantity in the name.' },
        quantity: { type: 'number' },
        unit: { type: 'string' },
        notes: { type: 'string' },
        optional: { type: 'boolean' },
        level: { type: 'string', enum: ['beginner', 'intermediate', 'expert'], description: 'Omit for a shared ingredient; set when only that version uses it.' },
      },
      required: ['recipe_id', 'name'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const store = context.sharedState?.recipeStore as RecipeStore | undefined;
    if (!store) return { success: false, output: 'Recipe storage is not available in this context.' };

    const recipeId = String(args.recipe_id ?? args.id ?? '').trim();
    const name = String(args.name ?? '').trim();
    if (!recipeId || !name) return { success: false, output: 'add_ingredient requires recipe_id and name.' };

    const lvl = typeof args.level === 'string' ? args.level.toLowerCase().trim() : '';
    const result = await store.addIngredient(recipeId, {
      name,
      quantity: typeof args.quantity === 'number' ? args.quantity : null,
      unit: args.unit ? String(args.unit) : null,
      notes: args.notes ? String(args.notes) : null,
      optional: args.optional === true,
      level: (LEVELS as string[]).includes(lvl) ? lvl as SkillLevel : null,
    });
    if (!result.ok) return { success: false, output: `Could not add ingredient: ${result.error ?? 'unknown error'}` };

    // Re-check so she sees whether the gap is actually closed.
    const recheck = await store.recheck(recipeId);
    return {
      success: true,
      output: JSON.stringify({
        ok: true,
        added: name,
        level: (LEVELS as string[]).includes(lvl) ? lvl : 'shared',
        recheck: recheck ? recheck.status : 'not re-checked',
        remaining: recheck?.findings?.map((f) => `${f.level}: ${f.term}`) ?? [],
      }),
    };
  }
}

/**
 * check_recipe — run the shopping-list check on an existing recipe and get back
 * exactly what is missing. The read-only counterpart to write_recipe's built-in
 * check, for auditing or confirming a repair.
 */
export class CheckRecipeTool implements Tool {
  readonly name = 'check_recipe';
  readonly description =
    'Run the shopping-list check on an existing recipe by id. Returns pass, or the ingredients each version\'s method names but its list is missing. Read-only.';
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'check_recipe',
    description: 'Check whether an existing recipe is cookable from its own list. Returns the missing ingredients per version, or pass. Read-only — changes nothing.',
    parameters: {
      type: 'object',
      properties: { recipe_id: { type: 'string' } },
      required: ['recipe_id'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const store = context.sharedState?.recipeStore as RecipeStore | undefined;
    if (!store) return { success: false, output: 'Recipe storage is not available in this context.' };

    const recipeId = String(args.recipe_id ?? args.id ?? '').trim();
    if (!recipeId) return { success: false, output: 'check_recipe requires recipe_id.' };

    const result = await store.recheck(recipeId);
    if (!result) return { success: false, output: 'Could not check this recipe — it may not exist, or the check could not run.' };

    return {
      success: true,
      output: JSON.stringify({
        status: result.status,
        missing: result.findings.map((f) => ({ level: f.level, ingredient: f.term })),
        note: result.status === 'pass'
          ? 'Cookable from its own list.'
          : 'The method names ingredients the list is missing. Fix with add_ingredient, not a full regeneration.',
      }),
    };
  }
}

/**
 * revise_section — regenerate ONE part of an existing recipe without touching
 * the rest. For when a whole part is genuinely wrong, not to chase a single
 * missing ingredient (that is add_ingredient's job).
 */
export class ReviseSectionTool implements Tool {
  readonly name = 'revise_section';
  readonly description =
    'Regenerate ONE part of an existing recipe — the overview, the ingredients, or one skill level\'s steps — leaving everything else untouched. Use when a whole part is wrong. For a single missing ingredient, use add_ingredient instead.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'revise_section',
    description: 'Regenerate one section of a recipe (overview | ingredients | beginner | intermediate | expert) without changing the others. The recipe is re-checked afterwards. For a single missing item prefer add_ingredient — this rewrites the whole section.',
    parameters: {
      type: 'object',
      properties: {
        recipe_id: { type: 'string' },
        section: { type: 'string', enum: ['overview', 'ingredients', 'beginner', 'intermediate', 'expert'] },
        instruction: { type: 'string', description: 'The ONE thing to change, stated precisely ("step 6 fries the croquettes from frozen with raw beef inside — thaw first, or bake from frozen at 200°C for 25 min"). Everything else in the section is kept as it stands. Leave it out only when the whole section is wrong and should be rewritten.' },
      },
      required: ['recipe_id', 'section'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const store = context.sharedState?.recipeStore as RecipeStore | undefined;
    if (!store) return { success: false, output: 'Recipe storage is not available in this context.' };

    const recipeId = String(args.recipe_id ?? args.id ?? '').trim();
    const section = String(args.section ?? '').trim();
    const valid = ['overview', 'ingredients', 'beginner', 'intermediate', 'expert'];
    if (!recipeId || !valid.includes(section)) {
      return { success: false, output: `revise_section requires recipe_id and a section (${valid.join(', ')}).` };
    }

    const instruction = typeof args.instruction === 'string' && args.instruction.trim() ? args.instruction.trim() : null;
    const result = await store.reviseSection(recipeId, section as 'overview' | 'ingredients' | SkillLevel, instruction);
    if (!result.ok) return { success: false, output: `Could not revise ${section}: ${result.error ?? 'unknown error'}` };

    const recheck = section === 'overview' ? null : await store.recheck(recipeId);
    return {
      success: true,
      output: JSON.stringify({
        ok: true,
        revised: section,
        recheck: recheck ? recheck.status : 'n/a',
        remaining: recheck?.findings?.map((f) => `${f.level}: ${f.term}`) ?? [],
      }),
    };
  }
}

/**
 * propose_seeds — find the gaps in a region or collection, each with a reason.
 * The recipe desk's equivalent of suggest_stories: the selection is the skill,
 * and the operator is owed the reason, not just a list of names.
 */
export class ProposeSeedsTool implements Tool {
  readonly name = 'propose_seeds';
  readonly description =
    'Propose dishes worth adding to a region or a curated collection — the honest gaps, each with why it belongs. The catalogue-planning tool.';
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'propose_seeds',
    description: 'Suggest dishes to add to a region or collection, each with a reason it belongs. Read-only — it proposes; the operator decides what gets written.',
    parameters: {
      type: 'object',
      properties: {
        region: { type: 'string', description: 'A region or cuisine to fill out.' },
        collection: { type: 'string', description: 'A curated collection slug (e.g. "unprocessed").' },
        count: { type: 'number', description: 'How many to propose. Default a handful.' },
      },
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const store = context.sharedState?.recipeStore as RecipeStore | undefined;
    if (!store) return { success: false, output: 'Recipe storage is not available in this context.' };

    const seeds = await store.proposeSeeds({
      region: args.region ? String(args.region) : undefined,
      collection: args.collection ? String(args.collection) : undefined,
      count: typeof args.count === 'number' ? args.count : undefined,
    });

    return {
      success: true,
      output: JSON.stringify({
        count: seeds.length,
        seeds: seeds.map((s) => ({ region: s.region_label, dish: s.dish_name, course: s.course, why: s.why })),
        note: seeds.length ? 'Proposed. None are written yet — the operator picks which to build.' : 'No gaps proposed for that brief.',
      }),
    };
  }
}

/* ── Asking the operator ─────────────────────────────────────────────────
 *
 * Publishing a recipe and clearing a flag are HIS decisions (10 Dec 2026: "the
 * idea here is to work with us as a team"). A tool cannot hear his reply, so
 * the rule is enforced by time instead: the ask is recorded in one turn, and
 * the act is refused in that same turn. Between them there is always a reply
 * of his — and the act only happens if the reply was yes, because the next
 * turn is where Ava reads it.
 */

const ASK_TTL_MS = 24 * 60 * 60 * 1000;
const ASKED_THIS_TURN = '__pantryAsksThisTurn';

function askedThisTurn(context: ToolExecutionContext): Set<string> {
  const shared = (context.sharedState ?? {}) as Record<string, unknown>;
  let set = shared[ASKED_THIS_TURN] as Set<string> | undefined;
  if (!set) {
    set = new Set<string>();
    if (context.sharedState) context.sharedState[ASKED_THIS_TURN] = set;
  }
  return set;
}

/** Why an ask cannot be acted on yet, or null when it can. */
async function askBlocks(store: RecipeStore, recipeId: string, key: string, context: ToolExecutionContext, what: string, toolName: string): Promise<string | null> {
  if (askedThisTurn(context).has(`${recipeId}|${key}`)) {
    return `You asked about ${what} in THIS turn — the operator has not answered yet. Stop here and wait for their reply; only a yes in their next message lets you call ${toolName} with step "confirm".`;
  }
  const ask = await store.findAsk!(recipeId, key);
  if (!ask) return `Nothing has been asked about ${what}. Call ${toolName} with step "ask" first, put the question to the operator, and act only on their yes.`;
  if (Date.now() - Date.parse(ask.asked_at) > ASK_TTL_MS) {
    return `The question about ${what} was asked more than a day ago. Ask again with step "ask" — a yes that old is not a yes to the recipe as it is now.`;
  }
  return null;
}

const parseStep = (v: unknown, allowed: string[]): string | null => {
  const s = String(v ?? '').trim().toLowerCase();
  return allowed.includes(s) ? s : null;
};

/**
 * publish_recipe — offer to put a fixed recipe live, and do it on his yes.
 */
export class PublishRecipeTool implements Tool {
  readonly name = 'publish_recipe';
  readonly description =
    'Publish a draft recipe — only ever on the operator\'s yes. step "ask" (after a repair, once the check passes) records the question; then ASK them and stop. step "confirm" in a LATER turn, only if they said yes, makes it live.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'publish_recipe',
    description:
      'Two steps, two turns. "ask": the recipe must pass its check and be a draft; records that you are asking — then ask the operator whether to publish it and STOP. "confirm": only in a later turn and only if they said yes; makes it live. Refused in the same turn as the ask.',
    parameters: {
      type: 'object',
      properties: {
        recipe_id: { type: 'string' },
        step: { type: 'string', enum: ['ask', 'confirm'] },
      },
      required: ['recipe_id', 'step'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const store = context.sharedState?.recipeStore as RecipeStore | undefined;
    if (!store) return { success: false, output: 'Recipe storage is not available in this context.' };
    if (!store.recordAsk || !store.findAsk || !store.publishRecipe) return { success: false, output: 'Publishing is not available here — the operator publishes on the Recipes page.' };

    const recipeId = String(args.recipe_id ?? args.id ?? '').trim();
    const step = parseStep(args.step, ['ask', 'confirm']);
    if (!recipeId || !step) return { success: false, output: 'publish_recipe requires recipe_id and step ("ask" or "confirm").' };

    if (step === 'ask') {
      const snap = await store.readRecipe(recipeId);
      if (!snap) return { success: false, output: 'No recipe with that id.' };
      if (snap.visible) return { success: true, output: JSON.stringify({ already_live: true, note: `"${snap.name}" is already live — there is nothing to ask.` }) };
      const verdict = await store.recheck(recipeId);
      if (!verdict) return { success: false, output: 'The check could not run, so this cannot be offered for publishing yet.' };
      if (verdict.status !== 'pass') {
        return {
          success: false,
          output: JSON.stringify({
            not_ready: true,
            still_flagged: verdict.findings.map((f) => `${f.level}: ${f.term}`),
            next: 'Not ready to offer. Fix what is genuinely missing; for a flag you believe is a false alarm, explain why and ask with clear_false_alarm. Offer publishing once the check passes.',
          }),
        };
      }
      const asked = await store.recordAsk(recipeId, { key: 'publish', action: 'publish', asked_at: new Date().toISOString() });
      if (!asked.ok) return { success: false, output: `Could not record the question: ${asked.error ?? 'unknown error'}` };
      askedThisTurn(context).add(`${recipeId}|publish`);
      return {
        success: true,
        output: JSON.stringify({
          asked: true,
          recipe: snap.name,
          next: `Now ask the operator, in your own words, whether to publish "${snap.name}" — then STOP. Publish only if their reply is yes, with step "confirm". A no, or no answer, leaves it a draft.`,
        }),
      };
    }

    const blocked = await askBlocks(store, recipeId, 'publish', context, 'publishing this recipe', 'publish_recipe');
    if (blocked) return { success: false, output: blocked };
    const done = await store.publishRecipe(recipeId);
    if (!done.ok) return { success: false, output: `Not published: ${done.error ?? 'unknown error'}` };
    return { success: true, output: JSON.stringify({ published: true, recipe: done.name, note: 'Live now. Cooks can find it.' }) };
  }
}

/**
 * clear_false_alarm — agree with the operator that a check flag is wrong.
 */
export class ClearFalseAlarmTool implements Tool {
  readonly name = 'clear_false_alarm';
  readonly description =
    'Clear ONE shopping-list flag that is a false alarm — only on the operator\'s yes. step "ask" records it with your reason; tell them why and ask, then stop. step "confirm" in a LATER turn, if they agreed, clears it. step "restore" brings a cleared flag back.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'clear_false_alarm',
    description:
      'For a flag that is NOT a real gap (the item is on the list under another name or form). "ask": give level, term exactly as flagged, and reason (why it is already covered); records it — then explain to the operator and ask, and STOP. "confirm": a later turn, only on their yes. "restore": undo a cleared flag. Never use this to hide something genuinely missing — add_ingredient fixes those.',
    parameters: {
      type: 'object',
      properties: {
        recipe_id: { type: 'string' },
        step: { type: 'string', enum: ['ask', 'confirm', 'restore'] },
        level: { type: 'string', enum: LEVELS },
        term: { type: 'string', description: 'The flagged ingredient, exactly as the check reported it.' },
        reason: { type: 'string', description: 'For "ask": why it is a false alarm — what on the list already covers it.' },
      },
      required: ['recipe_id', 'step', 'level', 'term'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const store = context.sharedState?.recipeStore as RecipeStore | undefined;
    if (!store) return { success: false, output: 'Recipe storage is not available in this context.' };
    if (!store.recordAsk || !store.findAsk || !store.dismissFinding || !store.restoreFinding) return { success: false, output: 'Clearing flags is not available here.' };

    const recipeId = String(args.recipe_id ?? args.id ?? '').trim();
    const step = parseStep(args.step, ['ask', 'confirm', 'restore']);
    const level = String(args.level ?? '').trim().toLowerCase() as SkillLevel;
    const term = String(args.term ?? '').trim();
    if (!recipeId || !step || !(LEVELS as string[]).includes(level) || !term) {
      return { success: false, output: 'clear_false_alarm requires recipe_id, step ("ask" | "confirm" | "restore"), level (beginner | intermediate | expert) and term.' };
    }
    const key = `clear:${flagKey(level, term)}`;
    const what = `clearing the ${level} flag "${term}"`;

    if (step === 'restore') {
      const r = await store.restoreFinding(recipeId, level, term);
      if (!r.ok) return { success: false, output: `Not restored: ${r.error ?? 'unknown error'}` };
      return { success: true, output: JSON.stringify({ restored: true, status: r.validation?.status ?? 'unknown', note: 'The flag counts again.' }) };
    }

    if (step === 'ask') {
      const reason = String(args.reason ?? '').trim();
      if (reason.length < 10) return { success: false, output: 'Give the reason — what on the list already covers it. The operator decides on your reason, so it has to be there.' };
      if (term.startsWith('(')) return { success: false, output: 'That is not an ingredient flag — the check itself did not run. Re-run check_recipe instead.' };
      const verdict = await store.recheck(recipeId);
      if (!verdict) return { success: false, output: 'The check could not run on this recipe.' };
      const flagged = verdict.findings.some((f) => flagKey(f.level, f.term) === flagKey(level, term));
      if (!flagged) {
        return {
          success: false,
          output: JSON.stringify({
            not_flagged: `${level}: ${term}`,
            current_flags: verdict.findings.map((f) => `${f.level}: ${f.term}`),
            note: 'That is not one of the current flags. Use the level and term exactly as the check reports them.',
          }),
        };
      }
      const asked = await store.recordAsk(recipeId, { key, action: 'clear_flag', level, term, reason, asked_at: new Date().toISOString() });
      if (!asked.ok) return { success: false, output: `Could not record the question: ${asked.error ?? 'unknown error'}` };
      askedThisTurn(context).add(`${recipeId}|${key}`);
      return {
        success: true,
        output: JSON.stringify({
          asked: true,
          flag: `${level}: ${term}`,
          next: 'Now tell the operator why you think this flag is a false alarm and ask whether to clear it — then STOP. Clear it only if their reply is yes, with step "confirm".',
        }),
      };
    }

    const blocked = await askBlocks(store, recipeId, key, context, what, 'clear_false_alarm');
    if (blocked) return { success: false, output: blocked };
    const ask = await store.findAsk(recipeId, key);
    const r = await store.dismissFinding(recipeId, { level, term, reason: ask?.reason ?? '' });
    if (!r.ok) return { success: false, output: `Not cleared: ${r.error ?? 'unknown error'}` };
    return {
      success: true,
      output: JSON.stringify({
        cleared: `${level}: ${term}`,
        status: r.validation?.status ?? 'unknown',
        remaining: r.validation?.findings.map((f) => `${f.level}: ${f.term}`) ?? [],
        note: r.validation?.status === 'pass'
          ? 'The check now passes. If it is a draft, offer to publish it (publish_recipe, step "ask").'
          : 'Cleared. Other flags remain.',
      }),
    };
  }
}

