// Agent
export { Agent } from './agent/agent.js';
// The desktop/browser tools MS requires the extension not to ship. Exported so
// the extension host can exclude them at registerBuiltins from the same single
// definition the mode gate uses — two copies of this list is how it drifts.
export { DESKTOP_TOOL_NAMES } from './agent/agent.js';
export type { AgentEvent, AgentEventHandler, ContextUsage } from './agent/agent.js';
export { Conversation } from './agent/conversation.js';
export { isStopCommand, haltIntent } from './agent/stop-command.js';
export type { HaltIntent } from './agent/stop-command.js';

// Auto Mode
export { AutoCoordinator, ModelRouter, classifyTask, ContextTracker, resolveCoordinatorModel, resolveMaestroCoordinator, resolveAuroraCoordinator, resolveOnFleet, FLEET_PROVIDERS, MAESTRO_PROVIDER, MAESTRO_COORDINATOR_LADDER, LONGXIANG_ENABLED } from './auto/index.js';
export type { RoutingMode } from './auto/index.js';
export { ROUTING_MODES, isRoutingMode, AURORA_ENABLED, VISIBLE_ROUTING_MODES, isVisibleRoutingMode } from './auto/index.js';
export type { TaskCategory as AutoTaskCategory, ClassificationResult, RouteResult, UserRoutePreferences, TaskBrief, AutoEvent, CoordinatorModelResult } from './auto/index.js';
export { stripChangesSummary } from './auto/changes-summary.js';
export { watchFileContent } from './core/watch-file.js';
export { FLEET_SEATS, FLEET_OVERRIDE_TASKS, CUSTOM_FLEET_PREFIX, SEAT_FOR_TASK, fleetsFile, readCustomFleets, readCustomFleetsStrict, saveCustomFleets, findCustomFleet, newCustomFleet, fleetModelKeys, fleetKind, defaultTeamFor, modelKeyForTask, isCustomFleetId, customFleetKey, customFleetIdFromKey, isLocalModelKey, type CustomFleet, type FleetSeat, type FleetKind } from './auto/custom-fleets.js';
export { checkFleet, findListedModel, modelsForSeat, type ListedModel, type FleetCheck, type FleetProblem, type FleetProblemCode } from './auto/fleet-checks.js';
export { COPYABLE_FLEETS, builtInFleetTemplate, suggestFleet, type CopyableFleet, type FleetTemplate } from './auto/fleet-templates.js';
export { rollForwardFleet, type FleetRetirement } from './auto/fleet-retirements.js';
export { fleetSeatModels, fleetsState, createCustomFleet, updateCustomFleet, deleteCustomFleet, previewFleetImport, importCustomFleet, type FleetsState, type FleetStart, type FleetImportPreview } from './auto/fleet-settings.js';
export { fleetToText, parseFleetText, localModelSignature, matchLocalModels, FLEET_TEXT_HEADER, type SharedFleet, type LocalMatch } from './auto/fleet-share.js';

// Memory Agent
export { MemoryAgent } from './memory/memory-agent.js';
export type { MemoryBrief, MemoryAgentOptions } from './memory/memory-agent.js';
// Memory v4: Ava's memory — one store of plain files (see src/memory-v4).
export { AvaMemory, MemorySession, memoryV4Root, datesIn } from './memory-v4/index.js';
export type { Fact, FactKind, FactScope, FactSource, NewFact, Thread, ProjectRecord, RecallArgs, SearchHit as MemorySearchHit } from './memory-v4/index.js';
// The profile (27 Nov 2026): the index every mode sees, profile_lookup's detail,
// and the Health room's summaries, one copy for every host.
export * from './profile/index.js';
export { ProfileLookupTool } from './tools/profile-lookup.js';
export { MemoryRecallV4Tool } from './tools/memory-recall-v4.js';
export { MemorySaveV4Tool, MemoryUpdateV4Tool, MemoryDeleteV4Tool } from './tools/memory-write-v4.js';
export { consolidateSession, resolveMemoryModel, memoryPage, ensureOldMemoryImported, removeOldMemoryFiles } from './memory-v4/index.js';
export type { PageFact, PageOverview, PageOp } from './memory-v4/index.js';
export type { ConsolidateResult } from './memory-v4/index.js';

// Intent Classifier (Qwen Flash tool-use gate)
export { IntentClassifier } from './agent/intent-classifier.js';
export type { UserIntent, IntentClassifierOptions } from './agent/intent-classifier.js';

export type { SystemPromptOptions } from './agent/system-prompt.js';
export { FULL_RULES } from './agent/system-prompt.js';
export { addPlatformDocs, platformDocsBlock, placesMentioned, PLATFORM_DOCS_MARKER } from './agent/platform-knowledge.js';
export { LEAN_CONTEXT_THRESHOLD, LEAN_TOOLS, LEAN_RULES, isLeanWindow, toLeanSystemPrompt, CHAT_RULES, toNoToolsSystemPrompt } from './agent/lean.js';
export * from './exercises/index.js';
// The Classroom's gate, beside the Gym's: the platform store imports both from the root.
export * from './learning/course-check.js';
export * from './learning/course-store.js';
export * from './learning/course-review.js';
export * from './learning/grade-open-answer.js';
export * from './learning/step-coach.js';
export * from './learning/warm-up.js';
export { buildSystemPrompt, buildContextualInjection, getChatModePrefix, getTeachModePrefix, getSecurityModePrefix, getPlanModePrefix, getBrainstormModePrefix, getWriteModePrefix, getWorkModePrefix, getWorkTalkPrefix, getDesktopModePrefix, getHealthRoomPrefix, getDesignStudioPrefix, type DesignRoom, getSocialStudioPrefix, SOCIAL_STUDIO_PERSONA, getNewsroomPrefix, getPantryPrefix, getGymPrefix, getClassroomPrefix } from './agent/system-prompt.js';

