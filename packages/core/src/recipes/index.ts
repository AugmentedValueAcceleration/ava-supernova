// ─── Pantry — recipe types, the store contract, and the shopping-list check ──
//
// The recipe desk's central lie is the recipe that reads perfectly and cannot
// be cooked: a method that names garlic the shopping list never mentioned, so
// the reader only finds out at the hob. As in the newsroom, the guarantee is
// ENFORCED IN CODE, not requested in a prompt — write_recipe refuses a version
// whose method names something its ingredients do not have, the way
// write_article refuses an unevidenced quote.
//
// The split, mirroring news/index.ts:
//   · The deterministic comparison (findPhantomIngredients) lives HERE, pure,
//     with no model or network dependency — the recipe equivalent of
//     verifyQuote.
//   · The model work (reading a method to list what it names) and persistence
//     (writing to the database) are the SURFACE's job, injected as a
//     RecipeStore, because that is where the provider and the schema live.

// ─── Recipe shape ────────────────────────────────────────────────────────────

import type { RecipeShelfSlug } from '../health/recipe-shelves.js';

export type SkillLevel = 'beginner' | 'intermediate' | 'expert';

export interface RecipeIngredientInput {
  name: string;
  quantity?: number | null;
  unit?: string | null;
  notes?: string | null;
  optional?: boolean;
  /** Undefined/null = shared by every version. A level means the item belongs
   *  to THAT skill level only — the beginner's jarred paste, the expert's whole
   *  spices — because those versions genuinely shop for different things. */
  level?: SkillLevel | null;
}

export interface RecipeStepInput {
  action: string;
  notes?: string | null;
  technique_term?: string | null;
  time_estimate_seconds?: number | null;
  tricky_flag?: boolean;
}

export interface RecipeVersionInput {
  level: SkillLevel;
  description?: string;
  prep_time_minutes?: number | null;
  cook_time_minutes?: number | null;
  total_time_minutes?: number | null;
  default_servings?: number;
  steps: RecipeStepInput[];
  diets?: string[];
  dietary_flags?: string[];
  /** Per-serving, and stored/shown AS an estimate — never a lab figure. */
  nutrition?: Record<string, number | string>;
}

/** A finished recipe on its way to the drafts table. Lands UNPUBLISHED — Ava
 *  drafts, the operator publishes, exactly as write_article does. */
export interface RecipeInput {
  name: string;
  slug?: string;
  /** The catalogue seed this was written from, if any. Set it and the seed is
   *  marked built, so it leaves the "to make" backlog instead of lingering
   *  after the dish exists. */
  seed_id?: string | null;
  /** Every cuisine this dish belongs to, first one primary. A dish eaten
   *  across a region — pita, hummus, dolma — is ONE recipe listed under all of
   *  them, never a copy per cuisine. Names or slugs; the host resolves them. */
  cuisines?: string[];
  /** @deprecated single-cuisine form, kept so older callers still resolve. */
  cuisine_slug?: string | null;
  origin_country?: string | null;
  course?: string | null;
  overview?: string | null;
  source_attribution?: string | null;
  cost_tier?: 'budget' | 'moderate' | 'special' | null;
  hero_image_prompt?: string | null;
  ingredients: RecipeIngredientInput[];
  versions: RecipeVersionInput[];
}

/** One dish worth adding — a gap she SEES in a region or collection, with her
 *  reason. The selection is the skill, as in the newsroom's story menu. */
export interface SeedSuggestion {
  region_label: string;
  dish_name: string;
  course: string;
  /** Why it belongs — what the catalogue is missing, or why this dish earns a
   *  place. The operator is owed the reason, not just a name. */
  why: string;
  cuisine_slug?: string;
  diet_hints?: string[];
}

// ─── The check result ────────────────────────────────────────────────────────

export interface RecipeCheckFinding {
  level: SkillLevel;
  /** The ingredient the method names but the version's list does not have. */
  term: string;
  message: string;
}

export interface RecipeCheckResult {
  status: 'pass' | 'fail';
  checked_at: string;
  findings: RecipeCheckFinding[];
  /** Flags the operator agreed were false alarms. Still found by the check,
   *  kept here so they stay visible and can be restored — but they no longer
   *  count against the recipe. */
  dismissed?: Array<RecipeCheckFinding & { reason?: string }>;
}

