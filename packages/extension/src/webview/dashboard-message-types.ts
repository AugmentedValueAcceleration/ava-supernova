// ─── Shared type definitions ─────────────────────────────────────────────────
// Single source of truth for messages between the extension host and the
// dashboard webview. The dashboard-ui webview imports this file directly via
// a path alias (@ava-extension/messages) so drift is impossible.

// Derived learner-progression types (skills/certs/achievements/stats). Type-only
// import — erased at runtime, so the webview bundle stays free of node deps.
import type { HealthGoal } from '@ava/core/health/goals';
import type { MakerChoices, MediaKind, MediaMaker } from '@ava/core/creative';
import type { FoodAdventure } from '@ava/core/health/cuisines';
import type { LearnerProgression, GradeResult, CoachRequest, WarmUpItem } from '@ava/core/learning';
import type { ExportFormat } from '@ava/core/authoring/formats';
import type { ProjectsUsage } from '@ava/core/projects/storage';
import type { UsageEntry } from '@ava/core/usage/view';
import type { CustomFleet, FleetsState, FleetStart, FleetImportPreview, SharedFleet } from '@ava/core/fleets';
/** What a local server reported about one model (core LocalModelInfo, kept structural so the webview needs no core import). */
export interface LocalModelInfo { id: string; contextLength?: number; contextSource?: 'server' | 'user'; tools?: boolean; vision?: boolean; thinking?: boolean; chat?: boolean }
/** A saved local server (core LocalServerEntry) as the Settings page sees it. */
export interface LocalServerView { baseUrl: string; models: string[]; label?: string; hasApiKey: boolean; info: LocalModelInfo[] }
/** A server found on a usual port (core FoundServer). */
export interface FoundLocalServer { baseUrl: string; name: string; models: string[] }
/** One Test result (core LocalModelTest). */
export interface LocalModelTestResult { ok: boolean; reply?: string; firstTokenSeconds?: number; tokensPerSecond?: number; seconds?: number; error?: string }

export type MemoryCategory = 'pattern' | 'preference' | 'architecture' | 'bug-fix' | 'convention' | 'tool-config' | 'decision' | 'person' | 'health' | 'general';

export interface MemoryEntry {
  id: string;
  scope: 'global' | 'project';
  project_id: string | null;
  key: string;
  content: string;
  category: MemoryCategory | string | null;
  created_at: string;
  updated_at: string;
  last_recalled_at?: string | null;
  recall_count?: number;
  tags?: string[];
  archived?: boolean;
  archived_at?: string | null;
  branch?: string | null;
  directory_scope?: string | null;
  // v3 graph fields
  confidence?: number;
  confidence_source?: string;
  source?: string;
  archived_reason?: string | null;
  reinforcement_count?: number;
}

/** v3 graph stats for the dashboard memory health display. */
export interface GraphStats {
  activeNodes: number;
  archivedNodes: number;
  edges: number;
  avgConfidence: number;
  categories: Record<string, number>;
  contradictions: number;
  proceduralPatterns: number;
  crystallisedPatterns: number;
}

/** v3 contradiction pair for resolution UI. */
export interface ContradictionPair {
  nodeA: MemoryEntry;
  nodeB: MemoryEntry;
  similarity: number;
  edgeId: string;
}

/** v3 procedural pattern for the learned patterns display. */
export interface ProceduralPatternUI {
  id: string;
  taskType: string;
  toolSequence: string[];
  observationCount: number;
  confidence: number;
  crystallised: boolean;
  lastObservedAt: string;
}

export interface DashboardSettings {
  language: string;
  permissionMode: 'strict' | 'balanced' | 'autonomous' | 'custom';
  categoryPermissions?: Record<string, string>;
  activeModel: string;
  autoMemory: boolean;
  streamResponses: boolean;
  /**
   * Loop-prevention master switch. When true (default), Ava runs a
   * verify_change pass against unverified file edits before declaring
   * a turn done; if the same failure recurs three times, an independent
   * fresh-eyes review fires once. Mirrors the VS Code setting
   * `ava-supernova.loopPrevention.enabled` — flipping in the dashboard
   * writes through to the same setting so the agent picks it up at
   * next session start.
   */
  loopPreventionEnabled: boolean;
}

/** One row's setting. Absent = the model's own default / ceiling. */
export interface ModelProfileSetting { temperature?: number; maxTokens?: number }

/** What the editor saves: a new profile (no id) or a changed one. */
export interface ModelProfileDraft {
  id?: string;
  name: string;
  models: Record<string, ModelProfileSetting>;
  fleets: Record<string, ModelProfileSetting>;
}

export interface ModelProfileView extends ModelProfileDraft { id: string; updatedAt: number }

/** A single model's row in the editor (core's profileModelRows). */
export interface ModelProfileModelRow {
  key: string;
  name: string;
  provider: string;
  providerLabel: string;
  maxOutputTokens: number;
  thinking: boolean;
  temperature: { min: number; max: number } | { fixed: string } | null;
}

export interface ModelProfileFleetRow { key: string; name: string; note: string }

/** Host → dashboard: everything the profile editor shows. */
export interface ModelProfilesPayload {
  type: 'model_profiles';
  activeId: string | null;
  profiles: ModelProfileView[];
  models: ModelProfileModelRow[];
  fleets: ModelProfileFleetRow[];
  thinkingFloor: number;
  /** A save or change that was refused, in words. */
  error?: string;
}

/** Host → dashboard: Settings → Fleets (plan 2026-12-09-custom-fleets). */
export interface FleetsStatePayload extends FleetsState {
  type: 'fleets_state';
  /** The model chosen in the chat now, so the list can mark the fleet in use. */
  activeModel: string | null;
  /** The fleet just made, so the screen opens it. */
  createdId?: string;
  /** A change that was refused, in words. */
  error?: string;
}

/** Host → dashboard: a pasted fleet, read and matched to this computer (part 6). Nothing is saved yet. */
export interface FleetImportPreviewPayload extends FleetImportPreview {
  type: 'fleet_import_preview';
}

/** Dashboard → host: an edited fleet. */
export type FleetEdit = Pick<CustomFleet, 'id' | 'name' | 'seats' | 'team' | 'goodFor' | 'overrides'>;

export interface ProviderKeyStatus {
  deepseek: boolean;
  kimi: boolean;
  glm: boolean;
  qwen: boolean;
  mistral: boolean;
  xiaomi: boolean;
  tencent: boolean;
  nvidia: boolean;
  [key: string]: boolean;
}

/** Which room a conversation came from. Derived in core from the scaffold tag
 *  already in the transcript — no schema change, works on every old record.
 *  Mode tags ([Chat Mode], [Plan Mode]…) are modes within the main chat, so they
 *  are 'main'. */
export type ConversationSurface = 'main' | 'design' | 'health' | 'learning' | 'social' | 'brainstorm';

export interface ConversationEntry {
  id: string;
  title: string | null;
  project_id: string | null;
  pinned: boolean;
  messages: { role: string; content: string }[];
  created_at: string;
  updated_at: string;
  /** Undefined is treated as 'main'. */
  surface?: ConversationSurface;
}

// ─── Task Management ─────────────────────────────────────────────────────────

export interface DashboardTaskEntry {
  id: string;
  title: string;
  description?: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'todo' | 'in-progress' | 'done' | 'archived' | 'blocked';
  due_date?: string;
  /** 'HH:MM', with a due_date. */
  due_time?: string;
  /** Minutes before due for the reminder (unset = none). */
  reminder_lead?: number;
  // Free-form — common presets exist but any custom label is valid.
  category: string;
  source: 'user' | 'ava';
  project: string;
  /** Memory's id for the project, on the open project's tasks only. */
  projectId?: string;
  recurrence: 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';
  subtasks: { id: string; title: string; done: boolean }[];
  created_at: string;
  updated_at: string;
  completed_at?: string;
}

// ─── Journal Types ───────────────────────────────────────────────────────────

export type DashboardJournalAuthor = 'user' | 'ava';

export interface DashboardJournalEntry {
  id: string;
  author: DashboardJournalAuthor;
  kind: string;
  title?: string;
  content: string;
  mood?: number;
  tags?: string[];
  created_at: string;
  updated_at: string;
}

/** An entry annotated with its day — for month and search lists. */
export interface DashboardJournalMonthEntry extends DashboardJournalEntry {
  date: string;
}

export interface DashboardJournalDay {
  date: string;
  entries: DashboardJournalEntry[];
}

/** A journal entry kind (built-in or user-defined). */
export interface DashboardJournalKind {
  id: string;
  label: string;
  color: string;
  tracksMood: boolean;
  builtin: boolean;
}

export interface DashboardJournalDaySummary {
  date: string;
  count: number;
  authors: { user: boolean; ava: boolean };
  dominant_mood?: number;
  avg_mood?: number;
  // Legacy fields — kept so the existing mini-calendar dots keep working.
  has_user_entry: boolean;
  has_ava_entry: boolean;
  mood?: number;
}

export interface DashboardJournalSearchHit {
  date: string;
  entry_id: string;
  author: DashboardJournalAuthor;
  kind: string;
  title?: string;
  snippet: string;
}

// ─── Learning Types ─────────────────────────────────────────────────────────

export interface DashboardLessonStep {
  id: string;
  teach: string;
  interaction: {
    kind: 'choice' | 'free_text' | 'code' | 'predict';
    prompt: string;
    options?: string[];
    answer?: string;
    evaluation?: string;
    starter?: string;
  };
  feedback?: { correct: string; incorrect: string };
  status: string;
  attempts: number;
  last_attempt: string | null;
}

export interface DashboardLearningLesson {
  id: string;
  title: string;
  type: string;
  status: string;
  score: number | null;
  // When it was finished and last looked at again: what "worth another look" goes by.
  completed_at?: string | null;
  last_reviewed_at?: string | null;
  review_count?: number;
  // Brilliant-style interactive steps — present when the lesson has been
  // authored in the new format; the player renders them as cards.
  steps?: DashboardLessonStep[];
}

export interface DashboardLearningModule {
  id: string;
  title: string;
  description: string | null;
  status: string;
  progress_percent: number;
  lessons: DashboardLearningLesson[];
}

export interface DashboardLearningCurriculum {
  id: string;
  title: string;
  description: string | null;
  subject: string;
  level: string;
  goal: string | null;
  estimated_hours: number | null;
  status: string;
  progress_percent: number;
  modules: DashboardLearningModule[];
  created_at: string;
  updated_at: string;
}

// ─── Learner Progression profile ────────────────────────────────────────────
// The editable half of the learner profile (bio + self-added skills/achievements),
// stored locally at <scopedDir>/learner.json. The earned half (skills/certs/etc.)
// is DERIVED from learning.json by @ava/core/learning and never stored here, which
// is what keeps the credential honest. The host merges both into the payload below.

export interface LearnerSelfAchievement {
  title: string;
  date?: string | null;
  evidenceUrl?: string | null;
}

export interface LearnerProfile {
  schema_version: 1;
  updated_at: string | null;
  identity: {
    display_name: string | null;
    headline: string | null;
    bio: string | null;
    avatar_url: string | null;
  };
  self: {
    /** Self-declared skill names (graduate to verified when they match an earned subject). */
    skills: string[];
    achievements: LearnerSelfAchievement[];
  };
}

/** Combined payload sent to the Progression page: editable profile + derived progression. */
export interface LearnerProfilePayload {
  profile: LearnerProfile;
  progression: LearnerProgression;
}

// ─── Learning Library Types ─────────────────────────────────────────────────

export interface LibraryPath {
  id: string;
  title: string;
  description: string | null;
  /** Top-level shelf: Using Ava, Science & Maths, Trades, and so on. Null on
   *  anything published before the taxonomy existed. */
  industry: string | null;
  subject: string;
  /** WHO the course is written for: School, Exam prep, College or university,
   *  Career change, Professional development, Personal interest. Independent
   *  of subject on purpose. Distinct from `target_audience`, which is prose. */
  audience_type: string | null;
  level: string;
  tags: string[];
  goal: string | null;
  prerequisites: string | null;
  estimated_hours: number | null;
  learning_objectives: string[];
  target_audience: string | null;
  source: 'curated' | 'community';
  author_name: string | null;
  fork_count: number;
  completion_count: number;
  rating_sum: number;
  rating_count: number;
  average_rating: number | null;
  cover_image_url?: string | null;
  created_at: string;
  published_at: string | null;
}

export interface LibraryPathDetail extends LibraryPath {
  content: {
    modules: Array<{
      title: string;
      description?: string;
      lessons: Array<{
        title: string;
        type: string;
        difficulty?: string;
        content?: string;
      }>;
    }>;
  };
}

// ─── Library — Scientific Papers ────────────────────────────────────────────

export type PaperDiscipline =
  | 'ai_cs' | 'biology' | 'medicine' | 'physics' | 'chemistry'
  | 'earth_sciences' | 'social_sciences' | 'economics' | 'engineering'
  | 'math' | 'other';

export interface PaperAuthorRef {
  name: string;
  orcid?: string;
}

export interface LibraryPaper {
  /** Stored row UUID — present when the paper is in the curated set or
   *  was returned by the featured/trending/latest tabs. Undefined for
   *  live-search results coming back from OpenAlex via /api/papers/search. */
  id?: string;
  doi?: string;
  arxiv_id?: string;
  openalex_id?: string;
  title: string;
  authors: PaperAuthorRef[];
  abstract?: string;
  year?: number;
  primary_url?: string;
  oa_pdf_url?: string;
  discipline?: PaperDiscipline;
  source?: 'curated' | 'community' | 'auto' | 'arxiv' | 'openalex' | 'crossref';
  featured_note?: string;
  citation_count?: number;
  retracted?: boolean;
  signals?: {
    citation_count: number;
    citation_velocity_30d: number;
    hn_score: number;
    reddit_score: number;
    social_mentions_7d: number;
    computed_score: number;
  };
}

