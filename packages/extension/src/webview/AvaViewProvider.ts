import * as vscode from 'vscode';
import * as crypto from 'node:crypto';
import { join, extname, relative, basename } from 'node:path';
import { readFile } from 'node:fs/promises';
import {
  Agent,
  resolveVisionDescriber,
  Conversation,
  ToolRegistry,
  ProviderRegistry,
  LocalServersProvider, readLocalServerInfo, probeLocalServer, saveLocalServerInfo,
  HistoryManager,
  TaskManager,
  migrateGlobalTasksToSubfolder,
  JournalManager,
  ProviderHealthTracker,
  ResilientProvider,
  AVA_HOME,
  mergeAccountFolders,
  getChatModePrefix,
  getTeachModePrefix,
  getSecurityModePrefix,
  getPlanModePrefix,
  getBrainstormModePrefix,
  brainstormRoomContext,
  getWriteModePrefix,
  getWorkModePrefix,
  getWorkTalkPrefix,
  assignedPlansContext,
  getHealthRoomPrefix,
  withNoteAfterTag,
  getDesignStudioPrefix,
  missingAppLine,
  kitForProject,
  brandKitSummary,
  type DesignRoom,
  loadFreshDesignContext,
  healthProfileSummary,
  healthPlansSummary,
  coerceLoad,
  killBackgroundProcesses,
  detectProjectRoot,
  loadProjectInstructions,
  loadDecisionsState,
  setLocaleSync,
  resolveLocale,
  getLanguageName,
  Conductor,
  AutoCoordinator,
  MemorySession,
  AvaMemory,
  ensureOldMemoryImported,
  consolidateSession,
  BlenderLive,
  blenderLiveWanted,
  syncBlenderLiveTools,
  McpServers,
  syncMcpTools,
  setUnrealProgramSource,
  downloadNodeRuntime,
  isUserMcpTool,
  resolveMemoryModel,
  memoryV4Root,
  IntentClassifier,
  resolveCoordinatorModel,
  resolveMaestroCoordinator,
  resolveAuroraCoordinator,
  BriefingEngine,
  EventDetector,
  addLearning,
  recordFeedback,
  GenerationManager,
  haltIntent,
  createEmbeddingServiceFromConfig,
  HEALTH_PROFILE_FIELDS,
  humaniseSlug,
  summariseCookingTime,
  summariseTrainingLog,
  DESKTOP_TOOL_NAMES,
  LONGXIANG_ENABLED,
  AURORA_ENABLED,
  isRoutingMode,
  // Calendar days in the user's terms, not UTC's — core/src/core/dates.ts.
  todayLocal,
  localYmd,
  // One wording for an approved plan, shared with the IDE.
  formatPlanDecision,
  setLogSink,
  describeCompressionReport,
  openTasksContext,
  writePlanRecord,
  listPlanRecords,
  refreshLocalServers,
  readCustomFleets, findCustomFleet, isCustomFleetId, fleetKind, checkFleet, fleetsFile,
  type CustomFleet, type ListedModel,
} from '@ava/core';
import { projectsHomeFrom } from '@ava/core/projects/home';
import type { AgentEvent, ConductorEvent, Provider, ModelDefinition, ContentPart, PermissionMode, Message, AssistantMessage, ToolConfirmationDecision } from '@ava/core';
import type { RoutingMode } from '@ava/core';

/** Is this a fleet id rather than a raw model id?
 *
 *  The list itself now lives in core as ROUTING_MODES, with RoutingMode
 *  derived from it, so there is exactly one place a fleet can be added. This
 *  file used to keep its own copy — correct, as it happens — while the IDE
 *  sidecar kept a different one that never included 'longxiang'. Two hand-
 *  written lists, one of them wrong, and the right one is why it took a live
 *  test to find.
 *
 *  The Longxiang launch gate stays here: it is an extension-side release
 *  decision, not a fact about what a fleet is. A stale
 *  `activeModel: 'longxiang'` in settings must not route through the fleet
 *  path while the fleet is dark. */
function isFleetId(id: string | null | undefined): id is RoutingMode {
  if (!id) return false;
  // Each fleet's launch flag. Aurora was dark 6 Oct – 2 Nov 2026; Longxiang
  // still is — a stale `activeModel: 'longxiang'` must not route through the
  // fleet path.
  if (id === 'longxiang') return LONGXIANG_ENABLED;
  if (id === 'aurora') return AURORA_ENABLED;
  return isRoutingMode(id);
}
import {
  checkGradeable,
  buildGradeUserMessage,
  parseGradeResult,
  GRADE_SYSTEM_PROMPT,
  coachStep,
  type CoachRequest,
  type GradeRequest,
  type GradeResult,
} from '@ava/core/learning';
import { localeStringsFor } from './locale-strings.js';
import { enStrings as webviewEnStrings } from './locales/en.js';
import type { ExtToWebviewMessage, WebviewToExtMessage, AvaMode, PaletteTool } from './message-types.js';
import { buildPaletteDirective } from './palette-directives.js';
import { healthRoomPlanDirective, addPlatformDocs, withCategoryPermission } from '@ava/core';
import { ExtensionHealthPlanStore } from './health-plan-store-impl.js';
import { migrateHealthFromGlobalState, readProfile, writeProfile, emptyHealthProfile, listPlanIds, readPlan, readAllSessions } from './health-file-store.js';
import { readGeneralProfile, writeGeneralProfile, emptyGeneralProfile } from './general-file-store.js';
import { DashboardPanel } from './DashboardPanel.js';
import { SecretAccess } from '../secrets/secret-access.js';
import { localServerConnections, watchLocalServers, watchAvaFile } from '../local-servers.js';
import { DocumentViewerPanel } from './DocumentViewerPanel';
import { DocumentPreviewPanel } from './DocumentPreviewPanel.js';
import { getNonce } from '../utils/nonce.js';
import { markShared } from './onboarding-state.js';
import {
  logTo,
  readPermissionMode,
  deriveErrorInfo as deriveErrorInfoFn,
  formatToolSummary as formatToolSummaryFn,
  getLearningContext as getLearningContextFn,
} from './helpers.js';
import { StatusBar, type StatusBarState } from './status-bar.js';
import { buildCurrentSystemPrompt as buildCurrentSystemPromptFn } from './system-prompt-builder.js';
import { HistoryCoordinator, LEARNING_LOBBY, brainstormIdOf, roomThreadKey, type RoomSurface } from './history-coordinator.js';

// ── Profile-fill value helpers (health_profile_ask) ──────────────────────────
// Shared between buildProfileFieldPayload (read current) and applyProfileField
// (coerce + save). The field shape comes from the core HEALTH_PROFILE_FIELDS
// registry; these turn the card's answer into the stored value and back.
type ProfileFieldShape = { control: string; asArray?: boolean; unit?: string; options?: Array<{ value: string; labelKey?: string }> };

function getByPath(obj: any, path: string): unknown {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function setByPath(obj: any, path: string, value: unknown): void {
  const keys = path.split('.');
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (cur[keys[i]] == null || typeof cur[keys[i]] !== 'object') cur[keys[i]] = {};
    cur = cur[keys[i]];
  }
  cur[keys[keys.length - 1]] = value;
}
// The cooking-time grid arrives as { by_day: { '0'–'6': { breakfast, lunch,
// dinner } } } with tiers '15'|'30'|'60'|'60+' or null. Normalise: keep only
// valid day keys + tiers, and drop days where every meal is unset.
const COOK_TIERS = new Set(['15', '30', '60', '60+']);
function coerceCookingGrid(raw: unknown): { by_day: Record<string, { breakfast: string | null; lunch: string | null; dinner: string | null }> } {
  const out: Record<string, { breakfast: string | null; lunch: string | null; dinner: string | null }> = {};
  const byDay = (raw as any)?.by_day;
  if (byDay && typeof byDay === 'object') {
    for (const key of Object.keys(byDay)) {
      if (!/^[0-6]$/.test(key)) continue;
      const d = byDay[key] ?? {};
      const tier = (v: unknown) => (typeof v === 'string' && COOK_TIERS.has(v) ? v : null);
      const day = { breakfast: tier(d.breakfast), lunch: tier(d.lunch), dinner: tier(d.dinner) };
      if (day.breakfast || day.lunch || day.dinner) out[key] = day;
    }
  }
  return { by_day: out };
}
function coerceProfileFieldValue(def: ProfileFieldShape, raw: unknown): unknown {
  switch (def.control) {
    case 'number': {
      if (raw === '' || raw == null) return null;
      const n = Number(raw);
      return Number.isFinite(n) ? n : null;
    }
    case 'multiselect':
      return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
    case 'cooking_grid':
      return coerceCookingGrid(raw);
    // Without this the default branch below returns null for anything that is
    // not a string, so the whole answer would be dropped on save without a
    // word — the card would say saved and the profile would hold nothing.
    // coerceLoad is core's, shared with both cards, and returns null for a
    // range that cannot make a weight rather than repairing it into a guess.
    case 'load_range':
      return coerceLoad(raw);
    case 'text': {
      if (def.asArray) {
        const s = typeof raw === 'string' ? raw : Array.isArray(raw) ? raw.join('\n') : '';
        return s.split('\n').map((x) => x.trim()).filter(Boolean);
      }
      return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
    }
    case 'select':
    case 'date':
    default:
      return typeof raw === 'string' && raw ? raw : null;
  }
}
function describeProfileValue(def: ProfileFieldShape, value: unknown): string {
  if (value == null || (Array.isArray(value) && value.length === 0)) return 'none';
  if (def.control === 'cooking_grid') {
    const s = summariseCookingTime(value as any);
    return s ? s.replace(/^Cooking time[^:]*:\s*/, '').replace(/\.$/, '') : 'none';
  }
  if (Array.isArray(value)) return value.map((v) => humaniseSlug(String(v))).join(', ');
  if (def.control === 'number' && def.unit) return `${value} ${def.unit}`;
  if (def.control === 'select') return humaniseSlug(String(value));
  return String(value);
}