// Newsroom contracts — the surface-injected news index + article store the
// Correspondent's tools write through, plus the syndication clusterer that
// keeps "47 outlets" from being mistaken for corroboration.
export type {
  NewsHit, NewsSearchFn, NewsFeedFn,
  ArticleInput, ArticleStore,
  StorySuggestion, StoryStore,
  FetchedCorpus,
} from './news/index.js';
export { clusterCoverage, summariseCoverage, verifyQuote, NEWS_DESKS, WORLD_DESKS, OWN_DESK, isOwnSource } from './news/index.js';

// Pantry contracts — the recipe-desk store the tools write through, plus the
// pure shopping-list check that makes a recipe cookable-from-its-own-list.
export type {
  SkillLevel, RecipeIngredientInput, RecipeStepInput, RecipeVersionInput,
  RecipeInput, SeedSuggestion, RecipeCheckFinding, RecipeCheckResult, RecipeStore, RecipeSnapshot, RecipeMatch, OperatorAsk, RecipeDismissal,
} from './recipes/index.js';
export { findPhantomIngredients, checkRecipeShoppingList, applyDismissals, flagKey } from './recipes/index.js';

// Social Studio contracts — the surface-injected stores the Posts-floor tools
// (write_post, propose_hooks) write through, plus the shared char-limit map.
export type {
  SocialPostInput, SocialPostWritten, PostStore, ExistingPost,
  RecordingPlan, RecordingPiece, VideoPostInput, VideoPostVariant, OnScreenCaption, VideoPostWritten, VideoPostStore,
  VoiceoverInput, VoiceoverWritten, VoiceoverStore,
  PostImageInput, PostImageWritten, PostImageStore,
  HookOption, HookProposal, HookStore,
  WebSearchResult, WebSearchFn,
  PostMetric, PostMetricsReader, MarketplaceMonth, PostCommunity,
  Beat, BeatKind, BeatStore, PostBrief, BriefStore, PlanningDay,
  // The day plan the Posts floor and Ava share.
  DayPlanRow, NewDayPlanItem, DayPlanStore,
} from './social/index.js';
export { POST_HARD_LIMITS, REDDIT_TITLE_LIMIT, PLATFORM_TAG_POLICY, MODERATION_GUIDANCE, VIDEO_CAPTION_LIMITS, PLATFORM_IMAGE_SPECS, imageSizeFor, shortFormImageSize } from './social/index.js';

// Health profile-fill registry (the "Ava fills your profile" flow)
export {
  HEALTH_PROFILE_FIELDS,
  HEALTH_PROFILE_FIELD_IDS,
  humaniseSlug,
  summariseCookingTime,
  optionLabel,
} from './health/profile-fields.js';
export { summariseTrainingLog } from './health/session-summary.js';
export type { ProfileFieldDef, ProfileFieldOption, ProfileFieldControl, CookingTime } from './health/profile-fields.js';

// Personality
export type { Personality } from './config/personality.js';
export { DEFAULT_PERSONALITY, loadPersonality, savePersonality, resetPersonality, buildPersonalityPrefix } from './config/personality.js';

// Core types
export type {
  Message,
  MessageRole,
  SystemMessage,
  UserMessage,
  AssistantMessage,
  ToolMessage,
  ToolCall,
  ToolCallFunction,
  ContentPart,
  TextContentPart,
  ImageContentPart,
  ModelDefinition,
  TokenUsage,
  StreamChunk,
  StreamDelta,
  CompletionResponse,
} from './core/types.js';
export { getTextContent } from './core/types.js';
// Calendar days in the user's terms. Exported because the extension and IDE
// have the same bug in their own code — a day someone lives in should never be
// derived from toISOString, and there should be one implementation of that.
export { localYmd, todayLocal, addDaysLocal } from './core/dates.js';

// Provider types
export type {
  Provider,
  ProviderConfig,
  ChatCompletionRequest,
  ToolSchema,
  FunctionSchema,
} from './providers/types.js';
export { BaseProvider } from './providers/base-provider.js';
export { ProviderRegistry } from './providers/provider-registry.js';
export { GenericProvider, listOpenAICompatibleModels } from './providers/generic/index.js';
export {
  probeLocalServer, readLocalServerInfo, saveLocalServerInfo, setLocalModelContext,
  localModelDefinitions, localModelDefinition, localModelName, localModelsFile, serverRoot, LOCAL_DEFAULT_CONTEXT,
} from './providers/local/index.js';
export type { LocalModelInfo, LocalServerInfo, LocalServerKind } from './providers/local/index.js';
export { createLocalProvider } from './providers/local/provider.js';
export { readLocalServers, saveLocalServers, localServersFile, normaliseBaseUrl, localServerKeyAccount, LEGACY_LOCAL_KEY_ACCOUNT, findLocalServers, refreshLocalServers, lmStudioRunning, lmStudioServerOff, lmStudioOffAt, LOCAL_SERVER_PORTS, LocalServersProvider, testLocalModel, type LocalServerEntry, type LocalServerConnection, type FoundServer, type LocalModelTest } from './providers/local/servers.js';
export { LmStudioProvider } from './providers/local/lmstudio.js';
export { OllamaProvider, chooseOllamaWindow, estimateRequestTokens, toOllamaMessages, OLLAMA_WINDOW_STEPS } from './providers/local/ollama.js';
export type { GenericProviderConfig } from './providers/generic/index.js';
export { ProviderHealthTracker } from './providers/health-tracker.js';
export type { ProviderHealthSnapshot } from './providers/health-tracker.js';
export { ResilientProvider } from './providers/resilient-provider.js';
export type { FallbackEntry, ResilientProviderOptions } from './providers/resilient-provider.js';

// Shared request-shaping — the single source of truth for upstream model-id
// translation, message massaging, and per-provider param quirks. Imported by
// BOTH the platform routes (packages/web) and the BYOK providers below, so the
// two paths can't drift (the cause of the Aurora ghost-id + reasoning_content
// bugs). Transport-free: callers supply their own fetch/auth.
export {
  MODEL_API_NAMES,
  VISION_REROUTE,
  resolveApiModel,
  messagesHaveImages,
  stripReasoningContent,
  reorderSystemForQwen,
  shapeMessages,
  isZhipuFlashModel,
  shapeParams,
  shapeOpenAICompatBody,
} from './providers/request-shaping/index.js';
export type { ShapeableParams, ShapeOpenAICompatInput } from './providers/request-shaping/index.js';