export type PapersTab = 'featured' | 'trending' | 'latest';

// ─── Health library ─────────────────────────────────────────────────────────
// Shape mirrors lib/health/types.ts on the platform. Kept inline here so the
// extension webview doesn't need to import platform code; the JSON payloads
// from /api/health/* deserialise straight into these.

export type HealthExerciseType =
  | 'compound' | 'isolation' | 'bodyweight' | 'plyometric'
  | 'mobility' | 'cardio' | 'isometric' | 'stretching' | 'breathing';

export type HealthWorkoutType =
  | 'strength' | 'hypertrophy' | 'conditioning' | 'mobility'
  | 'hybrid' | 'yoga' | 'pilates' | 'running' | 'cycling'
  | 'recovery' | 'hiit';

export type HealthMuscleRole = 'primary' | 'secondary';

export interface HealthExerciseRoutine {
  sets: number | string | null;
  reps_target: string | null;
  rest_seconds: number | null;
  tempo: string | null;
  frequency_per_week: string | null;
  progression: string | null;
  rpe?: number | null;
  percent_1rm?: string | null;
  seconds_per_set?: number | null;
}

/** Cardio is its own prescription — steady state and intervals are not sets
 *  and reps. Present only on cardio exercises. */
export interface HealthCardioPrescription {
  style?: string | null;
  duration_minutes?: number | null;
  heart_rate_zone?: string | null;
  work_seconds?: number | null;
  rest_seconds?: number | null;
  rounds?: number | null;
}

/** Who should not do this movement and what to do instead — the safety floor,
 *  structured not prose, shown before the method. */
export interface HealthExerciseContraindication {
  slug: string;
  name: string;
  category: string | null;
  severity: string;
  note: string | null;
}

/** A different movement doing the same job. */
export interface HealthExerciseAlternative {
  slug: string;
  name: string;
}

export interface HealthExerciseSummary {
  id: string;
  /** Public average from content_feedback, one decimal, null when unrated.
   *  The card had nothing to read before this — the rating widget went into
   *  the detail view and the list was never followed back. */
  average_rating?: number | null;
  rating_count?: number;

  slug: string;
  name: string;
  exercise_type: HealthExerciseType;
  workout_type: HealthWorkoutType;
  difficulty: number;
  /** Submission status — driven by the auth-aware list endpoint. The
   *  caller's own pending/rejected rows appear alongside public published
   *  rows; cards render a "pending review" badge when status !== 'published'. */
  status?: HealthSubmissionStatus;
  /** Resolved workout_type → image_url from workout_type_thumbnails.
   *  Null until the operator uploads a thumbnail for the workout_type. */
  thumbnail_url?: string | null;
}

export interface HealthMuscleTag {
  slug: string;
  name: string;
  category: string;
  role: HealthMuscleRole;
}

export interface HealthEquipmentTag {
  slug: string;
  name: string;
  /** Only adds load (dumbbells on a lunge); the move works without it. */
  optional?: boolean;
}

export interface HealthExerciseDetail extends HealthExerciseSummary {
  description: string | null;
  steps: string[];
  routine: HealthExerciseRoutine;
  beginner_detail: string | null;
  advanced_detail?: string | null;
  common_mistakes: string | null;
  demo_video_url: string | null;
  thumbnail_url: string | null;
  muscles: HealthMuscleTag[];
  equipment: HealthEquipmentTag[];
  movement_pattern?: string | null;
  force_type?: string | null;
  laterality?: string | null;
  session_role?: string | null;
  coaching_cues?: string[];
  cardio?: HealthCardioPrescription | null;
  contraindications?: HealthExerciseContraindication[];
  regression?: HealthExerciseAlternative | null;
  progression?: HealthExerciseAlternative | null;
  substitutions?: HealthExerciseAlternative[];
}

export type HealthRecipeSkillLevel = 'beginner' | 'intermediate' | 'expert';

export interface HealthRecipeSummary {
  id: string;
  /** Public average from content_feedback, one decimal, null when unrated.
   *  The card had nothing to read before this — the rating widget went into
   *  the detail view and the list was never followed back. */
  average_rating?: number | null;
  rating_count?: number;

  slug: string;
  name: string;
  cuisine_name: string | null;
  origin_country: string | null;
  course: string | null;
  hero_image_url: string | null;
  /** Member of the curated "From Scratch" (`unprocessed`) collection — made
   *  entirely from fresh ingredients, nothing processed. Drives the badge. */
  from_scratch?: boolean;
  /** See HealthExerciseSummary.status — same auth-aware list behaviour. */
  status?: HealthSubmissionStatus;
}

export interface HealthRecipeIngredient {
  sort_order: number;
  quantity: number | null;
  unit: string | null;
  name: string;
  notes: string | null;
  optional: boolean;
  /** Skill level that owns this line — null = shared, a level = that
   *  version's own. */
  level?: HealthRecipeSkillLevel | null;
}

export interface HealthRecipeStep {
  sort_order: number;
  action: string;
  notes: string | null;
  technique_term: string | null;
  time_estimate_seconds: number | null;
  tricky_flag: boolean;
}

export interface HealthRecipeEquipment {
  sort_order: number;
  name: string;
  notes: string | null;
  optional: boolean;
}

/** ~/.ava/health/shopping.json — what follows you between the extension and
 *  the IDE: the trolley ticks per list, and staples you always have. */
export interface ShoppingState {
  schema_version: 1;
  /** Ingredient names never put on a list ("salt", "olive oil"). */
  staples: string[];
  /** List scope ("week-2026-11-17", or a plan id) → ticked item keys. */
  ticks: Record<string, string[]>;
  updated_at: string | null;
}

/** Per-serving nutrition for a recipe version — Ava-estimated on the
 *  platform from the ingredient list. `source` stays 'estimated' until
 *  an operator hand-verifies it in the Hub. All numeric fields optional;
 *  a recipe with no nutrition yet returns {}. */
export interface HealthRecipeNutrition {
  calories?: number;
  protein_g?: number;
  carbs_g?: number;
  fat_g?: number;
  fibre_g?: number;
  sugar_g?: number;
  sodium_mg?: number;
  saturated_fat_g?: number;
  source?: 'estimated' | 'verified';
  /** Absent = per serving. Sauces are per 100 g, condiments per tablespoon (13 Nov 2026). */
  per?: '100g' | 'tbsp';
  generated_at?: string;
}

export interface HealthRecipeVersionDetail {
  level: HealthRecipeSkillLevel;
  description: string | null;
  prep_time_minutes: number | null;
  cook_time_minutes: number | null;
  total_time_minutes: number | null;
  default_servings: number | null;
  nutrition: HealthRecipeNutrition;
  steps: HealthRecipeStep[];
  dietary_flags: string[];
  diets: string[];
  equipment: HealthRecipeEquipment[];
}

export interface HealthRecipeStorage {
  keeps_fridge_days: number | null;
  keeps_freezer_months: number | null;
  from_frozen_notes: string | null;
}

export interface HealthRecipeDetail extends HealthRecipeSummary {
  overview: string | null;
  source_attribution: string | null;
  /** Storage / keeping info — may be absent on older API responses. */
  storage?: HealthRecipeStorage;
  ingredients: HealthRecipeIngredient[];
  versions: HealthRecipeVersionDetail[];
  /** Every cuisine this dish belongs to, primary first. cuisine_name stays the
   *  primary for the card; this is the full set for the detail view. */
  cuisines?: string[];
}

// ─── Submission flow (community contributions) ─────────────────────────────

export interface HealthTaxonomyAllergen {
  slug: string;
  name: string;
  severity_hint: string | null;
  sort_order: number;
}

export interface HealthTaxonomyContraindication {
  slug: string;
  name: string;
  category: string | null;
  severity_hint: string | null;
  sort_order: number;
}

export interface HealthTaxonomyCuisine {
  slug: string;
  name: string;
  region: string | null;
  sort_order: number;
}

export interface HealthTaxonomyDiet {
  slug: string;
  name: string;
  sort_order: number;
}

export interface HealthTaxonomyDietaryFlag {
  slug: string;
  name: string;
  sort_order: number;
}

/** Curated collection (Unprocessed, …) — the operator-driven filter axis. */
export interface HealthTaxonomyCollection {
  slug: string;
  name: string;
  description?: string | null;
  sort_order: number;
}

/** One everyday recipe shelf (core RECIPE_SHELVES) and how many recipes
 *  it holds. Every shelf is shown, even at 0. */
export interface HealthRecipeShelfCount {
  slug: string;
  count: number;
}

export interface HealthTaxonomies {
  allergens: HealthTaxonomyAllergen[];
  contraindications: HealthTaxonomyContraindication[];
  cuisines: HealthTaxonomyCuisine[];
  diets: HealthTaxonomyDiet[];
  dietary_flags: HealthTaxonomyDietaryFlag[];
  collections: HealthTaxonomyCollection[];
  /** Absent from servers older than the shelves (21 Dec 2026). */
  recipe_shelves?: HealthRecipeShelfCount[];
  /** Exercise body-part cards and shelves (core EXERCISE_BODY_PARTS /
   *  EXERCISE_SHELVES) with their counts. Absent before 22 Dec 2026. */
  exercise_body_parts?: HealthRecipeShelfCount[];
  exercise_shelves?: HealthRecipeShelfCount[];
}

export type HealthSubmissionStatus = 'pending' | 'rejected' | 'published';

/**
 * Health Profile — the operator's body stats, goals, constraints,
 * and schedule. Drives the Health Dashboard's morning brief,
 * today's plan, and Ava's plan-generation logic.
 *
 * Stored locally — works fully for BYOK / no-account users.
 */
/** One library item's verdict against their hard rules (core health/safety). */
export type { ForYouResult, ForYouAction, ForYouPick, ForYouExtra } from '@ava/core/health/for-you';
import type { ForYouResult, ForYouAction } from '@ava/core/health/for-you';
import type { SharedResults } from '@ava/core/health/share-results';
export type { SharedResults } from '@ava/core/health/share-results';
import type { ProgressionChoice, ProgressionRow } from '@ava/core/health/progression';
export type { ProgressionChoice, ProgressionRow } from '@ava/core/health/progression';
/** "Saved. Next time?" / "Step up": the rows, and where Update applies from. */
export interface ProgressionOffer { planId: string; fromDay: number; rows: ProgressionRow[]; title?: string; note?: string }

export interface HealthSafetyVerdict {
  slug: string;
  verdict: 'ok' | 'warn' | 'blocked';
  reasons: string[];
  unverified: string[];
  alternatives?: Array<{ slug: string; name: string }>;
}

export interface HealthProfile {
  schema_version: 1;
  updated_at: string | null;
  /** @deprecated Body basics moved to GeneralProfile (general.json) on
   *  2026-06-21 — they're identity facts reusable beyond health, not health
   *  choices. Kept optional so legacy profile.json files still parse and the
   *  one-time migration can seed GeneralProfile from them. New writes omit it;
   *  every read of body fields now goes through GeneralProfile. */
  body?: {
    sex: 'female' | 'male' | 'other' | null;
    date_of_birth: string | null; // ISO date — DOB stored so age stays accurate over time
    height_cm: number | null;
    weight_kg: number | null;
    body_fat_pct: number | null;
  };
  goals: {
    primary: HealthGoal | null;
    /** A second goal, if they have one (22 Dec 2026). */
    secondary?: HealthGoal | null;
    weekly_focus: string | null; // free-text current focus, e.g. "deload week"
  };
  constraints: {
    allergens: string[];          // slugs from public.allergens
    dietary: string[];            // slugs from public.diets (vegan, gluten_free…)
    injuries: string[];           // free-text current limiting conditions
    equipment_available: string[]; // slugs from public.equipment
    minutes_per_day_target: number | null;
  };
  /** Food taste — steers meal plans toward what the user enjoys and away from
   *  what they don't. Distinct from `dietary` (rules) and `allergens` (hard
   *  avoid): likes/dislikes are soft, cuisines focus the global catalogue.
   *  Optional for legacy profiles written before this section existed. */
  food?: {
    likes: string[];     // free-text foods the user enjoys
    dislikes: string[];  // free-text foods to keep out of plans (soft)
    cuisines: string[];  // favourite cuisine slugs (italian, thai, korean…)
    /** Their everyday food. Asked, never guessed (22 Dec 2026). */
    home_cuisines?: string[];
    /** How far from home cooking they want to go; absent = not said. */
    adventure?: FoodAdventure | null;
  };
  schedule: {
    training_window: { start: string | null; end: string | null }; // 24h "HH:MM"
    meal_times: { breakfast: string | null; lunch: string | null; dinner: string | null };
    sleep_target: { bedtime: string | null; wake: string | null };
    /** How long the user has to cook, set per day AND per meal — the data Ava
     *  needs to slot the right recipe into each real slot (a quick weekday
     *  breakfast, a longer weekend dinner). `by_day` keyed '0'–'6' (Sun–Sat);
     *  each day carries a tier per meal ('15'|'30'|'60'|'60+', null = Any).
     *  Optional so existing profiles stay valid; absent = no constraint. */
    cooking_time?: { by_day: Record<string, { breakfast: string | null; lunch: string | null; dinner: string | null }> };
  };
  /** How they train. The companion has carried these since 27 Jul and the web
   *  generate routes already parse them; the extension had the fields nowhere,
   *  so an extension-only user's plans were shaped without them. Optional so
   *  profiles written before this section stay valid — mirrors the companion's
   *  shape exactly (`mobile/src/lib/health-types.ts`) because it is ONE synced
   *  blob, not two schemas that happen to overlap. */
  training?: {
    experience: 'beginner' | 'intermediate' | 'advanced' | null;
    days_per_week: number | null;
    /** WHICH days, not just how many. `schedule.training_window` gives the time
     *  of day but nothing said "Mon/Wed/Fri", and you cannot shape a week
     *  without knowing that. */
    training_days: ('mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun')[];
    /** A lift they can already do, so weight prescription has somewhere to
     *  start. No editor yet on either surface — a repeating sub-form, not a
     *  field — but the shape round-trips so nothing is lost in sync. */
    baseline_lifts: { ref?: { kind: 'exercise'; slug: string } | null; name: string; weight_kg: number | null; reps: number | null }[];
    /** Body parts they want to work on: the Exercises tab's cards. */
    focus_areas?: string[];
    exercises_liked?: string[];
    /** Left out of what Ava plans; never hidden in the library. */
    exercises_disliked?: string[];
  } | null;
  kitchen?: {
    /** Deliberately the same values as `recipe_versions.level`, so a profile
     *  picks the right VERSION of a recipe, not just the right recipe. */
    level: 'beginner' | 'intermediate' | 'expert' | null;
    /** Coarse writers into `schedule.cooking_time`, which is canonical
     *  (decision 25, 28 Jul). Weekday fills Mon–Fri, weekend fills Sat–Sun,
     *  all three meals. They are NOT a second source of truth. */
    minutes_weekday: number | null;
    minutes_weekend: number | null;
    /** Drives servings, leftovers and the shopping list — all wrong without it. */
    household_size: number | null;
    /** Food budget: a ceiling on `recipes.cost_tier` (core health/cost.ts). */
    cost_tier: string | null;
    /** 'cook_fresh' | 'eat_twice' | 'freeze_extra'; absent = not said. */
    batch_cooking?: string | null;
  } | null;
}

