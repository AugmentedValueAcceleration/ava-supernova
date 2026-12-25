import * as vscode from 'vscode';
import * as os from 'node:os';
import * as path from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import * as https from 'node:https';
import * as http from 'node:http';

/** Normalise a Creative Studio asset type to a local-store CreativeKind. */
function normaliseCreativeKind(raw?: string): CreativeKind {
  const k = (raw ?? '').toLowerCase();
  if (k === 'video') return 'video';
  if (k === 'music' || k === 'audio') return 'music';
  if (k === 'voice') return 'voice';
  if (k === 'sfx') return 'sfx';
  return 'image';
}

/** Simple JSON GET for use in extension host (no global fetch in Electron) */
function httpGetJson(url: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https') ? https : http;
    mod.get(url, (res) => {
      let raw = '';
      res.on('data', (c: string) => (raw += c));
      res.on('end', () => {
        try { resolve(JSON.parse(raw)); }
        catch { reject(new Error(`Invalid JSON from ${url}`)); }
      });
    }).on('error', reject);
  });
}
import {
  TaskManager, migrateGlobalTasksToSubfolder, JournalManager, AVA_HOME,
  resolveLocale,
  probeLocalServer, saveLocalServerInfo, readLocalServerInfo, setLocalModelContext, localModelDefinitions,
  saveLocalServers, normaliseBaseUrl, findLocalServers, testLocalModel, lmStudioServerOff, lmStudioOffAt,
  loadPersonality, savePersonality, resetPersonality,
  loadDatasetConfig, saveDatasetConfig, configPathFor,
  exportEncryptedBackup, importEncryptedBackup, gatherBundle,
  // Factory reset — the engine is in core so the IDE runs the same one.
  scanCategories, executeReset, resetCategories,
  type ResetHost, type ResetReport,
  // Per-type export/import is shared with the IDE — one implementation, in core.
  exportDataType, importDataType, isCoreDataType, NotImportableError,
  type DatasetConfig,
  // Calendar days in the user's terms, not UTC's — core/src/core/dates.ts.
  todayLocal,
  testProviderKey,
  // Design Studio 3D — open a model in Blender from the Library.
  blenderFor, olderBlenderWarning, blenderMissingMessage, setBlenderPath, blenderStatus, BLENDER_DOWNLOAD_URL,
  BlenderLive, blenderLiveWanted, setBlenderLiveWanted,
  listModels, checkOutsideChanges, agreeModelBrief, saveModelBriefEdits, briefFieldsFor, removeFoundPicture, agreeClipBrief, saveClipBriefEdits, clipCardFields, pickModelOption, addModelReference, MODEL_ART_TYPES, UnsavedInBlenderError,
  findGimp, setGimpPath, gimpStatus, gimpMissingMessage, GIMP_DOWNLOAD_URL,
  listImageWork, restoreImageStep, chooseImageMain, keepImageVersion, deleteImageVersion, agreeImageBrief, saveImageBriefEdits, pickImageOption, addImageReference, deleteDesignWork, readImageFinals, removeImageFinal, IMAGE_BRIEF_FIELDS,
  // Library folders + their own uploads (Library folders and packs, Phase 1).
  readFolders, createFolder, renameFolder, moveFolder, deleteFolder, addToFolder, removeFromFolder, setMemberPick, missingFiles, uploadToLibrary, UPLOAD_KINDS,
  exportFolder, previewFolderExport, setFolderNote, STORE_PROFILES, STORE_TRADEMARK_NOTICE,
  loadSafetyProfile, hasHardRules, fetchSafetyFacts, checkRecipeSafety, checkExerciseSafety, type StoreId, restoreModelStep, touchLibraryEntry, refreshLibraryClips, agreePackPlan, editPlanItem, deletePackPlan, planStatuses,
  brandKitsForApps, importBrandKits, saveBrandKit, deleteBrandKit, setActiveBrandKit, setBrandLogoFromFile, linkBrandKit, unlinkBrandKit, agreeBrandKit, setBrandPiece, kitLibraryChoices, isLibraryFile, addPieceFromLibrary, addPieceUpload, removePieceFile, fontChoices, installFontTheyChose, type BrandKitRecord,
  AvaMemory, memoryPage, memoryV4Root, removeOldMemoryFiles, type PageOp,
  MemorySession, profileOverview, writeProfileVisibility,
  McpServers, mcpPage, brainstormPage,
  listModelProfiles, saveModelProfile, deleteModelProfile, setActiveModelProfile, profileModelRows, profileFleetRows, THINKING_FLOOR,
  fleetSeatModels, fleetsState, createCustomFleet, updateCustomFleet, deleteCustomFleet, readCustomFleets, previewFleetImport, importCustomFleet,
} from '@ava/core';
import type { Personality, ModelDefinition } from '@ava/core';
import type { TaskEntry as CoreTaskEntry, JournalDay, JournalEntry, JournalKind } from '@ava/core';
import { getNonce } from '../utils/nonce.js';
import { loadLocalServers, localServerKeySecret } from '../local-servers.js';
import { apiFetch, getDeviceId } from '../utils/platform-api.js';
import { markShared } from './onboarding-state.js';
import type { AvaViewProvider } from './AvaViewProvider.js';
import type {
  ExtToDashboardMessage,
  DashboardToExtMessage,
  DashboardSettings,
  ConversationEntry,
  ProviderKeyStatus,
  DashboardTaskEntry,
  DashboardJournalEntry,
  DashboardJournalDay,
  LibraryPath,
  LibraryPathDetail,
  LibraryPaper,
  PapersTab,
  HealthExerciseSummary,
  HealthExerciseDetail,
  HealthRecipeSummary,
  HealthRecipeDetail,
  HealthTaxonomies,
  CuratedPlanSummary,
  HealthPlanDay,
  CuratedPlanDetail,
  HealthProfile,
  GeneralProfile,
  HealthDailyPlan,
  HealthPlan,
  HealthPlanSummary,
  ReleaseNote,
  RoadmapTheme,
} from './dashboard-message-types.js';
import * as healthStore from './health-file-store.js';
import type { GymSession } from '@ava/core/health';
import { readGeneralProfile, writeGeneralProfile, emptyGeneralProfile } from './general-file-store.js';
import { readLearnerProfile, writeLearnerProfile } from './learner-file-store.js';
import { planRefs } from '@ava/core/health/library-fit';
import { catalogueNamesUrl, mergeCatalogueNames, emptyCatalogueNames, type CatalogueNames } from '@ava/core/health/catalogue-names';
import { buildForYou, applyForYouAction } from '@ava/core/health/for-you';
import { decodeResults, sessionFromResults } from '@ava/core/health/share-results';
import { progressionAfterSession, lastTimesForDay, applyProgression } from '@ava/core/health/progression';
import { deriveProgression, finishLesson, libraryPathToCurriculum, takeUpCourse, recordStep, recordWarmUp, type LearningStore, type LibraryPathInput, type WarmUpItem } from '@ava/core/learning';
import { buildCertificateMarkdown, buildCvMarkdown, renderProgressionPdf } from '@ava/core/learning/export';
import { optionalFontsStatus, downloadOptionalFonts, removeOptionalFonts } from '@ava/core/authoring/pdf-fonts';
import { DocumentViewerPanel } from './DocumentViewerPanel';
import { exportDocument } from '@ava/core/authoring';
import { modelFolder, readLocalCreative, readLocalCreativeSized, saveLocalCreative, deleteLocalCreative, pruneLocalCreative, renameLocalCreative, copyCreativeToProject, type CreativeKind } from './creative-store.js';
import { scanStorage, reclaimStorage, measureProjects, readProjectsUsage } from './storage-scan.js';
import { projectsHomeFrom } from '@ava/core/projects/home';
import { readUsage, usageCsv, usageDir } from '@ava/core/usage';
import { finishClip, makeImage, makeVoice, readMakerChoices, resolveMaker, saveMakerChoice, startClip } from '@ava/core/creative/make-media';
import { NO_MAKER_KEY, makerOfModel, type MediaKind } from '@ava/core/creative';

/** Chat message types that should be forwarded to AvaViewProvider */
const CHAT_MESSAGE_TYPES = new Set([
  'send_message', 'palette_intent', 'tool_confirmation_response', 'switch_model', 'clear_chat', 'restore_room',
  'cancel', 'interrupt', 'request_history', 'load_chat_conversation',
  'delete_chat_conversation', 'search_history', 'rename_conversation',
  'pin_conversation', 'export_conversation', 'new_chat', 'compress_context',
  'set_provider_source',
  'pong', 'request_today_tasks', 'request_all_tasks', 'toggle_task', 'panel_create_task',
  // grant_secret must reach AvaViewProvider — it owns the SecretAccess working
  // set that resolves {{secret:<id>}} handles at tool-execution time.
  'rate_message', 'save_secrets', 'grant_secret',
  // The Plans tab. AvaViewProvider owns projectRoot, so it is the only place
  // that can read Decisions/records/ — a message missing from this Set is
  // silently dropped here rather than erroring, which is exactly how the tab
  // came up empty on a project whose record was visible in the Explorer.
  'list_plan_records', 'open_plan_record',
  // The document workspace. AvaViewProvider owns the filesystem access —
  // the webview cannot read or write a file itself — so these must reach it.
  'read_document', 'write_document', 'set_open_document', 'list_documents', 'browse_document',
  // Found by the guard written for the above, all three long-standing: the
  // dashboard sends them, AvaViewProvider has handlers for them, and this Set
  // was throwing them away. Ticking a subtask, editing a task, and loading
  // secrets have therefore done nothing at all on this surface.
  'toggle_subtask', 'panel_update_task', 'load_secrets',
]);

// ─── Platform API ─────────────────────────────────────────────────────────────


// BYOK provider key secrets
const PROVIDER_KEY_SECRETS: Record<string, string> = {
  deepseek: 'ava-supernova.provider.deepseek.apiKey',
  kimi: 'ava-supernova.provider.kimi.apiKey',
  glm: 'ava-supernova.provider.glm.apiKey',
  qwen: 'ava-supernova.provider.qwen.apiKey',
  mistral: 'ava-supernova.provider.mistral.apiKey',
  xiaomi: 'ava-supernova.provider.xiaomi.apiKey',
  tencent: 'ava-supernova.provider.tencent.apiKey',
  nvidia: 'ava-supernova.provider.nvidia.apiKey',
  minimax: 'ava-supernova.provider.minimax.apiKey',
  // Web search, optional — DuckDuckGo is used without it.
  brave: 'ava-supernova.provider.brave.apiKey',
};


// ─── DashboardPanel ───────────────────────────────────────────────────────────

/**
 * How long we keep asking Wan for a clip.
 *
 * Named once because two things wait on it — the poll loop, and the design
 * tool's own timeout — and when they were separate numbers the tool started
 * giving up half an hour before the poll did.
 *
 * Measured 28 August on wan3.0: two 30-second renders of the same shape took 8
 * minutes and 25. A timeout is the expensive failure here (the render succeeds,
 * we are billed, the user is told it failed), so the ceiling is generous.
 */
const VIDEO_POLL_CEILING_MS = 45 * 60 * 1000;

export class DashboardPanel {
  /** The open project. AvaViewProvider owns it; brand kits follow it. */
  static projectRoot: string | undefined;
  public static currentPanel: DashboardPanel | undefined;
  private static readonly viewType = 'ava-supernova.dashboard';

  private readonly panel: vscode.WebviewPanel;
  private readonly extensionUri: vscode.Uri;
  private readonly context: vscode.ExtensionContext;
  private readonly secrets: vscode.SecretStorage;
  private disposables: vscode.Disposable[] = [];
  private taskManager?: TaskManager;
  /** Stops watching the task files (started with the task manager). */
  private stopTaskWatch?: () => void;
  private journalManager?: JournalManager;
  private viewProvider?: AvaViewProvider;

  // Design Studio tool bridge — the Design Architect's tools (run in the agent)
  // send a command here; we relay it to the Design Studio webview and resolve
  // when it replies. Keyed by requestId. See requestFromDesign / handleDesignToolResult.
  private designToolPending = new Map<string, {
    resolve: (r: { ok: boolean; data?: unknown; error?: string }) => void;
    timer: ReturnType<typeof setTimeout>;
  }>();
  private designReqSeq = 0;

  // Weather cache (30 minutes)
  private weatherCache: { data: ExtToDashboardMessage & { type: 'weather_loaded' }; timestamp: number } | null = null;
  private static readonly WEATHER_CACHE_TTL = 30 * 60 * 1000;

  // ─── Static factory ────────────────────────────────────────────────────────

  public static show(extensionUri: vscode.Uri, context: vscode.ExtensionContext, viewProvider?: AvaViewProvider): void {
    const column = vscode.ViewColumn.One;

    if (DashboardPanel.currentPanel) {
      DashboardPanel.currentPanel.panel.reveal(column);
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      DashboardPanel.viewType,
      'Ava Supernova',
      column,
      {
        enableScripts: true,
        localResourceRoots: DashboardPanel.localResourceRoots(extensionUri),
        retainContextWhenHidden: true,
      },
    );

    DashboardPanel.currentPanel = new DashboardPanel(panel, extensionUri, context, viewProvider);
  }

  /** Attach to a panel VS Code has RESTORED from the last session — same
   *  tab, same position, no re-opening. Registered through
   *  registerWebviewPanelSerializer in extension.ts; the activation event
   *  `onWebviewPanel:ava-supernova.dashboard` wakes the extension for it.
   *  The panel's options are not persisted, so they are set again here. */
  public static restore(panel: vscode.WebviewPanel, extensionUri: vscode.Uri, context: vscode.ExtensionContext, viewProvider?: AvaViewProvider): void {
    if (DashboardPanel.currentPanel) {
      // Two panels would mean two dashboards fighting over one state; keep
      // the live one and let the restored shell go.
      panel.dispose();
      return;
    }
    panel.webview.options = {
      enableScripts: true,
      localResourceRoots: DashboardPanel.localResourceRoots(extensionUri),
    };
    DashboardPanel.currentPanel = new DashboardPanel(panel, extensionUri, context, viewProvider);
  }

  /** Webview localResourceRoots — the dashboard bundle root is fixed, but
   *  every workspace folder is allowed too so the Library page can serve
   *  images / audio / video that live in the user's project. Without these
   *  roots, asWebviewUri() returns a URI the webview will refuse to load and
   *  locally-saved videos in particular show as broken (they can't be
   *  inlined as base64 — too large). */
  private static localResourceRoots(extensionUri: vscode.Uri): vscode.Uri[] {
    const roots: vscode.Uri[] = [
      vscode.Uri.joinPath(extensionUri, 'dist', 'dashboard'),
      // The local creative gallery lives under ~/.ava/users/<id>/creative — allow
      // the webview to load those images/videos via asWebviewUri.
      vscode.Uri.file(AVA_HOME),
    ];
    for (const folder of vscode.workspace.workspaceFolders ?? []) roots.push(folder.uri);
    return roots;
  }

  /** Reveal the dashboard and (re)show the welcome overlay. Used by the
   *  "Ava: Show Welcome Tour" command — non-destructive, works even when the
   *  "show on startup" setting is off. */
  public static showWelcomeTour(extensionUri: vscode.Uri, context: vscode.ExtensionContext, viewProvider?: AvaViewProvider): void {
    const existed = !!DashboardPanel.currentPanel;
    DashboardPanel.show(extensionUri, context, viewProvider);
    // If the panel was already open, post immediately. A freshly-created panel
    // shows the welcome via its init payload (when the setting is on); if the
    // setting is off, the post after webview_ready handles it.
    if (existed) DashboardPanel.currentPanel?.post({ type: 'show_welcome' });
    else DashboardPanel.currentPanel?.queueWelcomeTour();
  }

  /** Open the dashboard on one page — the sidebar's deep links (welcome shortcuts,
   *  the add-key step, the Brainstorm room hand-off). A fresh panel shows it once
   *  the webview is ready. `primer` starts a new brainstorm with it. */
  public static openPage(extensionUri: vscode.Uri, context: vscode.ExtensionContext, viewProvider: AvaViewProvider | undefined, page: string, primer?: string, room?: string): void {
    DashboardPanel.show(extensionUri, context, viewProvider);
    const p = DashboardPanel.currentPanel;
    if (!p) return;
    const msg = { type: 'open_page', page, ...(primer ? { primer } : {}), ...(room ? { room } : {}) } as never;
    if (p.webviewReady) p.post(msg);
    else p.pageQueued = msg;
  }
  private webviewReady = false;
  private pageQueued: never | null = null;

  /** Show the welcome once the webview signals ready (for freshly-opened panels). */
  private welcomeTourQueued = false;
  /** Results from the phone waiting for a freshly-opened panel to be ready. */
  private resultsQueued: string | null = null;

  /** A results link opened Ava (Health Part 6): show "Add this session?". */
  public static importResults(extensionUri: vscode.Uri, context: vscode.ExtensionContext, viewProvider: AvaViewProvider | undefined, payload: string): void {
    const existed = !!DashboardPanel.currentPanel;
    DashboardPanel.show(extensionUri, context, viewProvider);
    const p = DashboardPanel.currentPanel;
    if (!p) return;
    if (existed) void p.sendResults(payload);
    else p.resultsQueued = payload;
  }

  /** Check a results link and hand it to the screen; a bad one says so. */
  private async sendResults(text: string): Promise<void> {
    const results = await decodeResults(text);
    this.post({ type: 'results_import', results, payload: results ? (text.includes('#') ? text.slice(text.indexOf('#') + 1) : text).trim() : null } as never);
  }
  private announcementTimer: ReturnType<typeof setInterval> | null = null;

  /** Fetch the hub-set announcement messages (same feed as the website banner)
   *  and push them to the header ticker. Public endpoint, no key; silent on
   *  failure (offline / not signed in → no ticker). */
  private async fetchAnnouncement(): Promise<void> {
    try {
      const res = await fetch('https://avasupernova.com/api/announcement', { headers: { accept: 'application/json' } });
      if (!res.ok) return;
      const data = (await res.json()) as { messages?: unknown };
      const messages = Array.isArray(data.messages)
        ? data.messages.filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
        : [];
      this.post({ type: 'announcement_loaded', messages } as never);
    } catch { /* offline / blocked — no ticker, no noise */ }
  }
  private queueWelcomeTour(): void {
    this.welcomeTourQueued = true;
  }

  // ─── Constructor ───────────────────────────────────────────────────────────