// Tools
export { ToolRegistry } from './tools/tool-registry.js';
export { killBackgroundProcesses } from './tools/bash.js';
export { BrowserTool } from './tools/browser.js';
export { SecretRequestTool } from './tools/secret-request.js';
export { EnvWriteTool, pickEnvFile, isGitignored, upsertEnvLine } from './tools/env-write.js';
// Both surfaces format the plan-approval result with this, so they cannot drift.
export { formatPlanDecision } from './tools/present-plan.js';
// Brainstorm sessions — local only, never in the repo.
export { BrainstormStore, projectHash, normaliseKind, setPlan, tickSteps, addChange, setExperience, summarise as summariseBrainstorm } from './brainstorm/brainstorm-store.js';
export { BRAINSTORM_KINDS } from './brainstorm/types.js';
export type { BrainstormSession, BrainstormIdea, BrainstormKind, BrainstormSessionSummary, BrainstormPlan, BrainstormStep, BrainstormChange, BrainstormExperience, ExperiencePrinciple } from './brainstorm/types.js';
export type { PlanDecision } from './tools/present-plan.js';

// Memory
export { MemoryManager } from './memory/memory-manager.js';
export { EmbeddingService, createEmbeddingServiceFromConfig } from './memory/embedding-service.js';
export type {
  MemoryEntry,
  MemoryCategory,
  MemoryLayer,
  MemoryStore,
  MemorySaveOptions,
  MemoryRecallOptions,
  MemoryRecallResult,
  MemoryStoreSummary,
  MemoryConsolidationGroup,
  // v3 graph types
  MemoryNode,
  MemoryEdge,
  EdgeType,
  MemoryGraphStore,
  GraphRecallOptions,
  ScoredNode,
  ProceduralPattern,
  ProjectBrain,
  CaptureCandidate,
  CandidateScore,
  Contradiction,
  AvaMode as MemoryAvaMode,
} from './memory/types.js';
export { MEMORY_CATEGORIES, MEMORY_LAYERS, LAYER_CATEGORY_MAP, inferLayer, createEmptyStore, createEmptyGraphStore, EDGE_TYPES, CONFIDENCE_INITIAL } from './memory/types.js';
export { TfIdfIndex, tokenize, cosineSimilarity } from './memory/tfidf.js';
// v3 graph engine + subsystems
export { MemoryGraph } from './memory/graph-engine.js';
export { ProceduralObserver } from './memory/procedural.js';
export { AmbientCaptureManager, heuristicScore, buildScoringPrompt, parseScoringResponse } from './memory/ambient-capture.js';
export { synthesiseProjectBrain, loadProjectBrain, saveProjectBrain } from './memory/project-brain.js';
export { needsMigration, migrateV2ToV3 } from './memory/migration-v3.js';

// Data portability — encrypted local backup + transfer bundle (the foundation
// of "we never store your data": one sealed bundle, delivered as a file or a
// device-to-device transfer).
export {
  seal, open, isSealedEnvelope,
  gatherBundle, restoreBundle, exportEncryptedBackup, importEncryptedBackup,
  USER_DATA_PATHS, ACCOUNT_DATA_PATHS, GLOBAL_DATA_PATHS, BUNDLE_VERSION,
  exportDataType, importDataType, isCoreDataType, NotImportableError, CORE_DATA_TYPES,
  type SealedEnvelope, type DataBundle, type RestoreResult,
  type CoreDataType, type ExportedFile, type DataRoots,
} from './portability/index.js';

export {
  resetCategories, categoryPaths, allKnownDataPaths, scanCategories, executeReset,
  formatBytes, PROVIDER_SECRETS, DAY_ONE_STATE_KEYS,
  type ResetCategory, type ResetSeverity, type CategorySize, type ResetReport, type ResetHost,
} from './portability/index.js';

export { exportTrainingData, toJsonlSft, toJsonlWithReasoning } from './memory/training-export.js';
export type { TrainingExample } from './memory/training-export.js';
export { MODE_CATEGORY_WEIGHTS } from './memory/mode-recall.js';
export { detectPatterns, trackAndLearn, PatternAccumulatorManager } from './memory/patterns.js';
export type { DetectedPattern, PatternState } from './memory/patterns.js';
export { generateInsights, analyseAndSave } from './memory/insights.js';
export type { MemoryInsight } from './memory/insights.js';
export { runConsolidation } from './memory/consolidation.js';
export type { ConsolidationReport } from './memory/consolidation.js';
export { loadStore as loadSelfImprovementStore, saveStore as saveSelfImprovementStore, addLearning, getRelevantLearnings, buildSelfImprovementPrompt } from './memory/self-improvement.js';
export { recordFeedback, type FeedbackEntry } from './memory/feedback.js';
export type { SelfImprovement, SelfImprovementStore } from './memory/self-improvement.js';

// Tasks
export { TaskManager, TaskStoreUnreadableError, migrateGlobalTasksToSubfolder, reminderFireTimeMs } from './tasks/task-manager.js';
export type { TaskCreateOptions, TaskUpdateOptions } from './tasks/task-manager.js';
export { runTaskOp, taskManagerFor } from './tasks/task-ops.js';
export { openTasksContext } from './tasks/context.js';
export type { ScreenTaskInput } from './tasks/task-ops.js';
export type {
  TaskEntry,
  TaskStore,
  TaskStatus,
  TaskPriority,
  TaskCategory,
  TaskRecurrence,
  TaskSource,
  TaskSubtask,
  TaskReminderLead,
  TaskContext,
  TaskListOptions,
} from './tasks/types.js';
export { TASK_PRIORITIES, TASK_CATEGORIES, createEmptyTaskStore } from './tasks/types.js';