/**
 * General profile — identity + body basics, stored at ACCOUNT level
 * (<scopedDir>/general.json), separate from health so it's reusable beyond the
 * health surface. Split out of HealthProfile.body on 2026-06-21; the health
 * room + plans + morning brief read across both. See general-file-store.ts.
 */
/** One area of the Profile page, as core's profileOverview builds it. */
export type ProfileArea = 'learning' | 'training' | 'eating' | 'projects';
export interface ProfileOverviewSection {
  section: ProfileArea;
  /** The line in Ava's index, or null when nothing is recorded. */
  line: string | null;
  /** What profile_lookup returns for this area. */
  detail: string;
  visibility: 'everywhere' | 'room';
}

export interface GeneralProfile {
  schema_version: 1;
  updated_at: string | null;
  display_name: string | null;   // optional override; falls back to the account name
  sex: 'female' | 'male' | 'other' | null;
  date_of_birth: string | null;  // ISO date — DOB stored so age stays accurate over time
  height_cm: number | null;
  weight_kg: number | null;
  body_fat_pct: number | null;
  units: 'metric' | 'imperial' | null;
}

/**
 * Daily Plan — what the Health Dashboard reads to render today.
 * One file per date at `<scopedDir>/health/daily-plans/{YYYY-MM-DD}.json`.
 * Lives on the same local-first file substrate as the profile.
 *
 * The plan is the integrated day — mobility / meals / workout /
 * wind-down on a single timeline. Items reference catalog rows
 * (exercise slug, recipe slug) when applicable so the dashboard
 * can drill in. Log captures completed activity for the day.
 */
export interface HealthDailyPlanItem {
  id: string;
  time: string;       // "HH:MM" 24h
  kind: 'mobility' | 'meal' | 'workout' | 'rest' | 'sleep' | 'note';
  title: string;
  detail?: string | null;
  /** Optional catalog reference so the timeline card can drill into
   *  the recipe / exercise / workout detail on click. */
  ref?: { kind: 'exercise' | 'recipe' | 'workout'; slug: string } | null;
  duration_minutes?: number | null;
  status: 'pending' | 'done' | 'skipped';
}

export interface HealthDailyLog {
  meals: Array<{ id: string; time: string; description: string | null; calories: number | null; protein_g: number | null }>;
  water_ml: number;
  sleep_hours: number | null;
  /** 1 = drained, 5 = thriving. */
  mood: 1 | 2 | 3 | 4 | 5 | null;
}

export interface HealthDailyPlan {
  schema_version: 1;
  date: string;                       // ISO YYYY-MM-DD
  morning_brief: string | null;       // Ava-authored paragraph for the top of the dashboard
  brief_reasoning: string | null;     // why-drawer content explaining any plan adjustments
  items: HealthDailyPlanItem[];
  log: HealthDailyLog;
  updated_at: string | null;
}

/**
 * Multi-week Plan — a structured fitness / meal / combined program.
 *
 * Distinct from HealthDailyPlan: the Plan is the *program* (weeks of
 * training and/or meals); the daily plan is a single day. The active
 * Plan projects into the daily dashboard — Overview renders today's
 * slice of it.
 *
 * Stored local-first as files — `<scopedDir>/health/plans/{id}.json` per plan;
 * the library index is derived by listing that dir (no separate index file, so
 * it can't drift). On-device only.
 */
export type HealthPlanType = 'fitness' | 'meal' | 'combined';
/** Who wrote this plan. 'Ava wrote this for you' and 'this is a
 *  professionally built starter' are different claims, and a plan card must
 *  not show them identically. Mirrors @ava/core's HealthPlanSource. */
export type HealthPlanSource = 'manual' | 'ava' | 'curated';
export type HealthPlanStatus = 'draft' | 'active' | 'completed' | 'archived';

/** A planned training exercise within a plan day. Links to a catalog
 *  exercise by slug, or stands alone as a custom entry (ref null). */
/**
 * What the library knew about this movement when it was added.
 *
 * Captured at add time like PlanMealMeta, and for a sharper reason than
 * convenience: `session_role` is what stops a progression adding a set to a
 * warm-up. Without it that guard is decorative. Mirrors @ava/core.
 */
export interface PlanExerciseMeta {
  movement_pattern?: string | null;
  force_type?: string | null;
  /** warmup / main / accessory / finisher / cooldown / mobility */
  session_role?: string | null;
  laterality?: string | null;
  exercise_type?: string | null;
  difficulty?: number | null;
  equipment?: string[] | null;
}

export interface HealthPlanExercise {
  id: string;
  ref?: { kind: 'exercise'; slug: string } | null;
  name: string;
  sets: number | null;
  reps: string | null;          // "8-12", "AMRAP", "30s" — free-form target
  weight: string | null;        // "bodyweight", "60kg", "RPE 7" — guidance
  rest_seconds: number | null;
  tempo: string | null;         // "3-1-1-0" or null
  notes: string | null;
  /** Absent on rows added before capture existed. */
  meta?: PlanExerciseMeta | null;
}

/** A planned meal within a plan day.
 *
 *  Two kinds share this shape:
 *  - A catalog recipe (`ref` set): nutrition is NOT stored here — it is
 *    derived live from the recipe's per-serving nutrition × `servings`,
 *    so it stays correct if the recipe is later re-estimated. The
 *    calories/macros fields stay null for these.
 *  - A custom off-catalog meal (`ref` null): no recipe to derive from,
 *    so the operator enters calories/macros by hand and they are stored.
 *
 *  `servings` is how many recipe servings this meal is on the day — the
 *  one genuinely per-plan number for a catalog meal. */
/** One line on a recipe, as the plan captured it. */
export interface PlanIngredient {
  name: string;
  quantity: number | null;
  unit: string | null;
  optional?: boolean;
}

/**
 * What the library knew about this dish when it was added to the plan.
 *
 * Captured at ADD time, read at USE time. A shopping list has to work standing
 * in a shop with no signal — so the facts travel with the plan rather than
 * being fetched when needed, the same reason sets and macros already do.
 *
 * Mirrors `@ava/core`'s `PlanMealMeta` exactly. Two declarations exist because
 * the dashboard message types are their own file; they must not diverge.
 */
export interface PlanMealMeta {
  course?: string | null;
  total_time_minutes?: number | null;
  prep_time_minutes?: number | null;
  cook_time_minutes?: number | null;
  level?: string | null;
  default_servings?: number | null;
  /** Round-trip fidelity only — NOT to be reasoned over. 78% of the library
   *  says exactly 12, which is a seeded default rather than a judgement about
   *  the dish. Batch cooking is derived from the PLAN instead. */
  batch_portions?: number | null;
  keeps_fridge_days?: number | null;
  dietary_flags?: string[] | null;
  diets?: string[] | null;
  allergens?: string[] | null;
  ingredients?: PlanIngredient[] | null;
}

/** Three states, because a tick and a blank cannot express the commonest truth
 *  of a Thursday — that you ate, just not this. 'other' is the informative one.
 *  Mirrors core's MealLogged. */
export interface MealLogged {
  state: 'ate' | 'skipped' | 'other';
  note: string | null;
  at: string;
}

export interface HealthPlanMeal {
  id: string;
  slot: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  ref?: { kind: 'recipe'; slug: string } | null;
  name: string;
  servings: number | null;       // recipe servings on this day; null for custom meals
  calories: number | null;       // custom meals only — derived for recipe meals
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  cook_time_minutes: number | null;  // recipe's real cook/prep time; shown so it visibly fits the slot's ceiling
  notes: string | null;
  /** Absent on meals added before capture existed. Absent is not empty: a plan
   *  with no meta cannot be shopped for, and the surface says so rather than
   *  producing a short list that looks complete. */
  meta?: PlanMealMeta | null;
  /** What actually happened at the table. Absent = unrecorded, which is NOT
   *  the same as skipped. Mirrors core's MealLogged. */
  logged?: MealLogged | null;
}

/** One day of a Plan. `day_index` locates it absolutely (1-based);
 *  the UI groups into weeks by ceil(day_index / 7). A combined plan's
 *  day carries both `training` and `meals`. */
export interface HealthPlanDay {
  day_index: number;            // 1-based absolute day within the plan
  kind: 'training' | 'rest' | 'active_recovery';
  title: string | null;        // "Upper body", "Long run", "Rest day"
  training: HealthPlanExercise[]; // empty on rest days / meal-only plans
  meals: HealthPlanMeal[];        // empty on fitness-only plans
  notes: string | null;
}


// ─── Curated plans (starter shelf) ─────────────────────────────────────────
//
// A curated plan is a TEMPLATE on a shelf. Starting one takes a COPY — it does
// not subscribe. From that moment the week belongs to the person; equally, if
// the template is later corrected or retired, their week does not change under
// them halfway through. The copy rules live in @ava/core health/starters.

export interface CuratedPlanSummary {
  id: string;
  title: string;
  summary: string | null;
  type: HealthPlanType;
  goal: string | null;
  level: string | null;
  duration_days: number;
  days_per_week: number | null;
  minutes_per_session: number | null;
  tags: string[];
  equipment: string[];
  /** upper / lower / core / full_body. */
  focus?: string[] | null;
  cover_image_url: string | null;
  start_count: number;
  average_rating?: number | null;
  rating_count?: number;
}

export interface CuratedPlanDetail extends CuratedPlanSummary {
  description: string | null;
  days: HealthPlanDay[];
}

export interface HealthPlan {
  schema_version: 1;
  id: string;
  type: HealthPlanType;
  title: string;
  goal: string | null;          // free-text, e.g. "lose 4kg", "first 5k"
  source: HealthPlanSource;
  status: HealthPlanStatus;
  duration_days: number;        // 1 / 7 / 28 / 56 / 84 — the chosen preset
  start_date: string | null;    // ISO YYYY-MM-DD — null until activated
  /** Snapshot of the HealthProfile the plan was built against, so the
   *  plan stays coherent if the profile later changes. */
  profile_snapshot: HealthProfile | null;
  days: HealthPlanDay[];
  created_at: string;
  updated_at: string | null;
}

/** Lightweight summary for the Plans library grid — held in
 *  `ava.planIndex` so the card view skips loading every full plan. */
// ─── The training log ──────────────────────────────────────────────────────
//
// What ACTUALLY happened, as opposed to what the plan asked for. The shapes
// live in @ava/core (health/session-types) so the companion, the extension and
// the IDE record one thing rather than three; these are the webview <-> host
// messages only.

/** Enough to draw a history row without loading every set. `logged_exercises`
 *  counts exercises with at least one set RECORDED, never the number queued —
 *  a session with eight exercises and nothing logged did not happen. */
export interface TrainingSessionSummary {
  id: string;
  date: string;
  status: 'pending' | 'in-progress' | 'completed' | 'skipped';
  title: string | null;
  plan_id: string | null;
  day_index: number | null;
  logged_exercises: number;
  updated_at: string;
}

export interface HealthPlanSummary {
  id: string;
  type: HealthPlanType;
  title: string;
  status: HealthPlanStatus;
  duration_days: number;
  /** Plan start date (YYYY-MM-DD) so the Plans calendar can place it. */
  start_date: string | null;
  source: HealthPlanSource;
  updated_at: string | null;
  /** 1-based day indexes whose kind is 'rest'. Lets a calendar that only
   *  holds summaries mark rest days differently from training days —
   *  without it every day of a fitness plan wore the training dot. */
  rest_days?: number[];
  /** Days that actually have training / meals in them (13 Nov 2026). The
   *  sidebar calendar marks only these, so an empty plan shows nothing. */
  training_days?: number[];
  meal_days?: number[];
}

// ─── Release Notes ──────────────────────────────────────────────────────────

// ─── Roadmap ────────────────────────────────────────────────────────────────
// Single source of truth on the platform DB; all surfaces fetch via
// /api/roadmap. Items grouped by theme; localized by the API based on
// the request locale (English fallback when no translation exists).

export interface RoadmapItem {
  id: string;
  label: string;
  shipped: boolean;
  sort_order: number;
}

export interface RoadmapTheme {
  id: string;
  slug: string;
  title: string;
  icon: string;
  color: string;
  color_bg: string;
  sort_order: number;
  items: RoadmapItem[];
}

export interface ReleaseNote {
  id: string;
  version: string;
  title: string;
  body: string;
  highlights: string[];
  tool_count: number;
  published_at: string;
}

