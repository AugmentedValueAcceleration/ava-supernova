import type { ProviderRegistry } from '../providers/provider-registry.js';
import type { TaskCategory, RouteResult, UserRoutePreferences } from './types.js';
import { SUPERNOVA_ROUTES } from './supernova-router.js';
import { AURORA_ROUTES } from './aurora-router.js';
import { LONGXIANG_ROUTES } from './longxiang-router.js';
import { FLEET_PROVIDERS, resolveOnFleet } from './coordinator-model.js';
import { modelKeyForTask, SEAT_FOR_TASK, type CustomFleet } from './custom-fleets.js';

// The fleet list lives in routing-modes.ts — its own dependency-free file so
// browser surfaces can import it through a narrow subpath instead of writing
// their own copy, which is how 'longxiang' went missing nine times.
export { ROUTING_MODES, isRoutingMode, AURORA_ENABLED, LONGXIANG_ENABLED, VISIBLE_ROUTING_MODES, isVisibleRoutingMode } from './routing-modes.js';
export type { RoutingMode } from './routing-modes.js';
import type { RoutingMode } from './routing-modes.js';

// ─── Default routing table (platform users with all 3 providers) ─────────────

interface RouteEntry {
  modelId: string;
  reason: string;
  fallbackModelId?: string;
  requiresVision?: boolean;
  /**
   * Used by the `teach` category. When the upstream Flash gate
   * (`classifyTeachDepth`) reports `depth: 'full'` — i.e. the user is
   * creating a new curriculum — the router upgrades to this model
   * instead of the standard `modelId`. Curriculum creation runs the full
   * 5-persona team (Architect → Writer → Fact Checker → Quiz Master →
   * Tutor) and benefits from the coordinator-tier model; delivery turns
   * are Tutor-only and stay on the cheaper teach-tier model. Optional
   * everywhere; only set on the `teach` entry of each routing table.
   */
  creationModelId?: string;
}