// Journal
export { JournalManager } from './journal/journal-manager.js';
export type {
  NewEntryInput,
  EntryPatch,
  SearchFilters,
  SearchHit,
} from './journal/journal-manager.js';
export type {
  JournalEntry,
  JournalDay,
  JournalMonthEntry,
  JournalDaySummary,
  JournalKind,
  JournalMood,
  JournalAuthor,
} from './journal/types.js';
export {
  createEmptyJournalDay,
  migrateDay,
  newEntryId,
  kindById,
  BUILTIN_KINDS,
  DEFAULT_USER_KIND,
  DEFAULT_AVA_KIND,
} from './journal/types.js';

// Briefing
export { BriefingEngine } from './briefing/index.js';
export type { Briefing, BriefingData, BriefingState, TimeOfDay } from './briefing/index.js';

// Events
export { EventDetector } from './events/index.js';
export type { AvaEvent, AvaEventHandler, AvaEventType, EventDetectorState } from './events/index.js';
export { TickEngine } from './awareness/tick-engine.js';
export type { TickContext, TickEvent, TickResult } from './awareness/tick-engine.js';

// Workflows
export { WorkflowManager } from './workflows/index.js';
export type { WorkflowPlan, Workflow, WorkflowStep, WorkflowEvent, WorkflowEventHandler } from './workflows/index.js';

// Checkpoint
export { CheckpointManager } from './checkpoint/checkpoint-manager.js';

// Indexer
export { ProjectIndexer } from './indexer/project-indexer.js';
export type { ProjectIndex, FrameworkInfo, LanguageStats, DirectoryNode, TestInfo } from './indexer/project-indexer.js';
export { SymbolIndexer } from './indexer/symbol-indexer.js';
export type { SymbolIndex, SymbolEntry, SymbolKind, SymbolReference } from './indexer/symbol-indexer.js';
export type {
  Tool,
  ToolResult,
  ToolExecutionContext,
  ToolConfirmationHandler,
  ToolConfirmationDecision,
  ToolRiskLevel,
  PermissionMode,
  ToolCategory,
  CategoryPermission,
  AuditApprovalMethod,
  AuditLogEntry,
  AuditCallback,
} from './tools/types.js';
export { TOOL_CATEGORY_MAP, PRESET_CATEGORY_DEFAULTS } from './tools/tool-registry.js';
export { ALL_CATEGORIES, effectiveCategoryPermissions, normalizeCategoryPermissions, shownPermissionMode, withCategoryPermission } from './tools/permission-categories.js';

// Config
export { ConfigManager } from './config/config.js';
export type { AvaConfig, ProviderSettings } from './config/schema.js';
export { DEFAULT_CONFIG } from './config/schema.js';

// Project detection
export {
  detectProjectRoot,
  loadProjectInstructions,
  scaffoldProjectInstructions,
  getInstructionsPath,
  // Decisions folder — durable project-scoped context layer
  DECISIONS_DIR_NAME,
  getDecisionsRoot,
  hasDecisionsFolder,
  loadDecisionsContext,
  loadDecisionsState,
  scaffoldDecisionsFolder,
  // An accepted plan becomes an ADR in Decisions/records/ — the first thing
  // Ava writes into a folder she has only ever read.
  writePlanRecord,
  // …and read back, so a project's plans load with the project.
  listPlanRecords,
  readPlanRecord,
  type DecisionsState,
  type PlanRecordInput,
  type PlanRecordDecision,
  type PlanRecordSummary,
  // Machine-global decisions (standing rules for desktop automation)
  getGlobalDecisionsRoot,
  appendMachineRule,
  loadMachineRules,
} from './config/project.js';
// The Decisions folder as the DESIGNER reads it — overview, context, then
// palette / typography / voice and the assets log. One reader, two callers:
// the coding path re-injects it before UI edits; the Design Studio hands it to
// getDesignStudioPrefix so she designs for the project, not just the kit.
export { loadFreshDesignContext } from './agent/design-reinjection.js';

// Equipment — ONE vocabulary and ONE stored format (slugs; names are display
// only). Mirrors the catalogue's `equipment` table so the surfaces can match
// offline. Replaces the fuzzy name comparison that treated every "* machine"
// as every other one. See health/equipment.ts for the audit that produced it.
export {
  EQUIPMENT,
  EQUIPMENT_BY_SLUG,
  FULL_GYM_SLUGS,
  equipmentName,
  toEquipmentSlug,
  normaliseEquipment,
  ownedEquipmentSlugs,
  canPerformWithEquipment,
  missingEquipmentNames,
  missingEquipmentSlugs,
  missingKit,
  likeliest,
} from './health/equipment.js';
export type { EquipmentDef } from './health/equipment.js';

// How heavy, and in what steps — the difference between "add 2.5kg" being an
// instruction and being advice the person's kit cannot follow.
export {
  acceptsLoadDetail,
  isValidLoad,
  availableLoadsKg,
  nextLoadKg,
  maxLoadKg,
  canMakeLoadKg,
  describeLoad,
  describeLoads,
  loadDetailGaps,
  toWeekDay,
  toWeekDays,
  equipmentAvailableOn,
  summariseEquipment,
  coerceLoad,
  defaultLoadFor,
} from './health/equipment-load.js';
export type { EquipmentLoad, EquipmentLoads, WeekDay } from './health/equipment-load.js';
export { COST_TIERS, toCostTier, withinBudget, allowedCostTiers } from './health/cost.js';
export type { CostTier } from './health/cost.js';
export { RECIPE_SHELVES, isRecipeShelfSlug, recipeShelf, matchesShelf } from './health/recipe-shelves.js';
export type { RecipeShelf, RecipeShelfRule, RecipeShelfSlug, RecipeShelfFacts, RecipeSkillLevel } from './health/recipe-shelves.js';
export { EXERCISE_BODY_PARTS, EXERCISE_SHELVES, EXERCISE_GOAL_CHIPS, EXERCISE_WORKOUT_TYPES, MUSCLE_GROUP_REGION, fullBodyQuestion, NO_EQUIPMENT_KIT, isExerciseBodyPartSlug, isExerciseShelfSlug, exerciseShelf, bodyPartsOf, matchesExerciseShelf } from './health/exercise-shelves.js';
export type { ExerciseBodyPart, ExerciseBodyPartSlug, ExerciseShelf, ExerciseShelfRule, ExerciseShelfSlug, ExerciseShelfFacts, ExercisePrimaryMuscle } from './health/exercise-shelves.js';