/**
 * Something Ava asked the operator, recorded so the answer can be acted on in
 * a LATER turn. Publishing a recipe and clearing a flag are his decisions: the
 * tool records the question in one turn and refuses to act until a later one,
 * so there is always a reply of his between the ask and the act.
 */
export interface OperatorAsk {
  /** 'publish', or `clear:<level>:<term>` for one flag. */
  key: string;
  action: 'publish' | 'clear_flag';
  level?: SkillLevel;
  term?: string;
  reason?: string;
  asked_at: string;
}

// ─── Surface-injected backend ────────────────────────────────────────────────

/**
 * Everything the recipe desk cannot do in pure code — the model work and the
 * database — injected by the surface (the web supplies it against Supabase and
 * its provider).
 */
/** An existing recipe's current state, for Ava to READ before she repairs it —
 *  the fix for blind repair. Working only from the check findings, she cannot
 *  tell "flour is missing" from "flour is here as harina"; seeing the real list
 *  she reasons across the gap the deterministic check cannot. */
export interface RecipeSnapshot {
  id: string;
  name: string;
  /** Live (published) or a draft. Optional: older hosts do not report it. */
  visible?: boolean;
  ingredients: Array<{ name: string; level: SkillLevel | null }>;
  /** has_nutrition matters: a version without it is a hole a meal plan falls
   *  through, and the absence is invisible unless we say so here. */
  versions: Array<{ level: SkillLevel; steps: string[]; has_nutrition: boolean }>;
  /** The hero photograph, and whether it is any good. `outdated` means it came
   *  from a superseded engine — the picture is not wrong, it just looks a
   *  generation behind, and a repair is the natural moment to replace it. */
  hero?: { exists: boolean; engine: string | null; outdated: boolean; prompt: string | null };
  validation?: RecipeCheckResult;
}

/** A recipe found by search — enough for Ava to judge "already exists / genuine
 *  variant / duplicate to merge" without reading the whole thing. */
export interface RecipeMatch {
  id: string;
  name: string;
  /** Every cuisine it currently belongs to (primary first). */
  cuisines: string[];
  visible: boolean;
}

export interface RecipeStore {
  /** Persist a drafted recipe (UNPUBLISHED) and return its id. On failure the
   *  reason comes back too — a bare null once had write_recipe reporting a
   *  recipe that was never written. */
  save(recipe: RecipeInput): Promise<{ id: string | null; error?: string }>;

  /** Read an existing recipe's full current state — the shopping list (shared
   *  and per level) and the method — so a repair is done with eyes open. */
  readRecipe(recipeId: string): Promise<RecipeSnapshot | null>;

  /** Re-shoot the hero on the current engine and make it primary. The old one
   *  stays in the gallery — this replaces what is shown, it deletes nothing. */
  regenerateHero(recipeId: string, prompt: string): Promise<{ ok: boolean; engine?: string; error?: string }>;

  /** Fill in a version's per-serving nutrition. Stored as an ESTIMATE — the
   *  host stamps the source, so this can never masquerade as a lab figure. */
  setNutrition(
    recipeId: string,
    level: SkillLevel,
    nutrition: Record<string, number>,
  ): Promise<{ ok: boolean; error?: string }>;

  /** Search existing recipes by dish name — so Ava checks BEFORE she writes.
   *  If a dish already exists she associates the cuisine rather than making a
   *  duplicate; if she spots two of the same, she proposes a merge. Read-only:
   *  it finds, it never changes anything. */
  findRecipe(query: string): Promise<RecipeMatch[]>;

  /**
   * Look at the library without knowing a dish name.
   *
   * findRecipe answers "does THIS dish exist" — the dedup question, which is the
   * only one the Pantry asks. It cannot answer "what have we got", and until
   * this existed nothing could: asked to make a food video with no dish named,
   * Ava had no callable way to see the library, guessed a name, got no match,
   * and concluded we owned no recipes at all. We own 934.
   *
   * Returns the TOTAL as well as a sample, because the count is what stops an
   * empty result being read as an empty library.
   */
  browseRecipes(limit: number, opts?: { shelf?: RecipeShelfSlug }): Promise<{ total: number; sample: RecipeMatch[] }>;

