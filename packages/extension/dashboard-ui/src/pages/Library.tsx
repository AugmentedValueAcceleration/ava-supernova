import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { t, useLocale, tt, getLocale } from '../i18n';
import { post } from '../App';
import type { LibraryImage, LibraryPaper, PapersTab, PaperDiscipline, CreativeAsset } from '../types/messages';
import { LibraryPapers } from './LibraryPapers';
import { Skeleton } from '../components/Skeleton';
import { Icon } from '../components/Icon';
import { tabBar, tab as tabClass } from '../components/ui';
import { useTabTransition } from '../lib/useTabTransition';
import { TabSpinner } from '../components/TabSpinner';
import { ALL_DESIGN_GROUPS, designTypeMeta, coarseKindToType } from '../lib/design-types';
import { Drawer } from '../components/Drawer';
import { LazyModelViewer } from '../components/LazyModelViewer';
// The dependency-free leaf, so the host and this bundle agree on what is
// exportable and what it is called without either keeping its own list.
import { canExport, targetsFor, TARGET_LABELS, type ExportFormat } from '@ava/core/authoring/formats';
import { exportOptionsFor, originalExt, transcodeImage, withExt, type ExportFormat as ImageExportFormat, type ExportOption as ImageExportOption } from '../lib/image-export';
import { useLibraryFolders, useFolderSidebar, FoldersView, FolderButton, FolderDropBar, FolderSidebar, FolderGlyph, fileRef, DRAG_WORK, type FolderItem, type FolderRef } from './LibraryFolders';
import { viewerKind } from '../components/DocumentViewer';

/** Open a document in the viewer, in its own tab (Documents 1.0 Part 4). */
function viewDocument(path: string): void {
  post({ type: 'view_document', path, locale: getLocale() } as never);
}

/**
 * Unified Library — single entry point for everything Ava has made for the
 * user. Replaces the prior split between "Creative Library" (inside Creative
 * Studio) and "Learning Library" (top-level nav). Creative Studio stays as
 * a pure creation surface; browsing/managing generated output lives here.
 *
 * Top-level tabs:
 *   - Courses    — learning paths (delegates to LearningLibrary)
 *   - Assets     — Creative Studio makes + local project files,
 *                  filterable by type (image / music / video / voice)
 *   - Documents  — office docs on disk
 *
 * The tab bar is intentionally flat. Previous surfaces buried the library
 * two clicks deep inside Creative Studio; this exposes everything at one
 * navigation level.
 */

interface Props {
  /** Papers tab data — keyed by sub-tab. Pushed by the host on load_papers. */
  papersByTab: Record<PapersTab, LibraryPaper[]>;
  papersTabLoading: Record<PapersTab, boolean>;
  paperSearchResults: LibraryPaper[];
  paperSearchLoading: boolean;
  paperSearchQuery: string;
  onLoadPapers: (tab: PapersTab, discipline?: PaperDiscipline) => void;
  onSearchPapers: (query: string, discipline?: PaperDiscipline) => void;
  onClearPaperSearch: () => void;
  onReadPaperWithAva: (paper: LibraryPaper) => void;
  /** Enriched paper record from /api/papers/{id} — populates the
   *  detail modal with the full abstract / OA PDF / publisher URL
   *  that may be missing from the slim list-row response. */
  paperDetail: LibraryPaper | null;
  paperDetailLoading: boolean;
  onLoadPaperDetail: (id: string) => void;
  onClearPaperDetail: () => void;
  /** Creative gallery (~/.ava/users/<id>/creative) — the source the Assets
   *  tab reads. Everything Creative Studio makes is saved here. */
  localCreative: CreativeAsset[];
  /** Whole-footprint storage scan (~/.ava by category) — powers the storage bar. */
  /** True while the host is reading the creative gallery. Drives a
   *  non-blocking loading pill above the grid — never a full-page block. */
  assetsLoading?: boolean;
  /** Re-read the creative gallery. Library calls this when the user
   *  switches into the Assets tab so the parent's loading flag stays in step. */
  onReloadAssets?: () => void;
  /** Local project files from the workspace scan. */
  images: LibraryImage[];
  projectRoot: string;
  hasImagesFolder?: boolean;
}

type TopTab = 'papers' | 'assets' | 'documents';
type DocTypeFilter = 'all' | 'document' | 'spreadsheet';
type BlankFormat = 'docx' | 'xlsx' | 'csv' | 'md' | 'pdf';
type TemplateId = 'proposal' | 'report' | 'invoice' | 'letter' | 'meeting_notes' | 'resume';

const ASSET_TYPE_ICONS: Record<string, string> = {
  image: '\u{1F5BC}\u{FE0F}',
  music: '\u{1F3B5}',
  video: '\u{1F3AC}',
  voice: '\u{1F3A4}',
  document: '\u{1F4C4}',
  spreadsheet: '\u{1F4CA}',
  model: '\u{1F9CA}',
  gimp: '\u{1F3A8}',
  animation: '\u{1F3C3}',
};

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Map a local file's type to the unified asset-kind vocabulary.
 *  The local scan can't distinguish music from voice (both are audio on disk),
 *  so local audio lands under 'music' — users can rename / move the file if
 *  they want a voice clip to surface on the Voice filter. */
function localFileKind(img: LibraryImage): 'image' | 'document' | 'spreadsheet' | 'music' | 'video' {
  const ft = img.fileType;
  if (ft === 'audio') return 'music';
  if (ft === 'video') return 'video';
  return (ft as 'image' | 'document' | 'spreadsheet' | undefined) || 'image';
}

/** Items unified for the Assets / Documents grid. */
interface UnifiedItem {
  id: string;
  source: 'local';
  kind: string;
  // Fine-grained Design Studio type ('icon'|'logo'|'game-sprite'…), when the
  // asset carries one. Undefined for workspace files and legacy assets.
  designType?: string;
  title: string;
  subtitle: string;
  thumbnail?: string;
  createdAt?: string;
  raw: CreativeAsset | LibraryImage;
  // A logo is a SYSTEM — its variants are saved as one group and collapsed into a
  // single card. Present only on the grouped logo card.
  logoGroup?: { variants: { id: string; url: string; label: string; variant: string }[] };
}

const LOGO_VARIANT_ORDER = ['primary', 'stacked', 'symbol', 'wordmark', 'mono-dark', 'mono-light', 'favicon'];
const LOGO_ID_RE = /^(logo_\d+)_(primary|stacked|symbol|wordmark|mono-dark|mono-light|favicon)$/;

function creativeAssetKind(a: CreativeAsset): string {
  return (a.asset_type || a.type || 'image').toLowerCase();
}

/** The bucket an item sorts into: its fine-grained designType if tagged, else
 *  derived from the coarse kind so legacy / workspace files still bucket. */
function effectiveType(i: UnifiedItem): string {
  return i.designType || coarseKindToType(i.kind);
}

/** The animations a card holds. A model keeps its own on its one card, so it is
 *  both a model and, in the Animations category, something that moves. */
function clipsOf(i: UnifiedItem): { name: string; seconds: number }[] {
  // An animation's own card is not counted again on its model's.
  if (i.kind === 'animation') return [];
  const m = (i.raw as Partial<CreativeAsset>).model;
  const own = new Set(m?.clip_cards ?? []);
  return (m?.clips ?? []).filter((c) => !own.has(c.name));
}

/** An animation's card: "1.07 s · loops". */
function animLine(m: NonNullable<CreativeAsset['model']>): string {
  const secs = typeof m.seconds === 'number' ? `${+m.seconds.toFixed(2)} s` : '';
  return [secs, m.loop ? tt('library.anim.loops', 'loops') : tt('library.anim.once', 'plays once')].filter(Boolean).join(' · ');
}

/** "1 animation", "2 animations" */
function clipCount(n: number): string {
  return n === 1 ? tt('library.animation_one', '1 animation') : tt('library.animation_many', '{n} animations').replace('{n}', String(n));
}

function unifyCreativeAsset(a: CreativeAsset): UnifiedItem {
  const kind = creativeAssetKind(a);
  return {
    id: `creative:${a.id}`,
    source: 'local',
    kind,
    designType: a.design_type || undefined,
    title: a.title || 'Untitled',
    subtitle: kind === 'animation' && a.model ? [a.model.of_title, animLine(a.model)].filter(Boolean).join(' · ') : a.prompt?.slice(0, 80) || '',
    // An animation shows its moving picture; until it has one, its model's picture.
    thumbnail: (kind === 'image' || kind === 'model' || kind === 'gimp' ? (a.thumbnail_url || a.url) : kind === 'animation' ? a.thumbnail_url : undefined) || undefined,
    createdAt: a.model?.updated_at || a.created_at,
    raw: a,
  };
}

/** "1.22 × 0.82 × 0.8 m" — a model's real size, the check that it was built to scale. */
function modelSizeLabel(size?: number[]): string | null {
  return size && size.length === 3 ? `${size.map((n) => +n.toFixed(2)).join(' × ')} m` : null;
}

/** What a folder keeps for this card: the Library entry, the logo system, or the project file. */
function refFor(item: UnifiedItem, projectRoot: string): FolderRef | null {
  if (item.id.startsWith('creative:')) return item.id;
  if (item.logoGroup) return `logo:${item.id.replace(/^local:/, '')}`;
  const p = (item.raw as Partial<LibraryImage>).path;
  if (item.id.startsWith('local:') && p && projectRoot) return fileRef(`${projectRoot.replace(/[\\/]+$/, '')}/${p}`);
  return null;
}

function unifyLocalImage(img: LibraryImage, projectRoot: string): UnifiedItem {
  const kind = localFileKind(img);
  return {
    id: `local:${img.path}`,
    source: 'local',
    kind,
    title: img.name,
    subtitle: `${img.folder} · ${formatSize(img.size)}`,
    // Prefer the host's webviewUri (streams from disk, no size cap) over
    // the legacy dataUri. Falls back to a raw path string only if the
    // host is older than the asWebviewUri rollout — webviews can't load
    // those, but the broken-image glyph at least signals what's missing.
    thumbnail: kind === 'image' ? (img.webviewUri || img.dataUri || `${projectRoot}/${img.path}`) : undefined,
    createdAt: img.modified,
    raw: img,
  };
}