// Per-project config (decisionsOptIn etc.)
export {
  loadProjectConfig,
  saveProjectConfig,
  getProjectConfigPath,
  type ProjectConfig,
  type DecisionsOptInStatus,
} from './config/project-config.js';

// History
export { HistoryManager } from './history/history-manager.js';
export type { ConversationRecord } from './history/storage.js';
export { recordMessageTimes } from './history/storage.js';
export { conversationFromRecord, isInternalPrimer } from './history/restore.js';
// Which room a conversation belongs to, derived from the scaffold tag its
// messages already carry. Exported so the surfaces can restore a thread into
// the room it came from rather than always into the main chat.
// The mode tags, in one place. A leaf: it imports nothing, so browser
// bundles and the IDE sidecar can read the same list the agent does
// instead of each keeping a copy that drifts.
export {
  MODE_TAGS, ALL_SCAFFOLD_TAGS, SCAFFOLD_ONLY_TAGS,
  tagForMode, modeForTaggedText, withNoteAfterTag,
} from './agent/mode-tags.js';
export type { ModeTag, AvaModeId } from './agent/mode-tags.js';
export { deriveConversationSurface } from './history/conversation-title.js';
export type { ConversationSurface } from './history/conversation-title.js';

// i18n
export { t, setLocale, setLocaleSync, loadLocaleStrings, getLocale, getSupportedLocales, getLanguageName, resolveLocale } from './i18n/index.js';
export type { SupportedLocale } from './i18n/types.js';
export { SUPPORTED_LOCALES, LANGUAGE_NAMES } from './i18n/types.js';

// Personas
// Which model describes images for a text-only coordinator. Exported
// because the IDE sidecar resolves its own, and used to do it with a
// hardcoded Qwen pair that ignored every other key the user held.
export { resolveVisionDescriber, resolveLocalVisionDescriber } from './agent/vision-bridge.js';

export { Conductor } from './personas/index.js';
export type {
  PersonaId,
  PersonaPhase,
  PersonaDefinition,
  PersonaState,
  ContextPool,
  ConductorEvent,
  ConductorEventHandler,
  ConductorConfig,
} from './personas/index.js';
export {
  SCOUT, ARCHITECT, VERIFIER, SEQUENCER, CHALLENGER, BUILDER,
  RESEARCHER, CONTENT_WRITER, QUIZ_MASTER, TUTOR,
  EXPLORER, IDEATOR, REFINER,
  WORK_PERSONAS, PLAN_PERSONAS, TEACH_PERSONAS, SECURITY_PERSONAS, BRAINSTORM_PERSONAS,
  MODE_PERSONAS,
} from './personas/index.js';

// Security
export { scanDependencies, scanSecrets, scanCodeVulns, runFullScan } from './security/index.js';
export type { DependencyVuln, SecretFinding, CodeVuln, ScanReport } from './security/index.js';

// Desktop automation — safety ontology + budget tracking are retained as
// shared primitives for the safety middleware layer we'll build on top of
// the sidecar's agent loop. The custom Conductor / Grounding / Executor
// layers were removed once desktop mode folded into the chat mode system.
export {
  classifyAction, decideApproval, isWhitelisted, IRREVERSIBLE_VERBS,
  BudgetTracker, estimateCost, DEFAULT_BUDGET,
  DESKTOP_SCOUT, DESKTOP_PLANNER, DESKTOP_ACTOR, DESKTOP_VERIFIER, DESKTOP_NARRATOR,
  DESKTOP_PERSONAS, DESKTOP_WAVE_ORDER, ESTIMATED_TOKENS_PER_STEP,
  DesktopLearnedSteps,
} from './desktop/index.js';
export type {
  RiskClass, PermissionLevel, ActionClassificationInput, ClassificationResult as SafetyClassificationResult, ApprovalDecision,
  BudgetConfig, BudgetSnapshot, BudgetBreachReason, StepTokens, CostEstimate,
  DesktopPersonaName, DesktopPersonaDefinition,
  GroundingSource, ConfidenceLevel, ScreenElement, ScreenState,
  ActionKind, ProposedAction, ExecutionResult,
  VerificationStatus, VerificationResult, UserUpdate,
  TrajectoryStep as DesktopTrajectoryStep, Trajectory,
} from './desktop/index.js';

// Desktop-automation host-side provider contracts.
// The Ava IDE (Tauri) fulfils these on ToolExecutionContext.sharedState —
// the desktop_* and browser_* tools consume them via duck-typed lookups.
export type {
  UIAElement, UIAProvider,
  InputProvider,
  BrowserSnapshotElement, BrowserSnapshot, BrowserProvider,
  AppLauncherProvider,
} from './tools/desktop-providers.js';

// Desktop-automation safety gate — hosts populate desktopApprovalHandler
// and (optionally) desktopBudget / desktopPermissionLevel on sharedState
// to drive per-action classification + approval + budget enforcement.
export type {
  DesktopApprovalHandler, DesktopSafetyState, GateOutcome,
} from './tools/desktop-safety-gate.js';

// Dataset (legacy — kept for compat, currently unused in hot path)
export { captureInteraction } from './dataset/capture.js';