  /**
   * The shopping-list check. The host reads each version's method with the
   * model to list what it NAMES, then compares to what the cook was told to buy
   * using findPhantomIngredients below. Returns the verdict; write_recipe acts
   * on it. Host-side because the model provider lives there.
   */
  check(recipe: RecipeInput): Promise<RecipeCheckResult>;

  /** The targeted repair — add one ingredient (shared or level-specific) to an
   *  existing recipe. This is the fix for a missing line; regeneration is not. */
  addIngredient(
    recipeId: string,
    ingredient: RecipeIngredientInput,
  ): Promise<{ ok: boolean; error?: string }>;

  /** Regenerate ONE part of an existing recipe without touching the rest. */
  reviseSection(
    recipeId: string,
    section: 'overview' | 'ingredients' | SkillLevel,
    /** What to change and nothing else. Without it the section is regenerated
     *  whole — still from the recipe as it stands, but free to drift. */
    instruction?: string | null,
  ): Promise<{ ok: boolean; error?: string }>;

  /** Re-run the check on an EXISTING recipe (by id) and return what's missing. */
  recheck(recipeId: string): Promise<RecipeCheckResult | null>;

  /** Record a question for the operator (see OperatorAsk); replaces one with the same key. */
  recordAsk?(recipeId: string, ask: OperatorAsk): Promise<{ ok: boolean; error?: string }>;
  /** The recorded question with this key, if there is one. */
  findAsk?(recipeId: string, key: string): Promise<OperatorAsk | null>;
  /** Make the recipe live. Refuses unless its check passes. Clears the publish ask. */
  publishRecipe?(recipeId: string): Promise<{ ok: boolean; error?: string; name?: string }>;
  /** Mark one flag a false alarm: it moves to `dismissed` and stops counting. Clears its ask. */
  dismissFinding?(recipeId: string, d: { level: SkillLevel; term: string; reason: string }): Promise<{ ok: boolean; error?: string; validation?: RecipeCheckResult }>;
  /** Undo a dismissal: the flag counts again from the next check. */
  restoreFinding?(recipeId: string, level: SkillLevel, term: string): Promise<{ ok: boolean; error?: string; validation?: RecipeCheckResult }>;

  /** Find gaps in the catalogue for a region/collection — the honest additions. */
  proposeSeeds(brief: { region?: string; collection?: string; count?: number }): Promise<SeedSuggestion[]>;
}

// ─── The shopping-list check (pure) ──────────────────────────────────────────
//
// Given the ingredients a method NAMES (extracted by the host's model) and the
// ingredients the cook was told to BUY, which named items are missing? This is
// the deterministic heart, kept free of model or network so it is testable and
// identical wherever it runs.

/** Preparation and form words — they qualify a food, they are not one. */
const MODIFIERS = new Set([
  'fresh', 'dried', 'ground', 'whole', 'large', 'small', 'medium', 'chopped',
  'sliced', 'minced', 'grated', 'finely', 'roughly', 'ripe', 'raw', 'cooked',
  'unsalted', 'salted', 'plain', 'extra', 'virgin', 'light', 'dark', 'hot',
  'cold', 'warm', 'boiling', 'chilled', 'room', 'temperature', 'good', 'quality',
  'free', 'range', 'organic', 'toasted', 'roasted', 'smoked', 'frozen', 'canned',
  'jarred', 'tinned', 'neutral', 'fine', 'coarse', 'thick', 'thin', 'mild',
  'sweet', 'sour', 'bitter', 'strong', 'weak', 'best',
  'leaf', 'leaves', 'clove', 'cloves', 'seed', 'seeds', 'pod', 'pods', 'stick',
  'sticks', 'sprig', 'sprigs', 'piece', 'pieces', 'bunch', 'head', 'stalk',
  'stalks', 'slice', 'slices', 'pinch', 'handful', 'knob', 'strip', 'strips',
]);

/** So common that naming one proves nothing — every kitchen has them. */
const PANTRY_STAPLES = new Set([
  'water', 'ice', 'salt', 'pepper', 'oil', 'sugar', 'flour', 'stock', 'broth',
  'sauce', 'paste', 'juice', 'zest', 'powder', 'spice', 'herb', 'seasoning',
  'garnish', 'dressing', 'batter', 'dough', 'mixture', 'liquid',
]);

