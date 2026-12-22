// ─── The gym — exercise types, the store contract, and the checks ────────────
//
// The recipe desk's central lie was the dish that reads perfectly and cannot be
// cooked. The gym's is worse, because it can hurt someone: an exercise whose
// steps say "grip the dumbbells" while it is filed as bodyweight, a demo
// picture showing a leg press above the words "hack squat", or a movement with
// no note that it is the wrong idea for a bad shoulder.
//
// Same discipline as the Pantry and the newsroom: the guarantee is ENFORCED IN
// CODE, not requested in a prompt.
//
// The split mirrors recipes/index.ts exactly:
//   · The deterministic comparisons live HERE, pure, no model and no network.
//   · Reading a method with a model, looking at an image, and writing to the
//     database are the SURFACE's job, injected as an ExerciseStore.

// ─── Shape ───────────────────────────────────────────────────────────────────

/** How the body is being asked to move. This — not the muscle list — is what
 *  balances a training week. A programme with four presses and no hinge is
 *  badly built even if the muscle counts look even, and you cannot see that by
 *  reading muscle groups alone. */
import type { ExerciseShelfSlug, ExerciseBodyPartSlug } from '../health/exercise-shelves.js';
export type MovementPattern =
  | 'squat' | 'hinge' | 'lunge'
  | 'push_horizontal' | 'push_vertical'
  | 'pull_horizontal' | 'pull_vertical'
  | 'carry' | 'rotation' | 'anti_rotation'
  | 'gait' | 'isolation' | 'mobility';

export const MOVEMENT_PATTERNS: MovementPattern[] = [
  'squat', 'hinge', 'lunge', 'push_horizontal', 'push_vertical',
  'pull_horizontal', 'pull_vertical', 'carry', 'rotation', 'anti_rotation',
  'gait', 'isolation', 'mobility',
];

/** Push or pull, and one side or both. Two facts a programme needs constantly:
 *  push/pull to balance a session, unilateral to find and fix a side-to-side
 *  difference that a barbell will happily hide for years. */
export type ForceType = 'push' | 'pull' | 'static';
export type Laterality = 'bilateral' | 'unilateral' | 'alternating';

export interface ExerciseMuscleInput {
  /** Muscle group name or slug — the host resolves it. */
  muscle: string;
  /** primary = what the exercise is FOR. Everything else is secondary. An
   *  exercise with no primary cannot be programmed: nothing can ask for it. */
  role: 'primary' | 'secondary';
}

export interface ExerciseStepInput {
  action: string;
  notes?: string | null;
  /** Cues that stop an injury rather than improve a number. Surfaced in the
   *  app at the step they belong to, not buried in a paragraph underneath. */
  safety_flag?: boolean;
}

/** How to actually programme it. The library already carries this well; it is
 *  restated in the contract so a new exercise cannot land without it. */
export interface ExerciseRoutineInput {
  sets?: number;
  reps_target?: string;
  rest_seconds?: number;
  tempo?: string;
  frequency_per_week?: string;
  /** How the load goes up — the sentence that turns a list of exercises into
   *  a plan that gets somewhere. */
  progression?: string;

  /** EFFORT, not just volume. Sets and reps describe how much; without this
   *  nothing describes how hard, and every plan feels identical. RPE 1–10, or
   *  a percentage of one-rep max where that is the sensible language. */
  rpe?: number | null;
  percent_1rm?: string | null;

  /** Roughly how long one set takes, INCLUDING the rest after it. This is the
   *  number that makes "I have 30 minutes" work — without it a plan can pick
   *  exercises but cannot tell anyone whether the session fits. */
  seconds_per_set?: number | null;
}

/** Cardio is not strength with different numbers. Zone 2 steady state and
 *  intervals are different prescriptions, and a sets-and-reps schema cannot
 *  express either — which is why the library's 15 cardio entries currently
 *  cannot be programmed properly. */
export interface CardioPrescriptionInput {
  style?: 'steady' | 'interval' | 'circuit' | 'sprint';
  duration_minutes?: number | null;
  heart_rate_zone?: string | null;
  work_seconds?: number | null;
  rest_seconds?: number | null;
  rounds?: number | null;
}

/** Where it sits IN a session. Without this a plan can choose exercises but
 *  cannot order them, and heavy squats end up after the finisher. */