// Maestro routing — Qwen-only. Since 2026-11-19 (his call): planning and
// security — low-volume, think-hard work — lead on Qwen 4 Max with 3.7 Plus
// beneath; coding, teach and brainstorm stay on Qwen 3.7 Plus (coding is the
// highest-volume seat, and 4 Max at 3–4x the price is measured before it
// moves there), with Qwen 4 Max as their outage fallback — a step UP, where
// 3.5 Plus used to sit (retired: gone from Alibaba's model list). Chat, image generation, image reading and long context run on
// Qwen 3.8 Flash (his call, 2 Nov 2026): they sat on 3.5 Flash and 3.7 Plus
// from April, before 3.8 Flash existed, and were never revisited. 3.8 Flash
// reads images and video natively, has 1M context and a 131K reply ceiling,
// and is the current generation; 3.5 Flash is text-only, 256K, 8K replies,
// and legacy to Alibaba. 3.7 Plus is every 3.8 Flash route's fallback.
// MiniMax is BYOK chat only (M3) — never a platform route; creative generation uses Qwen-Image / Wan / Qwen3-TTS.
export const DEFAULT_ROUTES: Record<TaskCategory, RouteEntry> = {
  coding:       { modelId: 'qwen3.7-plus',      reason: 'Qwen 3.7 Plus — #1 SWE-bench Pro + Terminal-Bench 2.0, 1M context', fallbackModelId: 'qwen4-max' },
  // Vision — Qwen 3.7 Plus sees images + video natively (1M context).
  vision:       { modelId: 'qwen3.8-flash',     reason: 'Qwen 3.8 Flash — native vision + video, 1M context', fallbackModelId: 'qwen3.7-plus', requiresVision: true },
  // image_gen orchestrates the generate_image tool call to Wan — no agentic
  // depth needed at this layer, but it should see a reference image.
  image_gen:    { modelId: 'qwen3.8-flash',     reason: 'Qwen 3.8 Flash — orchestrates generate_image tool calls and sees reference images', fallbackModelId: 'qwen3.7-plus' },
  design:       { modelId: 'qwen3.8-flash',     reason: 'Qwen 3.8 Flash — Creative Studio turns, as before they had their own seat', fallbackModelId: 'qwen3.7-plus' },
  // computer_use route retired alongside the Holo3 integration.
  planning:     { modelId: 'qwen4-max',         reason: 'Qwen 4 Max — Alibaba flagship for architecture + planning depth, 1M context', fallbackModelId: 'qwen3.7-plus' },
  // Chat = direct conversational response, on the same model that
  // coordinates — and one that can see an image dropped into the chat.
  chat:         { modelId: 'qwen3.8-flash',     reason: 'Qwen 3.8 Flash — fast, sees images, 1M context', fallbackModelId: 'qwen3.7-plus' },
  long_context: { modelId: 'qwen3.8-flash',     reason: 'Qwen 3.8 Flash — 1M context at flash cost', fallbackModelId: 'qwen3.7-plus' },
  // Teach runs on 3.7 Plus (operator call 2026-07-04); Qwen 4 Max is its
  // outage fallback since 3.5 Plus was retired (2026-11-19).
  teach:        { modelId: 'qwen3.7-plus',      reason: 'Qwen 3.7 Plus — flagship-quality long-form tutorials, 1M context', fallbackModelId: 'qwen4-max', creationModelId: 'qwen3.7-plus' },
  security:     { modelId: 'qwen4-max',         reason: 'Qwen 4 Max — Alibaba flagship for security analysis with full codebase context + depth', fallbackModelId: 'qwen3.7-plus' },
  // Brainstorm on 3.7 Plus (operator call 2026-07-04); Qwen 4 Max is its
  // outage fallback since 3.5 Plus was retired (2026-11-19).
  brainstorm:   { modelId: 'qwen3.7-plus',      reason: 'Qwen 3.7 Plus — flagship ideation, 1M context', fallbackModelId: 'qwen4-max' },
};

/**
 * Routes task categories to the best available model.
 * Respects user overrides, checks provider availability, falls back gracefully.
 *
 * `mode` selects the routing table — 'auto' (default) uses the static
 * Qwen-coordinated table; 'supernova' uses the polyglot table that picks
 * different models per task based on what each is best at.
 */
export class ModelRouter {
  private providerRegistry: ProviderRegistry;
  private availableProviders: Set<string>;
  private userPreferences: UserRoutePreferences;
  private mode: RoutingMode;
  /** The fleet's own providers (FLEET_PROVIDERS): its table, fallbacks and
   *  last resort resolve on these and nothing else. An explicit @model or
   *  per-category preference is the user's own choice and is not locked. */
  private readonly lockedTo: readonly string[] | undefined;
  /** A fleet the user built (plan 2026-12-09-custom-fleets): its seats are the
   *  table, and it never leaves its own models, even as a last resort. */
  private readonly custom: CustomFleet | undefined;

  constructor(
    providerRegistry: ProviderRegistry,
    availableProviders: Set<string>,
    userPreferences?: UserRoutePreferences,
    mode: RoutingMode = 'auto',
    custom?: CustomFleet,
  ) {
    this.providerRegistry = providerRegistry;
    this.availableProviders = availableProviders;
    this.userPreferences = userPreferences || {};
    this.mode = mode;
    this.lockedTo = custom ? undefined : FLEET_PROVIDERS[mode];
    this.custom = custom;
  }

