import { setRoomTalk } from './lib/room-talk';
import type { ProjectsUsage } from '@ava/core/projects/storage';
import { todayLocal } from '@ava/core/dates';
import type { LibrarySearch } from '../../../core/dist/health/ways-in.js';
import { useState, useEffect, useCallback, useRef } from 'react';
import { initLocale, useLocale, getLocale, loadStrings, pendingLocaleRequest, t } from './i18n';
import { post } from './vscode';
import { applyCatalogueNames, missingCatalogueSlugs, emptyCatalogueNames, mergeCatalogueNames, type CatalogueNames } from '../../../core/dist/health/catalogue-names.js';

import { NavSidebar } from './components/NavSidebar';
import type { GenerationJobLite } from './components/NavSidebar';
import { DashboardTopBar } from './components/DashboardTopBar';
import { WelcomeOnboarding } from './components/WelcomeOnboarding';
import { LazyPage } from './components/LazyPage';
import { Overview } from './pages/Overview';
import { MemoryV4Page } from './components/MemoryV4Page';
import { memoryRequest } from './lib/memory-v4';
import { connectionsRequest } from './lib/connections';
import { ConnectionsPage } from './components/ConnectionsPage';
import { BrainstormRoom } from './components/BrainstormRoom';
import { BrainstormChatLane } from './components/BrainstormChatLane';
import { brainstormRequest } from './lib/brainstorm';
import { History } from './pages/History';
import { Library } from './pages/Library';
import { ResultsImport } from './components/ResultsImport';
import { NextTimeDialog } from './components/NextTime';
import { Chat, forgetRoomChat } from './pages/Chat';
import { Planner } from './pages/Planner';
// LearningLibrary is no longer rendered directly — it's composed inside
// the unified Library page as the Courses tab.
import { CreativeStudio } from './pages/CreativeStudio';
import { openStudioWith } from './lib/studio-handoff';
import { AccountPage } from './pages/AccountPage';
import { ProfilePage, type ProfileTab } from './pages/ProfilePage';
import { HelpPage } from './pages/HelpPage';
import { DocumentationPageLazy } from './pages/DocumentationPage.lazy';
import { ArticleReader } from './pages/ArticleReader';
import type { FullArticle, RelatedArticle } from './pages/ArticleReader';
import { Health } from './pages/Health';
import { LearningRoom } from './pages/LearningRoom';
import type { DayProposal } from './components/AssistSheet';
import type {
  Page,
  ConversationEntry,
  DashboardTaskEntry,
  DashboardJournalDay,
  DashboardJournalDaySummary,
  DashboardJournalMonthEntry,
  DashboardJournalKind,
  DashboardJournalSearchHit,
  DashboardSettings,
  ProviderKeyStatus,
  ExtToDashboardMessage,
  ChatModel,
  DashboardLearningCurriculum,
  LearnerProfilePayload,
  ReleaseNote,
  LibraryImage,
  LibraryPath,
  LibraryPathDetail,
  LibraryPaper,
  PapersTab,
  PaperDiscipline,
  HealthExerciseSummary,
  HealthExerciseDetail,
  HealthRecipeSummary,
  HealthRecipeDetail,
  HealthTaxonomies,
  HealthProfile,
  ShoppingState,
  HealthSafetyVerdict,
  ForYouResult,
  SharedResults,
  ProgressionOffer,
  GeneralProfile,
  ProfileOverviewSection,
  HealthPlan,
  HealthPlanSummary,
  CreativeAsset,
  StorageScan,
  PersonalityData,
  RoadmapTheme,
  CuratedPlanSummary, CuratedPlanDetail,
  HealthPlanDay,
  HealthPlanType,
  TrainingSessionSummary,
} from './types/messages';

export { post };

// ── Health load instrumentation ───────────────────────────────────────────
// Temporary perf probe — pinpoints where the "minutes to load" delay sits in
// the exercises/recipes path. Module-eval timestamp anchors segment 1 (how
// long after the bundle starts before the load message is posted).
const HEALTH_PERF_BUNDLE_EVAL = Date.now();
console.log(`[health-perf] webview bundle eval at ${HEALTH_PERF_BUNDLE_EVAL}`);
const healthPerfPostTs = new Map<number, number>(); // seq -> post Date.now()