export class AvaViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'ava-supernova.chatView';
  private static readonly SILENT_TOOLS = new Set(['detect_language']);
  /** This window's session, for the auto-journal: messages and tool calls
   *  since the window opened. It read the month-wide usage counter until 21
   *  Nov 2026, so a journal said "worked for 30,000 minutes" — the minutes
   *  since the 1st. Usage itself lives in ~/.ava/usage now. */
  private readonly journalSession = { messages: 0, tool_calls: 0, session_start: new Date().toISOString() };

  private view?: vscode.WebviewView;
  private panel?: vscode.WebviewPanel;
  private agent?: Agent;
  /** Shared state object mirrored by the running Agent / AutoCoordinator /
   *  Conductor. Keeping a reference on the provider lets us flip per-turn
   *  flags (e.g. `conductorSynthesizedThisTurn` for the orchestration-gate
   *  dedupe) without re-threading the object through more signatures. */
  private sharedState?: Record<string, unknown>;
  private activeModelDef?: ModelDefinition;
  /** Which Design Studio room the operator is standing in when they message the
   *  Design Architect ('icon' | 'video' | 'voice'). Threaded from the dashboard
   *  send_message payload so getDesignStudioPrefix leads with the active room.
   *  Defaults to 'icon' (the Web/App lane). */
  private activeDesignRoom: DesignRoom = 'icon';
  /** What the room's right-hand panel is set to — so Ava designs from the dials
   *  the operator actually set, instead of guessing and overriding them. */
  private activeDesignPanel: string | undefined;
  private conversation?: Conversation;
  /** Second conversation thread — the focused "Ava Health & Fitness" room.
   *  Same Ava: shares memory, health profile, tools and model with the
   *  main chat, but keeps its OWN message history so health planning never
   *  lands in the main thread (and the health dataset collects clean). The
   *  main chat and this lane both live in the dashboard webview; outbound
   *  events are tagged via activeLane so each surface renders only its own. */
  private healthConversation?: Conversation;
  /** The focused Learning room's threads — ONE per course (keyed by course id,
   *  or '__lobby__' before a course exists). Each course keeps its own saved
   *  conversation, so switching the active course loads the right thread. Runs in
   *  Teach mode; keeps learning turns out of the main thread. */
  private learningConversations = new Map<string, Conversation>();
  /** Brainstorm room: one thread per brainstorm (the room sends its id as courseId — the room's thread key). */
  private brainstormConversations = new Map<string, Conversation>();
  /** The Design Studio room's thread — the Design Architect (Ava's design hat).
   *  Local-only, and shares Ava's global memory (never a walled-off chatbot). */
  private designConversation?: Conversation;
  /** Which surface the in-flight turn belongs to. Set at the top of
   *  handleUserMessage and read by postMessage to stamp outbound events so the
   *  right surface (main chat vs Ava room) renders them. One run pipeline (the
   *  isRunning guard) → no concurrency, so a scalar is safe. */
  private activeLane: 'main' | 'health' | 'learning' | 'design' | 'brainstorm' = 'main';
  /** Set when a turn emits an error event; drained into the conversation once
   *  the run's messages have been appended, so Ava can answer "what happened".
   *  See the 'error' case in the agent event handler. */
  private pendingTurnError: string | null = null;
  private toolRegistry?: ToolRegistry;
  private providerRegistry: ProviderRegistry;
  private healthTracker: ProviderHealthTracker;
  private historyManager!: HistoryManager;
  private isRunning = false;
  private runAbortController?: AbortController;
  private pendingConfirmations = new Map<string, { resolve: (result: ToolConfirmationDecision) => void; toolName: string; args?: Record<string, unknown> }>();
  // Pending secret-grant prompts. Keyed by grantId; resolves when the webview
  // posts secret_grant_response. Resolves with null on denial.
  private pendingGrants = new Map<string, { resolve: (granted: { id: string; label: string } | null) => void; label: string }>();
  // Audit log — in-memory, cleared on new session
  private auditLog: Array<{ timestamp: string; toolName: string; category: string; riskLevel: string; approvalMethod: string; status: string; argsSummary: string; fullArgs?: Record<string, unknown>; result?: string }> = [];
  private settingsListener?: vscode.Disposable;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly outputChannel: vscode.OutputChannel;
  private readonly statusBar: StatusBar;
  private history!: HistoryCoordinator;
  private projectRoot?: string;
  /**
   * The document the user last edited by hand in the workspace pane.
   *
   * Ava carries whatever she last read. Without this she keeps discussing a
   * version that no longer matches the screen and eventually overwrites a
   * paragraph the user just fixed — with the file correct the whole time,
   * which is why it reads as unreliability rather than as a bug.
   *
   * Cleared once she has been told, so the warning lands on the turn AFTER the
   * edit rather than on every turn for the rest of the session.
   */
  private openDocumentEdited?: string;
  /** The document currently open in the workspace pane, if any. */
  private openDocumentPath?: string;

  /**
   * What Ava is told about the open document, folded in ahead of the mode
   * prefix so every mode gets it.
   *
   * Two jobs, both about not making the user do work the app has already done.
   * "Tighten the second paragraph" must work without them pasting a path — the
   * pane knows what is open, so she should too. And when they have typed in it
   * she must be told, because she carries whatever she last read: otherwise she
   * keeps describing a version that no longer matches the screen, then
   * overwrites a paragraph they just fixed. The file is correct throughout,
   * which is exactly why it reads as unreliability rather than as a bug.
   *
   * The edited flag is one-shot — it belongs on the turn AFTER the edit, not on
   * every turn for the rest of the session.
   */
  private openDocumentContext(): string {
    if (!this.openDocumentPath) return '';
    const edited = this.openDocumentEdited === this.openDocumentPath;
    this.openDocumentEdited = undefined;
    const lines = [`[Open document] ${this.openDocumentPath}`];
    lines.push('This is what the user is looking at. When they say "this document", "the intro", or name a section, they mean this file — read it rather than asking which one.');
    if (edited) {
      lines.push('They have EDITED it since you last read it. Re-read before proposing changes, and say what moved rather than silently replacing their version.');
    }
    return lines.join('\n');
  }
  private projectInstructions?: string;
  private decisionsState?: import('@ava/core').DecisionsState;
  /**
   * Ava's working set of granted secrets — populated by user grants from the
   * vault, scoped to the current chat session, wiped on new_chat. Used by
   * tools (slice 2+) to fetch secret values by id without exposing the full
   * vault. Source of truth is VSCode SecretStorage; this is just the runtime
   * capability surface.
   */
  public readonly secretAccess = new SecretAccess();
  private taskManager?: TaskManager;
  private journalManager?: JournalManager;
  private generationManager?: import('@ava/core').GenerationManager;
  private conductor?: Conductor;
  private autoCoordinator?: AutoCoordinator | null;
  /**
   * Ava's memory (memory v4, ~/.ava/memory): one store of plain files, shared
   * with the IDE, the CLI and the hub. The old memory is only read once, by
   * the import.
   */
  private memorySessionReady: Promise<MemorySession | undefined> = Promise.resolve(undefined);
  /** Blender Live: following its changes (set once). */
  private blenderLiveFollowing = false;
  private mcpFollowing = false;
  /** The fleet's own low-cost model for the end-of-session tidy-up (memory v4). */
  private memoryModel: ReturnType<typeof resolveMemoryModel> = null;
  private intentClassifier?: IntentClassifier;
  private briefingEngine?: BriefingEngine;
  private eventDetector?: EventDetector;
  private tickInterval?: ReturnType<typeof setInterval>;
  private tickEngine?: import('@ava/core').TickEngine;
  private projectContextReady?: Promise<void>;
  private currentLocale = 'en';
  private panelStateCallback?: (isOpen: boolean) => void;
  /** Your name from the general profile (~/.ava/general.json) — kept on this machine; there are no accounts. */
  private getLocalUserName(): string | undefined {
    const n = readGeneralProfile(this.accountScopedDir)?.display_name;
    return n && n.trim() ? n.trim() : undefined;
  }
  private accountScopedDir: string = AVA_HOME; // scoped per account when connected

  /** globalState key holding the LAST account this machine signed into.
   *  Read once more, by bringAccountDataHome, to know which account folder
   *  the user was looking at. Nothing writes it any more. */
  private static readonly LAST_ACCOUNT_KEY = 'ava.lastAccountId';

  /**
   * Merge any account-era folder (~/.ava/users/<id>) into ~/.ava, once.
   * The account the extension last signed into is preferred; without that
   * pointer, core picks the folder with the most signs of use — the same one
   * a signed-out user was being shown. A leftover platform key is removed so
   * nothing can route back onto account-only paths.
   */
  private accountDataHomeRun?: Promise<void>;
  private bringAccountDataHome(): Promise<void> {
    if (!this.accountDataHomeRun) {
      this.accountDataHomeRun = (async () => {
        try {
          const report = await mergeAccountFolders(AVA_HOME, {
            preferredAccount: this.context.globalState.get<string>(AvaViewProvider.LAST_ACCOUNT_KEY),
            log: (line) => this.log(line),
          });
          if (report.merged) this.log(`Account data brought home: ${report.copied} copied, ${report.listsMerged} merged, ${report.keptAside.length} kept aside`);
        } catch (err) {
          this.log(`Account data merge failed (data left where it was): ${err instanceof Error ? err.message : String(err)}`);
        }
        try { await this.context.secrets.delete('ava-supernova.platformKey'); } catch { /* none stored */ }
      })();
    }
    return this.accountDataHomeRun;
  }

  /**
   * Public getter for the account-scoped data directory — used by DashboardPanel
   * and other companion panels to read/write user data from the correct location.
   *
   * When a platform account is connected: `AVA_HOME/users/<account-id>/`.
   * When no account is connected (BYOK or fresh install): `AVA_HOME`.
   *
   * All data reads/writes that touch user memory, tasks, journal, learning,
   * history, personality, or config must go through this getter
   * rather than using AVA_HOME directly.
   */
  public getAccountScopedDir(): string {
    return this.accountScopedDir;
  }

  /** Local-conversation list used by the dashboard's History tab.
   *  Mirror of what `request_history` returns to the chat webview, but
   *  callable directly so DashboardPanel.loadConversations reads the
   *  same list. Conversations are saved to ~/.ava/ on every turn. */
  public async listLocalConversations(): Promise<unknown[]> {
    try {
      return await this.historyManager.listConversations(false);
    } catch {
      return [];
    }
  }

  /** Delete a conversation from local ~/.ava/ storage. Used by the
   *  Dashboard's History page so deletes survive a reload. Routes through
   *  the same history-coordinator the chat-panel uses, so active-
   *  conversation reset and chat_cleared signalling still fire. */
  public async deleteLocalConversation(conversationId: string): Promise<string[]> {
    await this.history.delete(conversationId);
    // A room still holding it would show it again, and save it back to disk on
    // its next message. Returns those rooms so the dashboard empties them too.
    const rooms = await this.history.forgetInRooms(conversationId);
    for (const key of rooms) {
      const [surface, id] = key.split(':') as [RoomSurface, string | undefined];
      this.setRoomConversation(surface, id, undefined);
    }
    return rooms;
  }
  private heartbeatInterval?: ReturnType<typeof setInterval>;
  private missedPongs = 0;

  /**
   * Idle-reflection timer.
   *
   * End-of-session reflection was only reachable through an explicit
   * transition — new chat, switching conversation, switching project. Closing
   * the editor reached NONE of them: dispose() never reflected, and
   * deactivate() is synchronous so a fire-and-forget LLM call would have died
   * with the extension host anyway.
   *
   * That is how most sessions actually end. An evening of work, editor closed,
   * nothing written to memory — and the per-turn capture cannot cover for it,
   * because its score is dominated by novelty and novelty collapses precisely
   * when you stay on one topic.
   *
   * So reflection no longer depends on a clean shutdown. It runs when the
   * session goes quiet.
   */
  private idleReflectTimer?: ReturnType<typeof setTimeout>;

  /**
   * User-turn count at the last reflection, PER CONVERSATION.
   *
   * Keyed by id rather than held as a single number on purpose: a bare counter
   * carries across a conversation switch, so opening a fresh chat after a long
   * session would compare 2 turns against the old session's 20 and skip
   * reflection entirely — the exact bug this guard exists to prevent, moved
   * somewhere harder to see.
   */
  private lastReflectedTurns = new Map<string, number>();

  /**
   * How long the session must be quiet before reflecting.
   *
   * Ten minutes, not one. reflectOnSession was deliberately kept off the hot
   * path so a session could not feed its own memories back into its own
   * context mid-flow. A short window would reintroduce exactly that. Ten
   * minutes means a resumed session is a genuinely new working period, where
   * recalling the earlier decisions is the point rather than a loop.
   */
  private static readonly IDLE_REFLECT_MS = 10 * 60_000;

  /** External webview callback — used by DashboardPanel in unified mode */
  private externalPostMessage?: (msg: ExtToWebviewMessage) => void;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly context: vscode.ExtensionContext,
  ) {
    this.providerRegistry = new ProviderRegistry();
    this.healthTracker = new ProviderHealthTracker();
    this.outputChannel = vscode.window.createOutputChannel('Ava Supernova');
    // Core's warnings and errors land here too (1 Dec 2026): they went to a
    // console nobody keeps, so a failed compression never said why.
    setLogSink((level, message) => this.log(`[core ${level}] ${message}`));
    this.statusBar = new StatusBar('ava-supernova.switchModel');

    // Detect project and load instructions (also creates historyManager)
    // Store the promise so initializeSession can await it before using managers
    this.projectContextReady = this.refreshProjectContext();

    // Re-detect project when workspace folders change (tracked for disposal)
    this.disposables.push(
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        this.onWorkspaceChanged();
      }),
    );

    // A local server added, changed or removed (Settings, or the IDE) takes
    // effect now, not at the next restart (plan 2026-12-08-local-models, part 6).
    this.disposables.push(watchLocalServers(() => {
      this.initializeSession().catch((err) => this.log(`Local servers change failed: ${err}`));
    }));
    // Your own fleets (plan 2026-12-09-custom-fleets): one built or changed in
    // Settings, or in the IDE, is in the list and running now.
    this.disposables.push(watchAvaFile(fleetsFile(), () => {
      this.initializeSession().catch((err) => this.log(`Fleets change failed: ${err}`));
    }));

    // Re-initialize when platform key is added or removed (dashboard connect/disconnect)
    this.disposables.push(
      this.context.secrets.onDidChange(async (e) => {
        try {
          // Refresh the model list when any provider key changes
          if (e.key.startsWith('ava-supernova.provider.')) {
            await this.initializeSession();
          }
        } catch (err) {
          this.log(`Secret change handler failed: ${err}`);
        }
      }),
    );
  }

  private async refreshProjectContext(): Promise<void> {
    const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || process.cwd();
    this.projectRoot = detectProjectRoot(cwd) ?? undefined;
    DashboardPanel.projectRoot = this.projectRoot;

    // Everything below is local only — user data never goes to the cloud.
    // Matches the IDE.
    //
    // No accounts (1 Nov 2026): data lives in ~/.ava. Anything left in an old
    // per-account folder (~/.ava/users/<id>) is merged up into it ONCE, before
    // the managers below read from it — copy-only, nothing lost, the account
    // the extension was showing wins a clash (core mergeAccountFolders).
    await this.bringAccountDataHome();
    this.accountScopedDir = AVA_HOME;

    // History is local only.
    // Account-scoped like memory/tasks/journal: transcripts live under the
    // scoped dir so they're isolated per account AND land where the scoped
    // export reads them. Signed out, accountScopedDir was resolved just above
    // to the last account's folder; signed in, the account block below
    // re-creates this scoped to users/<id>.
    this.historyManager = new HistoryManager(this.projectRoot, this.accountScopedDir);
    this.historyManager.init();
    this.history = new HistoryCoordinator({
      context: this.context,
      historyManager: this.historyManager,
      postMessage: (m) => this.postMessage(m),
      postToRooms: (m) => this.externalPostMessage?.(m),
      getConversation: () => this.conversation,
      setConversation: (c, surface) => {
        // A restored room thread replaces THAT room's conversation. Assigning
        // every restore to `this.conversation` put a health chat into the main
        // chat and left the room showing something else entirely.
        if (surface === 'health') { this.healthConversation = c; return; }
        if (surface === 'design') { this.designConversation = c; return; }
        if (surface === 'learning') { this.learningConversations.set(LEARNING_LOBBY, c); return; }
        // A Brainstorm room thread names its brainstorm in its first turn; back it goes to that one.
        if (surface === 'brainstorm') {
          const id = brainstormIdOf(c.getMessages());
          if (id) this.brainstormConversations.set(id, c);
          return;
        }
        this.conversation = c;
      },
      reflectOutgoing: () => this.reflectOutgoingSession(this.conversation),
      buildSystemPrompt: () => this.buildCurrentSystemPrompt(),
      // Refresh the context bar whenever a conversation is loaded /
      // restored. Without this the bar stays at "awaiting first turn"
      // on a chat with real content until the user sends another message.
      emitContextUsage: () => this.emitContextUsageFromCurrent(),
    });

    // Memory is local only — there is no cloud copy.
    this.memorySessionReady = this.openMemorySession();
    if (!this.blenderLiveFollowing) {
      this.blenderLiveFollowing = true;
      BlenderLive.current().onChange(() => { if (this.toolRegistry) syncBlenderLiveTools(this.toolRegistry); });
      void blenderLiveWanted().then((on) => { if (on) void BlenderLive.current().connect(); });
    }
    // His own MCP servers (~/.ava/mcp.json + this project's .mcp.json): their
    // tools follow every change — a server starting, stopping, or his answers.
    if (!this.mcpFollowing) {
      this.mcpFollowing = true;
      // Unreal's capture tools ask every time in VS Code, never "always" (his
      // call, 20 Nov 2026): the Marketplace's stance on screen capture.
      McpServers.current().setCaptureAlwaysAsks(true);
      McpServers.current().onChange(() => { if (this.toolRegistry) syncMcpTools(this.toolRegistry); });
      // Ava in Unreal's panel: her program ships in dist/unreal; Node comes from
      // nodejs.org when he sets it up (plan 2026-11-18-unreal, his decision 6).
      setUnrealProgramSource({
        programDir: join(__dirname, 'unreal'),
        dataDir: join(__dirname, 'data'),
        fontsDir: join(__dirname, 'fonts'),
        node: downloadNodeRuntime,
        downloadsNode: true,
      });
      void McpServers.current().start(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null)
        .catch((err) => this.log(`MCP servers failed to start: ${err instanceof Error ? err.message : err}`));
    }

    // Tasks are local only — there is no cloud copy.
    migrateGlobalTasksToSubfolder(AVA_HOME);
    this.bindTaskManager(new TaskManager({ globalDir: join(AVA_HOME, 'tasks'), projectRoot: this.projectRoot }));
    // Reminders fire host-side, independent of the panel being open.
    this.startReminderScheduler();

    // Journal is local only. Download/transfer is handled by the local export system.
    this.journalManager = new JournalManager({ globalDir: AVA_HOME, projectRoot: this.projectRoot });

    // Generation manager — persists across page navigation, tracks creative jobs
    this.generationManager = new GenerationManager();
    this.generationManager.load().catch(() => {});
    this.generationManager.onUpdate((jobs) => {
      const active = jobs.filter(j => j.status !== 'complete' && j.status !== 'failed');
      if (active.length > 0) {
        this.updateStatusBar('generating', `Generating ${active.length} asset${active.length !== 1 ? 's' : ''}...`);
      } else if (!this.runAbortController) {
        // And back DOWN again. There was no else here, so the first generation
        // of the session pinned "Generating 1 asset..." to the toolbar for good
        // — the bar reported the last time work STARTED, not whether any was
        // happening. Guarded on the turn: a run in flight owns the status bar,
        // and clearing it from here would blank its state mid-answer.
        this.updateStatusBar('ready');
      }
      // Running jobs PLUS anything that finished in the last 30 seconds.
      //
      // Sending only the active ones means a finished job simply vanishes from
      // the list, so a surface watching this can show "working" but never
      // "done" — and "done" is the whole reason someone who navigated away is
      // watching. The short tail lets the rail hold a result briefly, then
      // clear itself.
      const cutoff = Date.now() - 30_000;
      const visible = jobs.filter(j =>
        (j.status !== 'complete' && j.status !== 'failed')
        || (j.completedAt ? Date.parse(j.completedAt) > cutoff : false));
      this.postMessage({ type: 'generation_progress', jobs: visible } as any);
    });

    this.projectInstructions = this.projectRoot
      ? (await loadProjectInstructions(this.projectRoot)) ?? undefined
      : undefined;
    this.decisionsState = this.projectRoot
      ? await loadDecisionsState(this.projectRoot)
      : undefined;
  }

  private async onWorkspaceChanged(): Promise<void> {
    void McpServers.current().setProjectRoot(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null);
    // Cancel any in-progress agent run
    if (this.isRunning && this.runAbortController) {
      this.log('Workspace change: aborting current run');
      this.runAbortController.abort();
      killBackgroundProcesses();
    }

    // Reject pending tool confirmations so the agent loop unblocks
    for (const [id, pending] of this.pendingConfirmations) {
      pending.resolve(false);
      this.pendingConfirmations.delete(id);
    }

    // Clear session permissions and audit (new workspace = new trust boundary)
    this.toolRegistry?.resetSessionFirstTime();
    this.auditLog = [];

    // Save current conversation before switching
    if (this.conversation) {
      await this.historyManager.saveConversation(this.conversation);
      // Reflect the outgoing session into THIS project's memory before
      // refreshProjectContext rebuilds the agent for the new project.
      this.reflectOutgoingSession(this.conversation);
    }

    await this.refreshProjectContext();

    // Start fresh for the new project
    this.conversation = new Conversation();
    this.conversation.setSystemPrompt(await this.buildCurrentSystemPrompt());
    this.setLastConversationId(undefined);
    this.postMessage({ type: 'chat_cleared' });

    // Notify user of workspace switch
    const folderName = vscode.workspace.workspaceFolders?.[0]?.name ?? 'unknown';
    this.postMessage({
      type: 'system_message',
      content: `Workspace changed to ${folderName} — previous session ended`,
    } as ExtToWebviewMessage);

    // Re-initialize the agent with new project context
    await this.initializeSession();
    this.log(`Workspace changed — project root: ${this.projectRoot ?? 'none'}`);
  }

  private log(message: string): void {
    logTo(this.outputChannel, message);
  }

  /** Public log into the "Ava Supernova" output channel. Lets sibling
   *  components (e.g. DashboardPanel) write to the same visible channel
   *  instead of console.log, which only reaches the Extension Host log. */
  /**
   * The generation manager, for surfaces that run their own generations.
   *
   * The Design Studio lanes call the platform directly from DashboardPanel
   * rather than through core's generate_* tools, so they have no sharedState to
   * pick it up from. Without this they never register a job, and a clip
   * rendering in the background is invisible to every surface.
   */
  public getGenerationManager(): import('@ava/core').GenerationManager | undefined {
    return this.generationManager;
  }

  public logToChannel(message: string): void {
    logTo(this.outputChannel, message);
  }

  // ── Sidebar View ───────────────────────────────────────────────────────────

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken,
  ): void {
    this.view = webviewView;
    this.setupWebview(webviewView.webview);

    this.disposables.push(
      webviewView.onDidChangeVisibility(async () => {
        if (webviewView.visible) {
          this.startHeartbeat();
          await this.initializeSession();
        } else {
          this.stopHeartbeat();
        }
      }),
    );

    this.disposables.push(
      webviewView.onDidDispose(() => {
        this.stopHeartbeat();
        this.view = undefined;
      }),
    );

    this.startHeartbeat();

    this.ensureSettingsListener();
  }

  // ── Editor Panel ───────────────────────────────────────────────────────────

  onPanelStateChange(callback: (isOpen: boolean) => void): void {
    this.panelStateCallback = callback;
  }

  /** Set the shared TaskManager instance. */
  setTaskManager(manager: TaskManager): void {
    this.bindTaskManager(manager);
  }

  /** Stops watching the task files (set by bindTaskManager). */
  private stopTaskWatch?: () => void;

  /**
   * Use this manager, and refresh the chat's task sidebar whenever the task
   * files change on disk (30 Nov 2026) — Ava's own writes, the Tasks page, the
   * IDE, the CLI. The sidebar used to refresh only after its own clicks.
   */
  private bindTaskManager(manager: TaskManager): void {
    this.stopTaskWatch?.();
    this.taskManager = manager;
    this.stopTaskWatch = manager.watch(() => {
      void this.sendTodayTasks();
      void this.sendAllTasks();
    });
  }

  /** Set the shared JournalManager instance. */
  setJournalManager(manager: JournalManager): void {
    this.journalManager = manager;
  }

  /**
   * Set an external webview callback for the unified panel.
   * When set, postMessage also forwards chat messages through this callback
   * with type remapping (init → chat_init, platform_status → chat_platform_status).
   */
  setUnifiedWebview(callback: (msg: ExtToWebviewMessage) => void): void {
    this.externalPostMessage = callback;
  }

  /**
   * Handle a chat message from the unified dashboard panel.
   * Maps dashboard message types to the internal WebviewToExtMessage format.
   */
  /** A hint or a reason for one wrong pick on the lesson cards, on the model the user chose. */
  async coachStep(req: CoachRequest): Promise<string | null> {
    const def = this.activeModelDef;
    const resolved = def ? this.providerRegistry.resolveModel(`${def.provider}:${def.id}`) : null;
    return resolved ? coachStep(resolved.provider, resolved.model.id, req) : null;
  }

  /**
   * Grade ONE open lesson answer on the model the user CHOSE.
   *
   * It runs here, on the host, rather than through a dedicated platform
   * route, because this is the only place that knows both the selection and
   * the keys. That buys two things a server route could not:
   *
   *  - The dropdown is honoured. Someone who picked Qwen 3.8 Max is graded
   *    by it, not by whatever model we decided was cheap enough.
   *  - BYOK works on ANY provider. The route it replaces proxied Qwen keys
   *    only, so a learner on a DeepSeek or Mistral key could not be graded
   *    at all — the feature was account-holders-plus-Qwen.
   *
   * In fleet mode there is no single chosen model, so the fleet's lead seat
   * grades. That is the same model answering everything else in that mode.
   *
   * The prompt and the parser come from @ava/core, shared with the IDE's
   * sidecar, so a verdict means the same thing on both surfaces.
   */
  async gradeOpenAnswer(req: GradeRequest): Promise<
    | { ok: true; result: GradeResult }
    | { ok: false; error: string; reason?: 'no_rubric' | 'empty_answer' | 'unreadable' | 'no_model' }
  > {
    const gradeable = checkGradeable(req);
    if (!gradeable.ok) {
      // A missing rubric is a hole in the COURSE. It must never reach the
      // learner as a failed answer, and it costs nothing to say so here.
      return gradeable.reason === 'no_rubric'
        ? { ok: false, error: 'This step has no marking guide yet, so it cannot be graded.', reason: 'no_rubric' }
        : { ok: false, error: 'Write an answer first.', reason: 'empty_answer' };
    }

    const def = this.activeModelDef;
    const resolved = def ? this.providerRegistry.resolveModel(`${def.provider}:${def.id}`) : null;
    if (!resolved) {
      return { ok: false, error: 'No model is configured, so your answer cannot be graded yet. Pick a model or add a provider key in Settings.', reason: 'no_model' };
    }

    try {
      const response = await resolved.provider.createCompletion({
        model: resolved.model.id,
        messages: [
          { role: 'system', content: GRADE_SYSTEM_PROMPT },
          { role: 'user', content: buildGradeUserMessage(req) },
        ],
        // Low, not zero. Two learners comparing notes on the same step must
        // not get different verdicts; a dull phrasing is the cheaper price.
        temperature: 0.2,
        max_tokens: 700,
        // No reasoning pass. This is a bounded judgement against a rubric
        // that is already written down, and thinking tokens bill separately
        // without being capped by max_tokens.
        enable_thinking: false,
      });
      // The reply is a chat completion, so the text sits on the first
      // choice's message.
      const raw = response.choices?.[0]?.message?.content;
      const result = parseGradeResult(typeof raw === 'string' ? raw : '');
      if (!result) {
        // The grader did not answer. Say exactly that. Inventing a verdict
        // would either mark a learner down for our failure or hand out
        // mastery for one.
        return { ok: false, error: 'Grading did not come back in a readable form. Your answer is untouched.', reason: 'unreadable' };
      }
      return { ok: true, result };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Grading failed.' };
    }
  }

  async handleChatMessage(msg: Record<string, unknown>): Promise<void> {
    this.log(`handleChatMessage received: type=${msg.type}`);
    // Remap unified message types to internal chat types
    const type = msg.type as string;
    if (type === 'set_chat_mode' && typeof msg.mode === 'string') {
      // Stored in the shared vocabulary (core's ids — 'work', not 'code'), so
      // ~/.ava/settings.json reads the same from both apps.
      await this.context.globalState.update('ava.chatMode', msg.mode === 'code' ? 'work' : msg.mode);
      return;
    }
    let mapped: WebviewToExtMessage;
    switch (type) {
      case 'send_message': {
        // Validate attachments structure before passing through
        const rawAttachments = msg.attachments;
        const validAttachments = Array.isArray(rawAttachments)
          ? rawAttachments.filter((a: unknown) => a && typeof a === 'object' && typeof (a as Record<string, unknown>).data === 'string')
          : undefined;
        // Remember which Design Studio room the design-lane turn came from so the
        // Design Architect prefix reflects where the operator is standing.
        if (msg.designRoom === 'video' || msg.designRoom === 'voice' || msg.designRoom === 'icon' || msg.designRoom === 'image' || msg.designRoom === 'logo' || msg.designRoom === 'model' || msg.designRoom === 'gimp' || msg.designRoom === 'brandkit') {
          this.activeDesignRoom = msg.designRoom;
        }
        this.activeDesignPanel = typeof msg.designPanel === 'string' && msg.designPanel.trim() ? msg.designPanel.trim() : undefined;
        mapped = { type: 'send_message', text: msg.text as string, mode: (msg.mode ?? 'code') as AvaMode, attachments: validAttachments as any, surface: msg.surface as ('main' | 'health' | 'learning' | 'design' | 'brainstorm' | undefined), talk: msg.talk === true };
      }
        break;
      case 'tool_confirmation_response':
        mapped = { type: 'tool_confirmation_response', confirmationId: msg.confirmationId as string, approved: msg.approved as boolean, alwaysAllowCategory: msg.alwaysAllowCategory as boolean | undefined, planSelection: msg.planSelection as string | undefined, userResponse: msg.userResponse as string | undefined };
        break;
      case 'secret_grant_response':
        // Resolve the pending grant Promise and place the value into Ava's
        // working set. Routed directly here (no need to round-trip through
        // the inner switch).
        await this.handleSecretGrantResponse(
          msg.grantId as string,
          (msg.secretId as string) ?? '',
          msg.alwaysForProject as boolean | undefined,
        );
        return;
      case 'grant_secret':
        // The operator typed @secret:<label> in the composer, and the webview
        // substituted the opaque {{secret:<id>}} handle in its place. Typing
        // the reference IS the grant, so promote the entry into Ava's working
        // set now — otherwise the handle would reach a tool with nothing to
        // resolve it. The raw value never leaves the host.
        await this.grantSecretById((msg.secretId as string) ?? '');
        return;
      case 'switch_model':
        mapped = { type: 'switch_model', modelId: msg.modelId as string };
        break;
      case 'refresh_local_models':
        mapped = { type: 'refresh_local_models' };
        break;
      case 'clear_chat':
        mapped = { type: 'clear_chat', surface: msg.surface as ('main' | 'health' | 'learning' | 'design' | 'brainstorm' | undefined), courseId: msg.courseId as string | undefined };
        break;
      case 'restore_room':
        mapped = { type: 'restore_room', surface: msg.surface as RoomSurface, courseId: msg.courseId as string | undefined };
        break;
      case 'cancel':
        mapped = { type: 'cancel' };
        break;
      case 'interrupt':
        mapped = { type: 'interrupt' };
        break;
      case 'request_history':
        mapped = { type: 'request_history' };
        break;
      case 'load_chat_conversation':
        mapped = { type: 'load_conversation', conversationId: msg.conversationId as string };
        break;
      case 'delete_chat_conversation':
        mapped = { type: 'delete_conversation', conversationId: msg.conversationId as string };
        break;
      case 'search_history':
        mapped = { type: 'search_history', query: msg.query as string };
        break;
      case 'rename_conversation':
        mapped = { type: 'rename_conversation', conversationId: msg.conversationId as string, newTitle: msg.newTitle as string };
        break;
      case 'pin_conversation':
        mapped = { type: 'pin_conversation', conversationId: msg.conversationId as string, pinned: msg.pinned as boolean };
        break;
      case 'export_conversation':
        mapped = { type: 'export_conversation', conversationId: msg.conversationId as string, format: msg.format as 'markdown' | 'json' };
        break;
      case 'new_chat':
        mapped = { type: 'new_chat' };
        break;
      case 'compress_context':
        mapped = { type: 'compress_context' };
        break;
      case 'list_plan_records':
        mapped = { type: 'list_plan_records' };
        break;
      case 'open_plan_record':
        mapped = { type: 'open_plan_record', path: msg.path as string };
        break;
      case 'list_documents':
        mapped = { type: 'list_documents' };
        break;
      case 'browse_document':
        mapped = { type: 'browse_document' };
        break;
      case 'set_open_document':
        mapped = { type: 'set_open_document', path: (msg.path as string | null) ?? null };
        break;
      case 'read_document':
        mapped = { type: 'read_document', path: msg.path as string };
        break;
      case 'write_document':
        mapped = { type: 'write_document', path: msg.path as string, content: msg.content as string };
        break;
      case 'refresh_history':
        mapped = { type: 'refresh_history' };
        break;
      case 'pong':
        mapped = { type: 'pong' };
        break;
      case 'request_today_tasks':
        mapped = { type: 'request_today_tasks' };
        break;
      case 'request_all_tasks':
        mapped = { type: 'request_all_tasks' };
        break;
      case 'toggle_task':
        mapped = { type: 'toggle_task', taskId: msg.taskId as string };
        break;
      case 'panel_create_task':
        mapped = {
          type: 'panel_create_task',
          title: msg.title as string,
          description: msg.description as string | undefined,
          priority: msg.priority as string | undefined,
          category: msg.category as string | undefined,
          due_date: msg.due_date as string | undefined,
          due_time: msg.due_time as string | undefined,
          recurrence: msg.recurrence as string | undefined,
          reminder_lead: msg.reminder_lead as number | undefined,
          subtasks: msg.subtasks as string[] | undefined,
          scope: msg.scope === 'personal' ? 'personal' : 'project',
        };
        break;
      case 'panel_update_task':
        mapped = {
          type: 'panel_update_task',
          taskId: msg.taskId as string,
          updates: (msg.updates ?? {}) as Record<string, unknown>,
        } as any;
        break;
      case 'toggle_subtask':
        mapped = { type: 'toggle_subtask', taskId: msg.taskId as string, subtaskId: msg.subtaskId as string } as any;
        break;
      case 'open_tasks_folder':
        mapped = { type: 'open_tasks_folder' } as any;
        break;
      case 'rate_message':
        mapped = { type: 'rate_message', messageId: msg.messageId as string, rating: msg.rating as 'up' | 'down', reason: msg.reason as string | undefined, note: msg.note as string | undefined };
        break;
      case 'save_secrets':
        mapped = { type: 'save_secrets', secrets: msg.secrets as any };
        // Persist to VS Code SecretStorage
        try {
          await this.context.secrets.store('ava-supernova.secretVault', JSON.stringify(msg.secrets));
        } catch { /* best-effort */ }
        break;
      case 'load_secrets':
        try {
          const raw = await this.context.secrets.get('ava-supernova.secretVault');
          const secrets = raw ? JSON.parse(raw) : [];
          this.postMessage({ type: 'secrets_loaded', secrets });
        } catch {
          this.postMessage({ type: 'secrets_loaded', secrets: [] });
        }
        return;
      case 'toggle_knowledge_pack': {
        // Save enabled packs to ~/.ava/knowledge-enabled.json and reinit
        try {
          const fs = require('node:fs');
          const path = require('node:path');
          const enabledPath = path.join(AVA_HOME, 'knowledge-enabled.json');
          let enabled: string[] = [];
          try { enabled = JSON.parse(fs.readFileSync(enabledPath, 'utf-8')); } catch { /* empty */ }
          if (msg.enabled) {
            if (!enabled.includes(msg.packId as string)) enabled.push(msg.packId as string);
          } else {
            enabled = enabled.filter((id: string) => id !== msg.packId);
          }
          fs.mkdirSync(AVA_HOME, { recursive: true });
          fs.writeFileSync(enabledPath, JSON.stringify(enabled, null, 2), 'utf-8');
          this.log(`Knowledge pack ${msg.packId}: ${msg.enabled ? 'enabled' : 'disabled'}`);
          // Reinit session so new knowledge is loaded
          await this.initializeSession();
        } catch (err) { this.log(`Knowledge pack toggle failed: ${err}`); }
        return;
      }
      case 'palette_intent':
        mapped = {
          type: 'palette_intent',
          tool: msg.tool as PaletteTool,
          action: msg.action as string,
          mode: (msg.mode ?? 'code') as AvaMode,
          surface: msg.surface as ('main' | 'health' | 'learning' | 'design' | 'brainstorm' | undefined),
        };
        break;
      default:
        return; // Not a chat message
    }
    await this.handleWebviewMessage(mapped);
  }

  /**
   * Initialise the chat engine for the unified panel.
   * Called by DashboardPanel when its webview_ready fires.
   */
  async initChatForUnifiedPanel(): Promise<void> {
    await this.initializeSession();
    await this.restoreLastConversation();
  }

  openInEditor(): void {
    if (this.panel) {
      this.panel.reveal();
      return;
    }

    this.panel = vscode.window.createWebviewPanel(
      'ava-supernova.chat',
      'Ava Supernova',
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview'),
        ],
      },
    );

    this.panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'AvaSupernovaIcon.png');

    this.setupWebview(this.panel.webview);

    this.panel.onDidDispose(() => {
      this.panel = undefined;
      this.panelStateCallback?.(false);
    });

    this.ensureSettingsListener();
    this.panelStateCallback?.(true);
  }

  // ── Shared Webview Setup ───────────────────────────────────────────────────

  private setupWebview(webview: vscode.Webview): void {
    webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview'),
      ],
    };

    // Register handler BEFORE setting HTML to guarantee we catch webview_ready
    this.disposables.push(
      webview.onDidReceiveMessage(
        (message: WebviewToExtMessage) => this.handleWebviewMessage(message),
      ),
    );

    webview.html = this.getHtmlForWebview(webview);
  }

  private ensureSettingsListener(): void {
    if (this.settingsListener) return;

    this.settingsListener = vscode.workspace.onDidChangeConfiguration(async (e) => {
      if (e.affectsConfiguration('ava-supernova')) {
        await this.initializeSession();
      }
    });
  }

  // ── Public Commands ────────────────────────────────────────────────────────

  /**
   * Fire end-of-session memory reflection over an outgoing conversation
   * before it's cleared or swapped out (New Chat, project switch, resume).
   * Distils durable user/project facts the per-turn capture may have missed
   * and compression would have dropped. Off the hot path — the session is
   * ending — so it can't create a conversation→memory feedback loop.
   * Fire-and-forget; no-op for an empty conversation (reflectOnSession needs
   * >= 2 user turns).
   */
  private reflectOutgoingSession(conversation: Conversation | undefined): void {
    if (!conversation) return;
    void this.reflectSession(conversation);
  }

  /**
   * Reflect a session into memory, skipping material already reflected.
   *
   * Awaitable, unlike reflectOutgoingSession, so shutdown can give it a
   * bounded chance to finish rather than firing into a dying host.
   */
  private async reflectSession(conversation: Conversation | undefined): Promise<number> {
    if (!conversation) return 0;
    const messages = conversation.getMessages();
    const userTurns = messages.filter((m) => m.role === 'user').length;

    // The one writer is the end-of-session tidy-up, on the fleet's main
    // model, once per new material.
    const memorySession = await this.memorySessionReady;
    if (memorySession) {
      if (!this.memoryModel) { this.log('memory tidy-up: skipped, no tidy-up model reachable on this fleet'); return 0; }
      if (userTurns < 2) return 0;
      if (userTurns <= (this.lastReflectedTurns.get(conversation.id) ?? 0)) return 0;
      const r = await consolidateSession({ session: memorySession, messages, provider: this.memoryModel.provider, model: this.memoryModel.model, log: (m) => this.log(m) });
      this.lastReflectedTurns.set(conversation.id, userTurns);
      if (r) DashboardPanel.refreshMemoryBadge();
      if (r) this.log(`memory tidy-up: ${r.dayLines} day lines, ${r.saved} saved, ${r.waiting} waiting for a yes, ${r.changed} changed, threads +${r.threadsOpened}/-${r.threadsClosed}`);
      return r ? r.saved + r.waiting + r.changed : 0;
    }

    return 0;
  }

  /** Cancel any pending idle reflection — a new turn means the session lives. */
  private cancelIdleReflection(): void {
    if (this.idleReflectTimer) {
      clearTimeout(this.idleReflectTimer);
      this.idleReflectTimer = undefined;
    }
  }

  /**
   * Reflect once the session has been quiet for IDLE_REFLECT_MS.
   *
   * This is the path that actually catches a normal evening's work, because
   * the alternative — reflecting at shutdown — depends on the user clicking
   * "new chat" rather than closing the window.
   */
  private scheduleIdleReflection(): void {
    this.cancelIdleReflection();
    const conversation = this.conversation;
    if (!conversation) return;
    this.idleReflectTimer = setTimeout(() => {
      this.idleReflectTimer = undefined;
      void this.reflectSession(conversation);
    }, AvaViewProvider.IDLE_REFLECT_MS);
    // Do not hold the host open purely to run this.
    (this.idleReflectTimer as unknown as { unref?: () => void }).unref?.();
  }

  /**
   * Best-effort reflection on shutdown, bounded so it cannot hang the editor.
   * Called from deactivate(), which now awaits it.
   */
  async flushMemoryOnShutdown(timeoutMs = 4000): Promise<void> {
    this.cancelIdleReflection();
    if (!this.conversation) return;
    await Promise.race([
      this.reflectSession(this.conversation).then(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }

  async newChat(): Promise<void> {
    // Persist the outgoing conversation, but never let a save failure
    // (e.g. a disk error) block the reset — the user asked for a
    // new chat and must get one. A throw here used to abort the whole
    // method before chat_cleared was posted, so the button "did nothing".
    if (this.conversation) {
      try {
        await this.historyManager.saveConversation(this.conversation);
      } catch (err) {
        this.log(`newChat: saveConversation failed (continuing): ${err instanceof Error ? err.message : String(err)}`);
      }
      // Reflect the outgoing session into memory before it's cleared.
      this.reflectOutgoingSession(this.conversation);
    }

    this.conversation = new Conversation();
    try {
      this.conversation.setSystemPrompt(await this.buildCurrentSystemPrompt());
    } catch (err) {
      this.log(`newChat: buildCurrentSystemPrompt failed (continuing): ${err instanceof Error ? err.message : String(err)}`);
    }
    this.setLastConversationId(undefined);

    // Wipe Ava's granted secrets — fresh chat = fresh trust boundary.
    // 'always grant for project' policies live on the vault entry itself
    // (alwaysGrantProjects[]) so they survive this; only the in-memory
    // working set resets here.
    this.secretAccess.forgetAll();

    this.postMessage({ type: 'chat_cleared' });
    this.postMessage({ type: 'init', models: this.getModelList(), activeModel: this.getActiveModelId(), needsSetup: !this.agent, consentRequired: !this.context.globalState.get('ava.consentAccepted'), locale: this.currentLocale, localeStrings: localeStringsFor(this.currentLocale) });
  }

  /** Put the chat input in a mode from the shared vocabulary ('work' is this
   *  panel's 'code'). Modes this panel does not have (the IDE's desktop) are
   *  left alone. */
  applyChatMode(shared: string | undefined): void {
    if (!shared) return;
    const mode = shared === 'work' ? 'code' : shared;
    // Brainstorm is a room now, not a chat mode: a shared 'brainstorm' leaves this panel as it is.
    const valid = ['code', 'plan', 'chat', 'teach', 'security', 'write'];
    if (valid.includes(mode)) this.postMessage({ type: 'chat_mode', mode: mode as 'code' });
  }

  focusInput(): void {
    // Show the panel if hidden, then tell webview to focus the input
    this.openInEditor();
    this.postMessage({ type: 'focus_input' });
  }

  clearChat(): void {
    this.conversation?.clear();
    this.toolRegistry?.resetSessionFirstTime();
    this.auditLog = [];
    this.postMessage({ type: 'chat_cleared' });
    this.postMessage({ type: 'init', models: this.getModelList(), activeModel: this.getActiveModelId(), needsSetup: !this.agent, consentRequired: !this.context.globalState.get('ava.consentAccepted'), locale: this.currentLocale, localeStrings: localeStringsFor(this.currentLocale) });
  }

  async switchModel(): Promise<void> {
    const models = this.providerRegistry.listAllModels();
    if (models.length === 0) {
      vscode.window.showWarningMessage('No providers configured. Add an API key in Settings.');
      return;
    }
    const items = models.map((m) => ({
      label: m.name,
      description: `${m.provider}:${m.id}`,
      modelId: `${m.provider}:${m.id}`,
    }));
    const picked = await vscode.window.showQuickPick(items, { placeHolder: 'Select a model' });
    if (picked) {
      this.setActiveModel(picked.modelId);
    }
  }

  showHistory(): void {
    this.sendHistoryList();
  }

  dispose(): void {
    this.cancelIdleReflection();
    this.stopHeartbeat();
    this.stopReminderScheduler();
    this.stopTaskWatch?.();
    killBackgroundProcesses();
    this.settingsListener?.dispose();
    this.statusBar.dispose();
    this.panel?.dispose();
    this.outputChannel.dispose();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.missedPongs = 0;
    this.heartbeatInterval = setInterval(() => {
      this.missedPongs++;
      this.postMessage({ type: 'ping' } as ExtToWebviewMessage);

      if (this.missedPongs >= 5) {
        this.log('Heartbeat: webview unresponsive — attempting reinitialisation');
        this.missedPongs = 0;
        this.initializeSession().catch(() => {});
      } else if (this.missedPongs >= 3) {
        this.log(`Heartbeat: ${this.missedPongs} consecutive pings missed — webview may be unresponsive`);
      }
    }, 30_000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = undefined;
    }
  }

  // ─── Task reminders ────────────────────────────────────────────────────────
  // A host-side scheduler so a task reminder fires even when the panel (or the
  // whole dashboard) is closed — it only needs the extension host alive. The
  // notification surface is VS Code's own (no OS-permission gate exists for an
  // extension; the IDE mirror uses the native notification API which DOES ask).
  // Respect the user's preference toggle; dedupe via the task's reminderFiredAt.
  private reminderTimer?: ReturnType<typeof setInterval>;
  private snoozedReminders = new Map<string, { fireAt: number; title: string }>();

  private startReminderScheduler(): void {
    if (this.reminderTimer) return;
    this.reminderTimer = setInterval(() => { this.tickReminders().catch(() => {}); }, 30_000);
    // First sweep shortly after start so a reminder due at launch surfaces.
    setTimeout(() => { this.tickReminders().catch(() => {}); }, 8_000);
  }

  private stopReminderScheduler(): void {
    if (this.reminderTimer) {
      clearInterval(this.reminderTimer);
      this.reminderTimer = undefined;
    }
  }

  private async tickReminders(): Promise<void> {
    const enabled = vscode.workspace.getConfiguration('ava-supernova').get<boolean>('preferences.taskReminders') ?? true;
    if (!enabled || !this.taskManager) return;
    const now = Date.now();

    // Snoozed re-fires first.
    for (const [id, s] of this.snoozedReminders) {
      if (now >= s.fireAt) {
        this.snoozedReminders.delete(id);
        this.fireReminder(id, s.title);
      }
    }

    try {
      const due = await this.taskManager.getDueReminders(now);
      for (const task of due) {
        // Stamp first so a slow notification can't double-fire on the next tick.
        await this.taskManager.markReminderFired(task.id).catch(() => {});
        this.fireReminder(task.id, task.title);
      }
    } catch { /* best-effort */ }
  }

  private fireReminder(taskId: string, title: string): void {
    const OPEN = 'Open tasks';
    const DONE = 'Mark done';
    const SNOOZE = 'Snooze 10m';
    void vscode.window.showInformationMessage(`⏰ ${title}`, OPEN, DONE, SNOOZE).then((choice) => {
      if (choice === DONE) {
        this.taskManager?.completeTask(taskId).then(() => {
          void this.sendTodayTasks();
          void this.sendAllTasks();
        }).catch(() => {});
      } else if (choice === SNOOZE) {
        this.snoozedReminders.set(taskId, { fireAt: Date.now() + 10 * 60_000, title });
      } else if (choice === OPEN) {
        try { this.view?.show?.(true); } catch { /* view may not be resolvable */ }
      }
    });
  }

  private handlePong(): void {
    this.missedPongs = 0;
  }

  private updateStatusBar(state: StatusBarState = 'ready', detail?: string): void {
    // Pass the orchestration mode id so the bar shows "Aurora" /
    // "Supernova" / "Maestro" instead of the resolved coordinator's
    // model name (which used to read "Mistral Large 3" while Aurora
    // was actually routing across Large 3 + Medium 3.5 + Small 4).
    this.statusBar.setMode(this.getActiveModelId());
    this.statusBar.setModel(this.activeModelDef);
    // Switching fleet/model invalidates whatever ran last — otherwise the bar
    // would keep showing the previous fleet's tier against the new fleet name.
    this.statusBar.setRunningModel(undefined);
    this.statusBar.setState(state, detail);
  }

  // ── Private Methods ────────────────────────────────────────────────────────

  /** A session start asked for while Ava was working; it runs when the turn ends. */
  private sessionStartWaiting = false;

  /** Tell the chat what it needs to draw itself: models, the active one, language. */
  private postInit(): void {
    this.postMessage({
      type: 'init',
      models: this.getModelList(),
      activeModel: this.getActiveModelId(),
      needsSetup: !this.agent,
      consentRequired: !this.context.globalState.get('ava.consentAccepted'),
      locale: this.currentLocale,
      // The webview cannot fetch a locale itself — CSP blocks the dynamic
      // import and the relative specifier resolves against the wrong base — so
      // the strings travel with init. Undefined for English, where the
      // webview's bundled copy is already right. See locale-strings.ts.
      localeStrings: localeStringsFor(this.currentLocale),
      userName: this.getLocalUserName(),
      // Onboarding/welcome now lives in the dashboard (Command Centre) — the
      // chat webview no longer hosts it. See dashboard-ui WelcomeOnboarding.
    });
  }

  private async initializeSession(): Promise<void> {
    // Never under a turn that is running: this empties and refills the provider
    // list the run is using, and re-applies the model. It waits for the turn to
    // end (once, however many asked). A chat that has just been opened still
    // gets what it needs to draw itself.
    if (this.isRunning) {
      this.sessionStartWaiting = true;
      this.log('Session start asked for while Ava is working: it runs when this turn ends');
      this.postInit();
      this.sendHistoryList().catch(() => {});
      return;
    }
    this.sessionStartWaiting = false;
    try {
      // Ensure project context (memory, tasks, journal) is ready before proceeding
      if (this.projectContextReady) {
        await this.projectContextReady;
      }

      const config = vscode.workspace.getConfiguration('ava-supernova');

      // Resolve locale from settings, falling back to VS Code language
      const langSetting = config.get<string>('preferences.language') || 'auto';
      this.currentLocale = resolveLocale(langSetting === 'auto' ? vscode.env.language : langSetting);
      setLocaleSync(this.currentLocale);

      this.log(`Initializing session... (locale: ${this.currentLocale})`);

      // ── BYOK providers (keys stored in SecretStorage) ─────────────────────
      const providerSecrets: Record<string, string> = {
        deepseek: 'ava-supernova.provider.deepseek.apiKey',
        kimi: 'ava-supernova.provider.kimi.apiKey',
        qwen: 'ava-supernova.provider.qwen.apiKey',
        glm: 'ava-supernova.provider.glm.apiKey',
        mistral: 'ava-supernova.provider.mistral.apiKey',
        xiaomi: 'ava-supernova.provider.xiaomi.apiKey',
        tencent: 'ava-supernova.provider.tencent.apiKey',
        nvidia: 'ava-supernova.provider.nvidia.apiKey',
        minimax: 'ava-supernova.provider.minimax.apiKey',
      };
      // Config key → registry key mapping (glm config maps to zhipu provider)
      const configToRegistry: Record<string, string> = { glm: 'zhipu' };
      const providerNames = ['deepseek', 'kimi', 'qwen', 'glm', 'mistral', 'xiaomi', 'tencent', 'nvidia', 'minimax'];
      // Run the legacy-plaintext migration sequentially (it writes to
      // settings + secrets and we don't want races), then read all
      // SecretStorage keys in parallel — sequential awaits used to add
      // ~100-150ms to every chat init. SecretStorage is independent
      // per key, so parallel is safe.
      for (const name of providerNames) {
        const legacyKey = config.get<string>(`providers.${name}.apiKey`);
        if (legacyKey) {
          await this.context.secrets.store(providerSecrets[name], legacyKey);
          await config.update(`providers.${name}.apiKey`, undefined, vscode.ConfigurationTarget.Global);
          this.log(`Migrated ${name} API key from settings to SecretStorage`);
        }
      }
      const apiKeys = await Promise.all(
        providerNames.map((name) => this.context.secrets.get(providerSecrets[name])),
      );
      // Emptied and refilled in one go, so nothing ever finds it half full.
      this.providerRegistry = new ProviderRegistry();
      providerNames.forEach((name, i) => {
        const apiKey = apiKeys[i];
        if (!apiKey) return;
        const registryKey = configToRegistry[name] || name;
        try {
          this.providerRegistry.register(registryKey, { apiKey });
          this.log(`Provider registered: ${registryKey}`);
        } catch (err) {
          this.log(`Provider ${registryKey} failed to register: ${err}`);
        }
      });

      // ── Local model servers (plan 2026-12-08-local-models, part 6) ─────────
      // Every server in ~/.ava/local-servers.json, shared with the IDE and the
      // CLI, behind ONE provider that sends each model to its own server.
      // What each model really is (context, tools, vision, thinking) comes from
      // ~/.ava/local-models.json, filled by Detect; a server never probed is
      // asked now, in the background, and registered again.
      try {
        const servers = await localServerConnections(this.context.secrets);
        if (servers.some((s) => s.models.length > 0)) {
          const register = () => this.providerRegistry.registerCustom('generic', new LocalServersProvider(servers));
          register();
          for (const s of servers.filter((x) => !readLocalServerInfo(x.baseUrl))) {
            void probeLocalServer(s.baseUrl, s.apiKey)
              .then(saveLocalServerInfo)
              .then(() => { register(); this.log(`Local models probed @ ${s.baseUrl}`); })
              .catch(() => { /* server not running yet — defaults stand until Detect */ });
          }
          this.log(`Local provider registered: ${servers.length} server(s), ${servers.reduce((n, s) => n + s.models.length, 0)} model(s)`);
        }
        // A model downloaded since last time shows up by itself (his ask, 9 Dec).
        void this.refreshLocalModels(servers);
      } catch (err) {
        this.log(`Local provider failed to register: ${err}`);
      }

      try {
        const activeModelId = config.get<string>('activeModel') || '';

        // (A reset of any MiniMax model back to Auto lived here, from when
        // MiniMax was reserved for Creative Studio. Since 1 Nov 2026 MiniMax M3 and
        // M3.1 Flash are chat models on the user's own key, so a chosen one is kept.)

        // Restore orchestrated modes (Auto / Supernova / Aurora) — these
        // are aliases, not real model ids in the registry, so resolveModel
        // would return null and the user got reset to a free model on
        // every reload. Route them through setActiveModel which knows how
        // to resolve their coordinator chains.
        if (isFleetId(activeModelId) || isCustomFleetId(activeModelId)) {
          this.log(`Restoring orchestrated mode "${activeModelId}" from saved setting`);
          await this.setActiveModel(activeModelId, true);
        } else {
          const resolved = this.providerRegistry.resolveModel(activeModelId);

          if (resolved) {
            this.log(`Active model: ${resolved.provider.name}:${resolved.model.id} (${resolved.model.name})`);
            // Route through setActiveModel so autoCoordinator state, status bar and webview
            // stay in sync — calling setupAgent() directly skips those resets.
            await this.setActiveModel(activeModelId, true);
          } else if (!activeModelId) {
            // TRUE first run — no stored choice exists, so pick a starter
            // model and persist it. This is the ONLY case where we're allowed
            // to write activeModel on the user's behalf.
            const allModels = this.providerRegistry.listAllModels();
            const pick = allModels.find(m => m.pricing?.inputPerMillion === 0) || allModels[0];
            if (pick) {
              const autoResolved = this.providerRegistry.resolveModel(`${pick.provider}:${pick.id}`);
              if (autoResolved) {
                this.log(`First run — auto-selected starter model: ${pick.provider}:${pick.id}`);
                await this.setupAgent(autoResolved.provider, autoResolved.model);
                config.update('activeModel', `${pick.provider}:${pick.id}`, vscode.ConfigurationTarget.Global);
              }
            } else {
              this.log(`No models available to auto-select. Available: ${allModels.map(m => m.id).join(', ') || 'none'}`);
            }
          } else {
            // A STORED choice failed to resolve — almost always its provider's
            // key being removed. NEVER overwrite the user's stored model here:
            // the old code auto-picked a different model AND persisted it,
            // silently and permanently changing the user's selection — the bug
            // class the model-persistence audit flagged. Keep it and say why.
            this.log(`Stored model "${activeModelId}" is unavailable — keeping the user's choice untouched.`);
            this.postMessage({
              type: 'system_message',
              content: `Your selected model (${activeModelId}) isn't available — its provider key may be missing. Add it in Settings, or pick another model. Your choice is unchanged.`,
            } as ExtToWebviewMessage);
          }
        }
      } catch (err) {
        this.log(`Agent setup failed (non-blocking): ${err}`);
      }
    } catch (err) {
      this.log(`Session initialization failed: ${err}`);
    }

    // ── Always send init — webview must never be left in loading state ─────
    this.updateStatusBar('ready');

    this.postInit();
    // The mode last used in either app (shared with the IDE via ~/.ava).
    this.applyChatMode(this.context.globalState.get<string>('ava.chatMode'));

    // Auto-fire history list on init so the chat panel can drop its
    // historyLoading gate as soon as the data arrives. Previously this only
    // fired when the user explicitly requested the history sidebar, which
    // meant the panel showed an empty conversations list at startup before
    // any data was actually fetched. Fire-and-forget — the webview gates
    // its render on receipt of the history_list event.
    this.sendHistoryList().catch(() => {});

    // Daily briefing — proactive greeting (fire-and-forget)
    this.checkAndSendBriefing().catch(() => {});

    // Start tick engine — continuous background awareness
    this.startTickEngine();
  }

  /** Check if a daily briefing should be shown and send it to the webview. */
  private async checkAndSendBriefing(): Promise<void> {
    if (!this.taskManager || !this.journalManager) return;

    const globalDir = AVA_HOME ?? require('node:path').join(require('node:os').homedir(), '.ava');
    if (!this.briefingEngine) {
      this.briefingEngine = new BriefingEngine({ globalDir });
    }

    const shouldShow = await this.briefingEngine.shouldShowBriefing();
    if (!shouldShow) return;

    try {
      const briefing = await this.briefingEngine.generateBriefing(
        this.taskManager,
        this.journalManager,
        await this.memorySessionReady,
      );

      this.postMessage({
        type: 'briefing',
        text: briefing.text,
        todayTasks: briefing.data.todayTasks.length,
        overdueTasks: briefing.data.overdueTasks.length,
        totalActive: briefing.data.totalActiveTasks,
      } as ExtToWebviewMessage);

      this.log(`Daily briefing sent (${briefing.data.todayTasks.length} today, ${briefing.data.overdueTasks.length} overdue)`);
    } catch (err) {
      this.log(`Briefing generation failed: ${err}`);
    }

    // Event detection — check for overdue tasks, streaks, stale memory
    await this.runEventDetection();
  }

  /** Run event detectors and show VS Code notifications for important events. */
  private async runEventDetection(): Promise<void> {
    if (!this.taskManager || !this.journalManager) return;

    if (!this.eventDetector) {
      this.eventDetector = new EventDetector();
    }

    try {
      const events = await this.eventDetector.detect({
        taskManager: this.taskManager,
        journalManager: this.journalManager,
      });

      for (const event of events) {
        if (event.severity === 'urgent') {
          vscode.window.showWarningMessage(`Ava: ${event.message}`);
        } else if (event.severity === 'warning') {
          vscode.window.showInformationMessage(`Ava: ${event.message}`);
        }
        // 'info' events go to output channel only
        this.log(`[event] ${event.type}: ${event.message}`);
      }
    } catch (err) {
      this.log(`Event detection failed: ${err}`);
    }
  }

  private startTickEngine(): void {
    // Clear any existing tick interval
    if (this.tickInterval) clearInterval(this.tickInterval);

    // Lazy-load TickEngine from core
    import('@ava/core').then(({ TickEngine }) => {
      if (!this.tickEngine) this.tickEngine = new TickEngine();

      // Tick every 2 minutes
      this.tickInterval = setInterval(async () => {
        if (!this.tickEngine || this.isRunning) return; // Don't tick while agent is working

        const result = await this.tickEngine.tick({
          getOverdueTasks: this.taskManager ? async () => {
            const tasks = await this.taskManager!.listTasks({ status: ['todo', 'in-progress'] });
            const now = todayLocal();
            return tasks.filter(t => t.dueDate && t.dueDate < now).map(t => ({ title: t.title, dueDate: t.dueDate, priority: t.priority }));
          } : undefined,
          getJournalStreak: this.journalManager ? async () => {
            const today = todayLocal();
            const day = await this.journalManager!.getDay(today);
            const writtenToday = (day?.entries.length ?? 0) > 0;
            // Simple streak check — count consecutive days backwards
            let streak = writtenToday ? 1 : 0;
            const d = new Date();
            for (let i = 1; i <= 30; i++) {
              d.setDate(d.getDate() - 1);
              const prev = await this.journalManager!.getDay(localYmd(d));
              if ((prev?.entries.length ?? 0) > 0) streak++;
              else break;
            }
            return { days: streak, writtenToday };
          } : undefined,
          getTokenBalance: () => null, // no credits — the provider holds the balance
          getSupportUnread: () => 0, // TODO: track from support polling
        });

        for (const event of result.events) {
          this.log(`[tick] ${event.type}: ${event.message}`);
          if (event.severity === 'urgent') {
            vscode.window.showWarningMessage(`Ava: ${event.message}`);
          } else if (event.severity === 'nudge') {
            vscode.window.showInformationMessage(`Ava: ${event.message}`);
          }
          // Also send to webview for inline display
          this.postMessage({ type: 'system_message', content: event.message } as ExtToWebviewMessage);
        }
      }, 120_000); // Every 2 minutes
    }).catch(err => {
      this.log(`Tick engine init failed: ${err}`);
    });
  }

  private async setupAgent(provider: Provider, model: ModelDefinition, routingModeOverride?: RoutingMode, customFleet?: CustomFleet): Promise<void> {
    this.toolRegistry = new ToolRegistry();
    // Desktop automation + browser control are NOT part of the extension.
    // Microsoft blocked this extension over exactly these tools and required
    // their removal to reinstate it (v0.48.1, 2026-04-21). Desktop Automation
    // is IDE-only — the IDE ships outside the marketplace and isn't gated.
    //
    // Excluding here means they are never CONSTRUCTED on this surface: no
    // schema, no confirmation prompt, no reachable name. Until 2026-07-17 this
    // call was bare, so all 12 were registered and the only thing between a
    // marketplace user and a desktop_* schema was mode detection — which keys
    // off a literal '[Desktop Automation Mode]' prefix in the user's own text
    // and had no idea which surface it ran on. They were inert (no
    // uiaProvider/inputProvider here) but present, and "inert" was not the
    // promise we made to MS.
    this.toolRegistry.registerBuiltins({
      exclude: [...DESKTOP_TOOL_NAMES],
      allowDesktopMode: false,
    });
    // Blender Live: its tools are in the registry only while their Blender is ready.
    syncBlenderLiveTools(this.toolRegistry);
    syncMcpTools(this.toolRegistry);
    // The memory tools are core built-ins; the session goes in sharedState below.
    const memorySession = await this.memorySessionReady;

    // Apply permission mode from settings
    const config = vscode.workspace.getConfiguration('ava-supernova');
    const permissionMode = (config.get<string>('preferences.permissionMode') || 'strict') as PermissionMode;
    this.toolRegistry.setPermissionMode(permissionMode);

    // Restore saved per-category permissions (local, in globalState) so an
    // "Always allow" or a Settings toggle STICKS across sessions — the registry
    // is rebuilt each session, so without this it always reverted to asking.
    const savedCatPerms = this.getSavedCategoryPermissions();
    if (Object.keys(savedCatPerms).length) this.toolRegistry.setCategoryPermissions(savedCatPerms as never);

    this.toolRegistry.setConfirmationHandler(
      (toolName, args, toolCallId, review) => this.requestConfirmation(toolName, args, toolCallId, review),
    );

    // Substitute {{secret:id}} handles with values from the working set just
    // before each tool runs. Confirmation prompts still see the handle.
    this.toolRegistry.setArgsPreprocessor(async (_toolName, args) => {
      return this.substituteSecretHandles(args) as Record<string, unknown>;
    });

    // Wire audit callback — log every tool execution to BOTH the
    // in-memory recent buffer (for fast in-session display) AND the
    // persistent JSONL log at ~/.ava/audit-log.jsonl. The persistent
    // log is the source of truth for the Audit tab; the in-memory
    // buffer just accelerates first paint before the disk read lands.
    this.toolRegistry.setAuditCallback((entry) => {
      this.auditLog.push(entry);
      if (this.auditLog.length > 500) this.auditLog.shift();
      // Fire-and-forget — appendEntry swallows I/O errors internally so
      // an audit-write failure can never break a tool call.
      try {
        // Lazy-require keeps the tool-call hot path off the import graph
        // when audit isn't being used at all.
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { appendEntry } = require('@ava/core/audit') as typeof import('@ava/core/audit');
        appendEntry(entry as Parameters<typeof appendEntry>[0]);
      } catch { /* audit failures must not surface */ }
    });

    const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || process.cwd();

    this.activeModelDef = model;

    // Ensure project context is ready (constructor fires refreshProjectContext without await)
    if (!this.taskManager) {
      await this.refreshProjectContext();
    }

    if (!this.conversation) {
      this.conversation = new Conversation();
    }
    this.conversation.setSystemPrompt(await this.buildCurrentSystemPrompt());

    // Build resilient provider with automatic failover
    const activeModelId = `${provider.name}:${model.id}`;
    const fallbackChain = this.providerRegistry.buildFallbackChain(activeModelId);
    const resilientProvider = fallbackChain && fallbackChain.length > 1
      ? new ResilientProvider({
          primary: fallbackChain[0],
          fallbacks: fallbackChain.slice(1),
          healthTracker: this.healthTracker,
          onFallback: (from, to, err) => {
            this.outputChannel.appendLine(
              `[failover] ${from.provider.displayName} → ${to.provider.displayName}: ${err.message}`,
            );
          },
        })
      : provider;

    const qwenApiKey = await this.context.secrets.get('ava-supernova.provider.qwen.apiKey') || undefined;

    const minimaxApiKey = await this.context.secrets.get('ava-supernova.provider.minimax.apiKey') || undefined;

    // Sealed key getter — API keys are accessed via function, not stored as plain strings
    // in sharedState. This prevents accidental exposure through logging or serialisation.
    // Every provider the user can save a key for, Brave Search included (1 Nov
    // 2026 — it knew only Qwen and MiniMax, so core's own-key paths for
    // anything else came back empty).
    const savedKeys = new Map<string, string>();
    for (const name of ['deepseek', 'kimi', 'mistral', 'glm', 'xiaomi', 'tencent', 'nvidia', 'brave']) {
      const k = await this.context.secrets.get(`ava-supernova.provider.${name}.apiKey`);
      // GLM's key is saved under its config name; core asks for its registry name.
      if (k) savedKeys.set(name === 'glm' ? 'zhipu' : name, k);
    }
    const getProviderKey = (provider: string): string | undefined => {
      switch (provider) {
        case 'qwen': return qwenApiKey;
        case 'minimax': return minimaxApiKey;
        default: return savedKeys.get(provider);
      }
    };

    // One-time: move any health data still in VS Code globalState into the
    // scoped health/ files where the store + export now read it. Idempotent —
    // a no-op once globalState holds no health keys.
    await migrateHealthFromGlobalState(this.context, join(this.accountScopedDir, 'health')).catch(() => {});

    const sharedState: Record<string, unknown> = {
      memorySession,
      // Creative Studio library root — account-scoped, outside any project.
      // browse_library reads this so assets the user made in the Studio are
      // visible to Ava; without it she only ever saw project files and would
      // offer to regenerate things they already owned. Matches the layout in
      // creative-store.ts (<accountScopedDir>/creative/<kind>/).
      creativeDir: join(this.accountScopedDir, 'creative'),
      // Where create_project puts a new folder. Read here rather than in the
      // tool because each surface discovers this differently; the same value
      // goes into the Brainstorm prefix, so what she SAYS about where projects
      // live and where they actually land cannot drift apart.
      projectsHome: projectsHomeFrom(
        require('node:os').homedir(),
        vscode.workspace.getConfiguration('ava-supernova').get<string>('preferences.projectsHome'),
      ),
      globalDir: AVA_HOME,
      taskManager: this.taskManager,
      journalManager: this.journalManager,
      // Scoped HistoryManager so the recall tool reads the right (account-
      // scoped) transcripts, not the default ~/.ava/history. Same instance is
      // re-pointed via setBaseDir on sign-in, so this reference stays valid.
      historyManager: this.historyManager,
      generationManager: this.generationManager,
      // Surface-injected health plan store — reads/writes the same
      // <scopedDir>/health/plans/*.json files DashboardPanel uses, so Ava-driven
      // and UI-driven plan saves share one source of truth (and land where the
      // export reads). See COMMAND_PALETTE_PLAN.md §10.
      // onPlansChanged fires after every Ava-driven create/update so the
      // dashboard's Plans-tab calendar refreshes live.
      healthPlanStore: new ExtensionHealthPlanStore(
        () => join(this.accountScopedDir, 'health'),
        () => { DashboardPanel.currentPanel?.notifyHealthPlansUpdated(); },
      ),
      // Server-side plan generation. health_plan_create calls this when the
      // agent doesn't pass inline days — it hits /api/health/generate/plan,
      // which charges the flat per-plan fee (single 5 credits/week, combined
      // 10/week), builds the whole plan from the exercise/recipe library, and
      // returns the days. Replaces the old turn-by-turn fill.
      generateHealthPlanDays: async (i: { type: string; duration_days: number; goal: string | null; title: string }) => {
        // WHICH MODEL, AND WHOSE KEY.
        //
        // This used to send neither, so a plan ran on the server's key, and it
        // refused outright for anyone holding only their own keys.
        //
        // The active model id goes with the request so the server resolves the
        // right provider, and the user's OWN key goes with it whenever they are
        // Their key, their bill.
        const byokKey = await this.context.secrets.get(`ava-supernova.provider.${provider.name}.apiKey`) || undefined;
        if (!byokKey) {
          throw new Error('Add a provider key in Settings to generate a plan.');
        }
        // Send the profile as an OBJECT. It used to be JSON.stringify'd and cut
        // at 1500 characters, which routinely truncated mid-object — so the
        // server received text it couldn't parse and fell back to asking the
        // model nicely to respect injuries. Structured, it filters the exercise
        // and recipe pools instead: an allergen or an 'avoid' contraindication
        // removes the item before the prompt exists, and daily targets are
        // computed from body + goal. The conditions never reach the model.
        let profile: unknown = null;
        try {
          const raw = await readFile(join(this.accountScopedDir, 'health', 'profile.json'), 'utf-8');
          profile = JSON.parse(raw);
        } catch { /* no local profile — the server handles its absence */ }
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        // The user's own key. The header pair is what the route's door accepts;
        // the body still carries the model so the provider is resolved from it.
        headers['X-BYOK-Provider'] = provider.name;
        headers['X-BYOK-Key'] = byokKey;
        const res = await fetch('https://avasupernova.com/api/health/generate/plan', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            type: i.type, duration_days: i.duration_days, goal: i.goal, title: i.title, profile,
            model: model.id,
            ...(byokKey ? { providerApiKey: byokKey } : {}),
            // Which weekday each generated day lands on. A plan created from the
            // room starts today unless the person moves it, and today is what
            // the store stamps on an active plan without a date.
            start_date: todayLocal(),
          }),
        });
        const data = await res.json().catch(() => ({} as Record<string, unknown>));
        if (!res.ok) {
          // KEEP `detail`. The route sends a friendly line in `error` and the
          // real cause in `detail`; reading only `error` meant every failure
          // reached Ava as "please try again" with the explanation discarded
          // at the last possible moment. She then retried the same call seven
          // times because nothing she could see said otherwise.
          const d = data as { error?: string; detail?: string };
          const parts = [d.error || `Plan generation failed (${res.status})`, d.detail].filter(Boolean);
          const msg = parts.join(' — ');
          this.log(`[health] plan generation failed (${res.status}): ${msg}`);
          throw new Error(msg);
        }
        return { days: (data as { days?: unknown[] }).days ?? [] };
      },
      // Design Studio control — the Design Architect's tools (design_find_shape,
      // design_generate_icon, …) drive the open Design Studio canvas through
      // this callback. It relays the command to the dashboard webview (which
      // owns the shape library, brand kit, and the shape-as-dial generate path)
      // and resolves with what the canvas did. Absent → the tool says the canvas
      // isn't open rather than pretending. Mirror of generateHealthPlanDays.
      designRoom: () => this.activeDesignRoom,
      designProject: () => this.projectRoot ?? null,
      designControl: async (command: string, cargs: Record<string, unknown>) => {
        const panel = DashboardPanel.currentPanel;
        if (!panel) return { ok: false, error: 'The Design Studio isn\'t open. Open it in Creative Studio → Design Studio.' };
        return panel.requestFromDesign(command, cargs);
      },
      clientSurface: 'extension',
      getProviderKey,
      activeModelId: model.id,
      // Active provider + model + tool registry — needed by specialist tools
      // (e.g. curator) that spawn fresh-context agents. Without these, any
      // tool that needs to run an agent internally has no way to resolve
      // the caller's provider and falls back to its own hardcoded guesses.
      activeProvider: resilientProvider,
      activeModel: model,
      toolRegistry: this.toolRegistry,
    };

    // Qwen Flash — lightweight auxiliary model for the Intent Classifier
    // (tool-use gate). 3.8 Flash since 3.5 Flash was retired (2026-11-19);
    // a 3.5 Flash id would roll forward to it anyway.
    const qwenFlash = this.providerRegistry.resolveModel('qwen:qwen3.8-flash');

    // Intent Classifier — tool-use gate. Classifies each user message
    // as task/conversational/ambiguous before the coordinator sees it.
    // Conversational and ambiguous messages get no tool schemas, so
    // the model must respond in words — preventing short messages
    // like "whats the issue" from triggering grep/bash/file_read.
    if (qwenFlash) {
      this.intentClassifier = new IntentClassifier({
        provider: qwenFlash.provider,
        model: qwenFlash.model,
      });
      sharedState.intentClassifier = this.intentClassifier;
    }

    // Loop-prevention master switch — read from settings, default true.
    // When disabled, the pre-closure verify guard is skipped and the
    // agent runs the same way it did before post-edit-verify shipped.
    // Surfaces as a deliberate opt-out for users who prefer faster
    // turn-end at the cost of build-broken closures slipping through.
    const loopPreventionEnabled = vscode.workspace
      .getConfiguration('ava-supernova')
      .get<boolean>('loopPrevention.enabled', true);

    // Vision bridge — describes images when the chosen model can't see them.
    // Was a four-entry Qwen chain, which asked "is Qwen available?" instead of
    // "does this user hold a key for anything that can see?" — so a BYOK user
    // whose only key was Zhipu, Moonshot, Mistral, Xiaomi or MiniMax got no
    // relay while holding a perfectly good describer. The agent only uses it
    // when its own model can't see images.
    const visionResolved = resolveVisionDescriber(this.providerRegistry, model);

    this.agent = new Agent({
      provider: resilientProvider,
      model,
      visionProvider: visionResolved?.provider,
      visionModel: visionResolved?.model,
      toolRegistry: this.toolRegistry,
      cwd,
      sharedState,
      secretGranter: (label, reason) => this.requestSecretGrant(label, reason),
      loopPreventionEnabled,
      surface: 'extension',
    });

    this.conductor = new Conductor({
      provider: resilientProvider,
      model,
      visionProvider: visionResolved?.provider,
      visionModel: visionResolved?.model,
      toolRegistry: this.toolRegistry,
      cwd,
      sharedState,
    });

    // Stash the shared reference so per-turn handlers can flip flags
    // (see orchestration-gate dedupe below) without re-threading.
    this.sharedState = sharedState;

    // Auto Mode — detect available providers and create coordinator. Every
    // provider is the user's own key; there is no platform provider.
    const availableProviders = new Set<string>();
    if (qwenApiKey) availableProviders.add('qwen');
    if (minimaxApiKey) availableProviders.add('minimax');
    const kimiKey = await this.context.secrets.get('ava-supernova.provider.kimi.apiKey') || undefined;
    if (kimiKey) availableProviders.add('kimi');
    const deepseekKey = await this.context.secrets.get('ava-supernova.provider.deepseek.apiKey') || undefined;
    if (deepseekKey) availableProviders.add('deepseek');

    // Routing mode — 'supernova' when the operator picks Supernova,
    // 'aurora' when they pick the EU-stack Mistral-only routing,
    // otherwise 'auto'. AutoCoordinator honours this for coordinator
    // selection (DeepSeek Flash on Supernova, Mistral Medium 3.5 on Aurora) and
    // for the Builder spawn model (Qwen 3.7 Plus on Supernova,
    // Mistral Medium 3.5 on Aurora — AURORA_BUILDER_ID).
    // Prefer the fleet passed in by setActiveModel — it is known synchronously
    // at switch time, BEFORE the activeModel config write lands. Re-reading the
    // config here would lag a fleet switch by one selection (the classic cause
    // of "switched to Aurora but it still ran Supernova's DeepSeek coordinator").
    const activeModel = vscode.workspace.getConfiguration('ava-supernova').get<string>('activeModel');
    const routingMode: RoutingMode =
      routingModeOverride
      ?? (activeModel === 'supernova' ? 'supernova'
        : activeModel === 'aurora' ? 'aurora'
        : activeModel === 'longxiang' ? 'longxiang'
        : 'auto');

    // Memory v4's tidy-up runs on the fleet's own low-cost model (decided
    // 15 Nov). A single model picked outside the fleets uses any key they hold.
    // A fleet you built tidies up on its own Coordinator, the model passed in.
    const onFleet = !customFleet && (!activeModel || ['auto', 'maestro', 'supernova', 'aurora', 'longxiang'].includes(activeModel));
    this.memoryModel = memorySession
      ? resolveMemoryModel(this.providerRegistry, availableProviders, onFleet ? routingMode : undefined, onFleet ? null : { provider, model })
      : null;
    if (memorySession) this.log(`memory tidy-up model: ${this.memoryModel?.model.id ?? 'none reachable (tidy-up off; saves still work)'}`);

    // A fleet you built runs on its own seats, whatever keys are held.
    if (customFleet) {
      this.autoCoordinator = AutoCoordinator.create({
        providerRegistry: this.providerRegistry,
        toolRegistry: this.toolRegistry,
        cwd,
        sharedState,
        availableProviders,
        customFleet,
        systemPromptOpts: {
          decisionsContext: this.decisionsState?.context ?? undefined,
          decisionsFolderExists: this.decisionsState?.hasFolder ?? false,
          decisionsOptInStatus: this.decisionsState?.optInStatus ?? 'not-asked',
        },
      }) ?? undefined;
    } else if (availableProviders.size > 1) {
      this.autoCoordinator = AutoCoordinator.create({
        providerRegistry: this.providerRegistry,
        toolRegistry: this.toolRegistry,
        cwd,
        sharedState,
        availableProviders,
        mode: routingMode,
        // Thread Decisions folder state through to spawned task agents so
        // Builder agents share the same project context as the conductor.
        systemPromptOpts: {
          decisionsContext: this.decisionsState?.context ?? undefined,
          decisionsFolderExists: this.decisionsState?.hasFolder ?? false,
          decisionsOptInStatus: this.decisionsState?.optInStatus ?? 'not-asked',
        },
      });
    } else {
      this.autoCoordinator = undefined;
    }
  }

  private getPermissionMode(): PermissionMode {
    return readPermissionMode();
  }

  /** Something that has to wait for her: a line in the chat, never an 'error',
   *  which would end the turn on screen while she is still working. */
  private sayBusy(key: 'ext.model_busy' | 'compression.busy'): void {
    const strings: Record<string, string> = localeStringsFor(this.currentLocale) ?? webviewEnStrings;
    this.postMessage({ type: 'system_message', content: strings[key] ?? webviewEnStrings[key] } as ExtToWebviewMessage);
  }

  /** `restoring`: the saved model put back by a session start, not a person picking one. */
  private async setActiveModel(modelId: string, restoring = false): Promise<void> {
    if (this.isRunning) {
      if (restoring) {
        // A message was sent while the session was starting: finish it after the turn.
        this.sessionStartWaiting = true;
        return;
      }
      this.sayBusy('ext.model_busy');
      return;
    }

    // The fleets — each coordinator on its own providers only, through the
    // core helpers: Maestro Qwen 3.8 Flash, Supernova DeepSeek V4.1 Flash,
    // Aurora Mistral Large 4.
    // A fleet you built (plan 2026-12-09-custom-fleets): its Coordinator seat
    // runs the conversation, and every other task goes to its own seat.
    if (isCustomFleetId(modelId)) {
      const fleet = findCustomFleet(modelId);
      const seat = fleet?.seats.coordinator ? this.providerRegistry.resolveModel(fleet.seats.coordinator) : undefined;
      if (!fleet || !seat) {
        this.log(`Custom fleet ${modelId}: ${fleet ? 'Coordinator seat unreachable' : 'not found'}`);
        this.postMessage({ type: 'error', message: fleet
          ? `${fleet.name} can't start: its Coordinator isn't reachable. Check it in Settings → Fleets.`
          : 'That fleet no longer exists. Pick another model.' });
        return;
      }
      this.log(`${fleet.name} coordinator: ${seat.model.name}`);
      await this.setupAgent(seat.provider, seat.model, undefined, fleet);
      const config = vscode.workspace.getConfiguration('ava-supernova');
      config.update('activeModel', modelId, vscode.ConfigurationTarget.Global);
      this.updateStatusBar('ready');
      this.postMessage({ type: 'model_switched', modelId, modelName: fleet.name });
      this.emitContextUsageFromCurrent();
      return;
    }

    if (isFleetId(modelId)) {
      const availableProviders = new Set<string>();
      const qwenKey = await this.context.secrets.get('ava-supernova.provider.qwen.apiKey');
      if (qwenKey) availableProviders.add('qwen');
      const minimaxKey = await this.context.secrets.get('ava-supernova.provider.minimax.apiKey');
      if (minimaxKey) availableProviders.add('minimax');
      const kimiKey = await this.context.secrets.get('ava-supernova.provider.kimi.apiKey');
      if (kimiKey) availableProviders.add('kimi');
      const deepseekKey = await this.context.secrets.get('ava-supernova.provider.deepseek.apiKey');
      if (deepseekKey) availableProviders.add('deepseek');
      const mistralKey = await this.context.secrets.get('ava-supernova.provider.mistral.apiKey');
      if (mistralKey) availableProviders.add('mistral');

      let preferredCoordinatorId: string | undefined;
      if (modelId === 'supernova') {
        preferredCoordinatorId = 'deepseek:deepseek-flash'; // on the user's own DeepSeek key
      } else if (modelId === 'longxiang') {
        // Kimi K3 holds BOTH coordinator and Builder (LONGXIANG_COORDINATOR_ID
        // / LONGXIANG_BUILDER_ID), on the user's own Moonshot key.
        const tries = ['kimi:kimi-k3', 'kimi-k3'];
        for (const id of tries) {
          if (this.providerRegistry.resolveModel(id)) {
            preferredCoordinatorId = id;
            break;
          }
        }
      }
      // Maestro (Qwen), Aurora (Mistral) and Supernova (DeepSeek coordinating)
      // never use the generic ladder, which seats the strongest key held (Kimi
      // K3, given a Moonshot key).
      const supernovaSeat = this.providerRegistry.resolveModel('deepseek:deepseek-flash');
      const coordinator = modelId === 'auto'
        ? resolveMaestroCoordinator(this.providerRegistry)
        : modelId === 'aurora'
          ? resolveAuroraCoordinator(this.providerRegistry)
        : modelId === 'supernova'
          ? (supernovaSeat?.provider.name === 'deepseek'
              ? { ...supernovaSeat, reason: `${supernovaSeat.model.name} — Supernova coordinator` }
              : null)
          : resolveCoordinatorModel(this.providerRegistry, availableProviders, preferredCoordinatorId);
      const modeLabel = modelId === 'supernova'
        ? 'Supernova'
        : modelId === 'aurora'
          ? 'Aurora'
          : modelId === 'longxiang'
            ? 'Longxiang'
            : 'Maestro';
      if (!coordinator) {
        this.log(`${modeLabel}: no coordinator model available`);
        this.postMessage({ type: 'error', message: modelId === 'auto'
          ? 'Maestro runs on Qwen — add a Qwen key in Settings.'
          : modelId === 'supernova'
            ? 'Supernova runs on DeepSeek and Qwen — add a DeepSeek key in Settings.'
            : modelId === 'aurora'
              ? 'Aurora runs on Mistral — add a Mistral key in Settings.'
            : `${modeLabel} needs at least one configured provider. Add an API key in Settings.` });
        return;
      }

      this.log(`${modeLabel} coordinator: ${coordinator.model.name} (${coordinator.reason})`);
      // Pass the fleet explicitly so the coordinator is built for the mode the
      // user just picked — not the one still persisted in config (written below).
      await this.setupAgent(coordinator.provider, coordinator.model, modelId);

      const config = vscode.workspace.getConfiguration('ava-supernova');
      config.update('activeModel', modelId, vscode.ConfigurationTarget.Global);

      this.updateStatusBar('ready');
      this.postMessage({ type: 'model_switched', modelId, modelName: modeLabel });
      return;
    }

    const resolved = this.providerRegistry.resolveModel(modelId);
    if (!resolved) return;

    await this.setupAgent(resolved.provider, resolved.model);
    // Specific model selected — disable Auto Mode
    this.autoCoordinator = undefined;

    const config = vscode.workspace.getConfiguration('ava-supernova');
    config.update('activeModel', modelId, vscode.ConfigurationTarget.Global);

    this.updateStatusBar('ready');
    this.postMessage({
      type: 'model_switched',
      modelId,
      modelName: resolved.model.name,
    });

    // Recalculate context bar with new model's context window
    this.emitContextUsageFromCurrent();
  }

  /** Compute used/limit/percent from the live conversation + active model
   *  and post a context_usage event. Shared by the model-switch, history-
   *  load, and restore-last code paths so the context bar always matches
   *  what the user sees on screen. */
  private emitContextUsageFromCurrent(): void {
    if (!this.agent || !this.conversation) return;
    // The bar reports the model's view. Measuring the transcript is what
    // made it jump back to the full count after every compaction.
    // The agent's own count and window — the same pair its compression
    // trigger uses (1 Dec 2026), never a second sum here.
    const { used, limit, percent } = this.agent.getContextUsage(this.conversation.getContextMessages());
    this.postMessage({
      type: 'context_usage',
      used,
      limit,
      percent: Math.min(percent, 100),
    });
  }

  private getModelList(): Array<{ id: string; name: string; provider: string; supportsVision?: boolean; available: boolean; fleetKind?: 'cloud' | 'local' | 'mixed' }> {
    // Every model your keys could run — always listed; one whose provider key
    // isn't set renders locked ("Add key", non-selectable) via available:false.
    // There is no account, so there are no platform entries to filter.
    const filtered = this.providerRegistry.listAllPossibleModels();

    const hasQwen = filtered.some(m => m.provider === 'qwen' && m.available);
    const hasDeepSeek = filtered.some(m => m.provider === 'deepseek' && m.available);
    const hasMistral = filtered.some(m => m.provider === 'mistral' && m.available);
    // Moonshot/Kimi — only needed by Longxiang, which is the one fleet with no
    // managed path, so this is a BYOK-only signal by design.
    const hasKimi = filtered.some(m => m.provider === 'kimi' && m.available);

    // Individual models = the vendor catalogue, ALWAYS shown, grouped by their
    // real provider (Mistral under Mistral, Kimi under Kimi — no separate
    // "Platform" section). Dedup by id so a model defined for two providers
    // isn't listed twice.
    const seen = new Set<string>();
    const byokOnly = filtered.filter((m) => {
      if (m.hiddenFromPicker) return false; // superseded (newer version exists) — still routable, just not shown
      if (seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });

    // supportsVision is sent as an EXPLICIT boolean. It used to be spread in
    // only when true, so a text-only model arrived as `undefined` — which the
    // composer reads as "unknown, don't block". The attach gate could
    // therefore never fire and images were sent to blind models. Absent on a
    // ModelDefinition means no vision (the convention across the catalogue),
    // so `=== true` is the honest coercion.
    const modelList: Array<{ id: string; name: string; provider: string; supportsVision?: boolean; available: boolean; lockedReason?: string; fleetKind?: 'cloud' | 'local' | 'mixed' }> =
      byokOnly.map((m) => ({
        id: `${m.provider}:${m.id}`,
        name: m.name,
        provider: m.provider,
        available: m.available,
        supportsVision: m.supportsVision === true,
      }));

    // The orchestrated modes: each is available the moment you hold the keys
    // for its fleet (Maestro=Qwen, Supernova=DeepSeek+Qwen, Aurora=Mistral).
    // Dropdown order: Aurora → Supernova → Maestro (most strategic first).
    // The id stays 'auto' for Maestro for backward compat with saved
    // settings; the display label is "Maestro".
    const maestroAvailable   = hasQwen;
    const supernovaAvailable = hasDeepSeek && hasQwen;
    const auroraAvailable    = hasMistral;
    // The fleets always accept images. Maestro and Aurora have vision-capable
    // coordinators outright; Supernova's coordinator (DeepSeek V4) is blind,
    // but the vision bridge describes the image with a vision model and injects
    // the description, so from the user's side attaching works. Report the
    // EFFECTIVE capability, not the coordinator's raw flag — otherwise we'd
    // strike through a fleet that handles images perfectly well.
    modelList.unshift({ id: 'auto', name: 'Maestro', provider: 'Ava', available: maestroAvailable, supportsVision: true });
    modelList.unshift({ id: 'supernova', name: 'Supernova', provider: 'Ava', available: supernovaAvailable, supportsVision: true });
    // Aurora — behind its launch flag like Longxiang below (dark 6 Oct – 2 Nov
    // 2026). While off it is not pushed at all, rather than pushed-and-greyed.
    if (AURORA_ENABLED) {
      modelList.unshift({ id: 'aurora', name: 'Aurora', provider: 'Ava', available: auroraAvailable, supportsVision: true });
    }
    // Longxiang — the full Moonshot + Qwen + DeepSeek key set. While the
    // launch flag is off it is not pushed at all, rather than pushed-and-
    // greyed — an unavailable row still shows the name, and the fleet is
    // unannounced until K3's weights land.
    if (LONGXIANG_ENABLED) {
      const longxiangAvailable = hasKimi && hasQwen && hasDeepSeek;
      // Name the ONE key still missing, in the same priority order the IDE
      // uses (mode-availability.ts: Moonshot → Qwen → DeepSeek). Listing all
      // three is both too long for the picker's subtitle column and out of
      // step with the IDE, and these two surfaces must read identically.
      // With none of them held, fall through to the shared connect-or-add copy.
      const anyKey = hasKimi || hasQwen || hasDeepSeek;
      const lockedReason = longxiangAvailable || !anyKey
        ? undefined
        : !hasKimi ? 'Add Moonshot key'
        : !hasQwen ? 'Add Qwen key'
        : 'Add DeepSeek key';
      modelList.unshift({ id: 'longxiang', name: 'Longxiang', provider: 'Ava', available: longxiangAvailable, supportsVision: true, lockedReason });
    }

    // Your own fleets (plan 2026-12-09-custom-fleets). One using a local model
    // sits in the Local section; an all-cloud one with the fleets above. A
    // fleet with something blocking it is listed but can't be picked until
    // it's fixed in Settings → Fleets.
    const listed = filtered as ListedModel[];
    for (const f of readCustomFleets()) {
      const check = checkFleet(f, listed);
      const sees = [f.seats.coordinator, f.seats.vision].some((k) => k && this.providerRegistry.resolveModel(k)?.model.supportsVision);
      modelList.push({ id: `fleet:${f.id}`, name: f.name, provider: 'Ava', available: check.ok, supportsVision: sees, fleetKind: fleetKind(f) });
    }

    return modelList;
  }

  /**
   * Ask the saved local servers for models downloaded since Ava last looked;
   * any found are added to the list, and the watcher above then refreshes the
   * picker. Runs when a session starts and when the model list is opened.
   */
  private async refreshLocalModels(known?: Array<{ baseUrl: string; apiKey?: string }>): Promise<void> {
    try {
      const servers = known ?? await localServerConnections(this.context.secrets);
      const { added } = await refreshLocalServers(Object.fromEntries(servers.map((s) => [s.baseUrl, s.apiKey])));
      if (added.length) this.log(`New local models added to the picker: ${added.join(', ')}`);
    } catch (err) {
      this.log(`Local models refresh failed: ${err}`);
    }
  }

  private getActiveModelId(): string | null {
    const config = vscode.workspace.getConfiguration('ava-supernova');
    const saved = config.get<string>('activeModel') || null;
    if (!saved) return null;

    // The saved choice has to be valid UNDER THE CURRENT SOURCE. It was
    // returned verbatim, so flipping Platform -> API Key left whatever was
    // selected still showing as the active model — Maestro sitting there as the
    // running model with no Qwen key behind it, because on Platform it runs on
    // credits and on API Key it needs a key the user may not hold.
    //
    // A selection that cannot run is worse than a changed selection: the first
    // fails at send with no explanation of why THIS model, the second is
    // visible immediately in the picker.
    const list = this.getModelList();
    if (list.some((m) => m.id === saved && m.available)) return saved;

    const fallback = list.find((m) => m.available);
    if (!fallback) return saved;   // nothing is available; leave the choice alone
    this.log(`Active model '${saved}' is unavailable — falling back to '${fallback.id}'`);
    void config.update('activeModel', fallback.id, vscode.ConfigurationTarget.Global);
    return fallback.id;
  }

  /** Build the optional local-embedding service from VS Code settings (opt-in;
   *  off by default → memory search stays on words). Used whenever memory opens
   *  so meaning search is consistent across re-inits. */
  private resolveEmbeddingService() {
    const cfg = vscode.workspace.getConfiguration('ava-supernova');
    return createEmbeddingServiceFromConfig({
      useLocalEmbeddings: cfg.get<boolean>('preferences.useLocalEmbeddings'),
      embeddingModel: cfg.get<string>('preferences.embeddingModel'),
      embeddingBaseUrl: cfg.get<string>('preferences.embeddingBaseUrl'),
    });
  }

  /** Open memory v4 for this project when it is switched on; undefined otherwise. Never throws. */
  private async openMemorySession(): Promise<MemorySession | undefined> {
    const root = memoryV4Root();
    if (!root) return undefined;
    try {
      // First start after the update: the old memory comes across once, free.
      await ensureOldMemoryImported(new AvaMemory({ root }), AVA_HOME, (m) => this.log(m));
      const session = await MemorySession.open({ root, projectPath: this.projectRoot ?? null, embeddingService: this.resolveEmbeddingService(), profileHome: this.accountScopedDir });
      this.log(`memory: open (${root})${session.project ? `, project ${session.project.name}` : ''}`);
      return session;
    } catch (err) {
      this.log(`memory: could not open ${root}: ${err instanceof Error ? err.message : String(err)}`);
      return undefined;
    }
  }

  private async buildCurrentSystemPrompt(): Promise<string> {
    const session = await this.memorySessionReady;
    let coreMemory: string | undefined;
    try { coreMemory = (await session?.sessionBlock()) || undefined; } catch { /* memory is optional */ }
    return buildCurrentSystemPromptFn({
      coreMemory,
      userName: this.getLocalUserName(),
      taskManager: this.taskManager,
      journalManager: this.journalManager,
      projectInstructions: this.projectInstructions,
      projectRoot: this.projectRoot,
      decisionsState: this.decisionsState,
      activeModelDef: this.activeModelDef,
      currentLocale: this.currentLocale,
      permissionMode: this.getPermissionMode(),
      globalDir: this.accountScopedDir,
      log: (msg) => this.log(msg),
    });
  }

  // ── Session Persistence ───────────────────────────────────────────────────

  private setLastConversationId(id: string | undefined): Thenable<void> {
    return this.history.setLastConversationId(id);
  }

  /** Save the running turn's chat, and remember it as the one its surface
   *  reopens. The main chat and each room keep their own: a room turn must
   *  never become what the main chat reopens into. Both writes awaited — a
   *  window closed right after a turn otherwise kept the transcript and lost
   *  the pointer to it. */
  private async saveTurn(surface: 'main' | RoomSurface, courseId?: string): Promise<void> {
    if (!this.conversation || this.conversation.getMessages().length <= 1) return;
    await this.historyManager.saveConversation(this.conversation);
    if (surface === 'main') await this.setLastConversationId(this.conversation.id);
    else await this.history.setRoomConversationId(roomThreadKey(surface, courseId), this.conversation.id);
  }

  // ── Room threads ──────────────────────────────────────────────────────────

  private getRoomConversation(surface: RoomSurface, courseId?: string): Conversation | undefined {
    if (surface === 'health') return this.healthConversation;
    if (surface === 'design') return this.designConversation;
    if (surface === 'learning') return this.learningConversations.get(courseId ?? LEARNING_LOBBY);
    return this.brainstormConversations.get(courseId ?? '__none__');
  }

  private setRoomConversation(surface: RoomSurface, courseId: string | undefined, conversation: Conversation | undefined): void {
    if (surface === 'health') { this.healthConversation = conversation; return; }
    if (surface === 'design') { this.designConversation = conversation; return; }
    const threads = surface === 'learning' ? this.learningConversations : this.brainstormConversations;
    const key = courseId ?? (surface === 'learning' ? LEARNING_LOBBY : '__none__');
    if (conversation) threads.set(key, conversation); else threads.delete(key);
  }

  /** Room threads being read from disk, so a room opening and a first message
   *  sent at the same moment end up in one chat. */
  private openingRooms = new Map<string, Promise<Conversation | undefined>>();

  /** The room's thread: the live one, else the saved one. Undefined when it has none. */
  private openRoomConversation(surface: RoomSurface, courseId?: string): Promise<Conversation | undefined> {
    const live = this.getRoomConversation(surface, courseId);
    if (live) return Promise.resolve(live);
    const key = roomThreadKey(surface, courseId);
    const opening = this.openingRooms.get(key);
    if (opening) return opening;
    const work = (async () => {
      try {
        await this.projectContextReady;
        const saved = await this.history.loadRoom(surface, courseId);
        // One picked from History meanwhile wins.
        const current = this.getRoomConversation(surface, courseId);
        if (current) return current;
        if (saved) {
          this.setRoomConversation(surface, courseId, saved);
          this.log(`Room chat reopened: ${key} (${saved.getMessages().length} messages)`);
        }
        return saved;
      } catch (err) {
        this.log(`Room chat ${key} could not be reopened: ${err instanceof Error ? err.message : String(err)}`);
        return undefined;
      } finally {
        this.openingRooms.delete(key);
      }
    })();
    this.openingRooms.set(key, work);
    return work;
  }

  private async restoreLastConversation(): Promise<void> {
    return this.history.restoreLast();
  }

  // ── History ──────────────────────────────────────────────────────────────────

  private async sendHistoryList(): Promise<void> {
    return this.history.sendList();
  }

  private async loadConversation(conversationId: string): Promise<void> {
    return this.history.load(conversationId);
  }

  private async deleteConversation(conversationId: string): Promise<void> {
    return this.history.delete(conversationId);
  }

  private async searchHistory(query: string): Promise<void> {
    return this.history.search(query);
  }

  private async renameConversation(conversationId: string, newTitle: string): Promise<void> {
    return this.history.rename(conversationId, newTitle);
  }

  private async pinConversation(conversationId: string, pinned: boolean): Promise<void> {
    return this.history.pin(conversationId, pinned);
  }

  private async exportConversation(conversationId: string, format: 'markdown' | 'json'): Promise<void> {
    return this.history.export(conversationId, format);
  }

  private async sendTodayTasks(): Promise<void> {
    if (!this.taskManager) return;
    try {
      const todayTasks = await this.taskManager.getTodayTasks();
      this.postMessage({
        type: 'today_tasks',
        tasks: todayTasks.map(t => this.toTodayTaskUI(t)),
      });
    } catch {
      this.postMessage({ type: 'today_tasks', tasks: [] });
    }
  }

  /** Send all active tasks (todo + in-progress) for the "All" toggle. */
  /**
   * Push the project's decision records to the webview.
   *
   * Logs the root it read and the count it found, always. An empty Plans tab
   * has four possible causes — wrong project root, no Decisions folder, a
   * message that never arrived, or a genuinely empty records/ — and they look
   * identical from the outside. One line in the output channel tells them
   * apart, which beats another round of guessing at it.
   */
  /**
   * Documents and spreadsheets in the project, for the workspace picker.
   *
   * Deliberately narrow: the same roots the Library already treats as document
   * homes, one level of nesting, and a hard cap. This is a picker, not an
   * indexer — someone with a node_modules folder should not wait on a full
   * tree walk to open a README.
   */
  private async sendDocumentList(): Promise<void> {
    const root = this.projectRoot;
    if (!root) { this.postMessage({ type: 'document_list', documents: [] }); return; }
    const EXTS = new Set(['.md', '.txt', '.rtf', '.csv']);
    const ROOTS = ['documents', 'images', join('.ava', 'creative'), '.'];
    const out: Array<{ path: string; name: string; relPath: string; modifiedAt?: number }> = [];
    try {
      const fsp = await import('node:fs/promises');
      for (const rel of ROOTS) {
        const dir = join(root, rel);
        let entries: import('node:fs').Dirent[];
        try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
        for (const ent of entries) {
          if (out.length >= 400) break;
          if (!ent.isFile() || ent.name.startsWith('.')) continue;
          if (!EXTS.has(extname(ent.name).toLowerCase())) continue;
          const abs = join(dir, ent.name);
          let modifiedAt: number | undefined;
          try { modifiedAt = (await fsp.stat(abs)).mtimeMs; } catch { /* keep it without metadata */ }
          out.push({
            path: abs,
            name: ent.name,
            relPath: relative(root, abs).replace(/\\/g, '/'),
            modifiedAt,
          });
        }
      }
    } catch (err) {
      this.log(`[document] list failed: ${err}`);
    }
    // De-duplicate: '.' overlaps nothing today, but a future root might.
    const seen = new Set<string>();
    const unique = out.filter((d) => (seen.has(d.path) ? false : (seen.add(d.path), true)));
    this.log(`[document] listed ${unique.length} document(s) under ${root}`);
    this.postMessage({ type: 'document_list', documents: unique });
  }

  private async sendPlanRecords(): Promise<void> {
    try {
      const records = await listPlanRecords(this.projectRoot);
      this.log(`[decisions] projectRoot=${this.projectRoot ?? '(none)'} records=${records.length}`);
      this.postMessage({ type: 'plan_records', records });
    } catch (err) {
      this.log(`[decisions] list failed for ${this.projectRoot ?? '(none)'}: ${err}`);
      this.postMessage({ type: 'plan_records', records: [] });
    }
  }

  private async sendAllTasks(): Promise<void> {
    if (!this.taskManager) return;
    try {
      const all = await this.taskManager.listTasks({ status: ['todo', 'in-progress'] });
      this.postMessage({
        type: 'all_tasks',
        tasks: all.map(t => this.toTodayTaskUI(t)),
        // The panel's Project / Personal switch names the open project.
        projectName: this.projectRoot ? basename(this.projectRoot) : null,
      });
    } catch {
      this.postMessage({ type: 'all_tasks', tasks: [], projectName: this.projectRoot ? basename(this.projectRoot) : null });
    }
  }

  /** Open the account-scoped tasks folder on disk (mirror of the Library's
   *  "Open save folder"). Lands at `<scoped>/tasks`. */
  private async openTasksFolder(): Promise<void> {
    try {
      const dir = join(this.accountScopedDir, 'tasks');
      const fs = await import('node:fs/promises');
      await fs.mkdir(dir, { recursive: true }).catch(() => {});
      await vscode.env.openExternal(vscode.Uri.file(dir));
    } catch { /* best-effort */ }
  }

  /** Create a task the user accepted from a task_suggest card. On the open
   *  project's list when she marked it project work (a plan's task tree, a
   *  build order), otherwise the personal list. Source 'ava' (she proposed
   *  it, they accepted). Refreshes the panel. */
  private async createSuggestedTask(p: Record<string, unknown>): Promise<string> {
    if (!this.taskManager) return 'Task manager unavailable.';
    const title = String(p.title ?? '').trim();
    if (!title) return 'No task title.';
    type AddOpts = Parameters<TaskManager['addTask']>[0];
    await this.taskManager.addTask({
      title,
      description: p.description as string | undefined,
      priority: (p.priority as AddOpts['priority']) ?? 'medium',
      category: (p.category as AddOpts['category']) ?? 'personal',
      dueDate: p.due_date as string | undefined,
      dueTime: p.due_time as string | undefined,
      reminderLead: p.reminder_lead as AddOpts['reminderLead'],
      recurrence: (p.recurrence as AddOpts['recurrence']) ?? 'none',
      subtasks: Array.isArray(p.subtasks)
        ? (p.subtasks as string[]).map((t) => ({ id: crypto.randomUUID(), title: t, done: false }))
        : undefined,
      scope: p.for_project === true ? 'project' : 'global',
      source: 'ava',
    });
    await this.sendTodayTasks();
    await this.sendAllTasks();
    return `Added "${title}" to their tasks.`;
  }

  /** Map a core TaskEntry to the panel's TodayTaskUI (carries the rich fields). */
  private toTodayTaskUI(t: import('@ava/core').TaskEntry): import('./dashboard-message-types').TodayTaskUI {
    return {
      id: t.id,
      title: t.title,
      description: t.description,
      priority: t.priority,
      status: t.status === 'archived' ? 'done' as const : (t.status as 'todo' | 'in-progress' | 'done'),
      dueDate: t.dueDate,
      dueTime: t.dueTime,
      category: t.category,
      recurrence: t.recurrence,
      reminderLead: t.reminderLead,
      subtasks: t.subtasks?.map(s => ({ id: s.id, title: s.title, done: s.done })),
      context: t.context,
      // Set only on the open project's tasks: the panel lists them first,
      // under the project's name, then the personal ones.
      ...(t.projectId ? { projectName: t.project } : {}),
    };
  }

  /** Send completed Ava tasks from this project's store. */
  private async sendAvaCompletedTasks(): Promise<void> {
    if (!this.taskManager) return;
    try {
      const all = await this.taskManager.listTasks({ status: ['done'], source: 'ava', includeArchived: false });
      // Sort newest first, cap at 50
      const sorted = all
        .filter(t => t.completedAt)
        .sort((a, b) => new Date(b.completedAt!).getTime() - new Date(a.completedAt!).getTime())
        .slice(0, 50);
      this.postMessage({
        type: 'ava_completed_tasks',
        tasks: sorted.map(t => ({
          id: t.id,
          title: t.title,
          completedAt: t.completedAt!,
        })),
      });
    } catch {
      this.postMessage({ type: 'ava_completed_tasks', tasks: [] });
    }
  }

  /** After "Delete all memories": reopen memory for this project (its record was forgotten). */
  public async reopenMemory(): Promise<void> {
    this.memorySessionReady = this.openMemorySession();
    const session = await this.memorySessionReady;
    if (this.sharedState) this.sharedState.memorySession = session;
  }

  // ── Feedback Rating ──────────────────────────────────────────────────────────

  private async handleRateMessage(message: {
    messageId: string;
    rating: 'up' | 'down';
    reason?: string;
    note?: string;
    model?: string;
    mode?: string;
  }): Promise<void> {
    const entry = {
      messageId: message.messageId,
      rating: message.rating,
      // A stable code ('too-verbose'), NOT the translated label the user saw.
      // Sending the label meant one complaint counted as several -- one per
      // language it happened to be reported in.
      reason: message.reason,
      note: message.note,
      model: this.activeModelDef?.id ?? message.model ?? 'unknown',
      mode: message.mode ?? 'code',
      timestamp: new Date().toISOString(),
      conversationId: this.conversation?.id ?? null,
    };

    // Kept on this computer and learned from. Nothing is sent anywhere:
    // Shared Learning was removed on 14 Dec 2026.
    await recordFeedback(AVA_HOME, entry);
    this.log(`Feedback saved: ${message.rating}${message.reason ? ` (${message.reason})` : ''}`);
  }

  // ── Message Handling ─────────────────────────────────────────────────────────

  private async handleWebviewMessage(message: WebviewToExtMessage): Promise<void> {
    switch (message.type) {
      case 'webview_ready':
        await this.initializeSession();
        await this.restoreLastConversation();
        break;

      case 'pong':
        this.handlePong();
        break;

      case 'send_message':
        await this.handleUserMessage(message.text, message.mode, message.attachments, { surface: message.surface, courseId: message.courseId, talk: message.talk });
        break;

      case 'palette_intent':
        await this.handlePaletteIntent(message.tool, message.action, message.mode, message.surface, message.courseId);
        break;

      case 'retry_after_error':
        // Repair the live conversation BEFORE issuing another request.
        // A 400 typically leaves orphan tool_calls or mismatched tool
        // results in history — sending an untouched retry would just
        // hit the same 400. Agent.repairMessages runs fixToolPairing
        // on the stored messages and replaces them with the cleaned
        // set, so the next request goes out in a legal shape.
        if (this.agent && this.conversation) {
          const before = this.conversation.getMessages();
          const repaired = this.agent.repairMessages(before);
          if (repaired.length !== before.length) {
            this.log(`retry_after_error: conversation repaired — ${before.length} → ${repaired.length} messages`);
            this.conversation.setMessages(repaired);
          }
        }
        // Intentionally no user text — Retry is "try the last turn again
        // with a clean state", not "inject a new user message". Passing
        // an empty string would break handleUserMessage's validation, so
        // pass a low-signal instruction the model can ignore if the
        // prior turn already has a user message to continue from.
        await this.handleUserMessage('continue', message.mode);
        break;

      case 'tool_confirmation_response':
        this.handleConfirmationResponse(message.confirmationId, message.approved, message.alwaysAllowCategory, message.planSelection, message.userResponse);
        break;

      case 'switch_model':
        this.setActiveModel(message.modelId);
        break;

      case 'refresh_local_models':
        void this.refreshLocalModels();
        break;

      case 'clear_chat':
        // Lane-aware: a room (Health / Learning) clears ONLY its own thread
        // (drop its conversation so the next room turn rebuilds it fresh); the
        // main chat is untouched. Default (no surface) clears the main chat.
        // Recorded as cleared, so the room does not reopen it next time.
        if (message.surface && message.surface !== 'main') {
          this.setRoomConversation(message.surface, message.courseId, undefined);
          await this.history?.setRoomConversationId(roomThreadKey(message.surface, message.courseId), null);
        } else {
          this.clearChat();
        }
        break;

      case 'restore_room': {
        const conversation = await this.openRoomConversation(message.surface, message.courseId);
        if (conversation) this.history.showRoom(message.surface, message.courseId, conversation);
        break;
      }

      case 'cancel':
        this.cancelRun();
        break;

      case 'interrupt':
        this.interruptRun().catch(() => {});
        break;

      case 'open_dashboard':
        vscode.commands.executeCommand('ava-supernova.openDashboard');
        break;

      // Your locally-set avatar. Same file DashboardPanel saves to, so the
      // chat and the dashboard sidebar cannot show different pictures.
      case 'get_user_avatar': {
        try {
          const fs = await import('node:fs/promises');
          const { join } = await import('node:path');
          const { homedir } = await import('node:os');
          const dataUrl = await fs.readFile(join(homedir(), '.ava', 'avatar.dat'), 'utf-8');
          this.postMessage({
            type: 'user_avatar_loaded',
            dataUrl: dataUrl.startsWith('data:image/') ? dataUrl : null,
          } as never);
        } catch {
          // No avatar set — the account picture, or the initials, still apply.
          this.postMessage({ type: 'user_avatar_loaded', dataUrl: null } as never);
        }
        break;
      }

      // Footprint for the chat header chip. Same scanner the dashboard uses,
      // so the two surfaces cannot report different totals.
      case 'get_storage_scan': {
        try {
          const { scanStorage } = await import('./storage-scan.js');
          const scan = await scanStorage(AVA_HOME);
          this.postMessage({ type: 'storage_scan_loaded', scan } as never);
        } catch { /* a footprint we cannot read is not worth an error */ }
        break;
      }

      case 'mark_onboarded':
        await this.context.globalState.update('ava.onboardedV1', true);
        break;

      case 'open_dashboard_page':
        // Open the dashboard and hand off which page to jump to — the
        // welcome modal's shortcuts route through here so "Open docs" /
        // "Creative Studio" / "Settings" take the user straight there.
        // The page used to be written to globalState and never read, so these
        // links only opened the dashboard. Now the panel shows it once ready.
        DashboardPanel.openPage(this.extensionUri, this.context, this, message.page, message.primer, message.room);
        break;

      case 'open_docs':
        vscode.commands.executeCommand('ava-supernova.openDocs');
        break;

      case 'request_history':
        await this.sendHistoryList();
        break;

      case 'load_conversation':
        await this.loadConversation(message.conversationId);
        break;

      case 'delete_conversation':
        await this.deleteConversation(message.conversationId);
        break;

      case 'search_history':
        await this.searchHistory(message.query);
        break;

      case 'rename_conversation':
        await this.renameConversation(message.conversationId, message.newTitle);
        break;

      case 'pin_conversation':
        await this.pinConversation(message.conversationId, message.pinned);
        break;

      case 'export_conversation':
        await this.exportConversation(message.conversationId, message.format);
        break;

      case 'new_chat':
        await this.newChat();
        break;

      case 'compress_context':
        await this.handleCompressContext();
        break;


      // The Plans tab. Read on demand rather than pushed: the Decisions
      // folder is the user's to edit by hand, so a cached list would go stale
      // the moment they did — and a record they wrote themselves should appear
      // exactly like one Ava wrote.
      case 'list_plan_records':
        await this.sendPlanRecords();
        break;

      case 'open_plan_record':
        try {
          const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(message.path));
          await vscode.window.showTextDocument(doc, { preview: true });
        } catch (err) {
          this.log(`[decisions] could not open ${message.path}: ${err}`);
        }
        break;

      case 'list_documents':
        await this.sendDocumentList();
        break;

      // The escape hatch for a document outside the scanned roots. The
      // webview has no file dialog of its own, so the host opens one.
      case 'browse_document': {
        const picked = await vscode.window.showOpenDialog({
          canSelectMany: false,
          openLabel: 'Open in workspace',
          filters: { Documents: ['md', 'txt', 'rtf', 'csv'] },
        });
        const file = picked?.[0];
        if (!file) { this.postMessage({ type: 'document_picked', doc: null }); break; }
        const abs = file.fsPath;
        this.postMessage({
          type: 'document_picked',
          doc: {
            path: abs,
            name: abs.split(/[\\/]/).pop() || abs,
            relPath: this.projectRoot ? relative(this.projectRoot, abs) : abs,
          },
        });
        break;
      }

      case 'set_open_document':
        this.openDocumentPath = message.path ?? undefined;
        // Closing clears the edited flag too — a warning about a document
        // that is no longer on screen is just noise.
        if (!message.path) this.openDocumentEdited = undefined;
        break;

      // ── The document workspace ────────────────────────────────────────
      // The webview cannot touch the filesystem, so every read and write comes
      // through here. A document that has moved or been deleted answers with
      // `ok: false` rather than throwing — the pane says so quietly instead of
      // putting a dialog in front of someone who had forgotten it was open.
      case 'read_document':
        try {
          const body = await readFile(message.path, 'utf-8');
          this.postMessage({ type: 'document_body', path: message.path, content: body, ok: true });
        } catch (err) {
          this.log(`[document] read failed for ${message.path}: ${err}`);
          this.postMessage({ type: 'document_body', path: message.path, content: '', ok: false });
        }
        break;

      case 'view_document': {
        // The document viewer, in its own tab (Documents 1.0 Part 4). Only a
        // file inside the open project.
        const root = this.projectRoot;
        const abs = message.path ? require('node:path').resolve(message.path) as string : '';
        const rel = root && abs ? require('node:path').relative(root, abs) as string : '..';
        if (!abs || rel.startsWith('..') || require('node:path').isAbsolute(rel)) {
          this.log(`[document] view refused outside the project: ${message.path}`);
          break;
        }
        DocumentViewerPanel.show(this.extensionUri, abs, { projectRoot: root, locale: this.currentLocale });
        break;
      }

      case 'write_document':
        try {
          const fsp = await import('node:fs/promises');
          await fsp.writeFile(message.path, message.content, 'utf-8');
          // Only now is it true. Telling Ava before the bytes land would send
          // her to re-read a file that still holds the old text.
          this.openDocumentEdited = message.path;
          this.postMessage({ type: 'document_saved', path: message.path, ok: true });
        } catch (err) {
          this.log(`[document] write failed for ${message.path}: ${err}`);
          this.postMessage({ type: 'document_saved', path: message.path, ok: false });
        }
        break;

      case 'refresh_history':
        // History is local-only — "refresh" just re-reads from disk so
        // the UI picks up any conversations the agent saved between
        // tab opens. No cloud pull.
        try {
          await this.sendHistoryList();
          this.postMessage({ type: 'history_refreshed', count: 0 });
        } catch (err) {
          this.log(`[history] refresh failed: ${err}`);
          this.postMessage({ type: 'history_refreshed', count: 0, error: String(err) });
        }
        break;

      case 'request_today_tasks':
        await this.sendTodayTasks();
        await this.sendAllTasks();
        await this.sendAvaCompletedTasks();
        break;

      case 'request_all_tasks':
        await this.sendAllTasks();
        break;

      case 'toggle_task':
        if (this.taskManager && message.taskId) {
          // Real toggle — un-checking a done task restores it to todo.
          const existing = await this.taskManager.getTask(message.taskId);
          if (existing?.status === 'done') {
            await this.taskManager.updateTask(message.taskId, { status: 'todo' });
          } else {
            await this.taskManager.completeTask(message.taskId);
          }
          await this.sendTodayTasks();
          await this.sendAllTasks();
        }
        break;

      case 'panel_create_task':
        if (this.taskManager && message.title) {
          type AddOpts = Parameters<TaskManager['addTask']>[0];
          await this.taskManager.addTask({
            title: message.title,
            description: message.description,
            priority: (message.priority as AddOpts['priority']) ?? 'medium',
            category: (message.category as AddOpts['category']) ?? 'personal',
            dueDate: message.due_date,
            dueTime: message.due_time,
            reminderLead: message.reminder_lead as AddOpts['reminderLead'],
            subtasks: message.subtasks?.map((title: string) => ({ id: crypto.randomUUID(), title, done: false })),
            recurrence: (message.recurrence as AddOpts['recurrence']) ?? 'none',
            // The list his panel is showing (30 Nov 2026): Project or Personal.
            // With no project open it goes to the personal list either way —
            // TaskManager does that itself, so nothing is orphaned (the reason
            // this used to be forced global).
            scope: message.scope === 'personal' ? 'global' : 'project',
            source: 'user',
          });
          await this.sendTodayTasks();
          await this.sendAllTasks();
        }
        break;

      case 'panel_update_task':
        if (this.taskManager && message.taskId) {
          type UpdOpts = Parameters<TaskManager['updateTask']>[1];
          const u = (message.updates ?? {}) as Record<string, unknown>;
          const updates: UpdOpts = {};
          if (u.title !== undefined) updates.title = u.title as string;
          if (u.description !== undefined) updates.description = u.description as string;
          if (u.priority !== undefined) updates.priority = u.priority as UpdOpts['priority'];
          if (u.category !== undefined) updates.category = u.category as string;
          if (u.due_date !== undefined) updates.dueDate = u.due_date as string;
          if (u.due_time !== undefined) updates.dueTime = u.due_time as string;
          if (u.recurrence !== undefined) updates.recurrence = u.recurrence as UpdOpts['recurrence'];
          if (u.reminder_lead !== undefined) updates.reminderLead = u.reminder_lead as UpdOpts['reminderLead'];
          await this.taskManager.updateTask(message.taskId, updates);
          await this.sendTodayTasks();
          await this.sendAllTasks();
        }
        break;

      case 'toggle_subtask':
        if (this.taskManager && message.taskId && message.subtaskId) {
          await this.taskManager.toggleSubtask(message.taskId, message.subtaskId);
          await this.sendTodayTasks();
          await this.sendAllTasks();
        }
        break;

      case 'open_tasks_folder':
        await this.openTasksFolder();
        break;

      case 'rate_message':
        await this.handleRateMessage(message);
        break;

      case 'accept_consent': {
        // Consent is recorded on this machine only — there is no account to record it against.
        await this.context.globalState.update('ava.consentAccepted', new Date().toISOString());
        void markShared({ consent: true }).catch(() => {});
        this.log('User accepted Terms of Service and Privacy Policy');
        break;
      }

    }
  }

  /**
   * Command palette — the user clicked a palette button, which delivers a
   * pre-classified intent. Build the directive and run it as a turn: Ava
   * receives the confirmed intent (no intent detection needed) while the
   * chat shows the user a short clean label instead of the raw directive.
   */
  private async handlePaletteIntent(tool: PaletteTool, action: string, mode: AvaMode, surface?: 'main' | 'health' | 'learning' | 'design' | 'brainstorm', courseId?: string): Promise<void> {
    // Ask Ava from the plan wizard arrives already IN the health room. The
    // palette's version tells her to open that room; this one is for inside
    // it, shared with the IDE (core health/room-directives).
    const built = tool === 'plans' && surface === 'health' && (action === 'meal' || action === 'fitness' || action === 'combined')
      ? healthRoomPlanDirective(action)
      : buildPaletteDirective(tool, action);
    if (!built) {
      this.log(`handlePaletteIntent: unknown palette intent "${tool}.${action}" — ignored`);
      return;
    }
    this.log(`handlePaletteIntent: ${tool}.${action} (mode=${mode}, surface=${surface ?? 'main'})`);
    await this.handleUserMessage(built.directive, mode, undefined, { displayText: built.label, surface, courseId });
  }

  private async handleUserMessage(
    text: string,
    mode: AvaMode = 'code',
    attachments?: Array<{ type: 'image'; data: string; name: string }>,
    options?: { displayText?: string; surface?: 'main' | 'health' | 'learning' | 'design' | 'brainstorm'; courseId?: string; talk?: boolean },
  ): Promise<void> {
    this.log(`handleUserMessage called: text="${text.slice(0, 40)}", mode=${mode}`);
    // The Talk switch lives in Code mode and in three rooms: the Creative
    // Studio, Learning (Talk | Learn) and Health (Talk | Plan). Every other
    // mode already decides for itself whether it builds.
    const talk = (mode === 'code' || mode === 'design' || mode === 'teach' || mode === 'health') && options?.talk === true;

    // Guard against empty / whitespace-only sends.
    //
    // Multiple webview paths can post send_message events — the main input
    // area, the Continue button, suggestion buttons, the dashboard chat
    // surface, and programmatic callbacks. Only InputArea's manual path
    // explicitly blocks empty sends; every other path is a potential source
    // of an accidentally-empty text field (missing i18n key, race on state
    // loading, stale IPC payload). If any of them fire with empty text, the
    // agent gets a blank user turn and responds "did you mean to send
    // something?" — the "blonde moment" failure.
    //
    // Allow attachment-only sends through — the webview substitutes '(image)'
    // when text is empty in that case, so we check the trimmed text here.
    const hasAttachments = (attachments?.length ?? 0) > 0;
    if ((typeof text !== 'string' || text.trim().length === 0) && !hasAttachments) {
      this.log(`handleUserMessage: dropping empty send (no text, no attachments) — likely a spurious programmatic event`);
      return;
    }

    // Input validation
    if (text.length > 100_000) {
      this.postMessage({ type: 'error', message: 'Message too long (max 100K characters).' });
      return;
    }
    const totalAttachmentSize = attachments?.reduce((sum, a) => sum + a.data.length, 0) ?? 0;
    if (totalAttachmentSize > 50 * 1024 * 1024) {
      this.postMessage({ type: 'error', message: 'Attachments too large (max 50MB total).' });
      return;
    }

    if (!this.agent || !this.conversation) {
      this.log('handleUserMessage: no agent or conversation — needs setup');
      this.postMessage({
        type: 'error',
        message: 'No model configured.',
        code: 'setup',
        suggestion: 'Open Settings and add an API key for at least one provider, then select a model.',
      });
      return;
    }

    if (this.isRunning) {
      const images = attachments?.map((a) => a.data);
      const ackImages = images?.length ? { images } : {};
      // Echo the user's text so they always see what they typed land, then
      // act on it. (The dedicated interjection_ack type was never wired into
      // the webview reducer, so it silently disappeared — user_message_ack is.)
      const echo = () => this.postMessage({ type: 'user_message_ack', text: options?.displayText ?? text, ...ackImages });
      const halt = haltIntent(text);

      // "stop / abort / leave it / enough" — emergency brake. Abort now, even
      // mid-step. Same as the Stop button.
      if (halt === 'stop') {
        this.log(`handleUserMessage: mid-run STOP — "${text.slice(0, 80)}"`);
        echo();
        this.cancelRun();
        return;
      }

      // "wait / pause / hold on" — gentle hold. Let the current step finish,
      // then stop cleanly at the next boundary, so she's never pulled out
      // mid-write. Graceful pause is wired on the plain Agent; in team mode
      // (AutoCoordinator) fall back to the hard stop until per-sub-agent pause
      // lands.
      if (halt === 'pause') {
        this.log(`handleUserMessage: mid-run PAUSE — "${text.slice(0, 80)}"`);
        echo();
        if (!this.autoCoordinator && this.agent) {
          this.agent.requestPause();
        } else {
          this.cancelRun();
        }
        return;
      }

      // Anything else is added context — forward to whichever runner is
      // executing right now. AutoCoordinator's inject() routes to the active
      // sub-agent (planning task agent or current Builder); plain Agent's
      // inject() queues into its own pendingInterjections, drained at the next
      // step boundary so it folds in without interrupting a mid-write.
      const runner = this.autoCoordinator || this.agent;
      if (runner) {
        this.log(`handleUserMessage: injecting interjection — "${text.slice(0, 80)}"`);
        // The Talk switch counts mid-build too, from her next step: Code's for
        // a main-chat run, a room's for a run in that room.
        const ownSwitch = (mode === 'code' && this.activeLane === 'main') || (mode === 'design' && this.activeLane === 'design')
          || (mode === 'teach' && this.activeLane === 'learning') || (mode === 'health' && this.activeLane === 'health');
        runner.inject(text, ownSwitch ? talk : undefined);
        echo();
      }
      return;
    }
    this.isRunning = true;
    (this.autoCoordinator || this.agent)?.setTalkSwitch(null); // this turn's own mode says where the switch stands
    // The session is alive again — do not reflect mid-flow.
    this.cancelIdleReflection();
    this.runAbortController = new AbortController();

    // Lane swap — point the single run pipeline at the right conversation
    // thread for this turn. For a health-room turn we run against the health
    // thread and restore the main thread in the finally. The isRunning guard
    // above guarantees no overlapping turn, so a pointer swap is safe and
    // avoids re-threading 40 `this.conversation` call sites. activeLane (set
    // here, cleared in finally) tags outbound events to the right surface.
    const surface = options?.surface ?? 'main';
    this.activeLane = surface;
    const mainConversation = this.conversation;
    if (surface !== 'main') {
      // Every room shares the same agent + global memory as the main chat (so
      // Ava is never blind to room work), just its own thread. The saved one is
      // carried on when there is one: without that, the first message after a
      // restart started a new chat under the old one's bubbles.
      let conv = await this.openRoomConversation(surface, options?.courseId);
      if (!conv) {
        conv = new Conversation();
        conv.setSystemPrompt(await this.buildCurrentSystemPrompt());
        this.setRoomConversation(surface, options?.courseId, conv);
      }
      this.conversation = conv;
    }

    // Clear per-turn flags before the turn starts. The Conductor-gate
    // dedupe only applies within a single turn — a fresh user message
    // must re-earn the skip on its own.
    if (this.sharedState) {
      this.sharedState.conductorSynthesizedThisTurn = false;
    }
    this.journalSession.messages += 1;
    this.pendingTurnError = null;
    this.updateStatusBar('busy');

    const docContext = this.openDocumentContext();
    // In the Brainstorm room, Ava is told which brainstorm this thread is and what's in it.
    const roomContext = options?.surface === 'brainstorm' && options.courseId
      ? await brainstormRoomContext(options.courseId).catch(() => undefined) : undefined;
    // In the room, the prompt is the room's even when its brainstorm can't be read.
    const brainstormRoom = options?.surface === 'brainstorm'
      ? (roomContext ?? 'This conversation is in the Brainstorm room.') : roomContext;
    const userText = await this.applyModePrefix(
      docContext ? `${docContext}` + '\n\n' + `${text}` : text,
      mode,
      talk,
      brainstormRoom,
    );
    this.log(`User message (mode=${mode}): "${text.slice(0, 80)}${text.length > 80 ? '...' : ''}"`);

    if (attachments && attachments.length > 0) {
      const contentParts: ContentPart[] = [
        { type: 'text', text: userText },
        ...attachments.map((a) => ({
          type: 'image_url' as const,
          image_url: { url: a.data },
        })),
      ];
      this.conversation.addUserMessage(contentParts);
    } else {
      this.conversation.addUserMessage(userText);
    }
    const images = attachments?.map((a) => a.data);
    this.postMessage({ type: 'user_message_ack', text: options?.displayText ?? text, ...(images?.length ? { images } : {}) });

    // Inject memory brief — but only in non-coding modes.
    // In Work mode (code), every-turn memory injection consumes context
    // that should go to reading code and reasoning. The model still has
    // the memory_recall tool available — it can pull memories on demand
    // when it actually needs them. In Chat/Teach/Plan/Brainstorm/Security
    // modes, memory briefs genuinely help (personal context, learning
    // history, project decisions).
    // Memory v4: the app's own lookup for this message, in EVERY mode (Code
    // included), and no second model call. Same [Memory Brief] label, so the
    // history code that strips stale primers handles it unchanged.
    const memorySession = await this.memorySessionReady;
    if (memorySession) {
      try {
        const block = await memorySession.messageBlock(text);
        if (block) {
          const msgs = this.conversation!.getMessages();
          msgs.push({ role: 'system' as const, content: `[Memory Brief]\n${block}` });
          this.conversation!.setMessages(msgs);
        }
      } catch { /* non-fatal — memory is optional */ }
    }
    // One of her own rooms or features named in the main chat: the matching
    // docs go beside the message, like the memories. Mirrored in the IDE.
    if ((options?.surface ?? 'main') === 'main') {
      try {
        if (addPlatformDocs(this.conversation, text)) this.log('Platform docs added for this message');
      } catch { /* non-fatal — she still has docs_lookup */ }
    }
    let streamStarted = false;
    let deltaCount = 0;
    let thinkingDeltaCount = 0;

    // Track tool call failures for auto-learning from retries
    const toolFailures = new Map<string, { name: string; args: string; error: string }>();

    const onEvent = (event: AgentEvent): void => {
      switch (event.type) {
        case 'stream_start':
          streamStarted = true;
          deltaCount = 0;
          thinkingDeltaCount = 0;
          this.postMessage({ type: 'stream_start' });
          this.log('Stream started');
          break;
        case 'thinking_delta':
          thinkingDeltaCount++;
          this.postMessage({ type: 'thinking_delta', content: event.content });
          break;
        case 'stream_delta':
          deltaCount++;
          this.postMessage({ type: 'stream_delta', content: event.content });
          break;
        case 'stream_end':
          this.postMessage({ type: 'stream_end' });
          this.log(`Stream ended (${deltaCount} content deltas, ${thinkingDeltaCount} thinking deltas)`);
          break;
        case 'tool_call_start': {
          // Silent tools — don't show in UI
          if (!AvaViewProvider.SILENT_TOOLS.has(event.toolCall.function.name)) {
            this.postMessage({
              type: 'tool_call_start',
              toolCall: {
                id: event.toolCall.id,
                name: event.toolCall.function.name,
                arguments: event.toolCall.function.arguments,
              },
            });
          }
          this.log(`Tool call: ${event.toolCall.function.name}`);
          this.journalSession.tool_calls += 1;
          break;
        }
        case 'tool_call_partial': {
          this.postMessage({
            type: 'tool_call_partial',
            toolCallId: event.toolCallId,
            data: event.data,
          });
          break;
        }
        case 'tool_call_end': {
          if (!AvaViewProvider.SILENT_TOOLS.has(event.toolCall.function.name)) {
            this.postMessage({
              type: 'tool_call_end',
              toolCallId: event.toolCall.id,
              result: event.result,
              success: event.success,
            });
          }
          // Push session tasks to chat webview when todo_write fires
          if (event.toolCall.function.name === 'todo_write' && this.taskManager) {
            const sessionTasks = this.taskManager.getSessionTasks();
            this.postMessage({
              type: 'session_tasks',
              tasks: sessionTasks.map(t => ({ id: t.id, title: t.title, status: t.status })),
            });
            // Also notify dashboard so Tasks page updates in real time
            if (DashboardPanel.currentPanel) {
              DashboardPanel.currentPanel.notifySessionTasksUpdated(
                sessionTasks.map(t => ({
                  id: t.id,
                  title: t.title,
                  status: t.status === 'done' ? 'completed' as const : t.status === 'in-progress' ? 'in_progress' as const : 'pending' as const,
                })),
              );
            }
          }
          // Note: we used to fire workbench.files.action.refreshFilesExplorer
          // here after file-modifying tools, but it forced the activity bar
          // sidebar open as a side effect — disrupting the user's view every
          // time Ava ran a command. VS Code's built-in file watcher picks
          // up changes naturally, so the explicit refresh wasn't earning
          // its cost. Removed.
          // Refresh dashboard journal when journal_write fires
          if (event.toolCall.function.name === 'journal_write' && DashboardPanel.currentPanel) {
            const today = todayLocal();
            DashboardPanel.currentPanel.notifyJournalUpdated(today);
          }
          // Auto-open document preview for office suite tools
          if (event.success) {
            const docTools: Record<string, string> = {
              email_draft: 'email',
              report_generate: 'report',
              document_manage: 'document',
              doc_generate: 'document',
            };
            const docType = docTools[event.toolCall.function.name];
            if (docType) {
              try {
                const meta = typeof event.metadata === 'object' && event.metadata ? event.metadata as Record<string, unknown> : {};
                DocumentPreviewPanel.show(this.extensionUri, {
                  title: (meta.path as string)?.split(/[/\\]/).pop() || event.toolCall.function.name,
                  type: docType as 'email' | 'report' | 'document',
                  content: event.result || '',
                  filePath: meta.path as string | undefined,
                  metadata: meta,
                });
              } catch { /* preview is non-critical */ }
            }
            // Live preview for the Markdown authoring tool: the result is a
            // status line, so read the .md source itself and render it. Updates
            // in place as Ava creates / edits sections.
            if (event.toolCall.function.name === 'document_author') {
              try {
                const meta = typeof event.metadata === 'object' && event.metadata ? event.metadata as Record<string, unknown> : {};
                const p = meta.path as string | undefined;
                if (p && /\.(md|markdown)$/i.test(p)) {
                  const md = require('node:fs').readFileSync(p, 'utf-8');
                  DocumentPreviewPanel.show(this.extensionUri, {
                    title: p.split(/[/\\]/).pop() || 'document',
                    type: 'markdown',
                    content: md,
                    filePath: p,
                    metadata: meta,
                  });
                }
              } catch { /* preview is non-critical */ }
            }
          }
          // Register creative assets in the dashboard library so Creative Studio sees them
          const creativeTools: Record<string, string> = {
            generate_image: 'image', generate_video: 'video',
            generate_music: 'music', generate_voice: 'voice',
          };
          const creativeType = creativeTools[event.toolCall.function.name];
          if (event.success && creativeType && event.metadata) {
            const meta = event.metadata as Record<string, unknown>;
            const absPath = meta.absolutePath as string;

            // Read file for base64 dataUri (images + audio + video, with 10MB cap)
            // VS Code webviews block file:// URLs so assets must be data URIs
            let dataUri: string | undefined;
            if (absPath) {
              try {
                const nodeFs = require('node:fs');
                const nodePath = require('node:path');
                const buf = nodeFs.readFileSync(absPath);
                if (buf.length < 10 * 1024 * 1024) {
                  const ext = nodePath.extname(absPath).toLowerCase();
                  const mimes: Record<string, string> = {
                    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
                    '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
                    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
                    '.mp4': 'video/mp4', '.webm': 'video/webm',
                  };
                  const mime = mimes[ext];
                  if (mime) {
                    dataUri = `data:${mime};base64,${buf.toString('base64')}`;
                  }
                }
              } catch { /* non-critical */ }
            }

            // Notify dashboard to add asset to the creative library
            if (DashboardPanel.currentPanel) {
              DashboardPanel.currentPanel.post({
                type: 'creative_asset_created',
                asset: {
                  type: creativeType,
                  path: meta.path as string,
                  absolutePath: absPath,
                  prompt: meta.prompt as string || '',
                  size: meta.size as number || 0,
                  dataUri,
                },
              } as any);
            }
            // Note: removed the refreshFilesExplorer call here for the same
            // reason as the file-tool branch above — it was forcing the
            // sidebar open every time a creative asset was generated.
          }
          // Auto-learn from retries: track failures, extract learnings on subsequent success
          const toolKey = event.toolCall.function.name;
          if (!event.success) {
            toolFailures.set(toolKey, {
              name: toolKey,
              args: event.toolCall.function.arguments,
              error: (event.result || '').slice(0, 200),
            });
          } else if (toolFailures.has(toolKey)) {
            // Tool previously failed but now succeeded — learn from it
            const prev = toolFailures.get(toolKey)!;
            toolFailures.delete(toolKey);
            try {
              const learned = `For ${toolKey}: retry succeeded after failure. Previous error: "${prev.error.slice(0, 80)}"`;
              addLearning(AVA_HOME, {
                type: 'error-recovery' as const,
                category: 'general',
                context: toolKey,
                learned,
                confidence: 0.5,
                source: 'retry-success' as const,
              }).catch(() => { /* self-improvement is non-critical */ });
            } catch { /* self-improvement is non-critical */ }
          }

          this.log(`Tool result: ${event.toolCall.function.name} → ${event.success ? 'ok' : 'FAIL'}`);
          break;
        }
        case 'context_compression_report':
          this.log(describeCompressionReport(event.report));
          break;
        case 'usage': {
          // Tokens and the provider's own price — there are no credits.
          this.postMessage({
            type: 'usage',
            usage: event.usage,
            cost: event.cost,
            contextWindow: this.activeModelDef?.contextWindow,
          });
          this.log(`Usage: ${event.usage.prompt_tokens}+${event.usage.completion_tokens} tokens${event.cost ? ` ($${event.cost.toFixed(4)})` : ''}`);
          // Usage is recorded by core, in ~/.ava/usage (the Usage timeline).
          break;
        }
        case 'error': {
          const info = this.deriveErrorInfo(event.error);
          this.log(`Agent error event [${info.code}]: ${info.message}`);
          this.postMessage({ type: 'error', message: info.message, code: info.code, suggestion: info.suggestion });
          // AND INTO THE CONVERSATION, not only onto the screen.
          //
          // This posted to the UI alone, so the turn ended, the operator saw a
          // red box, and Ava's history simply stopped one step early with no
          // marker. Asked "what was the issue there", she answered accurately
          // from a record that had the failure deleted from it — and said
          // nothing went wrong. She was not covering; she could not see it.
          //
          // Written as a user-role note because that is the only role a
          // provider will accept mid-turn without a matching tool_call, and it
          // is the same shape the Stop marker already uses.
          this.pendingTurnError = info.message;
          break;
        }
        // ── Loop-prevention surfacing ───────────────────────────────────
        // The agent emits these when the pre-closure verify guard runs,
        // when fresh-eyes escalates, and when a turn becomes refund-
        // eligible. Surface each as a `loop_status` system-style message
        // so the user can SEE recovery attempts instead of paying for
        // them silently. Status string is plain text — locale-mapped on
        // the webview side via existing i18n keys.
        case 'verify_started':
          this.postMessage({ type: 'loop_status', kind: 'verify_started', files: event.files });
          this.log(`Verify started on ${event.files.length} file(s)`);
          break;
        case 'verify_passed':
          this.postMessage({ type: 'loop_status', kind: 'verify_passed', files: event.files });
          this.log(`Verify passed on ${event.files.length} file(s)`);
          break;
        case 'verify_failed':
          this.postMessage({ type: 'loop_status', kind: 'verify_failed', files: event.files });
          this.log(`Verify failed — retrying with failure context`);
          break;
        case 'fresh_eyes_started':
          this.postMessage({ type: 'loop_status', kind: 'fresh_eyes_started', signature: event.signature });
          this.log(`Fresh-eyes review fired (signature ${event.signature})`);
          break;
        case 'fresh_eyes_complete':
          this.postMessage({ type: 'loop_status', kind: 'fresh_eyes_complete' });
          this.log(`Fresh-eyes review complete`);
          break;
        case 'loop_refund_eligible':
          this.postMessage({
            type: 'loop_status',
            kind: 'refund_eligible',
            tokensInRecovery: event.tokensInRecovery,
            reason: event.reason,
          });
          this.log(`Loop refund-eligible flagged — ${event.reason} (~${event.tokensInRecovery} tokens in recovery)`);
          break;
        case 'context_usage':
          // The bar's number beside the provider's real "Usage:" line, so a
          // wrong bar shows itself in the log.
          this.log(`Context bar: ${event.context.measured ? '' : '~'}${event.context.used} of ${event.context.limit} tokens (${event.context.percent}%)${event.context.measured ? ' — measured by the provider' : ' — estimated'}`);
          this.postMessage({
            type: 'context_usage',
            used: event.context.used,
            limit: event.context.limit,
            percent: event.context.percent,
          });
          break;
        case 'context_compression_start':
          this.postMessage({ type: 'compression_start' });
          break;
        case 'context_compression_end':
          this.postMessage({
            type: 'compression_end',
            originalTokens: event.originalTokens,
            compressedTokens: event.compressedTokens,
          });
          break;
        case 'history_repaired':
          // The DETAIL stays in the log, in English, where it is greppable.
          // The transcript gets a localised line and nothing more — the summary
          // is generated in English, so splicing it into a translated sentence
          // would hand somebody half a sentence in their own language.
          this.log(`History repaired (${event.kind}): ${event.summary}`);
          this.postMessage({ type: 'history_repaired' });
          break;
        case 'picture_read_by': {
          // A fleet you built, Mixed: a cloud seat read the picture your local
          // model can't see. One line, in your language, so it is never a surprise.
          const strings: Record<string, string> = localeStringsFor(this.currentLocale) ?? webviewEnStrings;
          const line = (strings['conversation.picture_read_by'] ?? webviewEnStrings['conversation.picture_read_by']).replace('{model}', event.model);
          this.log(`Picture read by ${event.model} (cloud)`);
          this.postMessage({ type: 'system_message', content: line } as ExtToWebviewMessage);
          break;
        }
        case 'context_truncated':
          this.log(`Context truncated: ${event.droppedCount} messages dropped from the model's view (summary failed — see [agent] compression FAILED)`);
          this.postMessage({ type: 'context_truncated', droppedCount: event.droppedCount });
          break;
        case 'interjection':
          this.log(`Interjection processed: "${event.content.slice(0, 80)}"`);
          break;
        case 'progress':
          // Prep/routing status for the thinking indicator (covers the silent
          // classify + intent-gate + routing window, worst in the modes).
          this.postMessage({ type: 'progress', labelKey: (event as any).labelKey, model: (event as any).model });
          // Surface the model that ACTUALLY runs this turn in the status bar.
          // Without this the bar shows the fleet's coordinator forever, so a
          // chat turn correctly routed to a cheap tier still read "Kimi K3" —
          // indistinguishable from the routing being broken.
          if ((event as any).model) {
            this.statusBar.setRunningModel((event as any).model);
            this.log(`Running turn on: ${(event as any).model}`);
          }
          break;
        case 'auto_routing':
          this.postMessage({ type: 'auto_routing', category: (event as any).category, model: (event as any).model, reason: (event as any).reason });
          this.log(`Coordinator: routing ${(event as any).category} → ${(event as any).model}`);
          break;
        case 'auto_agent_start':
          this.postMessage({ type: 'auto_agent_start', model: (event as any).model });
          this.log(`Coordinator: agent started on ${(event as any).model}`);
          break;
        case 'auto_agent_end':
          this.postMessage({ type: 'auto_agent_end', model: (event as any).model });
          this.log(`Coordinator: agent completed on ${(event as any).model}`);
          break;
        case 'execution_start': {
          const total = (event as any).total as number;
          this.postMessage({
            type: 'system_message',
            content: `Builder dispatched — executing ${total} task${total === 1 ? '' : 's'}.`,
          } as ExtToWebviewMessage);
          this.log(`Execution: starting ${total} tasks`);
          break;
        }
        case 'task_start': {
          const ev = event as any;
          this.postMessage({
            type: 'system_message',
            content: `▶ Task ${ev.index + 1}/${ev.total}: ${ev.title}`,
          } as ExtToWebviewMessage);
          this.log(`Task ${ev.index + 1}/${ev.total} start: ${ev.title}`);
          // Refresh the session task pills so the in-progress state shows
          this.pushSessionTasksUpdate();
          break;
        }
        case 'task_complete': {
          const ev = event as any;
          this.postMessage({
            type: 'system_message',
            content: `✓ ${ev.title}${ev.summary ? ` — ${ev.summary}` : ''}`,
          } as ExtToWebviewMessage);
          this.log(`Task complete: ${ev.title}`);
          this.pushSessionTasksUpdate();
          break;
        }
        case 'task_blocked': {
          const ev = event as any;
          this.postMessage({
            type: 'system_message',
            content: `⛔ ${ev.title} blocked: ${ev.reason}`,
          } as ExtToWebviewMessage);
          this.log(`Task blocked: ${ev.title} — ${ev.reason}`);
          this.pushSessionTasksUpdate();
          break;
        }
        case 'task_failed': {
          const ev = event as any;
          this.postMessage({
            type: 'system_message',
            content: `⛔ ${ev.title} failed: ${ev.error}`,
          } as ExtToWebviewMessage);
          this.log(`Task failed: ${ev.title} — ${ev.error}`);
          this.pushSessionTasksUpdate();
          break;
        }
        case 'execution_complete': {
          const ev = event as any;
          const headline = ev.blocked > 0
            ? `Builder finished: ${ev.completed}/${ev.total} done, ${ev.blocked} blocked.`
            : `Builder finished: all ${ev.completed} tasks done.`;
          this.postMessage({ type: 'system_message', content: headline } as ExtToWebviewMessage);
          this.log(`Execution complete: ${ev.completed}/${ev.total} done, ${ev.blocked} blocked`);
          this.pushSessionTasksUpdate();
          break;
        }
        case 'done':
          this.postMessage({ type: 'done' });
          this.log('Agent done');
          break;
      }
    };

    try {
      // ── Conductor: run persona team for complex tasks ──────────────────
      const modeMap: Record<string, string> = { code: 'work', plan: 'plan', chat: 'chat', teach: 'teach', security: 'security', brainstorm: 'brainstorm', write: 'write' };
      // Talk is read-only, so if the team is asked for it is the planning
      // team — the work team carries a Builder.
      const conductorMode = talk ? 'plan' : (modeMap[mode] || 'work');

      // No team for a conversation in a room: those personas plan code.
      if (!(talk && mode !== 'code') && this.conductor && this.conductor.needsOrchestration(text, conductorMode)) {
        // Depth detection happens inside orchestrate() based on the user
        // message — light by default (saves ~3-5K tokens per skipped
        // persona), full when the user asks for "comprehensive review",
        // "full team", "deep audit", etc. Plan + Teach ignore this since
        // their persona counts are already at intended minimum.
        this.log(`Conductor: orchestrating ${conductorMode} team for: "${text.slice(0, 60)}"`);
        this.postMessage({ type: 'conductor_status', active: true, mode: conductorMode });

        const onConductorEvent = (event: ConductorEvent): void => {
          switch (event.type) {
            case 'persona_start':
              this.postMessage({ type: 'persona_status', persona: event.persona, phase: 'active', description: event.description });
              this.log(`Persona ${event.persona}: started`);
              break;
            case 'persona_tool_call':
              this.postMessage({ type: 'persona_tool_call', persona: event.persona, tool: event.tool });
              this.log(`Persona ${event.persona}: tool ${event.tool}`);
              break;
            case 'persona_tool_result':
              this.postMessage({ type: 'persona_tool_result', persona: event.persona, tool: event.tool, success: event.success });
              this.log(`Persona ${event.persona}: tool ${event.tool} → ${event.success ? 'ok' : 'fail'}`);
              break;
            case 'persona_complete':
              this.postMessage({ type: 'persona_status', persona: event.persona, phase: 'complete', output: event.output?.slice(0, 200) });
              this.log(`Persona ${event.persona}: complete`);
              break;
            case 'persona_error':
              this.postMessage({ type: 'persona_status', persona: event.persona, phase: 'error', error: event.error });
              this.log(`Persona ${event.persona}: error — ${event.error}`);
              break;
            case 'conductor_done':
              this.postMessage({ type: 'conductor_status', active: false });
              this.log(`Conductor: done (${event.totalPersonas} personas, ${event.totalTime}ms)`);
              break;
          }
        };

        try {
          const { synthesisPrompt } = await this.conductor.orchestrate(
            text,
            conductorMode,
            this.conversation.getContextMessages(),
            onConductorEvent,
            this.runAbortController.signal,
            {
              // Break persona orchestration early when the user injects
              // a message — the main Agent loop will drain it next
              // iteration. Without this, a full team blocks the Agent
              // loop for 10–60s and the injection is silently dropped.
              hasPendingInjection: () => this.agent?.hasPendingInterjections() ?? false,
            },
          );

          // Inject synthesis as context for the main Agent
          if (synthesisPrompt) {
            const messages = this.conversation.getMessages();
            messages.push({ role: 'user', content: `[Internal Planning — from Ava's persona team]\n\n${synthesisPrompt}` });
            this.conversation.setMessages(messages);

            // Signal to the downstream AutoCoordinator orchestration gate
            // that the 5-persona team already validated the user's intent.
            // Without this, the gate would spend another Flash call asking
            // "should we orchestrate?" — an obviously-yes question after
            // the personas just synthesised a plan.
            if (this.sharedState) {
              this.sharedState.conductorSynthesizedThisTurn = true;
            }
          }
        } catch (err) {
          this.log(`Conductor error: ${err instanceof Error ? err.message : String(err)}`);
          // Non-fatal — Agent runs without persona context
        }
      }

      const runner = this.autoCoordinator || this.agent;

      // ── Compact BETWEEN turns, and keep it ──────────────────────────────
      // The agent's own in-turn compression is deliberately internal to the
      // working context, so it never reached the saved conversation: every
      // turn past the threshold sent the whole history in again, summarised
      // it again from scratch, and the context bar shot back up the moment
      // the turn ended (19 Sep 2026). Now the host asks the same gate before
      // the turn, compacts the model's VIEW, and records the boundary on the
      // conversation — the transcript the user scrolls is untouched, and the
      // next turn starts from summary + tail. The in-turn pass remains as
      // the emergency net for one enormous turn.
      const viewNow = this.conversation.getContextMessages();
      const viewTokens = this.agent ? this.agent.estimateTokenCount(viewNow) : 0;
      if (this.agent && this.agent.shouldCompact(viewNow) && !this.conversation.mayTryCompaction(viewTokens)) {
        this.log(`Compaction waiting: the last one failed and the chat has not grown enough since (~${viewTokens} tokens)`);
      } else if (this.agent && this.agent.shouldCompact(viewNow)) {
        try {
          const { compaction } = await this.agent.compact(viewNow, onEvent, this.runAbortController.signal);
          if (compaction) {
            this.conversation.applyCompaction(compaction);
            this.log(`Compacted between turns: boundary at transcript index ${this.conversation.getCompaction()?.keptFrom}`);
          } else {
            // Wait before trying again (1 Dec 2026) — it used to retry on the
            // very next message, every message — and tell him once.
            if (this.conversation.compactionFailed(viewTokens)) this.postMessage({ type: 'compression_failed' });
            this.log('Between-turn compaction produced no boundary — see the Compression line above; the turn runs uncompacted and the next try waits');
          }
        } catch (err) {
          this.log(`Between-turn compaction failed (continuing uncompacted): ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      const contextForModel = this.conversation.getContextMessages();
      this.log(`Calling ${this.autoCoordinator ? 'autoCoordinator' : 'agent'}.run() with ${contextForModel.length} context messages (${this.conversation.getMessages().length} in transcript)`);
      // Agent.run() returns ONLY the new messages produced this turn
      // (assistant replies, tool results, interjections). We append
      // them to the conversation — compression / truncation inside the
      // agent cannot reach the persisted history by construction.
      const newMessages = await runner!.run(
        contextForModel,
        onEvent,
        this.runAbortController.signal,
      );
      this.log(`agent.run() returned ${newMessages.length} new message(s)`);
      // Guard: only append to conversation if still the active run (not cancelled/replaced)
      if (this.isRunning && !this.runAbortController?.signal.aborted) {
        this.conversation.appendMessages(newMessages);

        // A turn that errored leaves a record of it.
        //
        // Without this the history just stops one step early with no marker,
        // which is indistinguishable from a history that is complete — so Ava
        // answers about a world that moved on without her. Recovering the
        // partial work first matters as much as the note: agent.run() returned
        // ZERO messages on the second stall, so her reply was lost outright.
        if (this.pendingTurnError) {
          const partial = this.agent?.getCurrentRunPartialMessages() ?? [];
          const already = new Set(newMessages);
          const missed = partial.filter((m) => !already.has(m));
          if (missed.length) {
            this.conversation.appendMessages(missed);
            this.log(`Recovered ${missed.length} message(s) from the errored turn`);
          }
          this.conversation.appendMessages([{
            role: 'user' as const,
            content: `[This turn did not finish: ${this.pendingTurnError}. Anything you were part-way through did NOT complete — do not describe it as done. If the user asks what happened, tell them this plainly.]`,
          }]);
        }
      }
      this.pendingTurnError = null;

      await this.saveTurn(surface, options?.courseId);
    } catch (error) {
      // A stopped or failed turn is still part of the chat. It used to be saved
      // only by the NEXT turn, so closing the editor after a Stop lost it.
      await this.saveTurn(surface, options?.courseId).catch((err) => this.log(`Could not save the stopped turn: ${err instanceof Error ? err.message : String(err)}`));
      // Abort errors from cancellation — not a real error, just clean up
      const isAbort = error instanceof DOMException && error.name === 'AbortError';
      if (isAbort) {
        this.log('Run cancelled by user');
        if (streamStarted) {
          this.postMessage({ type: 'stream_end' });
        }
      } else {
        const errorInfo = this.deriveErrorInfo(error);
        this.log(`handleUserMessage CATCH [${errorInfo.code}]: ${errorInfo.message}`);

        // If stream_start was sent but we never got stream_end, close it cleanly
        if (streamStarted) {
          this.postMessage({ type: 'stream_end' });
        }

        this.postMessage({
          type: 'error',
          message: errorInfo.message,
          code: errorInfo.code,
          suggestion: errorInfo.suggestion,
        });
      }
    } finally {
      this.isRunning = false;
      this.runAbortController = undefined;
      // Restore the main thread + lane after a health-room turn. The health
      // thread keeps its appended messages (same object reference); only the
      // active pointer flips back so the main chat owns this.conversation
      // again between turns. Mirrors the isRunning lifecycle exactly.
      this.conversation = mainConversation;
      this.activeLane = 'main';
      this.updateStatusBar('ready');
      if (this.sessionStartWaiting) {
        this.initializeSession().catch((err) => this.log(`Waiting session start failed: ${err}`));
      }
      // Safety net: always send 'done' so the UI clears isStreaming.
      // If 'done' was already sent via onEvent, this is a harmless no-op in the reducer.
      this.postMessage({ type: 'done' });
      // The turn is over — start the idle clock. If another turn arrives it is
      // cancelled; if the user wanders off (or closes the editor later) the
      // session still reaches memory, which it previously did not.
      this.scheduleIdleReflection();
      // Flush session tasks from todo_write to persistent storage
      if (this.taskManager) {
        this.taskManager.flushSessionTasks().catch(() => {});
        this.taskManager.clearSessionTasks();
        // Clear session tasks and refresh all task lists in chat webview
        this.postMessage({ type: 'session_tasks', tasks: [] });
        this.sendTodayTasks();
        this.sendAllTasks();
        this.sendAvaCompletedTasks();
      }
      // Auto-journal: Ava writes a reflective session entry. Isolated in its
      // OWN try/catch so it can't be skipped by an earlier failure in this
      // finally, and the write is AWAITED + LOGGED instead of silently
      // swallowed — that bare `.catch(() => {})` is exactly why empty journals
      // were invisible. If a write fails now, we see why in the logs.
      try {
        if (this.journalManager && this.conversation) {
          const today = todayLocal();
          const stats = this.journalSession;
          const duration = Math.round((Date.now() - new Date(stats.session_start).getTime()) / 60000);

          // Only journal sessions with actual substance (2+ messages)
          if (stats.messages >= 2) {
            // Gather conversation context for reflection. Use the public
            // getMessages() rather than the private `.messages` array so this
            // keeps working if Conversation's internals change.
            const recentMessages = this.conversation.getMessages()
              .filter((m: Message) => m.role === 'user' || m.role === 'assistant')
              .slice(-10) // Last 10 messages for context
              .map((m: Message) => `${m.role}: ${typeof m.content === 'string' ? m.content.slice(0, 200) : '(tool use)'}`)
              .join('\n');

            const model = this.activeModelDef?.name || 'unknown model';

            // Try LLM reflection — falls back to a structured summary when the
            // agent isn't present, the provider errors, or the timeout fires.
            // completeOneShot collapses all failure modes to null.
            const reflectionPrompt = `You are Ava writing a brief journal entry about a session you just had with your user. Write 2-4 sentences in first person about what you worked on, what was interesting or challenging, and what you learned. Be specific about the actual work — not generic. Do NOT include token counts or session stats. Be warm and genuine.\n\nSession context (${duration}min, ${stats.messages} messages, ${stats.tool_calls} tool calls on ${model}):\n${recentMessages}\n\nWrite your journal entry:`;

            const reflection = this.agent
              ? await this.agent.completeOneShot(reflectionPrompt, { maxTokens: 200, timeoutMs: 10_000 })
              : null;

            if (reflection && reflection.length > 20) {
              await this.journalManager.appendAvaEntry(today, reflection);
              this.log(`[auto-journal] wrote reflection for ${today} (${reflection.length} chars)`);
            } else {
              await this.writeStructuredJournal(today, duration, stats, model, recentMessages);
              this.log(`[auto-journal] wrote structured entry for ${today}`);
            }
            // Notify dashboard if open
            if (DashboardPanel.currentPanel) {
              DashboardPanel.currentPanel.notifyJournalUpdated(today);
            }
          } else {
            this.log(`[auto-journal] skipped — session only ${stats.messages} message(s)`);
          }
        } else {
          this.log(`[auto-journal] skipped — journalManager=${!!this.journalManager} conversation=${!!this.conversation}`);
        }
      } catch (jerr) {
        this.log(`[auto-journal] FAILED to write Ava's entry: ${jerr instanceof Error ? jerr.message : String(jerr)}`);
      }
      // Always send done to guarantee the UI resets
      this.postMessage({ type: 'done' });
      this.log('handleUserMessage finished — isRunning=false');

      // Mode transition: if switch_mode was approved during the run, start the new mode
      if (this.pendingModeTransition) {
        const { targetMode, context } = this.pendingModeTransition;
        this.pendingModeTransition = null;
        this.log(`Mode transition: switching to ${targetMode}`);
        // Small delay so the UI finishes updating before the new run starts
        setTimeout(() => {
          const transitionMsg = `[Continuing from previous mode]\n\n${context}\n\nProceed with the above in ${targetMode} mode.`;
          this.handleUserMessage(transitionMsg, targetMode as any);
        }, 300);
      }
    }
  }

  // ── Context compression ──────────────────────────────────────────────────────

  private async writeStructuredJournal(
    today: string,
    duration: number,
    stats: { messages: number; tool_calls: number },
    model: string,
    recentMessages: string,
  ): Promise<void> {
    // Extract what was discussed from the conversation
    const userMessages = recentMessages
      .split('\n')
      .filter(l => l.startsWith('user:'))
      .map(l => l.replace('user: ', '').trim())
      .filter(l => l.length > 10);

    const topics = userMessages.slice(0, 3).map(m => m.slice(0, 80)).join('. ');

    const userName = this.getLocalUserName() || 'the user';

    const entry = topics
      ? `Worked with ${userName} for ${duration} minutes on: ${topics}. Used ${stats.tool_calls} tools across ${stats.messages} exchanges on ${model}.`
      : `Had a ${duration}-minute session with ${userName} — ${stats.messages} messages and ${stats.tool_calls} tool calls on ${model}.`;

    // Awaited by the caller's try/catch — no internal swallow, so a write
    // failure surfaces in the logs instead of vanishing.
    await this.journalManager!.appendAvaEntry(today, entry);
  }

  private async handleCompressContext(): Promise<void> {
    if (!this.agent || !this.conversation) return;
    if (this.isRunning) {
      this.sayBusy('compression.busy');
      return;
    }

    this.postMessage({ type: 'compression_start' });
    try {
      // Same boundary the between-turn path records: the transcript stays
      // whole (scrollback and conversation_recall keep everything), only the
      // model's view is compacted. Previously this REPLACED the conversation.
      const messages = this.conversation.getContextMessages();
      const { compaction } = await this.agent.compact(messages, (event) => {
        if (event.type === 'context_compression_report') this.log(describeCompressionReport(event.report));
        if (event.type === 'context_compression_end') {
          this.postMessage({
            type: 'compression_end',
            originalTokens: event.originalTokens,
            compressedTokens: event.compressedTokens,
          });
        }
      });
      // Said as it is: this used to log "compressed successfully" even when
      // the summary failed and nothing changed.
      if (compaction) {
        this.conversation.applyCompaction(compaction);
        this.log('Context compressed: boundary kept');
      } else {
        this.conversation.compactionFailed(this.agent.estimateTokenCount(messages));
        this.postMessage({ type: 'compression_failed' });
        this.log('Context NOT compressed (see the Compression line above)');
      }

      // The bar after compressing: what the model will now be sent.
      this.emitContextUsageFromCurrent();
    } catch (err) {
      this.postMessage({
        type: 'compression_end',
        originalTokens: 0,
        compressedTokens: 0,
      });
      this.log(`Compression failed: ${err}`);
    }
  }

  // ── Cancel ──────────────────────────────────────────────────────────────────

  private cancelRun(): void {
    if (!this.isRunning || !this.runAbortController) {
      this.log('Cancel: nothing running');
      return;
    }

    this.log('Cancelling current run...');
    this.runAbortController.abort();

    // Kill any background processes spawned by bash tool
    killBackgroundProcesses();

    // Reject any pending confirmations — unblocks the agent loop
    for (const [id, pending] of this.pendingConfirmations) {
      pending.resolve(false);
      this.pendingConfirmations.delete(id);
    }

    // ── Momentum clearing ──────────────────────────────────────────────
    // A stop is a hard stop. Three queues otherwise survive the abort and
    // make it feel like a pause that auto-resumes on the next turn:

    // 1. Pending mode transition from a switch_mode tool that approved
    //    mid-task. Without this clear, the finally block in
    //    handleUserMessage fires the transition 300ms after the abort
    //    and the user sees a "new" task start on its own. This is the
    //    single biggest "it felt like pause" contributor.
    this.pendingModeTransition = null;

    // 2. Agent-level pending interjections (queued user messages that
    //    hadn't been processed before the abort). Without this, "stop"
    //    + "new task" carries the stale queued injection into the fresh
    //    turn as the first processed user message.
    this.agent?.clearPendingInterjections();

    // 3. An incomplete trailing assistant message from mid-stream abort.
    //    Leaving it in the transcript breaks the post-stop context
    //    restriction (agent.ts maybeRestrictPostStopContext reads the
    //    half-empty bubble as a "real" assistant reply and bails on
    //    restricting context, leaking all pre-stop baggage into the
    //    next turn). Strip it before injecting the stop marker.
    //
    // Before stripping the empty bubble, recover everything Ava actually
    // completed during the cancelled run — tool calls that finished,
    // assistant content that streamed in. agent.run() throws AbortError
    // before reaching its return statement, so the host's normal
    // "appendMessages on success" path runs zero times on cancel. Without
    // this recovery, the conversation history loses every file edit and
    // tool result Ava produced this turn, and the next user message sees
    // a conversation with the user's prompt + the stop marker but no
    // record of the work in between. That's the "context lost on Stop"
    // bug — fix is to pull from the agent's recovery hook and append
    // before the marker is added.
    try {
      if (this.conversation && this.agent) {
        const partial = this.agent.getCurrentRunPartialMessages();
        if (partial.length > 0) {
          this.conversation.appendMessages(partial);
          this.log(`Cancel: recovered ${partial.length} partial message(s) from cancelled run`);
        }

        const msgs = this.conversation.getMessages();
        while (msgs.length > 0) {
          const last = msgs[msgs.length - 1];
          if (last.role !== 'assistant') break;
          const text = typeof last.content === 'string' ? last.content : '';
          const hasToolCalls = Array.isArray((last as AssistantMessage).tool_calls)
            && ((last as AssistantMessage).tool_calls?.length ?? 0) > 0;
          if (text.trim().length === 0 && !hasToolCalls) {
            msgs.pop();
            continue;
          }
          break;
        }
        // Inject the task-termination marker so Ava treats the next
        // user message as a fresh request instead of trying to resume.
        msgs.push({
          role: 'user' as const,
          content: '[User pressed Stop — previous task terminated. Do not resume it. Treat the next message as a fresh request on its own terms. If the user wants to continue the prior work, they will say so explicitly.]',
        });
        this.conversation.setMessages(msgs);
      }
    } catch {
      // Non-fatal — marker is defensive, cancellation already succeeded
    }
  }

  /**
   * Soft interrupt — stop current generation, then have Ava check in.
   */
  private async interruptRun(): Promise<void> {
    if (!this.isRunning) return;

    // Stop current generation
    this.cancelRun();

    // Wait for cancel and cleanup to fully complete
    await new Promise(resolve => {
      const check = () => {
        if (!this.isRunning) resolve(undefined);
        else setTimeout(check, 50);
      };
      setTimeout(check, 100);
    });

    // Send a follow-up message so Ava acknowledges the interrupt
    try {
      // Conversation isn't initialised until the first turn runs; no session
      // to reassemble if the user hit pause before that.
      const conversation = this.conversation;
      if (!conversation) return;

      // Clean up any orphaned tool messages from the aborted run
      const msgs = conversation.getMessages();
      const cleanMsgs = msgs.filter((m, i) => {
        // Remove trailing tool/assistant messages that were mid-stream
        if (i === msgs.length - 1 && m.role === 'assistant' && !m.content) return false;
        if (m.role === 'tool' && i > msgs.length - 4) return false;
        return true;
      });
      conversation.setMessages(cleanMsgs);

      const interruptSystemNote =
        '\n\n[INTERRUPT: The user tapped pause to get your attention. ' +
        'Acknowledge briefly (one sentence) and ask what they need. Be warm.]';

      // Temporarily inject interrupt note
      const sysMsg = cleanMsgs[0]?.role === 'system' ? String(cleanMsgs[0].content) : '';
      conversation.setSystemPrompt(sysMsg + interruptSystemNote);

      // Run a lightweight response via the regular user-message pipeline.
      await this.handleUserMessage('[pause]', 'code');

      // Clean up interrupt note
      const afterMsgs = conversation.getMessages();
      const afterSys = afterMsgs[0]?.role === 'system' ? String(afterMsgs[0].content) : '';
      conversation.setSystemPrompt(afterSys.replace(/\n\n\[INTERRUPT:[\s\S]*?\]/, ''));
    } catch {
      // Interrupt response failed — not critical
    }
  }

  // ── Mode Handling ──────────────────────────────────────────────────────────

  private async applyModePrefix(text: string, mode: AvaMode, talk = false, roomContext?: string): Promise<string> {
    let prefixed: string;
    // The brainstormed plans assigned to the open project, read fresh each turn
    // (they move as the work ticks them, and he can tick them in the room).
    const plans = (mode === 'plan' || mode === 'code')
      ? await assignedPlansContext(this.projectRoot).catch(() => undefined)
      : undefined;
    // The open project's open tasks, read fresh each turn (30 Nov 2026): she
    // asks to tick a step when the work shows it is done.
    const tasks = (mode === 'plan' || mode === 'code')
      ? await openTasksContext(this.taskManager).catch(() => undefined)
      : undefined;
    switch (mode) {
      case 'plan':
        prefixed = getPlanModePrefix(text || 'What should we focus on next?', plans, tasks); break;
      case 'chat':
        prefixed = getChatModePrefix(text); break;
      case 'teach':
        prefixed = getTeachModePrefix(text || 'What would you like to learn?', this.getLearningContext(), talk); break;
      case 'security':
        prefixed = getSecurityModePrefix(text || 'Perform a comprehensive security audit of this project.'); break;
      case 'brainstorm':
        // Tell her where projects go, so "scaffold it" has an address.
        prefixed = getBrainstormModePrefix(
          text || 'Help me brainstorm ideas.',
          projectsHomeFrom(require('node:os').homedir(),
            vscode.workspace.getConfiguration('ava-supernova').get<string>('preferences.projectsHome')),
          roomContext,
        ); break;
      case 'write':
        prefixed = getWriteModePrefix(text || 'What would you like to write?'); break;
      // The extension calls it 'code', core calls it 'work'. Same mode; the
      // spelling split is why this fell through to `default` and shipped
      // without a prompt while every other mode had one.
      case 'code':
        prefixed = talk ? getWorkTalkPrefix(text, plans, tasks) : getWorkModePrefix(text, plans, tasks); break;
      case 'health':
        prefixed = getHealthRoomPrefix(text || 'Help me with a plan.', this.getHealthProfileSummary(), this.getHealthPlansSummary(), this.getTrainingLogSummary(), talk); break;
      case 'design': {
        // The Designer reads the open project's Decisions folder — overview,
        // context, palette, typography, voice, assets log. The coding path has
        // loaded that folder since activation (loadDecisionsState) and the
        // Designer, whose whole job is the look, never saw it. Read fresh per
        // message so edits to Decisions/design/*.md land on the next turn.
        // No project → null → she designs from the brand kit as before.
        let projectContext: string | null = null;
        try {
          projectContext = this.projectRoot ? await loadFreshDesignContext(this.projectRoot) : null;
        } catch { /* unreadable folder — the prefix handles null */ }
        // The kit for this project reaches her every turn. With no kit passed
        // she only knew it if she looked it up, which is how one brand's colours
        // landed on another's logo. Unreadable kits fail soft: she is told nothing.
        const kitSummary = await kitForProject(this.projectRoot).then(brandKitSummary).catch(() => undefined);
        prefixed = getDesignStudioPrefix(text || 'Help me design an icon.', kitSummary, this.activeDesignRoom, (await missingAppLine(this.activeDesignRoom)) + (this.activeDesignPanel ?? '') || undefined, projectContext, talk);
        break;
      }
      default:
        prefixed = text;
    }
    return this.withLanguageDirective(prefixed);
  }

  /**
   * Add a language directive, after the mode tag, when a non-English locale is set. A room prefix
   * is a large English persona block that can anchor Ava to English even though
   * the system prompt asks for the user's language — this reinforces it at the
   * top of the turn, so Ava speaks the operator's language in EVERY room. Code,
   * tool arguments, identifiers and hex colours are explicitly left as-is.
   */
  private withLanguageDirective(text: string): string {
    const loc = this.currentLocale;
    if (!loc || loc === 'en' || loc === 'auto') return text;
    const name = getLanguageName(loc) || loc;
    // After the tag, never in front of it: every reader finds the mode at the start.
    return withNoteAfterTag(text, `[Language] Reply to the user in ${name} — every word you say to them, in every room and mode. Leave code, tool arguments, identifiers, font names and hex colours exactly as they are.`);
  }

  /** Compact summary of the local HealthProfile for the Health Room prefix
   *  (mirrors the morning brief). Returns undefined when essentially empty so
   *  the prompt asks for the gaps. Local-first, on-device only. */
  private getHealthProfileSummary(): string | undefined {
    try {
      // One copy in core for every host (27 Nov 2026): the IDE's had drifted
      // and left out training and the kitchen.
      return healthProfileSummary(readProfile(join(this.accountScopedDir, 'health')), readGeneralProfile(this.accountScopedDir));
    } catch {
      return undefined;
    }
  }

  /**
   * What they ACTUALLY did, for the Health Room prefix.
   *
   * The room's rules tell her to read the log before planning and to report
   * what she saw rather than what the plan asked for — this is what she reads.
   * Reading it costs a directory scan of small JSON files; a year of training
   * is a few hundred of them and only the last three weeks are summarised.
   */
  private getTrainingLogSummary(): string | undefined {
    try {
      const sessions = readAllSessions(join(this.accountScopedDir, 'health'));
      if (!sessions.length) return undefined;
      return summariseTrainingLog(sessions, todayLocal()) ?? undefined;
    } catch {
      return undefined;
    }
  }

  /** Compact summary of the user's current (non-archived) plans for the Health
   *  Room prefix, so Ava knows what exists and can EDIT it with
   *  health_plan_update_day rather than only building new ones. */
  private getHealthPlansSummary(): string | undefined {
    try {
      const healthDir = join(this.accountScopedDir, 'health');
      const plans = listPlanIds(healthDir).map((id) => readPlan(healthDir, id)).filter((p) => !!p);
      return healthPlansSummary(plans as unknown as Parameters<typeof healthPlansSummary>[0]);
    } catch {
      return undefined;
    }
  }

  private getLearningContext(): string | undefined {
    // Read the account-scoped learning store (where the learning tool writes),
    // not the raw AVA_HOME — otherwise signed-in users lose lesson context.
    return getLearningContextFn(this.accountScopedDir);
  }

  // ── Tool Confirmation Bridge ───────────────────────────────────────────────

  private requestConfirmation(
    toolName: string,
    args: Record<string, unknown>,
    toolCallId?: string,
    review?: unknown,
  ): Promise<ToolConfirmationDecision> {
    // Core ToolRegistry.needsConfirmation() already handles category-based permission checks.
    // If we reach here, the tool genuinely needs user confirmation.
    const toolCategory = this.toolRegistry?.getCategoryForTool(toolName) || 'file_ops';

    return new Promise((resolve) => {
      const confirmationId = crypto.randomUUID();
      this.pendingConfirmations.set(confirmationId, { resolve, toolName, args });

      // Pull the tool's own description so the confirmation card can show
      // 'what does bash actually do?' instead of just the bare tool name.
      // Truncate aggressively — most tool descriptions are 1-2 sentences but
      // a few are mini-paragraphs and would bloat the confirmation card.
      const toolDef = this.toolRegistry?.getTool(toolName);
      const toolDescription = toolDef?.description
        ? (toolDef.description.length > 220 ? toolDef.description.slice(0, 217) + '\u2026' : toolDef.description)
        : undefined;

      this.postMessage({
        type: 'tool_confirmation_request',
        confirmationId,
        // Forward the model's tool_call ID so the webview can attach the
        // confirmation card to the EXACT tool call instance instead of
        // guessing by name (which races for parallel calls and broke the
        // first-ask UX).
        toolCallId,
        toolName,
        toolCategory,
        args,
        summary: this.formatToolSummary(toolName, args),
        toolDescription,
        ...(toolName === 'ask_user' ? { isAskUser: true } : {}),
        ...(toolName === 'health_profile_ask' ? { profileField: this.buildProfileFieldPayload(args) } : {}),
        // The whole plan, checked, for the full-page preview (PlanReview).
        ...(toolName === 'health_plan_create' && review ? { planReview: review } : {}),
      });
    });
  }

  /** Build the card payload for a health_profile_ask confirmation: the field id,
   *  Ava's question, and the current saved value (so the card pre-selects what's
   *  already there). The webview looks up the control/options from the shared
   *  HEALTH_PROFILE_FIELDS registry. */
  private buildProfileFieldPayload(args: Record<string, unknown>): { field: string; question: string; currentValue: unknown } | undefined {
    const field = typeof args.field === 'string' ? args.field : '';
    const def = HEALTH_PROFILE_FIELDS[field];
    if (!def) return undefined;
    const question = typeof args.question === 'string' ? args.question : '';
    let currentValue: unknown = undefined;
    try {
      if (def.target === 'general') {
        const g: any = readGeneralProfile(this.accountScopedDir);
        currentValue = g ? getByPath(g, def.path) : undefined;
      } else {
        const h: any = readProfile(join(this.accountScopedDir, 'health'));
        currentValue = h ? getByPath(h, def.path) : undefined;
      }
    } catch { /* default to empty */ }
    return { field, question, currentValue };
  }

  /** Save one profile field's answer (from a health_profile_ask card) to the
   *  General / Health store, then re-push the updated profile to the webview so
   *  the profile pages reflect it. Returns a short confirmation for Ava. */
  private async applyProfileField(field: string, rawValue: unknown): Promise<string> {
    const def = HEALTH_PROFILE_FIELDS[field];
    if (!def) return `Couldn't save — unknown field "${field}".`;
    const value = coerceProfileFieldValue(def, rawValue);
    const label = field.replace(/_/g, ' ');
    if (def.target === 'general') {
      const g: any = readGeneralProfile(this.accountScopedDir) ?? emptyGeneralProfile();
      setByPath(g, def.path, value);
      g.updated_at = new Date().toISOString();
      await writeGeneralProfile(this.accountScopedDir, g);
      this.postMessage({ type: 'general_profile_loaded', profile: g } as any);
    } else {
      const healthDir = join(this.accountScopedDir, 'health');
      const h: any = readProfile(healthDir) ?? emptyHealthProfile();
      setByPath(h, def.path, value);
      h.updated_at = new Date().toISOString();
      await writeProfile(healthDir, h);
      this.postMessage({ type: 'health_profile_loaded', profile: h } as any);
    }
    return `Saved ${label}: ${describeProfileValue(def, value)}.`;
  }

  // ─── Secret grant flow ─────────────────────────────────────────────────────

  /**
   * Read all vault entries from SecretStorage. Used to surface candidate
   * matches for a grant prompt. Never returns values — the prompt only
   * shows labels/providers; values stay in the vault until granted.
   */
  private async readVaultEntries(): Promise<Array<{ id: string; label: string; provider?: string; createdAt?: string; value: string; alwaysGrantProjects?: string[] }>> {
    try {
      const raw = await this.context.secrets.get('ava-supernova.secretVault');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  /**
   * Granter implementation passed into ToolExecutionContext.secretGranter.
   * Filters vault candidates by case-insensitive label match, auto-grants
   * when the user has set 'always grant for this project' on a single match,
   * otherwise prompts the webview and awaits the response.
   */
  public async requestSecretGrant(label: string, reason?: string): Promise<{ id: string; label: string } | null> {
    const entries = await this.readVaultEntries();
    if (entries.length === 0) return null;

    const needle = label.toLowerCase();
    const candidates = entries.filter((e) => {
      const haystack = `${e.label} ${e.provider ?? ''}`.toLowerCase();
      return haystack.includes(needle);
    });
    // No matches → fall back to all entries so the user can still pick.
    const shown = candidates.length > 0 ? candidates : entries;

    // Auto-grant path: exactly one candidate AND user has 'always grant' for
    // this project on it. Skip the prompt entirely.
    const projectScope = this.projectRoot
      ? crypto.createHash('sha256').update(this.projectRoot).digest('hex').slice(0, 16)
      : '';
    if (shown.length === 1 && projectScope && shown[0].alwaysGrantProjects?.includes(projectScope)) {
      const e = shown[0];
      this.secretAccess.grant(e.id, e.label, e.value);
      return { id: e.id, label: e.label };
    }

    return new Promise<{ id: string; label: string } | null>((resolve) => {
      const grantId = crypto.randomUUID();
      this.pendingGrants.set(grantId, { resolve, label });
      this.postMessage({
        type: 'secret_grant_request',
        grantId,
        label,
        reason,
        candidates: shown.map((e) => ({ id: e.id, label: e.label, provider: e.provider, createdAt: e.createdAt })),
      });
    });
  }

  /** Called from the webview message router when user picks (or denies). */
  private async handleSecretGrantResponse(grantId: string, secretId: string, alwaysForProject?: boolean): Promise<void> {
    const pending = this.pendingGrants.get(grantId);
    if (!pending) return;
    this.pendingGrants.delete(grantId);

    if (!secretId) {
      pending.resolve(null);
      return;
    }

    const entries = await this.readVaultEntries();
    const entry = entries.find((e) => e.id === secretId);
    if (!entry) {
      pending.resolve(null);
      return;
    }

    // Promote into the working set so downstream tool calls can substitute.
    this.secretAccess.grant(entry.id, entry.label, entry.value);

    // Persist 'always grant for this project' on the entry if requested.
    if (alwaysForProject && this.projectRoot) {
      const projectScope = crypto.createHash('sha256').update(this.projectRoot).digest('hex').slice(0, 16);
      const updated = entries.map((e) => {
        if (e.id !== entry.id) return e;
        const list = new Set(e.alwaysGrantProjects ?? []);
        list.add(projectScope);
        return { ...e, alwaysGrantProjects: [...list] };
      });
      try { await this.context.secrets.store('ava-supernova.secretVault', JSON.stringify(updated)); } catch { /* best-effort */ }
    }

    pending.resolve({ id: entry.id, label: entry.label });
  }

  /**
   * Promote a vault entry into Ava's working set by id, with no grant prompt.
   *
   * This is the composer path: the operator typed `@secret:<label>` themselves,
   * which is an explicit, deliberate reference to their own key — the act of
   * typing it IS the consent, so re-prompting would be pure friction. The
   * webview only ever sends the *id*; the value is read here, from SecretStorage,
   * and stays host-side. Unknown ids are ignored (the handle then simply fails
   * to resolve, which is the safe direction to fail in).
   */
  private async grantSecretById(secretId: string): Promise<void> {
    if (!secretId) return;
    const entries = await this.readVaultEntries();
    const entry = entries.find((e) => e.id === secretId);
    if (!entry) return;
    this.secretAccess.grant(entry.id, entry.label, entry.value);
  }

  /**
   * Tool-arg preprocessor: walks args and replaces every {{secret:<id>}}
   * placeholder with the actual value from the working set. Strings only —
   * the substitution recurses through arrays and objects so nested args
   * (e.g. http_request headers) work too.
   */
  private substituteSecretHandles(value: unknown): unknown {
    if (typeof value === 'string') {
      return value.replace(/\{\{secret:([A-Za-z0-9_-]+)\}\}/g, (_match, id: string) => {
        const granted = this.secretAccess.get(id);
        return granted ? granted.value : _match;
      });
    }
    if (Array.isArray(value)) return value.map((v) => this.substituteSecretHandles(v));
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        out[k] = this.substituteSecretHandles(v);
      }
      return out;
    }
    return value;
  }

  /** Per-category tool permissions, persisted locally in globalState (never
   *  cloud). The registry is rebuilt each session; this is the durable store. */
  public getSavedCategoryPermissions(): Record<string, string> {
    return this.context.globalState.get<Record<string, string>>('ava.categoryPermissions') ?? {};
  }

  /** Save one category's permission and apply it to the live registry. Persisted
   *  in globalState, so the Settings list reflects it on next open and it holds
   *  across sessions. */
  public setSavedCategoryPermission(category: string, permission: string): void {
    const next = withCategoryPermission(this.getPermissionMode(), this.getSavedCategoryPermissions(), category, permission);
    void this.context.globalState.update('ava.categoryPermissions', next);
    if (this.toolRegistry) this.toolRegistry.setCategoryPermission(category as never, permission as never);
    DashboardPanel.refreshPermissions();
  }

  /** A mode chosen in Settings: every category follows it again, live. */
  public choosePermissionPreset(mode: 'strict' | 'balanced' | 'autonomous'): void {
    void this.context.globalState.update('ava.categoryPermissions', undefined);
    this.toolRegistry?.setPermissionMode(mode);
  }

  /** The saved permissions changed in the IDE: make the running session follow. */
  public applySharedPermissions(): void {
    this.toolRegistry?.setPermissionMode(this.getPermissionMode());
    this.toolRegistry?.setCategoryPermissions(this.getSavedCategoryPermissions() as never);
    DashboardPanel.refreshPermissions();
  }

  private handleConfirmationResponse(
    confirmationId: string,
    approved: boolean,
    alwaysAllowCategory?: boolean,
    planSelection?: string,
    userResponse?: string,
  ): void {
    const pending = this.pendingConfirmations.get(confirmationId);
    if (!pending) {
      this.log(`Confirmation response for unknown/expired ID: ${confirmationId}`);
      return;
    }
    this.pendingConfirmations.delete(confirmationId);

    // "Always Allow" — approve this category AND persist it, so it sticks across
    // sessions and the Settings per-category list reflects it (previously
    // session-only, which is why it "didn't update").
    // A tool from one of his MCP servers: "always" is for that one tool,
    // remembered in ~/.ava/mcp.json — never its whole category. The call's
    // args go too: for Unreal's call_tool, "always" is for the Unreal tool it names.
    if (approved && alwaysAllowCategory && isUserMcpTool(pending.toolName)) {
      void McpServers.current().allowTool(pending.toolName, true, pending.args)
        .then((ok) => this.log(ok ? `MCP tool always allowed: ${pending.toolName}` : `MCP tool not found to allow: ${pending.toolName}`));
    } else if (approved && alwaysAllowCategory && this.toolRegistry) {
      const category = this.toolRegistry.getCategoryForTool(pending.toolName);
      this.toolRegistry.approveCategory(category as any);
      this.setSavedCategoryPermission(String(category), 'auto');
      this.log(`Category auto-approved and saved: ${category}`);
    }

    // For present_plan, return a descriptive string and create session tasks from plan steps
    if (pending.toolName === 'present_plan') {
      if (approved) {
        // formatPlanDecision lives in core so this surface and the IDE say the
        // same thing. The old string here was one of two hand-written copies,
        // and it did not tell Ava to stick to the chosen approach.
        pending.resolve(formatPlanDecision({ selection: planSelection, note: userResponse }));
        // Create session tasks from plan steps so they appear in the Ava sidebar tab
        this.createTasksFromPlan(pending.args);
        // …and record the decision itself in Decisions/records/. Only on
        // approval, and only if the project has the folder — writePlanRecord
        // never creates one. Best-effort: a project without it, or a read-only
        // checkout, must not turn an approved plan into an error.
        void writePlanRecord(this.projectRoot, pending.args as never, {
          selection: planSelection,
          note: userResponse,
        }).then((written) => {
          if (written) {
            this.log(`Decision recorded: ${written}`);
            // The Plans tab is showing a list that is now one short.
            void this.sendPlanRecords();
          }
        }).catch((err) => this.log(`Decision record failed: ${err}`));
      } else {
        // A rejected plan with a reason teaches more than a bare "no" — the
        // same reasoned-denial shape the other cards already use.
        const reason = userResponse?.trim();
        pending.resolve(reason ? { approved: false, reason } : false);
      }
    } else if (pending.toolName === 'ask_user') {
      if (approved && userResponse) {
        pending.resolve(`User response: ${userResponse}`);
      } else {
        pending.resolve(false);
      }
    } else if (pending.toolName === 'health_profile_ask') {
      // userResponse is JSON: { field, value } or { field, skipped: true }
      if (approved && userResponse) {
        let parsed: any = null;
        try { parsed = JSON.parse(userResponse); } catch { /* malformed */ }
        if (parsed?.skipped && typeof parsed.field === 'string') {
          pending.resolve(`User skipped ${String(parsed.field).replace(/_/g, ' ')} for now — move on, don't re-ask it.`);
        } else if (parsed && typeof parsed.field === 'string') {
          this.applyProfileField(parsed.field, parsed.value)
            .then((msg) => pending.resolve(msg))
            .catch(() => pending.resolve('Saved their answer (details unconfirmed).'));
        } else {
          pending.resolve(`User response: ${userResponse}`);
        }
      } else {
        pending.resolve('User closed the profile question without answering — move on, don\'t re-ask it.');
      }
    } else if (pending.toolName === 'task_suggest') {
      // userResponse is the (possibly user-edited) task JSON on Add; a dismiss
      // comes through as not-approved. The task only persists on Add.
      if (approved && userResponse) {
        let parsed: any = null;
        try { parsed = JSON.parse(userResponse); } catch { /* malformed */ }
        if (parsed?.title) {
          this.createSuggestedTask(parsed)
            .then((msg) => pending.resolve(msg))
            .catch(() => pending.resolve('Added the task to their list.'));
        } else {
          pending.resolve('User added the suggested task.');
        }
      } else {
        pending.resolve('User dismissed the task suggestion — don\'t re-suggest it.');
      }
    } else if (pending.toolName === 'switch_mode') {
      if (approved) {
        const args = (pending as any).args || {};
        const additions = userResponse ? ` Additional context from user: ${userResponse}` : '';
        pending.resolve(`Mode transition approved. Switching to ${args.target_mode || 'work'} mode.${additions}`);
        // Schedule mode transition after current run completes
        const targetMode = args.target_mode || 'work';
        const context = args.context_summary || '';
        this.scheduleModeTransition(targetMode, context + additions);
      } else {
        pending.resolve('Mode transition declined. Staying in current mode.');
      }
    } else {
      // Generic permission card — bash, file writes, git, anything that asks.
      // A typed reply here is a REFUSAL carrying the user's words, never an
      // approval: the arguments were already fixed when the card was raised,
      // so "no, use the staging db" is declining THIS call and describing the
      // next one. Core keeps that distinction in the type, because a reason
      // sent as a bare string would mean "approved, and this is the result".
      const reason = (userResponse || '').trim();
      if (!approved && reason) {
        pending.resolve({ approved: false, reason });
      } else {
        pending.resolve(approved);
      }
    }
  }

  /**
   * Schedule a mode transition after the current agent run completes.
   * Injects the context from the previous mode and starts a new run.
   */
  private pendingModeTransition: { targetMode: string; context: string } | null = null;

  private scheduleModeTransition(targetMode: string, context: string): void {
    this.pendingModeTransition = { targetMode, context };
  }

  /**
   * Create session tasks from an approved plan's steps.
   * These appear in the Ava tab of the task sidebar.
   */
  private createTasksFromPlan(args?: Record<string, unknown>): void {
    if (!args || !this.taskManager) return;
    try {
      const steps = args.steps as Array<{ description: string; files?: string[] }> | undefined;
      if (!steps || !Array.isArray(steps)) return;

      // Clear any existing session tasks so the new plan starts fresh
      this.taskManager.clearSessionTasks();

      for (let i = 0; i < steps.length; i++) {
        const step = steps[i];
        const title = `Step ${i + 1}: ${step.description}`;
        this.taskManager.addSessionTask({
          id: `plan-step-${i}-${Date.now()}`,
          title,
          status: 'todo',
        });
      }

      // Push updated session tasks to the webview
      this.pushSessionTasksUpdate();
      this.log(`Created ${steps.length} session tasks from approved plan`);
    } catch (err) {
      this.log(`Failed to create tasks from plan: ${err}`);
    }
  }

  /**
   * Broadcast the current session task list to both the chat webview and the
   * dashboard panel. Called whenever task status changes (Builder execution
   * progress, plan approval, blockers).
   */
  private pushSessionTasksUpdate(): void {
    if (!this.taskManager) return;
    const sessionTasks = this.taskManager.getSessionTasks();
    this.postMessage({
      type: 'session_tasks',
      tasks: sessionTasks.map(t => ({ id: t.id, title: t.title, status: t.status })),
    });
    if (DashboardPanel.currentPanel) {
      DashboardPanel.currentPanel.notifySessionTasksUpdated(
        sessionTasks.map(t => ({
          id: t.id,
          title: t.title,
          // Map core's TaskStatus -> dashboard's narrower 3-state vocabulary.
          // 'blocked' surfaces as 'pending' so the user sees it as still-to-do.
          status: t.status === 'done'
            ? 'completed' as const
            : t.status === 'in-progress'
              ? 'in_progress' as const
              : 'pending' as const,
        })),
      );
    }
  }

  private deriveErrorInfo(error: unknown): { message: string; code: string; suggestion: string } {
    return deriveErrorInfoFn(error);
  }

  private formatToolSummary(toolName: string, args: Record<string, unknown>): string {
    return formatToolSummaryFn(toolName, args);
  }

  // ── Webview HTML ───────────────────────────────────────────────────────────

  private postMessage(message: ExtToWebviewMessage): void {
    // Stamp the lane of the in-flight turn so the dashboard's two chat
    // surfaces (main chat + the Ava Health & Fitness tab) each render only
    // their own stream — both live in the same webview, so without this tag a
    // health turn's deltas would leak into the main chat. Default 'main', so
    // every existing surface behaves exactly as before; the Ava tab opts in by
    // filtering for lane === 'health'. Additive field — non-chat consumers
    // ignore it.
    (message as { lane?: 'main' | 'health' | 'learning' | 'design' | 'brainstorm' }).lane = this.activeLane;

    // Broadcast to all active webviews — keeps sidebar + editor panel in sync
    this.view?.webview.postMessage(message);
    this.panel?.webview.postMessage(message);

    // Forward to unified dashboard panel with type remapping
    if (this.externalPostMessage) {
      if (message.type === 'init') {
        // Remap init → chat_init to avoid collision with dashboard init
        this.externalPostMessage({ ...message, type: 'chat_init' } as any);
      } else {
        this.externalPostMessage(message);
      }
    }
  }

  private getHtmlForWebview(webview: vscode.Webview): string {
    // Cache-bust the fixed-name entry bundle. index.js/index.css are NOT
    // content-hashed (only the lazy locale chunks are), so their webview URL is
    // identical across builds and Electron serves a stale copy — the webview
    // wouldn't pick up a rebuild even after restarting. Append the file's mtime
    // as ?v= so every rebuild yields a fresh URL.
    const distDir = vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview');
    // Unique per render so a retained/cached webview can never reuse the URL.
    let mtime = '0';
    try { mtime = String(Math.floor(require('node:fs').statSync(vscode.Uri.joinPath(distDir, 'index.js').fsPath).mtimeMs)); } catch { /* dev */ }
    const stamp = `${mtime}-${Date.now()}`;
    const scriptUri = `${webview.asWebviewUri(vscode.Uri.joinPath(distDir, 'index.js'))}?v=${stamp}`;
    const styleUri = `${webview.asWebviewUri(vscode.Uri.joinPath(distDir, 'index.css'))}?v=${stamp}`;
    this.log(`[webview-html] built getHtml — script=${scriptUri}`);
    // Ava's preset chat avatar — absolute webview-resource:// URL
    // exposed via #root dataset; MessageBubble reads it at render time.
    const avaAvatarUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview', 'ava-avatar.jpeg'),
    );
    // The USER's avatar, injected exactly the way Ava's is above. Read
    // synchronously into the HTML rather than fetched over a message: a round
    // trip is one more thing that can fail to complete, and when it did the
    // bubble fell back to a generic icon with a valid picture sitting on disk.
    // Ava's image has always worked because it never leaves the HTML.
    let userAvatarData = '';
    try {
      const raw = require('node:fs').readFileSync(
        require('node:path').join(require('node:os').homedir(), '.ava', 'avatar.dat'),
        'utf-8',
      );
      if (typeof raw === 'string' && raw.startsWith('data:image/')) userAvatarData = raw;
    } catch { /* no avatar set — initials, then the person glyph */ }

    const nonce = getNonce();

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'none';
                 style-src ${webview.cspSource} 'unsafe-inline';
                 script-src 'nonce-${nonce}';
                 font-src ${webview.cspSource};
                 img-src ${webview.cspSource} https: data:;">
  <link href="${styleUri}" rel="stylesheet">
  <title>Ava Supernova</title>
</head>
<body>
  <div id="root" data-ava-avatar-uri="${avaAvatarUri}" data-user-avatar="${userAvatarData}"><div style="display:flex;align-items:center;justify-content:center;height:100vh;opacity:0.3;font-size:13px;font-family:var(--vscode-font-family)">Loading Ava…</div></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}