  /**
   * Route a task category to the best available model.
   * Returns null only if no model at all is available (shouldn't happen in practice).
   *
   * `teachDepth` is consulted only for `category === 'teach'`. When the
   * Flash gate upstream determines this is a curriculum-creation request
   * ('full'), the router upgrades to `entry.creationModelId` (the
   * coordinator-tier model) — running the 5-persona prep team on a
   * mid-tier model produced shallow curriculums. Delivery turns
   * ('light') and undefined (Flash unavailable / non-Teach) keep the
   * standard `entry.modelId`.
   */
  route(category: TaskCategory, modelOverride?: string, teachDepth?: 'light' | 'full'): RouteResult | null {
    // 1. Explicit model override from user (e.g. "@kimi")
    if (modelOverride) {
      return this.resolveModel(modelOverride, `User requested ${modelOverride}`);
    }

    // 2. User's per-category preference from settings
    // A custom fleet's Advanced overrides ARE its per-task choices.
    const preferred = this.custom ? undefined : this.userPreferences[category];
    if (preferred) {
      const result = this.resolveModel(preferred, `User preference for ${category}`);
      if (result) return result;
      // Preference set but model unavailable — fall through to default
    }

    // 3. A fleet the user built: its seat (or Advanced override) for this task.
    if (this.custom) return this.routeCustom(this.custom, category);

    // 4. Default routing table — table swap based on mode.
    const routes = this.mode === 'supernova'
      ? SUPERNOVA_ROUTES
      : this.mode === 'aurora'
        ? AURORA_ROUTES
        : this.mode === 'longxiang'
          ? LONGXIANG_ROUTES
          : DEFAULT_ROUTES;
    const entry = routes[category];
    if (!entry) return null;

    // Curriculum-creation upgrade: route to the coordinator-tier model
    // when the Flash gate has flagged this turn as full curriculum prep.
    const primaryModelId =
      category === 'teach' && teachDepth === 'full' && entry.creationModelId
        ? entry.creationModelId
        : entry.modelId;
    const primaryReason =
      category === 'teach' && teachDepth === 'full' && entry.creationModelId
        ? `${entry.reason} (curriculum-creation upgrade → coordinator tier)`
        : entry.reason;

    // Try primary
    const primary = this.resolveRoute(primaryModelId, primaryReason);
    if (primary) {
      // Check vision requirement
      if (entry.requiresVision && !primary.model.supportsVision) {
        // Primary doesn't have vision — try fallback
        if (entry.fallbackModelId) {
          const fallback = this.resolveRoute(entry.fallbackModelId, `${entry.reason} (fallback — primary lacks vision)`);
          if (fallback?.model.supportsVision) return fallback;
        }
        // No vision model available — return primary with warning
        return { ...primary, warning: 'No vision-capable model available. Image analysis may be limited.' };
      }
      return primary;
    }

    // Try fallback
    if (entry.fallbackModelId) {
      const fallback = this.resolveRoute(entry.fallbackModelId, `${entry.reason} (fallback)`);
      if (fallback) return fallback;
    }

    // Last resort — try any available model
    return this.resolveAnyModel(`No preferred model available for ${category}`);
  }

  /**
   * A custom fleet's route: the task's override or seat; an empty or
   * unreachable one runs on the Coordinator; a picture task on a model that
   * can't see tries the Vision seat, then the Coordinator. Nothing outside
   * the fleet, ever.
   */
  private routeCustom(fleet: CustomFleet, category: TaskCategory): RouteResult | null {
    const at = (key: string | null | undefined, reason: string): RouteResult | null => {
      if (!key) return null;
      const r = this.providerRegistry.resolveModel(key);
      return r ? { modelId: `${r.provider.name}:${r.model.id}`, provider: r.provider, model: r.model, reason } : null;
    };
    const name = `${fleet.name} — ${category}`;
    // Its Advanced override, else its seat, else the Coordinator: a model
    // that can't be reached (a local one not loaded now) is passed over.
    const primary = at(modelKeyForTask(fleet, category), name)
      ?? at(fleet.seats[SEAT_FOR_TASK[category]], `${name} (its seat)`)
      ?? at(fleet.seats.coordinator, `${name} (on the Coordinator)`);
    if (!primary) return null;
    if (category === 'vision' && !primary.model.supportsVision) {
      const seeing = [at(fleet.seats.vision, `${name} (the Vision seat)`), at(fleet.seats.coordinator, `${name} (on the Coordinator)`)]
        .find((x) => x?.model.supportsVision);
      return seeing ?? { ...primary, warning: 'No model in this fleet can read pictures.' };
    }
    return primary;
  }