/** Collective nouns — "toast the whole spices" refers to what's already listed. */
const COLLECTIVE_NOUNS = new Set([
  'spice', 'spices', 'herb', 'herbs', 'vegetable', 'vegetables', 'aromatic',
  'aromatics', 'seasoning', 'seasonings', 'ingredient', 'ingredients',
  'topping', 'toppings', 'filling', 'garnish', 'garnishes', 'marinade',
  'mixture', 'remainder', 'rest', 'solids', 'liquids', 'greens', 'produce',
  // Found by repairing 250 recipes: the gate kept demanding these be added to
  // shopping lists, and every time it was asked for a quantity the answer was
  // "that is not a thing you buy". A method saying "balance with acid" or
  // "add the spice blend" is pointing at what is already listed.
  'acid', 'acidity', 'fat', 'starch', 'starches', 'protein', 'proteins',
  'seafood', 'shellfish', 'meat', 'meats', 'seasoning packet', 'spice blend',
  'spice mix', 'spice paste', 'blend', 'nuts', 'pulses', 'legumes', 'grains',
  'sweetener', 'thickener', 'condiment', 'condiments', 'accompaniment',
  'accompaniments', 'leftovers', 'trimmings', 'scraps', 'base', 'components',
  // "Rehydrated fungi" is the dried mushrooms already on the list, soaked.
  // "Alliums" is the onion and garlic. "Joints" is the chicken. A method
  // reaching for the general word is pointing at the particular ones.
  'dairy', 'allium', 'alliums', 'joint', 'joints', 'fungi', 'fungus',
  'coagulant', 'culture', 'starter', 'packet', 'sachet', 'cube',
]);

/** Composed sub-preparations — made in-recipe from listed components, not bought.
 *  A béchamel is butter, flour and milk; a ragù is the meat and tomato already
 *  listed. Accepts a small false-negative risk (a genuinely missing base sauce
 *  won't flag) which is obvious to a cook anyway. */
const COMPOSED_PREPARATIONS = new Set([
  'bechamel', 'béchamel', 'roux', 'ragu', 'ragù', 'ragout', 'caramel', 'custard',
  'ganache', 'praline', 'dough', 'batter', 'slurry', 'brine', 'stock', 'sauce',
  'paste', 'marinade', 'dressing', 'glaze', 'reduction', 'sofrito', 'mirepoix',
  'gremolata',
  // Made DURING cooking, from things already bought. Aglio e olio failed its
  // check for not listing "pasta water" — you cannot buy the water the pasta
  // was boiled in, and a cook who needed telling would be lost long before.
  'pasta water', 'cooking water', 'cooking liquid', 'poaching liquid',
  'blanching water', 'starchy water', 'vinaigrette', 'emulsion', 'crumb',
  'breadcrumb', 'breadcrumbs', 'zest', 'juice', 'puree', 'purée', 'coulis',
  'stock cube', 'pan juices', 'drippings', 'fond', 'syrup', 'compote',
]);

/** Kit, not food. */
const EQUIPMENT_WORDS = new Set([
  'pan', 'pot', 'skillet', 'wok', 'saucepan', 'stockpot', 'casserole', 'dish',
  'tray', 'sheet', 'rack', 'bowl', 'mortar', 'pestle', 'skewer', 'string',
  'whisk', 'spoon', 'spatula', 'knife', 'board', 'grater', 'strainer', 'sieve',
  'colander', 'ricer', 'blender', 'processor', 'mixer', 'thermometer', 'tin',
  'mould', 'mold', 'paper', 'foil', 'cloth', 'towel', 'jar', 'lid', 'oven',
  'griddle', 'steamer', 'basket', 'ladle', 'tongs', 'peeler', 'roller', 'pin',
  // Kit a method names but nobody eats. Charcoal is for the dhungar smoking
  // trick in a dal; pimento wood is what jerk is smoked over; a corn husk
  // wraps a tamale and is thrown away.
  'parchment', 'cheesecloth', 'muslin', 'twine', 'charcoal', 'wood', 'husk',
  'husks', 'toothpick', 'skewers', 'weight', 'weights', 'wrap', 'film',
]);