export type SessionRole = 'main' | 'accessory' | 'finisher' | 'warmup' | 'cooldown' | 'mobility';

/** Structured so the PLANNER can use it. Free text reads well and cannot be
 *  filtered: if someone's health profile says knee problems, the plan builder
 *  has to exclude automatically, and prose cannot be queried. The sentence
 *  still matters — it just travels alongside the code, not instead of it. */
export interface ContraindicationInput {
  /** Condition key the health profile also speaks: 'knee_pain', 'pregnancy',
   *  'hypertension', 'lower_back_pain', 'shoulder_impingement'. */
  condition: string;
  severity: 'avoid' | 'caution' | 'modify';
  /** Why, and what to do instead. "Avoid" without a substitute is a dead end
   *  for the person reading it. */
  note?: string | null;
}

export interface ExerciseInput {
  name: string;
  slug?: string;
  seed_id?: string | null;
  exercise_type?: string | null;
  movement_pattern?: MovementPattern | null;
  force_type?: ForceType | null;
  laterality?: Laterality | null;
  /** 1–5. Meaningless unless the library actually spreads across it — 132 of
   *  170 exercises sat at 3, which is a library with one difficulty wearing a
   *  number. */
  difficulty?: number | null;
  description?: string | null;
  beginner_detail?: string | null;
  /** Counterpart to beginner_detail: what the experienced lifter wants —
   *  tempo, load and rep guidance, how to progress, the variations worth
   *  knowing. The 16 Sep review scored this 1.1/5 across the whole library
   *  because it had no home. */
  advanced_detail?: string | null;
  common_mistakes?: string | null;
  muscles: ExerciseMuscleInput[];
  /** Everything the movement requires. "Bodyweight" is a real answer. */
  equipment: string[];
  /** Kit that only ADDS LOAD (dumbbells on a lunge): the move works without it,
   *  so it is never a reason someone cannot do it, and it does not keep a move
   *  off the No equipment shelf. Stored as exercise_equipment.optional. */
  optional_equipment?: string[];
  /** Kit where any ONE will do ("a dumbbell or kettlebell"). Never repeated in
   *  equipment: listed there, someone would need both. */
  either_equipment?: string[];
  /** strength / hypertrophy / conditioning / hiit / hybrid … Decides the goal
   *  chip and whether it is on Sweat it out. Derived from exercise_type when
   *  not given. */
  workout_type?: string | null;
  steps: ExerciseStepInput[];
  routine?: ExerciseRoutineInput | null;
  cardio?: CardioPrescriptionInput | null;
  /** Main lift, accessory, finisher, warm-up, cool-down. Decides where in a
   *  session it can go. */
  session_role?: SessionRole | null;
  /** Short imperative cues — "chest up", "screw your feet into the floor".
   *  The steps are the sequence; these are what a coach says while you are
   *  under the bar, and what a demo image or video gets captioned with. */
  coaching_cues?: string[];
  /** Who should not do this, and why. Empty is a valid answer for a bodyweight
   *  squat; it is not a valid answer for a loaded overhead press. */
  contraindications?: ContraindicationInput[];
  /** A DIFFERENT exercise doing the same job when the kit is missing or the
   *  movement hurts. Not the same as a progression — that is this movement
   *  made harder; this is another movement doing its work. */
  substitutions?: string[];
  /** Names of easier and harder versions of the SAME movement. This is how a
   *  plan adapts to a person instead of handing everyone the same session:
   *  a press-up regresses to knees, progresses to decline. */
  regression_of?: string | null;
  progression_to?: string | null;
  /** The subject of the demo photograph — a person mid-movement, not a room. */
  demo_image_prompt?: string | null;
}

// ─── Check results ───────────────────────────────────────────────────────────

export type ExerciseFindingKind =
  | 'equipment'        // the method uses kit the exercise does not list
  | 'no_primary'       // nothing to programme it by
  | 'no_pattern'       // cannot be balanced in a week
  | 'image_mismatch'   // the demo shows a different exercise
  | 'unsafe'           // a loaded/overhead movement with nothing said about risk
  // The WRITING. The 16 Sep 2026 review found 170 of 184 exercises with no
  // cues and none with advanced guidance — every one had passed this check,
  // because it never read a word. The standard is "helpful for users of ALL
  // levels", and that is a property of the text, so the text is checked.
  | 'thin_steps'       // fewer than three steps is not a method
  | 'no_description'
  | 'no_beginner'      // nothing for the first-timer
  | 'no_advanced'      // nothing for the experienced lifter
  | 'no_mistakes'
  | 'no_cues';         // fewer than three coaching cues