export interface PersonalityData {
  name: string;
  pronouns: string;
  tone: string;
  energy: string;
  style: string;
  description: string;
}

// ─── Usage Analytics Types ───────────────────────────────────────────────────

export type Page = 'overview' | 'chat' | 'keys' | 'usage' | 'memory' | 'tasks' | 'journal' | 'learning' | 'learning-library' | 'learning-room' | 'creative-studio' | 'library' | 'health' | 'personality' | 'releases' | 'roadmap' | 'connections' | 'brainstorm' | 'history' | 'support' | 'settings' | 'planner' | 'account' | 'models' | 'help' | 'documentation' | 'profile';

// ─── Chat UI Types ──────────────────────────────────────────────────────────

export type AvaMode = 'code' | 'plan' | 'chat' | 'teach' | 'security' | 'brainstorm' | 'write' | 'health' | 'design';

export interface ToolCallDisplay {
  id: string;
  name: string;
  arguments: string;
  status: 'pending_confirmation' | 'running' | 'success' | 'failed';
  result?: string;
  /** Live output chunks streamed via tool_call_partial (bash stdout, file edit diff previews, etc). */
  partialOutput?: string;
  confirmationId?: string;
  summary?: string;
  isAskUser?: boolean;
  /** health_profile_ask — structured profile-field card payload (goal cards,
   *  chips, number box). The webview resolves the control from HEALTH_PROFILE_FIELDS. */
  profileField?: { field: string; question: string; currentValue?: unknown };
  /** health_plan_create — the whole plan, already checked (core PlanReview). */
  planReview?: unknown;
}

/**
 * A single event in an assistant message's chronological timeline.
 * See webview-ui types for full docs — same model, mirrored here because
 * dashboard-ui is a separate React app with its own type copy.
 */
export type MessageEvent =
  | { kind: 'thinking'; content: string }
  | { kind: 'text'; content: string }
  | { kind: 'tool_call'; toolCall: ToolCallDisplay };

export interface UIMessage {
  id: string;
  role: 'user' | 'assistant' | 'error' | 'system';
  content: string;
  thinking?: string;
  images?: string[];
  toolCalls: ToolCallDisplay[];
  /**
   * Canonical chronological timeline for assistant messages.
   * When present, MessageBubble renders this instead of the legacy
   * content/thinking/toolCalls fields. One assistant UIMessage per user
   * turn; events accumulate as the agent streams through think → tool →
   * text → think → ... within a single turn.
   */
  events?: MessageEvent[];
  isStreaming: boolean;
  errorCode?: string;
  errorSuggestion?: string;
  timestamp?: number;
  rating?: 'up' | 'down';
  ratingReason?: string;
}

export interface MemoryEntryUI {
  id: string;
  category: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  lastRecalledAt: string | null;
  recallCount: number;
  tags?: string[];
  archived?: boolean;
  archivedAt?: string | null;
  branch?: string | null;
}

export interface TaskSubtaskUI {
  id: string;
  title: string;
  done: boolean;
}

export interface TaskContextUI {
  kind: 'chat' | 'file' | 'plan' | 'lesson' | 'other';
  ref: string;
  label?: string;
}

/** A decision record, as the Plans tab shows it. Mirrors core's PlanRecordSummary. */
/** A document the workspace picker can open. Mirrors the IDE's shape. */
export interface DocumentCandidateUI {
  path: string;
  name: string;
  relPath: string;
  modifiedAt?: number;
}

export interface PlanRecordUI {
  number: number;
  title: string;
  path: string;
  relPath: string;
  date?: string;
  status?: string;
  chosen?: string;
  stepCount: number;
  steps: string[];
}

export interface TodayTaskUI {
  id: string;
  title: string;
  description?: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'todo' | 'in-progress' | 'done';
  dueDate?: string;
  dueTime?: string;
  category: string;
  recurrence?: 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';
  reminderLead?: number;
  subtasks?: TaskSubtaskUI[];
  context?: TaskContextUI;
  /** The open project's name, on that project's tasks only (unset = personal). */
  projectName?: string;
}

export interface SessionTaskUI {
  id: string;
  title: string;
  status: 'pending' | 'in_progress' | 'completed';
}

export interface AvaCompletedTaskUI {
  id: string;
  title: string;
  completedAt: string;
}

export interface ChatModel {
  id: string;
  name: string;
  provider: string;
  supportsVision?: boolean;
  available: boolean;
  /** Locked-state subtitle naming the ONE key the user is missing, e.g.
   *  "Add Moonshot key". Only the host knows which provider keys are present,
   *  so a static per-fleet string in the picker could only ever list all of
   *  them — too long for the subtitle column and out of step with the IDE,
   *  which names them one at a time. Undefined = use the fleet's default. */
  lockedReason?: string;
}

export interface ChatState {
  messages: UIMessage[];
  /** ID of the assistant bubble currently being built in the active turn. Cleared on done/error/user_message_ack. */
  currentAssistantId: string | null;
  models: ChatModel[];
  activeModel: string | null;
  isStreaming: boolean;
  isThinking: boolean;
  needsSetup: boolean;
  initialized: boolean;
  /** First-load gate: true until local history has been read. */
  historyLoading: boolean;
  lastUsage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    cost?: number;
    contextWindow?: number;
  } | null;
  contextUsage: { used: number; limit: number; percent: number } | null;
  isCompressing: boolean;
  historyOpen: boolean;
  historyList: Array<{ id: string; title: string; updatedAt: string; pinned?: boolean }>;
  currentConversationId: string | null;
  /** Title of the loaded conversation — surfaced as a chip next to the
   *  model picker in the chat header (mirrors IDE chat). null while a
   *  fresh chat is in progress. */
  conversationTitle: string | null;
  tasksOpen: boolean;
  todayTasks: TodayTaskUI[];
  allTasks: TodayTaskUI[];
  /** The open project's folder name (from all_tasks), or null with none open. */
  taskProject?: string | null;
  sessionTasks: SessionTaskUI[];
  avaCompletedTasks: AvaCompletedTaskUI[];
  tasksPanelWidth: number;
  /** What Ava is doing right now — a real state, never decoration. */
  thinkingLabel?: string;
  /** The model the coordinator actually routed to, which in the
   *  orchestration modes is NOT `activeModel` (that reads "Auto"). */
  routedModel?: string | null;
  /** Decision records for the Plans tab, newest first. */
  planRecords: PlanRecordUI[];
  /** ── The document workspace ──────────────────────────────────────────
   *  Per CHAT, not global: the document belongs to the conversation, so a
   *  single "last document" would drop yesterday's report into a new chat. */
  openDoc: { path: string; name: string } | null;
  /** Body from the host. null means "still fetching", not "empty file". */
  docContent: string | null;
  /** The host answered and could not read it — moved, renamed, deleted. */
  docFailed: boolean;
  docPickerOpen: boolean;
  docCandidates: DocumentCandidateUI[];
  docPaneWidth: number;
  conductorActive: boolean;
  conductorMode?: string | null;
  activePersonas: Array<{
    id: string;
    phase: 'active' | 'complete' | 'error';
    description?: string;
    output?: string;
    error?: string;
    tools?: Array<{ name: string; done: boolean; success?: boolean }>;
  }>;
}

// Library (project files — images, documents, spreadsheets)
export type LibraryFileType = 'image' | 'document' | 'spreadsheet' | 'audio' | 'video';

export interface LibraryImage {
  path: string;         // Relative path from project root (e.g. "images/icons/settings.png")
  name: string;         // Filename
  folder: string;       // Parent folder (e.g. "images/icons")
  size: number;         // File size in bytes
  modified: string;     // ISO date string
  dimensions?: string;  // "1024x1024" if detectable
  fileType?: LibraryFileType;  // File category (defaults to 'image' for backwards compat)
  /** Legacy base64 data URI — retained for backwards-compat with
   *  in-flight library_loaded messages from older host versions. New
   *  hosts emit `webviewUri` instead, which streams from disk instead
   *  of bundling the bytes inline. */
  dataUri?: string;
  /** vscode-webview-resource:// URL produced by webview.asWebviewUri().
   *  Streams local files from disk; no size cap, no base64 overhead.
   *  Works for video, large audio, large images. Prefer this over
   *  dataUri when present. */
  webviewUri?: string;
}

// Local-footprint storage scan (Command Center + Library storage bar). Whole
// ~/.ava usage grouped into categories, plus safely-reclaimable backups.
export interface StorageCategory { key: string; label: string; bytes: number }
export interface StorageReclaim { label: string; bytes: number; paths: string[] }
export interface StorageScan { totalBytes: number; categories: StorageCategory[]; reclaim: StorageReclaim[] }

/** A Creative Studio asset in the local creative gallery. */
/** A Library folder: a name holding pointers to work, never a disk folder.
 *  ref = creative:<id> | logo:<group> | file:<absolute path>; pick = part of a work. */
export interface LibraryFolderInfo {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
  members: Array<{ ref: string; pick?: string[]; addedAt: string }>;
  /** One line on how everything in it looks. Theirs; Ava reads it before every brief. */
  note?: string;
  /** The pack plan, pinned inside the folder (never a real subfolder). */
  plan?: PackPlanInfo;
}

export type PlanItemStateInfo = 'planned' | 'started' | 'in_progress' | 'made';
export interface PackPlanInfo {
  title: string;
  reasoning: string;
  status: 'proposed' | 'agreed';
  proposedAt: string;
  agreedAt?: string;
  editedByPerson?: boolean;
  items: Array<{ id: string; name: string; what: string; tool: 'gimp' | 'blender' | 'other'; folder?: string; work?: { tool: 'gimp' | 'blender'; slug: string; name: string } }>;
}

export interface CreativeAsset {
  id: string;
  type?: string;            // legacy column, historical values ('image' | 'post' | etc.)
  asset_type?: string;      // newer column, matches ALLOWED_ASSET_TYPES on the server
  design_type?: string | null;  // fine-grained Design Studio type ('icon'|'logo'|'game-sprite'…); Library sorts by this
  size_bytes?: number;      // on-disk size (local creative assets); powers the Library storage view
  title?: string | null;
  prompt?: string | null;
  url?: string | null;         // public storage URL
  thumbnail_url?: string | null;
  source?: string | null;      // e.g. "Creative Studio", "Chat"
  created_at: string;
  /** How it was made: an AI model generated it, code composed it (logos), or
   *  it is their own upload. Absent on anything saved before 9 Nov 2026. */
  origin?: 'generated' | 'composed' | 'uploaded';
  /** Present on 3D models (asset_type 'model') — one asset that is a whole
   *  folder built in Blender. `glb_url` feeds the Library's 3D viewer. */
  model?: {
    glb_url?: string;
    files?: string[];
    triangles?: number;
    size_m?: number[];
    /** Its animations, by name and length. */
    clips?: { name: string; seconds: number }[];
    blender_version?: string;
    gimp_version?: string;
    image_count?: number;
    updated_at?: string;
    /** GIMP work: the finished files, relative to its folder. */
    finals?: string[];
    /** A model's clips that have a card of their own. */
    clip_cards?: string[];
    // An animation's card (asset_type 'animation'): one clip of a model.
    clip?: string;
    seconds?: number;
    loop?: boolean;
    /** The skeleton it is made for, e.g. "Unreal 5 (Manny / Quinn)". */
    skeleton?: string;
    /** How far it carries the character forward on its root (root motion); 0 = on the spot. */
    travel_m?: number;
    /** A clip made elsewhere (Kimodo, motion capture): the file it was brought in from. */
    came_from?: string;
    fbx?: string;
    /** The model it belongs to: its entry id and name. */
    of?: string;
    of_title?: string;
    has_movie?: boolean;
    /** The model's own picture, under the moving one on the card. */
    poster_url?: string;
  };
}

/** A model in the Blender (Headless) room — including one with only a brief. */
export interface DesignModelSummary {
  slug: string;
  name: string;
  built: boolean;
  updated_at: string;
  /** The Library entry id (model_<slug>) once built — for Open in Blender etc. */
  creative_id?: string;
  preview_url?: string;
  glb_url?: string;
  triangles?: number;
  size_m?: number[];
  /** GIMP work: how many images are in it. */
  image_count?: number;
  /** Versions on the stage for them to choose between. A 3D model's can be
   *  turned (glb_url), and stay to look at once one is chosen (picked). */
  options?: null | { set?: string; question: string; picked?: number; items: Array<{ label: string; note?: string; url: string; glb_url?: string; triangles?: number }> };
  /** Their own art, for Ava to use or test against. */
  references?: string[];
  /** A character's animations, each with its own brief. */
  clips?: Array<{ clip: string; status: 'proposed' | 'agreed'; edited_by_person: boolean; picture_from: 'chat' | 'card'; made: boolean; made_on?: string; reasoning: string; fields: Array<{ key: string; label: string; value: string }> }>;
  /** Blender: pictures Ava found, with their credits. For looking, never in the model. */
  found?: Array<{ file: string; title: string; source: string; page: string; author: string; licence: string; url: string }>;
  /** GIMP work: the finished files. */
  finals?: Array<{ file: string; url: string }>;
  /** GIMP work: the separate designs, and the one they chose. */
  versions?: Array<{ name: string; url: string }>;
  main?: string | null;
  /** GIMP work: every step so far, oldest first. */
  history?: Array<{ number: number; label: string; url?: string }>;
  brief: null | {
    status: 'proposed' | 'agreed';
    edited_by_person?: boolean;
    reasoning: string;
    /** Blender briefs: what is being made. Older briefs have none. */
    kind?: 'prop' | 'character';
    /** Where his picture came from: his own words in chat, or typed on the card. */
    picture_from?: 'chat' | 'card';
    /** A stand-in: the character (slug) Unreal's mannequin is standing in for. */
    stand_in_for?: string;
    mannequin?: 'quinn' | 'manny';
    fields: Array<{ key: string; label: string; value: string }>;
  };
}