const SYNONYMS: string[][] = [
  ['scallion', 'spring onion', 'green onion'],
  ['coriander', 'cilantro'],
  ['aubergine', 'eggplant'],
  ['courgette', 'zucchini'],
  ['chickpea', 'garbanzo'],
  ['prawn', 'shrimp'],
  ['beetroot', 'beet'],
  ['rocket', 'arugula'],
  ['cornflour', 'cornstarch'],
  // Common name vs the formal/DOP name a list often uses (parmesan vs the
  // listed "Parmigiano-Reggiano"). Head token only — phrases split on
  // spaces/hyphens before folding.
  ['parmesan', 'parmigiano'],
  // Single words only. synGroup indexes each entry verbatim and contentWords
  // looks up word by word, so a multi-word entry like 'spring onion' can only
  // ever match through its single-word siblings.
  ['lentil', 'dal', 'dhal', 'daal'],
  // Ghee IS clarified butter — a recipe that lists butter and then says ghee
  // is not missing anything.
  ['ghee', 'butter'],
  // beyaz peynir, queso, fromage: the word for cheese in the cuisine's own
  // language, against a list that wrote it in English.
  ['peynir', 'cheese', 'queso'],
];
const synGroup = new Map<string, number>();
SYNONYMS.forEach((grp, i) => grp.forEach((w) => synGroup.set(w, i)));

/** The -ves plurals that really come from -f/-fe. Anything else ending -ves
 *  just drops its "s" (olives, chives, endives, cloves). */
const VES_TO_F: Record<string, string> = {
  leaves: 'leaf', halves: 'half', loaves: 'loaf', calves: 'calf', shelves: 'shelf',
  knives: 'knife', wolves: 'wolf', lives: 'life', wives: 'wife', scarves: 'scarf',
};

