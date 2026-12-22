/**
 * What someone is working towards: one main goal and, if they have one, a
 * second (Health planning, Part 2, 22 Dec 2026).
 *
 * The words are the Exercises tab's goal chips wherever a chip says the same
 * thing, by sharing its key, so "Build muscle" is one phrase everywhere. The
 * stored values from before are unchanged, so nobody is asked again.
 *
 * Pure: safe to import from a browser bundle.
 */

export type HealthGoal =
  | 'fat_loss' | 'muscle_gain' | 'strength' | 'conditioning' | 'mobility'
  | 'maintenance' | 'athletic' | 'recovery' | 'longevity';

export const HEALTH_GOALS: ReadonlyArray<{ value: HealthGoal; labelKey: string; hintKey: string }> = [
  { value: 'fat_loss',     labelKey: 'health.profile.goal.fat_loss',      hintKey: 'health.profile.goal.fat_loss.hint' },
  { value: 'muscle_gain',  labelKey: 'health.browse.goal.hypertrophy',    hintKey: 'health.profile.goal.muscle_gain.hint' },
  { value: 'strength',     labelKey: 'health.browse.goal.strength',       hintKey: 'health.profile.goal.strength.hint' },
  { value: 'conditioning', labelKey: 'health.browse.goal.conditioning',   hintKey: 'health.profile.goal.conditioning.hint' },
  { value: 'mobility',     labelKey: 'health.browse.goal.mobility',       hintKey: 'health.profile.goal.mobility.hint' },
  { value: 'maintenance',  labelKey: 'health.profile.goal.maintenance',   hintKey: 'health.profile.goal.maintenance.hint' },
  { value: 'athletic',     labelKey: 'health.profile.goal.athletic',      hintKey: 'health.profile.goal.athletic.hint' },
  { value: 'recovery',     labelKey: 'health.profile.goal.recovery',      hintKey: 'health.profile.goal.recovery.hint' },
  { value: 'longevity',    labelKey: 'health.profile.goal.longevity',     hintKey: 'health.profile.goal.longevity.hint' },
];

interface Goals<G> { primary: G | null; secondary?: G | null }

/** The two goals as they count: a second that repeats the main is no second. */
export function goalsOf<G extends string>(goals: Partial<Goals<G>> | null | undefined): { main: G | null; second: G | null } {
  const main = goals?.primary ?? null;
  const second = goals?.secondary ?? null;
  // A second with no main can only come from an odd save. It is their one goal.
  if (!main) return { main: second, second: null };
  return { main, second: second === main ? null : second };
}

/**
 * A tap on a goal card. The first is the main goal, the next is the second,
 * and another replaces the second. Tapping a chosen one takes it off; taking
 * off the main one moves the second up.
 */
export function tapGoal<G extends string>(goals: Partial<Goals<G>> | null | undefined, tapped: G): { primary: G | null; secondary: G | null } {
  const { main, second } = goalsOf(goals);
  if (tapped === main) return { primary: second, secondary: null };
  if (tapped === second) return { primary: main, secondary: null };
  if (!main) return { primary: tapped, secondary: null };
  return { primary: main, secondary: tapped };
}
