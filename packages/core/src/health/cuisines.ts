/**
 * The cuisines a person can choose, grouped by region (Health planning, Part 2,
 * 22 Dec 2026).
 *
 * The profile offered 20 while the library held 53. This is every cuisine in
 * the library except "Universal", which marks dishes that belong to no cuisine
 * and so is nobody's home cooking.
 *
 * The regions are OURS, not the database's: `cuisines.region` leaves several
 * alone in a region of one (Hungarian, Turkish, Uzbek), and a region is only
 * useful here if it can offer a neighbour when a small cuisine runs thin.
 *
 * Pure data and pure functions: safe to import from a browser bundle.
 */

export interface CuisineGroup {
  slug: string;
  /** i18n key for the heading. Cuisine names themselves are the library's. */
  labelKey: string;
  cuisines: ReadonlyArray<{ slug: string; name: string }>;
}

const group = (slug: string, names: string[]): CuisineGroup => ({
  slug,
  labelKey: `health.cuisine_group.${slug}`,
  cuisines: names.map((name) => ({ slug: name.toLowerCase().replace(/ /g, '_'), name })),
});

export const CUISINE_GROUPS: readonly CuisineGroup[] = [
  group('northern_europe', ['British', 'German', 'Scandinavian']),
  group('southern_europe', ['Italian', 'French', 'Spanish', 'Greek', 'Portuguese']),
  group('eastern_europe', ['Polish', 'Ukrainian', 'Russian', 'Hungarian', 'Balkan']),
  group('middle_east', ['Turkish', 'Lebanese', 'Israeli', 'Persian', 'Iraqi']),
  group('caucasus_central_asia', ['Georgian', 'Armenian', 'Uzbek', 'Afghan']),
  group('africa', ['Moroccan', 'Egyptian', 'Ethiopian', 'West African', 'South African']),
  group('south_asia', ['Indian', 'Pakistani', 'Bangladeshi', 'Sri Lankan', 'Nepalese']),
  group('southeast_asia', ['Thai', 'Vietnamese', 'Indonesian', 'Malaysian', 'Filipino', 'Singaporean', 'Burmese']),
  group('east_asia', ['Chinese', 'Japanese', 'Korean']),
  group('latin_america', ['Mexican', 'Central American', 'Peruvian', 'Brazilian', 'Argentine', 'Colombian', 'Caribbean']),
  group('north_america_pacific', ['American', 'Hawaiian', 'Australian']),
];

export const ALL_CUISINES: ReadonlyArray<{ slug: string; name: string }> = CUISINE_GROUPS.flatMap((g) => g.cuisines);

/** 'Middle Eastern', 'middle_eastern' and 'middle-eastern' are one thing. */
export const cuisineKey = (s: string): string => s.trim().toLowerCase().replace(/[\s-]+/g, '_');

/** Answers the old list of 20 allowed that are a region, not a cuisine. */
const REGION_ANSWERS: Readonly<Record<string, string>> = { mediterranean: 'southern_europe' };

/** The name to show: the library's, or the answer tidied when it is older than this list. */
export function cuisineName(slug: string): string {
  const key = cuisineKey(slug);
  const hit = ALL_CUISINES.find((c) => c.slug === key);
  if (hit) return hit.name;
  const s = key.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Answers as library cuisines: a region answer becomes every cuisine in it. */
export function expandCuisines(slugs: readonly string[] | null | undefined): string[] {
  const out = new Set<string>();
  for (const s of slugs ?? []) {
    const key = cuisineKey(s);
    const region = REGION_ANSWERS[key];
    if (region) CUISINE_GROUPS.find((g) => g.slug === region)?.cuisines.forEach((c) => out.add(c.slug));
    else if (key) out.add(key);
  }
  return [...out];
}

/** "Eastern European", "African" and "Middle Eastern" name a region too. */
const regionNamed = (key: string): CuisineGroup | undefined =>
  CUISINE_GROUPS.find((g) => [g.slug, `${g.slug}n`, `${g.slug}an`, `${g.slug}ern`].includes(key) || (REGION_ANSWERS[key] === g.slug));

/**
 * What a search was asked for, as library cuisines: a cuisine, a whole region,
 * or "home" for their own home cooking. Anything not recognised is handed back
 * rather than searched for, because an unknown slug finds nothing and looks
 * like an empty library.
 */
export function resolveCuisines(asked: readonly string[], home?: readonly string[] | null): { slugs: string[]; unknown: string[]; region: boolean } {
  const slugs = new Set<string>(), unknown: string[] = [];
  let region = false;
  for (const a of asked) {
    const key = cuisineKey(a);
    const group = regionNamed(key);
    if (key === 'home') expandCuisines(home).forEach((s) => slugs.add(s));
    else if (key === 'universal' || ALL_CUISINES.some((c) => c.slug === key)) slugs.add(key);
    else if (group) { region = true; group.cuisines.forEach((c) => slugs.add(c.slug)); }
    else unknown.push(a);
  }
  return { slugs: [...slugs], unknown, region };
}

/** The rest of the regions these cuisines are in: who to turn to when a home cuisine runs thin. */
export function neighbourCuisines(slugs: readonly string[] | null | undefined): string[] {
  const own = new Set(expandCuisines(slugs));
  return CUISINE_GROUPS
    .filter((g) => g.cuisines.some((c) => own.has(c.slug)))
    .flatMap((g) => g.cuisines.map((c) => c.slug))
    .filter((s) => !own.has(s));
}

/** How far from home cooking they want to go. */
export type FoodAdventure = 'close_to_home' | 'a_mix' | 'surprise_me';

export interface CuisineTaste {
  cuisines?: string[] | null;
  home_cuisines?: string[] | null;
  adventure?: string | null;
}

/**
 * How strongly a dish's cuisine suits them; 0 is neutral. It orders the
 * library and never hides anything.
 *
 *   close to home   home first, then favourites, then neighbours
 *   a mix           home and favourites alike (also when they have not said)
 *   surprise me     only a light nod to favourites, so nothing crowds the rest out
 */
export function cuisineScore(cuisine: string | null | undefined, food: CuisineTaste | null | undefined): number {
  if (!cuisine || !food) return 0;
  const key = cuisineKey(cuisine);
  const home = expandCuisines(food.home_cuisines).includes(key);
  const favourite = expandCuisines(food.cuisines).includes(key);
  if (food.adventure === 'surprise_me') return favourite ? 1 : 0;
  if (food.adventure === 'close_to_home') {
    return home ? 4 : favourite ? 2 : neighbourCuisines(food.home_cuisines).includes(key) ? 1 : 0;
  }
  return home || favourite ? 2 : 0;
}