function stem(w: string): string {
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  // -ves → -f only for the words that really make it (leaf, half, loaf…).
  // Everywhere else the "e" is the word's own: olives → olive, chives →
  // chive. The blanket rule turned them into "olif" and "chif", which matched
  // nothing on a list, and flagged 5 recipes for missing what they had.
  const vesToF = VES_TO_F[w];
  if (vesToF) return vesToF;
  if (w.endsWith('oes') && w.length > 4) return w.slice(0, -2);
  // Only after a sibilant, where English actually adds "es" (dishes→dish);
  // elsewhere only the "s" is plural (chives→chive, NOT chiv).
  if (w.endsWith('es') && w.length > 4 && /(s|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
  return w;
}

/** Fold accents to ASCII so "ragù"→"ragu", "béchamel"→"bechamel",
 *  "jalapeño"→"jalapeno" — otherwise the [^a-z] strip below shreds an accented
 *  letter into a word break and the term stops matching its own set entry. */
const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Content words of a phrase IN ORDER: stemmed, synonym-folded, modifiers out. */
function contentWords(phrase: string): string[] {
  return fold(phrase ?? '')
    .toLowerCase()
    .replace(/[^a-z\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((w) => w.length > 2 && !MODIFIERS.has(w))
    .map((w) => {
      const s = stem(w);
      const g = synGroup.get(s);
      return g === undefined ? s : `syn${g}`;
    });
}

const headNoun = (item: string): string => {
  const words = fold(item).toLowerCase().replace(/[^a-z\s]/g, ' ').trim().split(/\s+/);
  return words[words.length - 1] ?? '';
};

/** True when a named item is not really a bought ingredient — kit, a collective,
 *  a composed preparation, or nothing distinctive once staples are stripped. */
function isNonIngredient(item: string): boolean {
  // Test the WHOLE phrase as well as the head noun, and stem the head before
  // looking it up. Neither was true before, and it quietly disabled a third of
  // these lists: "pasta water" was checked as "water", "pan juices" as
  // "juices" (never matching the entry "juice"), and every multi-word entry —
  // "seasoning packet", "cooking liquid" — could not match anything at all.
  // Adding more words to a list that is not consulted is not a fix.
  const phrase = fold(item ?? '').toLowerCase().replace(/[^a-z\s]/g, ' ').trim().replace(/\s+/g, ' ');
  const head = headNoun(item);
  const inAnyList = (k: string) =>
    !!k && (EQUIPMENT_WORDS.has(k) || COLLECTIVE_NOUNS.has(k) || COMPOSED_PREPARATIONS.has(k));
  if (inAnyList(phrase) || inAnyList(head) || inAnyList(stem(head))) return true;

  const words = contentWords(item);
  return words.length > 0 && words.every((w) => PANTRY_STAPLES.has(w));
}

/**
 * The shopping-list check, pure.
 *
 * @param named       ingredients the method NAMES (the host's model extracted these)
 * @param available   ingredients the cook was told to buy for this version
 *                    (shared + this level's own)
 * @param dishName    the dish's own name — a method refers to what it makes
 *                    ("the salsa", "the bread"), which is not a missing ingredient
 * @returns the named items that appear nowhere in `available`
 */
export function findPhantomIngredients(
  named: string[],
  available: string[],
  dishName = '',
): string[] {
  const covered = new Set<string>();
  for (const ing of available) for (const w of contentWords(ing)) covered.add(w);
  for (const w of contentWords(dishName)) covered.add(w);

  const phantoms: string[] = [];
  const seen = new Set<string>();
  for (const item of named) {
    if (isNonIngredient(item)) continue;
    const words = contentWords(item);
    if (!words.length) continue;
    // Covered if ANY content word matches something bought — "lemon" is
    // satisfied by "lemon juice", "cumin" by "ground cumin".
    if (words.some((w) => covered.has(w))) continue;
    const sig = words.slice().sort().join('+');
    if (seen.has(sig)) continue;
    seen.add(sig);
    phantoms.push(item);
  }
  return phantoms;
}

/**
 * Run the shopping-list check across every version and assemble the verdict.
 * The host has already extracted what each version's method names; this does
 * the pure comparison and shapes the result.
 */
export function checkRecipeShoppingList(
  recipe: { name: string; ingredients: RecipeIngredientInput[] },
  namedByLevel: Partial<Record<SkillLevel, string[]>>,
  now: string,
): RecipeCheckResult {
  const shared = recipe.ingredients.filter((i) => !i.level);
  const findings: RecipeCheckFinding[] = [];

  for (const level of Object.keys(namedByLevel) as SkillLevel[]) {
    const named = namedByLevel[level] ?? [];
    const available = [...shared, ...recipe.ingredients.filter((i) => i.level === level)].map((i) => i.name);
    for (const term of findPhantomIngredients(named, available, recipe.name)) {
      findings.push({
        level,
        term,
        message: `The ${level} method uses "${term}" but it is not in the ingredients for that version.`,
      });
    }
  }

  return { status: findings.length ? 'fail' : 'pass', checked_at: now, findings };
}

// ─── False alarms the operator cleared ──────────────────────────────────────

/** One flag the operator agreed was a false alarm, as stored on the recipe. */
export interface RecipeDismissal {
  level: SkillLevel;
  term: string;
  reason: string;
  at: string;
}

/** The key that identifies one flag across checks: level + the term, case and space folded. */
export const flagKey = (level: string, term: string): string =>
  `${level}:${String(term ?? '').toLowerCase().replace(/\s+/g, ' ').trim()}`;

/**
 * Apply the operator's cleared flags to a fresh verdict.
 *
 * The check runs from scratch every time, so a dismissal cannot live inside the
 * verdict — the next recheck would bring the flag straight back. It lives on
 * the recipe, and every verdict is passed through here before it is stored. A
 * cleared flag moves to `dismissed` (still visible, still restorable); the
 * status is decided by what is left.
 */
export function applyDismissals(verdict: RecipeCheckResult, dismissals: RecipeDismissal[] | null | undefined): RecipeCheckResult {
  const cleared = new Map((dismissals ?? []).map((d) => [flagKey(d.level, d.term), d]));
  if (!cleared.size) return { ...verdict, dismissed: undefined };
  const findings: RecipeCheckFinding[] = [];
  const dismissed: Array<RecipeCheckFinding & { reason?: string }> = [];
  for (const f of verdict.findings) {
    const d = cleared.get(flagKey(f.level, f.term));
    if (d) dismissed.push({ ...f, reason: d.reason });
    else findings.push(f);
  }
  return {
    ...verdict,
    findings,
    ...(dismissed.length ? { dismissed } : { dismissed: undefined }),
    status: findings.length ? 'fail' : 'pass',
  };
}
