/**
 * Library names in the app's language for a saved plan's rows.
 *
 * A plan row keeps the catalogue slug it came from (`ref`) next to the name it
 * was saved with. Entries stay in the language they were written in, but a
 * row that still carries the LIBRARY's name is the library's text, not the
 * person's, so it follows the app's language like the library itself does.
 *
 * The platform's /api/health/names returns, per slug, the name in the
 * requested language and every name the item has in any language (`known`,
 * English included). A row is swapped only when its saved name is one of
 * `known`: a row the person renamed is left in their own words.
 *
 * Shared by the extension dashboard and the IDE so the rule is written once.
 */

export interface CatalogueName {
  name: string;
  known: string[];
}

export interface CatalogueNames {
  exercise: Record<string, CatalogueName>;
  recipe: Record<string, CatalogueName>;
}

type Row = { ref?: { kind?: string; slug?: string } | null; name?: string | null };
type DayLike = { training?: Row[] | null; meals?: Row[] | null };
type PlanLike = { days?: DayLike[] | null };

export const NAMES_ENDPOINT = 'https://avasupernova.com/api/health/names';

export function emptyCatalogueNames(): CatalogueNames {
  return { exercise: {}, recipe: {} };
}

/** Linked slugs across these plans that `names` does not cover yet. */
export function missingCatalogueSlugs(
  plans: Array<PlanLike | null | undefined>,
  names: CatalogueNames,
): { exercise: string[]; recipe: string[] } {
  const ex = new Set<string>();
  const rec = new Set<string>();
  for (const p of plans) {
    for (const d of p?.days ?? []) {
      for (const r of d?.training ?? []) if (r?.ref?.slug && !names.exercise[r.ref.slug]) ex.add(r.ref.slug);
      for (const r of d?.meals ?? []) if (r?.ref?.slug && !names.recipe[r.ref.slug]) rec.add(r.ref.slug);
    }
  }
  return { exercise: [...ex], recipe: [...rec] };
}

/** The endpoint URL for these slugs, or null when there is nothing to ask. */
export function catalogueNamesUrl(locale: string, slugs: { exercise: string[]; recipe: string[] }): string | null {
  if (!slugs.exercise.length && !slugs.recipe.length) return null;
  const qs = new URLSearchParams({ locale });
  if (slugs.exercise.length) qs.set('exercise', slugs.exercise.slice(0, 200).join(','));
  if (slugs.recipe.length) qs.set('recipe', slugs.recipe.slice(0, 200).join(','));
  return `${NAMES_ENDPOINT}?${qs.toString()}`;
}

export function mergeCatalogueNames(a: CatalogueNames, b: Partial<CatalogueNames> | null | undefined): CatalogueNames {
  return {
    exercise: { ...a.exercise, ...(b?.exercise ?? {}) },
    recipe: { ...a.recipe, ...(b?.recipe ?? {}) },
  };
}

function swap<R extends Row>(row: R, table: Record<string, CatalogueName>): R {
  const slug = row?.ref?.slug;
  if (!slug) return row;
  const hit = table[slug];
  if (!hit || !hit.name || row.name === hit.name) return row;
  // Renamed by the person (or never the library's name): leave it alone.
  if (!row.name || !hit.known.includes(row.name)) return row;
  return { ...row, name: hit.name };
}

/**
 * The plan with library-named rows in the names' language. Returns the SAME
 * object when nothing changes, so a caller holding React state can skip a
 * re-render.
 */
export function applyCatalogueNames<T extends PlanLike>(plan: T, names: CatalogueNames): T {
  if (!plan?.days?.length) return plan;
  let changed = false;
  const days = plan.days.map((d) => {
    if (!d) return d;
    const training = d.training?.map((r) => swap(r, names.exercise));
    const meals = d.meals?.map((r) => swap(r, names.recipe));
    const tChanged = !!training && training.some((r, i) => r !== d.training![i]);
    const mChanged = !!meals && meals.some((r, i) => r !== d.meals![i]);
    if (!tChanged && !mChanged) return d;
    changed = true;
    return { ...d, ...(tChanged ? { training } : {}), ...(mChanged ? { meals } : {}) };
  });
  return changed ? { ...plan, days } : plan;
}