// ─── Extension Host → Dashboard Webview ──────────────────────────────────────

export type ExtToDashboardMessage =
  /** The model-profile editor's data (reply to model_profiles_list, and after every change). */
  | ModelProfilesPayload
  | FleetsStatePayload
  | FleetImportPreviewPayload
  /** Memory v4 is on (the Memory page becomes "What Ava knows"), and how many things wait for a yes. */
  | { type: 'memory_v4_status'; on: boolean; pending: number }
  /** Reply to a `memory_v4` request: core's memoryPage() result. */
  | { type: 'memory_v4_result'; requestId: string; result: unknown }
  /** Reply to an `mcp_page` request: core's mcpPage() result (the Connections page). */
  | { type: 'mcp_page_result'; requestId: string; result: unknown }
  /** Reply to a `brainstorm_page` request: core's brainstormPage() result (the Brainstorm room). */
  | { type: 'brainstorm_page_result'; requestId: string; result: unknown }
  /**
   * UI strings for ONE language, in reply to request_locale_strings.
   *
   * The dashboard used to statically import all twenty of core's locale files —
   * 5.79MB of a 9.97MB bundle, parsed before anything painted, for nineteen
   * languages the reader does not want. It could not lazily import them either:
   * the CSP is nonce-based with no 'strict-dynamic', so a dynamic import is
   * blocked, and Vite's relative specifier resolves against the webview document
   * rather than the bundle folder.
   *
   * So the host reads dist/locales/<locale>.json and sends the one in use.
   * `strings` is null when that file is missing, which the dashboard treats as
   * "stay on English" — an explicit answer, so a missing language looks
   * different from a request that never came back.
   */
  | { type: 'locale_strings'; locale: string; strings: Record<string, string> | null }
  | { type: 'settings_changed'; settings: DashboardSettings }
  | {
      type: 'init';
      /** Always null — there are no accounts. Kept so the init shape is stable. */
      account: null;
      settings: DashboardSettings;
      providerKeys: ProviderKeyStatus;
      /** The language the dashboard must show: the Ava language setting, or
       *  VS Code's display language when that is "auto" — already resolved to
       *  one of the twenty. The dashboard used to ignore this and go by its own
       *  storage or the browser's language. */
      locale: string;
      /** Which onboarding to show: all four screens (a new install), only the
       *  key screen (used Ava before, still no key), or none. */
      onboarding?: 'full' | 'key' | null;
      /** Terms + privacy already accepted (on any surface). */
      consentAccepted?: boolean;
      /** The picture you set on this machine, as a data URL. */
      userAvatar?: string;
      /** Working hours — shared with the IDE through ~/.ava/settings.json. */
      workingHours?: { start: number; end: number } | null;
    }
  | { type: 'show_welcome' }
  /** Show a page — a deep link from the sidebar. `primer` starts a new brainstorm (page 'brainstorm'), or is the first message in the Creative Studio, in `room`. */
  | { type: 'open_page'; page: Page; primer?: string; room?: string }
  /** Answer to test_provider_key. `saved` is false only when the provider refused the key. */
  | { type: 'provider_key_tested'; provider: string; result: { status: 'valid' } | { status: 'invalid' | 'unverified'; message: string }; saved: boolean }
  | { type: 'dataset:config'; config: {
      enabled: boolean;
      capture_modes: string[];
      capture_datasets: string[];
      redact_patterns: string[];
      min_trajectory_length: number;
    } }
  | { type: 'provider_keys_updated'; providerKeys: ProviderKeyStatus }
  // Round-trip for the Local / custom OpenAI-compatible provider settings.
  // baseUrl + modelName empty == not configured. hasApiKey is a boolean
  // (don't echo the raw key back to the webview — the dashboard renders
  // bullets to indicate "configured" without exposing the value).
  | { type: 'local_servers'; servers: LocalServerView[] }
  | { type: 'local_servers_found'; found: FoundLocalServer[]; lmStudioOff?: boolean }
  | { type: 'local_models_detected'; baseUrl: string; models: string[]; info?: LocalModelInfo[]; error?: string; errorCode?: 'no_url' | 'unreachable' | 'lmstudio_off' }
  | { type: 'local_model_tested'; baseUrl: string; modelId: string; result: LocalModelTestResult }
  | { type: 'memories_loaded'; memories: MemoryEntry[]; total?: number; hasMore?: boolean }
  | { type: 'memories_more_loaded'; memories: MemoryEntry[]; total?: number; hasMore?: boolean }
  | { type: 'connection_tested'; service: string; success: boolean; message: string }
  | { type: 'conversations_loaded'; conversations: ConversationEntry[] }
  /** `rooms`: the room threads (host keys) that were showing it. */
  | { type: 'conversation_deleted'; id: string; rooms?: string[] }
  // BYOK messages
  | { type: 'local_memories_loaded'; memories: MemoryEntry[] }
  | { type: 'local_memory_deleted'; id: string }
  | { type: 'local_memory_upserted'; memory: MemoryEntry }
  // Usage timeline: the lines for a range (ask with load_usage_ledger), and a
  // nudge whenever ~/.ava/usage changes, from this window or the IDE.
  | { type: 'usage_ledger_loaded'; requestId?: number; entries: UsageEntry[] }
  | { type: 'usage_ledger_changed' }
  // Task messages
  | { type: 'tasks_loaded'; tasks: DashboardTaskEntry[]; projectName?: string | null }
  | { type: 'task_upserted'; task: DashboardTaskEntry }
  | { type: 'task_deleted'; id: string }
  // Journal messages
  | { type: 'journal_day_loaded'; day: DashboardJournalDay }
  | { type: 'journal_month_loaded'; year: number; month: number; entries: DashboardJournalMonthEntry[] }
  | { type: 'journal_year_summaries'; year: number; summaries: DashboardJournalDaySummary[] }
  | { type: 'journal_summaries_loaded'; summaries: DashboardJournalDaySummary[] }
  | { type: 'journal_search_results'; query: string; hits: DashboardJournalSearchHit[] }
  | { type: 'journal_kinds_loaded'; kinds: DashboardJournalKind[] }
  | { type: 'journal_changed'; date: string }
  // Session tasks (Ava's progress)
  | { type: 'session_tasks_updated'; tasks: Array<{ id: string; title: string; status: 'pending' | 'in_progress' | 'completed' }> }
  // Learning messages
  | { type: 'learning_loaded'; curriculums: DashboardLearningCurriculum[] }
  | { type: 'curriculum_deleted'; id: string }
  // Learner Progression profile — derived (earned) ⊕ editable (learner.json)
  | { type: 'learning_profile_loaded'; payload: LearnerProfilePayload }
  | { type: 'progression_export_done'; kind: 'certificate' | 'cv'; ok: boolean; path?: string }
  // Learning Library messages
  | { type: 'library_paths_loaded'; paths: LibraryPath[]; total: number }
  | { type: 'papers_loaded'; tab: PapersTab; papers: LibraryPaper[] }
  | { type: 'papers_search_results'; query: string; papers: LibraryPaper[]; total: number }
  | { type: 'paper_detail_loaded'; paper: LibraryPaper | null }
  // Health library — exercises + recipes browse (paginated; total
  // is the count of ALL visible rows so the webview can render
  // prev/next + page count, even though it only renders the slice it
  // received in the `exercises` / `recipes` field).
  // `error` is set when the host's platform fetch failed (network /
  // timeout) — distinct from a genuinely empty list. The webview shows
  // a "Couldn't load — Retry" state instead of "No exercises match".
  | { type: 'health_exercises_loaded'; exercises: HealthExerciseSummary[]; total: number; offset: number; seq?: number; error?: boolean }
  | { type: 'health_recipes_loaded'; recipes: HealthRecipeSummary[]; total: number; offset: number; seq?: number; error?: boolean }
  | { type: 'health_exercise_detail_loaded'; exercise: HealthExerciseDetail | null }
  | { type: 'health_recipe_detail_loaded'; recipe: HealthRecipeDetail | null }
  // Health submission flow (community contributions)
  | { type: 'health_taxonomies_loaded'; taxonomies: HealthTaxonomies }
  | { type: 'curated_plans_loaded'; plans: CuratedPlanSummary[] }
  | { type: 'catalogue_names_loaded'; locale: string; names: { exercise: Record<string, { name: string; known: string[] }>; recipe: Record<string, { name: string; known: string[] }> } }
  | { type: 'curated_plans_failed'; error: string }
  | { type: 'curated_plan_loaded'; plan: CuratedPlanDetail; thumbnails?: Record<string, string | null> }
  | { type: 'curated_plan_failed'; id: string; error: string }
  | { type: 'training_sessions_loaded'; sessions: TrainingSessionSummary[] }
  | { type: 'training_session_loaded'; session: unknown }
  | { type: 'training_session_saved'; id: string }
  | {
      type: 'health_day_generated';
      ok: boolean;
      day?: HealthPlanDay;
      note?: string;
      unverifiable_allergens?: string[];
      error?: string;
    }
  | { type: 'health_profile_loaded'; profile: HealthProfile }
  | { type: 'shopping_state_loaded'; state: ShoppingState }
  | { type: 'health_profile_saved'; profile: HealthProfile }
  | { type: 'general_profile_loaded'; profile: GeneralProfile | null }
  | { type: 'general_profile_saved'; profile: GeneralProfile }
  | { type: 'profile_overview_loaded'; sections: ProfileOverviewSection[] }
  | { type: 'health_daily_plan_loaded'; plan: HealthDailyPlan }
  | { type: 'health_daily_plan_saved'; plan: HealthDailyPlan }
  // Multi-week Plans — library summaries + a single full plan.
  | { type: 'health_plans_loaded'; plans: HealthPlanSummary[] }
  | { type: 'health_plan_loaded'; plan: HealthPlan | null }
  | { type: 'active_health_plans_loaded'; plans: HealthPlan[] }
  | { type: 'health_plan_saved'; plan: HealthPlan; plans: HealthPlanSummary[] }
  /** Verdicts for library items against their hard rules (Part 1, 11 Nov 2026).
   *  `checked: false` = the check could not run: show results as NOT checked. */
  | { type: 'for_you_loaded'; result: ForYouResult | null }
  | { type: 'results_import'; results: SharedResults | null; payload: string | null }
  | { type: 'results_saved'; ok: boolean; progression?: ProgressionOffer | null }
  | { type: 'progression_loaded'; progression: ProgressionOffer | null }
  | { type: 'last_times_loaded'; planId: string; dayIndex: number; rows: Record<string, ProgressionRow> }
  | { type: 'progression_applied'; ok: boolean }
  | { type: 'for_you_applied'; ok: boolean }
  | { type: 'curated_plan_refs_loaded'; refs: Record<string, { recipes: string[]; exercises: string[] }> }
  | { type: 'health_safety_result'; results: Record<string, HealthSafetyVerdict>; checked: boolean; rules: boolean }
  | { type: 'health_plan_deleted'; id: string; plans: HealthPlanSummary[] }
  // Catalog search for the plan editor's "+ Add" picker — separate from
  // the Health page's grid state so the two never collide. `seq` drops
  // stale responses when the user types faster than the network.
  | { type: 'plan_exercises_searched'; exercises: HealthExerciseSummary[]; total: number; seq: number }
  | { type: 'plan_recipes_searched'; recipes: HealthRecipeSummary[]; total: number; seq: number }
  // Plan picker — full detail for a picked exercise / recipe, keyed by
  // slug. Exercise detail carries the routine the builder pre-fills;
  // recipe detail carries the per-version nutrition meals derive from.
  | { type: 'plan_exercise_detail_loaded'; slug: string; exercise: HealthExerciseDetail | null }
  | { type: 'plan_recipe_detail_loaded'; slug: string; recipe: HealthRecipeDetail | null }
  | { type: 'health_morning_brief_generated'; ok: boolean; brief?: string; error?: string }
  /**
   * The verdict on one open answer, keyed by the step that asked for it.
   *
   * `result` carries core's GradeResult rather than a copy of its fields, so
   * the webview, the host and the server cannot disagree about what "strong"
   * means.
   *
   * `reason` separates the cases the player has to render differently:
   * 'no_rubric' is a hole in the COURSE and must never be shown as a failed
   * answer, 'unreadable' means grading itself failed and the learner's answer
   * is untouched. Without it every failure collapses into one red message and
   * a learner gets blamed for our outage.
   */
  | { type: 'open_answer_graded'; stepId: string; ok: boolean; result?: GradeResult; error?: string; reason?: 'no_rubric' | 'empty_answer' | 'unreadable' | 'no_model' }
  | { type: 'step_coached'; stepId: string; want: 'hint' | 'why' | 'ask'; text: string | null }
  | { type: 'roadmap_loaded'; themes: RoadmapTheme[] }
  | { type: 'library_path_detail_loaded'; path: LibraryPathDetail }
  | { type: 'library_path_forked'; curriculumId: string; title: string; intent: 'start' | 'save'; firstLesson: string | null }
  | {
      type: 'content_rated';
      subjectType: 'course' | 'recipe' | 'exercise' | 'workout' | 'plan';
      subjectId: string;
      /** As STORED — the user's own score, not the crowd average. */
      rating: number;
      averageRating?: number | null;
      ratingCount?: number;
      /** Present when it did NOT save. Shown to the user, because a rating
       *  that vanishes quietly is worse than no rating button. */
      error?: string;
    }
  | {
      type: 'library_path_rated';
      pathId: string;
      /** The rating as STORED — the user's own, not the crowd average. The old
       *  UI showed the average, so rating a course changed nothing on screen. */
      rating: number;
      averageRating?: number | null;
      ratingCount?: number;
      /** Present when it did NOT save. Shown to the user, because a rating
       *  that vanishes quietly is worse than no rating button. */
      error?: string;
    }
  | { type: 'task_dates_loaded'; dates: string[] }
  // Avatar messages
  | { type: 'avatar_loaded'; dataUrl: string }
  | { type: 'avatar_saved'; dataUrl: string }
  | { type: 'avatar_removed' }
  // Release notes
  | { type: 'releases_loaded'; releases: ReleaseNote[] }
  // Library
  | { type: 'library_loaded'; images: LibraryImage[]; projectRoot: string; hasFolder?: boolean }
  | { type: 'library_image_deleted'; path: string }
  | { type: 'local_creative_loaded'; assets: CreativeAsset[] }
  // Library folders: every folder after any change; `error` when a change was refused.
  | { type: 'library_folders'; folders: LibraryFolderInfo[]; missing: Record<string, string[]>; plans?: Record<string, Record<string, PlanItemStateInfo>>; error?: string }
  | { type: 'library_upload_result'; results: Array<{ name: string; ok: boolean; error?: string }> }
  | { type: 'models_listed'; models: DesignModelSummary[] }
  | { type: 'image_work_listed'; models: DesignModelSummary[] }
  | { type: 'image_art_added'; slug: string; file: string }
  /** A model was replaced: an option they picked, or a step they went back to. */
  | { type: 'model_replaced'; slug: string; picked?: string; step?: number }
  /** It wasn't, because it is open in their Blender with unsaved work. */
  | { type: 'model_unsaved_in_blender'; slug: string }
  /** The check for changes made straight in Blender: running (slug = the one being picked up), then done. */
  | { type: 'outside_check'; state: 'running' | 'done'; slug?: string; changed?: Array<{ slug: string; name: string; ok: boolean; step?: number; error?: string }>; error?: string }
  | { type: 'brand_kit_library'; requestId: string; choices: unknown[] }
  | { type: 'brand_kit_fonts'; requestId: string; installed: string[] | null; ours: string[]; google: string[] }
  | { type: 'brand_kit_font_installed'; requestId: string; ok: boolean; message: string }
  | { type: 'brand_kits'; kits: unknown[]; activeId: string | null; project: { key: string; path: string } | null; kinds: unknown[]; pieces: unknown; corePieces: unknown[]; projects: unknown[] }
  | { type: 'gimp_status'; path: string | null; version: string | null; source: string | null; configured: string | null; error?: string }
  | { type: 'blender_status'; path: string | null; version: string | null; source: string | null; configured: string | null; error?: string }
  /** Blender Live (Ava in their open Blender): the room's switch and status line. */
  | { type: 'blender_live_status'; wanted: boolean; state: 'needs-uv' | 'needs-server' | 'off' | 'blender-closed' | 'ready' | 'error'; message: string; blenderVersion: string | null; addonBehind?: { have: string; latest: string } | null; busy?: boolean }
  | { type: 'storage_scan_loaded'; scan: StorageScan }
  /** What the projects folder costs, with the age of the figure. */
  | { type: 'projects_usage_loaded'; usage: ProjectsUsage | null }
  // Personality
  | { type: 'personality_loaded'; personality: PersonalityData }
  | { type: 'personality_saved' }
  | { type: 'personality_reset'; personality: PersonalityData }
  // Overview widget data
  | { type: 'weather_loaded'; data: { location: string; temp_c: number; condition: string; emoji: string; humidity: number; wind_kmph: number; forecast: Array<{ date: string; day: string; max_c: number; min_c: number; condition: string; emoji: string }> } | null }
  | { type: 'news_loaded'; articles: Array<{ title: string; category: string; reading_time: number; slug: string; date: string; image_url?: string | null }> }
  | { type: 'news_article_loaded'; post: Record<string, unknown> | null; related: Array<Record<string, unknown>>; loading?: boolean }
  | { type: 'latest_release_loaded'; release: { version: string; title: string; published_at: string } | null }
  | { type: 'error'; message: string }
  | { type: 'info'; message: string }
  /** Result of an export, so the card can stop spinning and say what
   *  happened rather than leaving the user guessing. */
  | { type: 'document_exported'; sourcePath: string; ok: boolean; path?: string; error?: string }
  // v3 Memory graph dashboard data
  | { type: 'graph_stats'; scope: string; stats: { activeNodes: number; archivedNodes: number; edges: number; avgConfidence: number; categories: Record<string, number>; contradictions: number; proceduralPatterns: number; crystallisedPatterns: number } }
  | { type: 'contradictions_loaded'; contradictions: Array<{ nodeA: any; nodeB: any; similarity: number; edgeId: string }> }
  | { type: 'patterns_loaded'; patterns: Array<{ id: string; taskType: string; toolSequence: string[]; observationCount: number; confidence: number; crystallised: boolean; lastObservedAt: string }> }
  | { type: 'project_brain_loaded'; brain: { brief: string; stack: string[]; keyDecisions: string[]; confidenceAvg: number; nodeCount: number; lastSessionDate: string } | null }
  // ── Chat messages (Extension → Chat page) ───────────────────────────────
  | { type: 'chat_init'; models: ChatModel[]; activeModel: string | null; needsSetup: boolean; locale?: string; localeStrings?: Record<string, string>; userName?: string }
  | { type: 'user_message_ack'; text: string; images?: string[] }
  | { type: 'stream_start' }
  | { type: 'thinking_delta'; content: string }
  // Real prep/routing status for the thinking indicator. AvaViewProvider
  // has been forwarding this to the dashboard all along; it was missing
  // from this union, so the chat page could not act on it and fell back
  // to rotating decorative strings instead.
  | { type: 'progress'; labelKey: string; model?: string }
  | { type: 'stream_delta'; content: string }
  | { type: 'stream_end' }
  | { type: 'tool_call_start'; toolCall: { id: string; name: string; arguments: string } }
  | { type: 'tool_call_end'; toolCallId: string; result: string; success: boolean }
  | { type: 'tool_confirmation_request'; confirmationId: string; toolCallId?: string; toolName: string; toolCategory?: string; args: Record<string, unknown>; summary: string; isAskUser?: boolean; profileField?: { field: string; question: string; currentValue?: unknown }; planReview?: unknown }
  | { type: 'category_permissions'; permissions: Record<string, string>; mode: string }
  | { type: 'audit_log'; entries: Array<{ timestamp: string; toolName: string; category: string; riskLevel: string; approvalMethod: string; status: string; argsSummary: string; fullArgs?: Record<string, unknown>; result?: string }>; findings?: unknown[] }
  | { type: 'audit_findings'; findings: unknown[] }
  | { type: 'usage'; usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number; cached_tokens?: number }; cost?: number; contextWindow?: number; credits?: number }
  | { type: 'done' }
  /** `announce` is added by the dashboard router, not the host: the switch is
   *  mirrored to every surface so no picker is left stale, but only the one
   *  the operator was standing on writes a line into its transcript. */
  | { type: 'model_switched'; modelId: string; modelName: string; announce?: boolean }
  | { type: 'history_list'; conversations: Array<{ id: string; title: string; updatedAt: string; pinned?: boolean }> }
  | { type: 'history_search_results'; conversations: Array<{ id: string; title: string; updatedAt: string; pinned?: boolean }> }
  /**
   * Restored transcript. `toolCalls` carries the tool half of the turn — without
   * it a reopened conversation lost every tool chip, because the live view builds
   * them from streaming events that don't replay. Kept in step with the same
   * message in message-types.ts (the two unions are separate by design).
   */
  | {
      type: 'conversation_loaded';
      conversationId: string;
      title: string;
      /** Which room the thread came from, so the dashboard renders it there
       *  rather than always in the main chat. Absent = main. */
      surface?: ConversationSurface;
      /** Which course or brainstorm the thread belongs to. */
      courseId?: string;
      /** The room reopening its own chat, not a chat the user picked. */
      auto?: boolean;
      messages: Array<{
        role: 'user' | 'assistant';
        content: string;
        /** When it was said (epoch ms), when the transcript kept it. */
        timestamp?: number;
        toolCalls?: Array<{
          id: string;
          name: string;
          arguments: string;
          status: 'success' | 'failed';
          result?: string;
        }>;
      }>;
    }
  | { type: 'chat_cleared' }
  | { type: 'context_usage'; used: number; limit: number; percent: number }
  | { type: 'compression_start' }
  | { type: 'compression_end'; originalTokens: number; compressedTokens: number }
  /** A compression that could not shorten the chat — said once per conversation. */
  | { type: 'compression_failed' }
  | { type: 'memory_content'; global: MemoryEntryUI[]; project: MemoryEntryUI[] }
  | { type: 'system_message'; content: string }
  | { type: 'ping' }
  | { type: 'focus_input' }
  | { type: 'interjection_ack'; content: string }
  | { type: 'today_tasks'; tasks: TodayTaskUI[] }
  | { type: 'all_tasks'; tasks: TodayTaskUI[]; projectName?: string | null }
  | { type: 'plan_records'; records: PlanRecordUI[] }
  | { type: 'document_list'; documents: DocumentCandidateUI[] }
  // Answer to browse_document. `doc` is null when the dialog was cancelled.
  | { type: 'document_picked'; doc: DocumentCandidateUI | null }
  | { type: 'document_body'; path: string; content: string; ok: boolean }
  | { type: 'document_saved'; path: string; ok: boolean }
  | { type: 'session_tasks'; tasks: SessionTaskUI[] }
  | { type: 'ava_completed_tasks'; tasks: AvaCompletedTaskUI[] }
  | { type: 'conductor_status'; active: boolean; mode?: string }
  | { type: 'persona_status'; persona: string; phase: 'active' | 'complete' | 'error'; description?: string; output?: string; error?: string }
  | { type: 'persona_tool_call'; persona: string; tool: string }
  | { type: 'persona_tool_result'; persona: string; tool: string; success: boolean }
  | { type: 'briefing'; text: string; todayTasks: number; overdueTasks: number; totalActive: number }
  | { type: 'data_exported'; dataType: string; content: string; filename: string }
  | { type: 'data_imported'; dataType: string; count: number }
  // Hub-set announcement messages for the header ticker (same feed as the site).
  | { type: 'announcement_loaded'; messages: string[] }
  // Encrypted backup / restore results (data sovereignty).
  | { type: 'backup_done'; ok: boolean; message?: string }
  | { type: 'factory_reset_scanned'; sizes: { id: string; bytes: number; approximate: boolean; empty: boolean }[]; categories: { id: string; severity: 'ordinary' | 'permanent' | 'irreversible'; defaultSelected: boolean }[]; error?: string }
  | { type: 'factory_reset_done'; ok: boolean; removed?: number; failed?: { path: string; reason: string }[]; bytesFreed?: number; secretsCleared?: number; stateKeysCleared?: number; error?: string }
  | { type: 'backup_imported'; ok: boolean; written?: number; skipped?: number; message?: string }
  // Chat streaming — partial tool output chunks during execution
  | { type: 'tool_call_partial'; toolCallId: string; data: string }
  // Agent-generated creative asset landed in the user's library
  | {
      type: 'creative_asset_created';
      asset: {
        type: string;
        path: string;
        absolutePath: string;
        prompt: string;
        size: number;
        dataUri?: string;
      };
    }
  // Host replies to import_pick_files with the user's selection (name + content).
  | {
      type: 'import_files_picked';
      files: Array<{ name: string; content: string; size: number }>;
    }
  // Asset Forge / Design Studio generation result (handleAssetForgeGenerate):
  // the matted transparent PNG data URL (or the raw url if the matte fell back).
  | { type: 'asset_forge_result'; success: boolean; dataUrl?: string; rawUrl?: string; error?: string }
  // Logo lane: a traced symbol SVG back from the server vectorizer, and a bundled
  // wordmark font's bytes (base64) read off disk by the host (CSP-free — no fetch).
  | { type: 'asset_forge_vectorize_result'; success: boolean; svg?: string; error?: string }
  | { type: 'logo_font_loaded'; file: string; success: boolean; base64?: string; error?: string }
  // Design Studio video lane (Wan 2.5 async → poll → finished clip URL). Mirror
  // of asset_forge_result but for the video pipeline: `url` is the finished clip.
  | { type: 'asset_forge_video_result'; success: boolean; url?: string; error?: string }
  // Creative generations in flight, plus anything finished in the last 30s.
  // Broadcast by AvaViewProvider on every GenerationManager update and
  // forwarded here unchanged; the nav sidebar's rail renders it so a render
  // started on one page stays visible after navigating to another.
  | { type: 'generation_progress'; jobs: Array<{ id: string; type: string; status: 'queued' | 'generating' | 'downloading' | 'complete' | 'failed'; prompt: string; startedAt: string; completedAt?: string; error?: string }> }
  // Design Studio voice lane (Qwen3-TTS synchronous → finished audio URL). Mirror
  // of asset_forge_video_result but for the voice pipeline: `url` is the audio.
  | { type: 'asset_forge_voice_result'; success: boolean; url?: string; error?: string }
  | { type: 'studio_makers'; choices: MakerChoices };