export interface ExerciseCheckFinding {
  kind: ExerciseFindingKind;
  term: string;
  message: string;
}

export interface ExerciseCheckResult {
  status: 'pass' | 'fail';
  checked_at: string;
  findings: ExerciseCheckFinding[];
}

// ─── Store contract ──────────────────────────────────────────────────────────

export interface ExerciseSnapshot {
  id: string;
  name: string;
  equipment: string[];
  muscles: Array<{ muscle: string; role: string }>;
  steps: string[];
  movement_pattern: string | null;
  difficulty: number | null;
  contraindications: Array<{ condition: string; severity: string; note?: string | null }>;
  session_role: string | null;
  /** The writing. Absent from the snapshot until 20 Sep 2026, so the check
   *  could say "no beginner detail" and the reader of the entry could not see
   *  whether the advanced half was there either — she was guessing. */
  description?: string | null;
  beginner_detail?: string | null;
  advanced_detail?: string | null;
  common_mistakes?: string | null;
  coaching_cues?: string[];
  demo_image_prompt?: string | null;
  /** Whether the demo shows a person performing THIS exercise, and what made
   *  it. The library's 170 images are empty gym rooms — one filed under "hack
   *  squat" is a bench press — so "has an image" means nothing on its own. */
  demo?: { exists: boolean; engine: string | null; depicts_exercise: boolean | null; outdated: boolean };
  validation?: ExerciseCheckResult;
}

export interface ExerciseMatch {
  id: string;
  name: string;
  muscles: string[];
  visible: boolean;
}

/** The fields of an existing exercise that can be rewritten in place. Every
 *  one is authored text or a classification — the things a check can fail and
 *  nothing could previously fix without re-landing the whole entry under a
 *  new id, which breaks every plan that pointed at the old one. Equipment,
 *  muscles and contraindications have their own targeted tools. */
export interface ExerciseRevision {
  description?: string;
  beginner_detail?: string;
  advanced_detail?: string;
  common_mistakes?: string;
  steps?: ExerciseStepInput[];
  coaching_cues?: string[];
  demo_image_prompt?: string;
  difficulty?: number;
  movement_pattern?: MovementPattern;
  session_role?: SessionRole;
}

/** A condition key Ava wants in the taxonomy. The taxonomy is what a user can
 *  declare about themselves and what a plan screens on, so it is never grown
 *  from inside an exercise repair: this is proposed, and the operator approves
 *  it in the hub. Until 20 Sep 2026 every such gap was a "Needs you" line. */
export interface ConditionProposal {
  name: string;
  category: 'state' | 'injury' | 'condition';
  severity_hint: 'hard_block' | 'strong_caveat';
  reason: string;
  exercise_id?: string | null;
}

export interface ExerciseStore {
  save(exercise: ExerciseInput): Promise<{ id: string | null; error?: string }>;
  readExercise(exerciseId: string): Promise<ExerciseSnapshot | null>;
  /** Rewrite the given fields of an existing exercise and nothing else. Held
   *  to the same gate as write_exercise: a revision that would ADD a finding
   *  (steps reaching for kit not listed, a detail shorter than the floor) is
   *  refused with the findings, and the entry is left as it was. The id never
   *  changes. Until 20 Sep 2026 the room had no way to touch the prose of an
   *  entry that already existed — write_exercise is create-only and died on
   *  the slug key — so every "no beginner detail" was operator-side. */
  reviseExercise(exerciseId: string, revision: ExerciseRevision): Promise<{ ok: boolean; error?: string; findings?: ExerciseCheckFinding[] }>;
  findExercise(query: string): Promise<ExerciseMatch[]>;