// Dataset capture v2 — typed event bus + opt-in consumer.
// Surfaces install the consumer once at startup; the consumer's per-event
// gate (driven by ~/.ava/datasets/config.json) decides whether to write.
// Defaults are all-off — capture is fully inert until a user opts in.
export {
  installDatasetConsumer,
  drainPendingWrites,
  type ConsumerOptions,
} from './dataset/consumer.js';
export {
  loadDatasetConfig,
  saveDatasetConfig,
  configPathFor,
  invalidateConfigCache,
  DEFAULT_CONFIG as DEFAULT_DATASET_CONFIG,
  type DatasetConfig,
} from './dataset/config.js';
export { ALL_DATASETS, type DatasetName } from './dataset/routing.js';
export type { AvaMode } from './dataset/events.js';
// Creative Studio generation tracking — UI-originated generations + user actions
// (kept/retried/discarded/edited) run outside an agent trajectory, so these
// wrap a synthetic one. Surfaces call them from the host/sidecar.
export {
  trackUiGeneration,
  emitGenerationUserAction,
  type GenerationUserAction,
} from './dataset/generation-emit.js';

// Generation
export { GenerationManager } from './tools/generation-manager.js';
export type { GenerationJob, GenerationType, GenerationStatus, GenerationEventHandler } from './tools/generation-manager.js';

// Remote pairing protocol
export {
  channelName, HEARTBEAT_INTERVAL_MS, SESSION_TIMEOUT_MS,
  APPROVAL_FALLBACK_TIMEOUT_MS, RECONNECT_SHORT_MS,
  RemoteClient, makeMessage, dispatch,
} from './remote/index.js';
export type {
  DesktopCapability, SessionRegister, SessionHeartbeat, SessionEnd,
  PairRequest, PairGrant, PairDeny, PairTakeback,
  TrajStep, TrajIntent, ApprovalRequest, ApprovalResponse,
  KillMessage, NotifyMessage, RemoteMessage, RemoteMessageType,
  ChannelTransport, RemoteClientOptions, MessageHandlers,
} from './remote/index.js';

// Constants & Errors
export {
  APP_NAME,
  APP_DISPLAY_NAME,
  APP_VERSION,
  AVA_HOME,
  CONFIG_PATH,
  HISTORY_DIR,
  MEMORY_DIR,
  INDEX_DIR,
  MAX_TOOL_CALL_ITERATIONS,
  ITERATION_WARNING_THRESHOLD,
  DEFAULT_TEMPERATURE,
  DEFAULT_MAX_TOKENS,
} from './core/constants.js';
export { acquireLock, withLock } from './core/file-lock.js';
export { AvaError, ProviderError, RequestStuckError, StreamError, ToolExecutionError, ConfigError } from './core/errors.js';
export { logger, setLogLevel, setLogSink } from './core/logger.js';
export { describeCompressionReport } from './agent/compression-report.js';
export type { CompressionReport } from './agent/compression-report.js';
export type { LogLevel } from './core/logger.js';

// Library — Scientific Papers
export {
  fetchPaper,
  parseIdentifier,
  fetchPaperByArxivId,
  searchArxiv,
  arxivPdfUrl,
  searchOpenAlex,
  fetchPaperByOpenAlexId,
  fetchPaperByDoi,
  arxivCategoryToDiscipline,
  openalexFieldToDiscipline,
  inferDisciplineFromText,
  ALL_DISCIPLINES,
  DISCIPLINE_LABELS,
} from './papers/index.js';
export type {
  Paper,
  PaperAuthor,
  PaperSource,
  PaperDiscipline,
  PaperSearchQuery,
  PaperSearchResult,
  PaperSignal,
  ArxivSearchOptions,
  FetchPaperInput,
} from './papers/index.js';

// The video-post word budget, exported so the surfaces that PRICE or
// DESCRIBE a post compute it from the same numbers the tool enforces.
// web's generation-approval quotes a credit cost before the operator
// approves it, and a quote derived from its own copy of the sign-off
// length would under-bill the moment the tagline changed.
export {
  SLOWEST_WORDS_PER_SECOND,
  VOICED_OUTRO_SECONDS,
  AIR_SECONDS,
  maxWordsFor,
} from './tools/write-video-post.js';