// ─── Dashboard Webview → Extension Host ──────────────────────────────────────

export type DashboardToExtMessage =
  /** The Memory page (memory v4): one op of core's memoryPage(), answered by memory_v4_result. */
  | { type: 'memory_v4'; requestId: string; op: string; args?: Record<string, unknown> }
  /** The Connections page: one op of core's mcpPage(), answered by mcp_page_result. */
  | { type: 'mcp_page'; requestId: string; op: string; args?: Record<string, unknown> }
  /** The Brainstorm room: one op of core's brainstormPage(), answered by brainstorm_page_result. */
  | { type: 'brainstorm_page'; requestId: string; op: string; args?: Record<string, unknown> }
  /** "Send me the strings for this language." The dashboard asks rather than
   *  being pushed to, because it owns its own locale choice —
   *  localStorage['ava-dashboard-language'], which can differ from the host's
   *  VS Code language setting. Asked on boot and again on every switch. */
  | { type: 'request_locale_strings'; locale: string }
  | { type: 'webview_ready' }
  | { type: 'set_welcome_on_startup'; enabled: boolean }
  | { type: 'factory_reset_scan' }
  | { type: 'factory_reset_execute'; categories: string[] }
  | { type: 'save_provider_key'; provider: string; apiKey: string }
  /** Test a pasted key and save it unless the provider refuses it. */
  | { type: 'test_provider_key'; provider: string; apiKey: string }
  | { type: 'accept_consent' }
  | { type: 'finish_onboarding' }
  | { type: 'remove_provider_key'; provider: string }
  // Local / custom OpenAI-compatible provider — Ollama, LM Studio, vLLM.
  // baseUrl + modelName are the required fields; apiKey + modelLabel
  // are optional. Empty / missing string clears the value.
  | { type: 'save_local_server'; baseUrl: string; previousBaseUrl?: string; models: string[]; label?: string; apiKey?: string; clearApiKey?: boolean }
  | { type: 'remove_local_server'; baseUrl: string }
  | { type: 'load_local_servers' }
  | { type: 'find_local_servers' }
  | { type: 'test_local_model'; baseUrl: string; modelId: string }
  | { type: 'detect_local_models'; baseUrl: string; apiKey?: string }
  | { type: 'set_local_model_context'; baseUrl: string; modelId: string; contextLength: number | null }
  | { type: 'load_memories' }
  | { type: 'load_more_memories' }
  | { type: 'test_connection'; service: string }
  | { type: 'save_settings'; settings: DashboardSettings }
  | { type: 'open_chat' }
  // Dataset capture (Ava action capture) — own granular schema in
  // ~/.ava/datasets/config.json. See packages/core/src/dataset/config.ts.
  | { type: 'dataset:get_config' }
  | { type: 'dataset:set_config'; config: {
      enabled: boolean;
      capture_modes: string[];
      capture_datasets: string[];
      redact_patterns: string[];
      min_trajectory_length: number;
    } }
  | { type: 'open_url'; url: string }
  | { type: 'load_conversations' }
  /** Load a saved chat conversation into the chat panel. Sent from the
   *  dashboard's History → Conversations tab. The host forwards to the
   *  chat webview which restores the message thread. Mirrors the IDE's
   *  ava-ide-load-conversation localStorage signal at DashboardPages.tsx:6002. */
  | { type: 'load_conversation'; id: string }
  | { type: 'delete_conversation'; id: string }
  // Support tickets — `ref` is the ref label, e.g. "AVA-1042".
  // BYOK messages
  | { type: 'load_local_memories' }
  | { type: 'delete_local_memory'; id: string }
  | { type: 'upsert_local_memory'; id?: string; content: string; category?: string | null }
  | { type: 'archive_local_memory'; id: string }
  | { type: 'restore_local_memory'; id: string }
  | { type: 'load_usage_ledger'; from?: string; to?: string; requestId?: number }
  | { type: 'export_usage_csv'; from?: string; to?: string }
  | { type: 'set_working_hours'; start: number; end: number }
  | { type: 'download_asset'; path: string }
  | { type: 'delete_all_memories' }
  | { type: 'delete_all_local_memories' }
  // Task messages
  | { type: 'load_tasks' }
  | { type: 'create_task'; title: string; description?: string; priority?: string; category?: string; due_date?: string; due_time?: string; reminder_lead?: number; subtasks?: string[]; recurrence?: string; scope?: 'project' | 'personal' }
  | { type: 'update_task'; id: string; title?: string; description?: string; priority?: string; status?: string; category?: string; due_date?: string; due_time?: string; reminder_lead?: number; recurrence?: string; subtasks?: { id: string; title: string; done: boolean }[] }
  | { type: 'delete_task'; id: string }
  | { type: 'clear_all_tasks' }
  | { type: 'complete_task'; id: string }
  | { type: 'archive_task'; id: string }
  | { type: 'restore_task'; id: string }
  // Journal messages
  | { type: 'load_journal_day'; date: string }
  | { type: 'load_journal_month'; year: number; month: number }
  | { type: 'load_journal_year'; year: number }
  | { type: 'load_journal_summaries'; from: string; to: string }
  | { type: 'load_journal_kinds' }
  | { type: 'journal_add_entry'; date: string; author: DashboardJournalAuthor; kind: string; content: string; title?: string; mood?: number; tags?: string[] }
  | { type: 'journal_update_entry'; date: string; id: string; kind?: string; title?: string; content?: string; mood?: number | null; tags?: string[] }
  | { type: 'journal_delete_entry'; date: string; id: string }
  | { type: 'journal_search'; query: string; kind?: string; author?: DashboardJournalAuthor; from?: string; to?: string }
  | { type: 'journal_add_kind'; id: string; label: string; color: string; tracksMood: boolean }
  | { type: 'journal_update_kind'; id: string; label?: string; color?: string; tracksMood?: boolean }
  | { type: 'journal_delete_kind'; id: string }
  // Session tasks (Ava's progress)
  | { type: 'load_session_tasks' }
  // Learning messages
  | { type: 'load_learning' }
  | { type: 'delete_curriculum'; id: string }
  | { type: 'set_active_course'; id: string }
  // Learner Progression profile
  | { type: 'load_learning_profile' }
  | { type: 'save_learning_profile'; profile: LearnerProfile }
  | { type: 'export_certificate'; certId: string }
  | { type: 'export_cv' }
  | { type: 'open_progression_folder' }
  // Interactive lesson player → persist progress back to the learning store
  | { type: 'learning_step_progress'; curriculumId: string; lessonId: string; stepId: string; status: 'attempted' | 'mastered'; lastAttempt: string | null; goes?: number }
  /**
   * `score` is the share of steps MASTERED, not a participation mark. Null
   * when none of its steps could be marked.
   * `minutes` is what the player measured, because nothing else measures it:
   * core's trackTime needs `started_at`, which only the learning_teach path
   * sets, so a course done entirely in the player showed 0 hours on its
   * certificate.
   */
  | { type: 'learning_lesson_complete'; curriculumId: string; lessonId: string; score: number | null; minutes?: number }
  /**
   * Grade one open answer. The host holds the keys, so the webview cannot and
   * must not call the grading route itself.
   *
   * Everything here is already on the learner's screen except `answer`, which
   * is what they typed. `rubric` is the step's `interaction.evaluation`.
   */
  | {
      type: 'grade_open_answer';
      stepId: string;
      kind: 'free_text' | 'code';
      prompt: string;
      rubric: string;
      answer: string;
      starter?: string;
      lessonTitle?: string;
      courseTitle?: string;
      locale?: string;
    }
  /** A hint before a second go, or the reason a pick was wrong. Answered by
   *  `step_coached`, always, with no text when there is nothing to show. */
  | { type: 'coach_step'; stepId: string; request: CoachRequest }
  /** One answered warm-up question: recorded on the finished lesson it came from. */
  | { type: 'warm_up_answer'; curriculumId: string; items: WarmUpItem[]; index: number; result: 'attempted' | 'mastered'; answer: string | null }
  // Learning Library messages
  | { type: 'load_library_paths'; search?: string; subject?: string; level?: string; sort?: string }
  | { type: 'load_library_path_detail'; id: string }
  /**
   * Take a course. `intent` defaults to starting it; 'save' parks it in My
   * Courses for later. Both build the FULL curriculum — a saved course is
   * not a stub, it is the whole thing waiting.
   */
  | { type: 'fork_library_path'; id: string; intent?: 'start' | 'save' }
  | { type: 'rate_library_path'; id: string; rating: number; reason?: string; note?: string }
  /** Rate any rateable thing. Supersedes rate_library_path, which was
   *  course-only and would have needed a near-identical twin for recipes and
   *  another for exercises. */
  | {
      type: 'rate_content';
      subjectType: 'course' | 'recipe' | 'exercise' | 'workout' | 'plan';
      subjectId: string;
      rating: number;
      reason?: string;
      note?: string;
    }
  // Library → Papers
  | { type: 'load_papers'; tab: PapersTab; discipline?: PaperDiscipline; limit?: number }
  | { type: 'search_papers'; query: string; discipline?: PaperDiscipline; sort?: 'relevance' | 'date' | 'cited' }
  | { type: 'load_paper_detail'; id: string }
  | { type: 'read_paper_with_ava'; paper: LibraryPaper }
  // Health library — operator wants exercises + recipes browse on the
  // extension surface. Plans/personalised content land in a later pass.
  // limit + offset are optional; the host defaults to limit=24 offset=0
  // if either is missing.
  | { type: 'load_health_exercises'; limit?: number; offset?: number; workoutType?: string; q?: string; seq?: number; locale?: string; bodyPart?: string; shelf?: string }
  /** Ask Ava to change ONE day. Charged server-side (or free on the caller's
   *  own key), and it PROPOSES — nothing is written until the operator says so. */
  | {
      type: 'generate_health_day';
      planType: HealthPlanType;
      goal: string | null;
      day: HealthPlanDay;
      week: HealthPlanDay[];
      instruction: string;
      /** The real date this day falls on, when the plan has started. Lets the
       *  server use that weekday's cooking ceiling rather than the tightest. */
      date: string | null;
    }
  | { type: 'load_training_sessions'; from: string; to: string }
  | { type: 'load_training_session'; id: string }
  | { type: 'save_training_session'; session: unknown }
  | { type: 'delete_training_session'; id: string }
  | { type: 'load_curated_plans' }
  /** Library names in the app's language for linked plan rows (/api/health/names). */
  | { type: 'load_catalogue_names'; locale: string; exercise: string[]; recipe: string[] }
  | { type: 'load_curated_plan_refs'; ids: string[] }
  | { type: 'load_for_you' }
  | { type: 'decode_results'; text: string }
  | { type: 'view_document'; path: string; locale?: string }
  | { type: 'pdf_fonts_status' }
  | { type: 'pdf_fonts_download' }
  | { type: 'pdf_fonts_remove' }
  | { type: 'save_results'; payload: string }
  | { type: 'load_progression'; session: unknown }
  | { type: 'load_last_times'; planId: string; dayIndex: number; date: string }
  | { type: 'apply_progression'; planId: string; fromDay: number; choices: ProgressionChoice[] }
  | { type: 'apply_for_you'; action: ForYouAction }
  | { type: 'load_curated_plan'; id: string }
  /** Fire-and-forget: the only signal we get about which starters work.
   *  Never allowed to fail a start. */
  | { type: 'curated_plan_started'; id: string }
  | { type: 'load_health_recipes'; limit?: number; offset?: number; course?: string; collection?: string; q?: string; seq?: number; locale?: string; collections?: string[]; diets?: string[]; flags?: string[]; cuisines?: string[]; maxTime?: number; shelf?: string; sort?: 'name' }
  | { type: 'load_health_exercise_detail'; slug: string; locale?: string }
  | { type: 'load_health_recipe_detail'; slug: string; locale?: string }
  | { type: 'load_health_taxonomies' }
  | { type: 'load_health_profile' }
  | { type: 'load_shopping_state' }
  | { type: 'save_shopping_state'; state: ShoppingState }
  | { type: 'save_health_profile'; profile: HealthProfile }
  | { type: 'load_general_profile' }
  | { type: 'load_profile_overview' }
  | { type: 'set_profile_visibility'; section: ProfileArea; visibility: 'everywhere' | 'room' }
  | { type: 'save_general_profile'; profile: GeneralProfile }
  | { type: 'load_health_daily_plan'; date: string }
  | { type: 'save_health_daily_plan'; plan: HealthDailyPlan }
  // Multi-week Plans — library list, single load, save (upsert), delete.
  | { type: 'load_health_plans' }
  | { type: 'load_health_plan'; id: string }
  | { type: 'load_active_health_plans' }
  | { type: 'save_health_plan'; plan: HealthPlan }
  /** Check library items against their hard rules. Slugs only leave the machine. */
  | { type: 'health_safety_check'; recipes: string[]; exercises: string[] }
  | { type: 'delete_health_plan'; id: string }
  // Catalog search for the plan editor's "+ Add" picker.
  | { type: 'search_plan_exercises'; q: string; offset?: number; workoutType?: string; bodyPart?: string; shelf?: string; seq: number }
  | { type: 'search_plan_recipes'; q: string; offset?: number; course?: string; shelf?: string; cuisines?: string[]; seq: number }
  | { type: 'load_plan_exercise_detail'; slug: string }
  | { type: 'load_plan_recipe_detail'; slug: string }
  | { type: 'generate_health_morning_brief'; date: string }
  | { type: 'load_roadmap' }
  | { type: 'load_task_dates' }
  | { type: 'save_avatar'; data: string; mimeType: string }
  | { type: 'remove_avatar' }
  | { type: 'load_avatar' }
  // Release notes
  | { type: 'load_releases' }
  // Library
  | { type: 'load_library' }
  // Save a Studio-made asset's ORIGINAL bytes. It lives in the account-scoped
  // creative gallery (~/.ava/users/<id>/creative), outside any workspace, so
  // download_asset — which resolves against the open folder — could never
  // reach it. Found by id through the store, the way use_creative_in_project is.
  | { type: 'download_creative_asset'; id: string; filename: string }
  | { type: 'delete_library_image'; path: string }
  | { type: 'open_library_image'; path: string }
  | { type: 'open_external'; path: string }
  /** Library → Documents: re-render a source document into another format.
   *  The webview cannot touch the filesystem, so the host does the work. */
  | { type: 'export_document'; path: string; format: ExportFormat }
  | { type: 'reveal_in_explorer'; path: string }
  // Creative Studio — Documents tab (host prompts for filename via showInputBox
  // because webviews can't use window.prompt)
  | { type: 'create_blank_document'; format: 'docx' | 'xlsx' | 'csv' | 'md' | 'pdf' }
  | { type: 'create_from_template'; template: 'proposal' | 'report' | 'invoice' | 'letter' | 'meeting_notes' | 'resume' }
  // Personality
  | { type: 'load_personality' }
  | { type: 'save_personality'; personality: PersonalityData }
  | { type: 'reset_personality' }
  // Overview widgets (routed through extension host)
  | { type: 'load_weather' }
  | { type: 'load_news'; category?: string }
  | { type: 'load_news_article'; slug: string }
  | { type: 'load_latest_release' }
  // Design Studio generate lane (shape-as-dial → Qwen → matte), host-proxied.
  | { type: 'asset_forge_generate'; body: { prompt: string; referenceImage?: string; size?: string; negativePrompt?: string; matte?: boolean } }
  // Logo lane: trace a flat symbol raster → SVG (server vtracer), and load a
  // bundled wordmark font by filename (host reads dist/dashboard/fonts/<file>).
  | { type: 'asset_forge_vectorize'; imageUrl: string; mode?: 'bw' | 'color' }
  | { type: 'load_logo_font'; file: string }
  // Design Studio video lane (submit to Wan 2.5 + poll status, host-proxied).
  | { type: 'asset_forge_video'; body: { prompt: string; duration?: number | string; resolution?: string } }
  // Design Studio voice lane (Qwen3-TTS synchronous synth, host-proxied).
  | { type: 'asset_forge_voice'; body: { text: string; voice?: string; language_type?: string; speech_rate?: number; volume?: number; emotion?: string } }
  // Who makes pictures, clips and voiceovers: read the saved choice, or save one.
  | { type: 'studio_makers_load' }
  | { type: 'studio_maker_choose'; kind: MediaKind; maker: MediaMaker }
  // Design Architect tool → canvas: the webview's reply to a requestFromDesign.
  | { type: 'design_tool_result'; requestId: string; ok: boolean; data?: unknown; error?: string }
  // ── Chat messages (forwarded to AvaViewProvider) ────────────────────────
  | { type: 'send_message'; text: string; mode: AvaMode | string; attachments?: Array<{ type: 'image'; data: string; name: string }>; surface?: 'main' | 'health' | 'learning' | 'design' | 'brainstorm'; courseId?: string; designRoom?: 'icon' | 'video' | 'voice' | 'image' | 'logo' | 'model' | 'gimp' | 'brandkit'; /** Code mode's Talk switch: read and discuss, change nothing. */ talk?: boolean }
  // Command palette — a pre-classified user-aid intent fired by a palette
  // button. `action` is 'create' for most tools; 'image'|'music'|'video'|
  // 'voice' for `creative`. See COMMAND_PALETTE_PLAN.md. `surface: 'health'`
  // routes the turn to the focused Ava Health & Fitness room (its own thread).
  | { type: 'palette_intent'; tool: 'task' | 'journal' | 'memory' | 'support' | 'learning' | 'creative' | 'plans'; action: string; mode: AvaMode | string; surface?: 'main' | 'health' | 'learning' | 'design' | 'brainstorm'; courseId?: string }
  | { type: 'tool_confirmation_response'; confirmationId: string; approved: boolean; alwaysAllowCategory?: boolean; planSelection?: string; userResponse?: string }
  | { type: 'set_category_permission'; category: string; permission: string }
  | { type: 'set_permission_preset'; mode: 'strict' | 'balanced' | 'autonomous' }
  | { type: 'request_audit_log' }
  | { type: 'request_audit_findings' }
  | { type: 'export_audit_log'; format: 'markdown' | 'json' }
  | { type: 'switch_model'; modelId: string }
  | { type: 'clear_chat'; surface?: 'main' | 'health' | 'learning' | 'design' | 'brainstorm'; courseId?: string }
  | { type: 'restore_room'; surface: 'health' | 'learning' | 'design' | 'brainstorm'; courseId?: string }
  | { type: 'cancel' }
  | { type: 'interrupt' }
  | { type: 'request_history' }
  | { type: 'load_chat_conversation'; conversationId: string }
  | { type: 'delete_chat_conversation'; conversationId: string }
  | { type: 'search_history'; query: string }
  | { type: 'rename_conversation'; conversationId: string; newTitle: string }
  | { type: 'pin_conversation'; conversationId: string; pinned: boolean }
  | { type: 'export_conversation'; conversationId: string; format: 'markdown' | 'json' }
  | { type: 'new_chat' }
  | { type: 'compress_context' }
  | { type: 'request_memory' }
  | { type: 'save_chat_memory'; scope: 'global' | 'project'; content: string }
  | { type: 'clear_chat_memory'; scope: 'global' | 'project' }
  | { type: 'archive_chat_memory'; scope: 'global' | 'project'; id: string }
  | { type: 'restore_chat_memory'; scope: 'global' | 'project'; id: string }
  | { type: 'delete_chat_memory_entry'; scope: 'global' | 'project'; id: string }
  | { type: 'pong' }
  | { type: 'request_today_tasks' }
  | { type: 'request_all_tasks' }
  | { type: 'toggle_task'; taskId: string }
  | { type: 'list_plan_records' }
  | { type: 'open_plan_record'; path: string }
  // null closes the pane. Ava should stop being told about a document
  // the user has shut, or she will keep referring to it.
  | { type: 'list_documents' }
  | { type: 'browse_document' }
  | { type: 'set_open_document'; path: string | null }
  | { type: 'read_document'; path: string }
  | { type: 'write_document'; path: string; content: string }
  | { type: 'panel_create_task'; title: string; description?: string; priority?: string; category?: string; due_date?: string; due_time?: string; recurrence?: string; reminder_lead?: number; subtasks?: string[]; scope?: 'project' | 'personal' }
  | { type: 'panel_update_task'; taskId: string; updates: { title?: string; description?: string; priority?: string; category?: string; due_date?: string; due_time?: string; recurrence?: string; reminder_lead?: number } }
  | { type: 'toggle_subtask'; taskId: string; subtaskId: string }
  | { type: 'open_tasks_folder' }
  | { type: 'rate_message'; messageId: string; rating: 'up' | 'down'; reason?: string; note?: string; model?: string; mode?: string }
  | { type: 'save_secrets'; secrets: Array<{ id: string; label: string; value: string }> }
  | { type: 'load_secrets' }
  /**
   * Operator referenced a vault entry with `@secret:<label>` in the composer.
   * The webview substitutes the opaque `{{secret:<id>}}` handle into the message
   * and sends this so the host can promote the entry into Ava's working set —
   * the reference itself is the grant. Carries the id ONLY; the value never
   * leaves the host. Forwarded to AvaViewProvider (see CHAT_MESSAGE_TYPES).
   */
  | { type: 'grant_secret'; secretId: string }
  | { type: 'export_data'; dataType: string }
  | { type: 'import_data'; dataType: string; content: string }
  // Data sovereignty — encrypted backup (.ava-backup) + readable export.
  | { type: 'export_encrypted_backup'; passphrase: string }
  | { type: 'export_readable_all' }
  | { type: 'import_encrypted_backup'; content: string; passphrase: string; overwrite?: boolean }
  // Open the built-in Ava docs surface (extension command routed from
  // the dashboard welcome flow / help buttons).
  | { type: 'open_docs' }
  // Creative Studio — persist a generated asset URL to disk under the
  // user's project root. Host downloads the URL and writes the bytes.
  | { type: 'save_creative_to_disk'; url: string; filename: string; assetType?: string; designType?: string; prompt?: string; id?: string; origin?: 'generated' | 'composed'; aiModel?: string }
  // Creative Studio — "Download a copy": export a generated asset (data: URL or
  // remote) to a location the user picks via the native Save dialog.
  | { type: 'save_asset_copy'; url: string; filename: string }
  | { type: 'load_local_creative' }
  // Library folders (Phase 1 of Library folders and packs). Every change answers with library_folders.
  | { type: 'restore_model_step'; slug: string; number: number }
  | { type: 'folders_load' }
  | { type: 'folder_create'; name: string; parentId?: string | null; add?: Array<{ ref: string; pick?: string[] }> }
  | { type: 'folder_rename'; id: string; name: string }
  | { type: 'folder_move'; id: string; parentId: string | null }
  | { type: 'folder_delete'; id: string }
  | { type: 'folder_add'; id: string; items: Array<{ ref: string; pick?: string[] }> }
  | { type: 'folder_remove'; id: string; refs: string[] }
  | { type: 'folder_pick'; id: string; ref: string; pick: string[] }
  | { type: 'folder_note'; id: string; note: string }
  | { type: 'plan_agree'; id: string }
  | { type: 'plan_item'; id: string; itemId?: string | null; fields?: { name?: string; what?: string; tool?: string; folder?: string } | null }
  | { type: 'plan_delete'; id: string }
  | { type: 'library_upload'; folderId?: string }
  | { type: 'folder_export_preview'; id: string }
  | { type: 'folder_export'; id: string; zip?: boolean; record?: boolean; store?: string }
  | { type: 'folder_export_reveal'; path: string }
  | { type: 'delete_local_creative'; id: string }
  | { type: 'rename_local_creative'; id: string; title: string }
  | { type: 'use_creative_in_project'; id: string }
  // 3D models in the Library (Design Studio 3D, 3 Nov 2026).
  | { type: 'open_model_in_blender'; id: string }
  | { type: 'reveal_creative'; id: string }
  | { type: 'copy_model_path'; id: string; ext: 'glb' | 'fbx' | 'blend' }
  // The Blender (Headless) room: its models, and the brief he agrees on the card.
  // Settings → Blender: which one is used, and choosing one by hand.
  | { type: 'get_blender_status' }
  | { type: 'get_blender_live' }
  | { type: 'set_blender_live'; on: boolean }
  | { type: 'choose_blender_path' }
  | { type: 'clear_blender_path' }
  | { type: 'list_models' }
  /** Pick up changes made to models straight in Blender. skip: models Ava is working on. */
  | { type: 'check_outside_changes'; skip?: string[] }
  // The GIMP (Headless) room — the same card, on its own folder.
  | { type: 'list_image_work' }
  | { type: 'agree_image_brief'; slug: string }
  | { type: 'save_image_brief'; slug: string; fields: Record<string, string> }
  | { type: 'pick_image_option'; slug: string; index: number }
  | { type: 'pick_model_option'; slug: string; set: string; index: number }
  | { type: 'restore_image_step'; slug: string; number: number }
  | { type: 'image_version'; action: 'main' | 'keep' | 'delete'; slug: string; name: string }
  | { type: 'remove_image_final'; slug: string; file: string | string[] }
  | { type: 'delete_design_work'; tool: 'blender' | 'gimp'; slug: string }
  // Model profiles (plan 2026-12-07): per-model + per-fleet temperature and max tokens.
  | { type: 'model_profiles_list' }
  // Your own fleets (plan 2026-12-09-custom-fleets), in ~/.ava/fleets.json, shared with the IDE.
  | { type: 'fleets_list' }
  | { type: 'fleet_create'; name: string; from: FleetStart }
  | { type: 'fleet_save'; fleet: FleetEdit }
  | { type: 'fleet_delete'; id: string }
  /** Read a pasted fleet (shared as text) without saving it; then save it as a new fleet. */
  | { type: 'fleet_import_preview'; text: string }
  | { type: 'fleet_import'; fleet: SharedFleet }
  | { type: 'model_profile_save'; profile: ModelProfileDraft }
  | { type: 'model_profile_delete'; id: string }
  | { type: 'model_profile_activate'; id: string | null }
  | { type: 'brand_kits_connect'; kits: unknown; activeId: string | null }
  | { type: 'brand_kit_save'; kit: unknown }
  | { type: 'brand_kit_delete'; id: string }
  | { type: 'brand_kit_link'; id: string; link: boolean; project?: string }
  | { type: 'brand_kit_agree'; id: string }
  | { type: 'brand_kit_piece'; id: string; piece: string; state: 'not_made' | 'in_progress' | 'agreed' }
  | { type: 'brand_kit_logo_from_library'; kitId: string; path: string }
  | { type: 'brand_kit_piece_library'; kitId: string; piece: string; path: string }
  | { type: 'brand_kit_piece_upload'; kitId: string; piece: string; name: string; dataUrl: string }
  | { type: 'brand_kit_piece_remove'; kitId: string; piece: string; file?: string }
  | { type: 'brand_kit_library'; requestId: string; everything: boolean }
  | { type: 'brand_kit_fonts'; requestId: string }
  | { type: 'brand_kit_font_install'; requestId: string; family: string }
  | { type: 'brand_kit_set_active'; id: string }
  | { type: 'add_image_art'; slug: string }
  | { type: 'add_model_art'; slug: string }
  | { type: 'open_work_in_gimp'; id: string }
  | { type: 'get_gimp_status' }
  | { type: 'choose_gimp_path' }
  | { type: 'clear_gimp_path' }
  | { type: 'agree_model_brief'; slug: string }
  | { type: 'save_model_brief'; slug: string; fields: Record<string, string> }
  | { type: 'remove_found_picture'; slug: string; file: string; room?: 'blender' | 'gimp' }
  | { type: 'agree_clip_brief'; slug: string; clip: string }
  | { type: 'save_clip_brief'; slug: string; clip: string; fields: Record<string, string> }
  // Storage manager — bulk-delete local creative assets by id (the webview
  // computes which items a "clear this type / older than N days" action covers).
  | { type: 'prune_creative'; ids: string[] }
  // Whole-footprint storage scan (~/.ava usage by category) + reclaim backups.
  | { type: 'get_storage_scan' }
  | { type: 'reclaim_storage'; paths: string[] }
  // Reveal the whole ~/.ava data folder in the OS file explorer.
  | { type: 'open_storage_folder' }
  /** Measure the projects home. Never automatic — walking a source tree
   *  is expensive enough to stall a render, so the user asks for it or a
   *  stale cache triggers it. */
  | { type: 'measure_projects' }
  | { type: 'open_creative_folder' }
  // Import-from-disk picker. Dashboard asks host to pop the VS Code open
  // dialog; host replies with an 'import_files_picked' listing files read.
  | { type: 'import_pick_files' };