export function Library({
  papersByTab,
  papersTabLoading,
  paperSearchResults,
  paperSearchLoading,
  paperSearchQuery,
  onLoadPapers,
  onSearchPapers,
  onClearPaperSearch,
  onReadPaperWithAva,
  paperDetail,
  paperDetailLoading,
  onLoadPaperDetail,
  onClearPaperDetail,
  localCreative,
  assetsLoading,
  onReloadAssets,
  images,
  projectRoot,
  hasImagesFolder = true,
}: Props) {
  useLocale();
  // Papers is the entry-point tab — Library is a research/output surface
  // (courses moved to the dedicated Learning room). Assets / Documents are
  // the other browse surfaces.
  // Switching tabs here re-renders ~2,000 lines with twenty-odd mapped lists,
  // which blocks the main thread — so a plain loading flag set on click could
  // never paint. The transition lets the pending state land first. See
  // useTabTransition.
  const { current: tab, pending: pendingTab, switchTo: setTab } = useTabTransition<TopTab>('papers');
  // Two-tier Assets filter: group (Open Canvas / Web / App / Game) then a
  // specific type within it. Both are data-driven — see groupChips/typeChips.
  const [assetGroup, setAssetGroup] = useState<string>('all');
  const [assetType, setAssetType] = useState<string>('all');
  const selectAssetGroup = (g: string) => { setAssetGroup(g); setAssetType('all'); };
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  // Show the Markdown source alongside a document's exports. Off by default:
  // the source is on every document and says nothing by being listed, so it
  // is clutter for most people most of the time. It never hides a DOCUMENT —
  // only whether the .md is named among its formats — so a source-only
  // document still has a card.
  const [showSource, setShowSource] = useState<boolean>(() => {
    try { return localStorage.getItem('ava-library-show-source') === '1'; } catch { return false; }
  });
  const toggleShowSource = () => {
    setShowSource((on) => {
      const next = !on;
      try { localStorage.setItem('ava-library-show-source', next ? '1' : '0'); } catch { /* quota */ }
      return next;
    });
  };
  const [docType, setDocType] = useState<DocTypeFilter>('all');
  const [newDocOpen, setNewDocOpen] = useState(false);
  const [selected, setSelected] = useState<UnifiedItem | null>(null);
  // Library folders: names that point at work. Shared with the IDE through core.
  const { folders, missing, plans, error: folderError, clearError: clearFolderError, uploadNote, clearUploadNote } = useLibraryFolders();
  const [dragging, setDragging] = useState(false);
  // A folder tile in All was clicked: open the Folders view at it.
  const [folderToOpen, setFolderToOpen] = useState<string | null>(null);
  const [sidebarOpen, toggleSidebar] = useFolderSidebar();

  // Re-read the creative gallery when the user switches into the Assets tab.
  useEffect(() => {
    if (tab === 'assets') {
      onReloadAssets?.();
    }
  }, [tab, onReloadAssets]);

  // Full unified list for the Assets tab (before the group/type filter) —
  // excludes office documents, which live on the Documents tab.
  const allAssetItems = useMemo(() => {
    const list: UnifiedItem[] = [];
    // Local-first creative gallery is the primary source — everything Creative
    // Studio makes: images, video, and voiceovers (Qwen3-TTS). Audio kinds bucket
    // into the Voiceover section via their design_type (see design-types.ts).
    // Logo variants (design_type 'logo', shared-prefix id) collapse into ONE card.
    const logoGroups = new Map<string, { primary?: CreativeAsset; variants: { id: string; url: string; label: string; variant: string; raw: CreativeAsset }[] }>();
    for (const a of localCreative) {
      const k = creativeAssetKind(a);
      const m = a.design_type === 'logo' && typeof a.id === 'string' ? a.id.match(LOGO_ID_RE) : null;
      if (m) {
        const [, key, variant] = m;
        let g = logoGroups.get(key);
        if (!g) { g = { variants: [] }; logoGroups.set(key, g); }
        g.variants.push({ id: a.id, url: a.url ?? '', label: (a.title ?? variant).replace(/^.* — /, ''), variant, raw: a });
        if (variant === 'primary') g.primary = a;
        continue;
      }
      if (['image', 'video', 'graphic', 'voice', 'music', 'sfx', 'model', 'gimp', 'animation'].includes(k)) {
        list.push(unifyCreativeAsset(a));
      }
    }
    for (const [key, g] of logoGroups) {
      const primary = g.primary ?? g.variants[0]?.raw;
      if (!primary) continue;
      const variants = g.variants.slice().sort((x, y) => LOGO_VARIANT_ORDER.indexOf(x.variant) - LOGO_VARIANT_ORDER.indexOf(y.variant));
      list.push({
        id: `local:${key}`,
        source: 'local',
        kind: 'image',
        designType: 'logo',
        title: (primary.title ?? 'Logo').replace(/ — .*$/, ''),
        subtitle: `${variants.length} forms`,
        thumbnail: primary.url ?? undefined,
        createdAt: primary.created_at,
        raw: primary,
        logoGroup: { variants: variants.map(({ id, url, label, variant }) => ({ id, url, label, variant })) },
      });
    }
    // Plus image/video files scanned from the open workspace.
    for (const img of images) {
      const k = localFileKind(img);
      if (['image', 'video'].includes(k)) list.push(unifyLocalImage(img, projectRoot));
    }
    return list;
  }, [localCreative, images, projectRoot]);

  // Asset count per fine type — drives the count badge on live filter chips.
  const typeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const it of allAssetItems) {
      const et = effectiveType(it);
      counts.set(et, (counts.get(et) ?? 0) + 1);
      if (clipsOf(it).length) counts.set('animation', (counts.get('animation') ?? 0) + 1);
    }
    return counts;
  }, [allAssetItems]);

  // The full taxonomy is always shown — a complete menu promotes everything
  // that can be created, so the chips come from the catalogue, not from what
  // happens to have been made yet. Live types are clickable (with a count when
  // they hold assets); SOON / NEXT types show as promotion of what's coming.
  const groupChips = useMemo(() => ALL_DESIGN_GROUPS.map(g => g.label), []);
  const typeChips = useMemo(
    () => {
      const items: { id: string; label: string; badge?: string }[] = ALL_DESIGN_GROUPS.find(x => x.label === assetGroup)?.items ?? [];
      // Animations are a way to find things here, not a room to make them in, so they are not in the Studio's own list.
      return assetGroup === '3D' ? [...items, { id: 'animation', label: tt('library.animations', 'Animations') }] : items;
    },
    [assetGroup],
  );

  // Every card, by the reference a folder keeps, for the Folders view.
  const folderItems = useMemo(() => {
    const map = new Map<FolderRef, FolderItem>();
    for (const item of allAssetItems) {
      const ref = refFor(item, projectRoot);
      if (!ref) continue;
      const raw = item.raw as Partial<CreativeAsset>;
      const parts = item.logoGroup
        ? item.logoGroup.variants.map((v) => ({ key: v.variant, label: v.label }))
        : raw.model?.finals?.length ? raw.model.finals.map((f) => ({ key: f, label: f.split('/').pop() ?? f })) : undefined;
      map.set(ref, {
        ref, title: item.title, parts,
        card: <AssetCard item={item} selected={selected?.id === item.id} onSelect={() => setSelected(selected?.id === item.id ? null : item)} />,
      });
    }
    return map;
  }, [allAssetItems, projectRoot, selected]);

  /** A card that can be dragged to a folder, with its folder button. */
  const withFolders = (item: UnifiedItem, node: React.ReactNode) => {
    const ref = refFor(item, projectRoot);
    if (!ref) return <div key={item.id}>{node}</div>;
    return (
      <div
        key={item.id}
        className="group relative"
        draggable
        onDragStart={(e) => { e.dataTransfer.setData(DRAG_WORK, ref); e.dataTransfer.effectAllowed = 'copy'; setDragging(true); }}
        onDragEnd={() => setDragging(false)}
      >
        {node}
        <FolderButton folders={folders} itemRef={ref} />
      </div>
    );
  };

  const assetItems = useMemo(() => allAssetItems.filter(it => {
    const et = effectiveType(it);
    const group = designTypeMeta(et)?.group ?? 'Other';
    if (assetGroup !== 'all' && group !== assetGroup) return false;
    if (assetType === 'animation') return et === 'animation' || clipsOf(it).length > 0;
    if (assetType !== 'all' && et !== assetType) return false;
    return true;
  }), [allAssetItems, assetGroup, assetType]);

  // Documents tab — local office docs, filtered by kind
  // (document/spreadsheet). Documents live on disk.
  const documentItems = useMemo(() => {
    const list: UnifiedItem[] = [];
    // Local only — see the note where the source filter used to be.
    for (const img of images) {
      const k = localFileKind(img);
      if (k === 'document' || k === 'spreadsheet') list.push(unifyLocalImage(img, projectRoot));
    }
    return docType === 'all' ? list : list.filter(i => i.kind === docType);
  }, [images, projectRoot, docType]);

  // One card per document rather than one per file — see groupDocuments.
  const documentGroups = useMemo(() => groupDocuments(documentItems), [documentItems]);

  return (
    <div className="w-full">
      {/* Header — mirrors IDE LibraryPage at DashboardPages.tsx:8266-8295.
          No top-level Refresh button (IDE doesn't have one — refresh is
          handled by the kind-specific sub-views). */}
      <div className="mb-6">
        <h1 className="text-[22px] font-semibold text-[#cdd6f4]">{t('dash.library.title')}</h1>
        <p className="mt-0.5 text-xs text-[#9b8caa]">
          {t('library.subtitle_made')}
        </p>
      </div>

      {/* Top-level tabs — canonical Tasks tab language (underline active state,
          accent tracks the theme). No counts (IDE doesn't show them). */}
      <div className={`mb-6 ${tabBar}`}>
        {([
          { key: 'papers',    label: t('library.tab.papers') },
          { key: 'assets',    label: t('library.tab.assets') },
          { key: 'documents', label: t('library.tab.documents') },
        ] as const).map(tb => (
          <button
            key={tb.key}
            onClick={() => setTab(tb.key)}
            className={tabClass(tab === tb.key)}
          >
            {tb.label}
            {pendingTab === tb.key && <TabSpinner />}
          </button>
        ))}
      </div>

      {/* Tab content */}
      {tab === 'papers' && (
        <LibraryPapers
          papersByTab={papersByTab}
          papersTabLoading={papersTabLoading}
          searchResults={paperSearchResults}
          searchLoading={paperSearchLoading}
          searchQuery={paperSearchQuery}
          onLoadTab={onLoadPapers}
          onSearch={onSearchPapers}
          onClearSearch={onClearPaperSearch}
          onReadWithAva={onReadPaperWithAva}
          paperDetail={paperDetail}
          paperDetailLoading={paperDetailLoading}
          onLoadPaperDetail={onLoadPaperDetail}
          onClearPaperDetail={onClearPaperDetail}
        />
      )}

      {tab === 'assets' && (
        <div>
          {/* Two-tier Assets filter — mirrors the Design Studio nav so the
              Library reads like the same map the asset was made in. Row 1 is
              the group (Open Canvas / Web / App / Game), underlined-tab house
              style; row 2 (a specific type within the group) appears only when
              the group holds more than one type. Both are data-driven: only
              buckets that actually hold assets are offered. */}
          <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-[var(--border-card)]">
            <div className="flex items-center gap-1">
              <span className="mr-1 text-[10px] uppercase tracking-wider text-[var(--text-muted)] self-end pb-2">{t('library.filter.type')}</span>
              {['all', ...groupChips].map(g => (
                <button
                  key={g}
                  onClick={() => selectAssetGroup(g)}
                  className={`px-2.5 py-2 text-[11px] font-medium border-b-2 transition ${
                    assetGroup === g
                      ? 'border-[var(--accent)] text-[var(--accent)]'
                      : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                  }`}
                >
                  {g === 'all' ? t('dash.library.all') : g}
                </button>
              ))}
              <span className="mx-1.5 h-4 w-px self-center bg-[var(--border-card)]" aria-hidden />
              <button
                onClick={() => { setFolderToOpen(null); selectAssetGroup('folders'); }}
                className={`flex items-center gap-1.5 px-2.5 py-2 text-[11px] font-medium border-b-2 transition ${
                  assetGroup === 'folders'
                    ? 'border-[var(--accent)] text-[var(--accent)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                <FolderGlyph size={12} />{tt('library.folders.title', 'Folders')}
                {folders.length ? <span className="opacity-60">{folders.length}</span> : null}
              </button>
            </div>
            <div className="ml-auto mb-1 flex items-center gap-2">
              {assetGroup !== 'folders' && <ViewToggle mode={viewMode} onChange={setViewMode} />}
              {assetGroup !== 'folders' && (
                <button
                  onClick={() => post({ type: 'library_upload' } as never)}
                  title={tt('library.folders.upload_title', 'Copy your own files into the Library. They are recorded as your work.')}
                  className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition"
                >
                  {tt('library.folders.upload', 'Upload')}
                </button>
              )}
              <button
                onClick={() => post({ type: 'open_creative_folder' })}
                title={t('library.open_save_folder.title')}
                className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition"
              >
                {t('library.open_save_folder')}
              </button>
            </div>
          </div>

          {/* Row 2 — the full menu of types within the selected group (pill
              chips). Live types are clickable and show a count once they hold
              assets; SOON / NEXT types show dashed + badged as promotion of
              what's coming. Hidden only on the aggregate "All" group. */}
          {assetGroup !== 'all' && assetGroup !== 'folders' && (
            <div className="mb-4 flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => setAssetType('all')}
                className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
                  assetType === 'all'
                    ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]'
                    : 'border-[var(--border-card)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                {t('dash.library.all')}
              </button>
              {typeChips.map(it => {
                const count = typeCounts.get(it.id);
                // Not live yet — a promo chip, not a filter. Dashed + badged so
                // the user sees it's on the way, matching the Design Studio nav.
                if (it.badge) {
                  return (
                    <span
                      key={it.id}
                      title={`${it.label} — coming soon`}
                      className="inline-flex items-center gap-1 rounded-full border border-dashed border-[var(--border-card)] px-2.5 py-1 text-[11px] text-[var(--text-muted)] opacity-60"
                    >
                      {it.label}
                      <span className="text-[8px] font-semibold tracking-wide">{it.badge}</span>
                    </span>
                  );
                }
                return (
                  <button
                    key={it.id}
                    onClick={() => setAssetType(it.id)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
                      assetType === it.id
                        ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]'
                        : 'border-[var(--border-card)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                    }`}
                  >
                    {it.label}{count ? <span className="opacity-60"> {count}</span> : null}
                  </button>
                );
              })}
            </div>
          )}


          {/* Inline loading pill — non-blocking. Stays visible while
              the host is still reading the gallery so the user knows
              an incomplete-looking grid is mid-load, not broken.
              Disappears when the response arrives or after the 15s
              safety timeout in App.tsx. */}
          {assetsLoading && (
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-1.5 text-[11px] text-[var(--text-secondary)]">
              <span className="ava-library-spinner" aria-hidden />
              {tt('library.loading_assets', 'Loading your assets…')}
              <style>{`
                .ava-library-spinner {
                  width: 11px; height: 11px; border-radius: 50%;
                  border: 1.5px solid color-mix(in srgb, var(--accent) 25%, transparent);
                  border-top-color: var(--accent);
                  animation: avaLibSpin 0.85s linear infinite;
                  display: inline-block;
                }
                @keyframes avaLibSpin { to { transform: rotate(360deg); } }
              `}</style>
            </div>
          )}

          {/* Empty state — shown only when nothing is loaded AND
              nothing is in flight. While loading, the pill above carries
              the visual weight; we don't want to flash "No assets yet"
              for a fraction of a second before thumbnails appear. */}
          {assetGroup === 'folders' && (
            <FoldersView
              key={folderToOpen ?? 'top'}
              initialOpenId={folderToOpen}
              plans={plans}
              folders={folders}
              missing={missing}
              error={folderError}
              onClearError={clearFolderError}
              items={folderItems}
              uploadNote={uploadNote}
              onClearUploadNote={clearUploadNote}
            />
          )}

          {/* Your folders down the side, beside the work, on every tab but Folders. */}
          {assetGroup !== 'folders' && (
          <div className="flex items-start gap-4">
          <FolderSidebar
            folders={folders}
            open={sidebarOpen}
            onToggle={toggleSidebar}
            onOpenFolder={(id) => { setFolderToOpen(id); selectAssetGroup('folders'); }}
          />
          <div className="min-w-0 flex-1">

          {/* While a card is dragged with the sidebar folded away: drop it on a folder here. */}
          {dragging && !sidebarOpen && assetGroup !== 'folders' && <FolderDropBar folders={folders} onDone={() => setDragging(false)} />}
          {assetGroup !== 'folders' && uploadNote && (
            <div className="mb-3 flex items-start gap-2 rounded-lg border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-3 py-2 text-xs text-[var(--text-primary)]">
              <span className="flex-1">{uploadNote}</span>
              <button onClick={clearUploadNote} className="text-[var(--text-muted)]" aria-label="Close">✕</button>
            </div>
          )}

          {assetGroup !== 'folders' && assetItems.length === 0 && !assetsLoading && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-12 text-center">
              <div className="text-4xl mb-3">{hasImagesFolder ? '\u{1F3A8}' : '\u{1F4C1}'}</div>
              <p className="text-sm font-medium text-[var(--text-primary)]">{t('library.no_assets')}</p>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                {t('library.no_assets_hint')}
              </p>
            </div>
          )}

          {/* Skeleton grid while the first gallery read is in
              flight and nothing has arrived yet — keeps the page's
              shape instead of an empty void under the pill. */}
          {assetGroup !== 'folders' && assetItems.length === 0 && assetsLoading && (
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
              {Array.from({ length: 10 }).map((_, i) => (
                <Skeleton key={i} height={120} radius={12} />
              ))}
            </div>
          )}

          {assetGroup !== 'folders' && assetItems.length > 0 && (
            viewMode === 'grid' ? (
              <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
                {assetItems.map(item => withFolders(item,
                  <AssetCard item={item} selected={selected?.id === item.id} onSelect={() => setSelected(selected?.id === item.id ? null : item)} />,
                ))}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {assetItems.map(item => withFolders(item,
                  <AssetRow item={item} selected={selected?.id === item.id} onSelect={() => setSelected(selected?.id === item.id ? null : item)} />,
                ))}
              </div>
            )
          )}
          </div>
          </div>
          )}
        </div>
      )}

      {tab === 'documents' && (
        <div>
          {/* Sub-filters + New button — filter style matches Assets tab;
              New button sits on the right so it reads as an action, not a
              filter. Opens a modal with the same blank+template options
              Creative Studio's Documents tab exposes, without duplicating
              the card layout. */}
          <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b border-[var(--border-card)]">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <div className="flex items-center gap-1">
                <span className="mr-1 text-[10px] uppercase tracking-wider text-[var(--text-muted)] self-end pb-2">{t('library.filter.type')}</span>
                {(['all', 'document', 'spreadsheet'] as DocTypeFilter[]).map(dt => (
                  <button
                    key={dt}
                    onClick={() => setDocType(dt)}
                    className={`px-2.5 py-2 text-[11px] font-medium border-b-2 transition ${
                      docType === dt
                        ? 'border-[var(--accent)] text-[var(--accent)]'
                        : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                    }`}
                  >
                    {dt === 'all' ? t('dash.library.all') : dt === 'document' ? t('library.filter.documents') : t('library.filter.spreadsheets')}
                  </button>
                ))}
              </div>
            </div>
            <div className="mb-1 flex items-center gap-2">
              <ViewToggle mode={viewMode} onChange={setViewMode} />
              <label
                className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
                title={tt('library.show_source_title', 'Show the Markdown source alongside each document')}
              >
                <input
                  type="checkbox"
                  checked={showSource}
                  onChange={toggleShowSource}
                  className="h-3 w-3 accent-[var(--accent)]"
                />
                {tt('library.show_source', 'Show .md')}
              </label>
              <button
                onClick={() => setNewDocOpen(true)}
                className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition"
              >
                {t('library.new_document_plus')}
              </button>
            </div>
          </div>

          {documentItems.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-12 text-center">
              <div className="text-4xl mb-3">{'\u{1F4C4}'}</div>
              <p className="text-sm font-medium text-[var(--text-primary)]">{t('library.no_documents')}</p>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                {t('library.no_documents_hint_pre')} <span className="font-medium text-[var(--accent)]">{t('library.new_document_plus')}</span> {t('library.no_documents_hint_post')}
              </p>
            </div>
          ) : documentItems.length > 0 ? (
            viewMode === 'grid' ? (
              <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
                {documentGroups.map(group => (
                  <DocumentCard
                    key={group.key}
                    group={group}
                    showSource={showSource}
                    selected={selected?.id === group.primary.id}
                    onSelect={() => setSelected(selected?.id === group.primary.id ? null : group.primary)}
                  />
                ))}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {/* The list shows every file, because that view is the one
                    people reach for when they want the files themselves. The
                    source is filtered out unless asked for, same as the grid. */}
                {documentGroups.flatMap(group =>
                  group.members
                    .filter(m => showSource || !SOURCE_EXTENSIONS.has(splitPath((m.raw as Partial<LibraryImage>).path ?? m.title).ext))
                    .map(item => (
                      <AssetRow key={item.id} item={item} selected={selected?.id === item.id} onSelect={() => setSelected(selected?.id === item.id ? null : item)} />
                    )),
                )}
                {/* A source-only document would vanish from the list entirely
                    with .md hidden, so it keeps its own row. */}
                {!showSource && documentGroups
                  .filter(g => g.members.every(m => SOURCE_EXTENSIONS.has(splitPath((m.raw as Partial<LibraryImage>).path ?? m.title).ext)))
                  .map(group => (
                    <AssetRow key={group.key} item={group.primary} selected={selected?.id === group.primary.id} onSelect={() => setSelected(selected?.id === group.primary.id ? null : group.primary)} />
                  ))}
              </div>
            )
          ) : null}
        </div>
      )}

      {/* New document modal — blank formats + templates. Routes through
          create_blank_document / create_from_template host messages which
          handle the filename prompt + write to disk. */}
      {newDocOpen && (
        <NewDocumentModal onClose={() => setNewDocOpen(false)} />
      )}

      {/* Preview + actions modal. Renders for Assets and Documents tabs;
          Courses delegates to LearningLibrary which has its own detail view. */}
      {selected && (tab === 'assets' || tab === 'documents') && (
        <PreviewModal
          item={selected}
          siblings={documentGroups.find(g => g.members.some(m => m.id === selected.id))?.members}
          showSource={showSource}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

// ── Preview modal ────────────────────────────────────────────────────────
//
// Full-screen overlay matching Creative Studio's preview style. Actions
// are contextual to the item's source + kind:
//
//   Local images         → Open (viewer) · Reveal · Download · Delete
//   Local docs/sheets    → Open (LibreOffice preferred) · Reveal · Download · Delete
//
// All local actions route through the existing dashboard-message-types
// handlers (open_library_image / open_external / reveal_in_explorer /
// download_asset / delete_library_image) so we don't duplicate the file
// plumbing.
function PreviewModal({
  item,
  siblings,
  showSource,
  onClose,
}: {
  item: UnifiedItem;
  /** Every file this document exists as, when it came from a grouped card.
   *  Without it the drawer could only act on the source, so a grouped card
   *  gave you no way to open the PDF it was telling you about. */
  siblings?: UnifiedItem[];
  /** The Library's "Show .md" setting. The drawer honours it too — a source
   *  hidden in the grid and then listed here is the checkbox lying. */
  showSource?: boolean;
  onClose: () => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Which format is being written right now, and how the last attempt went.
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [exportNote, setExportNote] = useState<{ ok: boolean; text: string } | null>(null);

  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(item.title);

  const isLocal = item.source === 'local';
  const isImage = item.kind === 'image' || item.kind === 'graphic';
  const isOfficeDoc = item.kind === 'document' || item.kind === 'spreadsheet';
  const isVideo = item.kind === 'video';
  const isMusic = item.kind === 'music';
  const isVoice = item.kind === 'voice';
  const isAudio = isMusic || isVoice;
  // A 3D model: one asset that is a whole folder made in Blender.
  const isModel = item.kind === 'model';
  // A piece of GIMP work: also one asset that is a whole folder.
  const isGimp = item.kind === 'gimp';
  const isFolderAsset = isModel || isGimp;
  // An animation that stands on its own: one clip of a model, with a card.
  const isAnim = item.kind === 'animation';

  // Two kinds of "local": workspace files (LibraryImage, carry a `path`) and
  // local-creative gallery items (CreativeAsset saved by Creative Studio — a
  // webview `url`, no `path`). They need different plumbing for playback/delete.
  const rawImg = item.raw as Partial<LibraryImage>;
  const rawCreative = item.raw as Partial<CreativeAsset>;
  const isLocalCreative = isLocal && !rawImg.path && typeof rawCreative.url === 'string';

  const localPath = isLocal ? rawImg.path : undefined;

  // Set when a single format is being removed rather than the whole
   // document, so one confirmation panel serves both scopes.
  const [pendingDelete, setPendingDelete] = useState<UnifiedItem | null>(null);

  // What the delete prompt names, and how many files it is really about.
  // A grouped card stands for the document, so the count is its files.
  const deleteCount = pendingDelete ? 1 : (siblings && siblings.length > 1 ? siblings.length : 1);
  const deleteName = pendingDelete
    ? pendingDelete.title
    : (siblings && siblings.length > 1
      ? splitPath((item.raw as Partial<LibraryImage>).path ?? item.title).stem
      : item.title);

  // The files to list under Formats. Honours "Show .md" for the same reason
  // the grid does: the source is on every document and says nothing by being
  // named. Falls back to the single item when this was not a grouped card.
  const visibleSiblings = (siblings ?? []).filter((sib) => {
    if (showSource) return true;
    const ext = splitPath((sib.raw as Partial<LibraryImage>).path ?? sib.title).ext;
    return !SOURCE_EXTENSIONS.has(ext);
  });
  // Playback source — local files prefer the host's webviewUri (vscode-webview-resource://) which
  // streams from disk so video plays at any size. Falls back to the
  // legacy dataUri for in-flight messages from older hosts. Webview CSP
  // allows vscode-webview-resource:, data:, https:, blob: for media-src.
  const localRaw = isLocal ? (item.raw as LibraryImage) : undefined;
  // Local-creative items stream from disk via their webview `url`; workspace
  // files use webviewUri/dataUri. Fall through so both play inline.
  const localPlaybackUrl = localRaw?.webviewUri || localRaw?.dataUri || (isLocalCreative ? rawCreative.url ?? undefined : undefined);
  const mediaSrc: string | undefined = localPlaybackUrl;

  const handleOpen = () => {
    if (!isLocal || !localPath) return;
    if (isOfficeDoc) post({ type: 'open_external', path: localPath });
    else if (isImage) post({ type: 'open_library_image', path: localPath });
    else post({ type: 'open_external', path: localPath });
    onClose();
  };

  const handleExport = (format: ExportFormat) => {
    if (!localPath) return;
    setExporting(format);
    setExportNote(null);
    post({ type: 'export_document', path: localPath, format });
  };

  // The host answers on the same channel App.tsx listens on; a local listener
  // keeps this transient result out of the page's state machine, which is the
  // pattern Settings and Memory already use.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || msg.type !== 'document_exported' || msg.sourcePath !== localPath) return;
      setExporting(null);
      setExportNote(msg.ok
        ? { ok: true, text: `Saved ${String(msg.path).split(/[\\/]/).pop()}` }
        : { ok: false, text: String(msg.error ?? 'Export failed.') });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [localPath]);

  // handleReveal removed with the top-level button: each row under Formats
  // reveals its own file, which is the one the user actually pointed at.

  // Download. Two routes to the bytes: a workspace file has a path, and a
  // Studio make is known by its id in the creative gallery.
  // Not for a model: it is a folder of files, and Open folder / Use in project
  // are how its files come out.
  // An animation's file is its model's export (Use in project brings it); its moving picture is only the card's.
  const canDownload = !isFolderAsset && !isAnim && Boolean((isLocal && localPath) || isLocalCreative);

  // The formats on offer. Images can be re-encoded here in the webview (see
  // image-export.ts for why SVG is offered only when the source IS vector);
  // everything else gets its original bytes and nothing invented.
  const downloadOptions = useMemo<ImageExportOption[]>(() => {
    if (!canDownload) return [];
    if (isImage && mediaSrc) return exportOptionsFor(mediaSrc);
    const ext = originalExt(mediaSrc ?? localPath ?? item.title, '');
    return [{ format: 'original', label: ext ? `Original (${ext.toUpperCase()})` : tt('library.download', 'Download'), ext }];
  }, [canDownload, isImage, mediaSrc, localPath, item.title]);

  const [downloading, setDownloading] = useState<ImageExportFormat | null>(null);

  const baseFilename = () => {
    let filename = item.title || 'download';
    const src = localPath;
    if (src) {
      try {
        const last = src.split(/[\\/]/).pop();
        if (last && last.includes('.')) filename = last;
      } catch { /* fall back to title */ }
    }
    return filename;
  };

  const handleDownloadAs = async (opt: ImageExportOption) => {
    if (downloading) return;
    setDownloading(opt.format);
    try {
      // Original bytes (and SVG, which IS the original for a vector): the host
      // copies the file. Never re-encoded — what was made is what you get.
      if (opt.format === 'original' || opt.format === 'svg') {
        if (isLocalCreative && rawCreative.id) {
          post({ type: 'download_creative_asset', id: rawCreative.id, filename: withExt(baseFilename(), opt.ext) });
        } else if (isLocal && localPath) {
          post({ type: 'download_asset', path: localPath });
        }
        onClose();
        return;
      }
      // PNG / JPG: re-encode in the webview, hand the host the bytes. JPG is
      // composited on white first — it has no alpha, and a matted icon would
      // otherwise come out on black.
      if (!mediaSrc) throw new Error('No image source to convert.');
      const dataUri = await transcodeImage(mediaSrc, opt.format);
      post({ type: 'save_asset_copy', url: dataUri, filename: withExt(baseFilename(), opt.ext) });
      onClose();
    } catch (err) {
      setExportNote({ ok: false, text: err instanceof Error ? err.message : 'Download failed.' });
    } finally {
      setDownloading(null);
    }
  };

  // Copy a Studio asset into the open project. The library lives account-scoped
  // outside any project, so this is what makes an asset actually usable in code
  // — the host picks the destination from the project's own conventions.
  const handleUseInProject = () => {
    if (isLocalCreative && rawCreative.id) post({ type: 'use_creative_in_project', id: rawCreative.id });
  };

  const handleRename = () => {
    const next = renameValue.trim();
    if (!next || !rawCreative.id) { setRenaming(false); return; }
    post({ type: 'rename_local_creative', id: rawCreative.id, title: next });
    setRenaming(false);
  };

  const handleDelete = () => {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    if (item.logoGroup) {
      // Delete every form of the logo, not just the primary.
      for (const v of item.logoGroup.variants) post({ type: 'delete_local_creative', id: v.id });
      onClose();
      return;
    }
    if (isLocalCreative && rawCreative.id) {
      post({ type: 'delete_local_creative', id: rawCreative.id });
      onClose();
      return;
    }
    // A single format the user picked out of the Formats list.
    if (pendingDelete) {
      const path = (pendingDelete.raw as Partial<LibraryImage>).path;
      if (path) post({ type: 'delete_library_image', path });
      setPendingDelete(null);
      setConfirmDelete(false);
      return;
    }
    if (isLocal && localPath) {
      // Every file of a grouped document, not only the source. The card says
      // "Sacred-Crossing-Overview"; deleting only the .md would leave the
      // .pdf and .docx behind and the document would reappear as an orphan.
      // Same principle as logoGroup above.
      const groupPaths = (siblings ?? [])
        .map((sib) => (sib.raw as Partial<LibraryImage>).path)
        .filter((p): p is string => !!p);
      if (groupPaths.length > 1) {
        for (const path of groupPaths) post({ type: 'delete_library_image', path });
        onClose();
        return;
      }
      post({ type: 'delete_library_image', path: localPath });
      onClose();
    }
  };

  return (
    // A DRAWER, matching Health & Nutrition. A centred box hid the grid you
    // had just picked from and read as a different product one page across;
    // this arrives from the right and leaves the list behind it.
    <Drawer
      onClose={onClose}
      // The document's name, not the source file's. With .md hidden in the
      // grid, a drawer headed "Sacred-Crossing-Overview.md" contradicts it.
      title={siblings && siblings.length > 1 ? splitPath((item.raw as Partial<LibraryImage>).path ?? item.title).stem : item.title}
      subtitle={item.subtitle || undefined}
      maxWidth={620}
      closeLabel={t('library.close_preview')}
    >
      <div className="min-h-0 flex-1 overflow-y-auto">

        {/* Preview area — images render inline, audio/video get playback
            controls, office docs + unknowns show the type icon. */}
        {item.logoGroup ? (
          <div className="bg-white p-5">
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))' }}>
              {item.logoGroup.variants.map(v => (
                <div key={v.id} className="rounded-lg border border-[var(--border-card)] bg-white p-2 flex flex-col items-center gap-1.5">
                  <div className="h-[70px] w-full flex items-center justify-center" style={{ background: v.variant === 'mono-light' ? '#1b1b22' : '#fff' }}>
                    <img src={v.url} alt={v.label} className="max-h-[60px] max-w-[90%] object-contain" />
                  </div>
                  <div className="text-[10px] text-[#555] text-center truncate w-full">{v.label}</div>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-[var(--text-muted)] mt-3 text-center">All {item.logoGroup.variants.length} forms are saved as vector SVG — use “Open folder” to get the files.</p>
          </div>
        ) : isAnim && rawCreative.model?.glb_url ? (
          // The model itself, turnable, on this animation.
          <LazyModelViewer src={rawCreative.model.glb_url} poster={item.thumbnail} alt={item.title} clip={rawCreative.model.clip} loop={rawCreative.model.loop} />
        ) : isAnim && rawCreative.model?.has_movie && rawCreative.url ? (
          <video src={rawCreative.url} poster={rawCreative.model.poster_url} autoPlay muted loop playsInline className="max-h-[50vh] w-full bg-[#1b1d24] object-contain" />
        ) : isModel && rawCreative.model?.glb_url ? (
          // Turn and zoom the model itself; Ava's preview render is the poster.
          <LazyModelViewer src={rawCreative.model.glb_url} poster={item.thumbnail} alt={item.title} />
        ) : isFolderAsset && item.thumbnail ? (
          <img src={item.thumbnail} alt={item.title} className={`max-h-[50vh] object-contain ${isGimp ? 'ava-checker mx-auto block max-w-full' : 'w-full bg-black/20 p-4'}`} />
        ) : isImage && item.thumbnail ? (
          <img src={item.thumbnail} alt={item.title} className={`max-h-[50vh] object-contain ${isGimp ? 'ava-checker mx-auto block max-w-full' : 'w-full bg-black/20'}`} />
        ) : isVideo && mediaSrc ? (
          <MediaPlayer src={mediaSrc} kind="video" />
        ) : isAudio && mediaSrc ? (
          <LibraryWaveform src={mediaSrc} />
        ) : isVideo || isAudio ? (
          // Media item without an inline source — local video (skipped by
          // the scan for size).
          // Show the icon + a hint to use the Open button.
          <div className="flex flex-col items-center justify-center gap-2 py-14 bg-[var(--bg-input)]">
            <span className="text-6xl opacity-40">{ASSET_TYPE_ICONS[item.kind] || '\u{1F4C4}'}</span>
            <p className="text-[11px] text-[var(--text-muted)]">
              {t('library.inline_playback_unavailable')}
            </p>
          </div>
        ) : (
          <div className="flex items-center justify-center py-16 bg-[var(--bg-input)]">
            <span className="text-6xl opacity-40">{ASSET_TYPE_ICONS[item.kind] || '\u{1F4C4}'}</span>
          </div>
        )}

        {/* Meta */}
        <div className="p-5">
          {/* No title here — the drawer header carries it. */}
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="rounded px-1.5 py-0.5 font-medium bg-[var(--text-muted)]/10 text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1"><Icon.local size={10} />local</span>
            </span>
            <span className="rounded px-1.5 py-0.5 font-medium bg-[var(--border)] text-[var(--text-secondary)]">
              {item.kind}
            </span>
            {item.createdAt && (
              <span className="text-[var(--text-muted)]">
                {new Date(item.createdAt).toLocaleString()}
              </span>
            )}
          </div>
          {item.subtitle && (
            <p className="mt-3 text-xs text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap">
              {item.subtitle}
            </p>
          )}

          {/* A model's facts: its real size (built to scale?), how heavy it is,
              which Blender made it, and the files it exists as. */}
          {isGimp && rawCreative.model && (
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[11px]">
              {typeof rawCreative.model.image_count === 'number' && (<>
                <dt className="text-[var(--text-muted)]">{tt('library.gimp.images', 'Images')}</dt>
                <dd className="text-[var(--text-secondary)]">{rawCreative.model.image_count}</dd>
              </>)}
              {rawCreative.model.gimp_version && (<>
                <dt className="text-[var(--text-muted)]">{tt('library.model.made_in', 'Made in')}</dt>
                <dd className="text-[var(--text-secondary)]">GIMP {rawCreative.model.gimp_version}</dd>
              </>)}
            </dl>
          )}
          {isAnim && rawCreative.model && (
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[11px]">
              {rawCreative.model.of_title && (<>
                <dt className="text-[var(--text-muted)]">{tt('library.anim.part_of', 'Part of')}</dt>
                <dd className="text-[var(--text-secondary)]">{rawCreative.model.of_title}</dd>
              </>)}
              {rawCreative.model.skeleton && (<>
                <dt className="text-[var(--text-muted)]">{tt('library.anim.made_for', 'Made for')}</dt>
                <dd className="text-[var(--text-secondary)]">{tt('library.anim.skeleton', '{name} skeleton').replace('{name}', rawCreative.model.skeleton)}</dd>
              </>)}
              <dt className="text-[var(--text-muted)]">{tt('library.anim.length', 'Length')}</dt>
              <dd className="text-[var(--text-secondary)]">{animLine(rawCreative.model)}</dd>
              <dt className="text-[var(--text-muted)]">{tt('library.anim.moves', 'Moves')}</dt>
              <dd className="text-[var(--text-secondary)]">{(rawCreative.model.travel_m ?? 0) > 0.005
                ? tt('library.anim.root_motion', '{m} m forward (root motion)').replace('{m}', String(+rawCreative.model.travel_m!.toFixed(2)))
                : tt('library.anim.on_the_spot', 'On the spot')}</dd>
              {rawCreative.model.fbx && (<>
                <dt className="text-[var(--text-muted)]">{tt('library.anim.file', 'Engine file')}</dt>
                <dd className="text-[var(--text-secondary)]">{rawCreative.model.fbx.split('/').pop()}</dd>
              </>)}
            </dl>
          )}
          {isModel && rawCreative.model && (
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[11px]">
              {modelSizeLabel(rawCreative.model.size_m) && (<>
                <dt className="text-[var(--text-muted)]">{tt('library.model.size', 'Size')}</dt>
                <dd className="text-[var(--text-secondary)]">{modelSizeLabel(rawCreative.model.size_m)}</dd>
              </>)}
              {typeof rawCreative.model.triangles === 'number' && (<>
                <dt className="text-[var(--text-muted)]">{tt('library.model.triangles', 'Triangles')}</dt>
                <dd className="text-[var(--text-secondary)]">{rawCreative.model.triangles.toLocaleString()}</dd>
              </>)}
              {clipsOf(item).length > 0 && (<>
                <dt className="text-[var(--text-muted)]">{tt('library.animations', 'Animations')}</dt>
                <dd className="text-[var(--text-secondary)]">{clipsOf(item).map((c) => `${c.name} (${+c.seconds.toFixed(1)} s)`).join(', ')}</dd>
              </>)}
              {rawCreative.model.blender_version && (<>
                <dt className="text-[var(--text-muted)]">{tt('library.model.made_in', 'Made in')}</dt>
                <dd className="text-[var(--text-secondary)]">Blender {rawCreative.model.blender_version}</dd>
              </>)}
              {!!rawCreative.model.files?.length && (<>
                <dt className="text-[var(--text-muted)]">{tt('library.model.files', 'Files')}</dt>
                <dd className="text-[var(--text-secondary)]">{rawCreative.model.files.join(', ')}</dd>
              </>)}
            </dl>
          )}

          {/* Actions
              Local: Open (LibreOffice for office docs / default viewer
                otherwise) · Reveal · Download · Delete
              */}
          {/* Rename — inline, so the name the user gave an asset is editable
              without leaving the modal. Only the metadata title changes; the
              file keeps its name so paths already in use stay valid. */}
          {isLocalCreative && rawCreative.id && renaming && (
            <div className="mt-4 flex gap-2">
              <input
                autoFocus
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleRename();
                  if (e.key === 'Escape') { setRenameValue(item.title); setRenaming(false); }
                }}
                className="flex-1 rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-1.5 text-xs text-white outline-none focus:border-[var(--accent)]/50"
              />
              <button
                onClick={handleRename}
                className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition"
              >
                {tt('library.rename_save', 'Save')}
              </button>
            </div>
          )}

          <div className="mt-5 flex flex-wrap gap-2">
            {/* A model opens in the person's own Blender. Whatever they change
                and save there, Ava's next step builds on. */}
            {isGimp && rawCreative.id && (
              <>
                <button
                  onClick={() => {
                    try { sessionStorage.setItem('ava-open-work', rawCreative.id!.replace(/^gimp_/, '')); } catch { /* opens on the latest */ }
                    window.dispatchEvent(new CustomEvent('ava-navigate-dashboard', { detail: 'creative-studio' }));
                  }}
                  className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20"
                >
                  {tt('library.gimp.open_in_room', 'Open in GIMP room')}
                </button>
                <button
                  onClick={() => post({ type: 'open_work_in_gimp', id: rawCreative.id! })}
                  className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition"
                >
                  {tt('library.gimp.open_in_gimp', 'Open in GIMP')}
                </button>
                <button
                  onClick={() => post({ type: 'reveal_creative', id: rawCreative.id! })}
                  className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition"
                >
                  {tt('library.model.open_folder', 'Open folder')}
                </button>
              </>
            )}
            {isAnim && rawCreative.model?.of && (
              <>
                <button
                  onClick={() => post({ type: 'open_model_in_blender', id: rawCreative.model!.of! })}
                  className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition"
                >
                  {tt('library.model.open_in_blender', 'Open in Blender')}
                </button>
                <button
                  onClick={() => post({ type: 'reveal_creative', id: rawCreative.id! })}
                  className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition"
                >
                  {tt('library.model.open_folder', 'Open folder')}
                </button>
              </>
            )}
            {isModel && rawCreative.id && (
              <>
                <button
                  onClick={() => post({ type: 'open_model_in_blender', id: rawCreative.id! })}
                  className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition"
                >
                  {tt('library.model.open_in_blender', 'Open in Blender')}
                </button>
                <button
                  onClick={() => post({ type: 'reveal_creative', id: rawCreative.id! })}
                  className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition"
                >
                  {tt('library.model.open_folder', 'Open folder')}
                </button>
                {(['glb', 'fbx'] as const).filter((ext) => rawCreative.model?.files?.some((f) => f.endsWith(`.${ext}`))).map((ext) => (
                  <button
                    key={ext}
                    onClick={() => post({ type: 'copy_model_path', id: rawCreative.id!, ext })}
                    className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition"
                  >
                    {tt(`library.model.copy_${ext}_path`, `Copy .${ext} path`)}
                  </button>
                ))}
              </>
            )}
            {/* Use in project — the thing that makes a Studio asset usable in
                code. Hidden when there's nothing to copy from. */}
            {isLocalCreative && rawCreative.id && (
              <button
                onClick={handleUseInProject}
                className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition"
              >
                {tt('library.use_in_project', 'Use in project')}
              </button>
            )}
            {isLocalCreative && rawCreative.id && !renaming && (
              <button
                onClick={() => { setRenameValue(item.title); setRenaming(true); }}
                className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition"
              >
                {tt('library.rename', 'Rename')}
              </button>
            )}
            {isLocal && localPath && viewerKind(localPath) !== 'other' && (
              <button
                onClick={() => viewDocument(localPath)}
                className="rounded-lg border-none bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90"
              >
                {tt('library.view', 'View')}
              </button>
            )}
            {isLocal && localPath && (
              <button
                onClick={handleOpen}
                className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 transition"
              >
                {isOfficeDoc ? t('library.open_libreoffice') : t('dash.library.open')}
              </button>
            )}
            {/* Export — offered only for sources we can genuinely re-render.
                An already-built .docx or .pdf gets Open and Reveal instead,
                because "converting" one to the other is fidelity loss wearing
                an export's clothes. */}
            {isLocal && localPath && canExport(localPath) && targetsFor(localPath).map((format) => (
              <button
                key={format}
                onClick={() => handleExport(format)}
                disabled={exporting !== null}
                className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition disabled:opacity-50"
              >
                {exporting === format
                  ? tt('library.exporting', 'Exporting…')
                  : `${tt('library.export_as', 'Export')} ${TARGET_LABELS[format]}`}
              </button>
            ))}
            {/* Reveal is not here any more: every row in Formats below has
                its own, and a top-level one acted on whichever file happened
                to be selected — which is not a thing the user picked. */}
          </div>

          {/* Every file this document exists as. A grouped card says "also a
              PDF"; this is where you actually open it. */}
          {visibleSiblings.length > 0 && (
            <div className="mt-4 border-t border-[var(--border)] pt-3">
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {tt('library.formats', 'Formats')}
              </p>
              <div className="flex flex-col gap-1">
                {visibleSiblings.map((sib) => {
                  const sibPath = (sib.raw as Partial<LibraryImage>).path;
                  const ext = splitPath(sibPath ?? sib.title).ext;
                  const tint = DOC_FORMAT_TINTS[ext];
                  const isCurrent = sib.id === item.id;
                  return (
                    <div
                      key={sib.id}
                      className={`flex items-center gap-2 rounded-lg px-2 py-1.5 ${isCurrent ? 'bg-[var(--bg-hover)]' : ''}`}
                    >
                      <span
                        className="rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase"
                        style={{ background: tint?.bg ?? 'rgba(148,163,184,0.12)', color: tint?.fg ?? 'var(--text-muted)' }}
                      >
                        {ext}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--text-secondary)]">
                        {sib.title}
                      </span>
                      {sibPath && (
                        <>
                          {viewerKind(sibPath) !== 'other' && (
                            <button
                              onClick={() => viewDocument(sibPath)}
                              className="rounded border-none bg-[var(--accent)] px-2 py-0.5 text-[10px] font-semibold text-white transition hover:opacity-90"
                            >
                              {tt('library.view', 'View')}
                            </button>
                          )}
                          <button
                            onClick={() => post({ type: 'open_external', path: sibPath })}
                            className="rounded border border-[var(--border)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                          >
                            {t('dash.library.open')}
                          </button>
                          {/* Exports only. The source IS the document, so
                              removing it here would orphan the copies — the
                              whole-document delete lives in the footer. */}
                          {!SOURCE_EXTENSIONS.has(ext) && (
                            <button
                              onClick={() => { setPendingDelete(sib); setConfirmDelete(true); }}
                              className="rounded border border-[var(--border)] px-2 py-0.5 text-[10px] text-[var(--text-muted)] transition hover:text-red-400 hover:border-red-500/40"
                            >
                              {t('library.delete')}
                            </button>
                          )}
                          <button
                            onClick={() => post({ type: 'reveal_in_explorer', path: sibPath })}
                            className="rounded border border-[var(--border)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                          >
                            {t('library.reveal')}
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Say what happened. An export that silently succeeds looks broken,
              and one that silently fails looks worse. */}
          {exportNote && (
            <p className={`mt-2 text-xs ${exportNote.ok ? 'text-[var(--accent)]' : 'text-red-400'}`}>
              {exportNote.text}
            </p>
          )}
        </div>
      </div>

      {/* Download and Delete sit at the foot, apart from the rest. Neither is
          about reading or producing the document — one takes a copy out of the
          app, the other destroys it — and a Delete sharing a row with Export
          is one mis-click from a very different outcome. Pinned below the
          scroll so a long document cannot push them out of reach. */}
      <div className="shrink-0 border-t border-[var(--border)] px-5 py-3">
        {confirmDelete ? (
          /* An actual question. The old confirmation relabelled the same
             button to "Confirm delete", which is easy to miss on a button you
             have already decided to press — and it never said how many files
             were going, which matters now a card can stand for three. */
          <div>
            <p className="text-xs font-medium text-[var(--text-primary)]">
              {t('library.delete_confirm_title', { name: deleteName })}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              {isGimp
                ? tt('library.gimp.delete_confirm', 'The whole folder is removed from disk — the layered files, their exports and saved versions. It cannot be undone.')
                : isModel
                // A model is a folder — say so, because "this file" would
                // undersell what goes: the .blend, its exports and its versions.
                ? tt('library.model.delete_confirm', 'The whole model folder is removed from disk — the Blender file, its exports and its saved versions. It cannot be undone.')
                : deleteCount > 1
                ? t('library.delete_confirm_many', { count: String(deleteCount) })
                : t('library.delete_confirm_one')}
            </p>
            <div className="mt-2 flex items-center gap-2">
              <button
                onClick={() => { setConfirmDelete(false); setPendingDelete(null); }}
                className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                {t('library.cancel')}
              </button>
              <button
                onClick={handleDelete}
                className="rounded-lg border border-red-500/60 bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-400 transition hover:bg-red-500/25"
              >
                {t('library.delete')}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {/* Download, one pill per format. The first is the original bytes
                (or SVG when the source is vector); PNG and JPG are made here
                from the pixels. See image-export.ts for why a raster image
                never grows an SVG option. */}
            {downloadOptions.length > 0 && (
              <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">{tt('library.download', 'Download')}</span>
            )}
            {downloadOptions.map((opt, i) => (
              <button
                key={opt.format}
                onClick={() => handleDownloadAs(opt)}
                disabled={downloading !== null}
                title={opt.format === 'original' || opt.format === 'svg'
                  ? tt('library.download_original_title', 'The file exactly as it was made')
                  : opt.format === 'png'
                    ? tt('library.download_png_title', 'Lossless, keeps transparency')
                    : tt('library.download_jpg_title', 'Smaller, no transparency — composited on white')}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                  i === 0
                    ? 'border border-[var(--accent)]/40 bg-[var(--accent)]/10 text-[var(--accent)] hover:bg-[var(--accent)]/20'
                    : 'border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {downloading === opt.format ? tt('library.downloading', 'Saving…') : opt.label}
              </button>
            ))}
            {isAnim ? (
              // Its files are the model's, and the model's next save would bring it back.
              <span className="ml-auto text-[11px] text-[var(--text-muted)]">
                {tt('library.anim.delete_note', 'Part of {model}: it goes when the model goes.').replace('{model}', rawCreative.model?.of_title || tt('library.anim.its_model', 'its model'))}
              </span>
            ) : (
              <button
                onClick={() => setConfirmDelete(true)}
                className="ml-auto rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] transition hover:text-red-400 hover:border-red-500/40"
              >
                {t('library.delete')}
              </button>
            )}
          </div>
        )}
      </div>
    </Drawer>
  );
}

// ── Media player ────────────────────────────────────────────────────────
//
// Custom player replacing the native browser controls, which look jarring
// against the dark purple dashboard theme. Minimal surface: play/pause,
// scrubber with played portion + hover preview, time readout, and (for
// video) a fullscreen toggle. Volume is intentionally out — users keep
// it at the OS level for AI-generated media and the bar bloats fast.
//
// The <video> element stays visible in the card with controls overlaid
// at the bottom; <audio> renders just the control bar on a transparent
// background because the surrounding modal already carries the icon and
// title above it.
function formatClockTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// Deterministic decorative waveform envelope — layered sines over the bar index.
// The SAME curve Creative Studio's WaveformPlayer uses, so voiceovers read
// identically across the two surfaces. We don't decode the real audio; the bars
// are a stable visual (a click opens the interactive player below).
function waveAmp(i: number): number {
  const cl = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
  const a = Math.sin(i * 0.45) * 0.5 + 0.5;
  const b = Math.sin(i * 0.13 + 1.7) * 0.5 + 0.5;
  const c = Math.sin(i * 0.9 + 0.3) * 0.25 + 0.25;
  return cl(0.12 + (a * 0.55 + b * 0.3 + c * 0.15) * 0.88, 0.06, 1);
}

const WAVE_PANEL_BG = 'radial-gradient(120% 140% at 50% 0%, #171021, #0c0814)';

// Static mini-waveform for audio cards in the grid — cheap (no <audio>, no
// canvas), just accent bars. Mirrors the Creative Studio waveform look so a
// voiceover card reads as audio at a glance instead of a generic mic icon.
function MiniWaveform() {
  const bars = 30;
  return (
    <div className="flex h-28 w-full items-center justify-center gap-[3px] px-4" style={{ background: WAVE_PANEL_BG }}>
      {Array.from({ length: bars }).map((_, i) => (
        <span
          key={i}
          style={{ height: `${Math.round(waveAmp(i) * 72) + 6}%`, width: 3, borderRadius: 2, background: 'var(--accent)', opacity: 0.4 + waveAmp(i) * 0.5 }}
        />
      ))}
    </div>
  );
}

// Interactive waveform player for the preview modal (audio kinds). Canvas
// waveform doubles as the scrubber; a hidden <audio> drives progress. This is
// the Creative Studio WaveformPlayer's design, Library-styled and read-only
// (no generating overlay / fake sweep — a saved clip always has a src).
function LibraryWaveform({ src }: { src: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0); // 0..1
  const [duration, setDuration] = useState(0);
  const progressRef = useRef(0);
  useEffect(() => { progressRef.current = progress; }, [progress]);
  useEffect(() => { setPlaying(false); setProgress(0); setDuration(0); }, [src]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current; if (!canvas) return;
    const cssW = canvas.clientWidth, cssH = canvas.clientHeight;
    if (!cssW || !cssH) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const accent = getComputedStyle(canvas).getPropertyValue('--accent').trim() || '#c9a2ff';
    const barW = 3, gap = 2, step = barW + gap;
    const count = Math.max(1, Math.floor(cssW / step));
    const mid = cssH / 2;
    const p = progressRef.current;
    for (let i = 0; i < count; i++) {
      const h = Math.max(2, waveAmp(i) * (cssH * 0.86));
      const x = i * step;
      const played = (i + 0.5) / count <= p;
      ctx.globalAlpha = played ? 1 : 0.26;
      ctx.fillStyle = accent;
      const y = mid - h / 2;
      const r = Math.min(1.5, barW / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + barW, y, x + barW, y + h, r);
      ctx.arcTo(x + barW, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + barW, y, r);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(Math.max(0, Math.min(1, p)) * cssW - 0.75, 0, 1.5, cssH);
  }, []);

  useEffect(() => { draw(); }, [progress, draw]);
  useEffect(() => {
    draw();
    const el = wrapRef.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(el);
    return () => ro.disconnect();
  }, [draw]);

  const toggle = () => {
    const a = audioRef.current; if (!a) return;
    if (playing) a.pause();
    else { if (progressRef.current >= 1) a.currentTime = 0; void a.play().catch(() => {}); }
  };
  const seek = (clientX: number) => {
    const r = canvasRef.current?.getBoundingClientRect(); if (!r) return;
    const frac = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    setProgress(frac);
    const a = audioRef.current;
    if (a && Number.isFinite(a.duration)) a.currentTime = frac * a.duration;
  };

  return (
    <div className="flex flex-col items-center py-8 bg-[var(--bg-input)]">
      <div className="w-[min(92%,480px)] rounded-2xl border border-[var(--border-card)] p-5 flex flex-col gap-4" style={{ background: WAVE_PANEL_BG }}>
        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          onLoadedMetadata={e => setDuration(e.currentTarget.duration || 0)}
          onTimeUpdate={e => { const a = e.currentTarget; if (a.duration > 0) setProgress(a.currentTime / a.duration); }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          className="hidden"
        />
        <div ref={wrapRef} className="relative w-full h-[110px]">
          <canvas
            ref={canvasRef}
            onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); seek(e.clientX); }}
            onPointerMove={e => { if (e.buttons) seek(e.clientX); }}
            className="w-full h-full block cursor-pointer touch-none"
          />
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={toggle}
            aria-label={playing ? t('input.pause_aria') : t('library.play')}
            className="flex-shrink-0 w-9 h-9 rounded-full bg-[var(--accent)] hover:bg-[var(--accent)]/90 text-white flex items-center justify-center border-none cursor-pointer transition"
          >
            {playing
              ? <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
              : <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>}
          </button>
          <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
            {formatClockTime(progress * duration)} / {formatClockTime(duration)}
          </span>
        </div>
      </div>
    </div>
  );
}

function MediaPlayer({ src, kind }: { src: string; kind: 'audio' | 'video' }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [hoverPct, setHoverPct] = useState<number | null>(null);

  const el = (): HTMLMediaElement | null => (kind === 'audio' ? audioRef.current : videoRef.current);

  useEffect(() => {
    const m = el();
    if (!m) return;
    const onTime = () => setCurrent(m.currentTime);
    const onMeta = () => setDuration(m.duration || 0);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onEnded = () => setPlaying(false);
    m.addEventListener('timeupdate', onTime);
    m.addEventListener('loadedmetadata', onMeta);
    m.addEventListener('durationchange', onMeta);
    m.addEventListener('play', onPlay);
    m.addEventListener('pause', onPause);
    m.addEventListener('ended', onEnded);
    return () => {
      m.removeEventListener('timeupdate', onTime);
      m.removeEventListener('loadedmetadata', onMeta);
      m.removeEventListener('durationchange', onMeta);
      m.removeEventListener('play', onPlay);
      m.removeEventListener('pause', onPause);
      m.removeEventListener('ended', onEnded);
    };
  }, [kind]);

  const toggle = () => {
    const m = el();
    if (!m) return;
    if (playing) m.pause(); else void m.play();
  };

  const scrubTo = (clientX: number) => {
    const track = trackRef.current;
    const m = el();
    if (!track || !m || !duration) return;
    const rect = track.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    m.currentTime = pct * duration;
  };

  const onTrackMove = (e: React.MouseEvent) => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    setHoverPct(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)));
  };

  const toggleFullscreen = () => {
    const v = videoRef.current;
    if (!v) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void v.requestFullscreen();
  };

  const playedPct = duration > 0 ? (current / duration) * 100 : 0;

  return (
    <div className={`relative w-full rounded-lg overflow-hidden ${kind === 'video' ? 'bg-black' : 'bg-[var(--bg-card)] border border-[var(--border-card)]'}`}>
      {kind === 'video' ? (
        <video
          ref={videoRef}
          src={src}
          preload="metadata"
          onClick={toggle}
          className="w-full max-h-[60vh] block cursor-pointer"
        />
      ) : (
        <audio ref={audioRef} src={src} preload="metadata" className="hidden" />
      )}

      {/* Control bar */}
      <div
        className={`${kind === 'video'
          ? 'absolute left-0 right-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-3 py-2.5'
          : 'px-3 py-2.5'
        } flex items-center gap-3 text-[11px] text-[var(--text-primary)]`}
      >
        <button
          onClick={toggle}
          aria-label={playing ? t('input.pause_aria') : t('library.play')}
          className="flex-shrink-0 w-8 h-8 rounded-full bg-[var(--accent)] hover:bg-[var(--accent)]/90 text-white flex items-center justify-center border-none cursor-pointer transition"
        >
          {playing ? (
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>
          ) : (
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v13.72c0 .78.86 1.25 1.52.83l10.76-6.86a1 1 0 000-1.66L9.52 4.31C8.86 3.89 8 4.36 8 5.14z"/></svg>
          )}
        </button>

        <span className="tabular-nums text-[10px] opacity-70 min-w-[34px] text-right">{formatClockTime(current)}</span>

        {/* Scrubber track */}
        <div
          ref={trackRef}
          onClick={e => scrubTo(e.clientX)}
          onMouseMove={onTrackMove}
          onMouseLeave={() => setHoverPct(null)}
          className={`relative flex-1 h-1.5 rounded-full cursor-pointer ${kind === 'video' ? 'bg-white/20' : 'bg-[var(--border)]'}`}
        >
          {/* Played portion */}
          <div
            className="absolute inset-y-0 left-0 bg-[var(--accent)] rounded-full"
            style={{ width: `${playedPct}%` }}
          />
          {/* Hover marker */}
          {hoverPct !== null && (
            <div
              className="absolute top-1/2 -translate-y-1/2 w-0.5 h-3 bg-[var(--accent)]/60 pointer-events-none"
              style={{ left: `${hoverPct * 100}%` }}
            />
          )}
          {/* Thumb on played end */}
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-[var(--accent)] shadow-md pointer-events-none"
            style={{ left: `${playedPct}%` }}
          />
        </div>

        <span className="tabular-nums text-[10px] opacity-70 min-w-[34px]">{formatClockTime(duration)}</span>

        {kind === 'video' && (
          <button
            onClick={toggleFullscreen}
            aria-label={t('library.fullscreen')}
            className="flex-shrink-0 w-7 h-7 rounded hover:bg-white/10 text-white flex items-center justify-center border-none cursor-pointer transition"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 14v6h6M20 10V4h-6M20 4l-7 7M4 20l7-7"/></svg>
          </button>
        )}
      </div>
    </div>
  );
}

// ── New document modal ──────────────────────────────────────────────────
//
// Small create flow for the Library's Documents tab. Exposes the same
// blank-format and template options as Creative Studio's Documents tab
// without duplicating the rich card layout — Library is a browse surface
// first, creation second. Both actions route through existing host
// messages (create_blank_document / create_from_template) which handle
// the filename prompt (vscode.window.showInputBox) and write to
// documents/ on disk. After the write fires, the local library scan
// picks up the new file and it surfaces in this tab.
// label/desc carry i18n keys; resolved with t() at render time so the
// modal re-localises when the user changes language. Format names that
// stay English everywhere (CSV / Markdown / PDF) keep literal labels.
const BLANK_FORMATS: { id: BlankFormat; labelKey: string; label: string; icon: string; ext: string }[] = [
  { id: 'docx', labelKey: 'library.format.word',  label: 'Word Document', icon: '\u{1F4C4}', ext: '.docx' },
  { id: 'xlsx', labelKey: 'library.format.spreadsheet', label: 'Spreadsheet', icon: '\u{1F4CA}', ext: '.xlsx' },
  { id: 'csv',  labelKey: '', label: 'CSV',            icon: '\u{1F4C8}', ext: '.csv'  },
  { id: 'md',   labelKey: '', label: 'Markdown',       icon: '\u{1F4DD}', ext: '.md'   },
  { id: 'pdf',  labelKey: '', label: 'PDF',            icon: '\u{1F4D1}', ext: '.pdf'  },
];

const TEMPLATES: { id: TemplateId; labelKey: string; descKey: string; icon: string }[] = [
  { id: 'proposal',      labelKey: 'library.template.proposal.label', descKey: 'library.template.proposal.desc', icon: '\u{1F4BC}' },
  { id: 'report',        labelKey: 'library.template.report.label',   descKey: 'library.template.report.desc',   icon: '\u{1F4C8}' },
  { id: 'invoice',       labelKey: 'library.template.invoice.label',  descKey: 'library.template.invoice.desc',  icon: '\u{1F9FE}' },
  { id: 'letter',        labelKey: 'library.template.letter.label',   descKey: 'library.template.letter.desc',   icon: '\u{2709}\u{FE0F}' },
  { id: 'meeting_notes', labelKey: 'library.template.meeting.label',  descKey: 'library.template.meeting.desc',  icon: '\u{1F5D2}\u{FE0F}' },
  { id: 'resume',        labelKey: 'library.template.resume.label',   descKey: 'library.template.resume.desc',   icon: '\u{1F465}' },
];

function NewDocumentModal({ onClose }: { onClose: () => void }) {
  const createBlank = (format: BlankFormat) => {
    post({ type: 'create_blank_document', format });
    onClose();
  };
  const createTemplate = (template: TemplateId) => {
    post({ type: 'create_from_template', template });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-6"
      onClick={onClose}
    >
      <div
        onClick={e => e.stopPropagation()}
        className="relative w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] shadow-2xl p-6"
      >
        <button
          onClick={onClose}
          className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/20 hover:bg-black/40 text-[var(--text-muted)] hover:text-white flex items-center justify-center text-lg border-none cursor-pointer transition"
          aria-label={t('dash.library.close')}
        >
          ×
        </button>

        <h2 className="text-base font-semibold text-[var(--text-primary)] mb-1">{t('library.new_document')}</h2>
        <p className="text-xs text-[var(--text-muted)] mb-5">
          {t('library.new_document_note_pre')} <code className="font-mono text-[10px] px-1 rounded bg-[var(--bg-input)]">documents/</code> {t('library.new_document_note_post')}
        </p>

        <h3 className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-medium mb-2">{t('library.blank_file')}</h3>
        <div className="grid grid-cols-3 gap-2 mb-5">
          {BLANK_FORMATS.map(f => (
            <button
              key={f.id}
              onClick={() => createBlank(f.id)}
              className="flex flex-col items-center gap-1.5 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] p-3 text-center transition hover:border-[var(--accent)]/50 hover:bg-[var(--accent)]/5 cursor-pointer"
            >
              <span className="text-2xl">{f.icon}</span>
              <span className="text-[11px] font-medium text-[var(--text-primary)]">{f.labelKey ? t(f.labelKey) : f.label}</span>
              <span className="text-[9px] text-[var(--text-muted)]">{f.ext}</span>
            </button>
          ))}
        </div>

        <h3 className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-medium mb-2">{t('library.from_template')}</h3>
        <div className="grid grid-cols-2 gap-2">
          {TEMPLATES.map(tmpl => (
            <button
              key={tmpl.id}
              onClick={() => createTemplate(tmpl.id)}
              className="flex items-start gap-2.5 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] p-3 text-left transition hover:border-[var(--accent)]/50 hover:bg-[var(--accent)]/5 cursor-pointer"
            >
              <span className="text-xl shrink-0">{tmpl.icon}</span>
              <div className="min-w-0">
                <span className="block text-[11px] font-medium text-[var(--text-primary)]">{t(tmpl.labelKey)}</span>
                <span className="block text-[10px] text-[var(--text-muted)] leading-snug">{t(tmpl.descKey)}</span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Asset card ──────────────────────────────────────────────────────────

/**
 * One document, however many files it was rendered into.
 *
 * `Sacred-Crossing-Overview.md`, `.docx` and `.pdf` are not three documents —
 * they are one document and two copies of it, and showing three tiles for one
 * thing is what made a single request look like clutter. Grouping happens in
 * the VIEW: nothing moves on disk, no folders are created, and turning this
 * off would restore the old listing exactly.
 *
 * Keyed on directory + stem, so two documents of the same name in different
 * folders stay apart.
 */
export interface DocumentGroup {
  key: string;
  /** Filename stem — what the document is called. */
  title: string;
  /** The source (.md) when there is one, otherwise the first file found. */
  primary: UnifiedItem;
  /** Every file, source first then exports, newest-modified order preserved. */
  members: UnifiedItem[];
  /** Lowercase extensions present, source first. */
  formats: string[];
}

/** '.../a/b/Report.docx' → { dir: '.../a/b', stem: 'Report', ext: 'docx' } */
function splitPath(path: string): { dir: string; stem: string; ext: string } {
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  const dir = slash >= 0 ? path.slice(0, slash) : '';
  const base = slash >= 0 ? path.slice(slash + 1) : path;
  const dot = base.lastIndexOf('.');
  return dot > 0
    ? { dir, stem: base.slice(0, dot), ext: base.slice(dot + 1).toLowerCase() }
    : { dir, stem: base, ext: '' };
}

const SOURCE_EXTENSIONS = new Set(['md', 'markdown', 'txt', 'csv']);

function groupDocuments(items: UnifiedItem[]): DocumentGroup[] {
  const groups = new Map<string, DocumentGroup>();
  for (const item of items) {
    const raw = (item.raw as Partial<LibraryImage>).path ?? item.title;
    const { dir, stem, ext } = splitPath(raw);
    const key = `${dir}/${stem}`.toLowerCase();

    let group = groups.get(key);
    if (!group) {
      group = { key, title: stem, primary: item, members: [], formats: [] };
      groups.set(key, group);
    }
    group.members.push(item);
    // The source leads: it is the document, and the exports are copies of it.
    if (SOURCE_EXTENSIONS.has(ext)) {
      group.primary = item;
      group.members.sort((a, b) => {
        const ea = splitPath((a.raw as Partial<LibraryImage>).path ?? a.title).ext;
        const eb = splitPath((b.raw as Partial<LibraryImage>).path ?? b.title).ext;
        return Number(SOURCE_EXTENSIONS.has(eb)) - Number(SOURCE_EXTENSIONS.has(ea));
      });
    }
  }
  for (const group of groups.values()) {
    group.formats = group.members.map(
      (m) => splitPath((m.raw as Partial<LibraryImage>).path ?? m.title).ext,
    ).filter(Boolean);
  }
  return [...groups.values()];
}

/**
 * Per-format tint for a document tile.
 *
 * A document has no thumbnail, so the tile used to be a large grey glyph
 * repeated down the page — three files that looked identical until you read
 * the filename. The extension is the one thing that distinguishes them and it
 * was buried in the name, so it becomes the art: legible at a glance, and
 * coloured by family so PDFs and spreadsheets separate without being read.
 */
const DOC_FORMAT_TINTS: Record<string, { fg: string; bg: string }> = {
  pdf:  { fg: '#f87171', bg: 'rgba(248,113,113,0.12)' },
  doc:  { fg: '#60a5fa', bg: 'rgba(96,165,250,0.12)' },
  docx: { fg: '#60a5fa', bg: 'rgba(96,165,250,0.12)' },
  odt:  { fg: '#c084fc', bg: 'rgba(192,132,252,0.12)' },
  ods:  { fg: '#c084fc', bg: 'rgba(192,132,252,0.12)' },
  xls:  { fg: '#4ade80', bg: 'rgba(74,222,128,0.12)' },
  xlsx: { fg: '#4ade80', bg: 'rgba(74,222,128,0.12)' },
  csv:  { fg: '#4ade80', bg: 'rgba(74,222,128,0.12)' },
  md:   { fg: '#fbbf24', bg: 'rgba(251,191,36,0.12)' },
  txt:  { fg: '#94a3b8', bg: 'rgba(148,163,184,0.12)' },
  rtf:  { fg: '#94a3b8', bg: 'rgba(148,163,184,0.12)' },
};

/** Extension of a filename, lowercase and without the dot. '' when there is
 *  none, or when the dot belongs to a directory rather than the file. */
function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  const slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
  return dot > slash && dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

function AssetCard({
  item,
  selected,
  onSelect,
}: {
  item: UnifiedItem;
  selected: boolean;
  onSelect: () => void;
}) {
  const rawAny = item.raw as Partial<CreativeAsset & LibraryImage>;
  const mediaUrl = rawAny.url || rawAny.webviewUri || rawAny.dataUri || undefined;
  const isVideo = item.kind === 'video';
  const isAudio = item.kind === 'voice' || item.kind === 'music' || item.kind === 'sfx';
  // Documents and spreadsheets have no thumbnail; the format becomes the art.
  const docExt = item.thumbnail ? '' : fileExtension(item.title);
  const docFormat = docExt ? DOC_FORMAT_TINTS[docExt] : undefined;
  const anim = item.kind === 'animation' ? rawAny.model : undefined;
  return (
    <button
      onClick={onSelect}
      className={`group relative block w-full rounded-xl overflow-hidden border bg-[var(--bg-card)] text-left transition hover:border-[var(--accent)]/50 ${
        selected ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/30' : 'border-[var(--border)]'
      }`}
    >
      {anim?.has_movie && mediaUrl ? (
        // An animation shows itself moving, quietly, over and over.
        // Its model's picture sits under it, so the card is never empty.
        <video src={mediaUrl} poster={anim.poster_url} autoPlay muted loop playsInline className="h-24 w-full bg-[#1b1d24] object-contain pointer-events-none" />
      ) : item.thumbnail ? (
        // An icon or a logo is shown WHOLE. `cover` is right for a photo — a
        // frame filling its card is the gallery look — but it crops a square
        // icon on a wide card to the middle of the glyph, which for a bell
        // meant a card showing an orange curve and nothing you could name.
        <img
          src={item.thumbnail}
          alt={item.title}
          className={item.designType === 'icon' || item.designType === 'logo' || item.kind === 'model' || item.kind === 'gimp' || item.kind === 'animation'
            ? 'h-24 w-full object-contain p-3'
            : 'h-24 w-full object-cover'}
          loading="lazy"
        />
      ) : isVideo && mediaUrl ? (
        // First frame as a poster + a play glyph — reads as a video, not a 🎬 icon.
        <div className="relative h-24 w-full bg-black">
          <video src={mediaUrl} preload="metadata" muted className="h-24 w-full object-cover pointer-events-none" />
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <span className="w-8 h-8 rounded-full bg-black/50 flex items-center justify-center">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="#fff" aria-hidden><path d="M8 5v14l11-7z" /></svg>
            </span>
          </div>
        </div>
      ) : isAudio ? (
        <MiniWaveform />
      ) : docFormat ? (
        <div
          className="flex h-24 w-full flex-col items-center justify-center gap-1"
          style={{ background: docFormat.bg }}
        >
          <span
            className="font-mono text-[17px] font-semibold tracking-[0.14em]"
            style={{ color: docFormat.fg }}
          >
            {docExt.toUpperCase()}
          </span>
          <span className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]">
            {item.kind}
          </span>
        </div>
      ) : (
        <div className="flex h-24 w-full items-center justify-center text-3xl opacity-40">
          {ASSET_TYPE_ICONS[item.kind] || '\u{1F4C4}'}
        </div>
      )}
      {clipsOf(item).length > 0 && <ClipBadge n={clipsOf(item).length} className="absolute right-1.5 top-1.5" />}
      {anim && <span className="absolute right-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[9px] font-medium text-white">{animLine(anim)}</span>}
      <div className="p-2.5">
        <p className="truncate text-[11px] font-medium text-[var(--text-primary)]">{item.title}</p>
        <div className="mt-1 flex items-center justify-between gap-1">
          <span className="rounded px-1.5 py-0.5 text-[9px] font-medium bg-[var(--text-muted)]/10 text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1"><Icon.local size={10} />local</span>
          </span>
          <span className="text-[9px] text-[var(--text-muted)]">
            {/* The kind is on the tile for documents, so show when it was made
                instead of saying "document" twice. */}
            {docFormat && item.createdAt
              ? new Date(item.createdAt).toLocaleDateString()
              : item.kind}
          </span>
        </div>
      </div>
    </button>
  );
}

/** Says a card moves, and how many animations it holds. */
function ClipBadge({ n, className }: { n: number; className: string }) {
  return (
    <span className={`${className} inline-flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-[9px] font-medium text-white`}>
      <svg width="8" height="8" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M8 5v14l11-7z" /></svg>
      {clipCount(n)}
    </span>
  );
}

/** List-view row — same item, horizontal layout. Mirrors the IDE Library's
 *  list mode: small thumbnail, title + kind, source badge on the right. */
/**
 * A document tile: one card, however many files the document exists as.
 *
 * The art is the source's format, and the exports sit under it as chips — so
 * "this is a Markdown document that also exists as a PDF" reads at a glance,
 * where three separate tiles read as three unrelated things.
 */
function DocumentCard({
  group,
  selected,
  onSelect,
  showSource,
}: {
  group: DocumentGroup;
  selected: boolean;
  onSelect: () => void;
  showSource: boolean;
}) {
  // What the tile is allowed to say. The art headlines the FIRST visible
  // format and the chips carry the rest — so nothing is both hidden by the
  // checkbox and shouted from the artwork (the tile read "MD" in large type
  // while the chips said PDF and DOCX), and no format is stated twice.
  const visible = showSource
    ? group.formats
    : group.formats.filter((f) => !SOURCE_EXTENSIONS.has(f));
  // A source-only document has nothing else to show, so it shows its source
  // rather than an empty square — and the chip row says as much.
  const sourceOnly = visible.length === 0;
  const headline = sourceOnly
    ? splitPath((group.primary.raw as Partial<LibraryImage>).path ?? group.primary.title).ext
    : visible[0];
  const tint = DOC_FORMAT_TINTS[headline];
  const chips = sourceOnly ? [] : visible.slice(1);

  return (
    <button
      onClick={onSelect}
      className={`group relative block w-full rounded-xl overflow-hidden border bg-[var(--bg-card)] text-left transition hover:border-[var(--accent)]/50 ${
        selected ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/30' : 'border-[var(--border)]'
      }`}
    >
      <div
        className="flex h-24 w-full flex-col items-center justify-center gap-1"
        style={{ background: tint?.bg ?? 'rgba(148,163,184,0.10)' }}
      >
        <span
          className="font-mono text-[17px] font-semibold tracking-[0.14em]"
          style={{ color: tint?.fg ?? 'var(--text-muted)' }}
        >
          {headline.toUpperCase()}
        </span>
        <span className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]">
          {group.primary.kind}
        </span>
      </div>
      <div className="p-2.5">
        <p className="truncate text-[11px] font-medium text-[var(--text-primary)]">{group.title}</p>
        <div className="mt-1 flex items-center justify-between gap-1">
          <span className="flex flex-wrap items-center gap-1">
            {chips.length === 0 ? (
              <span className="text-[9px] text-[var(--text-muted)]">{tt('library.source_only', 'source only')}</span>
            ) : chips.map((ext) => {
              const t = DOC_FORMAT_TINTS[ext];
              return (
                <span
                  key={ext}
                  className="rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase"
                  style={{ background: t?.bg ?? 'rgba(148,163,184,0.12)', color: t?.fg ?? 'var(--text-muted)' }}
                >
                  {ext}
                </span>
              );
            })}
          </span>
          <span className="shrink-0 text-[9px] text-[var(--text-muted)]">
            {group.primary.createdAt ? new Date(group.primary.createdAt).toLocaleDateString() : ''}
          </span>
        </div>
      </div>
    </button>
  );
}

function AssetRow({
  item,
  selected,
  onSelect,
}: {
  item: UnifiedItem;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      onClick={onSelect}
      className={`group flex w-full items-center gap-3 rounded-lg border bg-[var(--bg-card)] p-2 text-left transition hover:border-[var(--accent)]/50 ${
        selected ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/30' : 'border-[var(--border)]'
      }`}
    >
      {item.kind === 'animation' && (item.raw as Partial<CreativeAsset>).model?.has_movie && (item.raw as Partial<CreativeAsset>).url ? (
        <video src={(item.raw as Partial<CreativeAsset>).url!} poster={(item.raw as Partial<CreativeAsset>).model?.poster_url} autoPlay muted loop playsInline className="h-10 w-10 flex-shrink-0 rounded bg-[#1b1d24] object-contain pointer-events-none" />
      ) : item.thumbnail ? (
        <img
          src={item.thumbnail}
          alt={item.title}
          className="h-10 w-10 flex-shrink-0 rounded object-cover"
          loading="lazy"
        />
      ) : (
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded bg-[var(--text-muted)]/10 text-lg opacity-50">
          {ASSET_TYPE_ICONS[item.kind] || '\u{1F4C4}'}
        </div>
      )}
      <p className="min-w-0 flex-1 truncate text-[12px] font-medium text-[var(--text-primary)]">{item.title}</p>
      {clipsOf(item).length > 0 && <ClipBadge n={clipsOf(item).length} className="flex-shrink-0" />}
      <span className="flex-shrink-0 rounded px-1.5 py-0.5 text-[9px] font-medium bg-[var(--text-muted)]/10 text-[var(--text-muted)]">
        {'\u{1F4BE} local'}
      </span>
      <span className="flex-shrink-0 text-[9px] text-[var(--text-muted)]">{item.kind}</span>
    </button>
  );
}

/** Grid/list view switch — small segmented toggle. Shared by Assets +
 *  Documents tabs so the two surfaces stay consistent. */
function ViewToggle({
  mode,
  onChange,
}: {
  mode: 'grid' | 'list';
  onChange: (m: 'grid' | 'list') => void;
}) {
  return (
    <div className="flex items-center gap-0.5 rounded-lg border border-[var(--border-card)] p-0.5">
      {(['grid', 'list'] as const).map(v => (
        <button
          key={v}
          onClick={() => onChange(v)}
          title={v === 'grid' ? 'Grid view' : 'List view'}
          className={`rounded-md px-2 py-1 text-[12px] leading-none transition ${
            mode === v
              ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
          }`}
        >
          {v === 'grid' ? <Icon.grid size={14} /> : <Icon.list size={14} />}
        </button>
      ))}
    </div>
  );
}