  /** Look at the library without knowing a movement name — the "what have we
   *  got" question findExercise cannot answer. Returns the TOTAL as well as a
   *  sample, because the count is what stops an empty search result being read
   *  as an empty library. See the note on RecipeStore.browseRecipes. */
  /** Browse the live library; optionally one body-part card or shelf
   *  (health/exercise-shelves.ts), the same rules the Exercises tab uses. */
  browseExercises(limit: number, opts?: { shelf?: ExerciseShelfSlug; bodyPart?: ExerciseBodyPartSlug }): Promise<{ total: number; sample: ExerciseMatch[] }>;
  check(exercise: ExerciseInput): Promise<ExerciseCheckResult>;
  recheck(exerciseId: string): Promise<ExerciseCheckResult | null>;
  addEquipment(exerciseId: string, equipment: string): Promise<{ ok: boolean; error?: string }>;
  setMuscles(exerciseId: string, muscles: ExerciseMuscleInput[]): Promise<{ ok: boolean; error?: string }>;
  /** Add ONE contraindication to an existing exercise. Without this there was no
   *  repair path at all: the gate fails any loaded, overhead or high-impact
   *  movement with an empty contraindication list, so those exercises could
   *  never pass and never publish — and rewriting them whole to add one line
   *  would have created duplicates. Severity lives on the LINK because a bad
   *  knee is "modify" for a goblet squat and "avoid" for a depth jump. */
  addContraindication(
    exerciseId: string,
    condition: string,
    severity: 'avoid' | 'caution' | 'modify',
    note?: string,
  ): Promise<{ ok: boolean; error?: string }>;
  /** Re-shoot the demonstration and VERIFY it shows the right movement before
   *  keeping it. Generation alone is not enough: asked for a hack squat, the
   *  model rendered an immaculate leg press. */
  regenerateDemo(exerciseId: string, prompt: string): Promise<{ ok: boolean; engine?: string; depicts?: boolean; error?: string }>;
  proposeSeeds(brief: { muscle?: string; pattern?: string; equipment?: string; count?: number }): Promise<ExerciseSeedSuggestion[]>;
  /** Queue a condition key for the operator. `existing` when the key (or an
   *  open proposal for it) is already there, so she can use it instead. */
  proposeCondition(proposal: ConditionProposal): Promise<{ ok: boolean; error?: string; existing?: string }>;
}

export interface ExerciseSeedSuggestion {
  name: string;
  movement_pattern: string;
  primary_muscle: string;
  equipment: string;
  difficulty: number;
  /** What the library is missing that this fills. The reason is the point —
   *  the gaps are real: 8 primary exercises for biceps against 75 for glutes. */
  why: string;
}

// ─── The equipment check ─────────────────────────────────────────────────────

/** Words that describe the body, not kit. "Grip with both hands" is not a
 *  missing piece of equipment. */
const BODY_WORDS = new Set([
  'hand', 'hands', 'foot', 'feet', 'leg', 'legs', 'arm', 'arms', 'knee',
  'knees', 'hip', 'hips', 'shoulder', 'shoulders', 'elbow', 'elbows', 'core',
  'chest', 'back', 'head', 'neck', 'toe', 'toes', 'heel', 'heels', 'wrist',
  'wrists', 'ankle', 'ankles', 'spine', 'glute', 'glutes', 'abs', 'palm',
  'palms', 'finger', 'fingers', 'thigh', 'thighs', 'torso', 'body',
]);

/** Furniture and surfaces every room has. Naming the floor is not a kit list. */
const AMBIENT = new Set([
  'floor', 'ground', 'wall', 'mirror', 'ceiling', 'air', 'space', 'room',
  'gym', 'mat', 'surface', 'seat', 'position', 'stance', 'grip', 'form',
  'rep', 'reps', 'set', 'sets', 'breath', 'tempo', 'range', 'motion',
  'chair',
]);

/**
 * PARTS of equipment, not equipment.
 *
 * Found by repairing the library rather than guessed: the check kept demanding
 * that exercises list a "shoulder rest", a "footplate", a "rope handle", a
 * "landmine base". A hack squat machine HAS shoulder rests; a cable machine HAS
 * handles and a rope attachment; a barbell HAS plates. Naming the part of a
 * thing you already listed is not a missing piece of kit — it is the same
 * mistake as the recipe gate insisting a cook buy the water their pasta boiled
 * in.
 *
 * NOTE what is deliberately absent: 'bar' and 'machine'. A method reaching for
 * a pull-up bar or a stepper on an exercise that lists neither is a REAL
 * finding, and folding those in here to make a number go down would hide it.
 */