export function App() {
  const uiLocale = useLocale(); // re-render on language change
  const [initialized, setInitialized] = useState(false);
  const [page, setPage] = useState<Page>('overview');
  // First-run welcome overlay — shows over the dashboard on startup for everyone
  // (signed in or not) while the "show welcome on startup" preference is on.
  // Onboarding (key-first): which version is open, if any. The host decides on
  // init; "Show Welcome Tour" / Settings → Advanced open the full one on demand.
  const [onboarding, setOnboarding] = useState<'full' | 'key' | null>(null);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const onboardingRef = useRef(onboarding);
  useEffect(() => { onboardingRef.current = onboarding; }, [onboarding]);

  // Chat page dispatch — forwards extension messages to the Chat reducer.
  //
  // Replays the cached chat_init / chat_platform_status on registration, exactly
  // like the three room dispatches below. The main chat is gated behind
  // `hasAccess`, so it mounts LATER than the one-shot chat_init the host posts
  // (~2-3s in, once the platform provider is registered). Until it mounted,
  // `chatDispatchRef.current` was null and `chatDispatchRef.current?.(msg)`
  // silently dropped that message — and it never fires again. The chat then sat
  // on its initial state forever: "Loading your account…" over
  // "No providers configured", with a perfectly healthy agent behind it.
  //
  // Every room got this replay when they hit the same race. The main chat — the
  // surface everyone actually uses — was the one that never did.
  const chatDispatchRef = useRef<((msg: ExtToDashboardMessage) => void) | null>(null);
  // The last restore/reset the host sent for the MAIN chat — a `conversation_loaded`
  // (restore the previous session) or a `chat_cleared` (start fresh). Same race as
  // the setup cache above, but this one is why the chat opened BLANK: the host posts
  // conversation_loaded ~2-3s in from restoreLast(), the main Chat mounts later
  // (gated on hasAccess), so `chatDispatchRef.current?.(msg)` dropped the only copy
  // and the previous session never came back. The setup cache (chat_init /
  // chat_platform_status) got the replay in the July 12 fix; the restore message
  // did not, so "always opens a clean chat" survived. Keep only the latest — a
  // chat_cleared supersedes an earlier conversation_loaded and vice versa.
  const lastRestoreRef = useRef<ExtToDashboardMessage | null>(null);
  const registerChatDispatch = useCallback((fn: (msg: ExtToDashboardMessage) => void) => {
    chatDispatchRef.current = fn;
    // Replay cached setup so a late-mounting chat has account/provider/model.
    for (const cached of lastChatSetupRef.current.values()) fn(cached);
    // Then replay the restore so the previous session is actually on screen,
    // not just the account context around an empty thread.
    if (lastRestoreRef.current) fn(lastRestoreRef.current);
  }, []);
  // Second chat dispatch — the focused Ava Health & Fitness room. Host events
  // from a health-lane turn are tagged lane:'health' and routed here instead of
  // the main chat, so the two surfaces never cross-render.
  const healthChatDispatchRef = useRef<((msg: ExtToDashboardMessage) => void) | null>(null);
  // The Ava room mounts only when the user first opens the Health page — well
  // after the one-time chat_init / chat_platform_status fired. Cache them so we
  // can replay on registration; otherwise the room is stuck on "Loading your
  // account…" / "No providers configured" forever.
  const lastChatSetupRef = useRef<Map<string, ExtToDashboardMessage>>(new Map());
  /**
   * A restore waiting for its room to mount.
   *
   * Opening a room conversation from History navigates AND posts the load at
   * the same moment, so the payload routinely arrives before that room's Chat
   * has registered its dispatch — and `ref.current?.(msg)` drops it silently.
   * The main chat has had this protection all along (`lastRestoreRef`); the
   * rooms did not, which is exactly why the thread landed on the right tab with
   * nothing in it.
   *
   * Consumed on registration, not merely read: replaying a stale restore the
   * next time a room mounts would resurrect an old thread over a new one.
   */
  const pendingRoomRestoreRef = useRef<Map<string, ExtToDashboardMessage>>(new Map());
  const takePendingRestore = useCallback((room: string, fn: (msg: ExtToDashboardMessage) => void) => {
    const pending = pendingRoomRestoreRef.current.get(room);
    if (!pending) return;
    pendingRoomRestoreRef.current.delete(room);
    fn(pending);
  }, []);
  const registerHealthChatDispatch = useCallback((fn: (msg: ExtToDashboardMessage) => void) => {
    healthChatDispatchRef.current = fn;
    takePendingRestore('health', fn);
    // Replay cached setup so the freshly-mounted room has account/provider/model.
    for (const cached of lastChatSetupRef.current.values()) fn(cached);
  }, []);
  // Third chat dispatch — the focused Learning room. Same pattern as health:
  // host events from a learning-lane turn are tagged lane:'learning' and routed
  // here, never the main chat. Reuses the shared setup cache above.
  const learningChatDispatchRef = useRef<((msg: ExtToDashboardMessage) => void) | null>(null);
  const registerLearningChatDispatch = useCallback((fn: (msg: ExtToDashboardMessage) => void) => {
    learningChatDispatchRef.current = fn;
    takePendingRestore('learning', fn);
    for (const cached of lastChatSetupRef.current.values()) fn(cached);
  }, []);

  // Fourth chat dispatch — the Design Studio room (Ava's Design Architect hat).
  // Host events from a design-lane turn are tagged lane:'design' and routed
  // here, never the main chat. Same setup-cache reuse as the other rooms.
  const designChatDispatchRef = useRef<((msg: ExtToDashboardMessage) => void) | null>(null);
  const registerDesignChatDispatch = useCallback((fn: (msg: ExtToDashboardMessage) => void) => {
    designChatDispatchRef.current = fn;
    takePendingRestore('design', fn);
    for (const cached of lastChatSetupRef.current.values()) fn(cached);
  }, []);

  // Fifth chat dispatch — the Brainstorm room (plan 2026-11-17-brainstorm). Host
  // events from a brainstorm-lane turn are tagged lane:'brainstorm' and routed
  // here; one thread per brainstorm (its id travels as courseId).
  const brainstormChatDispatchRef = useRef<((msg: ExtToDashboardMessage) => void) | null>(null);
  const registerBrainstormChatDispatch = useCallback((fn: (msg: ExtToDashboardMessage) => void) => {
    brainstormChatDispatchRef.current = fn;
    takePendingRestore('brainstorm', fn);
    for (const cached of lastChatSetupRef.current.values()) fn(cached);
  }, []);
  // A hand-off from the main chat: the room starts a new brainstorm with this as its first message.
  const [brainstormPrimer, setBrainstormPrimer] = useState<string | null>(null);

  // Model state for the Design Studio's OWN top bar (so it shows the model
  // dropdown even when the chat overlay is closed). Fed from chat_init.
  const [designModel, setDesignModel] = useState<{ models: ChatModel[]; activeModel: string | null; needsSetup: boolean }>({ models: [], activeModel: null, needsSetup: false });
  const switchDesignModel = useCallback((id: string) => {
    post({ type: 'switch_model', modelId: id });
    setDesignModel(s => ({ ...s, activeModel: id }));
  }, []);

  // Sidebar collapse state
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const toggleSidebar = useCallback(() => setSidebarCollapsed(prev => !prev), []);

  // Sidebar side (left or right) — persisted
  const [sidebarSide, setSidebarSide] = useState<'left' | 'right'>(() => {
    return (localStorage.getItem('ava-sidebar-side') as 'left' | 'right') || 'left';
  });
  const flipSidebar = useCallback(() => {
    setSidebarSide(prev => {
      const next = prev === 'left' ? 'right' : 'left';
      localStorage.setItem('ava-sidebar-side', next);
      return next;
    });
  }, []);
  // Persist active page
  // Live mirror of `page` for the message handler, which closes over state and
  // would otherwise read whatever the page was when it was registered.
  const pageRef = useRef(page);
  useEffect(() => { pageRef.current = page; }, [page]);

  // A page asking to go elsewhere, such as the Library opening a design in its room.
  useEffect(() => {
    const go = (e: Event) => { const p = (e as CustomEvent).detail as Page; if (p) setPagePersistRef.current(p); };
    window.addEventListener('ava-navigate-dashboard', go);
    return () => window.removeEventListener('ava-navigate-dashboard', go);
  }, []);
  const setPagePersistRef = useRef<(p: Page) => void>(() => {});
  const setPagePersist = (p: Page) => {
    setPage(p);
    localStorage.setItem('ava-dashboard-page', p);
    // Clear article reader when navigating away from overview
    if (p !== 'overview') {
      setActiveArticle(null);
      setActiveArticleRelated([]);
      setArticleLoading(false);
    }
  };
  setPagePersistRef.current = setPagePersist;
  const [settings, setSettings] = useState<DashboardSettings>({
    language: 'auto',
    permissionMode: 'strict',
    activeModel: '',
    autoMemory: true,
    streamResponses: true,
    loopPreventionEnabled: true,
  });
  // Memory v4: when the host says it is on, the Memory page is "What Ava knows",
  // and the sidebar shows how many things are waiting for a yes.
  // Ava's memory: waiting for a yes (sidebar badge), and the Command Centre card.
  const [memoryV4, setMemoryV4] = useState<{ pending: number; facts: number; latest: string | null }>({ pending: 0, facts: 0, latest: null });
  // MCP: this project's servers waiting for a yes (the badge on Connections).
  const [mcpWaiting, setMcpWaiting] = useState(0);
  useEffect(() => {
    connectionsRequest('state').then((s) => setMcpWaiting((s as { waiting?: number })?.waiting ?? 0)).catch(() => {});
  }, []);
  const [providerKeys, setProviderKeys] = useState<ProviderKeyStatus>({
    deepseek: false, kimi: false, glm: false, qwen: false, mistral: false, xiaomi: false, tencent: false, nvidia: false,
  });
  const [conversations, setConversations] = useState<ConversationEntry[]>([]);
  const [, setConversationsLoading] = useState(false);
  /** The open project's name, for the Tasks page's Project / Personal switch. */
  const [taskProject, setTaskProject] = useState<string | null>(null);
  const [tasks, setTasks] = useState<DashboardTaskEntry[]>(() => {
    try { const saved = localStorage.getItem('ava-dash-tasks'); return saved ? JSON.parse(saved) : []; } catch { return []; }
  });
  const [sessionTasks, setSessionTasks] = useState<Array<{ id: string; title: string; status: 'pending' | 'in_progress' | 'completed' }>>([]);
  const [journalDay, setJournalDay] = useState<DashboardJournalDay | null>(null);
  const [journalSummaries, setJournalSummaries] = useState<DashboardJournalDaySummary[]>([]);
  const [journalYear, setJournalYear] = useState(() => new Date().getFullYear());
  const [journalMonth, setJournalMonth] = useState(() => new Date().getMonth() + 1);
  const [journalMonthEntries, setJournalMonthEntries] = useState<DashboardJournalMonthEntry[]>([]);
  const [journalKinds, setJournalKinds] = useState<DashboardJournalKind[]>([]);
  const [journalSearchHits, setJournalSearchHits] = useState<DashboardJournalSearchHit[] | null>(null);
  const [journalYearSummaries, setJournalYearSummaries] = useState<DashboardJournalDaySummary[]>([]);
  const [selectedJournalDate, setSelectedJournalDate] = useState(todayLocal);
  // When the user picks a day on the sidebar mini-calendar, we navigate
  // to the Planner AND want it to land on the Journal tab (not Tasks,
  // which is Planner's default). This counter ticks on every calendar
  // pick; Planner watches it with useEffect to switch tab. A counter
  // rather than a boolean so re-clicking the same date still triggers
  // the switch (boolean would deduplicate).
  const [plannerJournalNavTick, setPlannerJournalNavTick] = useState(0);
  const [learningCurriculums, setLearningCurriculums] = useState<DashboardLearningCurriculum[]>(() => {
    try { const saved = localStorage.getItem('ava-dash-learning'); return saved ? JSON.parse(saved) : []; } catch { return []; }
  });
  /** Rating verdicts for ANY rateable thing, keyed "subjectType:subjectId".
   *  Holds the user's OWN score (not the average) plus any error the save
   *  returned. One store rather than one per content type — three parallel
   *  stores is how the two star widgets drifted before a third existed. */
  const [contentRatings, setContentRatings] = useState<Record<string, {
    yourRating: number; averageRating: number | null; ratingCount: number; error?: string;
  }>>({});
  /** Courses only, keyed by bare id — what LearningLibrary already consumes. */
  const courseRatings = Object.fromEntries(
    Object.entries(contentRatings)
      .filter(([k]) => k.startsWith('course:'))
      .map(([k, v]) => [k.slice('course:'.length), v]),
  );
  const [libraryPaths, setLibraryPaths] = useState<LibraryPath[]>([]);
  /** True while the catalogue is being fetched. Without it the empty state
   *  ("no courses match your filters") shows during the fetch, which reads as
   *  an empty library rather than a slow one. */
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [libraryPathDetail, setLibraryPathDetail] = useState<LibraryPathDetail | null>(null);
  const [learnerProfilePayload, setLearnerProfilePayload] = useState<LearnerProfilePayload | null>(null);
  // Library → Papers state. Three sub-tabs cached independently so
  // switching tabs doesn't refetch already-loaded data.
  const [papersByTab, setPapersByTab] = useState<Record<PapersTab, LibraryPaper[]>>({
    featured: [], trending: [], latest: [],
  });
  const [paperSearchResults, setPaperSearchResults] = useState<LibraryPaper[]>([]);
  const [paperSearchLoading, setPaperSearchLoading] = useState(false);
  const [paperSearchQuery, setPaperSearchQuery] = useState('');
  // Per-tab loading. Set when load_papers fires, cleared when
  // papers_loaded comes back. Shown as a spinner in the LibraryPapers
  // list area so the user sees something between click and render.
  const [papersTabLoading, setPapersTabLoading] = useState<Record<PapersTab, boolean>>({
    featured: false, trending: false, latest: false,
  });

  // useCallback for the Papers handlers — LibraryPapers.tsx has
  // useEffects that depend on these references. Inline arrow props
  // get a new identity every render, which would refire the effect
  // every render, triggering a load loop and a flickering spinner.
  // Stable refs across renders fix that. setState updaters are stable
  // by design so no extra deps required.
  const handleLoadPapers = useCallback((tab: PapersTab, discipline?: PaperDiscipline) => {
    setPapersTabLoading(prev => ({ ...prev, [tab]: true }));
    post({ type: 'load_papers', tab, discipline });
    // Safety net — clear after 15s even if papers_loaded never arrives.
    window.setTimeout(() => {
      setPapersTabLoading(prev => prev[tab] ? { ...prev, [tab]: false } : prev);
    }, 15000);
  }, []);
  const handleSearchPapers = useCallback((query: string, discipline?: PaperDiscipline) => {
    setPaperSearchLoading(true);
    setPaperSearchQuery(query);
    post({ type: 'search_papers', query, discipline });
  }, []);
  const handleClearPaperSearch = useCallback(() => {
    setPaperSearchResults([]);
    setPaperSearchQuery('');
    setPaperSearchLoading(false);
  }, []);
  // Detail enrichment for the paper-card modal. Featured/trending/latest
  // list rows are slim — the platform DB carries the full record (long
  // abstract, oa_pdf_url, primary_url, etc). Without this round-trip the
  // modal just renders whatever sparse fields the list happened to
  // carry, which is why clicking a card felt like nothing loaded.
  const [paperDetail, setPaperDetail] = useState<LibraryPaper | null>(null);
  const [paperDetailLoading, setPaperDetailLoading] = useState(false);

  // Health library — exercises + recipes browse. Paginated server-side
  // because the initial all-rows fetch took multiple seconds on the
  // extension surface. Page state lives here so the Health page can
  // ask for prev/next slices without re-mounting.
  const [healthExercises, setHealthExercises] = useState<HealthExerciseSummary[]>([]);
  const [healthRecipes, setHealthRecipes] = useState<HealthRecipeSummary[]>([]);
  const [healthExercisesTotal, setHealthExercisesTotal] = useState(0);
  const [healthRecipesTotal, setHealthRecipesTotal] = useState(0);
  const [healthExercisesOffset, setHealthExercisesOffset] = useState(0);
  const [healthRecipesOffset, setHealthRecipesOffset] = useState(0);
  const [healthExercisesLoading, setHealthExercisesLoading] = useState(false);
  const [healthRecipesLoading, setHealthRecipesLoading] = useState(false);
  // Set when the host's platform fetch failed (network / timeout) — lets
  // the grid show "Couldn't load — Retry" instead of "No exercises match".
  const [healthExercisesError, setHealthExercisesError] = useState(false);
  const [healthRecipesError, setHealthRecipesError] = useState(false);
  const [healthExerciseDetail, setHealthExerciseDetail] = useState<HealthExerciseDetail | null>(null);
  const [healthRecipeDetail, setHealthRecipeDetail] = useState<HealthRecipeDetail | null>(null);
  const [healthDetailLoading, setHealthDetailLoading] = useState(false);
  // Health submission flow — taxonomies for the form, the user's own
  // submissions for the My Submissions tab, and the last submission
  // result so the modal can show success/error inline.
  const [healthTaxonomies, setHealthTaxonomies] = useState<HealthTaxonomies | null>(null);
  // Curated starters — the shelf, and one template in full. Kept here rather
  // than in the sheet so reopening it does not refetch a shelf that has not
  // changed, and so a start survives the sheet closing.
  const [curatedPlans, setCuratedPlans] = useState<CuratedPlanSummary[]>([]);
  /** What each ready-made plan contains, for the shelf's "fits you" marker. */
  const [curatedRefs, setCuratedRefs] = useState<Record<string, { recipes: string[]; exercises: string[] }>>({});
  const [curatedLoading, setCuratedLoading] = useState(false);
  const [curatedError, setCuratedError] = useState<string | null>(null);
  const [curatedDetail, setCuratedDetail] = useState<CuratedPlanDetail | null>(null);
  const [curatedDetailLoading, setCuratedDetailLoading] = useState(false);
  /** Exercise pictures for the open plan, keyed by slug. Arrives with the
   *  plan so the screen renders finished rather than popping images in. */
  const [curatedThumbnails, setCuratedThumbnails] = useState<Record<string, string | null>>({});
  // The training log. Summaries drive the 'logged' markers; the full session
  // is fetched only when one is reopened for editing.
  const [trainingSessions, setTrainingSessions] = useState<TrainingSessionSummary[]>([]);
  const [openSession, setOpenSession] = useState<unknown | null>(null);
  // Ask-Ava-about-this-day. The proposal lives here rather than in the sheet
  // so a slow generation is not lost by an accidental dismissal — it took the
  // better part of a minute and, on a platform key, real credits.
  const [dayAssistBusy, setDayAssistBusy] = useState(false);
  const [dayAssistError, setDayAssistError] = useState<string | null>(null);
  const [dayAssistProposal, setDayAssistProposal] = useState<DayProposal | null>(null);
  // Health profile — local-first goals + constraints + schedule (body basics
  // moved to the general profile).
  const [healthProfile, setHealthProfile] = useState<HealthProfile | null>(null);
  // ~/.ava/health/shopping.json — trolley ticks and cupboard staples (13 Nov 2026).
  const [shoppingState, setShoppingState] = useState<ShoppingState | null>(null);
  // General profile — account-level identity + body basics, shown under the
  // Account "{name}'s profile" tab. Reusable beyond health.
  const [generalProfile, setGeneralProfile] = useState<GeneralProfile | null>(null);
  // The Profile page (plan 2026-11-27-profile-index): each area as Ava sees it.
  // null until the host answers load_profile_overview.
  const [profileOverview, setProfileOverview] = useState<ProfileOverviewSection[] | null>(null);
  const [profileInitialTab, setProfileInitialTab] = useState<ProfileTab | null>(null);
  const openProfile = (tab: ProfileTab) => { setProfileInitialTab(tab); setPagePersist('profile'); };
  // Deep-link target for the Health page's inner tab. Set when another
  // surface (e.g. the Health Dashboard's "Set your goals" pointer)
  // navigates here wanting a specific tab; Health consumes it once on
  // mount then clears it so a later sidebar visit lands on the default.
  const [healthInitialTab, setHealthInitialTab] = useState<'plans' | 'exercises' | 'recipes' | 'ava' | null>(null);
  /** "For you" (Health Part 4): undefined while loading, null when it could not be built. */
  const [forYou, setForYou] = useState<ForYouResult | null | undefined>(undefined);
  /** Results from the phone (Health Part 6): the "Add this session?" screen,
   *  or the "Add from phone" paste box when results is null. */
  const [resultsUi, setResultsUi] = useState<{ results: SharedResults | null; payload: string | null; failed?: boolean; saving?: boolean; saved?: boolean } | null>(null);
  /** "Saved. Next time?" — progression from the log, offered after a session is saved. */
  const [nextTime, setNextTime] = useState<{ offer: ProgressionOffer; busy?: boolean } | null>(null);
  useEffect(() => {
    const open = () => setResultsUi({ results: null, payload: null });
    window.addEventListener('ava-add-from-phone', open);
    // "Step up…" on the plan day opens the same dialog, one row.
    const step = (e: Event) => setNextTime({ offer: (e as CustomEvent<ProgressionOffer>).detail });
    window.addEventListener('ava-next-time', step);
    return () => { window.removeEventListener('ava-add-from-phone', open); window.removeEventListener('ava-next-time', step); };
  }, []);
  /** A dish or exercise to open when the Health page next shows (For you → Make this). */
  const [healthOpenItem, setHealthOpenItem] = useState<{ kind: 'recipe' | 'exercise'; slug: string } | null>(null);
  /** "Start a plan with it": the wizard opens with this on day 1. */
  const [wizardSeed, setWizardSeed] = useState<{ kind: 'recipe' | 'exercise'; slug: string; name: string; course?: string | null } | null>(null);
  /** A library course just started: the Learning room opens Ava on it once it is loaded. */
  const [courseStarting, setCourseStarting] = useState<{ id: string; firstLesson: string | null } | null>(null);
  const [learningInitialTab, setLearningInitialTab] = useState<'courses' | 'my-learning' | 'ava' | null>(null);
  // Multi-week Plans — the library (lightweight summaries) plus the one
  // full plan currently open in the editor. Loaded on dashboard mount.
  const [healthPlans, setHealthPlans] = useState<HealthPlanSummary[]>([]);
  const [healthPlanOpen, setHealthPlanOpen] = useState<HealthPlan | null>(null);
  // Library items checked against their hard rules (Part 1, 11 Nov 2026).
  // Verdicts accumulate by slug; `checked: false` = the last check could not run.
  const [healthSafety, setHealthSafety] = useState<{ results: Record<string, HealthSafetyVerdict>; checked: boolean; rules: boolean }>({ results: {}, checked: true, rules: false });
  // Full data for active, dated plans — feeds the Command Center Today/Week view.
  const [activeHealthPlans, setActiveHealthPlans] = useState<HealthPlan[]>([]);
  // Plan rows that still carry the LIBRARY's name show it in the app's
  // language; rows the person named stay in their words (core
  // health/catalogue-names). Names are fetched once per slug per language.
  const catNamesRef = useRef<{ locale: string; names: CatalogueNames; asked: Set<string> }>({ locale: getLocale(), names: emptyCatalogueNames(), asked: new Set() });
  const withNames = useCallback(<T extends HealthPlan | null>(p: T): T => {
    if (!p) return p;
    if (catNamesRef.current.locale !== getLocale()) {
      catNamesRef.current = { locale: getLocale(), names: emptyCatalogueNames(), asked: new Set() };
    }
    const cur = catNamesRef.current;
    const miss = missingCatalogueSlugs([p], cur.names);
    const exercise = miss.exercise.filter(s => !cur.asked.has(`e:${s}`));
    const recipe = miss.recipe.filter(s => !cur.asked.has(`r:${s}`));
    if (exercise.length || recipe.length) {
      exercise.forEach(s => cur.asked.add(`e:${s}`));
      recipe.forEach(s => cur.asked.add(`r:${s}`));
      post({ type: 'load_catalogue_names', locale: cur.locale, exercise, recipe });
    }
    return applyCatalogueNames(p, cur.names);
  }, []);
  // A language switch re-reads the names for the plans already on screen.
  useEffect(() => {
    setActiveHealthPlans(prev => prev.map(p => withNames(p)));
    setHealthPlanOpen(prev => withNames(prev));
  }, [uiLocale, withNames]);
  // Catalog search results for the plan editor's "+ Add" picker — kept
  // separate from the Health page's grid state. seq drops stale hits.
  const [planExerciseResults, setPlanExerciseResults] = useState<HealthExerciseSummary[]>([]);
  const [planRecipeResults, setPlanRecipeResults] = useState<HealthRecipeSummary[]>([]);
  const [planCatalogSearching, setPlanCatalogSearching] = useState(false);
  const planExSearchSeq = useRef(0);
  const planRecipeSearchSeq = useRef(0);
  // Plan picker — full detail caches keyed by slug. Exercise detail
  // feeds routine pre-fill; recipe detail feeds meal nutrition.
  const [planExerciseDetails, setPlanExerciseDetails] = useState<Record<string, HealthExerciseDetail>>({});
  const [planRecipeDetails, setPlanRecipeDetails] = useState<Record<string, HealthRecipeDetail>>({});
  // Picker pagination — total catalogue count for the current filter.
  const [planExerciseTotal, setPlanExerciseTotal] = useState(0);
  const [planRecipeTotal, setPlanRecipeTotal] = useState(0);
  // Roadmap — fetched from /api/roadmap via the host, single source
  // of truth shared with the public web roadmap, the IDE Roadmap
  // page, and the Hub admin editor.
  const [roadmapThemes, setRoadmapThemes] = useState<RoadmapTheme[]>([]);
  const [roadmapLoading, setRoadmapLoading] = useState(false);
  const handleLoadPaperDetail = useCallback((id: string) => {
    setPaperDetailLoading(true);
    setPaperDetail(null);
    post({ type: 'load_paper_detail', id });
  }, []);
  const handleClearPaperDetail = useCallback(() => {
    setPaperDetail(null);
    setPaperDetailLoading(false);
  }, []);
  // Health handlers — sequence numbers (via refs so they don't trigger
  // re-renders) protect against out-of-order responses. The pre-warm fires
  // on dashboard mount with no filter; if a filter request fires shortly
  // after, both are in flight at once. Without sequencing, the pre-warm
  // response could land second and overwrite the filtered data with the
  // unfiltered slice. Each request bumps the seq; responses with a stale
  // seq are dropped in the message handler below.
  const healthExercisesSeqRef = useRef(0);
  const healthRecipesSeqRef = useRef(0);
  const handleLoadHealthExercises = useCallback((limit?: number, offset?: number, workoutType?: string, q?: string, extra?: { bodyPart?: string; shelf?: string }) => {
    healthExercisesSeqRef.current += 1;
    const seq = healthExercisesSeqRef.current;
    setHealthExercisesLoading(true);
    setHealthExercisesError(false);
    const now = Date.now();
    healthPerfPostTs.set(seq, now);
    console.log(`[health-perf] webview POST load_health_exercises seq=${seq} at ${now} (+${now - HEALTH_PERF_BUNDLE_EVAL}ms since eval)`);
    post({ type: 'load_health_exercises', limit, offset, workoutType, q, seq, locale: getLocale(), ...(extra?.bodyPart ? { bodyPart: extra.bodyPart } : {}), ...(extra?.shelf ? { shelf: extra.shelf } : {}) });
    window.setTimeout(() => setHealthExercisesLoading(false), 15000);
  }, []);
  const handleLoadHealthRecipes = useCallback((limit?: number, offset?: number, course?: string, q?: string, collection?: string, extra?: { collections?: string[]; diets?: string[]; flags?: string[]; cuisines?: string[]; maxTime?: number; shelf?: string; sort?: 'name' }) => {
    healthRecipesSeqRef.current += 1;
    const seq = healthRecipesSeqRef.current;
    setHealthRecipesLoading(true);
    setHealthRecipesError(false);
    const now = Date.now();
    healthPerfPostTs.set(seq, now);
    console.log(`[health-perf] webview POST load_health_recipes seq=${seq} at ${now} (+${now - HEALTH_PERF_BUNDLE_EVAL}ms since eval)`);
    post({ type: 'load_health_recipes', limit, offset, course, collection, q, seq, locale: getLocale(), ...extra });
    window.setTimeout(() => setHealthRecipesLoading(false), 15000);
  }, []);
  const handleLoadHealthExerciseDetail = useCallback((slug: string) => {
    setHealthDetailLoading(true);
    setHealthExerciseDetail(null);
    post({ type: 'load_health_exercise_detail', slug, locale: getLocale() });
    window.setTimeout(() => setHealthDetailLoading(false), 15000);
  }, []);
  const handleLoadHealthRecipeDetail = useCallback((slug: string) => {
    setHealthDetailLoading(true);
    setHealthRecipeDetail(null);
    post({ type: 'load_health_recipe_detail', slug, locale: getLocale() });
    window.setTimeout(() => setHealthDetailLoading(false), 15000);
  }, []);

  // Submission handlers
  const handleLoadHealthTaxonomies = useCallback(() => {
    // Clear stale state so the modal goes back to "Loading…" on retry
    // instead of flickering between failure → success/failure.
    setHealthTaxonomies(null);
    post({ type: 'load_health_taxonomies' });
  }, []);
  const handleSaveHealthProfile = useCallback((profile: HealthProfile) => {
    // Their rules changed: every earlier verdict is stale. Clear them so the
    // wizard asks again against the new rules.
    setHealthSafety({ results: {}, checked: true, rules: false });
    // Optimistic update — the host echoes back the saved state and
    // we'll reconcile if the echo differs.
    setHealthProfile(profile);
    post({ type: 'save_health_profile', profile });
  }, []);
  const handleSaveGeneralProfile = useCallback((profile: GeneralProfile) => {
    setGeneralProfile(profile);
    post({ type: 'save_general_profile', profile });
  }, []);
  // The Command Centre's click-to-edit name writes the same profile field.
  const handleRenameUser = useCallback((name: string | null) => {
    setGeneralProfile((prev) => {
      const next: GeneralProfile = {
        ...(prev ?? { schema_version: 1, sex: null, date_of_birth: null, height_cm: null, weight_kg: null, body_fat_pct: null, units: 'metric' }),
        display_name: name,
        updated_at: new Date().toISOString(),
      };
      post({ type: 'save_general_profile', profile: next });
      return next;
    });
  }, []);
  // Multi-week Plans — single open, save (upsert), delete. The library
  // list loads via the dashboard-mount pre-warm.
  const handleOpenHealthPlan = useCallback((id: string) => {
    post({ type: 'load_health_plan', id });
  }, []);
  const handleAssistDay = useCallback((args: {
    planType: HealthPlanType; goal: string | null; day: HealthPlanDay; week: HealthPlanDay[];
    instruction: string; date: string | null;
  }) => {
    setDayAssistBusy(true);
    setDayAssistError(null);
    setDayAssistProposal(null);
    post({ type: 'generate_health_day', ...args });
  }, []);
  const handleDiscardDayAssist = useCallback(() => {
    setDayAssistProposal(null);
    setDayAssistError(null);
  }, []);
  const handleLoadTrainingSessions = useCallback((from: string, to: string) => {
    post({ type: 'load_training_sessions', from, to });
  }, []);
  const handleLoadTrainingSession = useCallback((id: string) => {
    setOpenSession(null);
    post({ type: 'load_training_session', id });
  }, []);
  const handleSaveTrainingSession = useCallback((session: unknown) => {
    post({ type: 'save_training_session', session });
  }, []);
  const handleLoadCuratedPlans = useCallback(() => {
    setCuratedLoading(true);
    setCuratedError(null);
    post({ type: 'load_curated_plans' });
  }, []);
  const handleLoadCuratedPlan = useCallback((id: string) => {
    setCuratedDetail(null);
    setCuratedDetailLoading(true);
    post({ type: 'load_curated_plan', id });
  }, []);
  /**
   * Save the copy, then report the start.
   *
   * In that order, and the report is fire-and-forget: a counter must never be
   * the reason somebody's plan fails to start. The plan is already theirs by
   * the time the network is touched.
   */
  const handleStartCuratedPlan = useCallback((plan: HealthPlan, curatedId: string) => {
    post({ type: 'save_health_plan', plan });
    post({ type: 'curated_plan_started', id: curatedId });
  }, []);
  const handleSaveHealthPlan = useCallback((plan: HealthPlan) => {
    post({ type: 'save_health_plan', plan });
  }, []);
  const handleDeleteHealthPlan = useCallback((id: string) => {
    post({ type: 'delete_health_plan', id });
  }, []);
  const handleCloseHealthPlan = useCallback(() => {
    setHealthPlanOpen(null);
  }, []);
  // Plan editor catalog picker — searches the exercise / recipe library.
  const handleSearchPlanExercises = useCallback((o: LibrarySearch) => {
    planExSearchSeq.current += 1;
    setPlanCatalogSearching(true);
    post({ type: 'search_plan_exercises', q: o.q, offset: o.offset, workoutType: o.category ?? undefined, bodyPart: o.bodyPart ?? undefined, shelf: o.shelf ?? undefined, seq: planExSearchSeq.current });
  }, []);
  const handleSearchPlanRecipes = useCallback((o: LibrarySearch) => {
    planRecipeSearchSeq.current += 1;
    setPlanCatalogSearching(true);
    post({ type: 'search_plan_recipes', q: o.q, offset: o.offset, course: o.category ?? undefined, shelf: o.shelf ?? undefined, cuisines: o.cuisines, seq: planRecipeSearchSeq.current });
  }, []);
  const handleLoadPlanExerciseDetail = useCallback((slug: string) => {
    post({ type: 'load_plan_exercise_detail', slug });
  }, []);
  const handleLoadPlanRecipeDetail = useCallback((slug: string) => {
    post({ type: 'load_plan_recipe_detail', slug });
  }, []);
  const handleReadPaperWithAva = useCallback((paper: LibraryPaper) => {
    post({ type: 'read_paper_with_ava', paper });
    // Switch the dashboard to the Chat page so the user lands on the
    // conversation Ava is about to start instead of staring at the
    // Library tab while the primer fires off-screen.
    setPagePersist('chat');
  }, []);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Release notes state
  const [releases, setReleases] = useState<ReleaseNote[]>([]);
  // Library state
  const [libraryImages, setLibraryImages] = useState<LibraryImage[]>([]);
  const [libraryProjectRoot, setLibraryProjectRoot] = useState('');
  const [libraryHasFolder, setLibraryHasFolder] = useState(true);
  // Creative gallery (~/.ava/users/<id>/creative) — what the Assets tab shows.
  const [libraryLocalCreative, setLibraryLocalCreative] = useState<CreativeAsset[]>([]);
  // Whole-footprint storage scan (~/.ava by category) — powers the storage bar
  // in the Command Center header and the Library. Refreshed on those pages.
  const [storageScan, setStorageScan] = useState<StorageScan | null>(null);
  // What the user's projects folder costs. Cached by the host — arrives
  // alongside the scan, and only re-measured when explicitly asked for.
  const [projectsUsage, setProjectsUsage] = useState<ProjectsUsage | null>(null);
  const [announcement, setAnnouncement] = useState<string[]>([]);
  // Non-blocking loading indicator. The Library grid renders whatever
  // it has immediately and shows an inline loading pill alongside while
  // the gallery read is in flight. Hard 15s safety timeout
  // makes sure the indicator can't get stuck if a response is missed —
  // 15s is comfortably above apiFetch's 10s network timeout, so any
  // legitimate fetch will resolve via the response handler first.
  const [libraryAssetsLoading, setLibraryAssetsLoading] = useState(false);
  const libraryLoadingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const beginLibraryLoad = useCallback(() => {
    setLibraryAssetsLoading(true);
    if (libraryLoadingTimeoutRef.current) clearTimeout(libraryLoadingTimeoutRef.current);
    libraryLoadingTimeoutRef.current = setTimeout(() => {
      setLibraryAssetsLoading(false);
      libraryLoadingTimeoutRef.current = null;
    }, 15_000);
  }, []);
  // Stable ref for Library's Assets/Documents reload button. The
  // Library component has a useEffect that depends on this — inline
  // arrow at the JSX call site would refire that effect every render
  // and cause the loading pill to flicker. Declared here, after
  // beginLibraryLoad, so the dep reference is in scope.
  const handleReloadAssets = useCallback(() => {
    beginLibraryLoad();
    post({ type: 'load_local_creative' });  // Assets tab
  }, [beginLibraryLoad]);
  const finishLibraryLoad = useCallback(() => {
    setLibraryAssetsLoading(false);
    if (libraryLoadingTimeoutRef.current) {
      clearTimeout(libraryLoadingTimeoutRef.current);
      libraryLoadingTimeoutRef.current = null;
    }
  }, []);
  // Personality state
  const [personalityData, setPersonalityData] = useState<PersonalityData | null>(() => {
    try { const saved = localStorage.getItem('ava-dash-personality'); return saved ? JSON.parse(saved) : null; } catch { return null; }
  });
  // Avatar state
  const [avatarDataUrl, setAvatarDataUrl] = useState('');
  // Task calendar dates
  const [taskDates, setTaskDates] = useState<string[]>([]);
  // What is rendering right now — fed by the host, rendered in the nav rail.
  const [generationJobs, setGenerationJobs] = useState<GenerationJobLite[]>([]);
  // Overview widget state
  const [weatherData, setWeatherData] = useState<{ location: string; temp_c: number; condition: string; emoji: string; humidity: number; wind_kmph: number; forecast: Array<{ date: string; day: string; max_c: number; min_c: number; condition: string; emoji: string }> } | null>(null);
  const [newsArticles, setNewsArticles] = useState<Array<{ title: string; category: string; reading_time: number; slug: string; date: string }>>([]);
  const [latestRelease, setLatestRelease] = useState<{ version: string; title: string; published_at: string } | null>(null);
  // Audit log state
  const [auditLog, setAuditLog] = useState<Array<{ timestamp: string; toolName: string; category: string; riskLevel: string; approvalMethod: string; status: string; argsSummary: string; fullArgs?: Record<string, unknown>; result?: string }>>([]);
  // Findings are computed host-side by the shared @ava/core/audit engine and
  // sent alongside the entries; the audit view localises each from its `kind`.
  const [auditFindings, setAuditFindings] = useState<any[]>([]);
  // Article reader state
  const [activeArticle, setActiveArticle] = useState<FullArticle | null>(null);
  const [activeArticleRelated, setActiveArticleRelated] = useState<RelatedArticle[]>([]);
  const [articleLoading, setArticleLoading] = useState(false);

  // ── Page load-state signals ─────────────────────────────────────────────
  // A data source is "loaded" once its first `*_loaded` message arrives.
  // Pages read this to tell "still loading" apart from "loaded and
  // genuinely empty" — the difference between showing a skeleton and an
  // empty state. Every ExtToDashboard message whose type ends in
  // `_loaded` auto-registers in handleMessage, so no per-handler wiring
  // is needed. Key = the message type with the `_loaded` suffix stripped
  // (e.g. 'tasks', 'weather', 'journal_day').
  const [loadedSources, setLoadedSources] = useState<Set<string>>(() => new Set());
  const isLoaded = useCallback(
    (source: string) => loadedSources.has(source),
    [loadedSources],
  );

  // ── Sidebar loading spinner ───────────────────────────────────────────────
  //
  // Clicking a nav item used to be silent. The highlight moved, which says
  // WHICH page you are on, and nothing said anything was still happening — so a
  // page that took a few seconds to fill looked like a page that had finished
  // and was empty.
  //
  // Each nav item waits on the sources it actually needs, from the same
  // loadedSources registry above. Nothing new is tracked and nothing is timed:
  // the spinner stops because the data arrived, not because a timer expired.
  //
  // A revisit shows no spinner — the sources are already in the set, so the
  // cached data renders at once and there is nothing to wait for. That is
  // correct: the spinner answers "is anything coming?", and on a revisit it
  // already came.
  //
  // ONLY pages that actually request something on navigation belong here, and
  // only the sources they really ask for. I first listed `planner` and `memory`
  // and both were wrong — neither requests anything when you navigate to it, so
  // each would have spun for the full eight seconds, every time, saying work was
  // happening when none was. Checked against the `[page]` effect below rather
  // than assumed. If you add a page here, find its post() first.
  const NAV_WAITS_ON: Record<string, string[]> = {
    // Fires load_tasks, load_weather, load_news, load_memories and more — but
    // waits only on tasks, which is a LOCAL read and therefore always arrives.
    // Weather and news are network calls that simply never land when offline,
    // and a spinner that depends on them would run to its cap on every visit
    // for anyone without a connection.
    overview: ['tasks_loaded'],
    // load_library, load_local_creative, load_library_paths.
    library: ['library_loaded', 'library_paths_loaded'],
    // load_active_health_plans + load_health_plans.
    health: ['active_health_plans_loaded', 'health_plans_loaded'],
    // load_conversations. (The Usage tab reads ~/.ava/usage itself.)
    history: ['conversations_loaded'],
    // help is deliberately absent too: it only asks for the roadmap, a network
    // call that can fail silently. It used to wait on support_tickets_loaded,
    // which nothing has sent since tickets retired (1 Nov 2026) — so every
    // visit to Help spun for the full eight seconds.
    //
    // Deliberately absent: chat is live; account renders from state already in
    // hand; planner and memory request nothing on arrival — their data is loaded
    // elsewhere, so there is nothing for a spinner to wait on.
  };

  // Give up after this long. A spinner that never stops is a worse lie than no
  // spinner: it says "still coming" about something that failed silently.
  const NAV_SPINNER_CAP_MS = 8000;
  const [navSpinnerSince, setNavSpinnerSince] = useState<number>(() => Date.now());
  const [navSpinnerExpired, setNavSpinnerExpired] = useState(false);

  useEffect(() => {
    setNavSpinnerSince(Date.now());
    setNavSpinnerExpired(false);
  }, [page]);

  useEffect(() => {
    if (navSpinnerExpired) return;
    const timer = setTimeout(() => setNavSpinnerExpired(true), NAV_SPINNER_CAP_MS);
    return () => clearTimeout(timer);
  }, [navSpinnerSince, navSpinnerExpired]);

  const navLoadingPage = (() => {
    if (navSpinnerExpired) return null;
    const waits = NAV_WAITS_ON[page];
    if (!waits || waits.length === 0) return null;
    return waits.some((src) => !loadedSources.has(src)) ? page : null;
  })();

  // ── Local-first persistence ─────────────────────────────────────────────
  useEffect(() => { try { localStorage.setItem('ava-dash-tasks', JSON.stringify(tasks)); } catch {} }, [tasks]);
  // Always persist (incl. an empty list) so deleting the last course clears the
  // cache — the old `length > 0` guard left a stale course that re-appeared.
  useEffect(() => { try { localStorage.setItem('ava-dash-learning', JSON.stringify(learningCurriculums)); } catch {} }, [learningCurriculums]);
  useEffect(() => { if (journalDay) { try { localStorage.setItem(`ava-dash-journal-${selectedJournalDate}`, JSON.stringify(journalDay)); } catch {} } }, [journalDay, selectedJournalDate]);
  // Settings → Advanced can replay the welcome tour on demand.
  useEffect(() => {
    const show = () => setOnboarding('full');
    window.addEventListener('ava-show-welcome', show);
    return () => window.removeEventListener('ava-show-welcome', show);
  }, []);
  useEffect(() => { if (personalityData) { try { localStorage.setItem('ava-dash-personality', JSON.stringify(personalityData)); } catch {} } }, [personalityData]);

  // "Ask Ava" from the docs page — the question is stashed in localStorage by
  // DocumentationPage; we just navigate to chat, which reads it on mount.
  useEffect(() => {
    const onAsk = () => setPagePersist('chat');
    window.addEventListener('ava-ask-docs', onAsk);
    return () => window.removeEventListener('ava-ask-docs', onAsk);
  }, []);

  const handleMessage = useCallback((event: MessageEvent) => {
    // Ignore messages from unexpected origins (e.g. browser extensions)
    // Accept vscode-webview:// and vscode-file:// (Electron/WebView2 on Windows)
    if (event.origin && !event.origin.startsWith('vscode-webview://') && !event.origin.startsWith('vscode-file://')) return;
    const msg = event.data as ExtToDashboardMessage;

    // Route chat-stream messages by lane so the main chat and the Ava Health
    // & Fitness room never cross-render. The host stamps every outbound message
    // with its turn's lane (default 'main'). Health-lane turns go only to the
    // health surface; everything else (incl. shared setup like chat_init) goes
    // to the main chat — and ALSO to the health surface so it has the same
    // model/account context. Each surface still filters CHAT_MESSAGE_TYPES.
    const lane = (msg as { lane?: 'main' | 'health' | 'learning' | 'design' | 'brainstorm' }).lane;
    // The host remaps init → chat_init and platform_status → chat_platform_status
    // before they reach the dashboard, so those are the only setup types seen
    // here. Mirror them to the room surfaces so their chats have model/account
    // context too — and cache the latest of each so a room mounted later (when
    // the user first opens Health / Learning) gets them replayed on registration.
    const isChatSetup = msg.type === 'chat_init';
    if (isChatSetup) lastChatSetupRef.current.set(msg.type, msg);
    // Cache the latest MAIN-lane restore/reset so a late-mounting chat can replay
    // it on registration (see registerChatDispatch). Room-lane messages carry a
    // lane tag and are handled by their own surfaces, so only cache untagged ones.
    if ((msg.type === 'conversation_loaded' || msg.type === 'chat_cleared') && !lane) {
      lastRestoreRef.current = msg;
    }
    // A restored thread carries the room it came from. Route it there rather
    // than letting it fall through to the main chat, which is where every
    // restore used to land regardless of where it was written.
    if (msg.type === 'conversation_loaded' && msg.surface && msg.surface !== 'main') {
      const to = msg.surface === 'health' ? healthChatDispatchRef
        : msg.surface === 'learning' ? learningChatDispatchRef
        : msg.surface === 'brainstorm' ? brainstormChatDispatchRef
        : designChatDispatchRef;
      // Queue it when the room has not mounted yet rather than dropping it on
      // the floor — that silent drop is what left the Ava tab open and empty.
      if (to.current) to.current(msg);
      // A room reopening its own chat asks again next time it opens; only a chat
      // the user picked has to wait for the room.
      else if (msg.auto) return;
      else pendingRoomRestoreRef.current.set(msg.surface, msg);
      // Put them on the tab the thread is in — but ONLY when they are actually
      // here for it.
      //
      // This used to fire on every health restore, including the automatic
      // restore-last at startup, and it ARMS a tab without navigating. So if
      // the last conversation was a health one, the request sat primed until
      // the next time you clicked into Nutrition & Fitness — and that landed
      // you on Ava instead of Plans, every single session, for a thread you
      // opened hours ago.
      //
      // Opening a conversation from History navigates to the page FIRST, so by
      // the time the load arrives we are already on health and this is right.
      // The startup restore arrives while you are somewhere else entirely, and
      // now leaves the tab alone.
      if (msg.surface === 'health' && !msg.auto && pageRef.current === 'health') setHealthInitialTab('ava');
      return;
    }
    // Keep the Design Studio top-bar model state in sync.
    if (msg.type === 'chat_init') {
      setDesignModel({ models: msg.models, activeModel: msg.activeModel, needsSetup: msg.needsSetup });
    } else if (msg.type === 'model_switched') {
      // Same staleness, same fix: this top bar tracked chat_init and nothing
      // after it.
      setDesignModel(s => ({ ...s, activeModel: msg.modelId }));
    }
    // A MODEL SWITCH IS SHARED STATE, NOT TURN TRAFFIC.
    //
    // The lane split exists so a health turn's stream deltas cannot leak into
    // the main chat. But the host stamps every outbound message with the
    // current lane, and `activeLane` resets to 'main' the moment a turn ends —
    // so a switch made BETWEEN turns always went out as lane:'main'. Routed
    // strictly, it reached the main chat alone and every room's picker stayed
    // frozen on whatever chat_init gave it at mount: the UI naming one model
    // while another was actually running.
    //
    // So it goes to every surface. Only the one in view says so out loud —
    // announcing it in rooms nobody is looking at turns a fact into a pile of
    // stale notices at the top of a room opened hours later.
    if (msg.type === 'model_switched') {
      const here = page === 'health' ? 'health' : page === 'learning-room' ? 'learning' : page === 'brainstorm' ? 'brainstorm' : null;
      const say = (target: 'main' | 'health' | 'learning' | 'design' | 'brainstorm') =>
        ({ ...msg, announce: target === (here ?? 'main') });
      chatDispatchRef.current?.(say('main'));
      healthChatDispatchRef.current?.(say('health'));
      learningChatDispatchRef.current?.(say('learning'));
      designChatDispatchRef.current?.(say('design'));
      brainstormChatDispatchRef.current?.(say('brainstorm'));
      return;
    }
    if (lane === 'health') {
      healthChatDispatchRef.current?.(msg);
    } else if (lane === 'learning') {
      learningChatDispatchRef.current?.(msg);
      // When a learning turn settles, refresh the course state so the course-path
      // sidebar + My Courses + the active course (and any just-created course)
      // reflect the progress Ava made in chat.
      if (msg.type === 'done') { post({ type: 'load_learning' }); post({ type: 'load_learning_profile' }); }
    } else if (lane === 'design') {
      designChatDispatchRef.current?.(msg);
    } else if (lane === 'brainstorm') {
      brainstormChatDispatchRef.current?.(msg);
    } else {
      chatDispatchRef.current?.(msg);
      if (isChatSetup) { healthChatDispatchRef.current?.(msg); learningChatDispatchRef.current?.(msg); designChatDispatchRef.current?.(msg); brainstormChatDispatchRef.current?.(msg); }
    }

    // Auto-register every data source the moment its first load lands —
    // powers the per-page skeleton / empty-state distinction.
    if (typeof msg.type === 'string' && msg.type.endsWith('_loaded')) {
      const src = msg.type.slice(0, -'_loaded'.length);
      setLoadedSources(prev => (prev.has(src) ? prev : new Set(prev).add(src)));
    }

    switch (msg.type) {
      case 'show_welcome':
        setOnboarding('full');
        break;
      // A deep link from the sidebar. A primer on the Brainstorm room starts a new brainstorm with it.
      case 'open_page':
        if (msg.page === 'brainstorm' && msg.primer) setBrainstormPrimer(msg.primer);
        // The sidebar's Creative Studio hand-off: its room, and the request as the first message.
        if (msg.page === 'creative-studio' && (msg.room || msg.primer)) {
          openStudioWith(msg.room, msg.primer);
          break;
        }
        setPagePersistRef.current(msg.page);
        break;
      case 'locale_strings':
        // null means the host looked and found no file — loadStrings leaves us
        // on English rather than retrying.
        loadStrings(msg.locale, msg.strings);
        break;

      case 'settings_changed':
        setSettings(msg.settings);
        break;

      case 'init':
        setSettings(msg.settings);
        // The host's language wins: it is the Ava setting, or VS Code's
        // language on "auto". The dashboard used to go by its own storage or
        // the browser's language and could disagree with everything else.
        if (msg.locale && msg.locale !== getLocale()) {
          initLocale(msg.locale)
            .then(() => {
              const want = pendingLocaleRequest();
              if (want) post({ type: 'request_locale_strings', locale: want });
            })
            .catch(() => {});
        }
        setProviderKeys(msg.providerKeys);
        setOnboarding(msg.onboarding ?? null);
        setConsentAccepted(!!msg.consentAccepted);
        localStorage.removeItem('ava-platform-key');
        // Working hours are the extension's (and the IDE's, via ~/.ava) — the
        // clock reads this page's storage, so bring it in line before it renders.
        if (msg.workingHours) {
          try {
            localStorage.setItem('ava-work-start', String(msg.workingHours.start));
            localStorage.setItem('ava-work-end', String(msg.workingHours.end));
          } catch { /* storage off */ }
        }
        setInitialized(true);
        // The avatar now arrives WITH init — one message, no round trip to
        // fail. The explicit request stays as a belt-and-braces retry for a
        // host that predates this.
        {
          const withInit = (msg as unknown as { userAvatar?: string }).userAvatar;
          if (withInit) setAvatarDataUrl(withInit);
          else post({ type: 'load_avatar' });
        }
        break;
      case 'provider_keys_updated':
        setProviderKeys(msg.providerKeys);
        break;
      // Settings and the sidebar key block test keys too; onboarding shows its
      // own verdict inline, these two surface a refusal here.
      case 'provider_key_tested':
        if (msg.result.status === 'invalid' && !onboardingRef.current) {
          setErrorMsg(msg.result.message);
          setTimeout(() => setErrorMsg(null), 8000);
        }
        break;
      case 'conversations_loaded':
        setConversations(msg.conversations);
        setConversationsLoading(false);
        break;
      case 'conversation_deleted':
        setConversations((prev) => prev.filter((c) => c.id !== msg.id));
        for (const room of msg.rooms ?? []) forgetRoomChat(room);
        break;
      // Task messages
      case 'tasks_loaded':
        // The store is the source of truth — REPLACE, don't merge. The old
        // merge kept any previous task whose id wasn't in the new set, so once
        // the store was emptied the stale entries lived forever as ghosts that
        // couldn't be deleted (not in the store) or cleared.
        setTasks(msg.tasks);
        setTaskProject(msg.projectName ?? null);
        break;
      case 'session_tasks_updated':
        setSessionTasks(msg.tasks);
        break;
      case 'task_upserted':
        setTasks((prev) => {
          const idx = prev.findIndex((t) => t.id === msg.task.id);
          if (idx >= 0) {
            const updated = [...prev];
            updated[idx] = msg.task;
            return updated;
          }
          return [msg.task, ...prev];
        });
        break;
      case 'task_deleted':
        setTasks((prev) => prev.filter((t) => t.id !== msg.id));
        break;
      case 'journal_day_loaded':
        setJournalDay(msg.day);
        break;
      case 'journal_month_loaded':
        setJournalYear(msg.year);
        setJournalMonth(msg.month);
        setJournalMonthEntries(msg.entries);
        break;
      case 'journal_summaries_loaded':
        setJournalSummaries(msg.summaries);
        break;
      case 'journal_kinds_loaded':
        setJournalKinds(msg.kinds);
        break;
      case 'journal_search_results':
        setJournalSearchHits(msg.hits);
        break;
      case 'journal_year_summaries':
        if (msg.year === journalYear) setJournalYearSummaries(msg.summaries);
        break;
      case 'journal_changed': {
        // A local entry was added/updated/deleted — refresh the views that
        // could have changed: the month list, that day, calendar dots, heatmap.
        post({ type: 'load_journal_month', year: journalYear, month: journalMonth });
        post({ type: 'load_journal_day', date: msg.date });
        post({ type: 'load_journal_year', year: journalYear });
        const from = `${journalYear}-${String(journalMonth).padStart(2, '0')}-01`;
        const last = new Date(journalYear, journalMonth, 0).getDate();
        const to = `${journalYear}-${String(journalMonth).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
        post({ type: 'load_journal_summaries', from, to });
        break;
      }
      case 'learning_loaded':
        // The host reads the LOCAL learning.json (the single source of truth —
        // learning is local-only). Replace wholesale; never merge in cached
        // curricula, or a deleted course re-appears from the stale cache.
        setLearningCurriculums(msg.curriculums);
        break;
      case 'curriculum_deleted':
        setLearningCurriculums(prev => prev.filter(c => c.id !== msg.id));
        break;
      case 'learning_profile_loaded':
        setLearnerProfilePayload(msg.payload);
        break;
      case 'library_paths_loaded':
        setLibraryPaths(msg.paths);
        setLibraryLoading(false);
        break;
      // What the server said about a rating. Previously this message was
      // posted by the host and nothing anywhere listened for it, so the user
      // got no confirmation and no error — the click simply disappeared.
      case 'content_rated':
        setContentRatings(prev => ({
          ...prev,
          [`${msg.subjectType}:${msg.subjectId}`]: {
            yourRating: msg.rating,
            averageRating: msg.averageRating ?? null,
            ratingCount: msg.ratingCount ?? 0,
            error: msg.error,
          },
        }));
        break;
      case 'library_path_rated':
        setContentRatings(prev => ({
          ...prev,
          [`course:${msg.pathId}`]: {
            yourRating: msg.rating,
            averageRating: msg.averageRating ?? null,
            ratingCount: msg.ratingCount ?? 0,
            error: msg.error,
          },
        }));
        break;
      case 'library_path_detail_loaded':
        setLibraryPathDetail(msg.path);
        break;
      case 'papers_loaded':
        setPapersByTab(prev => ({ ...prev, [msg.tab]: msg.papers }));
        setPapersTabLoading(prev => ({ ...prev, [msg.tab]: false }));
        break;
      case 'papers_search_results':
        setPaperSearchResults(msg.papers);
        setPaperSearchQuery(msg.query);
        setPaperSearchLoading(false);
        break;
      case 'paper_detail_loaded':
        // Null = host couldn't find the row (curated paper deleted, or
        // the id was an OpenAlex result with no DB record). Modal falls
        // back to the slim list-row data in that case.
        setPaperDetail(msg.paper);
        setPaperDetailLoading(false);
        break;
      case 'health_exercises_loaded': {
        const postedAt = msg.seq != null ? healthPerfPostTs.get(msg.seq) : undefined;
        const rt = postedAt != null ? Date.now() - postedAt : null;
        console.log(`[health-perf] webview RECV health_exercises_loaded seq=${msg.seq} count=${msg.exercises.length} roundtrip=${rt}ms stale=${msg.seq != null && msg.seq !== healthExercisesSeqRef.current}`);
        // Drop stale responses — only the most recent request wins. This
        // is the fix for "filter chip click doesn't update the list":
        // pre-warm fires with no filter on mount, filter click fires
        // shortly after; either order is possible at the network layer,
        // and without sequencing the pre-warm could land second and
        // overwrite filtered results. Untagged responses (legacy or
        // safety-fallbacks) always apply.
        if (msg.seq != null && msg.seq !== healthExercisesSeqRef.current) {
          break;
        }
        setHealthExercises(msg.exercises);
        setHealthExercisesTotal(msg.total);
        setHealthExercisesOffset(msg.offset);
        setHealthExercisesLoading(false);
        setHealthExercisesError(msg.error ?? false);
        break;
      }
      case 'health_recipes_loaded': {
        const postedAt = msg.seq != null ? healthPerfPostTs.get(msg.seq) : undefined;
        const rt = postedAt != null ? Date.now() - postedAt : null;
        console.log(`[health-perf] webview RECV health_recipes_loaded seq=${msg.seq} count=${msg.recipes.length} roundtrip=${rt}ms stale=${msg.seq != null && msg.seq !== healthRecipesSeqRef.current}`);
        if (msg.seq != null && msg.seq !== healthRecipesSeqRef.current) {
          break;
        }
        setHealthRecipes(msg.recipes);
        setHealthRecipesTotal(msg.total);
        setHealthRecipesOffset(msg.offset);
        setHealthRecipesLoading(false);
        setHealthRecipesError(msg.error ?? false);
        break;
      }
      case 'health_exercise_detail_loaded':
        setHealthExerciseDetail(msg.exercise);
        setHealthDetailLoading(false);
        break;
      case 'health_recipe_detail_loaded':
        setHealthRecipeDetail(msg.recipe);
        setHealthDetailLoading(false);
        break;
      case 'health_taxonomies_loaded':
        setHealthTaxonomies(msg.taxonomies);
        break;
      case 'health_day_generated':
        setDayAssistBusy(false);
        if (msg.ok && msg.day) {
          setDayAssistProposal({
            day: msg.day,
            note: msg.note ?? '',
            unverifiable: msg.unverifiable_allergens ?? [],
          });
        } else {
          setDayAssistError(msg.error ?? 'Unknown error');
        }
        break;
      case 'training_sessions_loaded':
        setTrainingSessions(msg.sessions);
        break;
      case 'training_session_loaded':
        setOpenSession(msg.session);
        break;
      case 'training_session_saved':
        // Refresh the window around today so the day drawer's marker updates
        // without the caller having to know which range is on screen.
        post({ type: 'load_training_sessions', from: '2000-01-01', to: '2100-01-01' });
        break;
      case 'results_import':
        setResultsUi({ results: msg.results, payload: msg.payload, failed: !msg.results });
        break;
      case 'results_saved':
        setResultsUi((prev) => (prev ? { ...prev, saving: false, saved: msg.ok, failed: !msg.ok } : prev));
        if (msg.ok) post({ type: 'load_active_health_plans' });
        // Something to step up → the saved screen becomes "Saved. Next time?".
        if (msg.ok && msg.progression) { setResultsUi(null); setNextTime({ offer: msg.progression }); }
        break;
      case 'progression_loaded':
        if (msg.progression) setNextTime({ offer: msg.progression });
        break;
      case 'progression_applied':
        setNextTime(null);
        break;
      case 'for_you_loaded':
        setForYou(msg.result);
        break;
      case 'curated_plan_refs_loaded':
        setCuratedRefs(prev => ({ ...prev, ...msg.refs }));
        break;
      case 'curated_plans_loaded':
        setCuratedPlans(msg.plans);
        setCuratedLoading(false);
        setCuratedError(null);
        break;
      case 'curated_plans_failed':
        setCuratedLoading(false);
        // Named, not swallowed: an empty shelf and an unreachable one look
        // identical otherwise, and only one of them is worth retrying.
        setCuratedError(msg.error);
        break;
      case 'curated_plan_loaded':
        setCuratedThumbnails(msg.thumbnails ?? {});
        setCuratedDetail(msg.plan);
        setCuratedDetailLoading(false);
        break;
      case 'curated_plan_failed':
        setCuratedDetailLoading(false);
        break;
      case 'shopping_state_loaded':
        setShoppingState(msg.state);
        break;
      case 'health_profile_loaded':
        setHealthProfile(msg.profile);
        break;
      case 'health_profile_saved':
        // Host's echo — reconcile in case the saved shape was
        // normalised (e.g. updated_at stamped server-side).
        setHealthProfile(msg.profile);
        break;
      case 'general_profile_loaded':
        setGeneralProfile(msg.profile);
        break;
      case 'general_profile_saved':
        setGeneralProfile(msg.profile);
        break;
      case 'profile_overview_loaded':
        setProfileOverview(msg.sections);
        break;
      case 'health_plans_loaded':
        setHealthPlans(msg.plans);
        break;
      case 'active_health_plans_loaded':
        setActiveHealthPlans((msg.plans as HealthPlan[]).map(p => withNames(p)));
        break;
      case 'health_plan_loaded':
        setHealthPlanOpen(withNames(msg.plan));
        break;
      case 'catalogue_names_loaded': {
        // A reply for a language we have since left is stale.
        if (msg.locale !== catNamesRef.current.locale) break;
        const names = mergeCatalogueNames(catNamesRef.current.names, msg.names);
        catNamesRef.current.names = names;
        setActiveHealthPlans(prev => prev.map(p => applyCatalogueNames(p, names)));
        setHealthPlanOpen(prev => (prev ? applyCatalogueNames(prev, names) : prev));
        break;
      }
      case 'health_safety_result':
        // A failed check answers nothing: keep the same results object, or every
        // screen waiting on it would ask again at once, forever, while offline.
        setHealthSafety(prev => ({
          results: Object.keys(msg.results).length ? { ...prev.results, ...msg.results } : prev.results,
          checked: msg.checked, rules: msg.rules,
        }));
        break;
      case 'health_plan_saved':
        setHealthPlans(msg.plans);
        // Only refresh the plan if its editor is already open — never OPEN it.
        // A silent day-view edit autosaves through here; it must not pop the
        // full PlanBuilder over the day view.
        setHealthPlanOpen(prev => (prev && prev.id === msg.plan.id ? withNames(msg.plan) : prev));
        post({ type: 'load_active_health_plans' });
        break;
      case 'health_plan_deleted':
        setHealthPlans(msg.plans);
        setHealthPlanOpen(prev => (prev && prev.id === msg.id ? null : prev));
        post({ type: 'load_active_health_plans' });
        break;
      case 'plan_exercises_searched':
        if (msg.seq !== planExSearchSeq.current) break;
        setPlanExerciseResults(msg.exercises);
        setPlanExerciseTotal(msg.total);
        setPlanCatalogSearching(false);
        break;
      case 'plan_recipes_searched':
        if (msg.seq !== planRecipeSearchSeq.current) break;
        setPlanRecipeResults(msg.recipes);
        setPlanRecipeTotal(msg.total);
        setPlanCatalogSearching(false);
        break;
      case 'plan_exercise_detail_loaded': {
        const ex = msg.exercise;
        if (ex) setPlanExerciseDetails(prev => ({ ...prev, [msg.slug]: ex }));
        break;
      }
      case 'plan_recipe_detail_loaded': {
        const rec = msg.recipe;
        if (rec) setPlanRecipeDetails(prev => ({ ...prev, [msg.slug]: rec }));
        break;
      }
      case 'roadmap_loaded':
        // Empty themes = network/upstream failure; the Roadmap surface
        // shows an "empty roadmap" state, not a broken loader.
        setRoadmapThemes(msg.themes);
        setRoadmapLoading(false);
        break;
      case 'library_path_forked':
        // Refresh learning list to show the new curriculum
        post({ type: 'load_learning' });
        if (msg.intent === 'start') setCourseStarting({ id: msg.curriculumId, firstLesson: msg.firstLesson });
        break;
      case 'task_dates_loaded':
        setTaskDates(msg.dates);
        break;
      case 'releases_loaded':
        setReleases(msg.releases);
        break;
      case 'library_loaded':
        setLibraryImages(msg.images);
        setLibraryProjectRoot(msg.projectRoot);
        setLibraryHasFolder(msg.hasFolder ?? true);
        break;
      case 'local_creative_loaded':
        setLibraryLocalCreative(msg.assets);
        finishLibraryLoad();
        break;
      case 'storage_scan_loaded':
        setStorageScan(msg.scan);
        break;
      case 'projects_usage_loaded':
        setProjectsUsage(msg.usage);
        break;
      case 'announcement_loaded':
        setAnnouncement(Array.isArray(msg.messages) ? msg.messages : []);
        break;
      case 'library_image_deleted':
        setLibraryImages(prev => prev.filter(i => i.path !== msg.path));
        break;
      case 'creative_asset_created': {
        // Agent generated a creative asset — register in Creative Studio's local store
        const asset = (msg as any).asset;
        if (asset) {
          try {
            const saved = localStorage.getItem('ava-creative-assets');
            const assets = saved ? JSON.parse(saved) : [];
            assets.unshift({
              id: `${asset.type}_${Date.now()}`,
              type: asset.type,
              asset_type: asset.type,
              title: asset.path?.split(/[/\\]/).pop() || 'Untitled',
              prompt: asset.prompt || '',
              url: asset.dataUri || (asset.absolutePath ? `file://${asset.absolutePath}` : ''),
              created_at: new Date().toISOString(),
              path: asset.path,
              size: asset.size,
            });
            localStorage.setItem('ava-creative-assets', JSON.stringify(assets));
            // Signal open Creative Studio pages to re-read localStorage —
            // the native 'storage' event only fires cross-tab, not in the
            // tab that wrote, so we need our own bus.
            window.dispatchEvent(new CustomEvent('ava-creative-assets-updated'));
          } catch { /* quota */ }
          // Also trigger a library refresh so the Library page picks it up
          post({ type: 'load_library' } as any);
        }
        break;
      }
      // Avatar messages
      case 'avatar_loaded':
        setAvatarDataUrl(msg.dataUrl);
        break;
      case 'avatar_saved':
        setAvatarDataUrl(msg.dataUrl);
        break;
      case 'avatar_removed':
        setAvatarDataUrl('');
        break;
      // Personality messages
      case 'personality_loaded':
        setPersonalityData(msg.personality);
        break;
      case 'personality_saved':
        // Reload personality so sidebar header updates
        post({ type: 'load_personality' });
        break;
      case 'personality_reset':
        setPersonalityData(msg.personality);
        break;
      // Overview widget messages
      case 'weather_loaded':
        setWeatherData(msg.data);
        break;
      case 'news_loaded':
        setNewsArticles(msg.articles);
        break;
      case 'news_article_loaded':
        if (msg.loading) {
          setArticleLoading(true);
        } else {
          setArticleLoading(false);
          if (msg.post) {
            setActiveArticle(msg.post as unknown as FullArticle);
            setActiveArticleRelated((msg.related || []) as unknown as RelatedArticle[]);
            setPagePersist('overview'); // stay on overview — reader overlays it
          }
        }
        break;
      case 'audit_log':
        setAuditLog((msg as any).entries || []);
        setAuditFindings((msg as any).findings || []);
        break;
      case 'audit_findings':
        setAuditFindings((msg as any).findings || []);
        break;
      case 'latest_release_loaded':
        setLatestRelease(msg.release);
        break;
      // The host has broadcast this on every generation update for a long time
      // and nothing listened, so a clip that finished while you were on another
      // page was simply dropped. The rail in the nav sidebar renders it.
      case 'generation_progress':
        setGenerationJobs(((msg as any).jobs || []) as GenerationJobLite[]);
        break;
      case 'memory_v4_status':
        setMemoryV4({ pending: Number((msg as any).pending) || 0, facts: Number((msg as any).facts) || 0, latest: (msg as any).latest ?? null });
        break;
      case 'error':
        setErrorMsg(msg.message);
        setTimeout(() => setErrorMsg(null), 5000);
        break;
    }
  }, []);

  useEffect(() => {
    window.addEventListener('message', handleMessage);
    console.log(`[health-perf] webview POST webview_ready (+${Date.now() - HEALTH_PERF_BUNDLE_EVAL}ms since eval)`);
    post({ type: 'webview_ready' });
    // Initialise i18n, then ask the host for the language's strings if it is not
    // English. The dashboard bundles English only — see i18n.ts for why it can
    // neither bundle all twenty (5.79MB before anything paints) nor fetch them
    // itself (nonce CSP blocks dynamic imports).
    initLocale()
      .then(() => {
        const want = pendingLocaleRequest();
        if (want) post({ type: 'request_locale_strings', locale: want });
      })
      .catch(() => {});
    return () => window.removeEventListener('message', handleMessage);
  }, [handleMessage]);

  // Pre-warm Health content so Exercises + Recipes render instantly on
  // first click instead of showing the loading card. ~5KB each, platform
  // is stale-while-revalidate cached, fires once per dashboard open. Uses
  // the existing handlers so loading state stays consistent if the user
  // navigates to Health while the pre-warm is still in flight.
  useEffect(() => {
    console.log(`[health-perf] webview pre-warm useEffect fires (+${Date.now() - HEALTH_PERF_BUNDLE_EVAL}ms since eval)`);
    handleLoadHealthExercises(24, 0);
    handleLoadHealthRecipes(24, 0);
    // Plan-builder catalogue — pre-warm the picker's first page so it
    // opens instantly, the same way Health's Exercises / Recipes do.
    handleSearchPlanExercises({ q: '', offset: 0, category: null });
    // The training log — small local JSON, and the day drawer needs it the
    // moment a date is clicked, so it is warmed with everything else rather
    // than fetched on first open.
    post({ type: 'load_training_sessions', from: '2000-01-01', to: '2100-01-01' });
    handleSearchPlanRecipes({ q: '', offset: 0, category: null });
    // Health + general profiles — local-first host round-trips (no network).
    // Loaded once per dashboard mount so the profile tabs open instantly.
    post({ type: 'load_health_profile' });
    post({ type: 'load_shopping_state' });
    post({ type: 'load_general_profile' });
    // Today's daily plan — same local-first storage. Date computed
    // here in the webview so the host doesn't have to know what
    // "today" is in the user's timezone.
    // Multi-week Plans library — lightweight summaries, loads once per
    // dashboard mount so the Plans tab renders its grid instantly.
    post({ type: 'load_health_plans' });
    // Active plans (full) for the Command Center Today/Week glance.
    post({ type: 'load_active_health_plans' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Refresh health plans when landing on a surface that shows them. Ava can
  // create/update a plan in the Health room since the last load (she writes
  // straight to the local store, outside the dashboard's save flow), so the
  // Command Center / Plans / profile would otherwise read stale state. Cheap
  // local reads; fires only on entering these pages.
  useEffect(() => {
    if (page === 'overview' || page === 'profile' || page === 'health') {
      post({ type: 'load_active_health_plans' });
      post({ type: 'load_health_plans' });
    }
  }, [page]);

  // Learning room data — the course catalogue + the user's curriculums. Both
  // messages + their reducers already exist (load_library_paths / load_learning);
  // cheap local-first reads, fires on entering the page.
  useEffect(() => {
    if (page === 'learning-room') {
      post({ type: 'load_learning' });
      setLibraryLoading(true);
      post({ type: 'load_library_paths' });
      post({ type: 'load_learning_profile' });
    }
  }, [page]);

  // Main-chat → Health room handoff. When Ava (in the main chat) calls
  // open_health_room for a plan request, the handoff button dispatches this
  // event; we jump to Health → the Ava room and seed it with the plan type so
  // she picks up building right where they left off. Same path as onAskAvaPlan.
  useEffect(() => {
    const onOpenRoom = (e: Event) => {
      // detail is { planType, primer } (older callers may pass a bare string).
      const raw = (e as CustomEvent).detail;
      const planType: string | undefined = typeof raw === 'string' ? raw : raw?.planType;
      const primer: string | undefined = typeof raw === 'string' ? undefined : raw?.primer;
      setHealthInitialTab('ava');
      setPagePersist('health');
      setRoomTalk('health', false);
      // Carry the user's specific request into the room so it continues the
      // conversation. Falls back to the structured plan-kick when they gave no
      // free-text detail.
      if (primer && primer.trim()) {
        post({ type: 'send_message', text: primer.trim(), mode: 'health', surface: 'health' });
      } else if (planType === 'fitness' || planType === 'meal' || planType === 'combined') {
        post({ type: 'palette_intent', tool: 'plans', action: planType, mode: 'health', surface: 'health' });
      }
    };
    window.addEventListener('ava-open-health-room', onOpenRoom);
    return () => window.removeEventListener('ava-open-health-room', onOpenRoom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Main-chat → Learning room handoff. When Ava (in the main chat) calls
  // open_learning_room, the handoff button dispatches this event; we jump to the
  // Learning room → the Ava tab and seed it with the topic so she starts building
  // the course right there (mode 'teach', lane 'learning').
  useEffect(() => {
    const onOpenRoom = (e: Event) => {
      // detail is { topic, primer } (older callers may pass a bare string).
      const raw = (e as CustomEvent).detail;
      const topic: string | undefined = typeof raw === 'string' ? raw : raw?.topic;
      const primer: string | undefined = typeof raw === 'string' ? undefined : raw?.primer;
      setLearningInitialTab('ava');
      setPagePersist('learning-room');
      // Prefer the user's own specific request (primer) so the room continues
      // their conversation; fall back to a topic-shaped opener, then a generic.
      const text = (primer && primer.trim())
        ? primer.trim()
        : topic ? t('learning.room.seed_topic', { topic }) : t('learning.room.seed');
      setRoomTalk('learning', false);
      post({ type: 'send_message', text, mode: 'teach', surface: 'learning' });
    };
    window.addEventListener('ava-open-learning-room', onOpenRoom);
    return () => window.removeEventListener('ava-open-learning-room', onOpenRoom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Main-chat → Brainstorm room handoff (open_brainstorm_room): a new brainstorm
  // in the room, with their idea so far as its first message.
  useEffect(() => {
    const onOpenRoom = (e: Event) => {
      const raw = (e as CustomEvent).detail as { topic?: string; primer?: string } | undefined;
      const text = raw?.primer?.trim()
        || (raw?.topic ? t('brainstorm.handoff.seed_topic', { topic: raw.topic }) : t('brainstorm.handoff.seed'));
      setBrainstormPrimer(text);
      setPagePersist('brainstorm');
    };
    window.addEventListener('ava-open-brainstorm-room', onOpenRoom);
    return () => window.removeEventListener('ava-open-brainstorm-room', onOpenRoom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load data when navigating to pages
  useEffect(() => {
    if (page === 'history') {
      // Load conversations for the Conversations tab. The Usage tab loads
      // its own range and follows ~/.ava/usage through the host's watcher.
      post({ type: 'load_conversations' });
    }
    // Load learning when navigating to learning page
    if (page === 'learning') {
      post({ type: 'load_learning' });
    }
    // Load tasks when navigating to tasks page. Always refresh from the store
    // (the localStorage cache is only for instant paint) so a stale cached list
    // gets corrected against the real store instead of persisting.
    if (page === 'tasks') {
      post({ type: 'load_tasks' });
      post({ type: 'load_session_tasks' });
    }
    // Load journal when navigating to journal page
    if (page === 'journal') {
      const now = new Date();
      const y = now.getFullYear();
      const m = now.getMonth();
      const from = `${y}-${String(m + 1).padStart(2, '0')}-01`;
      const last = new Date(y, m + 1, 0).getDate();
      const to = `${y}-${String(m + 1).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
      post({ type: 'load_journal_summaries', from, to });
      post({ type: 'load_journal_day', date: todayLocal() });
      post({ type: 'load_journal_month', year: journalYear, month: journalMonth });
      post({ type: 'load_journal_kinds' });
      post({ type: 'load_journal_year', year: journalYear });
    }
    // Load overview widget data
    if (page === 'overview') {
      post({ type: 'load_tasks' });
      post({ type: 'load_learning' });
      post({ type: 'load_journal_day', date: todayLocal() });
      post({ type: 'load_weather' });
      post({ type: 'load_news' });
      post({ type: 'load_latest_release' });
      post({ type: 'get_storage_scan' });  // powers the header storage bar
    }
    // Unified Library — load all three data sources when the page opens.
    // The creative gallery and local files power the Assets / Documents tabs;
    // courses power the Courses tab.
    if (page === 'library') {
      post({ type: 'load_library' });
      beginLibraryLoad();
      post({ type: 'load_local_creative' });
      setLibraryLoading(true);
      post({ type: 'load_library_paths' });
      post({ type: 'get_storage_scan' });
    }
    // Back-compat: 'learning-library' is the legacy nav target. Any
    // bookmarked / persisted page value that still points here redirects
    // to the unified Library, which defaults its tab to Assets but keeps
    // Courses one click away.
    if (page === 'learning-library') {
      setPagePersist('library');
    }
    // Back-compat: 'learning' was the Planner's Learning tab; learning now has
    // its own room. Redirect any stale persisted/deep-linked value there.
    if (page === 'learning') {
      setPagePersist('learning-room');
    }
    // Load personality when navigating to personality page
    if (page === 'personality') {
      post({ type: 'load_personality' });
    }
    // Load avatar when navigating to settings
    if (page === 'settings' || page === 'keys') {
      post({ type: 'load_avatar' });
    }
    // Roadmap fetch — single source of truth on /api/roadmap.
    // Triggered when the user lands on any of the Help-page tabs
    // (the Roadmap sub-tab lives there). Cheap to refire — host
    // request is cached server-side and the UI shows the current
    // themes immediately, then swaps in the fresh response.
    if (page === 'help' || page === 'support' || page === 'releases' || page === 'roadmap') {
      setRoadmapLoading(true);
      post({ type: 'load_roadmap' });
    }
  }, [page]);

  if (!initialized) {
    return (
      <div className="flex h-screen items-center justify-center text-sm text-[var(--text-muted)]">
        Loading...
      </div>
    );
  }

  // The chat pane mounts once a model can run — any provider key, or a
  // local model (which the host reports as a model in chat_init).
  // (A Brave key is web search, not a model, so it does not count.)
  const hasAccess = Object.entries(providerKeys).some(([k, v]) => v && k !== 'brave') || designModel.models.some((m) => m.available);

  // If chat cannot run, show the overview rather than a blank pane.
  const effectivePage = (!hasAccess && page === 'chat') ? 'overview' : page;

  // Your first name, from the profile on this machine (there are no accounts).
  const firstName = generalProfile?.display_name?.trim().split(/\s+/)[0] || null;

  const renderPage = () => {
    switch (page) {
      case 'chat':
        return null; // Chat is rendered separately (always mounted)

      // ── Consolidated pages ──────────────────────────────────────────
      // 'learning' is redirected to 'learning-room' in the page-change effect
      // above (learning moved out of the Planner into its own room).
      case 'learning':
        return null;
      case 'planner':
      case 'tasks':
      case 'journal':
        return (
          <Planner
            tasks={tasks}
            taskProject={taskProject}
            sessionTasks={sessionTasks}
            journalDate={selectedJournalDate}
            journalNavTick={plannerJournalNavTick}
            journalYear={journalYear}
            journalMonth={journalMonth}
            journalMonthEntries={journalMonthEntries}
            journalKinds={journalKinds}
            journalSearchHits={journalSearchHits}
            journalYearSummaries={journalYearSummaries}
            onChangeJournalMonth={(y, m) => { setJournalYear(y); setJournalMonth(m); post({ type: 'load_journal_month', year: y, month: m }); if (y !== journalYear) post({ type: 'load_journal_year', year: y }); }}
            onClearJournalSearch={() => setJournalSearchHits(null)}
            tasksLoaded={isLoaded('tasks')}
            journalLoaded={isLoaded('journal_day')}
            healthPlans={healthPlans}
            activeHealthPlans={activeHealthPlans}
            healthPlanOpen={healthPlanOpen}
            onOpenHealthPlan={handleOpenHealthPlan}
            onSaveHealthPlan={handleSaveHealthPlan}
            onDeleteHealthPlan={handleDeleteHealthPlan}
            onCloseHealthPlan={handleCloseHealthPlan}
            planExerciseResults={planExerciseResults}
            planRecipeResults={planRecipeResults}
            planCatalogSearching={planCatalogSearching}
            onSearchPlanExercises={handleSearchPlanExercises}
            onSearchPlanRecipes={handleSearchPlanRecipes}
            planExerciseTotal={planExerciseTotal}
            planRecipeTotal={planRecipeTotal}
            planExerciseDetails={planExerciseDetails}
            planRecipeDetails={planRecipeDetails}
            onLoadPlanExerciseDetail={handleLoadPlanExerciseDetail}
            onLoadPlanRecipeDetail={handleLoadPlanRecipeDetail}
          />
        );

      case 'account':
      case 'settings':
      case 'personality':
      case 'keys':
        return (
          <AccountPage
            settings={settings}
            onSettingsChange={setSettings}
            providerKeys={providerKeys}
            onNavigate={setPagePersist}
            personality={personalityData}
          />
        );

      case 'profile':
        return (
          <ProfilePage
            overview={profileOverview}
            initialTab={profileInitialTab}
            onConsumeInitialTab={() => setProfileInitialTab(null)}
            generalProfile={generalProfile}
            avatarDataUrl={avatarDataUrl}
            onSaveGeneralProfile={handleSaveGeneralProfile}
            healthProfile={healthProfile}
            taxonomies={healthTaxonomies}
            onSaveHealthProfile={handleSaveHealthProfile}
            onLoadTaxonomies={handleLoadHealthTaxonomies}
            onNavigate={setPagePersist}
          />
        );

      case 'help':
      case 'support':
      case 'releases':
      case 'roadmap':
        return (
          <HelpPage
            releases={releases}
            roadmapThemes={roadmapThemes}
            roadmapLoading={roadmapLoading}
          />
        );

      case 'documentation':
        return <LazyPage><DocumentationPageLazy /></LazyPage>;

      // ── Standalone pages ────────────────────────────────────────────
      case 'overview':
        if (activeArticle) {
          return (
            <ArticleReader
              article={activeArticle}
              related={activeArticleRelated}
              onBack={() => { setActiveArticle(null); setActiveArticleRelated([]); }}
              onNavigateToArticle={(slug) => {
                setActiveArticle(null);
                setArticleLoading(true);
                post({ type: 'load_news_article', slug });
              }}
            />
          );
        }
        return <Overview onNavigate={setPagePersist} userName={generalProfile?.display_name ?? null} onRenameUser={handleRenameUser} tasks={tasks} journalDay={journalDay} learningCurriculums={learningCurriculums} memoryFacts={memoryV4.facts} memoryWaiting={memoryV4.pending} memoryLatest={memoryV4.latest} weatherData={weatherData} newsArticles={newsArticles} latestRelease={latestRelease} articleLoading={articleLoading} onOpenArticle={(slug) => { setArticleLoading(true); post({ type: 'load_news_article', slug }); }} activeHealthPlans={activeHealthPlans} forYou={forYou} forYouHandlers={{
          onOpenItem: (kind, slug) => { setHealthOpenItem({ kind, slug }); setHealthInitialTab(kind === 'recipe' ? 'recipes' : 'exercises'); setPagePersist('health'); },
          onStartPlan: (seed) => { setWizardSeed(seed); setHealthInitialTab('plans'); setPagePersist('health'); },
          onProfile: () => openProfile('health'),
          onOpenPlans: () => { setHealthInitialTab('plans'); setPagePersist('health'); },
        }} auditFindings={auditFindings} tasksLoaded={isLoaded('tasks')} journalLoaded={isLoaded('journal_day')} weatherLoaded={isLoaded('weather')} />;
      case 'brainstorm':
        return (
          <div style={{ height: '100%', minHeight: 0 }}>
            <BrainstormRoom
              request={brainstormRequest}
              primer={brainstormPrimer}
              onPrimerUsed={() => setBrainstormPrimer(null)}
              renderChat={(id, seed) => (
                <BrainstormChatLane key={id} id={id} seed={seed} onRegisterDispatch={registerBrainstormChatDispatch}
                  userName={firstName} userAvatarUrl={avatarDataUrl || null} />
              )}
              // Work on this: the main chat opens with the plan named (he presses send).
              onWorkOnThis={(b) => {
                try { localStorage.setItem('ava-pending-ask', t('brainstorm.room.work_message', { headline: b.headline, id: b.id })); } catch { /* no storage */ }
                setPagePersist('chat');
              }}
              // Open the kit: the Creative Studio, on Brand Kits.
              onOpenKit={() => {
                try { sessionStorage.setItem('ava-design-open-view', 'brandkit'); } catch { /* no storage */ }
                setPagePersist('creative-studio');
              }}
            />
          </div>
        );
      case 'connections':
        // Ask Ava: the chat opens with his request written in (he presses send), as the docs page does.
        return <ConnectionsPage request={connectionsRequest} onWaitingChange={setMcpWaiting}
          onAskAva={(m) => { try { localStorage.setItem('ava-pending-ask', m); } catch { /* no storage */ } setPagePersist('chat'); }} />;
      case 'memory':
        return <MemoryV4Page request={memoryRequest} onPendingChange={(n) => setMemoryV4((m) => ({ ...m, pending: n }))} />;
      case 'history':
        return <History auditLog={auditLog} auditFindings={auditFindings} conversations={conversations} loaded={isLoaded('conversations')} onNavigate={setPagePersist} />;
      case 'library':
        return (
          <Library
            papersByTab={papersByTab}
            papersTabLoading={papersTabLoading}
            paperSearchResults={paperSearchResults}
            paperSearchLoading={paperSearchLoading}
            paperSearchQuery={paperSearchQuery}
            onLoadPapers={handleLoadPapers}
            onSearchPapers={handleSearchPapers}
            onClearPaperSearch={handleClearPaperSearch}
            onReadPaperWithAva={handleReadPaperWithAva}
            paperDetail={paperDetail}
            paperDetailLoading={paperDetailLoading}
            onLoadPaperDetail={handleLoadPaperDetail}
            onClearPaperDetail={handleClearPaperDetail}
            localCreative={libraryLocalCreative}
            assetsLoading={libraryAssetsLoading}
            onReloadAssets={handleReloadAssets}
            images={libraryImages}
            projectRoot={libraryProjectRoot}
            hasImagesFolder={libraryHasFolder}
          />
        );
      // 'learning-library' is redirected to 'library' in the page-change
      // effect above — this case is kept only to satisfy the type switch
      // for any stale persisted value on its way to redirect.
      case 'learning-library':
        return null;
      case 'creative-studio':
        return <CreativeStudio
          makerKeys={{ qwen: !!providerKeys.qwen, minimax: !!providerKeys.minimax }}
          onRegisterDesignChatDispatch={registerDesignChatDispatch}
          designModelState={designModel}
          onSwitchDesignModel={switchDesignModel}
          userName={firstName}
          userAvatarUrl={avatarDataUrl || null} />;
      case 'health':
        return (
          <Health
            exercises={healthExercises}
            recipes={healthRecipes}
            exercisesTotal={healthExercisesTotal}
            recipesTotal={healthRecipesTotal}
            exercisesOffset={healthExercisesOffset}
            recipesOffset={healthRecipesOffset}
            exercisesLoading={healthExercisesLoading}
            recipesLoading={healthRecipesLoading}
            exercisesError={healthExercisesError}
            recipesError={healthRecipesError}
            exerciseDetail={healthExerciseDetail}
            recipeDetail={healthRecipeDetail}
            contentRatings={contentRatings}
            detailLoading={healthDetailLoading}
            onLoadExercises={handleLoadHealthExercises}
            onLoadRecipes={handleLoadHealthRecipes}
            onLoadExerciseDetail={handleLoadHealthExerciseDetail}
            onLoadRecipeDetail={handleLoadHealthRecipeDetail}
            taxonomies={healthTaxonomies}
            onLoadTaxonomies={handleLoadHealthTaxonomies}
            healthPlans={{
              plans: healthPlans,
              fullPlans: activeHealthPlans,
              planOpen: healthPlanOpen,
              onOpenPlan: handleOpenHealthPlan,
              onSavePlan: handleSaveHealthPlan,
              onDeletePlan: handleDeleteHealthPlan,
              onClosePlan: handleCloseHealthPlan,
              exerciseResults: planExerciseResults,
              recipeResults: planRecipeResults,
              catalogSearching: planCatalogSearching,
              exerciseTotal: planExerciseTotal,
              recipeTotal: planRecipeTotal,
              onSearchExercises: handleSearchPlanExercises,
              onSearchRecipes: handleSearchPlanRecipes,
              exerciseDetails: planExerciseDetails,
              recipeDetails: planRecipeDetails,
              onLoadExerciseDetail: handleLoadPlanExerciseDetail,
              onLoadRecipeDetail: handleLoadPlanRecipeDetail,
              safety: { ...healthSafety, onCheck: (recipes: string[], exercises: string[]) => post({ type: 'health_safety_check', recipes, exercises }), onFresh: () => setHealthSafety({ results: {}, checked: true, rules: false }) },
              onSaveProfile: handleSaveHealthProfile,
            }}
            onAskAvaPlan={(type) => {
              // Same page now — just move to the Ava tab and seed her with the
              // chosen plan type. (Was a cross-page hop from Account.)
              setHealthInitialTab('ava');
              setPagePersist('health');
              setRoomTalk('health', false);
              post({ type: 'palette_intent', tool: 'plans', action: type, mode: 'health', surface: 'health' });
            }}
            healthProfile={healthProfile}
            onSaveHealthProfile={handleSaveHealthProfile}
            shopping={shoppingState}
            onSaveShopping={(next: ShoppingState) => { setShoppingState(next); post({ type: 'save_shopping_state', state: next }); }}
            trainingLog={{
              sessions: trainingSessions,
              open: openSession,
              onLoad: handleLoadTrainingSessions,
              onLoadOne: handleLoadTrainingSession,
              onSave: handleSaveTrainingSession,
            }}
            dayAssist={{
              busy: dayAssistBusy,
              error: dayAssistError,
              proposal: dayAssistProposal,
              onAsk: handleAssistDay,
              onDiscard: handleDiscardDayAssist,
            }}
            curated={{
              plans: curatedPlans,
              loading: curatedLoading,
              error: curatedError,
              detail: curatedDetail,
              detailLoading: curatedDetailLoading,
              thumbnails: curatedThumbnails,
              onLoad: handleLoadCuratedPlans,
              onLoadDetail: handleLoadCuratedPlan,
              onStart: handleStartCuratedPlan,
            }}
            starterRefs={curatedRefs}
            openItem={healthOpenItem}
            onConsumeOpenItem={() => setHealthOpenItem(null)}
            wizardSeed={wizardSeed}
            onConsumeWizardSeed={() => setWizardSeed(null)}
            onRegisterHealthChatDispatch={registerHealthChatDispatch}
            userName={firstName}
            userAvatarUrl={avatarDataUrl || null}
            initialTab={healthInitialTab}
            onConsumeInitialTab={() => setHealthInitialTab(null)}
            onOpenProfile={() => openProfile('health')}
          />
        );
      case 'learning-room':
        return (
          <LearningRoom
libraryLoading={libraryLoading} courseRatings={courseRatings}             paths={libraryPaths}
            pathDetail={libraryPathDetail}
            onNavigate={setPagePersist}
            learningCurriculums={learningCurriculums}
            learningLoaded={isLoaded('learning')}
            learnerProfile={learnerProfilePayload}
            onRegisterLearningChatDispatch={registerLearningChatDispatch}
            userName={firstName}
            userAvatarUrl={avatarDataUrl || null}
            initialTab={learningInitialTab}
            onConsumeInitialTab={() => setLearningInitialTab(null)}
            courseStarting={courseStarting}
            onCourseStarted={() => setCourseStarting(null)}
          />
        );
    }
  };

  return (
    <div className="flex h-screen overflow-hidden text-sm">
      {/* Sidebar — always rendered. When `sidebarCollapsed` is true the
          component renders a narrow icon rail so users can still navigate
          without first expanding. CSS order flips it between left/right. */}
      <div style={{ order: sidebarSide === 'left' ? 0 : 2 }}>
        <NavSidebar
          memoryWaiting={memoryV4.pending}
          connectionsWaiting={mcpWaiting}
          currentPage={page}
          onNavigate={setPagePersist}
          userName={generalProfile?.display_name ?? null}
          loadingPage={navLoadingPage}
          providerKeys={providerKeys}
          aiName={personalityData?.name}
          journalSummaries={journalSummaries}
          selectedJournalDate={selectedJournalDate}
          onSelectJournalDate={(date) => {
            setSelectedJournalDate(date);
            post({ type: 'load_journal_day', date });
            // Tick so Planner switches to its Journal tab. Without this,
            // the Planner defaults to Tasks and the operator sees no
            // visible response to the calendar click — the date IS
            // updated, just on a tab they can't see.
            setPlannerJournalNavTick(n => n + 1);
          }}
          onLoadJournalSummaries={(from, to) => post({ type: 'load_journal_summaries', from, to })}
          taskDates={taskDates}
          onLoadTaskDates={() => post({ type: 'load_task_dates' })}
          healthPlans={healthPlans}
          onToggleSidebar={toggleSidebar}
          onFlipSidebar={flipSidebar}
          sidebarSide={sidebarSide}
          onNewChat={() => post({ type: 'new_chat' })}
          // History is a sidebar nav entry now (matches IDE chat).
          // Route to the History page rather than opening a slide-over
          // inside the chat surface.
          onOpenHistory={() => setPagePersist('history')}
          avatarUrl={avatarDataUrl}
          collapsed={sidebarCollapsed}
          generationJobs={generationJobs}
        />
      </div>


      {/* Chat page — always mounted to preserve state, hidden when not active */}
      {hasAccess && (
        <div className={`flex-1 overflow-hidden ${effectivePage === 'chat' ? '' : 'hidden'}`} style={{ order: 1, height: '100%' }}>
          <Chat
            onRegisterDispatch={registerChatDispatch}
            isActive={page === 'chat'}
            announcement={announcement}
            onToggleSidebar={toggleSidebar}
            sidebarCollapsed={sidebarCollapsed}
            onFlipSidebar={flipSidebar}
            sidebarSide={sidebarSide}
            onNavigate={setPagePersist}
            userName={firstName}
            userAvatarUrl={avatarDataUrl || null}
          />
        </div>
      )}

      {/* Other pages */}
      {effectivePage !== 'chat' && (
        <div className="flex-1 flex flex-col overflow-hidden" style={{ order: 1 }}>
          <DashboardTopBar announcement={announcement} storageScan={storageScan} projectsUsage={projectsUsage} />
          {/* flex column, so a page can claim the remaining height with flex-1.
              Without this, `min-h-full` on a page root has nothing definite to
              size against and any flex-1 section inside it collapses back to its
              content height — which is why the Newsroom card kept stopping short
              with dead space under it, whatever number I put on it. */}
          <main className="flex flex-1 flex-col overflow-y-auto p-8">
            {errorMsg && (
              <div className="mb-4 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-xs text-red-400">
                {errorMsg}
              </div>
            )}
            {renderPage()}
          </main>
        </div>
      )}
      {onboarding && (
        <WelcomeOnboarding
          mode={onboarding}
          providerKeys={providerKeys}
          consentAccepted={consentAccepted}
          userName={generalProfile?.display_name ?? null}
          onRenameUser={handleRenameUser}
          onClose={() => { setOnboarding(null); setConsentAccepted(true); }}
          onNavigate={(p) => setPagePersist(p as Page)}
          onSetLanguage={(loc) => {
            localStorage.setItem('ava-dashboard-language', loc);
            initLocale(loc).then(() => {
              const want = pendingLocaleRequest();
              if (want) post({ type: 'request_locale_strings', locale: want });
            }).catch(() => {});
            setSettings((prev) => {
              const updated = { ...prev, language: loc };
              post({ type: 'save_settings', settings: updated });
              return updated;
            });
          }}
        />
      )}
      {resultsUi && (
        <ResultsImport results={resultsUi.results} failed={resultsUi.failed} saving={resultsUi.saving} saved={resultsUi.saved}
          onCheck={(text) => post({ type: 'decode_results', text })}
          onSave={() => { if (resultsUi.payload) { setResultsUi({ ...resultsUi, saving: true }); post({ type: 'save_results', payload: resultsUi.payload }); } }}
          onClose={() => setResultsUi(null)} />
      )}
      {nextTime && (
        <NextTimeDialog rows={nextTime.offer.rows} busy={nextTime.busy}
          title={nextTime.offer.title}
          note={nextTime.offer.note}
          onApply={(choices) => { setNextTime({ ...nextTime, busy: true }); post({ type: 'apply_progression', planId: nextTime.offer.planId, fromDay: nextTime.offer.fromDay, choices }); }}
          onClose={() => setNextTime(null)} />
      )}
    </div>
  );
}