  /** Check if a category can be routed to any model */
  canRoute(category: TaskCategory): boolean {
    return this.route(category) !== null;
  }

  /** Update user preferences (e.g. from settings change) */
  setPreferences(prefs: UserRoutePreferences): void {
    this.userPreferences = prefs;
  }

  /** A table route — on the fleet's own providers only, when it has a lock. */
  private resolveRoute(modelId: string, reason: string): RouteResult | null {
    if (!this.lockedTo) return this.resolveModel(modelId, reason);
    const r = resolveOnFleet(this.providerRegistry, this.lockedTo, modelId);
    return r ? { modelId: `${r.provider.name}:${r.model.id}`, provider: r.provider, model: r.model, reason } : null;
  }

  private resolveModel(modelId: string, reason: string): RouteResult | null {
    // Try direct provider
    const result = this.providerRegistry.resolveModel(modelId);
    if (result && this.isProviderAvailable(result.provider.name)) {
      return { modelId: result.model.id, provider: result.provider, model: result.model, reason };
    }

    // Try with provider prefix
    for (const providerName of this.availableProviders) {
      const qualified = `${providerName}:${modelId}`;
      const r = this.providerRegistry.resolveModel(qualified);
      if (r) return { modelId: `${providerName}:${r.model.id}`, provider: r.provider, model: r.model, reason };
    }

    return null;
  }

  private resolveAnyModel(reason: string): RouteResult | null {
    if (this.custom) return null; // never outside the fleet
    // A locked fleet never leaves its own providers, even as a last resort.
    if (this.lockedTo) {
      for (const id of ['qwen3.7-plus', 'deepseek-flash', 'qwen3.8-flash', 'qwen4-max']) {
        const r = this.resolveRoute(id, reason);
        if (r) return r;
      }
      return null;
    }

    // Models across the providers the user holds keys for, best first.
    // K3 first: Moonshot's frontier model and the strongest agentic option we
    // reach. K2.7 Code after it as the cheaper agentic coder, K2.6 as the
    // fallbacks. MiniMax excluded — BYOK chat only.
    //
    // `deepseek-chat` was here until 2026-07-17: DeepSeek retires that id (and
    // `deepseek-reasoner`) on 2026-07-24, after which it 400s. Since
    // 2026-09-10 there is exactly one DeepSeek model, `deepseek-flash`, and
    // every id we have ever shipped maps onto it via DEEPSEEK_RETIRED_IDS.
    const byokModels = ['kimi-k3.1-pro', 'kimi-k3', 'deepseek-flash', 'glm-5.4', 'mistral-large-4', 'qwen3.7-plus', 'qwen3.8-flash', 'qwen4-max'];
    for (const id of byokModels) {
      const result = this.providerRegistry.resolveModel(id);
      if (result && this.isProviderAvailable(result.provider.name)) {
        return { modelId: id, provider: result.provider, model: result.model, reason };
      }
      // Try with provider prefix
      for (const providerName of this.availableProviders) {
        const qualified = `${providerName}:${id}`;
        const r = this.providerRegistry.resolveModel(qualified);
        if (r) return { modelId: qualified, provider: r.provider, model: r.model, reason };
      }
    }

    // Last resort — any registered provider's default model
    for (const providerName of this.availableProviders) {
      const result = this.providerRegistry.resolveModel(providerName);
      if (result) return { modelId: result.model.id, provider: result.provider, model: result.model, reason };
    }

    return null;
  }

  private isProviderAvailable(providerName: string): boolean {
    return this.availableProviders.has(providerName);
  }
}