const EQUIPMENT_PARTS = new Set([
  'handle', 'handles', 'grip', 'grips', 'attachment', 'attachments',
  'pad', 'pads', 'padded', 'roller', 'rollers', 'rest', 'rests',
  'support', 'supports', 'backrest', 'footplate', 'footplates',
  'plate', 'plates', 'weight', 'weights', 'frame', 'base', 'platform',
  'collar', 'collars', 'sleeve', 'sleeves', 'carriage', 'sled',
  'pin', 'pins', 'clip', 'clips', 'strap', 'straps', 'stack',
]);

/**
 * Adjectives that describe a piece of kit rather than name one.
 *
 * Needed because stripping the part-nouns leaves the adjective behind:
 * "lower roller pad" reduced to "lower", which matches nothing and therefore
 * flagged forever. A phrase that is only adjectives names no equipment, and
 * findPhantomEquipment already skips a phrase with no words left.
 */
const KIT_MODIFIERS = new Set([
  'lower', 'upper', 'side', 'front', 'rear', 'flat', 'adjustable', 'standard',
  'small', 'large', 'heavy', 'light', 'short', 'long', 'wide', 'narrow',
  'single', 'double', 'dual', 'fixed', 'free', 'olympic', 'sturdy', 'stable',
  'suitable', 'appropriate', 'moderate', 'proper',
]);

const EQUIPMENT_SYNONYMS: string[][] = [
  ['dumbbell', 'dumbbells', 'db'],
  ['barbell', 'bar', 'olympic'],
  ['kettlebell', 'kettlebells', 'kb'],
  ['bench', 'incline', 'decline'],
  ['band', 'bands', 'resistance'],
  ['machine', 'cable', 'pulley', 'stack'],
  ['rack', 'cage', 'squat'],
  ['box', 'plyo', 'step'],
  ['ball', 'medicine', 'slam', 'stability', 'swiss'],
  ['bodyweight', 'none', 'nothing'],
  ['pullup', 'chinup', 'bar'],
  ['rope', 'battle', 'skipping'],
  ['plate', 'plates', 'weight', 'weights'],
];

const eqGroup = new Map<string, number>();
EQUIPMENT_SYNONYMS.forEach((grp, i) => grp.forEach((w) => eqGroup.set(w, i)));

/** Strip accents so "café" and "cafe" are one word. */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