  private constructor(
    panel: vscode.WebviewPanel,
    extensionUri: vscode.Uri,
    context: vscode.ExtensionContext,
    viewProvider?: AvaViewProvider,
  ) {
    this.panel = panel;
    this.extensionUri = extensionUri;
    this.context = context;
    this.secrets = context.secrets;
    this.viewProvider = viewProvider;

    // A key added or removed in the IDE (shared keychain) shows here without
    // reopening the dashboard.
    // Blender Live's status follows Blender opening and closing; the room shows it as it changes.
    const offLive = BlenderLive.current().onChange(() => { void this.postBlenderLiveStatus(); });
    this.disposables.push({ dispose: offLive });
    this.disposables.push(this.secrets.onDidChange(async (e) => {
      if (!Object.values(PROVIDER_KEY_SECRETS).includes(e.key)) return;
      this.post({ type: 'provider_keys_updated', providerKeys: await this.getProviderKeyStatus() });
    }));

    // The Library follows the creative folder's index. Ava's 3D models are
    // written by core (design_build_model), not through this panel, so without
    // this a model she just built would not appear until the Library reopened.
    // Also catches assets made in the IDE, which shares the folder.
    {
      // Both folders must EXIST before they are watched: a watcher on a missing
      // base never fires, so the first brief Ava proposed on a fresh machine
      // never reached the card (3 Nov 2026). Created up front; empty is fine.
      try {
        mkdirSync(path.join(AVA_HOME, 'creative', 'blender'), { recursive: true });
        mkdirSync(path.join(AVA_HOME, 'creative', 'gimp'), { recursive: true });
      } catch { /* watched anyway */ }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const watcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.Uri.file(path.join(AVA_HOME, 'creative')), 'metadata.json'),
      );
      const reload = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { void this.loadLocalCreative(); void this.loadModels(); void this.loadImageWork(); }, 400);
      };
      watcher.onDidChange(reload); watcher.onDidCreate(reload);
      // The 3D room's cards follow each model's brief.json (Ava proposes it
      // from core) as well as the index.
      const briefs = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.Uri.file(path.join(AVA_HOME, 'creative', 'blender')), '*/{brief,history}.json'),
      );
      briefs.onDidChange(reload); briefs.onDidCreate(reload); briefs.onDidDelete(reload);
      // Versions of a model she puts on the stage.
      const modelOptions = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.Uri.file(path.join(AVA_HOME, 'creative', 'blender')), '*/options/*/set.json'),
      );
      modelOptions.onDidChange(reload); modelOptions.onDidCreate(reload);
      this.disposables.push(modelOptions);
      const imageBriefs = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.Uri.file(path.join(AVA_HOME, 'creative', 'gimp')), '*/brief.json'),
      );
      imageBriefs.onDidChange(reload); imageBriefs.onDidCreate(reload); imageBriefs.onDidDelete(reload);
      // Versions she puts on the stage, and the files she marks final.
      const imageOptions = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.Uri.file(path.join(AVA_HOME, 'creative', 'gimp')), '*/{options,finals,history,main}.json'),
      );
      imageOptions.onDidChange(reload); imageOptions.onDidCreate(reload); imageOptions.onDidDelete(reload);
      // Brand kits: one file, shared with the IDE and changed by Ava's tool.
      const kitsFile = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.Uri.file(AVA_HOME), 'brand-kits.json'),
      );
      const kitsChanged = () => { void this.postBrandKits(); };
      kitsFile.onDidChange(kitsChanged); kitsFile.onDidCreate(kitsChanged);
      this.disposables.push(kitsFile);
      // Model profiles: the IDE edits the same file.
      const profilesFile = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.Uri.file(AVA_HOME), 'model-profiles.json'),
      );
      const profilesChanged = () => { void this.postModelProfiles(); };
      profilesFile.onDidChange(profilesChanged); profilesFile.onDidCreate(profilesChanged); profilesFile.onDidDelete(profilesChanged);
      this.disposables.push(profilesFile);
      // Your own fleets: the IDE edits the same file.
      const fleetsWatch = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.Uri.file(AVA_HOME), 'fleets.json'),
      );
      // Model profiles list your fleets too (part 7), so both follow the file.
      const fleetsChanged = () => { void this.postFleets(); void this.postModelProfiles(); };
      fleetsWatch.onDidChange(fleetsChanged); fleetsWatch.onDidCreate(fleetsChanged); fleetsWatch.onDidDelete(fleetsChanged);
      this.disposables.push(fleetsWatch);
      this.disposables.push(watcher, briefs, imageBriefs, imageOptions, { dispose: () => { if (timer) clearTimeout(timer); } });
    }

    // The Usage timeline follows ~/.ava/usage: a line written by this window,
    // another window or the IDE tells the page to read again. Debounced — a
    // turn writes several lines in a burst.
    {
      try { mkdirSync(usageDir(), { recursive: true }); } catch { /* watched anyway */ }
      let usageTimer: ReturnType<typeof setTimeout> | undefined;
      const usageWatcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.Uri.file(usageDir()), '*.jsonl'),
      );
      const usageChanged = () => {
        if (usageTimer) clearTimeout(usageTimer);
        usageTimer = setTimeout(() => this.post({ type: 'usage_ledger_changed' }), 1500);
      };
      usageWatcher.onDidChange(usageChanged); usageWatcher.onDidCreate(usageChanged);
      this.disposables.push(usageWatcher, { dispose: () => { if (usageTimer) clearTimeout(usageTimer); } });
    }

    this.panel.iconPath = vscode.Uri.joinPath(extensionUri, 'media', 'AvaSupernovaIcon.png');

    // Register message handler BEFORE setting HTML to catch webview_ready
    this.panel.webview.onDidReceiveMessage(
      (msg: DashboardToExtMessage) => this.handleMessage(msg),
      null,
      this.disposables,
    );

    this.panel.webview.html = this.getHtml(panel.webview);

    // Wire up AvaViewProvider to post chat messages through this panel's webview
    if (viewProvider) {
      viewProvider.setUnifiedWebview((msg) => {
        this.panel.webview.postMessage(msg);
      });
    }

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
  }

  // ─── Message handler ───────────────────────────────────────────────────────

  private async handleMessage(msg: DashboardToExtMessage): Promise<void> {
    // Forward chat messages to AvaViewProvider
    if (CHAT_MESSAGE_TYPES.has(msg.type) && this.viewProvider) {
      await this.viewProvider.handleChatMessage(msg as unknown as Record<string, unknown>);
      return;
    }

    switch (msg.type) {
      /**
       * Serve one language's UI strings from dist/locales/<locale>.json.
       *
       * Read from disk per request rather than cached in memory: it happens once
       * at boot and again only when someone switches language, and a 371KB
       * string map held forever to save a rare read is the wrong trade in a
       * process that is already the heaviest thing in the window.
       *
       * Every failure answers with strings: null rather than staying silent. The
       * bug this replaces was a silent one — nineteen languages showed English
       * because a failure was swallowed — so "I looked and there is nothing"
       * must be distinguishable from "nobody answered".
       */
      case 'request_locale_strings': {
        const requested = typeof msg.locale === 'string' ? msg.locale : 'en';
        // Only ever a bare locale tag. The value reaches a file path, so nothing
        // that could climb out of dist/locales is allowed near it.
        const safe = /^[a-zA-Z]{2}(-[a-zA-Z]{2})?$/.test(requested) ? requested : 'en';
        if (safe !== requested) {
          this.log(`[locale] refused suspicious locale "${requested}" — falling back to en`);
        }
        try {
          const fs = await import('node:fs/promises');
          const file = vscode.Uri.joinPath(this.extensionUri, 'dist', 'locales', `${safe}.json`).fsPath;
          const raw = await fs.readFile(file, 'utf8');
          const strings = JSON.parse(raw) as Record<string, string>;
          this.log(`[locale] sent ${Object.keys(strings).length} strings for ${safe}`);
          this.panel.webview.postMessage({ type: 'locale_strings', locale: safe, strings });
        } catch (err) {
          this.log(`[locale] no strings for ${safe}: ${err instanceof Error ? err.message : String(err)}`);
          this.panel.webview.postMessage({ type: 'locale_strings', locale: safe, strings: null });
        }
        break;
      }

      case 'webview_ready': {
        const tReady = Date.now();
        this.log(`[health-perf] HOST recv webview_ready at ${tReady}`);
        await this.sendInit();
        void this.sendMemoryV4Status();
        this.log(`[health-perf] HOST sendInit done ${Date.now() - tReady}ms`);
        // Hub-set announcement ticker — same feed as the website banner. Fetch
        // now and refresh every 10 min so hub updates reach users in-app.
        void this.fetchAnnouncement();
        if (!this.announcementTimer) this.announcementTimer = setInterval(() => void this.fetchAnnouncement(), 10 * 60_000);
        // A "Show Welcome Tour" command opened this fresh panel — force-show
        // the overlay now that the webview is ready (covers the setting-off case).
        if (this.welcomeTourQueued) {
          this.welcomeTourQueued = false;
          this.post({ type: 'show_welcome' });
        }
        if (this.resultsQueued) {
          const payload = this.resultsQueued;
          this.resultsQueued = null;
          void this.sendResults(payload);
        }
        this.webviewReady = true;
        if (this.pageQueued) {
          const msg = this.pageQueued;
          this.pageQueued = null;
          this.post(msg);
        }
        // Also initialise the chat engine
        if (this.viewProvider) {
          this.viewProvider.initChatForUnifiedPanel().catch((err) => console.error('[Ava] Chat init failed:', err));
        }
        break;
      }

      case 'factory_reset_scan':
        await this.handleFactoryResetScan();
        break;

      case 'factory_reset_execute':
        await this.handleFactoryResetExecute(msg.categories);
        break;

      case 'save_provider_key':
        await this.saveProviderKey(msg.provider, msg.apiKey);
        break;

      // Onboarding + Settings: TEST a pasted key, and save it unless the
      // provider refused it. "Could not check" still saves — a provider being
      // down for a minute is not a reason to lose what was pasted.
      case 'test_provider_key': {
        const result = await testProviderKey(msg.provider, msg.apiKey);
        const save = result.status !== 'invalid' && !!PROVIDER_KEY_SECRETS[msg.provider];
        if (save) await this.saveProviderKey(msg.provider, msg.apiKey.trim());
        this.log(`[keys] tested ${msg.provider}: ${result.status}${save ? ' (saved)' : ''}`);
        this.post({ type: 'provider_key_tested', provider: msg.provider, result, saved: save });
        break;
      }

      // The onboarding's Welcome screen. Same flag the chat sidebar sets.
      case 'accept_consent':
        await this.context.globalState.update('ava.consentAccepted', new Date().toISOString());
        void markShared({ consent: true }).catch(() => {});
        break;

      case 'finish_onboarding':
        await this.context.globalState.update('ava.onboardedV2', true);
        void markShared({ onboarded: true }).catch(() => {});
        break;

      case 'remove_provider_key':
        await this.removeProviderKey(msg.provider);
        break;

      case 'load_local_servers':
        await this.postLocalServers();
        void this.findLocalServers();
        break;

      case 'find_local_servers':
        await this.findLocalServers();
        break;

      case 'save_local_server':
        await this.saveLocalServer(msg);
        break;

      case 'remove_local_server':
        await this.removeLocalServer(String(msg.baseUrl ?? ''));
        break;

      case 'detect_local_models':
        await this.detectLocalModels(msg.baseUrl, msg.apiKey);
        break;

      case 'test_local_model':
        await this.testLocalModel(String(msg.baseUrl ?? ''), String(msg.modelId ?? ''));
        break;

      case 'set_local_model_context':
        await setLocalModelContext(normaliseBaseUrl(String(msg.baseUrl ?? '')), String(msg.modelId ?? ''), typeof msg.contextLength === 'number' ? msg.contextLength : null);
        await this.postLocalServers();
        break;


      case 'save_settings':
        // Write to VS Code config only.
        this.saveSettings(msg.settings);
        break;

      case 'dataset:get_config': {
        const cfgPath = configPathFor(path.join(AVA_HOME, 'datasets'));
        const cfg = await loadDatasetConfig(cfgPath);
        this.post({ type: 'dataset:config', config: cfg } as any);
        break;
      }

      case 'dataset:set_config': {
        const cfgPath = configPathFor(path.join(AVA_HOME, 'datasets'));
        const incoming = (msg as { config: DatasetConfig }).config;
        await saveDatasetConfig(cfgPath, incoming);
        this.post({ type: 'dataset:config', config: incoming } as any);
        break;
      }

      case 'set_category_permission':
        // Persist locally + apply to the registry (was session-only before).
        if ((this.viewProvider as any)?.setSavedCategoryPermission && (msg as any).category && (msg as any).permission) {
          (this.viewProvider as any).setSavedCategoryPermission((msg as any).category, (msg as any).permission);
        }
        break;

      case 'set_permission_preset':
        // Clears the saved categories first: the config write below re-inits
        // the session, which reads them.
        this.viewProvider?.choosePermissionPreset?.(msg.mode);
        await vscode.workspace.getConfiguration('ava-supernova')
          .update('preferences.permissionMode', msg.mode, vscode.ConfigurationTarget.Global);
        break;

      case 'export_audit_log': {
        // Build the exportable bundle and hand it to the user via the
        // VS Code Save-As dialog. Stays entirely on-disk — nothing ever
        // leaves the machine. Format flag chooses Markdown (human) vs
        // JSON (structured / SIEM ingest).
        const fmt = (msg as { format?: 'markdown' | 'json' }).format ?? 'markdown';
        try {
          const { readEntries, annotateIntegrity, buildExport } = require('@ava/core/audit') as typeof import('@ava/core/audit');
          const entries = annotateIntegrity(readEntries({}));
          const bundle = buildExport(entries, fmt);
          const uri = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.file(bundle.filename),
            filters: fmt === 'json' ? { JSON: ['json'] } : { Markdown: ['md'] },
          });
          if (!uri) break;
          const fs = await import('node:fs/promises');
          await fs.writeFile(uri.fsPath, bundle.content, 'utf-8');
          this.post({ type: 'info', message: `Audit exported to ${uri.fsPath}` } as any);
        } catch (err) {
          this.post({ type: 'error', message: `Audit export failed: ${err instanceof Error ? err.message : err}` } as any);
        }
        break;
      }
      case 'request_audit_log': {
        // Read from the persistent JSONL store first — it includes
        // entries from prior sessions. Fall back to the in-memory
        // recent buffer if the persistent read fails for any reason
        // (first run, fs error, etc.) so the tab is never empty when
        // there's data to show.
        let entries: unknown[];
        try {
          const { readEntries } = require('@ava/core/audit') as typeof import('@ava/core/audit');
          entries = readEntries({ limit: 1000 });
        } catch {
          entries = (this.viewProvider as any)?.auditLog || [];
        }
        if (!entries || entries.length === 0) {
          entries = (this.viewProvider as any)?.auditLog || [];
        }
        // Verify each file-mutation entry against the file on disk now, and
        // detect proactive-nudge findings — both via the one shared
        // @ava/core/audit engine so the extension + IDE never drift. The
        // webview localises findings from `kind` and renders integrity badges.
        let findings: unknown[];
        try {
          const { annotateIntegrity, annotateSecurity, detectPatterns } = require('@ava/core/audit') as typeof import('@ava/core/audit');
          const wsRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
          entries = annotateSecurity(annotateIntegrity(entries as any), wsRoot);
          findings = detectPatterns(entries as any);
        } catch { findings = []; }
        this.post({ type: 'audit_log', entries, findings } as any);
        break;
      }
      case 'request_audit_findings': {
        // Lightweight path for the Command Centre trust-nudge card — computes
        // just the findings (no 1000-entry payload, no integrity hashing).
        let findings: unknown[];
        try {
          const { readEntries, detectPatterns } = require('@ava/core/audit') as typeof import('@ava/core/audit');
          findings = detectPatterns(readEntries({ limit: 1000 }) as any);
        } catch { findings = []; }
        this.post({ type: 'audit_findings', findings } as any);
        break;
      }

      // ─── Design Studio generate lane (shape-as-dial → Qwen → server matte) ──
      case 'asset_forge_generate': {
        const m = msg as any;
        this.handleAssetForgeGenerate(m.body).catch(() => {});
        break;
      }

      // ─── Logo lane: trace a symbol raster → SVG (server vtracer) ────────────
      case 'asset_forge_vectorize': {
        const m = msg as any;
        this.handleAssetForgeVectorize(m.imageUrl, m.mode).catch(() => {});
        break;
      }

      // ─── Logo lane: read a bundled wordmark font off disk → base64 (CSP-free)
      case 'load_logo_font': {
        const m = msg as any;
        void (async () => {
          const file = String(m.file || '').replace(/[^A-Za-z0-9._-]/g, ''); // basename-safe
          try {
            const p = vscode.Uri.joinPath(this.extensionUri, 'dist', 'dashboard', 'fonts', file).fsPath;
            const fs = await import('node:fs/promises');
            const buf = await fs.readFile(p);
            this.post({ type: 'logo_font_loaded', file, success: true, base64: buf.toString('base64') });
          } catch (err) {
            this.post({ type: 'logo_font_loaded', file, success: false, error: err instanceof Error ? err.message : 'font read failed' });
          }
        })();
        break;
      }

      // ─── Design Studio video lane (Wan 2.5 submit + poll, host-proxied) ─────
      case 'asset_forge_video': {
        const m = msg as any;
        // designRequestId + title travel with the job so the HOST can answer the
        // design tool and save the clip itself when the poll finishes - neither
        // may wait on the canvas still holding a resolver ref minutes later.
        this.handleAssetForgeVideo(m.body, m.designRequestId, m.title).catch(() => {});
        break;
      }

      // ─── Design Studio voice lane (Qwen3-TTS synchronous, host-proxied) ─────
      case 'asset_forge_voice': {
        const m = msg as any;
        // Same reason as video: the HOST saves the read and answers the design
        // tool, so neither depends on the canvas still holding a resolver ref.
        this.handleAssetForgeVoice(m.body, m.designRequestId, m.title).catch(() => {});
        break;
      }

      // ─── Who makes pictures, clips and voiceovers (~/.ava, shared with the IDE) ─
      case 'studio_makers_load':
        this.post({ type: 'studio_makers', choices: readMakerChoices() });
        break;
      case 'studio_maker_choose':
        await saveMakerChoice(msg.kind, msg.maker).catch(() => {});
        // What is on disk now, so a choice that could not be saved shows as not made.
        this.post({ type: 'studio_makers', choices: readMakerChoices() });
        break;

      // Design Architect tool → canvas: the webview's reply to a requestFromDesign.
      case 'design_tool_result': {
        const m = msg as any;
        this.handleDesignToolResult(m.requestId, { ok: !!m.ok, data: m.data, error: m.error });
        break;
      }

      case 'open_chat':
        vscode.commands.executeCommand('ava-supernova.openChat');
        break;

      case 'open_docs':
        vscode.commands.executeCommand('ava-supernova.openDocs');
        break;

      case 'open_url': {
        // Validate URL with native URL parser for defence-in-depth
        try {
          const parsed = new URL(msg.url);
          if (parsed.protocol === 'https:') {
            // Pass the STRING, not a Uri.
            //
            // vscode.Uri.parse() re-encodes the query, and openExternal then
            // encodes it AGAIN — a long-standing VS Code bug (microsoft/vscode
            // #135949, #83610). It's harmless for simple params, which is why
            // X / Reddit / Hacker News always worked. It destroys a param that
            // itself contains an encoded URL and newlines — i.e. exactly the
            // share-intent `?text=<headline>%0A%0A<url>` that Bluesky and mu
            // take, so the composer opened blank on the site's root.
            //
            // openExternal accepts a string and uses it verbatim; the overload
            // just isn't in the public typings, hence the cast. The `new URL`
            // check above is what keeps this safe.
            vscode.env.openExternal(msg.url as unknown as vscode.Uri);
          }
        } catch {
          // Invalid URL — ignore silently
        }
        break;
      }

      case 'load_conversations':
        await this.loadConversations();
        break;

      case 'load_conversation':
        await this.loadConversationIntoChat(msg.id);
        break;

      case 'delete_conversation':
        await this.deleteConversation(msg.id);
        break;

      // ─── BYOK messages ──────────────────────────────────────────────────────

      // ─── Usage timeline (~/.ava/usage) ─────────────────────────────────────
      // The host reads the lines; the page works everything out with core's
      // usage/view.ts, the same code the IDE runs.
      case 'load_usage_ledger': {
        let entries: ReturnType<typeof readUsage> = [];
        try { entries = readUsage(msg.from, msg.to); } catch { /* an empty page, not a broken one */ }
        this.post({ type: 'usage_ledger_loaded', requestId: msg.requestId, entries });
        break;
      }

      case 'export_usage_csv': {
        try {
          const entries = readUsage(msg.from, msg.to);
          const name = `ava-usage-${msg.from ?? 'start'}-to-${msg.to ?? 'today'}.csv`;
          const uri = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.file(path.join(os.homedir(), 'Downloads', name)),
            filters: { CSV: ['csv'] },
          });
          if (!uri) break;
          const fs = await import('node:fs/promises');
          await fs.writeFile(uri.fsPath, usageCsv(entries), 'utf-8');
          this.post({ type: 'info', message: `Usage exported to ${uri.fsPath}` } as any);
        } catch (err) {
          this.post({ type: 'error', message: `Usage export failed: ${err instanceof Error ? err.message : err}` } as any);
        }
        break;
      }

      case 'load_session_tasks':
        this.post({ type: 'session_tasks_updated', tasks: this.getSessionTasks() });
        break;

      // ─── Task messages ──────────────────────────────────────────────────────

      case 'load_tasks':
        await this.loadTasks();
        break;

      case 'create_task':
        await this.createTask(msg);
        break;

      case 'update_task':
        await this.updateTaskEntry(msg);
        break;

      case 'delete_task':
        await this.deleteTaskEntry(msg.id);
        break;

      case 'clear_all_tasks':
        await this.clearAllTasks();
        break;

      case 'complete_task':
        await this.completeTaskEntry(msg.id);
        break;

      case 'archive_task':
        await this.archiveTaskEntry(msg.id);
        break;

      case 'restore_task':
        await this.restoreTaskEntry(msg.id);
        break;

      // ─── Journal messages ────────────────────────────────────────────────────

      case 'load_journal_day':
        await this.loadJournalDay(msg.date);
        break;

      case 'load_journal_month':
        await this.loadJournalMonth(msg.year, msg.month);
        break;

      case 'load_journal_year':
        await this.loadJournalYear(msg.year);
        break;

      case 'load_journal_summaries':
        await this.loadJournalSummaries(msg.from, msg.to);
        break;

      case 'load_journal_kinds':
        await this.loadJournalKinds();
        break;

      case 'journal_add_entry':
        await this.addJournalEntry(msg);
        break;

      case 'journal_update_entry':
        await this.updateJournalEntry(msg);
        break;

      case 'journal_delete_entry':
        await this.deleteJournalEntryById(msg.date, msg.id);
        break;

      case 'journal_search':
        await this.searchJournal(msg);
        break;

      case 'journal_add_kind':
        await this.mutateJournalKinds((m) => m.addKind({ id: msg.id, label: msg.label, color: msg.color, tracksMood: msg.tracksMood }));
        break;

      case 'journal_update_kind':
        await this.mutateJournalKinds((m) => m.updateKind(msg.id, { label: msg.label, color: msg.color, tracksMood: msg.tracksMood }));
        break;

      case 'journal_delete_kind':
        await this.mutateJournalKinds((m) => m.deleteKind(msg.id));
        break;

      // ─── Learning messages ─────────────────────────────────────────────────

      case 'load_learning':
        await this.loadLearning();
        break;

      case 'load_task_dates':
        await this.loadTaskDates();
        break;

      case 'delete_curriculum':
        await this.deleteCurriculum(msg.id);
        break;

      case 'set_active_course':
        await this.setActiveCourse(msg.id);
        break;

      case 'load_learning_profile':
        await this.loadLearningProfile();
        break;

      case 'save_learning_profile':
        await this.saveLearningProfile(msg.profile);
        break;

      case 'export_certificate':
        await this.exportProgression('certificate', msg.certId);
        break;

      case 'export_cv':
        await this.exportProgression('cv');
        break;

      case 'open_progression_folder': {
        const dir = path.join(this.getUserDataDir(), 'progression');
        try { await (await import('node:fs/promises')).mkdir(dir, { recursive: true }); } catch { /* ignore */ }
        await vscode.env.openExternal(vscode.Uri.file(dir));
        break;
      }

      case 'learning_step_progress':
        await this.learningInTurn(() => this.persistStepProgress(msg.curriculumId, msg.lessonId, msg.stepId, msg.status, msg.lastAttempt, msg.goes));
        break;

      case 'learning_lesson_complete':
        await this.learningInTurn(() => this.completeLessonInStore(msg.curriculumId, msg.lessonId, msg.score, msg.minutes));
        break;

      case 'warm_up_answer':
        await this.learningInTurn(() => this.persistWarmUpAnswer(msg));
        break;

      // ─── Learning Library messages ─────────────────────────────────────

      case 'load_library_paths': {
        try {
          const params = new URLSearchParams();
          if (msg.search) params.set('search', msg.search);
          if (msg.subject) params.set('subject', msg.subject);
          if (msg.level) params.set('level', msg.level);
          if (msg.sort) params.set('sort', msg.sort);
          // The shelf and subject rows are derived from the paths we hold, so a
          // short page would silently drop entire shelves from the filter —
          // a browse UI that hides categories is worse than no browse UI.
          params.set('limit', '100');
          // In the user's language — the platform translates every course.
          const libLocale = this.effectiveLocale();
          if (libLocale !== 'en') params.set('locale', libLocale);
          const url = `/learning/library?${params.toString()}`;
          // Public endpoint — no account needed.
          const res = await apiFetch(url, {});
          const body = (res.data && typeof res.data === 'object') ? res.data as Record<string, unknown> : {};
          this.post({ type: 'library_paths_loaded', paths: ((body.paths as LibraryPath[] | undefined) ?? []), total: (body.total as number) || 0 });
        } catch {
          this.post({ type: 'library_paths_loaded', paths: [], total: 0 });
        }
        break;
      }

      case 'load_library_path_detail': {
        try {
          const res = await fetch(`https://avasupernova.com/api/learning/library/${msg.id}${this.localeQs()}`);
          const data = (await res.json()) as LibraryPathDetail | null;
          if (data && data.id) {
            this.post({ type: 'library_path_detail_loaded', path: data });
          }
        } catch { /* non-fatal */ }
        break;
      }

      case 'fork_library_path': {
        // Local-first: the course CONTENT is public, so build the curriculum
        // locally and write it to ~/.ava/learning.json — BYOK / not-signed-in
        // users can start library courses too. The server fork (learner-count
        // analytics) is a best-effort extra only when signed in. No gate.
        try {
          // In the user's language: the course is saved locally as fetched, so
          // fetching English here kept it English for good.
          const res = await fetch(`https://avasupernova.com/api/learning/library/${msg.id}${this.localeQs()}`);
          const detail = (await res.json()) as (LibraryPathInput & { id?: string }) | null;
          if (!detail || !detail.title) {
            this.post({ type: 'error', message: 'Could not load this course to start it.' });
            break;
          }
          const intent = msg.intent === 'save' ? 'save' : 'start';
          let taken!: ReturnType<typeof takeUpCourse<LearningStore['curriculums'][number]>>;
          await this.learningInTurn(async () => {
            const store = await this.readLearningStore();
            taken = takeUpCourse(store.curriculums, libraryPathToCurriculum(detail, undefined, intent), intent);
            store.curriculums = taken.curriculums;
            const fs = await import('node:fs/promises');
            await fs.mkdir(this.getUserDataDir(), { recursive: true }).catch(() => {});
            await fs.writeFile(path.join(this.getUserDataDir(), 'learning.json'), JSON.stringify(store, null, 2), 'utf-8');
          });
          // Best-effort: bump the public library's learner count (anonymous,
          // by device id). The intent goes with it so a SAVE does not count as
          // a learner — "N learners" that includes bookmarks means neither.
          if (taken.began || intent === 'save') apiFetch(`/learning/library/${msg.id}/fork`, { method: 'POST', body: { intent } }).catch(() => { /* analytics only */ });
          this.post({
            type: 'library_path_forked',
            curriculumId: taken.course.id,
            title: intent === 'save' ? 'Saved for later' : 'Started!',
            intent,
            firstLesson: taken.firstLesson,
          });
        } catch (err: any) {
          this.post({ type: 'error', message: err?.message || 'Failed to start learning path' });
        }
        break;
      }

      // Any rateable thing: course, recipe, exercise, workout. One handler,
      // because three near-identical ones is how the two star widgets that
      // already existed managed to drift apart before a third was added.
      case 'rate_content': {
        try {
          const res = await apiFetch('/feedback/content', {
            method: 'POST',
            body: {
              subject_type: msg.subjectType,
              subject_id: msg.subjectId,
              rating: msg.rating,
              reason: msg.reason,
              note: msg.note,
              locale: vscode.env.language || undefined,
              device_id: getDeviceId(),
            },
          });
          const data = (res.data && typeof res.data === 'object' ? res.data : {}) as {
            your_rating?: number; average_rating?: number | null; rating_count?: number; error?: string;
          };
          this.post({
            type: 'content_rated',
            subjectType: msg.subjectType,
            subjectId: msg.subjectId,
            rating: data.your_rating ?? msg.rating,
            averageRating: data.average_rating ?? null,
            ratingCount: data.rating_count ?? 0,
            ...(res.ok ? {} : { error: data.error || `Could not save your rating (${res.status}).` }),
          });
        } catch (err) {
          this.post({
            type: 'content_rated',
            subjectType: msg.subjectType,
            subjectId: msg.subjectId,
            rating: msg.rating,
            error: err instanceof Error ? err.message : 'Could not reach the server.',
          });
        }
        break;
      }

      case 'rate_library_path': {
        // Anonymous, keyed on the device id — there are no accounts.
        try {
          const res = await apiFetch('/feedback/content', {
            method: 'POST',
            body: {
              subject_type: 'course',
              subject_id: msg.id,
              rating: msg.rating,
              reason: msg.reason,
              note: msg.note,
              locale: vscode.env.language || undefined,
              device_id: getDeviceId(),
            },
          });
          const data = (res.data && typeof res.data === 'object' ? res.data : {}) as {
            your_rating?: number; average_rating?: number | null; rating_count?: number; error?: string;
          };
          if (!res.ok) {
            // Say so. The empty catch this replaces is why four clicks looked
            // identical to none.
            this.post({
              type: 'library_path_rated',
              pathId: msg.id,
              rating: msg.rating,
              error: data.error || `Could not save your rating (${res.status}).`,
            });
            break;
          }
          this.post({
            type: 'library_path_rated',
            pathId: msg.id,
            rating: data.your_rating ?? msg.rating,
            averageRating: data.average_rating ?? null,
            ratingCount: data.rating_count ?? 0,
          });
        } catch (err) {
          this.post({
            type: 'library_path_rated',
            pathId: msg.id,
            rating: msg.rating,
            error: err instanceof Error ? err.message : 'Could not reach the server.',
          });
        }
        break;
      }

      // ─── Library → Papers ───────────────────────────────────────────────
      // Public endpoints. Direct fetch — no auth needed for browse + search.
      // Read counter is bumped server-side when the user clicks "Read with
      // Ava" via POST /api/papers/[id], but only for stored UUID rows.

      case 'load_papers': {
        // 8s timeout — server typically responds <1s; anything past
        // 8s is a network or routing issue and the user shouldn't wait
        // forever staring at a spinner. Always posts papers_loaded
        // (success OR failure) so the dashboard's loading state clears.
        try {
          const params = new URLSearchParams();
          params.set('tab', msg.tab);
          if (msg.discipline) params.set('discipline', msg.discipline);
          if (msg.limit) params.set('limit', String(msg.limit));
          const url = `https://avasupernova.com/api/papers/featured?${params.toString()}`;
          this.log(`[papers] load tab=${msg.tab} discipline=${msg.discipline ?? 'all'}`);
          const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
          if (!res.ok) {
            this.log(`[papers] load failed: HTTP ${res.status}`);
            this.post({ type: 'papers_loaded', tab: msg.tab, papers: [] });
            break;
          }
          const data = (await res.json()) as { papers?: LibraryPaper[]; tab?: PapersTab };
          this.log(`[papers] load ok tab=${msg.tab} count=${data.papers?.length ?? 0}`);
          this.post({ type: 'papers_loaded', tab: data.tab ?? msg.tab, papers: data.papers ?? [] });
        } catch (err) {
          this.log(`[papers] load error: ${err instanceof Error ? err.message : String(err)}`);
          this.post({ type: 'papers_loaded', tab: msg.tab, papers: [] });
        }
        break;
      }

      case 'search_papers': {
        try {
          const params = new URLSearchParams();
          params.set('q', msg.query);
          if (msg.discipline) params.set('discipline', msg.discipline);
          if (msg.sort) params.set('sort', msg.sort);
          params.set('per_page', '25');
          const url = `https://avasupernova.com/api/papers/search?${params.toString()}`;
          this.log(`[papers] search "${msg.query}"`);
          const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
          if (!res.ok) {
            this.log(`[papers] search failed: HTTP ${res.status}`);
            this.post({ type: 'papers_search_results', query: msg.query, papers: [], total: 0 });
            break;
          }
          const data = (await res.json()) as { papers?: LibraryPaper[]; total?: number };
          this.log(`[papers] search ok "${msg.query}" count=${data.papers?.length ?? 0}`);
          this.post({
            type: 'papers_search_results',
            query: msg.query,
            papers: data.papers ?? [],
            total: data.total ?? (data.papers?.length ?? 0),
          });
        } catch (err) {
          this.log(`[papers] search error: ${err instanceof Error ? err.message : String(err)}`);
          this.post({ type: 'papers_search_results', query: msg.query, papers: [], total: 0 });
        }
        break;
      }

      case 'load_roadmap': {
        // Roadmap fetch — single source of truth on the platform DB.
        // Public endpoint, no auth. Locale picked from VS Code's
        // env language so labels come back translated when the row
        // has a matching translations[locale] key. Always posts
        // `roadmap_loaded` (success OR failure) so the page's
        // loading state clears.
        try {
          // The Ava language (or VS Code's on "auto"), resolved — was VS Code's
          // cut to two letters, so Chinese got English and the Ava setting was ignored.
          const locale = this.effectiveLocale();
          const url = `https://avasupernova.com/api/roadmap?locale=${encodeURIComponent(locale)}`;
          this.log(`[roadmap] load locale=${locale}`);
          const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
          if (!res.ok) {
            this.log(`[roadmap] load failed: HTTP ${res.status}`);
            this.post({ type: 'roadmap_loaded', themes: [] });
            break;
          }
          const data = (await res.json()) as { themes?: RoadmapTheme[] };
          this.log(`[roadmap] load ok themes=${data.themes?.length ?? 0}`);
          this.post({ type: 'roadmap_loaded', themes: data.themes ?? [] });
        } catch (err) {
          this.log(`[roadmap] load error: ${err instanceof Error ? err.message : String(err)}`);
          this.post({ type: 'roadmap_loaded', themes: [] });
        }
        break;
      }

      case 'load_paper_detail': {
        try {
          const res = await fetch(
            `https://avasupernova.com/api/papers/${encodeURIComponent(msg.id)}`,
            { signal: AbortSignal.timeout(10000) },
          );
          if (!res.ok) {
            this.post({ type: 'paper_detail_loaded', paper: null });
            break;
          }
          const data = (await res.json()) as { paper?: LibraryPaper | null };
          this.post({ type: 'paper_detail_loaded', paper: data.paper ?? null });
        } catch {
          this.post({ type: 'paper_detail_loaded', paper: null });
        }
        break;
      }

      case 'read_paper_with_ava': {
        // Two side-effects: bump read_count for the curated row (silent
        // no-op for live-search papers without a UUID), then drop a
        // Teach-mode user message into the chat that triggers an
        // immediate paper-explanation turn.
        if (msg.paper.id) {
          void fetch(`https://avasupernova.com/api/papers/${msg.paper.id}`, { method: 'POST' })
            .catch(() => { /* non-fatal */ });
        }
        const ident = msg.paper.arxiv_id
          ? `arxiv:${msg.paper.arxiv_id}`
          : msg.paper.doi
            ? `doi:${msg.paper.doi}`
            : msg.paper.openalex_id
              ? `openalex:${msg.paper.openalex_id}`
              : msg.paper.primary_url ?? msg.paper.title;
        const primer =
          `[Read with Ava]\n\n` +
          `I'd like you to read and explain this scientific paper for me. ` +
          `Use the four-layer pass: 1. What's the question? (one plain-English sentence). ` +
          `2. Why does it matter? (the human stake). ` +
          `3. What did they do? (method, jargon-stripped). ` +
          `4. What did they find — and how confident should I be? (results + caveats specific to this paper's discipline).\n\n` +
          `Paper: **${msg.paper.title}**${msg.paper.year ? ` (${msg.paper.year})` : ''}\n` +
          (msg.paper.authors.length > 0 ? `Authors: ${msg.paper.authors.slice(0, 6).map(a => a.name).join(', ')}${msg.paper.authors.length > 6 ? ', et al.' : ''}\n` : '') +
          `Identifier: \`${ident}\`\n` +
          (msg.paper.primary_url ? `URL: ${msg.paper.primary_url}\n` : '') +
          (msg.paper.retracted ? `\n⚠ This paper is marked as RETRACTED. Surface that to me before discussing findings.\n` : '') +
          `\nFetch the full text via the \`paper_fetch_full_text\` tool first if you need more than the abstract, then walk me through it.`;
        // Hand off to the chat panel: send_message with mode=teach kicks
        // off the turn immediately and switches mode in one step.
        if (this.viewProvider) {
          await this.viewProvider.handleChatMessage({
            type: 'send_message',
            text: primer,
            mode: 'teach',
          });
        }
        break;
      }

      // ─── Health library ─────────────────────────────────────────────────
      // Public RLS-gated endpoints — anonymous read of the curated exercise
      // and recipe libraries. 8s timeout, always-posts-back-on-failure same
      // pattern as the papers handlers above.

      case 'load_health_exercises': {
        const limit = msg.limit ?? 24;
        const offset = msg.offset ?? 0;
        const seq = msg.seq;
        const t0 = Date.now();
        const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
        // Warm-up / Cool-down chips are session ROLES, not workout types.
        if (msg.workoutType === 'warmup' || msg.workoutType === 'cooldown') params.set('session_role', msg.workoutType);
        else if (msg.workoutType) params.set('workout_type', msg.workoutType);
        if (msg.q && msg.q.trim()) params.set('q', msg.q.trim());
        if (msg.bodyPart) params.set('body_part', msg.bodyPart);
        if (msg.shelf) params.set('shelf', msg.shelf);
        if (msg.locale && msg.locale !== 'en') params.set('locale', msg.locale);
        try {
          // Route through apiFetch so auth (when signed in) + X-Ava-Device
          // (always) flow automatically. The server's auth-aware list path
          // returns published + caller's own pending/rejected rows.
          this.log(`[health-perf] HOST recv load_health_exercises seq=${seq} at ${t0}`);
          this.log(`[health] load exercises seq=${seq} ${params.toString()}`);
          const tFetch = Date.now();
          const res = await apiFetch(`/health/exercises?${params.toString()}`, {
            method: 'GET',
            timeoutMs: 8000,
          });
          this.log(`[health-perf] HOST apiFetch /health/exercises seq=${seq} took ${Date.now() - tFetch}ms ok=${res.ok} status=${res.status}${res.ok ? '' : ` detail=${typeof res.data === 'string' ? res.data : JSON.stringify(res.data)}`}`);
          if (!res.ok) {
            this.log(`[health] load exercises seq=${seq} failed: HTTP ${res.status}`);
            this.post({ type: 'health_exercises_loaded', exercises: [], total: 0, offset, seq, error: true });
            break;
          }
          const data = res.data as { exercises?: HealthExerciseSummary[]; total?: number };
          this.log(`[health] load exercises seq=${seq} ok count=${data.exercises?.length ?? 0} total=${data.total ?? 0}`);
          this.log(`[health-perf] HOST post health_exercises_loaded seq=${seq} total handler ${Date.now() - t0}ms`);
          this.post({
            type: 'health_exercises_loaded',
            exercises: data.exercises ?? [],
            total: data.total ?? 0,
            offset,
            seq,
          });
        } catch (err) {
          this.log(`[health] load exercises seq=${seq} error: ${err instanceof Error ? err.message : String(err)}`);
          this.post({ type: 'health_exercises_loaded', exercises: [], total: 0, offset, seq, error: true });
        }
        break;
      }

      case 'load_health_recipes': {
        const limit = msg.limit ?? 24;
        const offset = msg.offset ?? 0;
        const seq = msg.seq;
        const t0 = Date.now();
        const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
        if (msg.course) params.set('course', msg.course);
        // Structured filters — collection(s)/diet/flag/cuisine are comma-separated
        // multi-selects; the single `collection` folds into the list for back-compat.
        const collSlugs = [...(msg.collection ? [msg.collection] : []), ...(msg.collections ?? [])];
        if (collSlugs.length) params.set('collection', collSlugs.join(','));
        if (msg.diets?.length) params.set('diet', msg.diets.join(','));
        if (msg.flags?.length) params.set('flag', msg.flags.join(','));
        if (msg.cuisines?.length) params.set('cuisine', msg.cuisines.join(','));
        if (msg.maxTime != null) params.set('max_time', String(msg.maxTime));
        if (msg.shelf) params.set('shelf', msg.shelf);
        if (msg.sort) params.set('sort', msg.sort);
        if (msg.q && msg.q.trim()) params.set('q', msg.q.trim());
        if (msg.locale && msg.locale !== 'en') params.set('locale', msg.locale);
        try {
          this.log(`[health-perf] HOST recv load_health_recipes seq=${seq} at ${t0}`);
          this.log(`[health] load recipes seq=${seq} ${params.toString()}`);
          const tFetch = Date.now();
          const res = await apiFetch(`/health/recipes?${params.toString()}`, {
            method: 'GET',
            timeoutMs: 8000,
          });
          this.log(`[health-perf] HOST apiFetch /health/recipes seq=${seq} took ${Date.now() - tFetch}ms ok=${res.ok} status=${res.status}${res.ok ? '' : ` detail=${typeof res.data === 'string' ? res.data : JSON.stringify(res.data)}`}`);
          if (!res.ok) {
            this.log(`[health] load recipes seq=${seq} failed: HTTP ${res.status}`);
            this.post({ type: 'health_recipes_loaded', recipes: [], total: 0, offset, seq, error: true });
            break;
          }
          const data = res.data as { recipes?: HealthRecipeSummary[]; total?: number };
          this.log(`[health] load recipes seq=${seq} ok count=${data.recipes?.length ?? 0} total=${data.total ?? 0}`);
          this.log(`[health-perf] HOST post health_recipes_loaded seq=${seq} total handler ${Date.now() - t0}ms`);
          this.post({
            type: 'health_recipes_loaded',
            recipes: data.recipes ?? [],
            total: data.total ?? 0,
            offset,
            seq,
          });
        } catch (err) {
          this.log(`[health] load recipes seq=${seq} error: ${err instanceof Error ? err.message : String(err)}`);
          this.post({ type: 'health_recipes_loaded', recipes: [], total: 0, offset, seq, error: true });
        }
        break;
      }

      case 'load_health_exercise_detail': {
        try {
          // Route through apiFetch so the auth-aware detail endpoint
          // sees the submitter's identity (sk-ava-... or X-Ava-Device)
          // and returns the row even when it's still status='pending'.
          // Bare fetch was hitting the anon path, which RLS-hides any
          // non-published row — the submitter could never view their
          // own pending submission.
          this.log(`[health] load exercise detail slug=${msg.slug} `);
          const exDetailQs = msg.locale && msg.locale !== 'en' ? `?locale=${encodeURIComponent(msg.locale)}` : '';
          const res = await apiFetch(`/health/exercises/${encodeURIComponent(msg.slug)}${exDetailQs}`, {
            method: 'GET',
            timeoutMs: 8000,
          });
          if (!res.ok) {
            this.post({ type: 'health_exercise_detail_loaded', exercise: null });
            break;
          }
          const data = res.data as { exercise?: HealthExerciseDetail | null };
          this.post({ type: 'health_exercise_detail_loaded', exercise: data.exercise ?? null });
        } catch (err) {
          this.log(`[health] load exercise detail error: ${err instanceof Error ? err.message : String(err)}`);
          this.post({ type: 'health_exercise_detail_loaded', exercise: null });
        }
        break;
      }

      case 'load_health_recipe_detail': {
        try {
          this.log(`[health] load recipe detail slug=${msg.slug} `);
          const recDetailQs = msg.locale && msg.locale !== 'en' ? `?locale=${encodeURIComponent(msg.locale)}` : '';
          const res = await apiFetch(`/health/recipes/${encodeURIComponent(msg.slug)}${recDetailQs}`, {
            method: 'GET',
            timeoutMs: 8000,
          });
          if (!res.ok) {
            this.post({ type: 'health_recipe_detail_loaded', recipe: null });
            break;
          }
          const data = res.data as { recipe?: HealthRecipeDetail | null };
          this.post({ type: 'health_recipe_detail_loaded', recipe: data.recipe ?? null });
        } catch (err) {
          this.log(`[health] load recipe detail error: ${err instanceof Error ? err.message : String(err)}`);
          this.post({ type: 'health_recipe_detail_loaded', recipe: null });
        }
        break;
      }

      // ─── Health submission flow ────────────────────────────────────────
      // Community contributions — anonymous, by device id (no accounts).

      // ── Ask Ava to change ONE day ────────────────────────────────────
      // Runs on the user's own Qwen key, like the draft generators. It PROPOSES — the reply
      // is a day the operator can accept or discard, never a write.
      case 'generate_health_day': {
        try {
          const byokKey = await this.secrets.get('ava-supernova.provider.qwen.apiKey');
          if (!byokKey) {
            this.post({
              type: 'health_day_generated',
              ok: false,
              error: 'Ava generation needs your Qwen key — add it in Settings.',
            });
            break;
          }
          // Both headers: the route's door needs the provider as well as the key.
          const extraHeaders: Record<string, string> = { 'X-BYOK-Provider': 'qwen', 'X-BYOK-Key': byokKey };
          const res = await apiFetch('/health/generate/day', {
            method: 'POST',
            body: {
              type: msg.planType,
              goal: msg.goal,
              // The SAVED profile, read here, never whatever the screen passed
              // (22 Dec 2026). The plan editor never had it, so this went out
              // as null, and the route answers a missing profile UNFILTERED:
              // a rewritten day ignored allergies, diet, injuries and kit.
              profile: this.getHealthProfile(),
              day: msg.day,
              week: msg.week,
              instruction: msg.instruction,
              date: msg.date,
              providerApiKey: byokKey,
            },
            extraHeaders,
            timeoutMs: 120000,
          });
          if (!res.ok) {
            const errorMsg = res.data && typeof res.data === 'object' && 'error' in res.data
              ? String((res.data as { error?: string }).error ?? `HTTP ${res.status}`)
              : `HTTP ${res.status}`;
            this.log(`[health] day assist failed: ${errorMsg}`);
            this.post({ type: 'health_day_generated', ok: false, error: errorMsg });
            break;
          }
          const data = res.data as {
            day?: HealthPlanDay; note?: string; unverifiable_allergens?: string[];
          };
          this.post({
            type: 'health_day_generated',
            ok: true,
            day: data.day,
            note: data.note ?? '',
            unverifiable_allergens: data.unverifiable_allergens ?? [],
          });
        } catch (err) {
          this.post({ type: 'health_day_generated', ok: false, error: err instanceof Error ? err.message : String(err) });
        }
        return;
      }
      // ── Curated plans ────────────────────────────────────────────────
      // The shelf, and one template in full. Read-only and unauthenticated:
      // a starter is public, and gating it behind an account would break the
      // one promise the feature makes — a good week on day one, for free.
      // Library names for linked plan rows, in the language the dashboard
      // asked for (it sends its own, so a reply that lands after a language
      // switch is recognisably stale and ignored there).
      case 'load_catalogue_names': {
        const url = catalogueNamesUrl(msg.locale, { exercise: msg.exercise ?? [], recipe: msg.recipe ?? [] });
        if (!url) break;
        try {
          const raw = await httpGetJson(url) as Partial<CatalogueNames> | null;
          this.post({ type: 'catalogue_names_loaded', locale: msg.locale, names: mergeCatalogueNames(emptyCatalogueNames(), raw) });
        } catch (err) {
          this.log(`[health] catalogue names failed: ${err instanceof Error ? err.message : String(err)}`);
        }
        break;
      }
      case 'load_curated_plans': {
        try {
          const raw = await httpGetJson(`https://avasupernova.com/api/health/curated-plans${this.localeQs()}`) as
            { plans?: CuratedPlanSummary[] } | CuratedPlanSummary[] | null;
          const plans = Array.isArray(raw) ? raw : (raw?.plans ?? []);
          this.log(`[health] curated plans loaded n=${plans.length}`);
          this.post({ type: 'curated_plans_loaded', plans });
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err);
          this.log(`[health] curated plans failed: ${error}`);
          this.post({ type: 'curated_plans_failed', error });
        }
        return;
      }
      case 'decode_results': {
        // "Add from phone" — a link pasted by hand, the same check as a link opened.
        await this.sendResults(String(msg.text ?? ''));
        return;
      }
      case 'save_results': {
        // Into the training log, beside the plan day it came from. Ava reads
        // the log in the Health room (summariseTrainingLog).
        const results = await decodeResults(String(msg.payload ?? ''));
        if (!results) { this.post({ type: 'results_saved', ok: false } as never); return; }
        try {
          const session = sessionFromResults(results);
          await healthStore.writeSession(this.healthDir(), session);
          this.post({ type: 'results_saved', ok: true, progression: this.progressionFor(session) } as never);
        } catch (err) {
          this.log(`[health] save results failed: ${err instanceof Error ? err.message : String(err)}`);
          this.post({ type: 'results_saved', ok: false } as never);
        }
        return;
      }
      case 'load_for_you': {
        // "For you" on the command centre's Health tab (Health Part 4). Built
        // here, where the profile lives; only library slugs leave the machine.
        try {
          const d = new Date();
          const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          const result = await buildForYou({ profile: this.getHealthProfile() as never, activePlans: this.getActiveHealthPlans() as never, today });
          this.post({ type: 'for_you_loaded', result });
        } catch (err) {
          this.log(`[health] for you failed: ${err instanceof Error ? err.message : String(err)}`);
          this.post({ type: 'for_you_loaded', result: null });
        }
        return;
      }
      case 'apply_for_you': {
        // "Add to today" / "Swap it in": one change to one day of one plan.
        const plan = this.getHealthPlan(msg.action.planId);
        if (plan) {
          await this.saveHealthPlan(applyForYouAction(plan as never, msg.action) as never);
          this.post({ type: 'active_health_plans_loaded', plans: this.getActiveHealthPlans() });
        }
        this.post({ type: 'for_you_applied', ok: !!plan });
        try {
          const d = new Date();
          const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          this.post({ type: 'for_you_loaded', result: await buildForYou({ profile: this.getHealthProfile() as never, activePlans: this.getActiveHealthPlans() as never, today }) });
        } catch { /* the old card stays */ }
        return;
      }
      case 'load_curated_plan_refs': {
        // What each ready-made plan contains, so the shelf can say "fits you"
        // or "needs a swap" (Health Part 3). Library data only; the person's
        // rules stay here — the shelf asks health_safety_check about the slugs.
        const refs: Record<string, { recipes: string[]; exercises: string[] }> = {};
        await Promise.all((msg.ids ?? []).slice(0, 24).map(async (id) => {
          try {
            const raw = await httpGetJson(
              `https://avasupernova.com/api/health/curated-plans?id=${encodeURIComponent(id)}${this.localeQs('&')}`,
            ) as { plan?: CuratedPlanDetail } | CuratedPlanDetail | null;
            const plan = (raw && 'plan' in (raw as object) ? (raw as { plan?: CuratedPlanDetail }).plan : raw as CuratedPlanDetail) ?? null;
            if (plan?.id) refs[id] = planRefs(plan.days ?? []);
          } catch { /* that card simply shows no marker */ }
        }));
        this.post({ type: 'curated_plan_refs_loaded', refs });
        return;
      }
      case 'load_curated_plan': {
        const id = msg.id;
        try {
          const raw = await httpGetJson(
            `https://avasupernova.com/api/health/curated-plans?id=${encodeURIComponent(id)}${this.localeQs('&')}`,
          ) as { plan?: CuratedPlanDetail } | CuratedPlanDetail | null;
          const plan = (raw && 'plan' in (raw as object) ? (raw as { plan?: CuratedPlanDetail }).plan : raw as CuratedPlanDetail) ?? null;
          if (!plan || !plan.id) throw new Error('Plan not found');

          // Pictures for the movements, in ONE request for the whole plan
          // rather than a detail call per exercise. Fetched WITH the plan so
          // the screen arrives finished, instead of popping images in after.
          const slugs = [...new Set(
            (plan.days ?? []).flatMap(d => (d.training ?? []).map(ex => ex.ref?.slug).filter(Boolean)),
          )] as string[];
          let thumbnails: Record<string, string | null> = {};
          if (slugs.length) {
            try {
              const t = await httpGetJson(
                `https://avasupernova.com/api/health/exercises/thumbnails?slugs=${encodeURIComponent(slugs.join(','))}`,
              ) as { exercises?: Array<{ slug: string; thumbnail_url: string | null }> } | null;
              thumbnails = Object.fromEntries((t?.exercises ?? []).map(e => [e.slug, e.thumbnail_url]));
            } catch {
              // A missing picture must never be why somebody cannot read their
              // plan. The rows fall back to their placeholder.
            }
          }

          this.post({ type: 'curated_plan_loaded', plan, thumbnails });
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err);
          this.log(`[health] curated plan ${id} failed: ${error}`);
          this.post({ type: 'curated_plan_failed', id, error });
        }
        return;
      }
      case 'curated_plan_started': {
        // Deliberately silent both ways. A counter must never be the reason
        // somebody's plan fails to start, and there is nothing for the UI to
        // do about it either way.
        try {
          await apiFetch('/health/curated-plans/started', {
            method: 'POST',
            body: JSON.stringify({ id: msg.id }),
            timeoutMs: 5000,
          });
        } catch { /* the start already happened locally */ }
        return;
      }
      // ── The training log ─────────────────────────────────────────────
      // Local-first and account-scoped, on the same file substrate as plans
      // and the profile. Nothing here touches the network: what somebody
      // lifted is the most personal record in the product.
      case 'load_training_sessions': {
        const sessions = healthStore.readAllSessions(this.healthDir())
          .filter((s) => s.date >= msg.from && s.date <= msg.to)
          .map((s) => ({
            id: s.id,
            date: s.date,
            status: s.status,
            title: s.title,
            plan_id: s.plan_id ?? null,
            day_index: s.day_index ?? null,
            logged_exercises: healthStore.loggedExerciseCount(s),
            updated_at: s.updated_at,
          }));
        this.post({ type: 'training_sessions_loaded', sessions });
        return;
      }
      case 'load_training_session': {
        const session = healthStore.readSession(this.healthDir(), msg.id);
        if (session) this.post({ type: 'training_session_loaded', session });
        return;
      }
      case 'save_training_session': {
        const session = msg.session as GymSession;
        if (!session?.id) return;
        await healthStore.writeSession(this.healthDir(), session);
        this.post({ type: 'training_session_saved', id: session.id });
        return;
      }
      // ── Progression from the log (Part 6): offered, never applied unasked ──
      case 'load_progression': {
        this.post({ type: 'progression_loaded', progression: this.progressionFor(msg.session as GymSession) } as never);
        return;
      }
      case 'load_last_times': {
        const plan = this.getHealthPlan(msg.planId);
        const rows = plan ? lastTimesForDay(plan as never, msg.dayIndex, healthStore.readAllSessions(this.healthDir()), msg.date) : {};
        this.post({ type: 'last_times_loaded', planId: msg.planId, dayIndex: msg.dayIndex, rows } as never);
        return;
      }
      case 'apply_progression': {
        const plan = this.getHealthPlan(msg.planId);
        if (plan) {
          await this.saveHealthPlan(applyProgression(plan as never, msg.fromDay, msg.choices) as never);
          this.post({ type: 'active_health_plans_loaded', plans: this.getActiveHealthPlans() });
        }
        this.post({ type: 'progression_applied', ok: !!plan } as never);
        return;
      }
      case 'delete_training_session': {
        await healthStore.deleteSession(this.healthDir(), msg.id);
        return;
      }
      case 'load_health_taxonomies': {
        const empty: HealthTaxonomies = { allergens: [], contraindications: [], cuisines: [], diets: [], dietary_flags: [], collections: [] };
        this.log('[health] load taxonomies — start');
        try {
          // Use the Node https helper instead of global fetch — global
          // fetch has been unreliable in some VSCode extension host
          // builds; httpGetJson talks to the same endpoint via Node's
          // native https stack with no extra runtime surface.
          const raw = await httpGetJson('https://avasupernova.com/api/health/taxonomies') as Partial<HealthTaxonomies> | null;
          // Normalise every axis to an array — older API builds (pre-deploy)
          // don't return `collections`, and a missing field must never crash
          // the filter UI's `.length` reads.
          const data: HealthTaxonomies = {
            allergens: raw?.allergens ?? [],
            contraindications: raw?.contraindications ?? [],
            cuisines: raw?.cuisines ?? [],
            diets: raw?.diets ?? [],
            dietary_flags: raw?.dietary_flags ?? [],
            collections: raw?.collections ?? [],
            recipe_shelves: raw?.recipe_shelves ?? [],
            exercise_body_parts: raw?.exercise_body_parts ?? [],
            exercise_shelves: raw?.exercise_shelves ?? [],
          };
          this.log(`[health] taxonomies loaded a=${data.allergens.length} c=${data.contraindications.length} cu=${data.cuisines.length} col=${data.collections.length}`);
          this.post({ type: 'health_taxonomies_loaded', taxonomies: data });
        } catch (err) {
          this.log(`[health] load taxonomies error: ${err instanceof Error ? err.message : String(err)}`);
          this.post({ type: 'health_taxonomies_loaded', taxonomies: empty });
        }
        break;
      }

      case 'coach_step': {
        const text = await this.viewProvider?.coachStep(msg.request).catch(() => null) ?? null;
        this.post({ type: 'step_coached', stepId: msg.stepId, want: msg.request.want, text });
        break;
      }

      case 'grade_open_answer': {
        // Graded on the model the USER chose, by the view provider, which is
        // the only place that holds both the selection and the keys.
        //
        // This went through a dedicated platform route first. That route
        // picked the model for them and proxied Qwen keys only, so the
        // dropdown was ignored and a learner on a DeepSeek or Mistral key
        // could not be graded at all. Operator's call, 9 Oct 2026: it should
        // follow the selection, which also covers every BYOK provider.
        //
        // Every path posts a reply. A player left waiting on a message that
        // never comes is worse than a bad verdict — the learner cannot tell a
        // hung request from a slow one, and the step already took their
        // answer.
        if (!this.viewProvider) {
          this.post({
            type: 'open_answer_graded',
            stepId: msg.stepId,
            ok: false,
            error: 'Grading needs the chat side loaded. Open the Ava panel once, then try again.',
          });
          break;
        }
        try {
          const outcome = await this.viewProvider.gradeOpenAnswer({
            kind: msg.kind,
            prompt: msg.prompt,
            rubric: msg.rubric,
            answer: msg.answer,
            starter: msg.starter,
            lessonTitle: msg.lessonTitle,
            courseTitle: msg.courseTitle,
            locale: msg.locale,
          });
          if (outcome.ok) {
            this.post({ type: 'open_answer_graded', stepId: msg.stepId, ok: true, result: outcome.result });
          } else {
            this.log(`[classroom] grade failed: ${outcome.error}`);
            this.post({
              type: 'open_answer_graded',
              stepId: msg.stepId,
              ok: false,
              error: outcome.error,
              reason: outcome.reason,
            });
          }
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err);
          this.log(`[classroom] grade error: ${error}`);
          this.post({ type: 'open_answer_graded', stepId: msg.stepId, ok: false, error });
        }
        break;
      }

      case 'load_shopping_state': {
        this.post({ type: 'shopping_state_loaded', state: healthStore.readShopping(this.healthDir()) });
        break;
      }

      case 'save_shopping_state': {
        await healthStore.writeShopping(this.healthDir(), msg.state);
        break;
      }

      case 'load_health_profile': {
        const profile = this.getHealthProfile();
        this.post({ type: 'health_profile_loaded', profile });
        break;
      }

      case 'save_health_profile': {
        const profile: HealthProfile = {
          ...msg.profile,
          schema_version: 1,
          updated_at: new Date().toISOString(),
        };
        await healthStore.writeProfile(this.healthDir(), profile);
        this.post({ type: 'health_profile_saved', profile });
        break;
      }

      // The Profile page (plan 2026-11-27-profile-index, Part 2): each area as
      // Ava sees it, and the switch that keeps an area to its own room.
      case 'load_profile_overview': {
        this.post({ type: 'profile_overview_loaded', sections: await this.getProfileOverview() });
        break;
      }

      case 'set_profile_visibility': {
        try { writeProfileVisibility(msg.section, msg.visibility, this.getUserDataDir()); }
        catch (err) { console.error('[Profile] visibility write failed:', err); }
        this.post({ type: 'profile_overview_loaded', sections: await this.getProfileOverview() });
        break;
      }

      case 'load_general_profile': {
        this.post({ type: 'general_profile_loaded', profile: this.getGeneralProfile() });
        break;
      }

      case 'save_general_profile': {
        const profile: GeneralProfile = {
          ...msg.profile,
          schema_version: 1,
          updated_at: new Date().toISOString(),
        };
        await writeGeneralProfile(this.getUserDataDir(), profile);
        this.post({ type: 'general_profile_saved', profile });
        break;
      }

      case 'load_health_daily_plan': {
        const plan = this.getHealthDailyPlan(msg.date);
        this.post({ type: 'health_daily_plan_loaded', plan });
        break;
      }

      case 'save_health_daily_plan': {
        const plan: HealthDailyPlan = {
          ...msg.plan,
          schema_version: 1,
          updated_at: new Date().toISOString(),
        };
        await healthStore.writeDailyPlan(this.healthDir(), plan);
        this.post({ type: 'health_daily_plan_saved', plan });
        break;
      }

      // ── Multi-week Plans ───────────────────────────────────────────
      case 'load_health_plans': {
        this.post({ type: 'health_plans_loaded', plans: this.getHealthPlanIndex() });
        break;
      }

      case 'load_health_plan': {
        this.post({ type: 'health_plan_loaded', plan: this.getHealthPlan(msg.id) });
        break;
      }

      case 'load_active_health_plans': {
        this.post({ type: 'active_health_plans_loaded', plans: this.getActiveHealthPlans() });
        break;
      }

      case 'save_health_plan': {
        const plans = await this.saveHealthPlan(msg.plan);
        const saved = this.getHealthPlan(msg.plan.id);
        if (saved) this.post({ type: 'health_plan_saved', plan: saved, plans });
        break;
      }

      case 'health_safety_check': {
        // Their hard rules against what the library is showing (Part 1).
        // Profile read here, on their machine; only slugs go to the server.
        try {
          // EVERY slug asked about gets an answer, so the screen never has to
          // guess: no rules → ok; not found in the library → not checked.
          const { profile, level } = await loadSafetyProfile();
          const results: Record<string, unknown> = {};
          const ok = (slug: string) => ({ slug, verdict: 'ok', reasons: [], unverified: [] });
          if (!hasHardRules(profile)) {
            for (const slug of [...msg.recipes, ...msg.exercises]) results[slug] = ok(slug);
            this.post({ type: 'health_safety_result', results, checked: true, rules: false } as never);
            break;
          }
          const facts = await fetchSafetyFacts({ recipes: msg.recipes, exercises: msg.exercises, level });
          const unknown = (slug: string) => ({ slug, verdict: 'warn', reasons: ['not found in the library, so not checked against your rules'], unverified: [] });
          for (const slug of msg.recipes) results[slug] = facts.recipes[slug] ? checkRecipeSafety(facts.recipes[slug], profile) : unknown(slug);
          for (const slug of msg.exercises) results[slug] = facts.exercises[slug] ? checkExerciseSafety(facts.exercises[slug], profile) : unknown(slug);
          this.post({ type: 'health_safety_result', results, checked: true, rules: true } as never);
        } catch {
          this.post({ type: 'health_safety_result', results: {}, checked: false, rules: true });
        }
        break;
      }

      case 'delete_health_plan': {
        const plans = await this.deleteHealthPlan(msg.id);
        this.post({ type: 'health_plan_deleted', id: msg.id, plans });
        break;
      }

      // Catalog search for the plan editor's "+ Add" picker. Reuses the
      // public catalog endpoints; a small page is enough for a picker.
      case 'search_plan_exercises': {
        const seq = msg.seq;
        const params = new URLSearchParams({ limit: '24', offset: String(msg.offset ?? 0) });
        if (msg.q && msg.q.trim()) params.set('q', msg.q.trim());
        if (msg.workoutType === 'warmup' || msg.workoutType === 'cooldown') params.set('session_role', msg.workoutType);
        else if (msg.workoutType) params.set('workout_type', msg.workoutType);
        if (msg.bodyPart) params.set('body_part', msg.bodyPart);
        if (msg.shelf) params.set('shelf', msg.shelf);
        { const l = this.effectiveLocale(); if (l !== 'en') params.set('locale', l); }
        try {
          const res = await apiFetch(`/health/exercises?${params.toString()}`, { method: 'GET', timeoutMs: 8000 });
          const data = (res.ok ? res.data : {}) as { exercises?: HealthExerciseSummary[]; total?: number };
          this.post({ type: 'plan_exercises_searched', exercises: data.exercises ?? [], total: data.total ?? 0, seq });
        } catch {
          this.post({ type: 'plan_exercises_searched', exercises: [], total: 0, seq });
        }
        break;
      }

      case 'search_plan_recipes': {
        const seq = msg.seq;
        const params = new URLSearchParams({ limit: '24', offset: String(msg.offset ?? 0) });
        if (msg.q && msg.q.trim()) params.set('q', msg.q.trim());
        if (msg.course) params.set('course', msg.course);
        if (msg.shelf) params.set('shelf', msg.shelf);
        if (msg.cuisines?.length) params.set('cuisine', msg.cuisines.join(','));
        { const l = this.effectiveLocale(); if (l !== 'en') params.set('locale', l); }
        try {
          const res = await apiFetch(`/health/recipes?${params.toString()}`, { method: 'GET', timeoutMs: 8000 });
          const data = (res.ok ? res.data : {}) as { recipes?: HealthRecipeSummary[]; total?: number };
          this.post({ type: 'plan_recipes_searched', recipes: data.recipes ?? [], total: data.total ?? 0, seq });
        } catch {
          this.post({ type: 'plan_recipes_searched', recipes: [], total: 0, seq });
        }
        break;
      }

      case 'load_plan_exercise_detail': {
        const slug = msg.slug;
        try {
          const res = await apiFetch(`/health/exercises/${encodeURIComponent(slug)}${this.localeQs()}`, { method: 'GET', timeoutMs: 8000 });
          const data = (res.ok ? res.data : {}) as { exercise?: HealthExerciseDetail | null };
          this.post({ type: 'plan_exercise_detail_loaded', slug, exercise: data.exercise ?? null });
        } catch {
          this.post({ type: 'plan_exercise_detail_loaded', slug, exercise: null });
        }
        break;
      }

      case 'load_plan_recipe_detail': {
        const slug = msg.slug;
        try {
          const res = await apiFetch(`/health/recipes/${encodeURIComponent(slug)}${this.localeQs()}`, { method: 'GET', timeoutMs: 8000 });
          const data = (res.ok ? res.data : {}) as { recipe?: HealthRecipeDetail | null };
          this.post({ type: 'plan_recipe_detail_loaded', slug, recipe: data.recipe ?? null });
        } catch {
          this.post({ type: 'plan_recipe_detail_loaded', slug, recipe: null });
        }
        break;
      }

      case 'generate_health_morning_brief': {
        // Ava writes the morning brief paragraph from a snapshot of
        // the operator's profile + today's log. Snapshot is sent
        // over the wire to /api/health/morning-brief — the profile
        // itself stays local. Dual auth: sk-ava-... user (deducts 1
        // credit) OR BYOK Qwen header (caller's own key).
        try {
          const profile = this.getHealthProfile();
          const general = this.getGeneralProfile();
          const plan = this.getHealthDailyPlan(msg.date);

          // Derive age from DOB so the model sees the current age,
          // not a snapshot from years ago. Body basics come from the general
          // profile now.
          let age: number | null = null;
          if (general.date_of_birth) {
            const dob = new Date(general.date_of_birth);
            const now = new Date();
            if (!Number.isNaN(dob.getTime())) {
              age = now.getFullYear() - dob.getFullYear() - (now < new Date(now.getFullYear(), dob.getMonth(), dob.getDate()) ? 1 : 0);
            }
          }

          const context = {
            date: msg.date,
            hour: new Date().getHours(),
            profile: {
              sex: general.sex,
              age_years: age,
              height_cm: general.height_cm,
              weight_kg: general.weight_kg,
              primary_goal: profile.goals.primary,
              weekly_focus: profile.goals.weekly_focus,
              allergens: profile.constraints.allergens,
              dietary: profile.constraints.dietary,
              injuries: profile.constraints.injuries,
              equipment_available: profile.constraints.equipment_available,
              minutes_per_day_target: profile.constraints.minutes_per_day_target,
              training_window: profile.schedule.training_window,
              meal_times: profile.schedule.meal_times,
              sleep_target: profile.schedule.sleep_target,
            },
            log: {
              meals_logged: plan.log.meals.length,
              water_ml: plan.log.water_ml,
              sleep_hours: plan.log.sleep_hours,
              mood: plan.log.mood,
            },
          };

          const byokProvider = await this.secrets.get('ava-supernova.provider.qwen.apiKey').then(k => k ? 'qwen' : null);
          const byokKey = byokProvider ? await this.secrets.get(`ava-supernova.provider.${byokProvider}.apiKey`) : null;
          const extraHeaders: Record<string, string> = {};
          if (byokProvider && byokKey) {
            extraHeaders['X-BYOK-Provider'] = byokProvider;
            extraHeaders['X-BYOK-Key'] = byokKey;
          }
          if (!byokKey) {
            this.post({ type: 'health_morning_brief_generated', ok: false, error: 'The morning brief needs your Qwen key — add it in Settings.' });
            break;
          }

          this.log(`[health] generate morning brief (byok:${byokProvider})`);
          const res = await apiFetch('/health/morning-brief', {
            method: 'POST',
            body: { context },
            extraHeaders,
            // 120s — matches the route's maxDuration. Equal-to-server
            // timeouts caused false "HTTP 0" failures; the server now
            // has 120s headroom and the client waits the same.
            timeoutMs: 120000,
          });
          if (!res.ok) {
            // res.data is an object with `error` for server-emitted
            // failures, but a plain STRING for network / timeout
            // failures ("timeout after 120000ms"). Surface the real
            // reason instead of a bare "HTTP 0".
            const errorMsg = res.data && typeof res.data === 'object' && 'error' in res.data
              ? String((res.data as { error?: string }).error ?? `HTTP ${res.status}`)
              : typeof res.data === 'string' && res.data
                ? `HTTP ${res.status} — ${res.data}`
                : `HTTP ${res.status}`;
            this.log(`[health] generate morning brief failed: ${errorMsg}`);
            this.post({ type: 'health_morning_brief_generated', ok: false, error: errorMsg });
            break;
          }
          const brief = (res.data as { brief?: string }).brief;
          if (!brief) {
            this.post({ type: 'health_morning_brief_generated', ok: false, error: 'Empty brief returned' });
            break;
          }

          // Persist the new brief onto today's plan locally so the
          // dashboard mirrors what the API produced. updated_at
          // stamps on save.
          const nextPlan: HealthDailyPlan = {
            ...plan,
            morning_brief: brief,
            schema_version: 1,
            updated_at: new Date().toISOString(),
          };
          await healthStore.writeDailyPlan(this.healthDir(), nextPlan);

          this.post({ type: 'health_daily_plan_saved', plan: nextPlan });
          this.post({ type: 'health_morning_brief_generated', ok: true, brief });
        } catch (err) {
          const errorMsg = err instanceof Error ? err.message : String(err);
          this.log(`[health] generate morning brief error: ${errorMsg}`);
          this.post({ type: 'health_morning_brief_generated', ok: false, error: errorMsg });
        }
        break;
      }

      case 'load_releases':
        await this.loadReleases();
        break;

      case 'set_working_hours':
        // Save working hours to workspace state + globalState for the agent
        this.context.globalState.update('ava.workingHours', { start: msg.start, end: msg.end });
        break;

      case 'load_library':
        await this.loadLibraryFiles();
        break;

      // ── Library folders (names, never disk folders: files never move) ──────
      case 'restore_model_step':
        // Their click on the strip: the model as it was at that step, textures and all.
        try {
          if (await restoreModelStep(msg.slug, Number(msg.number))) {
            await touchLibraryEntry(msg.slug).catch(() => {});
            this.post({ type: 'model_replaced', slug: msg.slug, step: Number(msg.number) });
          }
        } catch (err) { this.modelNotReplaced(msg.slug, err); }
        await this.loadModels();
        await this.loadLocalCreative();
        break;

      case 'folders_load':
        await this.postFolders();
        break;
      case 'folder_create': {
        // `add`: work to put straight in it, from a card's "new folder".
        const made = await createFolder(msg.name, msg.parentId ?? null);
        if (made.ok && msg.add?.length) await addToFolder(made.value.id, msg.add);
        await this.postFolders(made);
        break;
      }
      case 'folder_rename':
        await this.postFolders(await renameFolder(msg.id, msg.name));
        break;
      case 'folder_move':
        await this.postFolders(await moveFolder(msg.id, msg.parentId ?? null));
        break;
      case 'folder_delete':
        await this.postFolders(await deleteFolder(msg.id));
        break;
      case 'folder_add':
        await this.postFolders(await addToFolder(msg.id, msg.items));
        break;
      case 'folder_remove':
        await this.postFolders(await removeFromFolder(msg.id, msg.refs));
        break;
      // Pack plans: only their clicks agree, edit or delete one.
      case 'plan_agree':
        await this.postFolders(await agreePackPlan(msg.id));
        break;
      case 'plan_item':
        await this.postFolders(await editPlanItem(msg.id, msg.itemId ?? null, msg.fields ?? null));
        break;
      case 'plan_delete':
        await this.postFolders(await deletePackPlan(msg.id));
        break;
      case 'folder_note':
        await this.postFolders(await setFolderNote(msg.id, msg.note));
        break;
      case 'folder_pick':
        await this.postFolders(await setMemberPick(msg.id, msg.ref, msg.pick));
        break;
      // ── Download a folder as a real folder (Phase 2) ──────────────────────
      case 'folder_export_preview':
        this.post({ type: 'folder_export_preview', id: msg.id, summary: await previewFolderExport(msg.id), stores: STORE_PROFILES, trademark: STORE_TRADEMARK_NOTICE } as never);
        break;
      case 'folder_export': {
        const picked = await vscode.window.showOpenDialog({
          canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
          openLabel: msg.zip ? 'Save the zip here' : 'Download here',
        });
        if (!picked?.[0]) { this.post({ type: 'folder_export_result', id: msg.id, cancelled: true } as never); break; }
        const res = await exportFolder(msg.id, picked[0].fsPath, {
          zip: !!msg.zip,
          record: msg.record !== false,
          store: (msg.store || undefined) as StoreId | undefined,
          onProgress: (done, total, label) => this.post({ type: 'folder_export_progress', id: msg.id, done, total, label } as never),
        });
        if (res.ok && res.path) this.exportedPaths.add(res.path);
        this.post({ type: 'folder_export_result', id: msg.id, ...res } as never);
        break;
      }
      case 'folder_export_reveal':
        // Only a folder or zip a download here just wrote: never an arbitrary path.
        if (msg.path && this.exportedPaths.has(msg.path)) {
          await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(msg.path)).then(undefined, () => {});
        }
        break;

      case 'library_upload': {
        // Their own files: copied into the Library, recorded as theirs.
        const exts = Object.keys(UPLOAD_KINDS);
        const picked = await vscode.window.showOpenDialog({
          canSelectMany: true,
          openLabel: 'Add to Library',
          filters: { 'Images, video, audio and 3D models': exts },
        });
        if (!picked?.length) break;
        const results = await uploadToLibrary(picked.map((u) => u.fsPath));
        const added = results.filter((r) => r.ok && r.id).map((r) => ({ ref: `creative:${r.id}` }));
        if (msg.folderId && added.length) await addToFolder(msg.folderId, added);
        await this.loadLocalCreative();
        await this.postFolders();
        this.post({ type: 'library_upload_result', results: results.map((r) => ({ name: path.basename(r.source), ok: r.ok, error: r.error, note: r.note })) } as never);
        break;
      }

      case 'load_local_creative':
        await this.loadLocalCreative();
        break;

      case 'delete_local_creative':
        await deleteLocalCreative(this.getUserDataDir(), msg.id);
        await this.loadLocalCreative();
        break;

      case 'rename_local_creative': {
        const renamed = await renameLocalCreative(this.getUserDataDir(), msg.id, msg.title);
        if (renamed) await this.loadLocalCreative();
        break;
      }

      // ── 3D models (Design Studio 3D) ──────────────────────────────────────
      case 'open_model_in_blender': {
        const item = (await readLocalCreative(this.getUserDataDir())).find((i) => i.id === msg.id);
        const folder = item && modelFolder(this.getUserDataDir(), item);
        const slug = folder ? path.basename(folder) : '';
        const blend = folder ? path.join(folder, `${slug}.blend`) : '';
        if (!folder || !existsSync(blend)) {
          vscode.window.showWarningMessage('Could not find that model’s Blender file.');
          break;
        }
        // A newer Blender takes over when the file needs it; if there is none, they decide.
        const { install: blender, tooNew } = await blenderFor(blend);
        if (!blender) {
          const pick = await vscode.window.showWarningMessage(blenderMissingMessage(), 'Get Blender');
          if (pick) await vscode.env.openExternal(vscode.Uri.parse(BLENDER_DOWNLOAD_URL));
          break;
        }
        if (tooNew) {
          const pick = await vscode.window.showWarningMessage(olderBlenderWarning(tooNew, blender.version), { modal: true }, 'Open anyway', 'Get Blender');
          if (pick === 'Get Blender') await vscode.env.openExternal(vscode.Uri.parse(BLENDER_DOWNLOAD_URL));
          if (pick !== 'Open anyway') break;
        }
        // The person's own Blender, with its window — detached, so closing the
        // dashboard never closes their work. Their saves land in the model
        // folder, and Ava's next step opens that saved file and builds on it.
        const { spawn } = await import('node:child_process');
        const child = spawn(blender.path, [blend], { cwd: folder, detached: true, stdio: 'ignore' });
        child.on('error', (err) => vscode.window.showErrorMessage(`Could not open Blender: ${err.message}`));
        child.unref();
        this.log(`[Creative] Opened model ${slug} in Blender ${blender.version}`);
        break;
      }

      case 'get_blender_status':
        await this.postBlenderStatus();
        break;

      // Blender Live: one setting for the room, shared with the IDE (config.json).
      case 'get_blender_live':
        await this.postBlenderLiveStatus();
        break;

      case 'set_blender_live': {
        await setBlenderLiveWanted(msg.on === true);
        await this.postBlenderLiveStatus(true);
        if (msg.on === true) await BlenderLive.current().connect();
        else await BlenderLive.current().disconnect();
        await this.postBlenderLiveStatus();
        break;
      }

      case 'choose_blender_path': {
        const picked = await vscode.window.showOpenDialog({
          canSelectMany: false,
          openLabel: 'Use this Blender',
          title: 'Choose blender.exe',
          filters: process.platform === 'win32' ? { Blender: ['exe'] } : undefined,
        });
        if (!picked?.[0]) break;
        const res = await setBlenderPath(picked[0].fsPath);
        await this.postBlenderStatus(res.ok ? undefined : res.error);
        break;
      }

      case 'clear_blender_path':
        await setBlenderPath(null);
        await this.postBlenderStatus();
        break;

      case 'list_image_work':
        await this.loadImageWork();
        break;

      case 'agree_image_brief':
        // His button — the only way a brief becomes agreed (core enforces it).
        await agreeImageBrief(msg.slug);
        await this.loadImageWork();
        break;

      case 'save_image_brief':
        await saveImageBriefEdits(msg.slug, msg.fields);
        await this.loadImageWork();
        break;

      case 'brand_kits_connect':
        await importBrandKits(msg.kits, msg.activeId);
        await this.postBrandKits();
        break;

      case 'brand_kit_save':
        await saveBrandKit(msg.kit as BrandKitRecord);
        await this.postBrandKits();
        break;

      case 'brand_kit_delete':
        await deleteBrandKit(msg.id);
        await this.postBrandKits();
        break;

      case 'brand_kit_logo_from_library': {
        const kit = isLibraryFile(msg.path) ? await setBrandLogoFromFile(msg.kitId, 'primary', msg.path) : null;
        if (!kit) vscode.window.showErrorMessage('That file could not be used as a logo.');
        await this.postBrandKits();
        break;
      }

      case 'brand_kit_fonts':
        this.post({ type: 'brand_kit_fonts', requestId: msg.requestId, ...(await fontChoices()) });
        break;

      case 'brand_kit_font_install':
        this.post({ type: 'brand_kit_font_installed', requestId: msg.requestId, ...(await installFontTheyChose(msg.family)) });
        break;

      case 'brand_kit_piece_library': {
        const kit = await addPieceFromLibrary(msg.kitId, msg.piece, msg.path);
        if (!kit) vscode.window.showErrorMessage('That file could not be added to the kit.');
        await this.postBrandKits();
        break;
      }

      case 'brand_kit_piece_upload': {
        const kit = await addPieceUpload(msg.kitId, msg.piece, msg.name, msg.dataUrl);
        if (!kit) vscode.window.showErrorMessage('That file could not be added to the kit. Use a PNG, JPG, WebP or SVG.');
        await this.postBrandKits();
        break;
      }

      case 'brand_kit_piece_remove':
        await removePieceFile(msg.kitId, msg.piece, msg.file);
        await this.postBrandKits();
        break;

      case 'brand_kit_library': {
        const choices = await kitLibraryChoices(msg.everything);
        this.post({
          type: 'brand_kit_library', requestId: msg.requestId,
          choices: choices.map((c) => ({ ...c, src: this.panel.webview.asWebviewUri(vscode.Uri.file(c.path)).toString() })),
        });
        break;
      }

      case 'brand_kit_link':
        {
          const project = msg.project ?? DashboardPanel.projectRoot;
          if (project) await (msg.link ? linkBrandKit : unlinkBrandKit)(msg.id, project);
        }
        await this.postBrandKits();
        break;

      case 'brand_kit_piece':
        await setBrandPiece(msg.id, msg.piece, msg.state);
        await this.postBrandKits();
        break;

      case 'brand_kit_agree':
        await agreeBrandKit(msg.id);
        await this.postBrandKits();
        break;

      case 'brand_kit_set_active':
        await setActiveBrandKit(msg.id);
        await this.postBrandKits();
        break;

      // Model profiles: one file in ~/.ava, shared with the IDE; core applies
      // the active one on every user-facing model call.
      case 'model_profiles_list':
        await this.postModelProfiles();
        break;

      case 'model_profile_save':
      case 'model_profile_delete':
      case 'model_profile_activate': {
        let error: string | undefined;
        try {
          if (msg.type === 'model_profile_save') await saveModelProfile(msg.profile);
          else if (msg.type === 'model_profile_delete') await deleteModelProfile(msg.id);
          else await setActiveModelProfile(msg.id);
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
        }
        await this.postModelProfiles(error);
        break;
      }

      // Your own fleets (plan 2026-12-09-custom-fleets): ~/.ava/fleets.json,
      // shared with the IDE. The chat's model list follows the file by itself.
      case 'fleets_list':
        await this.postFleets();
        break;

      // A fleet shared as text (part 6): read it against what this computer has, then save it.
      case 'fleet_import_preview':
        this.post({ type: 'fleet_import_preview', ...previewFleetImport(String(msg.text ?? ''), await this.fleetSeatModels()) });
        break;

      case 'fleet_create':
      case 'fleet_save':
      case 'fleet_import':
      case 'fleet_delete': {
        let error: string | undefined;
        let createdId: string | undefined;
        try {
          if (msg.type === 'fleet_create') createdId = (await createCustomFleet(msg.name, msg.from, await this.fleetSeatModels())).id;
          else if (msg.type === 'fleet_save') await updateCustomFleet(msg.fleet);
          else if (msg.type === 'fleet_import') createdId = (await importCustomFleet(msg.fleet)).id;
          else await deleteCustomFleet(msg.id);
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
        }
        await this.postFleets(error, createdId);
        break;
      }

      case 'delete_design_work':
        // His button, after the room's own are-you-sure.
        await deleteDesignWork(msg.tool, msg.slug);
        await Promise.all([this.loadLocalCreative(), this.loadModels(), this.loadImageWork()]);
        break;

      case 'remove_image_final':
        await removeImageFinal(msg.slug, msg.file);
        await Promise.all([this.loadImageWork(), this.loadLocalCreative()]);
        break;

      case 'image_version':
        if (msg.action === 'main') await chooseImageMain(msg.slug, msg.name);
        else if (msg.action === 'keep') await keepImageVersion(msg.slug, msg.name);
        else await deleteImageVersion(msg.slug, msg.name);
        await Promise.all([this.loadImageWork(), this.loadLocalCreative()]);
        break;

      case 'restore_image_step':
        // As for models: the Library entry follows the piece back to that step.
        if (await restoreImageStep(msg.slug, msg.number).catch(() => null)) {
          await touchLibraryEntry(msg.slug, 'gimp').catch(() => {});
        }
        await Promise.all([this.loadImageWork(), this.loadLocalCreative()]);
        break;

      case 'pick_image_option':
        await pickImageOption(msg.slug, msg.index);
        await this.loadImageWork();
        break;

      case 'pick_model_option':
        // Their click on the stage: that version is the model from now on.
        try {
          const chosen = await pickModelOption(msg.slug, msg.set, Number(msg.index));
          if (chosen) this.post({ type: 'model_replaced', slug: msg.slug, picked: chosen.label });
        } catch (err) { this.modelNotReplaced(msg.slug, err); }
        await Promise.all([this.loadModels(), this.loadLocalCreative()]);
        break;

      case 'add_model_art': {
        const picked = await vscode.window.showOpenDialog({
          canSelectMany: false,
          openLabel: 'Add to this model',
          title: 'Choose your art',
          filters: { 'Pictures and models': MODEL_ART_TYPES },
        });
        if (!picked?.[0]) break;
        const res = await addModelReference(msg.slug, picked[0].fsPath);
        if (!res.ok) {
          vscode.window.showErrorMessage(res.error);
          break;
        }
        await this.loadModels();
        this.post({ type: 'image_art_added', slug: msg.slug, file: res.file });
        break;
      }

      case 'add_image_art': {
        const picked = await vscode.window.showOpenDialog({
          canSelectMany: false,
          openLabel: 'Add to this work',
          title: 'Choose your art',
          filters: { Images: ['png', 'jpg', 'jpeg', 'webp'] },
        });
        if (!picked?.[0]) break;
        const res = await addImageReference(msg.slug, picked[0].fsPath);
        if (!res.ok) {
          vscode.window.showErrorMessage(res.error);
          break;
        }
        await this.loadImageWork();
        this.post({ type: 'image_art_added', slug: msg.slug, file: res.file });
        break;
      }

      case 'open_work_in_gimp': {
        const item = (await readLocalCreative(this.getUserDataDir())).find((i) => i.id === msg.id);
        const folder = item && modelFolder(this.getUserDataDir(), item);
        if (!folder) { vscode.window.showWarningMessage('Could not find that work.'); break; }
        const gimp = await findGimp();
        if (!gimp) {
          const pick = await vscode.window.showWarningMessage(gimpMissingMessage(), 'Get GIMP');
          if (pick) await vscode.env.openExternal(vscode.Uri.parse(GIMP_DOWNLOAD_URL));
          break;
        }
        // Their own GIMP, with its window, detached. Their saves are what Ava's
        // next step opens. Every image in the work, so a set opens as a set.
        const xcfs = (await (await import('node:fs/promises')).readdir(folder)).filter((f) => f.endsWith('.xcf')).map((f) => path.join(folder, f));
        const { spawn } = await import('node:child_process');
        const child = spawn(gimp.appPath, xcfs, { cwd: folder, detached: true, stdio: 'ignore' });
        child.on('error', (err) => vscode.window.showErrorMessage(`Could not open GIMP: ${err.message}`));
        child.unref();
        break;
      }

      case 'get_gimp_status':
        await this.postGimpStatus();
        break;

      case 'choose_gimp_path': {
        const picked = await vscode.window.showOpenDialog({
          canSelectMany: false,
          openLabel: 'Use this GIMP',
          title: 'Choose gimp.exe',
          filters: process.platform === 'win32' ? { GIMP: ['exe'] } : undefined,
        });
        if (!picked?.[0]) break;
        const res = await setGimpPath(picked[0].fsPath);
        await this.postGimpStatus(res.ok ? undefined : res.error);
        break;
      }

      case 'clear_gimp_path':
        await setGimpPath(null);
        await this.postGimpStatus();
        break;

      case 'list_models':
        await this.loadModels();
        break;

      case 'check_outside_changes': {
        // Changes made straight in Blender: picked up when the room loads, and on
        // its Refresh button. The models Ava is working on are left alone.
        this.post({ type: 'outside_check', state: 'running' });
        const r = await checkOutsideChanges({
          skip: msg.skip ?? [],
          onStart: (slug) => this.post({ type: 'outside_check', state: 'running', slug }),
        }).catch((err) => ({ checked: 0, changed: [], error: err instanceof Error ? err.message : String(err) }));
        if (r.changed.length) { await this.loadModels(); await this.loadLocalCreative(); }
        this.post({ type: 'outside_check', state: 'done', changed: r.changed, error: r.error });
        break;
      }

      case 'agree_model_brief':
        // His button — the only way a brief becomes agreed (core enforces it:
        // design_build_model refuses until then).
        await agreeModelBrief(msg.slug);
        await this.loadModels();
        break;

      case 'agree_clip_brief':
        await agreeClipBrief(msg.slug, msg.clip);
        await this.loadModels();
        break;

      case 'save_clip_brief':
        await saveClipBriefEdits(msg.slug, msg.clip, msg.fields);
        await this.loadModels();
        break;

      case 'remove_found_picture':
        if (msg.room === 'gimp') {
          await removeFoundPicture(msg.slug, msg.file, 'person', undefined, 'gimp');
          await this.loadImageWork();
        } else {
          await removeFoundPicture(msg.slug, msg.file);
          await this.loadModels();
        }
        break;

      case 'save_model_brief':
        await saveModelBriefEdits(msg.slug, msg.fields);
        await this.loadModels();
        break;

      case 'reveal_creative': {
        const item = (await readLocalCreative(this.getUserDataDir())).find((i) => i.id === msg.id);
        if (!item) break;
        // An animation: its engine file, where it sits among the model's exports.
        if (item.kind === 'animation' && item.fbx) {
          const fbx = path.join(this.getUserDataDir(), 'creative', item.fbx);
          if (existsSync(fbx)) { await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(fbx)); break; }
        }
        const folder = modelFolder(this.getUserDataDir(), item);
        // A model is its folder, so open the folder; anything else, its file.
        if (folder) await vscode.env.openExternal(vscode.Uri.file(folder));
        else await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(item.absolutePath));
        break;
      }

      case 'copy_model_path': {
        const item = (await readLocalCreative(this.getUserDataDir())).find((i) => i.id === msg.id);
        const folder = item && modelFolder(this.getUserDataDir(), item);
        if (!folder) break;
        const file = path.join(folder, `${path.basename(folder)}.${msg.ext}`);
        if (!existsSync(file)) {
          vscode.window.showWarningMessage(`This model has no .${msg.ext} file yet.`);
          break;
        }
        await vscode.env.clipboard.writeText(file);
        vscode.window.showInformationMessage(`Copied the .${msg.ext} path.`);
        break;
      }

      case 'use_creative_in_project': {
        // Copy a Studio asset into the open project. The library lives outside
        // any project, so referencing it from code would only ever work on this
        // machine — the file has to actually come across.
        const folders = vscode.workspace.workspaceFolders;
        if (!folders || folders.length === 0) {
          vscode.window.showWarningMessage('Open a project folder first — there\'s nowhere to copy the asset to.');
          break;
        }
        try {
          const copied = await copyCreativeToProject(this.getUserDataDir(), msg.id, folders[0].uri.fsPath);
          if (!copied) {
            vscode.window.showWarningMessage('Could not find that asset to copy.');
            break;
          }
          this.log(`[Creative] Copied asset ${msg.id} -> ${copied.relPath}`);
          // What could not be made the ideal way (no Blender, so no .fbx) is
          // said, not hidden.
          for (const w of copied.warnings) vscode.window.showWarningMessage(w);
          // Refresh the project-files view so it shows up immediately.
          await this.loadLibraryFiles();
          const action = await vscode.window.showInformationMessage(
            `Copied to ${copied.relPath}`,
            'Copy path',
            'Reveal',
          );
          if (action === 'Copy path') await vscode.env.clipboard.writeText(copied.relPath);
          else if (action === 'Reveal') await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(copied.absPath));
        } catch (err) {
          const m = err instanceof Error ? err.message : String(err);
          this.log(`[Creative] Copy to project failed: ${m}`);
          vscode.window.showErrorMessage(`Couldn't copy the asset into the project: ${m}`);
        }
        break;
      }

      case 'prune_creative': {
        const removed = await pruneLocalCreative(this.getUserDataDir(), msg.ids);
        this.log(`[Creative] Pruned ${removed} local asset(s)`);
        await this.loadLocalCreative();
        break;
      }

      case 'get_storage_scan': {
        const scan = await scanStorage(AVA_HOME);
        this.post({ type: 'storage_scan_loaded', scan });
        // The cached projects figure rides along, so the bar can show both
        // halves immediately.
        const cached = await readProjectsUsage(AVA_HOME);
        this.post({ type: 'projects_usage_loaded', usage: cached });
        // NO CACHE MEANS MEASURE IT. This used to wait for an explicit request,
        // so on a first open the "Your projects" row rendered '—' — which reads
        // as "not counted" rather than "not measured yet", and is exactly why
        // the operator believed his projects folder was untracked. Measured
        // once, in the background, and cached like everything else; the manual
        // request below still exists for a refresh.
        if (!cached) {
          void (async () => {
            try {
              const home = projectsHomeFrom(require('node:os').homedir(), this.readProjectsHomeSetting());
              this.post({ type: 'projects_usage_loaded', usage: await measureProjects(home, AVA_HOME) });
            } catch { /* the bar simply keeps the dash */ }
          })();
        }
        break;
      }

      case 'measure_projects': {
        const home = projectsHomeFrom(require('node:os').homedir(), this.readProjectsHomeSetting());
        const usage = await measureProjects(home, AVA_HOME);
        this.log(`[Storage] Projects measured: ${(usage.bytes / 1_048_576).toFixed(1)} MB in ${usage.projectCount ?? 0} folders`);
        this.post({ type: 'projects_usage_loaded', usage });
        break;
      }

      case 'reclaim_storage': {
        const freed = await reclaimStorage(msg.paths, AVA_HOME);
        this.log(`[Storage] Reclaimed ${(freed / 1_048_576).toFixed(1)} MB`);
        const scan = await scanStorage(AVA_HOME);
        this.post({ type: 'storage_scan_loaded', scan });
        break;
      }

      case 'open_storage_folder': {
        try { await vscode.env.openExternal(vscode.Uri.file(AVA_HOME)); } catch { /* ignore */ }
        break;
      }

      case 'open_creative_folder': {
        const dir = path.join(this.getUserDataDir(), 'creative');
        try { await (await import('node:fs/promises')).mkdir(dir, { recursive: true }); } catch { /* ignore */ }
        await vscode.env.openExternal(vscode.Uri.file(dir));
        break;
      }

      case 'download_creative_asset': {
        // The Library's Download for a Studio make. A Studio make has no
        // workspace path — it is a file in the account's creative gallery,
        // known by id.
        try {
          const items = await readLocalCreative(this.getUserDataDir());
          const item = items.find((i) => i.id === msg.id);
          if (!item) { vscode.window.showWarningMessage('Could not find that asset.'); break; }
          const ext = item.path.slice(item.path.lastIndexOf('.'));
          const safeName = ((msg.filename || item.title || 'download')
            .replace(/[\\/]/g, '_')
            .replace(/[^a-zA-Z0-9._ -]/g, '_')
            .slice(0, 200) || 'download');
          const named = safeName.toLowerCase().endsWith(ext.toLowerCase()) ? safeName : `${safeName}${ext}`;
          const os = await import('node:os');
          const dest = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.file(path.join(os.homedir(), 'Downloads', named)),
            filters: { 'All Files': ['*'] },
          });
          if (dest) {
            const fs = await import('node:fs/promises');
            await fs.copyFile(item.absolutePath, dest.fsPath);
            vscode.window.showInformationMessage(`Saved to ${dest.fsPath}`);
          }
        } catch (err: any) {
          this.post({ type: 'error', message: `Download failed: ${err.message}` });
        }
        break;
      }

      case 'save_asset_copy':
        await this.saveAssetCopy(msg.url, msg.filename);
        break;

      case 'delete_library_image':
        await this.deleteLibraryImage(msg.path);
        break;

      case 'open_library_image':
        await this.openLibraryImage(msg.path);
        break;

      case 'download_asset': {
        const workspaceFolders = vscode.workspace.workspaceFolders;
        if (workspaceFolders && msg.path) {
          const fs = await import('node:fs/promises');
          const projectRoot = workspaceFolders[0].uri.fsPath;
          const sourcePath = path.resolve(projectRoot, msg.path);
          const fileName = path.basename(sourcePath);
          const dest = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.file(path.join(require('os').homedir(), 'Downloads', fileName)),
            filters: { 'All Files': ['*'] },
          });
          if (dest) {
            try {
              await fs.copyFile(sourcePath, dest.fsPath);
              vscode.window.showInformationMessage(`Saved to ${dest.fsPath}`);
            } catch (err: any) {
              this.post({ type: 'error', message: `Download failed: ${err.message}` });
            }
          }
        }
        break;
      }
      case 'save_creative_to_disk': {
        // Creative Studio generated an asset — save it to the account-scoped
        // LOCAL creative gallery (~/.ava/users/<id>/creative). Local-first, no
        // cloud, no workspace required.
        if (msg.url) {
          const kind = normaliseCreativeKind(msg.assetType);
          const saved = await saveLocalCreative(this.getUserDataDir(), {
            url: msg.url,
            kind,
            designType: msg.designType,
            prompt: msg.prompt ?? '',
            title: msg.filename ?? '',
            id: msg.id,   // logo variants pass a shared-prefix id so the Library groups them
            // How it was made, for the making record. Only the two origins the
            // canvas can know; anything else is left unknown rather than guessed.
            made: msg.origin === 'generated' || msg.origin === 'composed'
              ? { origin: msg.origin, aiModel: msg.aiModel, aiProvider: msg.aiModel ? makerOfModel(msg.aiModel) : undefined }
              : undefined,
          });
          if (saved) {
            this.log(`[Creative] Saved ${kind} locally (${saved.path})`);
            await this.loadLocalCreative();
          } else {
            this.log(`[Creative] Local save failed for ${msg.url}`);
          }
        }
        break;
      }
      case 'create_blank_document': {
        const workspaceFolders = vscode.workspace.workspaceFolders;
        if (!workspaceFolders || workspaceFolders.length === 0) {
          this.post({ type: 'error', message: 'Open a workspace folder first — documents need somewhere to live.' });
          break;
        }
        const name = await vscode.window.showInputBox({
          prompt: `Name for the new .${msg.format} file`,
          value: 'untitled',
          validateInput: (v) => v.trim() ? null : 'Enter a filename',
        });
        if (!name?.trim()) break;
        const filename = `${name.trim()}.${msg.format}`;
        {
          const fs = await import('node:fs/promises');
          const projectRoot = workspaceFolders[0].uri.fsPath;
          const docsDir = path.join(projectRoot, 'documents');
          const filePath = path.join(docsDir, filename);
          try {
            await fs.mkdir(docsDir, { recursive: true });
            const ext = path.extname(filename).toLowerCase();
            if (ext === '.docx') {
              try {
                const { Document, Packer, Paragraph } = await import('docx');
                const doc = new Document({ sections: [{ children: [new Paragraph({ text: '' })] }] });
                const buf = await Packer.toBuffer(doc);
                await fs.writeFile(filePath, buf);
              } catch (e) {
                console.warn('[ava] docx create failed, writing empty file:', e);
                await fs.writeFile(filePath, '');
              }
            } else if (ext === '.xlsx') {
              try {
                const ExcelJS = await import('exceljs');
                const wb = new ExcelJS.default.Workbook();
                wb.addWorksheet('Sheet1');
                await wb.xlsx.writeFile(filePath);
              } catch (e) {
                console.warn('[ava] exceljs create failed, writing empty file:', e);
                await fs.writeFile(filePath, '');
              }
            } else if (ext === '.csv') {
              await fs.writeFile(filePath, 'Column1,Column2,Column3\n');
            } else if (ext === '.md') {
              await fs.writeFile(filePath, `# ${path.basename(filename, ext)}\n\n`);
            } else if (ext === '.pdf') {
              try {
                const PDFDocument = (await import('pdfkit')).default;
                await new Promise<void>((resolve, reject) => {
                  const doc = new PDFDocument();
                  const chunks: Buffer[] = [];
                  doc.on('data', (c: Buffer) => chunks.push(c));
                  doc.on('end', async () => {
                    await fs.writeFile(filePath, Buffer.concat(chunks));
                    resolve();
                  });
                  doc.on('error', reject);
                  doc.text(' ');
                  doc.end();
                });
              } catch (e) {
                console.warn('[ava] pdfkit create failed, writing empty file:', e);
                await fs.writeFile(filePath, '');
              }
            } else {
              await fs.writeFile(filePath, '');
            }
            this.post({ type: 'info', message: `Created documents/${filename}` });
            // Register in Creative Studio's local asset store so the Library
            // tab shows it immediately (same flow generate_image / _music /
            // _video use). Type picks up the filter bucket.
            const assetType: 'document' | 'spreadsheet' = msg.format === 'xlsx' ? 'spreadsheet' : 'document';
            this.post({
              type: 'creative_asset_created',
              asset: {
                type: assetType,
                path: `documents/${filename}`,
                absolutePath: filePath,
                prompt: '',
                size: 0,
              },
            } as any);
            await this.loadLibraryFiles();
          } catch (err: any) {
            this.post({ type: 'error', message: `Failed to create document: ${err.message}` });
          }
        }
        break;
      }
      case 'create_from_template': {
        const workspaceFolders = vscode.workspace.workspaceFolders;
        if (!workspaceFolders || workspaceFolders.length === 0) {
          this.post({ type: 'error', message: 'Open a workspace folder first — documents need somewhere to live.' });
          break;
        }
        // toolRegistry lives on the view provider — the dashboard panel
        // doesn't own one of its own. Earlier code referenced
        // `this.toolRegistry` which was always undefined, so clicks on the
        // template buttons broke silently.
        const toolRegistry = (this.viewProvider as any)?.toolRegistry;
        if (!toolRegistry) {
          this.post({ type: 'error', message: 'Tool registry not ready yet — open the Ava chat panel once, then try again.' });
          break;
        }
        const name = await vscode.window.showInputBox({
          prompt: `Name for the new ${msg.template.replace('_', ' ')} document`,
          value: msg.template,
          validateInput: (v) => v.trim() ? null : 'Enter a filename',
        });
        if (!name?.trim()) break;
        const filename = `${name.trim()}.docx`;
        const projectRoot = workspaceFolders[0].uri.fsPath;
        const filePath = path.join('documents', filename);
        try {
          const tool = toolRegistry.getTool('document_manage');
          if (!tool) {
            this.post({ type: 'error', message: 'document_manage tool not available.' });
            break;
          }
          {
            await tool.execute({
              action: 'from_template',
              template: msg.template,
              file_path: filePath,
              format: 'docx',
            }, { cwd: projectRoot, sharedState: {} });
            this.post({ type: 'info', message: `Created documents/${filename} from ${msg.template} template` });
            // Register in Creative Studio's local asset store (templates are
            // always .docx so type is always 'document').
            const absPath = path.join(projectRoot, filePath);
            this.post({
              type: 'creative_asset_created',
              asset: {
                type: 'document',
                path: filePath,
                absolutePath: absPath,
                prompt: msg.template,
                size: 0,
              },
            } as any);
            await this.loadLibraryFiles();
          }
        } catch (err: any) {
          this.post({ type: 'error', message: `Failed to create from template: ${err.message}` });
        }
        break;
      }
      case 'reveal_in_explorer': {
        const workspaceFolders = vscode.workspace.workspaceFolders;
        if (!workspaceFolders || !msg.path) break;
        const projectRoot = workspaceFolders[0].uri.fsPath;
        const fullPath = path.resolve(projectRoot, msg.path);
        const home = process.env.HOME || process.env.USERPROFILE || '';
        if (!fullPath.toLowerCase().startsWith(projectRoot.toLowerCase()) &&
            !(home && fullPath.toLowerCase().startsWith(home.toLowerCase()))) {
          this.post({ type: 'error', message: 'Invalid path: access restricted to workspace and home directory.' });
          break;
        }
        try {
          await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(fullPath));
        } catch (err: any) {
          this.post({ type: 'error', message: `Reveal failed: ${err?.message || err}` });
        }
        break;
      }
      case 'open_tasks_folder': {
        // Open the account-scoped tasks folder on disk — same dir the dashboard
        // TaskManager reads from. Handled locally here (not forwarded to the
        // sidebar) so it works whether or not the chat view is alive.
        try {
          const dir = path.join(this.getUserDataDir(), 'tasks');
          const fs = await import('node:fs/promises');
          await fs.mkdir(dir, { recursive: true }).catch(() => {});
          await vscode.env.openExternal(vscode.Uri.file(dir));
        } catch (err: any) {
          this.post({ type: 'error', message: `Open tasks folder failed: ${err?.message || err}` });
        }
        break;
      }
      // ── Connections: his MCP servers (core mcpPage) ──
      case 'mcp_page': {
        const m = msg as { requestId: string; op: string; args?: Record<string, unknown> };
        let result: unknown;
        try {
          const servers = McpServers.current();
          if (!servers.isStarted) await servers.start(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null);
          result = await mcpPage(m.op, m.args ?? {});
        } catch (err) {
          result = { ok: false, error: err instanceof Error ? err.message : String(err) };
        }
        this.post({ type: 'mcp_page_result', requestId: m.requestId, result } as never);
        break;
      }
      // ── The Brainstorm room (core brainstormPage) ──
      case 'brainstorm_page': {
        const m = msg as { requestId: string; op: string; args?: Record<string, unknown> };
        let result: unknown;
        try { result = await brainstormPage(m.op, m.args ?? {}); }
        catch (err) { result = { ok: false, error: err instanceof Error ? err.message : String(err) }; }
        this.post({ type: 'brainstorm_page_result', requestId: m.requestId, result } as never);
        break;
      }
      // ── PDF fonts: the optional bold Chinese/Japanese/Korean pack ──
      case 'memory_v4': {
        // The Memory page ("What Ava knows"): one op of core's memoryPage().
        const m = msg as { requestId: string; op: string; args?: Record<string, unknown> };
        const mem = this.memoryV4();
        let result: unknown;
        try {
          result = await memoryPage(mem, m.op as PageOp, m.args ?? {});
          if (m.op === 'forget_all') {
            // Everything they asked to forget: the old memory's files too, and
            // Ava's open session starts again on the empty memory.
            // (Not when memory is pointed at a test copy: the real old files stay.)
            if (!process.env.AVA_MEMORY_V4_ROOT?.trim()) await removeOldMemoryFiles(AVA_HOME);
            await this.viewProvider?.reopenMemory();
            void this.sendMemoryV4Status();
          }
        } catch (err) {
          result = { ok: false, error: err instanceof Error ? err.message : String(err) };
        }
        this.post({ type: 'memory_v4_result', requestId: m.requestId, result } as never);
        break;
      }
      case 'pdf_fonts_status': {
        this.post({ type: 'pdf_fonts_state', state: await optionalFontsStatus() } as never);
        break;
      }
      case 'pdf_fonts_download': {
        let last = 0;
        try {
          await downloadOptionalFonts((done, total) => {
            if (done - last < 512 * 1024 && done < total) return; // a few updates, not thousands
            last = done;
            this.post({ type: 'pdf_fonts_progress', done, total } as never);
          });
          this.post({ type: 'pdf_fonts_state', state: await optionalFontsStatus() } as never);
        } catch (err) {
          this.post({ type: 'pdf_fonts_state', state: { ...(await optionalFontsStatus()), error: err instanceof Error ? err.message : String(err) } } as never);
        }
        break;
      }
      case 'pdf_fonts_remove': {
        await removeOptionalFonts().catch(() => {});
        this.post({ type: 'pdf_fonts_state', state: await optionalFontsStatus() } as never);
        break;
      }
      case 'view_document': {
        // The document viewer, in its own tab (Documents 1.0 Part 4).
        const fullPath = this.resolveInsideWorkspace(msg.path);
        if (!fullPath) {
          this.post({ type: 'error', message: 'Invalid path: access restricted to workspace and home directory.' });
          break;
        }
        DocumentViewerPanel.show(this.extensionUri, fullPath, {
          projectRoot: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
          locale: typeof msg.locale === 'string' ? msg.locale : undefined,
        });
        break;
      }
      case 'open_external': {
        const fullPath = this.resolveInsideWorkspace(msg.path);
        if (!fullPath) {
          this.post({ type: 'error', message: 'Invalid path: access restricted to workspace and home directory.' });
          break;
        }
        await this.openFileExternally(fullPath);
        break;
      }

      // Library → Documents: re-render a source document into another format.
      // The rendering itself lives in core so the IDE runs the same code — the
      // host's only job is the path guard, the peers, and telling the user.
      case 'export_document': {
        const fullPath = this.resolveInsideWorkspace(msg.path);
        if (!fullPath) {
          this.post({ type: 'document_exported', sourcePath: msg.path, ok: false, error: 'Invalid path: access restricted to workspace and home directory.' });
          break;
        }
        const projectRoot = vscode.workspace.workspaceFolders?.[0].uri.fsPath ?? '';

        const result = await exportDocument({
          sourcePath: fullPath,
          format: msg.format,
          loadDocx: () => import('docx'),
          loadPdf: () => import('pdfkit'),
        });

        if (!result.ok) {
          this.post({ type: 'document_exported', sourcePath: msg.path, ok: false, error: result.error });
          vscode.window.showErrorMessage(`Export failed: ${result.error}`);
          break;
        }

        this.post({ type: 'document_exported', sourcePath: msg.path, ok: true, path: path.relative(projectRoot, result.path) });
        const action = await vscode.window.showInformationMessage(
          `Exported ${path.basename(result.path)}`, 'Open', 'Reveal',
        );
        if (action === 'Open') {
          await this.openFileExternally(result.path);
        } else if (action === 'Reveal') {
          await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(result.path));
        }
        // The Library scan is what puts the new file on a card.
        await this.loadLibraryFiles();
        break;
      }

      // ─── Personality messages ──────────────────────────────────────────────────

      case 'load_personality':
        await this.handleLoadPersonality();
        break;

      case 'save_personality':
        await this.handleSavePersonality(msg.personality as Personality);
        break;

      case 'reset_personality':
        await this.handleResetPersonality();
        break;

      // ─── Avatar messages ─────────────────────────────────────────────────────────

      case 'save_avatar':
        await this.saveAvatar(msg.data, msg.mimeType);
        break;

      case 'remove_avatar':
        await this.removeAvatar();
        break;

      case 'load_avatar':
        await this.loadAvatar();
        break;

      case 'set_welcome_on_startup':
        // The welcome overlay's "Show on startup" checkbox. Persists to the
        // VS Code setting so it also appears (and can be re-enabled) in Settings.
        await vscode.workspace.getConfiguration('ava-supernova').update(
          'preferences.showWelcomeOnStartup', msg.enabled, vscode.ConfigurationTarget.Global,
        );
        break;

      // ─── Overview widget messages ───────────────────────────────────────────────

      case 'load_weather':
        await this.handleLoadWeather();
        break;

      case 'load_news':
        await this.handleLoadNews(msg.category);
        break;

      case 'load_news_article':
        await this.handleLoadNewsArticle((msg as any).slug);
        break;

      case 'load_latest_release':
        await this.handleLoadLatestRelease();
        break;

      case 'export_data':
        if ((msg as any).dataType === 'bundle') {
          await this.handleExportBundle((msg as any).types || []);
        } else {
          await this.handleExportData((msg as any).dataType);
        }
        break;

      case 'export_encrypted_backup':
        await this.handleExportEncryptedBackup((msg as { passphrase?: string }).passphrase ?? '');
        break;

      case 'export_readable_all':
        await this.handleExportReadableAll();
        break;

      case 'import_encrypted_backup':
        await this.handleImportEncryptedBackup(
          (msg as { content?: string }).content ?? '',
          (msg as { passphrase?: string }).passphrase ?? '',
          (msg as { overwrite?: boolean }).overwrite,
        );
        break;

      case 'import_data':
        await this.handleImportData((msg as any).dataType, (msg as any).content);
        break;

      case 'import_pick_files': {
        const uris = await vscode.window.showOpenDialog({
          canSelectFiles: true,
          canSelectMany: true,
          filters: { 'Ava data': ['json', 'ava-backup'] },
          openLabel: 'Import',
        });
        if (uris && uris.length > 0) {
          const fs = await import('node:fs/promises');
          const files: Array<{ name: string; content: string; size: number }> = [];
          for (const uri of uris) {
            try {
              const content = await fs.readFile(uri.fsPath, 'utf-8');
              const stat = await fs.stat(uri.fsPath);
              files.push({
                name: uri.fsPath.split(/[/\\]/).pop() || 'unknown.json',
                content,
                size: stat.size,
              });
            } catch { /* skip unreadable */ }
          }
          this.post({ type: 'import_files_picked' as any, files });
        }
        break;
      }

    }
  }

  // ─── Init ──────────────────────────────────────────────────────────────────

  /** Ava's memory (~/.ava/memory, or AVA_MEMORY_V4_ROOT for a test copy). */
  private memoryV4Store: AvaMemory | null = null;
  private memoryV4(): AvaMemory {
    const root = memoryV4Root();
    if (!this.memoryV4Store || this.memoryV4Store.root !== root) this.memoryV4Store = new AvaMemory({ root });
    return this.memoryV4Store;
  }

  /** Tell the page whether memory v4 is on, and how many things wait for a yes (the sidebar badge). */
  /** After a tidy-up or a save, so the sidebar badge stays right without a visit to the page. */
  /** Permissions changed outside the page ("Always allow", or the IDE): show it. */
  public static refreshPermissions(): void {
    const p = DashboardPanel.currentPanel;
    if (p) p.post({ type: 'settings_changed', settings: p.readSettings() });
  }

  public static refreshMemoryBadge(): void {
    void DashboardPanel.currentPanel?.sendMemoryV4Status();
  }

  /** The sidebar badge (waiting for a yes) and the Command Centre's memory card. */
  private async sendMemoryV4Status(): Promise<void> {
    const mem = this.memoryV4();
    let pending = 0;
    let facts = 0;
    let latest: string | null = null;
    try {
      pending = (await mem.listFacts('pending')).length;
      const all = await mem.listFacts('fact');
      facts = all.length;
      latest = all.reduce<{ from: string; text: string } | null>((a, f) => (!a || f.from > a.from ? f : a), null)?.text ?? null;
    } catch { /* a count is not worth failing over */ }
    this.post({ type: 'memory_v4_status', on: true, pending, facts, latest } as never);
  }

  private async sendInit(): Promise<void> {

    // Settings + provider keys come from this machine only.
    const settings = this.readSettings();
    const providerKeys = await this.getProviderKeyStatus();
    // Resolved (never "auto") — the dashboard applies it as-is.
    const locale = this.effectiveLocale();
    // Onboarding (rebuilt key-first, 1 Nov 2026). A new install gets all four
    // screens, once. Someone who used Ava before the rebuild and still has no
    // key gets ONLY the key screen, once. Anyone already set up sees nothing.
    // The old feature tour on every startup is gone (it is tips as you go now);
    // "Ava: Show Welcome Tour" still opens the full onboarding on demand.
    const consentAccepted = !!this.context.globalState.get('ava.consentAccepted');
    const hasModel = Object.entries(providerKeys).some(([k, v]) => v && k !== 'brave')
      || (await loadLocalServers(this.secrets).catch(() => [])).length > 0;
    let onboarding: 'full' | 'key' | null = null;
    if (!this.context.globalState.get('ava.onboardedV2')) {
      const usedBefore = consentAccepted || hasModel || !!this.context.globalState.get('ava.onboardedV1');
      if (!usedBefore) onboarding = 'full';
      else if (!hasModel) onboarding = 'key';
      else {
        await this.context.globalState.update('ava.onboardedV2', true);
        void markShared({ onboarded: true }).catch(() => {});
      }
    }
    // Avatar goes WITH init rather than via a separate load_avatar round trip.
    // The round trip is one more thing that can fail to complete, and when it
    // does the chat silently falls back to a generic icon while a perfectly
    // good picture sits on disk. One message, no race.
    let userAvatar: string | undefined;
    try {
      const fsp = await import('node:fs/promises');
      const dataUrl = await fsp.readFile(path.join(os.homedir(), '.ava', 'avatar.dat'), 'utf-8');
      if (dataUrl.startsWith('data:image/')) userAvatar = dataUrl;
    } catch { /* no avatar set */ }

    const workingHours = this.context.globalState.get<{ start: number; end: number }>('ava.workingHours') ?? null;
    this.post({ type: 'init', account: null, settings, providerKeys, locale, onboarding, consentAccepted, userAvatar, workingHours });
  }

  // ─── Provider Keys ────────────────────────────────────────────────────────

  private async getProviderKeyStatus(): Promise<ProviderKeyStatus> {
    return {
      deepseek: Boolean(await this.secrets.get(PROVIDER_KEY_SECRETS.deepseek)),
      kimi: Boolean(await this.secrets.get(PROVIDER_KEY_SECRETS.kimi)),
      glm: Boolean(await this.secrets.get(PROVIDER_KEY_SECRETS.glm)),
      qwen: Boolean(await this.secrets.get(PROVIDER_KEY_SECRETS.qwen)),
      mistral: Boolean(await this.secrets.get(PROVIDER_KEY_SECRETS.mistral)),
      xiaomi: Boolean(await this.secrets.get(PROVIDER_KEY_SECRETS.xiaomi)),
      tencent: Boolean(await this.secrets.get(PROVIDER_KEY_SECRETS.tencent)),
      nvidia: Boolean(await this.secrets.get(PROVIDER_KEY_SECRETS.nvidia)),
      minimax: Boolean(await this.secrets.get(PROVIDER_KEY_SECRETS.minimax)),
      brave: Boolean(await this.secrets.get(PROVIDER_KEY_SECRETS.brave)),
    };
  }

  private async saveProviderKey(
    provider: string,
    apiKey: string,
  ): Promise<void> {
    const secretKey = PROVIDER_KEY_SECRETS[provider];
    if (secretKey) {
      await this.secrets.store(secretKey, apiKey);
    }
    this.post({ type: 'provider_keys_updated', providerKeys: await this.getProviderKeyStatus() });
  }

  private async removeProviderKey(
    provider: string,
  ): Promise<void> {
    const secretKey = PROVIDER_KEY_SECRETS[provider];
    if (secretKey) {
      await this.secrets.delete(secretKey);
    }
    this.post({ type: 'provider_keys_updated', providerKeys: await this.getProviderKeyStatus() });
  }

  // ─── Local model servers (plan 2026-12-08-local-models, part 6) ────────────
  // Several servers at once, in ~/.ava/local-servers.json (shared with the IDE
  // and the CLI); each server's key in the shared keychain. The chat watches
  // that file, so a change here takes effect without a restart.

  private async postLocalServers(): Promise<void> {
    const servers = await loadLocalServers(this.secrets).catch(() => []);
    this.post({
      type: 'local_servers',
      servers: await Promise.all(servers.map(async (s) => ({
        ...s,
        hasApiKey: !!(await this.secrets.get(localServerKeySecret(s.baseUrl))),
        // What is known about each model (context, tools, vision), from ~/.ava/local-models.json.
        info: (readLocalServerInfo(s.baseUrl)?.models ?? []).filter((m) => m.chat !== false), // embedding-only models cannot chat
      }))),
    });
  }

  /** Save one server (new, or changed; `previousBaseUrl` when its address changed). */
  private async saveLocalServer(msg: { baseUrl?: string; previousBaseUrl?: string; models?: string[]; label?: string; apiKey?: string; clearApiKey?: boolean }): Promise<void> {
    const baseUrl = normaliseBaseUrl(String(msg.baseUrl ?? ''));
    if (!baseUrl) return;
    const previous = msg.previousBaseUrl ? normaliseBaseUrl(msg.previousBaseUrl) : baseUrl;
    const servers = await loadLocalServers(this.secrets);
    const entry = { baseUrl, models: (msg.models ?? []).map((m) => String(m).trim()).filter(Boolean), ...(msg.label?.trim() ? { label: msg.label.trim() } : {}) };
    const at = servers.findIndex((s) => s.baseUrl === previous);
    const next = at >= 0 ? servers.map((s, i) => (i === at ? entry : s)) : [...servers, entry];
    // The key goes in first: the chat re-registers as soon as the file changes.
    const oldKey = previous !== baseUrl ? await this.secrets.get(localServerKeySecret(previous)) : undefined;
    if (msg.apiKey?.trim()) await this.secrets.store(localServerKeySecret(baseUrl), msg.apiKey.trim());
    else if (msg.clearApiKey) await this.secrets.delete(localServerKeySecret(baseUrl));
    else if (oldKey) await this.secrets.store(localServerKeySecret(baseUrl), oldKey);
    if (previous !== baseUrl) await this.secrets.delete(localServerKeySecret(previous));
    await saveLocalServers(next);
    await this.postLocalServers();
  }

  private async removeLocalServer(baseUrl: string): Promise<void> {
    const url = normaliseBaseUrl(baseUrl);
    const servers = await loadLocalServers(this.secrets);
    await saveLocalServers(servers.filter((s) => s.baseUrl !== url));
    await this.secrets.delete(localServerKeySecret(url));
    await this.postLocalServers();
  }

  /** The usual ports on this machine, asked host-side (the webview cannot reach localhost). */
  private async findLocalServers(): Promise<void> {
    const found = await findLocalServers().catch(() => []);
    // LM Studio open with its server off looks like "no models": say so.
    const lmStudioOff = await lmStudioServerOff(found).catch(() => false);
    this.post({ type: 'local_servers_found', found, lmStudioOff });
  }

  /** Detect the models a server is serving and what each can do (core
   *  probeLocalServer). What is learned is kept in ~/.ava for every Ava app. */
  private async detectLocalModels(baseUrl: string, apiKey?: string): Promise<void> {
    const url = normaliseBaseUrl(baseUrl ?? '');
    if (!url) {
      this.post({ type: 'local_models_detected', baseUrl: url, models: [], errorCode: 'no_url' });
      return;
    }
    try {
      const key = apiKey?.trim() || (await this.secrets.get(localServerKeySecret(url))) || undefined;
      const probed = await saveLocalServerInfo(await probeLocalServer(url, key));
      // Embedding-only models cannot chat, so they are not offered.
      const chat = probed.models.filter((m) => m.chat !== false);
      this.post({ type: 'local_models_detected', baseUrl: url, models: chat.map((m) => m.id), info: chat });
    } catch (err) {
      const off = await lmStudioOffAt(url).catch(() => false);
      this.post({ type: 'local_models_detected', baseUrl: url, models: [], errorCode: off ? 'lmstudio_off' : 'unreachable', error: err instanceof Error ? err.message : undefined });
    }
  }

  private async testLocalModel(baseUrl: string, modelId: string): Promise<void> {
    const url = normaliseBaseUrl(baseUrl ?? '');
    const apiKey = (await this.secrets.get(localServerKeySecret(url))) || undefined;
    const result = await testLocalModel({ baseUrl: url, apiKey, modelId });
    this.post({ type: 'local_model_tested', baseUrl: url, modelId, result });
  }

  // ─── Conversations (History) ────────────────────────────────────────────────

  private async loadConversations(): Promise<void> {
    // Local only — conversations are written to ~/.ava/ on every turn.
    const conversations = this.viewProvider
      ? await this.viewProvider.listLocalConversations()
      : [];
    // listLocalConversations returns unknown[] because the type lives in
    // core and the dashboard ConversationEntry shape is webview-local;
    // they're structurally compatible (id/title/updatedAt/pinned), so a
    // narrow cast at this single boundary keeps the rest of the
    // pipeline type-clean without leaking the dashboard type into core.
    this.post({ type: 'conversations_loaded', conversations: conversations as ConversationEntry[] });
  }

  /** Load a saved conversation into the chat panel.
   *  Called when the operator clicks a row in History → Conversations.
   *  Reuses AvaViewProvider's existing chat-side handler so the message
   *  thread restores exactly as it does from the chat-panel sidebar.
   *  Mirrors the IDE flow at DashboardPages.tsx:6002 (which uses a
   *  localStorage signal — not portable across VS Code webview origins,
   *  hence the host-mediated route here). */
  private async loadConversationIntoChat(id: string): Promise<void> {
    if (!this.viewProvider) return;
    // handleChatMessage's remap switch keys on 'load_chat_conversation' — NOT
    // 'load_conversation' (that's the already-mapped internal type). Sending
    // the internal type here hit the switch's `default: return` and was
    // silently dropped, so clicking a row in History → Conversations did
    // nothing. Use the dashboard-facing type so it maps + loads.
    await this.viewProvider.handleChatMessage({ type: 'load_chat_conversation', conversationId: id });
  }

  private async deleteConversation(id: string): Promise<void> {
    // Local-only delete — the row the user clicks is a local file
    // (`~/.ava/<id>.json`); unlink and signal the UI.
    if (!this.viewProvider) {
      this.post({ type: 'error', message: 'Failed to delete conversation.' });
      return;
    }
    try {
      const rooms = await this.viewProvider.deleteLocalConversation(id);
      this.post({ type: 'conversation_deleted', id, rooms });
    } catch {
      this.post({ type: 'error', message: 'Failed to delete conversation.' });
    }
  }

  // ─── User Data Directory ────────────────────────────────────────────────────
  //
  // All DashboardPanel data reads/writes go through getUserDataDir(). Since
  // accounts went (1 Nov 2026) it is always ~/.ava — account-era folders are
  // merged into it once at startup by the chat host (core mergeAccountFolders).

  /**
   * Measure what a factory reset would remove, so the dialog can say what it
   * costs BEFORE it costs it. Sizes come back per-category; an enormous tree
   * (projects was 19GB on the author's machine) reports `approximate` rather
   * than holding the dialog open while it finishes counting.
   */
  private async handleFactoryResetScan(): Promise<void> {
    try {
      const sizes = await scanCategories(AVA_HOME, this.getUserDataDir());
      this.post({
        type: 'factory_reset_scanned',
        sizes,
        categories: resetCategories().map(c => ({
          id: c.id,
          severity: c.severity,
          defaultSelected: c.defaultSelected,
        })),
      } as any);
    } catch (e) {
      this.post({
        type: 'factory_reset_scanned',
        sizes: [],
        categories: [],
        error: e instanceof Error ? e.message : String(e),
      } as any);
    }
  }

  /**
   * Do it.
   *
   * The engine refuses anything outside ~/.ava, so this method's whole job is
   * to hand it the host's capabilities and then tell the user the truth about
   * what happened.
   * A window reload follows a successful reset that cleared settings, because
   * onboarding and the consent screen are what make day one look like day one.
   */
  private async handleFactoryResetExecute(categories: string[]): Promise<void> {
    const host: ResetHost = {
      deleteSecret: async (key) => { await this.secrets.delete(key); },
      clearStateKey: async (key) => { await this.context.globalState.update(key, undefined); },
      log: (m) => this.log(m),
    };

    let report: ResetReport;
    try {
      report = await executeReset(categories, host, AVA_HOME, this.getUserDataDir());
    } catch (e) {
      this.post({
        type: 'factory_reset_done',
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      } as any);
      return;
    }

    // Drop every cached handle that points at data which no longer exists,
    // or the panel keeps serving the deleted account's content from memory —
    // the same stale-handle trap disconnect_account already guards against.
    this.stopTaskWatch?.();
    this.stopTaskWatch = undefined;
    this.taskManager = undefined;
    this.journalManager = undefined;

    this.post({
      type: 'factory_reset_done',
      ok: report.failed.length === 0,
      removed: report.removed.length,
      failed: report.failed,
      bytesFreed: report.bytesFreed,
      secretsCleared: report.secretsCleared,
      stateKeysCleared: report.stateKeysCleared,
    } as any);

    if (categories.includes('settings')) {
      // Give the webview a moment to render the report before the reload
      // takes the window away from under it.
      setTimeout(() => {
        void vscode.commands.executeCommand('workbench.action.reloadWindow');
      }, 2500);
    }
  }

  private getUserDataDir(): string {
    return AVA_HOME;
  }

  /** Load the account-scoped LOCAL creative gallery (~/.ava/users/<id>/creative)
   *  and post it to the Assets tab. Local-first — no cloud fetch. Binaries are
   *  served to the webview via asWebviewUri (AVA_HOME is in localResourceRoots). */
  /** Folders and zips a download wrote this session — the only paths its "Show" may reveal. */
  private readonly exportedPaths = new Set<string>();

  /** Every folder, after any change; a refused change carries its reason. */
  private async postFolders(res?: { ok: boolean; error?: string }): Promise<void> {
    try {
      const folders = await readFolders();
      const missing = Object.fromEntries(folders.map((f) => [f.id, missingFiles(f)]).filter(([, m]) => (m as string[]).length));
      const plans = await planStatuses(folders).catch(() => ({}));
      this.post({ type: 'library_folders', folders, missing, plans, ...(res && !res.ok ? { error: res.error } : {}) } as never);
    } catch (err) {
      this.post({ type: 'library_folders', folders: [], missing: {}, error: err instanceof Error ? err.message : String(err) } as never);
    }
  }

  private async loadLocalCreative(): Promise<void> {
    try {
      await refreshLibraryClips().catch((err) => console.warn('[library] animations could not be read:', err));
      const items = await readLocalCreativeSized(this.getUserDataDir());
      const finals = new Map(await Promise.all(items.filter((it) => it.kind === 'gimp').map(async (it) => [it.id, await readImageFinals(it.id.replace(/^gimp_/, ''))] as const)));
      const assets = items.map((it) => {
        const uri = this.panel.webview.asWebviewUri(vscode.Uri.file(it.absolutePath)).toString();
        const base = {
          id: it.id,
          asset_type: it.kind,
          design_type: it.designType,
          size_bytes: it.bytes,
          title: it.title || 'Untitled',
          prompt: it.prompt || '',
          url: uri,
          thumbnail_url: it.kind === 'image' ? uri : undefined,
          created_at: it.createdAt,
          origin: it.origin,
        };
        if (it.kind === 'gimp') {
          const stamp = encodeURIComponent(it.updatedAt || it.createdAt);
          const sheet = `${uri}?v=${stamp}`;
          return {
            ...base, url: sheet, thumbnail_url: sheet,
            model: { files: it.files, gimp_version: it.gimpVersion, image_count: it.imageCount, updated_at: it.updatedAt, finals: finals.get(it.id) },
          };
        }
        if (it.kind === 'animation') {
          // One clip of a character's model: its moving picture, and the model
          // itself to turn while it plays. Both are rewritten in place, so the
          // stamp makes each save a new URL.
          const v = encodeURIComponent(it.updatedAt || it.createdAt);
          const glbPath = it.glb ? path.join(this.getUserDataDir(), 'creative', it.glb) : undefined;
          // The model's picture: named on the card, or (cards made before 17 Dec) beside its .glb.
          const posterRel = it.poster ?? (it.glb ? path.posix.join(path.posix.dirname(it.glb), 'preview.png') : undefined);
          const posterPath = posterRel ? path.join(this.getUserDataDir(), 'creative', posterRel) : undefined;
          const posterUrl = posterPath && existsSync(posterPath) ? `${this.panel.webview.asWebviewUri(vscode.Uri.file(posterPath)).toString()}?v=${v}` : undefined;
          // The card shows a still from the clip. Cards made before 17 Dec had a
          // moving picture VS Code cannot play: they show the model's picture
          // until the next save makes the still.
          return {
            ...base,
            url: `${uri}?v=${v}`,
            thumbnail_url: it.hasMovie ? posterUrl : `${uri}?v=${v}`,
            model: {
              glb_url: glbPath && existsSync(glbPath) ? `${this.panel.webview.asWebviewUri(vscode.Uri.file(glbPath)).toString()}?v=${v}` : undefined,
              clip: it.clip, seconds: it.seconds, loop: it.loop, skeleton: it.skeleton, travel_m: it.travelM, came_from: it.cameFrom,
              fbx: it.fbx, of: it.of, of_title: it.ofTitle, has_movie: false, updated_at: it.updatedAt,
              poster_url: posterUrl,
            },
          };
        }
        if (it.kind !== 'model') return base;
        // A model they uploaded without Blender here has no picture: no thumbnail,
        // so the card shows its kind rather than a broken image.
        if (it.hasPreview === false) {
          return { ...base, thumbnail_url: undefined, model: { files: it.files, clips: it.clips, updated_at: it.updatedAt } };
        }
        // Every rebuild rewrites preview.png and the .glb at the SAME path, so
        // the webview would keep showing the cached first build. The version
        // stamp makes each build a new URL.
        const v = encodeURIComponent(it.updatedAt || it.createdAt);
        const preview = `${uri}?v=${v}`;
        const glbPath = it.glb ? path.join(this.getUserDataDir(), 'creative', it.glb) : undefined;
        return {
          ...base,
          url: preview,
          thumbnail_url: preview,
          model: {
            glb_url: glbPath ? `${this.panel.webview.asWebviewUri(vscode.Uri.file(glbPath)).toString()}?v=${v}` : undefined,
            files: it.files,
            triangles: it.triangles,
            size_m: it.sizeM,
            clips: it.clips,
            clip_cards: it.clipCards,
            blender_version: it.blenderVersion,
            updated_at: it.updatedAt,
          },
        };
      });
      this.post({ type: 'local_creative_loaded', assets: assets as never });
    } catch {
      this.post({ type: 'local_creative_loaded', assets: [] });
    }
  }

  private async postGimpStatus(error?: string): Promise<void> {
    const { install, configured, note } = await gimpStatus();
    this.post({
      type: 'gimp_status',
      path: install?.path ?? null,
      version: install?.version ?? null,
      source: install?.source ?? null,
      configured,
      ...(error || note ? { error: (error || note)! } : {}),
    });
  }

  /** The GIMP (Headless) room's work: every folder, with its brief and, once
   *  made, its preview. Same shape as the 3D room, so the card is shared. */
  private async loadImageWork(): Promise<void> {
    try {
      const [work, items] = await Promise.all([listImageWork(), readLocalCreative(this.getUserDataDir())]);
      const uri = (p: string, v: string) => `${this.panel.webview.asWebviewUri(vscode.Uri.file(p)).toString()}?v=${encodeURIComponent(v)}`;
      this.post({
        type: 'image_work_listed',
        models: work.map((w) => {
          const entry = items.find((i) => i.id === `gimp_${w.slug}`);
          // Going back rewrites preview.png at the same path, so the step counts.
          const v = `${entry?.updatedAt || w.updatedAt}.${w.history.at(-1)?.number ?? 0}`;
          return {
            slug: w.slug,
            name: entry?.title || w.name,
            built: w.built,
            updated_at: w.updatedAt,
            creative_id: entry?.id,
            versions: w.versions.map((name) => ({ name, url: uri(path.join(AVA_HOME, 'creative', 'gimp', w.slug, `${name}.png`), v) })),
            main: w.main,
            history: w.history.map((s) => ({
              number: s.number, label: s.label,
              url: s.preview ? uri(path.join(AVA_HOME, 'creative', 'gimp', w.slug, s.preview), s.at) : undefined,
            })),
            preview_url: entry && existsSync(entry.absolutePath) ? uri(entry.absolutePath, v) : undefined,
            image_count: entry?.imageCount,
            references: w.references,
            // Pictures Ava found: credited, for looking (brief plan, GIMP G2).
            found: w.found.map((p) => ({ ...p, url: uri(path.join(AVA_HOME, 'creative', 'gimp', w.slug, 'references', 'found', p.file), p.at) })),
            finals: w.finals.map((file) => ({ file, url: uri(path.join(AVA_HOME, 'creative', 'gimp', w.slug, file), v) })),
            options: w.options ? {
              question: w.options.question,
              items: w.options.options.map((o) => ({
                label: o.label, note: o.note,
                url: uri(path.join(AVA_HOME, 'creative', 'gimp', w.slug, o.file), w.options!.proposedAt),
              })),
            } : null,
            brief: w.brief ? {
              status: w.brief.status,
              edited_by_person: w.brief.editedByPerson,
              reasoning: w.brief.reasoning,
              fields: IMAGE_BRIEF_FIELDS.map(([key, label]) => ({ key, label, value: String(w.brief![key] ?? '') })),
            } : null,
          };
        }),
      });
    } catch (err) {
      this.log(`[Creative] Could not list GIMP work: ${err instanceof Error ? err.message : String(err)}`);
      this.post({ type: 'image_work_listed', models: [] });
    }
  }

  /** The saved local models, so model profiles can set them too (plan 2026-12-08-local-models, part 5). */
  private async localModelDefs(): Promise<ModelDefinition[]> {
    const servers = await loadLocalServers(this.secrets);
    const seen = new Set<string>();
    return servers.flatMap((s) => localModelDefinitions(s.baseUrl, s.models, s.label)).filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));
  }

  /** Every model a fleet seat could take: the catalogue by the keys you hold, and your local models. */
  private async fleetSeatModels() {
    const keys = await this.getProviderKeyStatus();
    return fleetSeatModels(Object.keys(keys).filter((k) => keys[k]), await this.localModelDefs().catch(() => []));
  }

  private async postFleets(error?: string, createdId?: string): Promise<void> {
    const activeModel = vscode.workspace.getConfiguration('ava-supernova').get<string>('activeModel') || null;
    try {
      this.post({ type: 'fleets_state', ...fleetsState(await this.fleetSeatModels()), activeModel, ...(createdId ? { createdId } : {}), ...(error ? { error } : {}) });
    } catch (err) {
      this.post({ type: 'fleets_state', fleets: [], models: [], templates: { auto: { seats: { coordinator: null, builder: null, vision: null, quick: null }, overrides: {} }, supernova: { seats: { coordinator: null, builder: null, vision: null, quick: null }, overrides: {} }, aurora: { seats: { coordinator: null, builder: null, vision: null, quick: null }, overrides: {} } }, suggestion: null, retired: {}, activeModel,
        error: `Your fleets could not be read (${err instanceof Error ? err.message : String(err)}). Nothing was changed.` });
    }
  }

  private async postModelProfiles(error?: string): Promise<void> {
    const local = await this.localModelDefs().catch(() => []);
    try {
      const { activeId, profiles } = await listModelProfiles();
      this.post({
        type: 'model_profiles',
        activeId,
        profiles: profiles.map(p => ({ id: p.id, name: p.name, models: p.models, fleets: p.fleets, updatedAt: p.updatedAt })),
        models: profileModelRows(local),
        fleets: profileFleetRows(readCustomFleets()),
        thinkingFloor: THINKING_FLOOR,
        ...(error ? { error } : {}),
      });
    } catch (err) {
      // A damaged file: say so, never overwrite it.
      this.post({ type: 'model_profiles', activeId: null, profiles: [], models: profileModelRows(local), fleets: profileFleetRows(readCustomFleets()), thinkingFloor: THINKING_FLOOR,
        error: `Your model profiles file could not be read (${err instanceof Error ? err.message : String(err)}). Nothing was changed.` });
    }
  }

  private async postBrandKits(): Promise<void> {
    try {
      const shown = await brandKitsForApps(DashboardPanel.projectRoot);
      const webview = this.panel.webview;
      this.post({
        type: 'brand_kits',
        ...shown,
        kits: shown.kits.map((k) => ({
          ...k,
          fileMap: Object.fromEntries(Object.entries(k.fileMap ?? {}).map(([file, full]) => [file, webview.asWebviewUri(vscode.Uri.file(full)).toString()])),
        })),
      });
    } catch (err) {
      this.log(`[Creative] Could not read the brand kits: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async postBlenderLiveStatus(busy = false): Promise<void> {
    const s = BlenderLive.current().lastStatus;
    this.post({ type: 'blender_live_status', wanted: await blenderLiveWanted(), state: s.state, message: s.message, blenderVersion: s.blenderVersion ?? null, addonBehind: s.addonBehind ?? null, ...(busy ? { busy: true } : {}) });
  }

  private async postBlenderStatus(error?: string): Promise<void> {
    const { install, configured } = await blenderStatus();
    this.post({
      type: 'blender_status',
      path: install?.path ?? null,
      version: install?.version ?? null,
      source: install?.source ?? null,
      configured,
      ...(error ? { error } : {}),
    });
  }

  /** Going back or picking didn't happen: say why, in the room. */
  private modelNotReplaced(slug: string, err: unknown): void {
    if (err instanceof UnsavedInBlenderError) { this.post({ type: 'model_unsaved_in_blender', slug }); return; }
    vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
  }

  /** The Blender (Headless) room's models: every model folder, with its brief
   *  (proposed or agreed) and, once built, its preview and .glb. */
  private async loadModels(): Promise<void> {
    try {
      const [models, items] = await Promise.all([listModels(), readLocalCreative(this.getUserDataDir())]);
      const uri = (p: string, v: string) => `${this.panel.webview.asWebviewUri(vscode.Uri.file(p)).toString()}?v=${encodeURIComponent(v)}`;
      this.post({
        type: 'models_listed',
        models: models.map((m) => {
          const entry = items.find((i) => i.id === `model_${m.slug}`);
          // Going back rewrites the model at the same paths, so the step counts.
          const v = `${entry?.updatedAt || m.updatedAt}.${m.history.at(-1)?.number ?? 0}`;
          return {
            slug: m.slug,
            name: entry?.title || m.name,
            built: m.built,
            updated_at: m.updatedAt,
            creative_id: entry?.id,
            preview_url: entry && existsSync(entry.absolutePath) ? uri(entry.absolutePath, v) : undefined,
            glb_url: entry?.glb ? uri(path.join(this.getUserDataDir(), 'creative', entry.glb), v) : undefined,
            triangles: entry?.triangles,
            size_m: entry?.sizeM,
            // Every saved step, with its picture: the same strip as the GIMP room.
            history: m.history.map((s) => ({
              number: s.number, label: s.label,
              url: s.preview ? uri(path.join(AVA_HOME, 'creative', 'blender', m.slug, s.preview), s.at) : undefined,
            })),
            brief: m.brief ? {
              status: m.brief.status,
              edited_by_person: m.brief.editedByPerson,
              reasoning: m.brief.reasoning,
              kind: m.brief.kind,
              picture_from: m.brief.pictureFrom,
              stand_in_for: m.brief.standInFor,
              mannequin: m.brief.mannequin,
              fields: briefFieldsFor(m.brief).map(([key, label]) => ({ key, label, value: m.brief![key] ?? '' })),
            } : null,
            references: m.references,
            // Pictures Ava found: credited, for looking (brief plan, Phase 2).
            // A character's animations, each with its own brief (brief plan, Phase 3).
            clips: m.clips.map((c) => ({
              clip: c.clip, status: c.status, edited_by_person: !!c.editedByPerson, picture_from: c.pictureFrom, made: !!c.madeAt, made_on: c.madeOn, reasoning: c.reasoning,
              fields: clipCardFields(c),   // its beats too, edited as lines (brief plan, Phase 4)
            })),
            found: m.found.map((p) => ({ ...p, url: uri(path.join(AVA_HOME, 'creative', 'blender', m.slug, 'references', 'found', p.file), p.at) })),
            options: m.options ? {
              set: m.options.set, question: m.options.question, picked: m.options.picked,
              items: m.options.options.map((o) => ({
                label: o.label, note: o.note, triangles: o.triangles,
                url: uri(path.join(AVA_HOME, 'creative', 'blender', m.slug, o.preview), m.options!.set),
                glb_url: uri(path.join(AVA_HOME, 'creative', 'blender', m.slug, o.glb), m.options!.set),
              })),
            } : null,
          };
        }),
      });
    } catch (err) {
      this.log(`[Creative] Could not list models: ${err instanceof Error ? err.message : String(err)}`);
      this.post({ type: 'models_listed', models: [] });
    }
  }

  // ─── Tasks ─────────────────────────────────────────────────────────────────

  private getSessionTasks(): Array<{ id: string; title: string; status: 'pending' | 'in_progress' | 'completed' }> {
    try {
      const mgr = this.getTaskManager();
      return mgr.getSessionTasks().map(t => ({
        id: t.id,
        title: t.title,
        status: t.status === 'done' ? 'completed' as const : t.status === 'in-progress' ? 'in_progress' as const : 'pending' as const,
      }));
    } catch {
      return [];
    }
  }

  private getTaskManager(): TaskManager {
    if (!this.taskManager) {
      const scopedRoot = this.getUserDataDir();
      migrateGlobalTasksToSubfolder(scopedRoot);
      const projectRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
      this.taskManager = new TaskManager({ globalDir: path.join(scopedRoot, 'tasks'), projectRoot });
      // The Tasks page refreshes whenever the task files change on disk —
      // Ava adding one in the chat, the sidebar, the IDE (30 Nov 2026). It
      // used to show what it loaded until the page was reopened.
      this.stopTaskWatch?.();
      this.stopTaskWatch = this.taskManager.watch(() => { void this.loadTasks(); });
    }
    return this.taskManager;
  }

  private coreToDisplayTask(entry: CoreTaskEntry): DashboardTaskEntry {
    return {
      id: entry.id,
      title: entry.title,
      description: entry.description,
      priority: entry.priority,
      status: entry.status,
      due_date: entry.dueDate,
      due_time: entry.dueTime,
      reminder_lead: entry.reminderLead,
      category: entry.category,
      source: entry.source,
      project: entry.project,
      ...(entry.projectId ? { projectId: entry.projectId } : {}),
      recurrence: entry.recurrence,
      subtasks: entry.subtasks,
      created_at: entry.createdAt,
      updated_at: entry.updatedAt,
      completed_at: entry.completedAt,
    };
  }

  private async loadTasks(): Promise<void> {
    try {
      const mgr = this.getTaskManager();
      const tasks = await mgr.listTasks({ includeArchived: true });
      this.post({ type: 'tasks_loaded', tasks: tasks.map(t => this.coreToDisplayTask(t)), projectName: this.openProjectName() });
    } catch {
      this.post({ type: 'tasks_loaded', tasks: [], projectName: this.openProjectName() });
    }
  }

  /** The open workspace folder's name, for the Tasks page's Project / Personal switch. */
  private openProjectName(): string | null {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    return root ? path.basename(root) : null;
  }

  private async loadTaskDates(): Promise<void> {
    try {
      const mgr = this.getTaskManager();
      const tasks = await mgr.listTasks();
      const dates = tasks
        .filter(t => t.dueDate && t.status !== 'done' && t.status !== 'archived')
        .map(t => t.dueDate!.slice(0, 10));
      this.post({ type: 'task_dates_loaded', dates });
    } catch {
      this.post({ type: 'task_dates_loaded', dates: [] });
    }
  }

  /** Enforce single-active in a curriculums array: if more than one is 'active',
   *  keep the most-recently-updated and pause the rest. Returns true if it changed
   *  anything (so the caller can persist). */
  private healSingleActive(curriculums: Array<{ id: string; status: string; updated_at?: string }>): boolean {
    const actives = curriculums.filter((c) => c.status === 'active');
    if (actives.length <= 1) return false;
    const keep = actives.slice().sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''))[0];
    for (const c of actives) if (c.id !== keep.id) c.status = 'paused';
    return true;
  }

  private async loadLearning(): Promise<void> {
    try {
      const fs = await import('node:fs/promises');
      const learningPath = path.join(this.getUserDataDir(), 'learning.json');
      const raw = await fs.readFile(learningPath, 'utf-8');
      const store = JSON.parse(raw);
      const curriculums = Array.isArray(store.curriculums) ? store.curriculums : [];
      // Self-heal legacy stores that ended up with multiple actives.
      if (this.healSingleActive(curriculums)) {
        try { await fs.writeFile(learningPath, JSON.stringify(store, null, 2), 'utf-8'); } catch { /* best-effort */ }
      }
      this.post({ type: 'learning_loaded', curriculums });
    } catch {
      this.post({ type: 'learning_loaded', curriculums: [] });
    }
  }

  /** Read the LearningStore, derive the earned progression, merge with the
   *  editable learner.json, and post the combined Progression payload. */
  private async loadLearningProfile(): Promise<void> {
    const dir = this.getUserDataDir();
    let progression;
    try {
      const fs = await import('node:fs/promises');
      const raw = await fs.readFile(path.join(dir, 'learning.json'), 'utf-8');
      const store = JSON.parse(raw) as LearningStore;
      if (!store.streaks) store.streaks = { current: 0, longest: 0, lastActiveDate: null };
      if (!Array.isArray(store.curriculums)) store.curriculums = [];
      progression = deriveProgression(store);
    } catch {
      // No learning yet — derive from an empty store so the page renders cleanly.
      progression = deriveProgression({ curriculums: [], streaks: { current: 0, longest: 0, lastActiveDate: null } });
    }
    const profile = readLearnerProfile(dir);
    this.post({ type: 'learning_profile_loaded', payload: { profile, progression } });
  }

  /** Persist the editable learner.json, then re-derive + re-post so the page
   *  reflects edits (and any self→earned graduation) immediately. */
  private async saveLearningProfile(profile: import('./dashboard-message-types.js').LearnerProfile): Promise<void> {
    try {
      await writeLearnerProfile(this.getUserDataDir(), profile);
    } catch {
      this.post({ type: 'error', message: 'Failed to save your profile.' });
    }
    await this.loadLearningProfile();
  }

  /** Read the LearningStore from disk with safe defaults. */
  private async readLearningStore(): Promise<LearningStore> {
    try {
      const fs = await import('node:fs/promises');
      const raw = await fs.readFile(path.join(this.getUserDataDir(), 'learning.json'), 'utf-8');
      const store = JSON.parse(raw) as LearningStore;
      if (!store.streaks) store.streaks = { current: 0, longest: 0, lastActiveDate: null };
      if (!Array.isArray(store.curriculums)) store.curriculums = [];
      return store;
    } catch {
      return { curriculums: [], streaks: { current: 0, longest: 0, lastActiveDate: null } };
    }
  }

  /** Render a certificate or CV to a branded PDF, save it under the local
   *  progression/ folder, and open it. Mirrors the Creative Studio save path. */
  private async exportProgression(kind: 'certificate' | 'cv', certId?: string): Promise<void> {
    try {
      const dir0 = this.getUserDataDir();
      const prog = deriveProgression(await this.readLearningStore());
      const profile = readLearnerProfile(dir0);
      const name = profile.identity.display_name || 'Learner';

      let markdown: string;
      let outDir: string;
      let fileName: string;
      if (kind === 'certificate') {
        const cert = prog.certificates.find((c) => c.id === certId);
        if (!cert) { this.post({ type: 'progression_export_done', kind, ok: false }); return; }
        markdown = buildCertificateMarkdown(cert, name);
        outDir = path.join(dir0, 'progression', 'certificates');
        fileName = `certificate_${cert.subject.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}_${cert.hash}.pdf`;
      } else {
        const earnedNames = new Set(prog.skills.map((s) => s.name.toLowerCase()));
        markdown = buildCvMarkdown({
          name,
          headline: profile.identity.headline,
          bio: profile.identity.bio,
          progression: prog,
          selfSkills: profile.self.skills.filter((s) => !earnedNames.has(s.trim().toLowerCase())),
          selfAchievements: profile.self.achievements.map((a) => a.title),
        });
        outDir = path.join(dir0, 'progression', 'cv');
        fileName = 'learning_cv.pdf';
      }

      const pdf = await renderProgressionPdf(markdown);
      const fs = await import('node:fs/promises');
      await fs.mkdir(outDir, { recursive: true });
      const file = path.join(outDir, fileName);
      await fs.writeFile(file, pdf);
      await vscode.env.openExternal(vscode.Uri.file(file));
      this.post({ type: 'progression_export_done', kind, ok: true, path: file });
    } catch {
      this.post({ type: 'progression_export_done', kind, ok: false });
    }
  }

  private async deleteCurriculum(id: string): Promise<void> {
    try {
      const fs = await import('node:fs/promises');
      const learningPath = path.join(this.getUserDataDir(), 'learning.json');
      const raw = await fs.readFile(learningPath, 'utf-8');
      const store = JSON.parse(raw);
      if (Array.isArray(store.curriculums)) {
        store.curriculums = store.curriculums.filter((c: { id: string }) => c.id !== id);
        await fs.writeFile(learningPath, JSON.stringify(store, null, 2), 'utf-8');
      }
      this.post({ type: 'curriculum_deleted', id });
    } catch {
      this.post({ type: 'error', message: 'Failed to delete curriculum.' });
    }
  }

  /** Make one course the single active one (others active→paused, progress kept).
   *  Completed courses stay completed unless this IS the chosen course. Re-posts
   *  learning_loaded + the progression profile so the UI + Ava's context update. */
  private async setActiveCourse(id: string): Promise<void> {
    try {
      const fs = await import('node:fs/promises');
      const learningPath = path.join(this.getUserDataDir(), 'learning.json');
      const store = JSON.parse(await fs.readFile(learningPath, 'utf-8'));
      const curriculums = Array.isArray(store.curriculums) ? store.curriculums : [];
      const target = curriculums.find((c: { id: string }) => c.id === id);
      if (!target) return;
      for (const c of curriculums as Array<{ id: string; status: string }>) {
        // Only the one being taught is paused: a course saved for later stays saved.
        if (c.id === id) c.status = 'active';
        else if (c.status === 'active') c.status = 'paused';
      }
      await fs.writeFile(learningPath, JSON.stringify(store, null, 2), 'utf-8');
      this.post({ type: 'learning_loaded', curriculums });
    } catch {
      this.post({ type: 'error', message: 'Failed to set the active course.' });
    }
    await this.loadLearningProfile();
  }

  // ── Interactive lesson player → persist progress to the learning store ──
  // The dashboard player writes back to the same learning.json the core
  // learning tools read, so on her next turn Ava sees per-step progress + the
  // learner's last attempts and can resume them exactly where they left off.

  // One write at a time. The player sends the last step and the finished
  // lesson back to back, and two read-change-write passes over one file at
  // once lose whichever finishes first.
  private learningWrites: Promise<unknown> = Promise.resolve();
  private learningInTurn(job: () => Promise<void>): Promise<void> {
    const run = this.learningWrites.then(job, job);
    this.learningWrites = run.catch(() => {});
    return run;
  }

  private async persistStepProgress(
    curriculumId: string,
    lessonId: string,
    stepId: string,
    status: 'attempted' | 'mastered',
    lastAttempt: string | null,
    goes?: number,
  ): Promise<void> {
    try {
      const fs = await import('node:fs/promises');
      const learningPath = path.join(this.getUserDataDir(), 'learning.json');
      const store = JSON.parse(await fs.readFile(learningPath, 'utf-8'));
      const lesson = this.locateLesson(store, curriculumId, lessonId);
      if (!lesson || !recordStep(lesson, stepId, status, lastAttempt, goes)) return;
      await fs.writeFile(learningPath, JSON.stringify(store, null, 2), 'utf-8');
      // The page keeps its own copy of the course, so without this a lesson
      // closed half way opened again at the start.
      this.post({ type: 'learning_loaded', curriculums: Array.isArray(store.curriculums) ? store.curriculums : [] });
    } catch { /* best-effort — local copy is the source of truth */ }
  }

  private async completeLessonInStore(curriculumId: string, lessonId: string, score: number | null, minutes?: number): Promise<void> {
    try {
      const fs = await import('node:fs/promises');
      const learningPath = path.join(this.getUserDataDir(), 'learning.json');
      const store = JSON.parse(await fs.readFile(learningPath, 'utf-8'));
      const curr = (store.curriculums ?? []).find((c: { id: string }) => c.id === curriculumId);
      const lesson = this.locateLesson(store, curriculumId, lessonId);
      if (!curr || !lesson) return;
      finishLesson(curr, lesson, { score, minutes });
      await fs.writeFile(learningPath, JSON.stringify(store, null, 2), 'utf-8');
      this.post({ type: 'learning_loaded', curriculums: Array.isArray(store.curriculums) ? store.curriculums : [] });
    } catch { /* best-effort */ }
  }

  private async persistWarmUpAnswer(msg: { curriculumId: string; items: WarmUpItem[]; index: number; result: 'attempted' | 'mastered'; answer: string | null }): Promise<void> {
    try {
      const fs = await import('node:fs/promises');
      const learningPath = path.join(this.getUserDataDir(), 'learning.json');
      const store = JSON.parse(await fs.readFile(learningPath, 'utf-8'));
      const curr = (store.curriculums ?? []).find((c: { id: string }) => c.id === msg.curriculumId);
      if (!curr || !recordWarmUp(curr, msg.items, msg.index, msg.result, msg.answer)) return;
      await fs.writeFile(learningPath, JSON.stringify(store, null, 2), 'utf-8');
      this.post({ type: 'learning_loaded', curriculums: store.curriculums });
    } catch { /* best-effort: never block the lesson */ }
  }

  /** Locate a lesson within the parsed (untyped) learning store JSON. */
  private locateLesson(
    store: { curriculums?: Array<{ id: string; modules?: Array<{ lessons?: Array<{ id: string }> }> }> },
    curriculumId: string,
    lessonId: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): any {
    const curr = (store.curriculums ?? []).find((c) => c.id === curriculumId);
    for (const mod of curr?.modules ?? []) {
      const lesson = (mod.lessons ?? []).find((l) => l.id === lessonId);
      if (lesson) return lesson;
    }
    return null;
  }

  private async createTask(msg: { title: string; description?: string; priority?: string; category?: string; due_date?: string; due_time?: string; reminder_lead?: number; subtasks?: string[]; recurrence?: string; scope?: 'project' | 'personal' }): Promise<void> {
    try {
      const mgr = this.getTaskManager();
      const entry = await mgr.addTask({
        title: msg.title,
        description: msg.description,
        priority: (msg.priority as CoreTaskEntry['priority']) ?? 'medium',
        category: (msg.category as CoreTaskEntry['category']) ?? 'personal',
        dueDate: msg.due_date,
        // Time, reminder and steps (30 Nov 2026): the form had none of them,
        // though the sidebar and Ava could set all three.
        dueTime: msg.due_date && msg.due_time ? msg.due_time : undefined,
        reminderLead: msg.due_date && [0, 10, 30, 60, 1440].includes(msg.reminder_lead ?? -1) ? msg.reminder_lead as CoreTaskEntry['reminderLead'] : undefined,
        subtasks: (msg.subtasks ?? []).map(s => s.trim()).filter(Boolean).map(title => ({ id: crypto.randomUUID(), title, done: false })),
        recurrence: (msg.recurrence as CoreTaskEntry['recurrence']) ?? 'none',
        // The list the page is showing (30 Nov 2026): the open project's when
        // he has Project selected, otherwise his personal list. With no
        // project open TaskManager puts it on the personal list itself, so
        // the old "Task not found" orphan cannot happen.
        scope: msg.scope === 'project' ? 'project' : 'global',
      });
      this.post({ type: 'task_upserted', task: this.coreToDisplayTask(entry) });
    } catch {
      this.post({ type: 'error', message: 'Failed to create task.' });
    }
  }

  private async updateTaskEntry(msg: { id: string; title?: string; description?: string; priority?: string; status?: string; category?: string; due_date?: string; due_time?: string; reminder_lead?: number; recurrence?: string; subtasks?: { id: string; title: string; done: boolean }[] }): Promise<void> {
    try {
      const mgr = this.getTaskManager();
      const updates: Record<string, unknown> = {};
      if (msg.title !== undefined) updates.title = msg.title;
      if (msg.description !== undefined) updates.description = msg.description;
      if (msg.priority !== undefined) updates.priority = msg.priority;
      if (msg.status !== undefined) updates.status = msg.status;
      if (msg.category !== undefined) updates.category = msg.category;
      // An emptied date or reminder is CLEARED (an undefined field means "leave it").
      if (msg.due_date !== undefined) {
        if (msg.due_date) updates.dueDate = msg.due_date; else updates.clearDue = true;
      }
      if (msg.due_time !== undefined && msg.due_date !== '') {
        // '' clears the time and keeps the day (the reminder then fires at 09:00).
        updates.dueTime = msg.due_time;
      }
      if (msg.reminder_lead !== undefined) {
        if ([0, 10, 30, 60, 1440].includes(msg.reminder_lead)) updates.reminderLead = msg.reminder_lead; else updates.clearReminder = true;
      }
      if (msg.recurrence !== undefined) updates.recurrence = msg.recurrence;
      if (msg.subtasks !== undefined) updates.subtasks = msg.subtasks;

      const entry = await mgr.updateTask(msg.id, updates as Parameters<TaskManager['updateTask']>[1]);
      if (entry) {
        this.post({ type: 'task_upserted', task: this.coreToDisplayTask(entry) });
      } else {
        this.post({ type: 'error', message: 'Task not found.' });
      }
    } catch {
      this.post({ type: 'error', message: 'Failed to update task.' });
    }
  }

  private async deleteTaskEntry(id: string): Promise<void> {
    try {
      const mgr = this.getTaskManager();
      await mgr.deleteTask(id);
      // Tell the UI to drop the row whether or not it was in the store — a
      // "not found" just means it's a stale entry the list should stop showing,
      // not an error to surface.
      this.post({ type: 'task_deleted', id });
    } catch {
      this.post({ type: 'error', message: 'Failed to delete task.' });
    }
  }

  /** Wipe EVERY task — the stored ones (global + project, incl. archived and any
   *  hidden by the current filter) AND the in-memory "Ava's Progress" session
   *  tasks — then refresh both lists so nothing lingers. */
  private async clearAllTasks(): Promise<void> {
    try {
      const mgr = this.getTaskManager();
      // Hard-wipe both stores + session in one shot. The previous per-id delete
      // loop couldn't remove flushed `session-*` todos; emptying the arrays does.
      await mgr.clearAllStored();
      await this.loadTasks();
      this.post({ type: 'session_tasks_updated', tasks: this.getSessionTasks() });
    } catch {
      this.post({ type: 'error', message: 'Failed to clear tasks.' });
    }
  }

  private async completeTaskEntry(id: string): Promise<void> {
    try {
      const mgr = this.getTaskManager();
      const entry = await mgr.completeTask(id);
      if (entry) {
        this.post({ type: 'task_upserted', task: this.coreToDisplayTask(entry) });
      } else {
        this.post({ type: 'error', message: 'Task not found.' });
      }
    } catch {
      this.post({ type: 'error', message: 'Failed to complete task.' });
    }
  }

  private async archiveTaskEntry(id: string): Promise<void> {
    try {
      const mgr = this.getTaskManager();
      const entry = await mgr.archiveTask(id);
      if (entry) {
        this.post({ type: 'task_upserted', task: this.coreToDisplayTask(entry) });
      } else {
        this.post({ type: 'error', message: 'Task not found.' });
      }
    } catch {
      this.post({ type: 'error', message: 'Failed to archive task.' });
    }
  }

  private async restoreTaskEntry(id: string): Promise<void> {
    try {
      const mgr = this.getTaskManager();
      const entry = await mgr.restoreTask(id);
      if (entry) {
        this.post({ type: 'task_upserted', task: this.coreToDisplayTask(entry) });
      } else {
        this.post({ type: 'error', message: 'Task not found.' });
      }
    } catch {
      this.post({ type: 'error', message: 'Failed to restore task.' });
    }
  }

  // ─── Journal ───────────────────────────────────────────────────────────────

  private getJournalManager(): JournalManager {
    if (!this.journalManager) {
      const globalDir = this.getUserDataDir();
      const projectRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
      this.journalManager = new JournalManager({ globalDir, projectRoot });
    }
    return this.journalManager;
  }

  private journalEntryToDisplay(e: JournalEntry): DashboardJournalEntry {
    return {
      id: e.id,
      author: e.author,
      kind: e.kind,
      title: e.title,
      content: e.content,
      mood: e.mood,
      tags: e.tags,
      created_at: e.createdAt,
      updated_at: e.updatedAt,
    };
  }

  private coreToDisplayDay(day: JournalDay): DashboardJournalDay {
    return { date: day.date, entries: day.entries.map((e) => this.journalEntryToDisplay(e)) };
  }

  private async loadJournalDay(date: string): Promise<void> {
    try {
      const mgr = this.getJournalManager();
      // The dashboard is a READER of entries the agent's separate manager
      // writes — always drop the cached day so we read the latest from disk.
      mgr.invalidateCache(date);
      const day = await mgr.getDay(date);
      this.post({ type: 'journal_day_loaded', day: day ? this.coreToDisplayDay(day) : { date, entries: [] } });
    } catch {
      this.post({ type: 'journal_day_loaded', day: { date, entries: [] } });
    }
  }

  private async loadJournalMonth(year: number, month: number): Promise<void> {
    try {
      const mgr = this.getJournalManager();
      mgr.invalidateCache();
      const entries = await mgr.getMonth(year, month);
      this.post({
        type: 'journal_month_loaded',
        year,
        month,
        entries: entries.map((e) => ({ ...this.journalEntryToDisplay(e), date: e.date })),
      });
    } catch {
      this.post({ type: 'journal_month_loaded', year, month, entries: [] });
    }
  }

  private async loadJournalYear(year: number): Promise<void> {
    try {
      const mgr = this.getJournalManager();
      mgr.invalidateCache();
      const summaries = await mgr.getDaySummaries(`${year}-01-01`, `${year}-12-31`);
      this.post({
        type: 'journal_year_summaries',
        year,
        summaries: summaries.map((s) => ({
          date: s.date,
          count: s.count,
          authors: s.authors,
          dominant_mood: s.dominantMood,
          avg_mood: s.avgMood,
          has_user_entry: s.authors.user,
          has_ava_entry: s.authors.ava,
          mood: s.dominantMood,
        })),
      });
    } catch {
      this.post({ type: 'journal_year_summaries', year, summaries: [] });
    }
  }

  private async loadJournalSummaries(from: string, to: string): Promise<void> {
    try {
      const mgr = this.getJournalManager();
      // Reader — clear cache so calendar dots reflect the agent's latest writes.
      mgr.invalidateCache();
      const summaries = await mgr.getDaySummaries(from, to);
      this.post({
        type: 'journal_summaries_loaded',
        summaries: summaries.map((s) => ({
          date: s.date,
          count: s.count,
          authors: s.authors,
          dominant_mood: s.dominantMood,
          avg_mood: s.avgMood,
          // Legacy fields for the mini-calendar.
          has_user_entry: s.authors.user,
          has_ava_entry: s.authors.ava,
          mood: s.dominantMood,
        })),
      });
    } catch {
      this.post({ type: 'journal_summaries_loaded', summaries: [] });
    }
  }

  private async loadJournalKinds(): Promise<void> {
    try {
      const kinds = await this.getJournalManager().listKinds();
      this.post({ type: 'journal_kinds_loaded', kinds });
    } catch {
      this.post({ type: 'journal_kinds_loaded', kinds: [] });
    }
  }

  private async addJournalEntry(msg: { date: string; author: 'user' | 'ava'; kind: string; content: string; title?: string; mood?: number; tags?: string[] }): Promise<void> {
    try {
      await this.getJournalManager().addEntry(msg.date, {
        author: msg.author,
        kind: msg.kind,
        content: msg.content,
        title: msg.title,
        mood: msg.mood as 1 | 2 | 3 | 4 | 5 | undefined,
        tags: msg.tags,
      });
      this.post({ type: 'journal_changed', date: msg.date });
    } catch {
      this.post({ type: 'error', message: 'Failed to add journal entry.' });
    }
  }

  private async updateJournalEntry(msg: { date: string; id: string; kind?: string; title?: string; content?: string; mood?: number | null; tags?: string[] }): Promise<void> {
    try {
      await this.getJournalManager().updateEntry(msg.date, msg.id, {
        kind: msg.kind,
        title: msg.title,
        content: msg.content,
        mood: msg.mood as 1 | 2 | 3 | 4 | 5 | null | undefined,
        tags: msg.tags,
      });
      this.post({ type: 'journal_changed', date: msg.date });
    } catch {
      this.post({ type: 'error', message: 'Failed to update journal entry.' });
    }
  }

  private async deleteJournalEntryById(date: string, id: string): Promise<void> {
    try {
      await this.getJournalManager().deleteEntry(date, id);
      this.post({ type: 'journal_changed', date });
    } catch {
      this.post({ type: 'error', message: 'Failed to delete journal entry.' });
    }
  }

  private async searchJournal(msg: { query: string; kind?: string; author?: 'user' | 'ava'; from?: string; to?: string }): Promise<void> {
    try {
      const mgr = this.getJournalManager();
      mgr.invalidateCache();
      const hits = await mgr.search(msg.query, { kind: msg.kind, author: msg.author, from: msg.from, to: msg.to });
      this.post({
        type: 'journal_search_results',
        query: msg.query,
        hits: hits.map((h) => ({ date: h.date, entry_id: h.entryId, author: h.author, kind: h.kind, title: h.title, snippet: h.snippet })),
      });
    } catch {
      this.post({ type: 'journal_search_results', query: msg.query, hits: [] });
    }
  }

  private async mutateJournalKinds(fn: (m: JournalManager) => Promise<JournalKind[]>): Promise<void> {
    try {
      const kinds = await fn(this.getJournalManager());
      this.post({ type: 'journal_kinds_loaded', kinds });
    } catch (err) {
      this.post({ type: 'error', message: err instanceof Error ? err.message : 'Failed to update journal kinds.' });
    }
  }

  // ─── Releases ──────────────────────────────────────────────────────────────

  private async loadReleases(): Promise<void> {
    try {
      const https = await import('node:https');
      const releases = await new Promise<ReleaseNote[]>((resolve) => {
        https.get(`https://avasupernova.com/api/releases${this.localeQs()}`, (res) => {
          let raw = '';
          res.on('data', (chunk: string) => (raw += chunk));
          res.on('end', () => {
            try {
              const data = JSON.parse(raw);
              resolve(Array.isArray(data) ? (data as ReleaseNote[]) : []);
            } catch {
              resolve([]);
            }
          });
        }).on('error', () => resolve([]));
      });
      this.post({ type: 'releases_loaded', releases });
    } catch {
      this.post({ type: 'releases_loaded', releases: [] });
    }
  }

  /**
   * Locate a LibreOffice (soffice) or OpenOffice binary on disk. Returns the
   * absolute path if found, else null. Caches the result for the session so
   * we don't stat the same paths repeatedly.
   *
   * We prefer LibreOffice / OpenOffice because they're the open-source
   * office suites — aligns with the project's open-source stance instead
   * of handing documents straight to Word / Excel via the OS default.
   */
  private cachedOfficeBinary: string | null | undefined;
  private async findLibreOfficeBinary(): Promise<string | null> {
    if (this.cachedOfficeBinary !== undefined) return this.cachedOfficeBinary;

    const fs = await import('node:fs/promises');
    const candidates: string[] = [];
    if (process.platform === 'win32') {
      const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
      const pfx86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
      candidates.push(
        path.join(pf, 'LibreOffice', 'program', 'soffice.exe'),
        path.join(pfx86, 'LibreOffice', 'program', 'soffice.exe'),
        path.join(pf, 'OpenOffice 4', 'program', 'soffice.exe'),
        path.join(pfx86, 'OpenOffice 4', 'program', 'soffice.exe'),
      );
    } else if (process.platform === 'darwin') {
      candidates.push(
        '/Applications/LibreOffice.app/Contents/MacOS/soffice',
        '/Applications/OpenOffice.app/Contents/MacOS/soffice',
      );
    } else {
      candidates.push(
        '/usr/bin/soffice', '/usr/bin/libreoffice',
        '/usr/local/bin/soffice', '/usr/local/bin/libreoffice',
        '/snap/bin/libreoffice',
      );
    }

    for (const c of candidates) {
      try {
        await fs.access(c);
        this.cachedOfficeBinary = c;
        return c;
      } catch { /* not found, try next */ }
    }
    this.cachedOfficeBinary = null;
    return null;
  }

  /**
   * Resolve a webview-supplied path and refuse anything outside the workspace
   * or the home directory. Returns null rather than throwing so each caller
   * can phrase its own refusal.
   */
  private resolveInsideWorkspace(rel: string): string | null {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) return null;
    const projectRoot = folders[0].uri.fsPath;
    const fullPath = path.resolve(projectRoot, rel);
    const home = process.env.HOME || process.env.USERPROFILE || '';
    const inWorkspace = fullPath.toLowerCase().startsWith(projectRoot.toLowerCase());
    const inHome = !!home && fullPath.toLowerCase().startsWith(home.toLowerCase());
    return inWorkspace || inHome ? fullPath : null;
  }

  /**
   * Open a file in whatever is installed. One implementation, because the
   * Open button and the just-exported toast must behave identically — two
   * copies of this is exactly how the two diverge.
   *
   * LibreOffice/OpenOffice first for office formats, then the OS default
   * (which may well be Word, and that is fine — the user's machine, the
   * user's choice). Only when both fail do we suggest anything.
   */
  private async openFileExternally(fullPath: string): Promise<void> {
    const ext = path.extname(fullPath).toLowerCase();
    const officeExts = new Set(['.docx', '.doc', '.odt', '.xlsx', '.xls', '.ods', '.csv', '.pptx', '.ppt', '.odp', '.pdf']);

    if (officeExts.has(ext)) {
      const soffice = await this.findLibreOfficeBinary();
      if (soffice) {
        try {
          const cp = await import('node:child_process');
          cp.spawn(soffice, [fullPath], { detached: true, stdio: 'ignore' }).unref();
          return;
        } catch { /* fall through to the system default */ }
      }
    }

    // Ask the OS rather than enumerating what is installed: detection is three
    // platform-specific guesses that can each be wrong, and try-then-handle-
    // the-failure cannot be.
    let launched: boolean;
    try {
      launched = await vscode.env.openExternal(vscode.Uri.file(fullPath));
    } catch { launched = false; }
    if (!launched) await this.suggestOfficeSuite(ext);
  }

  /**
   * Nothing on this machine opened the file. Suggest, never install —
   * fetching and running an installer means elevation prompts, checksums and
   * mirrors, on behalf of a decision that belongs to the user.
   *
   * LibreOffice is the desktop answer. Euro-Office is deliberately NOT offered
   * as an installer: despite the name it is an integration component embedded
   * in platforms like Nextcloud rather than a desktop suite you download, so
   * pointing someone at it to open a local .odt would send them in circles.
   * Office EU is the European option that actually exists as a product, and it
   * is hosted — labelled as such rather than implied to be a local install.
   */
  private async suggestOfficeSuite(ext: string): Promise<void> {
    const choice = await vscode.window.showWarningMessage(
      `Nothing on this machine is set up to open ${ext} files.`,
      'Get LibreOffice', 'Office EU (hosted)',
    );
    if (choice === 'Get LibreOffice') {
      await vscode.env.openExternal(vscode.Uri.parse('https://www.libreoffice.org/download/download-libreoffice/'));
    } else if (choice === 'Office EU (hosted)') {
      await vscode.env.openExternal(vscode.Uri.parse('https://office.eu/'));
    }
  }

  // ─── Library (project files — images, documents, spreadsheets) ─

  private async loadLibraryFiles(): Promise<void> {
    try {
      const fs = await import('node:fs/promises');
      const workspaceFolders = vscode.workspace.workspaceFolders;
      if (!workspaceFolders || workspaceFolders.length === 0) {
        this.post({ type: 'library_loaded', images: [], projectRoot: '' });
        return;
      }

      const projectRoot = workspaceFolders[0].uri.fsPath;
      const imagesDir = path.join(projectRoot, 'images');
      const docsDir = path.join(projectRoot, 'documents');
      const creativeDir = path.join(projectRoot, '.ava', 'creative');
      const publicDir = path.join(projectRoot, 'public');
      const srcAssetsDir = path.join(projectRoot, 'src', 'assets');
      const assetsDir = path.join(projectRoot, 'assets');
      const staticDir = path.join(projectRoot, 'static');
      const mediaDir = path.join(projectRoot, 'media');

      const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp']);
      const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov']);
      const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.m4a']);
      const DOCUMENT_EXTENSIONS = new Set(['.docx', '.doc', '.pdf', '.txt', '.md', '.rtf']);
      const SPREADSHEET_EXTENSIONS = new Set(['.xlsx', '.xls', '.csv']);

      type FileType = 'image' | 'video' | 'audio' | 'document' | 'spreadsheet';

      const getFileType = (ext: string): FileType | null => {
        if (IMAGE_EXTENSIONS.has(ext)) return 'image';
        if (VIDEO_EXTENSIONS.has(ext)) return 'video';
        if (AUDIO_EXTENSIONS.has(ext)) return 'audio';
        if (DOCUMENT_EXTENSIONS.has(ext)) return 'document';
        if (SPREADSHEET_EXTENSIONS.has(ext)) return 'spreadsheet';
        return null;
      };

      const ALL_EXTENSIONS = new Set([...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS, ...DOCUMENT_EXTENSIONS, ...SPREADSHEET_EXTENSIONS]);

      const files: Array<{ path: string; name: string; folder: string; size: number; modified: string; fileType: FileType; dataUri?: string; webviewUri?: string }> = [];

      // Recursive scan
      const scan = async (dir: string) => {
        let entries;
        try {
          entries = await fs.readdir(dir, { withFileTypes: true });
        } catch {
          return; // Directory doesn't exist or not readable
        }

        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            // Skip node_modules, .git, etc. — but allow .ava for creative assets
            if ((entry.name.startsWith('.') && entry.name !== '.ava') || entry.name === 'node_modules') continue;
            await scan(fullPath);
          } else if (entry.isFile()) {
            const ext = path.extname(entry.name).toLowerCase();
            if (!ALL_EXTENSIONS.has(ext)) continue;

            const fileType = getFileType(ext);
            if (!fileType) continue;

            const stat = await fs.stat(fullPath).catch(() => null);
            if (!stat) continue;

            const relativePath = path.relative(projectRoot, fullPath).replace(/\\/g, '/');
            const relativeFolder = path.relative(projectRoot, dir).replace(/\\/g, '/');

            // asWebviewUri returns a vscode-webview-resource:// URL that
            // the webview can load directly without having to inline the
            // bytes as a data URI. Streams from disk → no size cap, no
            // base64 overhead, video works at any size. Replaces the
            // earlier "video: skip (too large for base64)" path which
            // left every locally-saved video silently broken.
            const webviewUri = this.panel.webview.asWebviewUri(vscode.Uri.file(fullPath)).toString();

            const item: typeof files[number] = {
              path: relativePath,
              name: entry.name,
              folder: relativeFolder || (dir === imagesDir ? 'images' : 'documents'),
              size: stat.size,
              modified: stat.mtime.toISOString(),
              fileType,
              webviewUri,
            };

            files.push(item);
          }
        }
      };

      // Check if primary folders exist
      const imagesDirExists = await fs.access(imagesDir).then(() => true).catch(() => false);
      const docsDirExists = await fs.access(docsDir).then(() => true).catch(() => false);
      const hasFolders = imagesDirExists || docsDirExists;

      // Scan all standard asset directories
      const scanDirs = [imagesDir, docsDir, creativeDir, publicDir, srcAssetsDir, assetsDir, staticDir, mediaDir];
      const scanned = new Set<string>();
      for (const dir of scanDirs) {
        // Avoid scanning the same directory twice (e.g. if assets/ and src/assets/ resolve to the same path)
        const resolved = path.resolve(dir);
        if (scanned.has(resolved)) continue;
        scanned.add(resolved);
        await scan(dir);
      }

      // Sort newest first
      files.sort((a, b) => new Date(b.modified).getTime() - new Date(a.modified).getTime());

      this.post({ type: 'library_loaded', images: files, projectRoot, hasFolder: hasFolders });
    } catch {
      this.post({ type: 'library_loaded', images: [], projectRoot: '' });
    }
  }

  /**
   * "Download a copy" for a freshly-generated asset. This exports the user's OWN generated
   * output — a data: URL (image bytes we already hold) or a remote provider URL
   * (video/voice clip) — to a location they pick via the native Save dialog.
   */
  private async saveAssetCopy(url: string, filename: string): Promise<void> {
    try {
      const safeName = (filename || 'download')
        .replace(/[\\/]/g, '_')
        .replace(/[^a-zA-Z0-9._ -]/g, '_')
        .slice(0, 200) || 'download';

      // Resolve the bytes: decode data: inline, else fetch the remote clip.
      let bytes: Buffer;
      if (url.startsWith('data:')) {
        bytes = Buffer.from(url.split(',')[1] ?? '', 'base64');
      } else {
        let parsed: URL;
        try { parsed = new URL(url); }
        catch { this.post({ type: 'error', message: 'Invalid URL' }); return; }
        if (!/^https?:$/.test(parsed.protocol)) {
          this.post({ type: 'error', message: 'Download blocked: unsupported URL scheme.' });
          return;
        }
        const res = await fetch(url);
        if (!res.ok) { this.post({ type: 'error', message: `Download failed: HTTP ${res.status}` }); return; }
        bytes = Buffer.from(await res.arrayBuffer());
      }

      const os = await import('node:os');
      const dest = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(path.join(os.homedir(), 'Downloads', safeName)),
        filters: { 'All Files': ['*'] },
      });
      if (!dest) return; // user cancelled

      const fs = await import('node:fs/promises');
      await fs.writeFile(dest.fsPath, bytes);
      const action = await vscode.window.showInformationMessage(`Saved: ${path.basename(dest.fsPath)}`, 'Reveal');
      if (action === 'Reveal') {
        await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(dest.fsPath));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.post({ type: 'error', message: `Download failed: ${message}` });
    }
  }

  /** The user's chosen projects folder, if they have set one. Empty means
   *  the default, which projectsHomeFrom resolves. */
  private readProjectsHomeSetting(): string | undefined {
    try {
      const cfg = vscode.workspace.getConfiguration('ava-supernova');
      return cfg.get<string>('preferences.projectsHome') || undefined;
    } catch { return undefined; }
  }

  private async deleteLibraryImage(relativePath: string): Promise<void> {
    try {
      const fs = await import('node:fs/promises');
      const workspaceFolders = vscode.workspace.workspaceFolders;
      if (!workspaceFolders) return;

      const projectRoot = workspaceFolders[0].uri.fsPath;
      const fullPath = path.resolve(projectRoot, relativePath);
      // Prevent path traversal — ensure resolved path stays within workspace
      if (!fullPath.toLowerCase().startsWith(projectRoot.toLowerCase() + path.sep) && fullPath.toLowerCase() !== projectRoot.toLowerCase()) {
        this.post({ type: 'error', message: 'Invalid path: access restricted to workspace.' });
        return;
      }
      await fs.unlink(fullPath);
      this.post({ type: 'library_image_deleted', path: relativePath });
    } catch (err) {
      this.post({ type: 'error', message: `Failed to delete image: ${err instanceof Error ? err.message : String(err)}` });
    }
  }

  private async openLibraryImage(relativePath: string): Promise<void> {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders) return;

    const projectRoot = workspaceFolders[0].uri.fsPath;
    const fullPath = path.resolve(projectRoot, relativePath);
    // Prevent path traversal — ensure resolved path stays within workspace
    if (!fullPath.toLowerCase().startsWith(projectRoot.toLowerCase() + path.sep) && fullPath.toLowerCase() !== projectRoot.toLowerCase()) {
      this.post({ type: 'error', message: 'Invalid path: access restricted to workspace.' });
      return;
    }
    const uri = vscode.Uri.file(fullPath);
    await vscode.commands.executeCommand('vscode.open', uri);
  }

  // ─── Personality ──────────────────────────────────────────────────────────

  private async handleLoadPersonality(): Promise<void> {
    try {
      // Read the account-scoped personality.json — it lives on-device.
      const personality = await loadPersonality(this.getUserDataDir());

      this.post({
        type: 'personality_loaded',
        personality: {
          name: personality.name,
          pronouns: personality.pronouns,
          tone: personality.tone,
          energy: personality.energy,
          style: personality.style,
          description: personality.description || '',
        },
      });
    } catch {
      this.post({ type: 'error', message: 'Failed to load personality.' });
    }
  }

  private async handleSavePersonality(data: Personality): Promise<void> {
    try {
      // Write the account-scoped personality.json.
      await savePersonality(this.getUserDataDir(), data);
      this.post({ type: 'personality_saved' });
    } catch {
      this.post({ type: 'error', message: 'Failed to save personality.' });
    }
  }

  private async handleResetPersonality(): Promise<void> {
    try {
      const personality = await resetPersonality(this.getUserDataDir());
      this.post({
        type: 'personality_reset',
        personality: {
          name: personality.name,
          pronouns: personality.pronouns,
          tone: personality.tone,
          energy: personality.energy,
          style: personality.style,
          description: personality.description || '',
        },
      });
    } catch {
      this.post({ type: 'error', message: 'Failed to reset personality.' });
    }
  }

  // ─── Avatar (local file in ~/.ava/) ──────────────────────────────────────────

  private async saveAvatar(dataUrl: string, _mimeType: string): Promise<void> {
    try {
      const fs = await import('node:fs/promises');
      const avaDir = path.join(os.homedir(), '.ava');
      await fs.mkdir(avaDir, { recursive: true });
      // Save data URL as-is (small file, base64 is fine for local)
      await fs.writeFile(path.join(avaDir, 'avatar.dat'), dataUrl, 'utf-8');
      this.post({ type: 'avatar_saved', dataUrl });
    } catch {
      this.post({ type: 'error', message: 'Failed to save avatar.' });
    }
  }

  private async removeAvatar(): Promise<void> {
    try {
      const fs = await import('node:fs/promises');
      await fs.unlink(path.join(os.homedir(), '.ava', 'avatar.dat')).catch(() => {});
      this.post({ type: 'avatar_removed' });
    } catch {
      this.post({ type: 'error', message: 'Failed to remove avatar.' });
    }
  }

  private async loadAvatar(): Promise<void> {
    try {
      const fs = await import('node:fs/promises');
      const dataUrl = await fs.readFile(path.join(os.homedir(), '.ava', 'avatar.dat'), 'utf-8');
      if (dataUrl.startsWith('data:image/')) {
        this.post({ type: 'avatar_loaded', dataUrl });
      }
    } catch {
      // No avatar file — silent
    }
  }

  // ─── Settings ──────────────────────────────────────────────────────────────

  private readSettings(): DashboardSettings {
    const cfg = vscode.workspace.getConfiguration('ava-supernova');
    return {
      language: cfg.get<string>('preferences.language') ?? 'auto',
      permissionMode: (cfg.get<string>('preferences.permissionMode') ?? 'strict') as DashboardSettings['permissionMode'],
      activeModel: cfg.get<string>('activeModel') ?? '',
      autoMemory: cfg.get<boolean>('preferences.autoMemory') ?? true,
      streamResponses: cfg.get<boolean>('preferences.streamResponses') ?? true,
      loopPreventionEnabled: cfg.get<boolean>('loopPrevention.enabled') ?? true,
      // Per-category permissions live in globalState (local), not config — read
      // them from the view provider so the Settings list shows the saved state.
      categoryPermissions: (this.viewProvider as any)?.getSavedCategoryPermissions?.() ?? {},
    };
  }

  private saveSettings(settings: DashboardSettings): void {
    const cfg = vscode.workspace.getConfiguration('ava-supernova');
    cfg.update('preferences.language', settings.language, vscode.ConfigurationTarget.Global);
    cfg.update('preferences.permissionMode', settings.permissionMode, vscode.ConfigurationTarget.Global);
    cfg.update('activeModel', settings.activeModel, vscode.ConfigurationTarget.Global);
    cfg.update('preferences.autoMemory', settings.autoMemory, vscode.ConfigurationTarget.Global);
    cfg.update('preferences.streamResponses', settings.streamResponses, vscode.ConfigurationTarget.Global);
    cfg.update('loopPrevention.enabled', settings.loopPreventionEnabled, vscode.ConfigurationTarget.Global);
  }

  // ─── Health profile ────────────────────────────────────────────────────────

  /** Health data dir, account-scoped: `<scopedDir>/health`. */
  private healthDir(): string { return path.join(this.getUserDataDir(), 'health'); }

  /** Read the operator's HealthProfile from `<scopedDir>/health/profile.json`.
   *  Returns the empty scaffold when none saved. Local-first, on-device only.
   *  Body basics now live in the general profile — see getGeneralProfile. */
  private getHealthProfile(): HealthProfile {
    const stored = healthStore.readProfile(this.healthDir());
    if (stored && stored.schema_version === 1) return stored;
    return {
      schema_version: 1,
      updated_at: null,
      goals: { primary: null, weekly_focus: null },
      constraints: { allergens: [], dietary: [], injuries: [], equipment_available: [], minutes_per_day_target: null },
      food: { likes: [], dislikes: [], cuisines: [] },
      schedule: {
        training_window: { start: null, end: null },
        meal_times: { breakfast: null, lunch: null, dinner: null },
        sleep_target: { bedtime: null, wake: null },
      },
    };
  }

  /** Read the account-level GeneralProfile from `<scopedDir>/general.json`.
   *  On first read, seeds it (in memory, then persists in the background) from
   *  any legacy HealthProfile.body so existing users keep their body basics.
   *  Returns the empty scaffold when there's nothing to read or seed from. */
  /** The Profile page's read-out, built by core from the same files Ava's index reads. */
  private async getProfileOverview() {
    try {
      const session = await MemorySession.open({ root: memoryV4Root(), profileHome: this.getUserDataDir() });
      const sources = await session.profileSources();
      return sources ? profileOverview(sources, todayLocal()) : [];
    } catch (err) {
      console.error('[Profile] overview failed:', err);
      return [];
    }
  }

  private getGeneralProfile(): GeneralProfile {
    const scoped = this.getUserDataDir();
    const stored = readGeneralProfile(scoped);
    if (stored) return stored;
    const seeded = emptyGeneralProfile();
    const legacyBody = healthStore.readProfile(this.healthDir())?.body;
    if (legacyBody) {
      seeded.sex = legacyBody.sex;
      seeded.date_of_birth = legacyBody.date_of_birth;
      seeded.height_cm = legacyBody.height_cm;
      seeded.weight_kg = legacyBody.weight_kg;
      seeded.body_fat_pct = legacyBody.body_fat_pct;
      // Persist the migration so it only happens once. Non-destructive — the
      // legacy health.body is left in place, just no longer read.
      writeGeneralProfile(scoped, seeded).catch(() => {});
    }
    return seeded;
  }

  /** Read the daily plan for a given ISO date (YYYY-MM-DD). Returns
   *  the empty scaffold when no plan has been saved yet — the
   *  dashboard renders "no plan yet" placeholders against this. */
  private getHealthDailyPlan(date: string): HealthDailyPlan {
    const stored = healthStore.readDailyPlan(this.healthDir(), date);
    if (stored && stored.schema_version === 1 && stored.date === date) return stored;
    return {
      schema_version: 1,
      date,
      morning_brief: null,
      brief_reasoning: null,
      items: [],
      log: { meals: [], water_ml: 0, sleep_hours: null, mood: null },
      updated_at: null,
    };
  }

  // ─── Multi-week Plans store ────────────────────────────────────────────────
  // Each plan lives at `<scopedDir>/health/plans/{id}.json`. The library index
  // is derived on demand by listing that dir — never a separate stored list,
  // so it can't drift out of sync with the plans themselves.

  /** IDs of every stored plan, read from the plans/ dir. */
  private getHealthPlanIds(): string[] {
    return healthStore.listPlanIds(this.healthDir());
  }

  /** Read a single plan by id. Returns null when missing or from an
   *  unknown schema version. */
  /** "Saved. Next time?" for a session logged against a plan day; null when nothing to offer. */
  private progressionFor(session: GymSession | null | undefined): { planId: string; fromDay: number; rows: unknown[] } | null {
    if (!session?.plan_id || session.day_index == null) return null;
    const plan = this.getHealthPlan(session.plan_id);
    if (!plan) return null;
    const rows = progressionAfterSession(plan as never, session);
    return rows.length ? { planId: plan.id, fromDay: session.day_index + 1, rows } : null;
  }

  private getHealthPlan(id: string): HealthPlan | null {
    return healthStore.readPlan(this.healthDir(), id);
  }

  /** Lightweight summaries for the Plans library grid, most recently
   *  touched first. Derived live from the stored plans. */
  private getHealthPlanIndex(): HealthPlanSummary[] {
    const out: HealthPlanSummary[] = [];
    for (const id of this.getHealthPlanIds()) {
      const p = this.getHealthPlan(id);
      if (p) {
        out.push({
          id: p.id, type: p.type, title: p.title, status: p.status,
          duration_days: p.duration_days, start_date: p.start_date, source: p.source, updated_at: p.updated_at,
          rest_days: p.days.filter((d) => d.kind === 'rest').map((d) => d.day_index),
          training_days: p.days.filter((d) => (d.training ?? []).length > 0).map((d) => d.day_index),
          meal_days: p.days.filter((d) => (d.meals ?? []).length > 0).map((d) => d.day_index),
        });
      }
    }
    return out.sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''));
  }

  /** Full data for every ACTIVE, dated plan — feeds the Command Center's
   *  Today / This-week glance. One active plan per type, so this is small. */
  private getActiveHealthPlans(): HealthPlan[] {
    const out: HealthPlan[] = [];
    for (const id of this.getHealthPlanIds()) {
      const p = this.getHealthPlan(id);
      if (p && p.status === 'active' && p.start_date) out.push(p);
    }
    return out;
  }

  /** Upsert a plan, stamping updated_at. Activating a plan archives any
   *  other active plan of the same type — one active plan per type feeds
   *  the daily dashboard. Returns the refreshed library index. */
  private async saveHealthPlan(plan: HealthPlan): Promise<HealthPlanSummary[]> {
    const now = new Date().toISOString();
    if (plan.status === 'active') {
      for (const id of this.getHealthPlanIds()) {
        if (id === plan.id) continue;
        const other = this.getHealthPlan(id);
        if (other && other.type === plan.type && other.status === 'active') {
          await healthStore.writePlan(this.healthDir(), { ...other, status: 'archived', updated_at: now });
        }
      }
    }
    const next: HealthPlan = { ...plan, schema_version: 1, updated_at: now };
    await healthStore.writePlan(this.healthDir(), next);
    return this.getHealthPlanIndex();
  }

  /** Delete a plan. Returns the refreshed library index. */
  private async deleteHealthPlan(id: string): Promise<HealthPlanSummary[]> {
    await healthStore.deletePlan(this.healthDir(), id);
    return this.getHealthPlanIndex();
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────

  public post(msg: ExtToDashboardMessage): void {
    this.panel.webview.postMessage(msg);
  }

  /** Lightweight dashboard-side logger. Other code paths still call `console.log` directly;
   *  `this.log(...)` is provided for call sites that preferred the instance form. */
  private log(msg: string): void {
    // Route through the view provider's "Ava Supernova" output channel
    // when available, so dashboard logs land in the same visible channel
    // as the chat host. Falls back to console.log (Extension Host log)
    // when the panel is opened without a view provider.
    if (this.viewProvider) {
      this.viewProvider.logToChannel(`[DashboardPanel] ${msg}`);
    } else {
      console.log(`[DashboardPanel] ${msg}`);
    }
  }

  /** User-scoped ~/.ava directory. Reads the account-scoped subdir when a
   *  platform account is connected (via the owning view provider), otherwise
   *  falls back to AVA_HOME so BYOK/no-account users still write somewhere. */
  private get avaHome(): string {
    return this.viewProvider?.getAccountScopedDir() ?? AVA_HOME;
  }


  /** Notify dashboard that journal data changed (called from AvaViewProvider). */
  public notifyJournalUpdated(date: string): void {
    // The dashboard journal view renders from the MONTH's entries (+ the year
    // summaries for the heatmap), NOT a single day — so reloading only the day
    // meant a freshly-written entry never appeared in the list. Reload the
    // month that contains `date` (and the year); both invalidate their caches
    // first, so they read the new entry straight off disk. The webview's
    // journal_month_loaded handler points the view at that month, so the entry
    // shows up where it was written.
    const [y, m] = date.split('-').map(Number);
    if (y && m) {
      void this.loadJournalMonth(y, m);
      void this.loadJournalYear(y);
    }
    void this.loadJournalDay(date);
  }

  /** Notify dashboard that session tasks changed (called from AvaViewProvider after todo_write). */
  public notifySessionTasksUpdated(tasks: Array<{ id: string; title: string; status: 'pending' | 'in_progress' | 'completed' }>): void {
    this.post({ type: 'session_tasks_updated', tasks });
  }

  /** Notify dashboard that health plans changed (called from AvaViewProvider
   *  after an Ava-driven plan create/update). Re-posts the plan index so the
   *  Plans-tab calendar shows the new plan live, without a dashboard reload. */
  public notifyHealthPlansUpdated(): void {
    this.post({ type: 'health_plans_loaded', plans: this.getHealthPlanIndex() });
    // The DATED plans too, not just the summary index.
    //
    // The UI's own save/delete paths post `load_active_health_plans` after
    // every write; this callback — the one Ava's tools fire — did not. So a
    // plan she created appeared in the Programs list (summaries) and never in
    // the Calendar, which reads the full dated plans. The plan was real and
    // correctly stored; only this surface never heard about it.
    this.post({ type: 'active_health_plans_loaded', plans: this.getActiveHealthPlans() });
  }

  // ─── Overview Widgets (Weather, News, Release) ─────────────────────────────

  private static mapWmoCondition(code: number): { condition: string; emoji: string } {
    if (code === 0) return { condition: 'Clear', emoji: '\u2600\uFE0F' };
    if (code >= 1 && code <= 3) return { condition: 'Partly Cloudy', emoji: '\u26C5' };
    if (code >= 45 && code <= 48) return { condition: 'Foggy', emoji: '\uD83C\uDF2B\uFE0F' };
    if (code >= 51 && code <= 57) return { condition: 'Drizzle', emoji: '\uD83C\uDF27\uFE0F' };
    if (code >= 61 && code <= 67) return { condition: 'Rain', emoji: '\uD83C\uDF27\uFE0F' };
    if (code >= 71 && code <= 77) return { condition: 'Snow', emoji: '\u2744\uFE0F' };
    if (code >= 80 && code <= 82) return { condition: 'Showers', emoji: '\uD83C\uDF26\uFE0F' };
    if (code >= 95 && code <= 99) return { condition: 'Thunderstorm', emoji: '\u26C8\uFE0F' };
    return { condition: 'Cloudy', emoji: '\u2601\uFE0F' };
  }

  private async handleLoadWeather(): Promise<void> {
    // Return cached data if fresh
    if (this.weatherCache && Date.now() - this.weatherCache.timestamp < DashboardPanel.WEATHER_CACHE_TTL) {
      this.post(this.weatherCache.data);
      return;
    }

    try {
      // Step 1: Get location from IP (ipwho.is — free, HTTPS, no key)
      const geo = await httpGetJson('https://ipwho.is/') as { latitude: number; longitude: number; city: string; country: string; success: boolean };
      if (!geo.success || !geo.latitude) { this.post({ type: 'weather_loaded', data: null }); return; }

      // Step 2: Fetch weather from Open-Meteo
      const lat = geo.latitude;
      const lon = geo.longitude;
      const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=3`;
      const weather = await httpGetJson(weatherUrl) as {
        current: { temperature_2m: number; relative_humidity_2m: number; wind_speed_10m: number; weather_code: number };
        daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[] };
      };

      const currentCondition = DashboardPanel.mapWmoCondition(weather.current.weather_code);
      const location = `${geo.city}, ${geo.country}`;

      const forecast = weather.daily.time.map((date, i) => {
        const d = new Date(date + 'T00:00:00');
        const dayCondition = DashboardPanel.mapWmoCondition(weather.daily.weather_code[i]);
        return {
          date,
          day: i === 0 ? 'Today' : d.toLocaleDateString('en', { weekday: 'short' }),
          max_c: Math.round(weather.daily.temperature_2m_max[i]),
          min_c: Math.round(weather.daily.temperature_2m_min[i]),
          condition: dayCondition.condition,
          emoji: dayCondition.emoji,
        };
      });

      const msg: ExtToDashboardMessage & { type: 'weather_loaded' } = {
        type: 'weather_loaded',
        data: {
          location,
          temp_c: Math.round(weather.current.temperature_2m),
          condition: currentCondition.condition,
          emoji: currentCondition.emoji,
          humidity: weather.current.relative_humidity_2m,
          wind_kmph: Math.round(weather.current.wind_speed_10m),
          forecast,
        },
      };

      this.weatherCache = { data: msg, timestamp: Date.now() };
      this.post(msg);
    } catch {
      this.post({ type: 'weather_loaded', data: null });
    }
  }

  /**
   * The user's effective language, for platform content that is served
   * translated (news, roadmap, releases).
   *
   * `preferences.language` is the setting the user actually chose; `auto`
   * means "follow the editor", which is what vscode.env.language reports.
   * Same resolution AvaViewProvider uses for chat, so the dashboard and the
   * assistant can never disagree about what language you are in.
   */
  private effectiveLocale(): string {
    const setting = vscode.workspace.getConfiguration('ava-supernova').get<string>('preferences.language') ?? 'auto';
    return resolveLocale(setting === 'auto' ? vscode.env.language : setting);
  }

  /** `?locale=xx` (or `&locale=xx`) for the platform, or '' in English. */
  private localeQs(sep: '?' | '&' = '?'): string {
    const l = this.effectiveLocale();
    return l === 'en' ? '' : `${sep}locale=${encodeURIComponent(l)}`;
  }

  private async handleLoadNews(category?: string): Promise<void> {
    try {
      const params = new URLSearchParams({ limit: '24' });
      if (category) params.set('category', category);
      // Platform has every article in all supported locales; without this the
      // reader shows English no matter what language the user is running in.
      const locale = this.effectiveLocale();
      if (locale !== 'en') params.set('locale', locale);

      const data = await httpGetJson(`https://avasupernova.com/api/news?${params}`) as
        { posts?: Array<Record<string, unknown>>; articles?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>;
      const list = (Array.isArray(data) ? data : ((data as any).posts ?? (data as any).articles ?? [])) as Array<{
        title?: string; category?: string; reading_time?: number; slug?: string; published_at?: string;
        created_at?: string; excerpt?: string | null; priority?: string | null;
        image_url?: string | null;
      }>;

      this.post({
        type: 'news_loaded',
        articles: list.map(a => ({
          title: a.title ?? '',
          category: a.category ?? '',
          reading_time: a.reading_time ?? 0,
          slug: a.slug ?? '',
          date: a.published_at ?? a.created_at ?? '',
          image_url: a.image_url ?? null,
          // The briefing needs both: the standfirst under a lead headline, and
          // the priority that drives the BREAKING strip. They were being dropped
          // here, so the widget could only ever render a flat list of titles.
          excerpt: a.excerpt ?? null,
          priority: a.priority ?? null,
        })),
      });
    } catch {
      this.post({ type: 'news_loaded', articles: [] });
    }
  }

  private async handleLoadNewsArticle(slug: string): Promise<void> {
    if (!slug) {
      this.post({ type: 'news_article_loaded', post: null, related: [] });
      return;
    }
    // Send loading state immediately
    this.post({ type: 'news_article_loaded', post: null, related: [], loading: true });
    try {
      const locale = this.effectiveLocale();
      const qs = locale !== 'en' ? `?locale=${encodeURIComponent(locale)}` : '';
      const data = await httpGetJson(`https://avasupernova.com/api/news/${encodeURIComponent(slug)}${qs}`) as
        { post?: Record<string, unknown>; related?: Array<Record<string, unknown>> };
      this.post({
        type: 'news_article_loaded',
        post: data.post ?? null,
        related: data.related ?? [],
      });
    } catch {
      this.post({ type: 'news_article_loaded', post: null, related: [] });
    }
  }

  /**
   * Design Studio generate lane. Runs the same shape-as-dial pipeline the hub
   * proved: the image model (reference = the shape armature) → server
   * white-threshold matte → transparent PNG. Host-proxied because the webview
   * can't reach the platform (CORS + the key lives in SecretStorage).
   * TODO(design-studio): credit metering before this goes fully user-facing
   * (parity with the hub, which is admin-free, for now).
   */
  /**
   * Design Architect tool → canvas bridge. The design_* tools (running in the
   * agent) call this via sharedState.designControl. We post the command to the
   * Design Studio webview and resolve when it replies with design_tool_result.
   * generate_icon / generate_set are slow (Qwen + matte), so the timeout is
   * generous; reads are quick. If the canvas isn't mounted, nothing replies and
   * we resolve with a clear "open the Studio" message when the timer fires.
   */
  public requestFromDesign(
    command: string,
    args: Record<string, unknown>,
  ): Promise<{ ok: boolean; data?: unknown; error?: string }> {
    const requestId = `dtr-${++this.designReqSeq}`;
    const slow = command === 'generate_icon' || command === 'generate_set' || command === 'generate_image';
    // A set can be many icons back-to-back — scale the ceiling with count.
    const setCount = command === 'generate_set' && Array.isArray(args.shapes) ? (args.shapes as unknown[]).length : 1;
    // Video is async on Wan, and the tool must outlast the POLL — otherwise it
    // reports "the canvas didn't respond" while the clip is still coming, and
    // then the clip lands on the stage anyway, contradicting what it just said.
    // Derived from the poll ceiling rather than guessed next to it: the two
    // numbers drifted apart the moment the poll went from 8 minutes to 45.
    const timeoutMs =
      command === 'generate_video' ? VIDEO_POLL_CEILING_MS + 60_000
      // Logo chains symbol-gen (Qwen) → server vectorize → compose — well past
      // the 12s default, so give it a generous ceiling like the other slow lanes.
      : command === 'generate_logo' ? 240_000
      : command === 'explore_logos' ? 240_000   // renders up to 5 candidates
      // A read plus proxying the audio to a data: URL can pass 12s on a long
      // script, and a timeout costs us the synthesis AND tells the user it did
      // not happen. Still short enough that a real hang is obvious.
      : command === 'generate_voice' ? 90_000
      : slow ? Math.min(600_000, 90_000 * Math.max(1, setCount))
      : 12_000;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.designToolPending.delete(requestId);
        resolve({ ok: false, error: 'The Design Studio canvas didn\'t respond. Open it in Creative Studio → Design Studio and try again.' });
      }, timeoutMs);
      this.designToolPending.set(requestId, { resolve, timer });
      this.post({ type: 'design_tool', requestId, command, args } as any);
    });
  }

  private handleDesignToolResult(requestId: string, result: { ok: boolean; data?: unknown; error?: string }): void {
    const pending = this.designToolPending.get(requestId);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.designToolPending.delete(requestId);
    pending.resolve(result);
  }

  /** Who makes this kind of piece, Qwen or MiniMax, on the user's own key. Null with neither key. */
  private async maker(kind: MediaKind) {
    const [qwen, minimax] = await Promise.all(['qwen', 'minimax'].map((p) => this.secrets.get(`ava-supernova.provider.${p}.apiKey`)));
    return resolveMaker(kind, { qwen, minimax });
  }

  /** Bytes of an image the canvas handed over: a data: URL or a remote one. */
  private async imageBytes(url: string): Promise<Uint8Array> {
    if (url.startsWith('data:')) {
      const { bytesFromDataUrl } = await import('@ava/core/creative/image-local');
      return bytesFromDataUrl(url);
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Could not download the image (${res.status})`);
    return new Uint8Array(await res.arrayBuffer());
  }

  private async handleAssetForgeGenerate(body: { prompt: string; referenceImage?: string; size?: string; negativePrompt?: string; matte?: boolean }): Promise<void> {
    const maker = await this.maker('image');
    if (!maker) {
      this.post({ type: 'asset_forge_result', success: false, error: NO_MAKER_KEY } as any);
      return;
    }
    try {
      // 1) Generate on the user's key — the reference image (the shape
      // silhouette) guides the material.
      const gen = await makeImage(maker, {
        prompt: body.prompt, referenceImage: body.referenceImage,
        size: body.size || '1024*1024', negativePrompt: body.negativePrompt,
      });

      // 2) Bring it home as a data URL: the canvas can WebP-compress it (canvas
      // can't read a cross-origin url), it lands offline-clean, and the matte
      // (white → transparent) runs ON THIS MACHINE. The free-form image lane
      // sets matte:false — a photo/illustration/scene stays full-frame.
      // Non-fatal: on failure the raw generated URL is still usable.
      let dataUrl = gen.url;
      try {
        const bytes = await this.imageBytes(gen.url);
        if (body.matte !== false) {
          const { removeWhiteBackground } = await import('@ava/core/creative/image-local');
          const { png } = await removeWhiteBackground(bytes);
          dataUrl = `data:image/png;base64,${png.toString('base64')}`;
        } else {
          dataUrl = `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
        }
      } catch { /* keep the raw url */ }

      this.post({ type: 'asset_forge_result', success: true, dataUrl, rawUrl: gen.url, model: gen.model } as any);
    } catch (err) {
      this.post({ type: 'asset_forge_result', success: false, error: err instanceof Error ? err.message : 'Generation failed' } as any);
    }
  }

  /**
   * Logo lane — trace a symbol raster to a clean SVG ON THIS MACHINE (core's
   * vendored vtracer). Needs no key and sends nothing anywhere.
   */
  private async handleAssetForgeVectorize(imageUrl: string, mode?: 'bw' | 'color'): Promise<void> {
    try {
      const { vectorizeLogo } = await import('@ava/core/creative/image-local');
      const svg = await vectorizeLogo(await this.imageBytes(imageUrl), mode || 'bw');
      if (!svg) {
        this.post({ type: 'asset_forge_vectorize_result', success: false, error: 'No SVG returned' });
        return;
      }
      this.post({ type: 'asset_forge_vectorize_result', success: true, svg });
    } catch (err) {
      this.post({ type: 'asset_forge_vectorize_result', success: false, error: err instanceof Error ? err.message : 'Vectorize failed' });
    }
  }

  /**
   * Save a finished generation to the local creative gallery, host-side.
   *
   * The canvas normally posts `save_creative_to_disk` for this, but a video
   * finishes minutes after it was asked for, and that post hung off a webview
   * ref that does not survive a remount. When the ref went, the clip was
   * watched and then lost. Video saves here instead; nothing else changes.
   */
  private async saveCreativeLocally(
    url: string, title: string, prompt: string, designType: string, kind: CreativeKind = 'video', aiModel?: string,
  ): Promise<void> {
    try {
      const saved = await saveLocalCreative(this.getUserDataDir(), {
        url, kind, designType, prompt, title,
        made: { origin: 'generated', ...(aiModel ? { aiModel, aiProvider: makerOfModel(aiModel) } : {}) },
      });
      if (saved) {
        this.log(`[Creative] Saved ${kind} locally (${saved.path})`);
        await this.loadLocalCreative();
      } else {
        this.log(`[Creative] Local save failed for ${url}`);
      }
    } catch (err) {
      this.log(`[Creative] Local save threw: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async handleAssetForgeVideo(
    body: { prompt: string; duration?: number | string; resolution?: string; aspect?: string },
    // Set when a design tool is waiting on this clip. The host answers it
    // DIRECTLY rather than waiting for the canvas to relay a result back:
    // a clip takes minutes, and the webview's resolver is a ref that does not
    // survive a remount. When it went, the tool sat until its timeout and told
    // the operator the canvas had not responded - about a video playing in
    // front of them - and the clip never reached the Library either, because
    // that save hung off the same ref.
    designRequestId?: string,
    // The title the canvas derived from the prompt, so a host-side Library save
    // matches what the canvas would have called it.
    title?: string,
  ): Promise<void> {
    // Design Studio video lane, on the user's own key — submit (a task
    // id back in ~1s), then poll from the host, which has no serverless timeout,
    // until the clip lands; posted to the canvas as `asset_forge_video_result`.
    const maker = await this.maker('video');
    if (!maker) {
      this.post({ type: 'asset_forge_video_result', success: false, error: NO_MAKER_KEY } as any);
      if (designRequestId) this.handleDesignToolResult(designRequestId, { ok: false, error: NO_MAKER_KEY });
      return;
    }
    // Register with the GenerationManager so the job survives navigation as
    // something the UI can SEE. The host already kept polling when the webview
    // unmounted — the work was never lost, only the delivery was, because the
    // listener went with the page. A job here is what the nav rail renders.
    const gm = this.viewProvider?.getGenerationManager();
    const jobId = `ds-video-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    gm?.create({
      id: jobId,
      type: 'video',
      prompt: body.prompt,
      filename: 'video.mp4',
      targetPath: '',
    });
    try {
      // 1) Submit — the maker accepts the job and hands back a task id.
      const { taskId, model: videoModel, seconds } = await startClip(maker, {
        prompt: body.prompt, duration: body.duration, resolution: body.resolution, aspect: body.aspect,
      });
      // Accepted and queued. The bar advances on STAGE, never on a
      // guessed percentage — the status endpoint reports a state and no number.
      gm?.update(jobId, { status: 'generating', progress: 35 });
      // 2) Poll until terminal (5s, backing off to 15s; generous ceiling).
      const final = await finishClip(maker, taskId, { ceilingMs: VIDEO_POLL_CEILING_MS })
        .then((url) => ({ success: true as const, url, error: undefined }))
        .catch((e: unknown) => ({ success: false as const, url: undefined, error: e instanceof Error ? e.message : String(e) }));
      if (final.success) {
        const url = final.url;
        gm?.complete(jobId, { url });
        this.post({ type: 'asset_forge_video_result', success: true, url } as any);
        if (url) {
          // Save it HERE. This used to hang off the canvas's resolver ref, so a
          // clip that rendered while the page re-rendered was watched and then
          // quietly lost.
          void this.saveCreativeLocally(url, title || body.prompt, body.prompt, 'video', 'video', videoModel);
          // And answer the tool HERE, for the same reason. A duplicate reply
          // from the canvas afterwards is harmless - handleDesignToolResult
          // no-ops once the request is gone.
          if (designRequestId) {
            this.handleDesignToolResult(designRequestId, {
              ok: true,
              data: { duration: seconds },
            });
          }
        }
      } else {
        const msg = final.error || 'Video generation failed';
        gm?.fail(jobId, msg);
        this.post({ type: 'asset_forge_video_result', success: false, error: msg } as any);
        if (designRequestId) this.handleDesignToolResult(designRequestId, { ok: false, error: msg });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Video generation failed';
      gm?.fail(jobId, msg);
      this.post({ type: 'asset_forge_video_result', success: false, error: msg } as any);
      if (designRequestId) this.handleDesignToolResult(designRequestId, { ok: false, error: msg });
    }
  }

  /**
   * Design Studio voice lane — mirror of handleAssetForgeVideo but SYNCHRONOUS.
   * Both makers return the finished audio in a single POST response (no
   * task_id / poll), so we make one request and post the clip straight back to
   * the canvas as `asset_forge_voice_result`. Runs on the user's own key.
   */
  private async handleAssetForgeVoice(
    body: { text: string; voice?: string; language_type?: string; speech_rate?: number; volume?: number; emotion?: string },
    // As for video: the design tool waiting on this read is answered from HERE,
    // and the Library save happens here too. TTS is synchronous so the window is
    // seconds rather than minutes — but it is the same bug that lost a clip
    // today, and a small window is not no window.
    designRequestId?: string,
    title?: string,
  ): Promise<void> {
    const maker = await this.maker('voice');
    if (!maker) {
      this.post({ type: 'asset_forge_voice_result', success: false, error: NO_MAKER_KEY } as any);
      if (designRequestId) this.handleDesignToolResult(designRequestId, { ok: false, error: NO_MAKER_KEY });
      return;
    }
    try {
      // speech_rate and volume, not `instructions`: written direction is
      // ignored entirely. Emotion reaches MiniMax only.
      const data = await makeVoice(maker, {
        text: body.text, voice: body.voice, language: body.language_type,
        speechRate: body.speech_rate, volume: body.volume, emotion: body.emotion,
      });
      // Proxy the audio to a data: URL (MiniMax's already is one). Qwen's url is cross-origin with
      // no CORS headers, which breaks the webview's Web Audio decode (the waveform)
      // and can block playback. A same-origin data: URL always plays + decodes —
      // this is what the previous provider effectively returned.
      let audioUrl = data.url;
      if (/^https?:/i.test(audioUrl)) {
        try {
          const audioRes = await fetch(audioUrl);
          if (audioRes.ok) {
            const buf = Buffer.from(await audioRes.arrayBuffer());
            const mime = audioRes.headers.get('content-type') || 'audio/wav';
            audioUrl = `data:${mime};base64,${buf.toString('base64')}`;
          }
        } catch { /* fall back to the raw url */ }
      }
      this.post({ type: 'asset_forge_voice_result', success: true, url: audioUrl } as any);
      void this.saveCreativeLocally(audioUrl, title || body.text.slice(0, 60), body.text, 'voice', 'voice', data.model);
      if (designRequestId) this.handleDesignToolResult(designRequestId, { ok: true, data: { voice: data.voice } });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Voice generation failed';
      this.post({ type: 'asset_forge_voice_result', success: false, error: msg } as any);
      if (designRequestId) this.handleDesignToolResult(designRequestId, { ok: false, error: msg });
    }
  }

  private async handleLoadLatestRelease(): Promise<void> {
    try {
      const data = await httpGetJson(`https://avasupernova.com/api/releases?limit=25${this.localeQs('&')}`) as
        { releases?: Array<{ version: string; title: string; published_at: string; platform?: string }> } | Array<{ version: string; title: string; published_at: string; platform?: string }>;
      const list = Array.isArray(data) ? data : ((data as any).releases ?? []);

      // The Command Centre is the EXTENSION surface, so it must show the latest
      // *extension* release — not whatever shipped most recently across IDE /
      // Hub / core. A bare ?limit=1 was surfacing the IDE's version (e.g.
      // v0.26.2) in the extension's version pill and release-notes widget.
      // Releases with no explicit platform are treated as extension (matches
      // the Releases page). Fall back to the newest of anything if, somehow,
      // no extension release is in the window.
      type Rel = { version: string; title: string; published_at: string; platform?: string };
      const extension = (list as Rel[])
        .filter((r: Rel) => (r.platform || 'extension') === 'extension')
        .sort((a: Rel, b: Rel) => (b.published_at || '').localeCompare(a.published_at || ''));
      const pick: Rel | null = extension[0] ?? (list as Rel[])[0] ?? null;

      this.post({
        type: 'latest_release_loaded',
        release: pick ? { version: pick.version, title: pick.title, published_at: pick.published_at } : null,
      });
    } catch {
      this.post({ type: 'latest_release_loaded', release: null });
    }
  }

  private static onDisposeCallback: (() => void) | undefined;

  static onDidDispose(callback: () => void): void {
    DashboardPanel.onDisposeCallback = callback;
  }

  private dispose(): void {
    DashboardPanel.currentPanel = undefined;
    DashboardPanel.onDisposeCallback?.();
    if (this.announcementTimer) { clearInterval(this.announcementTimer); this.announcementTimer = null; }
    this.stopTaskWatch?.();
    this.panel.dispose();
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }

  // ─── Data Portability ─────────────────────────────────────────────────────

  /** Encrypted full backup (.ava-backup) — seal everything under ~/.ava with a
   *  passphrase (the cryptographic core lives in @ava/core/portability). The
   *  file is opaque; only the passphrase, never sent anywhere, can open it. */
  private async handleExportEncryptedBackup(passphrase: string): Promise<void> {
    if (!passphrase) {
      this.post({ type: 'error', message: 'A passphrase is required to create an encrypted backup.' } as any);
      this.post({ type: 'backup_done', ok: false } as any);
      return;
    }
    try {
      const envelope = await exportEncryptedBackup(this.avaHome, passphrase, {
        source: 'extension',
        scopedDir: this.getUserDataDir(),
      });
      const datePart = todayLocal();
      const uri = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(`ava-backup-${datePart}.ava-backup`),
        filters: { 'Ava backup': ['ava-backup'] },
      });
      if (!uri) { this.post({ type: 'backup_done', ok: false } as any); return; }
      const fs = await import('node:fs/promises');
      await fs.writeFile(uri.fsPath, envelope, 'utf-8');
      this.post({ type: 'backup_done', ok: true, message: `Encrypted backup saved to ${uri.fsPath}` } as any);
    } catch (err) {
      this.post({ type: 'error', message: `Backup failed: ${err instanceof Error ? err.message : err}` } as any);
      this.post({ type: 'backup_done', ok: false } as any);
    }
  }

  /** Readable export — the same local data as plain JSON so the user can SEE
   *  exactly what's on their machine. Unencrypted by design (it's for reading),
   *  so we tell them to keep it safe. */
  private async handleExportReadableAll(): Promise<void> {
    try {
      const bundle = await gatherBundle(this.avaHome, {
        source: 'extension',
        scopedDir: this.getUserDataDir(),
      });
      const datePart = todayLocal();
      const uri = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(`ava-data-readable-${datePart}.json`),
        filters: { JSON: ['json'] },
      });
      if (!uri) return;
      const fs = await import('node:fs/promises');
      await fs.writeFile(uri.fsPath, JSON.stringify(bundle, null, 2), 'utf-8');
      this.post({ type: 'info', message: `Readable export saved to ${uri.fsPath} — unencrypted, keep it somewhere safe.` } as any);
    } catch (err) {
      this.post({ type: 'error', message: `Export failed: ${err instanceof Error ? err.message : err}` } as any);
    }
  }

  /** Restore an encrypted .ava-backup into ~/.ava. Safe-merge by default
   *  (won't clobber existing files unless overwrite is set). */
  private async handleImportEncryptedBackup(content: string, passphrase: string, overwrite?: boolean): Promise<void> {
    if (!content || !passphrase) {
      this.post({ type: 'backup_imported', ok: false, message: 'Missing backup file or passphrase.' } as any);
      return;
    }
    try {
      const { result } = await importEncryptedBackup(this.avaHome, content, passphrase, {
        overwrite: !!overwrite,
        scopedDir: this.getUserDataDir(),
      });
      this.post({ type: 'backup_imported', ok: true, written: result.written, skipped: result.skipped } as any);
    } catch (err) {
      this.post({ type: 'backup_imported', ok: false, message: err instanceof Error ? err.message : String(err) } as any);
    }
  }

  /** Creative Studio export — a zip of metadata.json + the actual media files
   *  (images/music/video/voice). Binaries aren't JSON-serialisable, so this is
   *  its own path rather than the single-JSON flow. */
  /** Add creative/ (metadata as text, media as raw bytes) to a zip. Returns file count. */
  private async addCreativeToZip(zip: any): Promise<number> {
    const fs = await import('node:fs/promises');
    const creativeDir = path.join(this.getUserDataDir(), 'creative');
    let fileCount = 0;
    const walk = async (dir: string): Promise<void> => {
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const e of entries) {
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) { await walk(abs); continue; }
        if (!e.isFile()) continue;
        const rel = path.relative(creativeDir, abs).split(path.sep).join('/');
        // JSON metadata as text; media as raw bytes.
        zip.file(`creative/${rel}`, e.name.endsWith('.json')
          ? await fs.readFile(abs, 'utf-8')
          : await fs.readFile(abs));
        fileCount++;
      }
    };
    await walk(creativeDir);
    return fileCount;
  }

  private async handleExportCreativeZip(): Promise<void> {
    const fs = await import('node:fs/promises');
    const JSZip = require('jszip');
    const creativeDir = path.join(this.getUserDataDir(), 'creative');
    try {
      const dirStat = await fs.stat(creativeDir).catch(() => null);
      if (!dirStat?.isDirectory()) {
        this.post({ type: 'error', message: 'No Creative Studio data to export yet.' } as any);
        return;
      }
      const zip = new JSZip();
      const fileCount = await this.addCreativeToZip(zip);
      const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' });
      const uri = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file('ava-creative.zip'),
        filters: { 'ZIP Archive': ['zip'] },
      });
      if (uri) {
        await vscode.workspace.fs.writeFile(uri, zipBuffer);
        vscode.window.showInformationMessage(`Exported Creative Studio (${fileCount} files) to ${uri.fsPath}`);
      }
    } catch (err) {
      this.post({ type: 'error', message: `Export failed: ${err instanceof Error ? err.message : String(err)}` });
    }
  }

  private async handleExportData(dataType: string): Promise<void> {
    // Creative Studio takes the zip path (metadata + binary media).
    if (dataType === 'creative') { await this.handleExportCreativeZip(); return; }

    try {
      let file: { name: string; content: string };

      if (dataType === 'settings') {
        // Surface-specific: settings live in VS Code's config store, not ~/.ava.
        file = {
          name: 'ava-settings.json',
          content: JSON.stringify({ settings: this.readSettings() }, null, 2),
        };
      } else if (isCoreDataType(dataType)) {
        // Everything else is shared with the IDE — one implementation in core,
        // so the two surfaces cannot drift apart again.
        file = await exportDataType(dataType, this.dataRoots());
      } else {
        this.post({ type: 'error', message: `Unknown data type: ${dataType}` });
        return;
      }

      const uri = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(file.name),
        // The audit log is newline-delimited JSON — a hard 'json' filter would
        // rename it and quietly imply it parses as one object. It doesn't.
        filters: file.name.endsWith('.jsonl') ? { 'JSON Lines': ['jsonl'] } : { 'JSON': ['json'] },
      });
      if (uri) {
        await vscode.workspace.fs.writeFile(uri, Buffer.from(file.content, 'utf-8'));
        vscode.window.showInformationMessage(`Exported ${dataType} to ${uri.fsPath}`);
      }
    } catch (err) {
      this.post({ type: 'error', message: `Export failed: ${err instanceof Error ? err.message : String(err)}` });
    }
  }

  /** The two roots every export needs: machine-wide + this account's dir. */
  private dataRoots(): { avaHome: string; scopedDir: string } {
    return { avaHome: this.avaHome, scopedDir: this.getUserDataDir() };
  }

  private async handleExportBundle(types: string[]): Promise<void> {
    const JSZip = require('jszip');

    try {
      const zip = new JSZip();

      for (const dataType of types) {
        try {
          if (dataType === 'creative') {
            // Binary media — folded into this zip under creative/.
            await this.addCreativeToZip(zip);
          } else if (dataType === 'settings') {
            zip.file('ava-settings.json', JSON.stringify({ settings: this.readSettings() }, null, 2));
          } else if (isCoreDataType(dataType)) {
            const file = await exportDataType(dataType, this.dataRoots());
            zip.file(file.name, file.content);
          }
        } catch { /* one absent type must not kill the whole export */ }
      }

      const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' });

      const uri = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file('ava-data-export.zip'),
        filters: { 'ZIP Archive': ['zip'] },
      });

      if (uri) {
        await vscode.workspace.fs.writeFile(uri, zipBuffer);
        vscode.window.showInformationMessage(`Exported ${types.length} data types to ${uri.fsPath}`);
      }
    } catch (err) {
      this.post({ type: 'error', message: `Export failed: ${err instanceof Error ? err.message : String(err)}` });
    }
  }

  private async handleImportData(dataType: string, content: string): Promise<void> {
    try {
      let count = 0;

      if (dataType === 'settings') {
        // Settings live in VS Code config — apply the snapshot via saveSettings
        // (handles both the new { settings: {...} } wrapper and a bare object).
        const parsed = JSON.parse(content);
        this.saveSettings((parsed.settings ?? parsed) as DashboardSettings);
        count = 1;
      } else if (isCoreDataType(dataType)) {
        count = await importDataType(dataType, content, this.dataRoots());
      } else {
        this.post({ type: 'error', message: `Unknown data type: ${dataType}` });
        return;
      }

      this.post({ type: 'data_imported' as any, dataType, count });
    } catch (err) {
      // `audit` is deliberately export-only and says so in plain words.
      const message = err instanceof NotImportableError
        ? err.message
        : `Import failed: ${err instanceof Error ? err.message : String(err)}`;
      this.post({ type: 'error', message });
    }
  }

  private getHtml(webview: vscode.Webview): string {
    // The bundle is CONTENT-HASHED (index-<hash>.js), so its name is found by
    // reading the directory rather than written here.
    //
    // This used to be a fixed `index.js` with a `?v=<mtime>` query bolted on to
    // defeat Electron's webview cache. That query cannot survive code
    // splitting: the document loads `index.js?v=123` while a chunk imports
    // `../index.js`, and since a module's identity is its full url the browser
    // treats those as two modules and executes the bundle TWICE. The visible
    // symptom was "An instance of the VS Code API has already been acquired" on
    // opening Creative Studio — vscode.ts calls acquireVsCodeApi() at module
    // scope, which is legal exactly once per document.
    //
    // A content hash does the same job strictly better: it changes when the
    // bytes change rather than when the file is touched, and because it is part
    // of the path every importer resolves to the same url.
    const distDir = vscode.Uri.joinPath(this.extensionUri, 'dist', 'dashboard');
    const pick = (re: RegExp, fallback: string): string => {
      try {
        const hit = (require('node:fs').readdirSync(distDir.fsPath) as string[]).find((f) => re.test(f));
        if (hit) return hit;
      } catch { /* not built yet — fall through */ }
      // Loud rather than blank. A webview whose script 404s renders an empty
      // panel with nothing in the log, which is a miserable thing to debug.
      console.error(`[ava] dashboard asset matching ${re} not found in ${distDir.fsPath} — did the build run?`);
      return fallback;
    };
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(distDir, pick(/^index-.*\.js$/, 'index.js')));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(distDir, pick(/^index-.*\.css$/, 'index.css')));
    const iconUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'dashboard', 'icon.png'),
    );
    // Ava's preset chat avatar — must be an absolute webview-resource://
    // URL or the <img> tag refuses to load it. Read from #root dataset
    // by the dashboard's MessageBubble at render time.
    const avaAvatarUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'dashboard', 'ava-avatar.jpeg'),
    );
    const nonce = getNonce();

    // 'strict-dynamic' in script-src below: trust whatever the nonced bundle
    // itself loads, which is exactly what a dynamic import() is. Required for
    // code splitting — see the note on the <script> tag. It is deliberately
    // NOT commented inline: the CSP lives in a quoted attribute, so an HTML
    // comment placed inside it becomes part of the policy string and swallows
    // the script-src directive, leaving default-src 'none' to block the bundle.
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'none';
                 style-src ${webview.cspSource} 'unsafe-inline';
                 script-src 'nonce-${nonce}' 'strict-dynamic';
                 connect-src https://avasupernova.com https://*.supabase.co ${webview.cspSource} blob:;
                 img-src ${webview.cspSource} data: https: vscode-resource: blob:;
                 media-src ${webview.cspSource} data: https: blob:;">
  <link rel="stylesheet" href="${styleUri}">
  <title>Ava | Dashboard</title>
</head>
<body>
  <div id="root" data-icon-uri="${iconUri}" data-ava-avatar-uri="${avaAvatarUri}"></div>
  <!-- type="module" is what lets the dashboard CODE-SPLIT. Do not change it
       back to a classic script without lazy-loading the pages first.

       As a classic script, a dynamic import() in the bundle was broken twice
       over: Vite emits a RELATIVE specifier ("./chunks/x-hash.js"), which a
       classic script resolves against the webview DOCUMENT url rather than the
       bundle folder (404), and the nonce CSP below has no 'strict-dynamic', so
       the fetched script carried no nonce and was refused anyway.

       Both are properties of OUR setup, not of VS Code. A module script
       resolves a relative specifier against the IMPORTING MODULE's url — the
       real asset url — and a module script's nonce is inherited by the modules
       it imports. Proven with a throwaway probe on 7 Oct 2026 before any of
       the page splitting was written: the chunk fetched and executed, and the
       dashboard rendered normally behind it.

       Worth knowing: a module script is DEFERRED, so it runs after the
       document is parsed. Nothing here depended on synchronous execution. -->
  <script type="module" nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}