// Direct Alibaba DashScope calls on the user's own Qwen key — voice, video (BYOK plan, 1 Nov 2026).
export { qwenTts, qwenImage, findDashscopeImageUrl, TTS_MODEL, buildWanRequest, wanSubmit, wanStatus, wanWait, wanSeed, wanResolution, wanRatio, WAN_VIDEO_MODEL, DASHSCOPE_BASE } from './creative/dashscope.js';
export type { TtsOptions, QwenImageOptions, WanRequestInput, WanStatus } from './creative/dashscope.js';
// Pictures, clips and voiceovers with the maker they chose, Qwen or MiniMax, on their own key (25 Dec 2026).
export { makeImage, makeVoice, startClip, finishClip, resolveMaker, readMakerChoices, saveMakerChoice, makerChoicesFile } from './creative/make-media.js';
export type { MadeWith, MakerKeys, ImageRequest, VoiceRequest, ClipRequest } from './creative/make-media.js';
export { pickMaker, makerOfModel, MEDIA_MAKERS, MEDIA_KINDS, MAKER_NAME, NO_MAKER_KEY, CLIP_SECONDS } from './creative/media-makers.js';
export type { MediaMaker, MediaKind, MakerChoices } from './creative/media-makers.js';
export { studioFailure, studioFailureText } from './creative/studio-failure.js';
// Keyless image work on the user's own machine — background removal, logo vectorising (BYOK plan, 1 Nov 2026).
export { removeWhiteBackground, vectorizeLogo, matteWhite, decodeImage, encodePng, bytesFromDataUrl } from './creative/image-local.js';
export { readFolders, createFolder, renameFolder, moveFolder, deleteFolder, addToFolder, removeFromFolder, setMemberPick, setFolderNote, findFolder, folderPath, missingFiles, foldersFile, MAX_FOLDER_NAME, MAX_FOLDER_DEPTH, MAX_FOLDER_NOTE } from './creative/library-folders.js';
export type { LibraryFolder, FolderMember, FolderResult, PackPlan, PlanItem } from './creative/library-folders.js';
export { proposePackPlan, agreePackPlan, editPlanItem, deletePackPlan, startPlanItem, fileLinkedWork, MAX_PLAN_ITEMS } from './creative/library-folders.js';
export { planStatuses, planProgressLine } from './creative/pack-plan-status.js';
export type { PlanItemState } from './creative/pack-plan-status.js';
export { uploadToLibrary, UPLOAD_KINDS } from './creative/library-upload.js';
export { exportFolder, previewFolderExport, safeName } from './creative/folder-export.js';
export { STORE_PROFILES, STORE_TRADEMARK_NOTICE } from './creative/store-profiles.js';
export { copyWorkToProject, projectAssetDir, detectEngine } from './creative/project-copy.js';
export { healthRoomPlanDirective } from './health/room-directives.js';
export type { PlanReview } from './tools/health-plan-create.js';
export type { WizardPlanType } from './health/room-directives.js';
// Renamed at the root: `checkExercise` is already the exercise LIBRARY's
// checker (./exercises), which the website uses. An explicit export silently
// wins over `export *`, so 0.2.180 shipped the plan-safety one in its place.
export { checkRecipe as checkRecipeSafety, checkExercise as checkExerciseSafety, checkPlanItems, fetchSafetyFacts, loadSafetyProfile, screenPlanDays, hasHardRules, safetyProfileFrom, sameAllergen, refersToSame, DIET_FLAGS } from './health/safety.js';
export { HealthPlanCreateTool } from './tools/health-plan-create.js';
export { HealthPlanUpdateTool } from './tools/health-plan-update.js';
export { tasteLines, withoutHated, recipesForPlanner } from './health/taste.js';
export type { TasteProfile } from './health/taste.js';
export { checkSessionBookends, bookendGaps } from './health/session-bookends.js';
export type { BookendCheck } from './health/session-bookends.js';
export type { SafetyProfile, SafetyResult, SafetyVerdict, RecipeFacts, ExerciseFacts, SafetyFacts, PlanSafetyReport, PlanScreen } from './health/safety.js';
export type { ProjectEngine, ProjectCopyResult, WorkToCopy } from './creative/project-copy.js';
export type { StoreId, StoreProfile } from './creative/store-profiles.js';
export type { ExportResult, ExportPlanSummary, ExportWarning, ExportProgress } from './creative/folder-export.js';
export type { UploadOutcome } from './creative/library-upload.js';
export { readMaking, makingFile } from './tools/making-record.js';
export { readModelHistory, restoreModelStep } from './tools/blender/model-history.js';
export type { ModelStep } from './tools/blender/model-history.js';
export { checkOutsideChanges, OUTSIDE_STEP_LABEL } from './tools/blender/outside-changes.js';
export type { OutsideCheck, OutsideChange } from './tools/blender/outside-changes.js';
export { readModelOptions, pickModelOption } from './tools/blender/options.js';
export type { ModelOption, ModelOptions } from './tools/blender/options.js';
export { addModelReference, MODEL_ART_TYPES } from './tools/blender/references.js';
export { readFoundPictures, removeFoundPicture, findPictures, FOUND_DIR, MAX_FOUND } from './tools/blender/found-pictures.js';
export type { FoundPicture } from './tools/blender/found-pictures.js';
export { readClipBriefs, agreeClipBrief, saveClipBriefEdits, CLIP_FIELDS, clipCardFields } from './tools/blender/clip-briefs.js';
export type { ClipBrief, ClipBriefFields } from './tools/blender/clip-briefs.js';
export { UnsavedInBlenderError } from './tools/blender/live-file.js';
export { touchLibraryEntry } from './tools/blender/build-model.js';
export { refreshLibraryClips, readGlbClips, clipsLine, type LibraryClip } from './creative/library-clips.js';
export { readLibraryIndex, updateLibraryIndex, removeLibraryEntries, renameLibraryEntry, libraryIndexOp, type LibraryEntry } from './creative/library-index.js';
export type { MakingEvent } from './tools/making-record.js';
export type { RawImage } from './creative/image-local.js';
// Web search on a key the caller supplies — the user's own Brave key, or the server's (BYOK plan, 1 Nov 2026).
export { braveSearch } from './search/brave.js';
// Test a key before saving it — onboarding + Settings (BYOK plan, 1 Nov 2026).
export { testProviderKey } from './providers/key-test.js';
export type { KeyTestResult } from './providers/key-test.js';
export type { BraveResult } from './search/brave.js';
export { resolveWebSearch, duckDuckGoSearch } from './tools/web-search.js';
// Bring account-era data (~/.ava/users/<id>) home into ~/.ava — copy-only, nothing lost (BYOK plan, 1 Nov 2026).
export { mergeAccountFolders, pickActiveAccount, ACCOUNT_MERGE_MARKER } from './config/account-merge.js';
export type { AccountMergeReport } from './config/account-merge.js';

// Design Studio 3D — the surfaces open models in Blender and list them in the Library.
export { findBlender, setBlenderPath, blenderStatus, blenderMissingMessage, BLENDER_DOWNLOAD_URL } from './tools/blender/find-blender.js';
export { blenderFor, olderBlenderWarning } from './tools/blender/blender-for-file.js';
export type { BlenderInstall } from './tools/blender/find-blender.js';
export { modelsDir, modelSlug } from './tools/blender/paths.js';
export { readModelBrief, agreeModelBrief, saveModelBriefEdits, listModels, formatModelBrief, BRIEF_FIELDS, briefFieldsFor, MODEL_KINDS, PROP_FIELDS, CHARACTER_FIELDS, parseMeasures, measuresReport } from './tools/blender/model-brief.js';
export type { ModelBrief, ModelBriefFields, ModelSummary, ModelKind } from './tools/blender/model-brief.js';