function equipmentWords(phrase: string): string[] {
  return fold(phrase ?? '')
    .toLowerCase()
    .replace(/[^a-z\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((w) => w.length > 2 && !BODY_WORDS.has(w) && !AMBIENT.has(w) && !EQUIPMENT_PARTS.has(w) && !KIT_MODIFIERS.has(w))
    .map((w) => {
      const s = w.endsWith('s') && w.length > 3 ? w.slice(0, -1) : w;
      const g = eqGroup.get(s);
      return g === undefined ? s : `eq${g}`;
    });
}

/**
 * Which pieces of kit does the method NAME that the exercise does not list?
 *
 * Same shape as findPhantomIngredients, and the same reason for existing: a
 * user filtering for "bodyweight, at home" must not be handed a movement whose
 * step three reaches for a barbell.
 */
export function findPhantomEquipment(named: string[], available: string[]): string[] {
  const covered = new Set<string>();
  for (const item of available) for (const w of equipmentWords(item)) covered.add(w);

  const phantoms: string[] = [];
  const seen = new Set<string>();
  for (const item of named) {
    const words = equipmentWords(item);
    if (!words.length) continue;
    if (words.some((w) => covered.has(w))) continue;
    const sig = words.slice().sort().join('+');
    if (seen.has(sig)) continue;
    seen.add(sig);
    phantoms.push(item);
  }
  return phantoms;
}

/** Movements where load sits over the head or the spine is loaded under a bar.
 *  Not a diagnosis — a prompt to say who should be careful and why, which is
 *  the difference between a training library and a liability. */
const RISK_HINTS = /\b(overhead|press|jerk|snatch|clean|deadlift|squat|jump|plyo|box jump|sprint|kip|handstand|bridge|inversion)\b/i;

/**
 * The full check. Deterministic, no model — the host does the reading and the
 * looking, this decides.
 */
export function checkExercise(
  exercise: {
    name: string;
    equipment: string[];
    /** Load-only kit: a step may reach for it without failing the kit check. */
    optional_equipment?: string[] | null;
    either_equipment?: string[] | null;
    muscles: Array<{ role: string }>;
    movement_pattern?: string | null;
    contraindications?: Array<{ condition: string }> | null;
    /** The writing. Optional so older callers still compile; when given, it
     *  is held to the standard. */
    steps?: string[];
    description?: string | null;
    beginner_detail?: string | null;
    advanced_detail?: string | null;
    common_mistakes?: string | null;
    coaching_cues?: string[] | null;
  },
  namedEquipment: string[],
  now: string,
  opts: { imageDepictsExercise?: boolean | null; checkWriting?: boolean } = {},
): ExerciseCheckResult {
  const findings: ExerciseCheckFinding[] = [];

  if (opts.checkWriting) {
    const words = (t: string | null | undefined) => (t ?? '').trim().split(/\s+/).filter(Boolean).length;
    const steps = (exercise.steps ?? []).filter((s) => s && s.trim());
    if (steps.length < 3) {
      findings.push({ kind: 'thin_steps', term: 'steps', message: `${steps.length} step${steps.length === 1 ? '' : 's'} is not a method a beginner can follow. Set-up, the movement, and the return, each with the body position named.` });
    }
    if (words(exercise.description) < 20) {
      findings.push({ kind: 'no_description', term: 'description', message: 'No description — what the movement is and what it is for.' });
    }
    if (words(exercise.beginner_detail) < 40) {
      findings.push({ kind: 'no_beginner', term: 'beginner detail', message: 'Nothing for the first-timer: what they will get wrong the first time and how to fix it, what it should feel like, when to stop.' });
    }
    if (words(exercise.advanced_detail) < 40) {
      findings.push({ kind: 'no_advanced', term: 'advanced detail', message: 'Nothing for the experienced lifter: tempo, load and rep guidance, when and how to progress, the variations worth knowing.' });
    }
    if (words(exercise.common_mistakes) < 30) {
      findings.push({ kind: 'no_mistakes', term: 'common mistakes', message: 'No common mistakes — the real ones for this movement, what each causes, and the correction.' });
    }
    const cues = (exercise.coaching_cues ?? []).filter((c) => c && c.trim());
    if (cues.length < 3) {
      findings.push({ kind: 'no_cues', term: 'coaching cues', message: `${cues.length} coaching cue${cues.length === 1 ? '' : 's'} — a coach says three to five short things mid-set ("hips stacked, not rotated").` });
    }
  }

  for (const term of findPhantomEquipment(namedEquipment, [...exercise.equipment, ...(exercise.optional_equipment ?? []), ...(exercise.either_equipment ?? [])])) {
    findings.push({
      kind: 'equipment',
      term,
      message: `The method uses "${term}" but it is not in this exercise's equipment. Someone filtering for what they own would be handed a movement they cannot do.`,
    });
  }

  if (!exercise.muscles.some((m) => m.role === 'primary')) {
    findings.push({
      kind: 'no_primary',
      term: 'primary muscle',
      message: 'No primary muscle, so no plan can ever select this exercise — it exists but is unreachable.',
    });
  }

  if (!exercise.movement_pattern) {
    findings.push({
      kind: 'no_pattern',
      term: 'movement pattern',
      message: 'No movement pattern, so a week cannot be balanced around it — muscle groups alone cannot tell a press from a hinge.',
    });
  }

  if (RISK_HINTS.test(exercise.name) && !(exercise.contraindications ?? []).length) {
    findings.push({
      kind: 'unsafe',
      term: 'contraindications',
      message: 'A loaded, overhead or high-impact movement with nothing recorded about who should avoid it.',
    });
  }

  if (opts.imageDepictsExercise === false) {
    findings.push({
      kind: 'image_mismatch',
      term: 'demo image',
      message: 'The demonstration does not show this exercise. A confident picture of the wrong movement teaches the wrong movement.',
    });
  }

  return { status: findings.length ? 'fail' : 'pass', checked_at: now, findings };
}