// Design Studio 2D — GIMP (Headless).
export { missingAppLine } from './creative/room-app-line.js';
export { findGimp, setGimpPath, gimpStatus, gimpMissingMessage, findSandboxedGimp, GIMP_DOWNLOAD_URL } from './tools/gimp/find-gimp.js';
export type { GimpInstall } from './tools/gimp/find-gimp.js';
export { deleteDesignWork } from './tools/blender/paths.js';
export { profileModelRows, profileFleetRows, type ProfileModelRow, type ProfileFleetRow } from './providers/profile-rows.js';
export { modelProfilesFile, listModelProfiles, saveModelProfile, deleteModelProfile, setActiveModelProfile, activeModelProfile, applyModelProfile, effectiveTemperature, effectiveMaxTokens, THINKING_FLOOR, type ModelProfile, type ModelSetting } from './config/model-profiles.js';
export { brandKitsFile, brandKitsForApps, importBrandKits, saveBrandKit, deleteBrandKit, setActiveBrandKit, setBrandLogoFromFile, linkBrandKit, unlinkBrandKit, kitForProject, brandKitSummary, type BrandKitRecord } from './brand/brand-kits.js';
export { contrastRatio, agreeBrandKit, setBrandPiece, kitLibraryChoices, isLibraryFile, addPieceFromLibrary, addPieceUpload, removePieceFile } from './brand/brand-kits.js';
export { toolRequestInWords } from './tools/tool-request-words.js';
export { fontChoices, installFontTheyChose } from './tools/design-fonts.js';
export { readImageHistory, restoreImageStep, chooseImageMain, keepImageVersion, deleteImageVersion, readImageBrief, agreeImageBrief, saveImageBriefEdits, imageBriefFields, listImageWork, pickImageOption, addImageReference, readImageFinals, removeImageFinal, IMAGE_BRIEF_FIELDS } from './tools/gimp/build-image.js';
export type { ImageBrief, ImageWorkSummary, ImageOption, ImageOptions } from './tools/gimp/build-image.js';
export { imagesDir } from './tools/blender/paths.js';

// MCP: Ava as a client of other programs' tools (Blender live, then Unreal) — local servers only.
export { McpConnection, isLocalUrl, mcpToolsForAva, avaToolName } from './mcp/index.js';
export type { McpServerConfig, McpTransportConfig, McpToolInfo, McpCallResult, McpToolOptions } from './mcp/index.js';
export {
  checkServerUrl, isUnauthorized, McpServers, syncMcpTools, mcpConfigPath, projectMcpPath, readMcpFile, updateMcpFile,
  readProjectServers, readEntry, fingerprint, describeEntry, secretsUsed, cleanServerId, isWebEntry,
  setMcpKeychain, hasMcpKeychain, getMcpSecret, setMcpSecret, mcpSecretNames, getMcpAuth, setMcpAuth,
  isUserMcpTool, mcpToolInMode, mcpToolAlwaysAllowed, mcpToolNeedsAsking, USER_MCP_PREFIX,
  UnrealCatalog, isUnrealServer, isUnrealCaptureTool, unrealInnerTool, unrealAllowKey, UNREAL_SERVER_NAME, UNREAL_DEFAULT_URL, UNREAL_CALL_TOOL,
  ensureUnrealServer, settleUnrealServer, unrealPanelPrompt, unrealVersionOk, UNREAL_MIN_VERSION,
  findHandoffChat, handoffSummary, handoffPromptSection, unrealProjectDir, HANDOFF_MAX_AGE_MS, HANDOFF_TIMEOUT_MS,
  setUnrealProgramSource, unrealProgramState, installUnrealProgram, downloadNodeRuntime, unrealProgramPaths, UNREAL_NODE_VERSION,
  mcpPage, splitCommandLine, MCP_HEAVY_TOOLS, riskNotes,
  setMcpBrowserOpener, hasMcpBrowserOpener, checkSignInUrl, addressZone, setMcpSignInPort, mcpAuthKey, isSignedIn, forgetSignIn,
  fencedFetch, MCP_SUGGESTIONS, suggestedScopes, searchMcpRegistry, scanMcpImports, redactSecrets,
} from './mcp/index.js';
export type { McpServerState, McpServerStatus, McpToolStatus, McpScope, McpFile, McpServerEntry, McpProjectAnswers, McpKeychain, UnrealServerInPanel, HandoffChat, PanelHandoff, UnrealProgramSource, UnrealProgramState } from './mcp/index.js';
export type { McpDraft, McpPageState, McpPageServer, McpCheck, McpRiskCode, McpRiskNote, McpBrowserOpener, McpSignInWords } from './mcp/index.js';
// Blender Live: Ava in the person's open Blender through Blender Lab's official MCP server.
export { BlenderLive, findUv, installedServer, addonListening, blenderMcpRoot, versionAtLeast, blenderLiveWanted, setBlenderLiveWanted, BLENDER_LIVE_MIN, BLENDER_MCP_PORT } from './tools/blender/live.js';
export type { LiveState, LiveStatus } from './tools/blender/live.js';
export { blenderLiveTools, blenderLiveOwnTools, liveModelNow, syncBlenderLiveTools, isBlenderLiveTool } from './tools/blender/live-tools.js';
export { DesignLiveSetupTool, DesignLiveSetupCheckTool, latestServerRelease, blenderInstalls } from './tools/blender/live-setup.js';
export { brainstormPage, brainstormRoomContext, setBrainstormPageStore } from './brainstorm/page.js';
export type { BrainstormPageState, BrainstormPageDetail } from './brainstorm/page.js';
export { assignedPlansContext, setWorkPlansStore } from './brainstorm/work-plans.js';
// Usage ledger — every paid call, one line each, in ~/.ava/usage (the Usage
// timeline, 21 Nov 2026). Off until a program calls configureUsageLedger.
export {
  configureUsageLedger, usageLedgerEnabled, usageDir, recordUsage, readUsage,
  usageMonths, withUsageScope, currentUsageScope, localIso, importLegacyUsage,
} from './usage/ledger.js';
export * from './usage/view.js';
