import { useState, useEffect } from 'react';
import { PdfFontsSetting, type PdfFontsState } from '../components/PdfFontsSetting';
import { t, tt, initLocale, pendingLocaleRequest, useLocale, languageOptions } from '../i18n';
import { post } from '../App';
import { Select } from '../components/Select';
import { ChevronDownIcon } from '../components/Icons';
import { Icon } from '../components/Icon';
import { DataPortability } from '../components/DataPortability';
import { FactoryResetDialog } from '../components/FactoryResetDialog';
import { ModelProfiles } from '../components/ModelProfiles';
import { FleetsSettings } from '../components/FleetsSettings';
import { LocalServers } from '../components/LocalServers';
import { Sheet } from '../components/Sheet';
import {
  ALL_CATEGORIES, CATEGORY_TOOL_HINTS, effectiveCategoryPermissions, shownPermissionMode, withCategoryPermission,
} from '@ava/core/permission-categories';
import type { DashboardSettings, ProviderKeyStatus } from '../types/messages';

interface SettingsProps {
  settings: DashboardSettings;
  onSettingsChange: (s: DashboardSettings) => void;
  providerKeys: ProviderKeyStatus;
  showProviderKeys: boolean;
}

const CATEGORY_ICONS: Record<(typeof ALL_CATEGORIES)[number], React.ReactNode> = {
  file_ops: <Icon.folder size={14} />, shell: <Icon.code size={14} />, git: <Icon.git size={14} />,
  web: <Icon.globe size={14} />, media: <Icon.palette size={14} />, blender: <Icon.cube size={14} />,
  design: <Icon.pencil size={14} />, database: <Icon.database size={14} />, system: <Icon.monitor size={14} />,
  documents: <Icon.file size={14} />, memory: <Icon.brain size={14} />, learning: <Icon.course size={14} />,
};

// ── Static Data ──────────────────────────────────────────────────────────────

// Key pages checked against each provider's own docs, 1 Nov 2026 — the same
// links onboarding uses (components/WelcomeOnboarding.tsx).
const PROVIDERS = [
  {
    id: 'deepseek' as const,
    name: 'DeepSeek',
    placeholder: 'sk-...',
    signupUrl: 'https://platform.deepseek.com/api_keys',
    description: 'DeepSeek V4.1 Flash — 1M context, multimodal, MIT open-weight',
  },
  {
    id: 'kimi' as const,
    name: 'Kimi (Moonshot)',
    placeholder: 'sk-...',
    signupUrl: 'https://platform.kimi.ai/console/api-keys',
    description: 'Kimi K2.7 Code — agentic coding leader',
  },
  {
    id: 'glm' as const,
    name: 'GLM (Zhipu AI)',
    placeholder: '...',
    signupUrl: 'https://z.ai/manage-apikey/apikey-list',
    description: 'GLM-5.4 — 1M context, reads images, strong coding',
  },
  {
    id: 'qwen' as const,
    name: 'Qwen (Alibaba)',
    placeholder: 'sk-...',
    signupUrl: 'https://modelstudio.console.alibabacloud.com/ap-southeast-1/settings/api-key',
    description: 'One key: chat, images, voice and video. Make it in the Singapore region.',
  },
  {
    id: 'mistral' as const,
    name: 'Mistral AI',
    placeholder: '...',
    signupUrl: 'https://console.mistral.ai/api-keys',
    description: 'Mistral Large 3, Medium 3.5, Small 4 — European, vision',
  },
  {
    id: 'xiaomi' as const,
    name: 'Xiaomi (MiMo)',
    placeholder: '...',
    signupUrl: 'https://platform.xiaomimimo.com/#/console/api-keys',
    description: 'MiMo V2.6 — Pro, Flash and Pro UltraSpeed; MIT open weights, 1M context, full modality',
  },
  {
    id: 'tencent' as const,
    name: 'Tencent TokenHub (Hunyuan)',
    placeholder: '...',
    signupUrl: 'https://console.tencentcloud.com/tokenhub/apikey',
    description: 'Hunyuan Hy3 — open-weight MoE, agentic, 262K context, very cheap',
  },
  {
    id: 'nvidia' as const,
    name: 'NVIDIA',
    placeholder: 'nvapi-...',
    signupUrl: 'https://build.nvidia.com/settings/api-keys',
    description: 'Nemotron 3 Ultra — open-weight, 1M context, frontier reasoning (BYOK)',
  },
  {
    id: 'minimax' as const,
    name: 'MiniMax',
    placeholder: '...',
    signupUrl: 'https://platform.minimax.io/console/keys',
    description: 'MiniMax M4 and M3.1 Flash for chat, plus images, voice and video in the Creative Studio',
  },
  {
    id: 'brave' as const,
    name: 'Brave Search (optional)',
    placeholder: '...',
    signupUrl: 'https://api-dashboard.search.brave.com/app/keys',
    description: 'Better web search for Ava. Without it she searches with DuckDuckGo.',
  },
];

// ── Component ────────────────────────────────────────────────────────────────

export function Settings({
  settings,
  onSettingsChange,
  providerKeys,
  showProviderKeys,
}: SettingsProps) {
  useLocale();
  const [resetOpen, setResetOpen] = useState(false);
  const [local, setLocal] = useState<DashboardSettings>(settings);
  const [providerInputs, setProviderInputs] = useState<Record<string, string>>({});
  const [editingProvider, setEditingProvider] = useState<string | null>(null);
  const [savingProvider, setSavingProvider] = useState<string | null>(null);
  const [apiKeysOpen, setApiKeysOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Settings tabs — Models / Permissions / Data / Advanced. Ava's identity
  // (avatar, tone, energy, style) lives in the Account "Ava's Style" tab, not
  // here. State persists so the user lands on whichever tab they last opened.
  // Tabs mirror the IDE: General · Models · Behavior · Privacy (no Desktop —
  // the extension has no desktop-automation surface).
  type SettingsTab = 'general' | 'models' | 'behavior' | 'privacy';
  // Always opens on General. Nothing deep-links into a specific settings tab,
  // so remembering the last one only meant landing somewhere you did not ask
  // for — usually whichever tab you were last debugging.
  const [tab, setTab] = useState<SettingsTab>('general');
  const switchTab = (next: SettingsTab) => setTab(next);

  useEffect(() => setLocal(settings), [settings]);

  // ── Dataset capture config (separate from DashboardSettings) ─────────────
  // Lives at ~/.ava/datasets/config.json with its own granular schema. The
  // extension host owns the file; we sync via dataset:get_config /
  // dataset:set_config messages.
  type DatasetConfigShape = {
    enabled: boolean;
    capture_modes: string[];
    capture_datasets: string[];
    redact_patterns: string[];
    min_trajectory_length: number;
  };
  const ALL_AVA_MODES = ['work', 'plan', 'chat', 'teach', 'security', 'brainstorm'];
  const ALL_DATASET_KINDS = [
    'tool-trajectories', 'persona-handoffs', 'verification-pairs',
    'auto-mode-classification', 'error-recovery', 'memory-operations',
    'continuation-recovery', 'mode-transitions', 'generation-effectiveness',
    'knowledge-pack-effectiveness', 'context-management', 'perception',
  ];
  const [datasetConfig, setDatasetConfig] = useState<DatasetConfigShape | null>(null);
  useEffect(() => {
    post({ type: 'dataset:get_config' } as any);
    function onMessage(e: MessageEvent) {
      const m = e.data;
      if (m && m.type === 'dataset:config') setDatasetConfig(m.config);
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  function saveDatasetConfig(next: DatasetConfigShape): void {
    setDatasetConfig(next);
    post({ type: 'dataset:set_config', config: next } as any);
  }
  function toggleDatasetMode(mode: string): void {
    if (!datasetConfig) return;
    const has = datasetConfig.capture_modes.includes(mode);
    saveDatasetConfig({
      ...datasetConfig,
      capture_modes: has
        ? datasetConfig.capture_modes.filter(m => m !== mode)
        : [...datasetConfig.capture_modes, mode],
    });
  }
  function toggleDatasetKind(kind: string): void {
    if (!datasetConfig) return;
    const has = datasetConfig.capture_datasets.includes(kind);
    saveDatasetConfig({
      ...datasetConfig,
      capture_datasets: has
        ? datasetConfig.capture_datasets.filter(k => k !== kind)
        : [...datasetConfig.capture_datasets, kind],
    });
  }
  function setDatasetMaster(enabled: boolean): void {
    if (!datasetConfig) return;
    // First-time enable auto-fills empty whitelists so capture isn't
    // master-on-but-everything-still-off.
    saveDatasetConfig({
      ...datasetConfig,
      enabled,
      capture_modes: enabled && datasetConfig.capture_modes.length === 0
        ? ALL_AVA_MODES
        : datasetConfig.capture_modes,
      capture_datasets: enabled && datasetConfig.capture_datasets.length === 0
        ? ALL_DATASET_KINDS
        : datasetConfig.capture_datasets,
    });
  }

  // ── Auto-save ────────────────────────────────────────────────────────────

  function saveImmediate<K extends keyof DashboardSettings>(key: K, value: DashboardSettings[K]) {
    const updated = { ...local, [key]: value };
    setLocal(updated);
    onSettingsChange(updated);
    post({ type: 'save_settings', settings: updated });
    if (key === 'language') {
      localStorage.setItem('ava-dashboard-language', value as string);
      // initLocale only switches; the strings for anything but English live
      // with the host and have to be asked for. Without this the picker set
      // the language, had no text for it, and the UI stayed English until the
      // next restart fetched it. Same sequence as the welcome screen's picker.
      initLocale(value as string)
        .then(() => {
          const want = pendingLocaleRequest();
          if (want) post({ type: 'request_locale_strings', locale: want });
        })
        .catch(() => {});
    }
  }

  // What the categories really do, and the mode they add up to. Never worked
  // out here: the registry reads the same functions.
  const shownMode = shownPermissionMode(local.permissionMode, local.categoryPermissions);
  const effectivePerms = effectiveCategoryPermissions(local.permissionMode, local.categoryPermissions);
  // VS Code blocks window.confirm in a webview, so the question is ours.
  const [askAutonomous, setAskAutonomous] = useState(false);

  /** Choosing a mode sets every category to it, so earlier choices are dropped. */
  function choosePreset(mode: 'strict' | 'balanced' | 'autonomous') {
    const updated = { ...local, permissionMode: mode, categoryPermissions: {} };
    setLocal(updated);
    onSettingsChange(updated);
    post({ type: 'set_permission_preset', mode });
  }

  // ── Provider key handlers ────────────────────────────────────────────────

  function handleSaveProviderKey(provider: string) {
    const key = providerInputs[provider]?.trim();
    if (!key) return;
    setSavingProvider(provider);
    post({ type: 'test_provider_key', provider, apiKey: key });
    setProviderInputs(prev => ({ ...prev, [provider]: '' }));
    setEditingProvider(null);
    setTimeout(() => setSavingProvider(null), 1500);
  }

  function handleRemoveProviderKey(provider: string) {
    post({ type: 'remove_provider_key', provider: provider as any });
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  const configuredCount = Object.values(providerKeys).filter(Boolean).length;

  // ── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="w-full pb-12">
      {/* Page Header */}
      <div className="mb-6">
        <h1 className="text-[22px] font-semibold text-[#cdd6f4]">{t('dash.settings.title')}</h1>
        <p className="mt-1.5 text-[13px] text-[#6c7086]">
          {t('dash.settings.subtitle')}
        </p>
      </div>

      {/* ── Tab nav — mirrors IDE Settings 5-tab refactor ────────────── */}
      <div className="mb-6 flex gap-1 border-b border-[var(--border-card)]">
        {([
          { id: 'general' as const,   label: tt('dash.settings.tab.general',  'General') },
          { id: 'models' as const,    label: tt('dash.settings.tab.models',   'Models') },
          { id: 'behavior' as const,  label: tt('dash.settings.tab.behavior', 'Behavior') },
          { id: 'privacy' as const,   label: tt('dash.settings.tab.privacy',  'Privacy') },
        ]).map(t_ => (
          <button
            key={t_.id}
            onClick={() => switchTab(t_.id)}
            className={[
              'px-4 py-2 text-sm transition border-b-2 -mb-px',
              tab === t_.id
                ? 'border-[var(--accent)] text-[var(--text-primary)] font-medium'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]',
            ].join(' ')}
          >
            {t_.label}
          </button>
        ))}
      </div>

      {/* ── Data tab — Privacy + Help train Ava ──────────────────────── */}
      {tab === 'privacy' && <>
      <SectionLabel>{t('dash.settings.section.privacy')}</SectionLabel>
      <div className="mb-4 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-5">
        {/* Auto Memory */}
        <ToggleRow
          icon={<span className="text-base">&#x1f9e0;</span>}
          title={t('dash.settings.auto_memory')}
          description={t('dash.settings.auto_memory_desc')}
          value={local.autoMemory}
          onChange={v => saveImmediate('autoMemory', v)}
        />

      </div>

      {/* ── 3. Dataset capture (Ava action capture) ─────────────────────── */}
      <SectionLabel>{t('dash.settings.dataset_section')}</SectionLabel>
      <div className="mb-4 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-5">
        <ToggleRow
          icon={<span className="text-base">&#x1f9ea;</span>}
          title={t('dash.settings.dataset_capture_title')}
          description={t('dash.settings.dataset_capture_desc')}
          value={datasetConfig?.enabled ?? false}
          onChange={setDatasetMaster}
        />

        {datasetConfig?.enabled && (
          <>
            <Divider />
            <p className="mb-2 text-xs font-semibold text-[var(--text-secondary)]">{t('dash.settings.dataset_modes')}</p>
            <p className="mb-3 text-[11px] text-[var(--text-muted)]">
              {t('dash.settings.dataset_modes_desc')}
            </p>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {ALL_AVA_MODES.map(mode => {
                const on = datasetConfig.capture_modes.includes(mode);
                return (
                  <button
                    key={mode}
                    onClick={() => toggleDatasetMode(mode)}
                    className={`rounded-full border px-3 py-1 text-[11px] transition ${
                      on
                        ? 'border-emerald-400 bg-emerald-400/10 text-emerald-300'
                        : 'border-[var(--border-card)] text-[var(--text-muted)] hover:border-emerald-400/40'
                    }`}
                  >
                    {t('dash.settings.dataset_mode.' + mode)}
                  </button>
                );
              })}
            </div>

            <Divider />
            <p className="mb-2 text-xs font-semibold text-[var(--text-secondary)]">{t('dash.settings.dataset_kinds')}</p>
            <p className="mb-3 text-[11px] text-[var(--text-muted)]">
              {t('dash.settings.dataset_kinds_desc')}
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {ALL_DATASET_KINDS.map(kind => {
                const on = datasetConfig.capture_datasets.includes(kind);
                return (
                  <button
                    key={kind}
                    onClick={() => toggleDatasetKind(kind)}
                    className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-[11px] transition ${
                      on
                        ? 'border-emerald-400/40 bg-emerald-400/5 text-[var(--text-secondary)]'
                        : 'border-[var(--border-card)] text-[var(--text-muted)] hover:border-emerald-400/30'
                    }`}
                  >
                    <span className={on ? 'text-emerald-400' : 'text-[var(--text-muted)]'}>
                      {on ? '\u25cf' : '\u25cb'}
                    </span>
                    <span className="truncate">{t('dash.settings.dataset_kind.' + kind)}</span>
                  </button>
                );
              })}
            </div>

            <p className="mt-4 text-[10px] text-[var(--text-muted)]">
              {t('dash.settings.dataset_note')}
            </p>
          </>
        )}
      </div>


      {/* ── Export / Import ────────────────────────────────────────────
          It used to be a 22px icon at the top of the sidebar, wedged between two
          view controls. Nobody goes to a sidebar to find their data — they come
          to Settings → Data, which is where privacy and data already live. */}
      <SectionLabel>{tt('dash.settings.section.export_import', 'Export & Import')}</SectionLabel>
      <div className="mb-4">
        <DataPortability isOpen inline onClose={() => { /* inline — nothing to close */ }} />
      </div>

      </>}
      {/* ── Permissions tab — Behavior (permission mode + caps) ────── */}
      {tab === 'behavior' && <>
      <SectionLabel>{t('dash.settings.section.behavior')}</SectionLabel>
      <div className="mb-4 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-5">
        <p className="mb-1 text-sm font-semibold">{t('dash.settings.permission')}</p>
        <p className="mb-3 text-xs text-[var(--text-muted)]">{t('dash.settings.permission_desc')}</p>

        <div className="mb-5 grid grid-cols-3 gap-2">
          <PermissionCard
            icon={<span className="text-lg">&#x1f6e1;&#xfe0f;</span>}
            label={t('dash.settings.permission.strict')}
            description={t('dash.settings.permission.strict_desc')}
            selected={shownMode === 'strict'}
            onClick={() => choosePreset('strict')}
          />
          <PermissionCard
            icon={<span className="text-lg">&#x2696;&#xfe0f;</span>}
            label={t('dash.settings.permission.balanced')}
            description={t('dash.settings.permission.balanced_desc')}
            selected={shownMode === 'balanced'}
            onClick={() => choosePreset('balanced')}
          />
          <PermissionCard
            icon={<span className="text-lg">&#x1f680;</span>}
            label={t('dash.settings.permission.autonomous')}
            description={t('dash.settings.permission.autonomous_desc')}
            selected={shownMode === 'autonomous'}
            onClick={() => { if (shownMode !== 'autonomous') setAskAutonomous(true); }}
          />
        </div>

        {askAutonomous && (
          <Sheet title={t('dash.settings.permission.autonomous')} onClose={() => setAskAutonomous(false)}>
            <p className="whitespace-pre-line text-xs leading-relaxed text-[var(--text-secondary)]">{t('dash.settings.autonomous_confirm')}</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setAskAutonomous(false)}
                className="cursor-pointer rounded-lg border border-[var(--border-card)] bg-transparent px-4 py-2 text-xs text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]">
                {t('dash.common.cancel')}
              </button>
              <button type="button" onClick={() => { setAskAutonomous(false); choosePreset('autonomous'); }}
                className="cursor-pointer rounded-lg border-none bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white">
                {t('dash.settings.autonomous_switch')}
              </button>
            </div>
          </Sheet>
        )}

        {shownMode === 'custom' && (
          <div className="mb-3 rounded-lg border border-purple-500/30 bg-purple-500/5 px-3 py-2 text-[11px] text-purple-300">
            {t('dash.settings.custom_banner')}
          </div>
        )}

        {/* Category-level permissions */}
        <details className="mb-4 group">
          <summary className="cursor-pointer text-xs font-semibold text-[var(--text-secondary)] hover:text-white transition select-none">
            {t('dash.settings.customise_by_category')}
          </summary>
          <div className="mt-3 space-y-1.5">
            {ALL_CATEGORIES.map(id => ({ id, icon: CATEGORY_ICONS[id] })).map(cat => {
              const currentPerm = effectivePerms[cat.id];
              return (
                <div key={cat.id} className="flex items-center gap-3 rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)]/30 px-3 py-2">
                  <span className="text-sm">{cat.icon}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-[11px] font-medium text-[var(--text-secondary)]">{t(`dash.perm.cat.${cat.id}`)}</p>
                    <p className="text-[9px] text-[var(--text-muted)] truncate">{CATEGORY_TOOL_HINTS[cat.id]}</p>
                  </div>
                  <div className="flex gap-0.5 rounded-md border border-[var(--border-card)] bg-[var(--bg-card)] p-0.5">
                    {(['auto', 'first_time', 'always_ask'] as const).map(perm => (
                      <button
                        key={perm}
                        onClick={() => {
                          const updated = withCategoryPermission(local.permissionMode, local.categoryPermissions, cat.id, perm);
                          saveImmediate('categoryPermissions', updated);
                          post({ type: 'set_category_permission', category: cat.id, permission: perm });
                        }}
                        className={`px-2 py-0.5 rounded text-[9px] font-medium transition border-none cursor-pointer ${
                          currentPerm === perm
                            ? 'bg-[var(--accent)] text-white'
                            : 'bg-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                        }`}
                      >
                        {perm === 'auto' ? t('dash.settings.perm_auto') : perm === 'first_time' ? t('dash.settings.perm_first_time') : t('dash.settings.perm_always_ask')}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </details>

        <Divider />

        <ToggleRow
          icon={null}
          title={t('dash.settings.stream_responses')}
          description={t('dash.settings.stream_responses_desc')}
          value={local.streamResponses}
          onChange={v => saveImmediate('streamResponses', v)}
        />
      </div>

      </>}
      {/* ── Models tab — Custom Model + Provider keys (BYOK) ────────── */}
      {tab === 'models' && <>
      <SectionLabel>{t('dash.settings.custom_model')}</SectionLabel>
      <LocalServers />

      {/* ── 6. API Keys (collapsible) ───────────────────────────────────── */}
      {showProviderKeys && (
        <>
          <SectionLabel>{t('dash.settings.provider_keys')}</SectionLabel>
          <div className="mb-4 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)]">
            <button
              onClick={() => setApiKeysOpen(!apiKeysOpen)}
              className="flex w-full items-center justify-between p-5 text-left"
            >
              <div>
                <p className="text-sm font-semibold">{t('dash.settings.provider_keys')}</p>
                <p className="text-xs text-[var(--text-muted)]">
                  {configuredCount === 0
                    ? t('dash.settings.no_providers')
                    : t('dash.settings.providers_configured', { count: configuredCount, total: PROVIDERS.length })}
                </p>
              </div>
              <ChevronDownIcon
                className={`h-4 w-4 text-[var(--text-muted)] transition-transform ${apiKeysOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {apiKeysOpen && (
              <div className="border-t border-[var(--border-card)] px-5 pb-5">
                {PROVIDERS.map((provider, i) => (
                  <div key={provider.id}>
                    {i > 0 && <Divider />}
                    <div className="flex items-center justify-between py-1">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{provider.name}</p>
                        <p className="text-[10px] text-[var(--text-muted)]">{provider.description}</p>
                      </div>

                      {providerKeys[provider.id] ? (
                        <div className="flex items-center gap-3">
                          {savingProvider === provider.id ? (
                            <span className="text-xs text-emerald-400">{t('dash.settings.saved')}</span>
                          ) : (
                            <>
                              <span className="font-mono text-xs text-[var(--text-muted)]">
                                &#x2022;&#x2022;&#x2022;&#x2022;&#x2022;&#x2022;
                              </span>
                              <button
                                onClick={() => handleRemoveProviderKey(provider.id)}
                                className="rounded-md px-2 py-1 text-[10px] text-red-400 transition hover:bg-red-500/10"
                              >
                                {t('dash.settings.remove')}
                              </button>
                            </>
                          )}
                        </div>
                      ) : editingProvider === provider.id ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="password"
                            value={providerInputs[provider.id] ?? ''}
                            onChange={e =>
                              setProviderInputs(prev => ({
                                ...prev,
                                [provider.id]: e.target.value,
                              }))
                            }
                            placeholder={provider.placeholder}
                            className="w-48 rounded-md border border-[var(--border-input)] bg-[var(--bg-input)] px-3 py-1.5 font-mono text-xs text-white placeholder-[var(--text-muted)] outline-none transition focus:border-[var(--accent)]"
                            autoFocus
                          />
                          <button
                            onClick={() => handleSaveProviderKey(provider.id)}
                            disabled={!providerInputs[provider.id]?.trim()}
                            className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-[10px] font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
                          >
                            {t('dash.settings.save')}
                          </button>
                          <button
                            onClick={() => {
                              setEditingProvider(null);
                              setProviderInputs(prev => ({ ...prev, [provider.id]: '' }));
                            }}
                            className="rounded-md px-2 py-1.5 text-[10px] text-[var(--text-muted)] transition hover:text-white"
                          >
                            {t('dash.settings.cancel')}
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-[var(--text-muted)]">{t('dash.settings.not_set')}</span>
                          <button
                            onClick={() => setEditingProvider(provider.id)}
                            className="rounded-md border border-[var(--border-input)] px-3 py-1.5 text-[10px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)] hover:text-white"
                          >
                            {t('dash.settings.edit')}
                          </button>
                        </div>
                      )}
                    </div>
                    {!providerKeys[provider.id] && editingProvider !== provider.id && (
                      <a
                        href={provider.signupUrl}
                        className="text-[10px] text-[var(--gradient-start)] hover:underline"
                      >
                        {t('dash.settings.get_api_key')} &rarr;
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}


      </>}
      {/* ── General tab — Language + Welcome tour (mirrors IDE General) ─── */}
      {tab === 'general' && <>
      <SectionLabel>{t('dash.settings.language')}</SectionLabel>
      <div className="mb-4 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-5">
        <Select
          value={local.language}
          onChange={v => saveImmediate('language', v)}
          options={languageOptions()}
        />
      </div>
      <SectionLabel>{tt('dash.settings.blender', 'Blender (3D models)')}</SectionLabel>
      <ToolPathSetting tool="blender" />
      <SectionLabel>{tt('dash.settings.gimp', 'GIMP (2D images)')}</SectionLabel>
      <ToolPathSetting tool="gimp" />
      <SectionLabel>{tt('settings.pdf_fonts.section', 'PDF fonts')}</SectionLabel>
      <PdfFontsRow />
      <SectionLabel>{tt('ext.settings.welcome_tour', 'Welcome tour')}</SectionLabel>
      <div className="mb-4 flex items-center justify-between rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-5">
        <p className="text-xs text-[var(--text-muted)]">{tt('ext.settings.replay_tour_hint', 'See the first-run walkthrough again.')}</p>
        <button
          onClick={() => window.dispatchEvent(new CustomEvent('ava-show-welcome'))}
          className="rounded-lg border border-[color-mix(in_srgb,var(--accent)_35%,transparent)] bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] px-3 py-1.5 text-xs font-semibold text-[#cdd6f4]"
        >
          {tt('ext.settings.replay_tour', 'Replay welcome tour')}
        </button>
      </div>
      </>}

      {/* Advanced settings live under Models, mirroring the IDE. */}
      {tab === 'models' && <>
      {/* Your own fleets (plan 2026-12-09-custom-fleets), above Advanced. */}
      <SectionLabel>{tt('dash.fleets.section', 'Your fleets')}</SectionLabel>
      <div className="mb-4 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-5">
        <FleetsSettings />
      </div>
      <SectionLabel>{t('dash.settings.section.advanced')}</SectionLabel>
      <div className="mb-4 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)]">
        <button
          onClick={() => setAdvancedOpen(!advancedOpen)}
          className="flex w-full items-center justify-between p-5 text-left"
        >
          <div>
            <p className="text-sm font-semibold">{t('dash.settings.advanced_settings')}</p>
            <p className="text-xs text-[var(--text-muted)]">{t('dash.settings.advanced_hint')}</p>
          </div>
          <ChevronDownIcon
            className={`h-4 w-4 text-[var(--text-muted)] transition-transform ${advancedOpen ? 'rotate-180' : ''}`}
          />
        </button>

        {advancedOpen && (
          <div className="border-t border-[var(--border-card)] p-5">
            {/* Model profiles replace the old global Temperature / Max
                Tokens, which were saved but never reached a model call. */}
            <ModelProfiles />

            <Divider />

            {/* Loop Prevention — verify_change before close + fresh-eyes
                escalation on stuck same-signature failures. On by default.
                When off, Ava reverts to pre-loop-prevention behaviour: she
                may declare turns done with file edits that don't compile,
                and same-signature failure loops won't trigger an
                independent review. */}
            <div className="mt-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold">{t('dash.settings.loop_prevention')}</p>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  {t('dash.settings.loop_prevention_desc')}
                </p>
              </div>
              <ToggleSwitch
                value={local.loopPreventionEnabled}
                onChange={v => saveImmediate('loopPreventionEnabled', v)}
              />
            </div>
          </div>
        )}
      </div>

      </>}

      {/* Factory reset — deliberately NOT gated on an account, unlike the
          Danger Zone below it. A BYOK user who never signed in still needs a
          way back to day one. */}
      {tab === 'privacy' && (
        <>
          <SectionLabel>{tt('dash.settings.section.reset', 'Start over')}</SectionLabel>
          <div className="mb-4 rounded-xl border border-red-500/30 bg-[var(--bg-card)] p-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-red-400">
                  {tt('dash.settings.factory_reset', 'Factory reset')}
                </p>
                <p className="text-xs text-red-400/70">
                  {tt('dash.settings.factory_reset_desc',
                    'Choose what to erase and put Ava back to day one. You pick what goes — nothing is assumed.')}
                </p>
              </div>
              <button
                onClick={() => setResetOpen(true)}
                className="shrink-0 rounded-lg border border-red-500/40 px-4 py-2 text-xs font-semibold text-red-400 transition hover:bg-red-500/10"
              >
                {tt('dash.settings.factory_reset_open', 'Choose what to erase')}
              </button>
            </div>
          </div>
          <FactoryResetDialog open={resetOpen} onClose={() => setResetOpen(false)} />
        </>
      )}

    </div>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────

/** Which Blender or GIMP the Design Studio uses. Found by itself in the usual
 *  places; chosen by hand only for an unusual install. Saved in ~/.ava, so the
 *  IDE uses the same one. */
/** The optional bold Chinese/Japanese/Korean pack for PDFs (shared row, host does the work). */
function PdfFontsRow() {
  const [state, setState] = useState<PdfFontsState | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'pdf_fonts_state') { setState(e.data.state); setProgress(null); }
      if (e.data?.type === 'pdf_fonts_progress') setProgress({ done: e.data.done, total: e.data.total });
    };
    window.addEventListener('message', onMessage);
    post({ type: 'pdf_fonts_status' });
    return () => window.removeEventListener('message', onMessage);
  }, []);
  return (
    <PdfFontsSetting state={state} progress={progress}
      onDownload={() => { setProgress({ done: 0, total: state?.sizeBytes ?? 1 }); post({ type: 'pdf_fonts_download' }); }}
      onRemove={() => post({ type: 'pdf_fonts_remove' })} />
  );
}

function ToolPathSetting({ tool }: { tool: 'blender' | 'gimp' }) {
  const label = tool === 'gimp' ? 'GIMP' : 'Blender';
  const [st, setSt] = useState<{ path: string | null; version: string | null; source: string | null; configured: string | null; error?: string } | null>(null);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === `${tool}_status`) setSt(e.data);
    };
    window.addEventListener('message', onMessage);
    post({ type: tool === 'gimp' ? 'get_gimp_status' : 'get_blender_status' });
    return () => window.removeEventListener('message', onMessage);
  }, [tool]);
  const btn = 'rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition';
  return (
    <div className="mb-4 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-5">
      {!st ? (
        <p className="text-xs text-[var(--text-muted)]">{tt(`dash.settings.${tool}_checking`, `Looking for ${label}…`)}</p>
      ) : st.path ? (
        <>
          <p className="text-xs text-[var(--text-primary)]">{label} {st.version} {st.configured ? tt('dash.settings.blender_chosen', '(chosen by you)') : tt('dash.settings.blender_found', '(found automatically)')}</p>
          <p className="mt-1 break-all font-mono text-[10.5px] text-[var(--text-muted)]">{st.path}</p>
        </>
      ) : (
        <p className="text-xs text-[var(--text-secondary)]">
          {tt(`dash.settings.${tool}_missing`, tool === 'gimp'
            ? 'GIMP 3 isn\u2019t installed, or it\u2019s somewhere unusual. It\u2019s free from gimp.org — or choose where yours is.'
            : 'Blender isn\u2019t installed, or it\u2019s somewhere unusual. It\u2019s free from blender.org — or choose where yours is.')}
        </p>
      )}
      {st?.error && <p className="mt-2 text-xs text-red-400">{st.error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={() => post({ type: tool === 'gimp' ? 'choose_gimp_path' : 'choose_blender_path' })} className={btn}>{tt('dash.settings.blender_choose', 'Choose…')}</button>
        {st?.configured && (
          <button onClick={() => post({ type: tool === 'gimp' ? 'clear_gimp_path' : 'clear_blender_path' })} className={btn}>{tt('dash.settings.blender_auto', 'Use automatic')}</button>
        )}
      </div>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-[1.5px] text-[var(--text-muted)]">
      {children}
    </p>
  );
}

function Divider() {
  return <div className="my-4 border-t border-[var(--border-card)]" />;
}

function ToggleRow({
  icon,
  title,
  description,
  value,
  onChange,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2.5">
        {icon && <span className="flex-shrink-0">{icon}</span>}
        <div>
          <p className="text-sm font-semibold">{title}</p>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">{description}</p>
        </div>
      </div>
      <ToggleSwitch value={value} onChange={onChange} />
    </div>
  );
}

function ToggleSwitch({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={value}
      onClick={() => onChange(!value)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition ${
        value ? 'bg-[var(--accent)]' : 'bg-[var(--border-input)]'
      }`}
    >
      <span
        className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
          value ? 'translate-x-5' : ''
        }`}
      />
    </button>
  );
}

function PermissionCard({
  icon,
  label,
  description,
  selected,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  description: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-lg border p-3 text-left transition ${
        selected
          ? 'border-purple-500/60 bg-purple-500/10 shadow-[0_0_12px_color-mix(in_srgb,var(--accent)_15%,transparent)]'
          : 'border-[var(--border-card)] bg-[var(--bg-card)] hover:border-[var(--border-input)]'
      }`}
    >
      <div className="mb-1.5">{icon}</div>
      <p className={`text-xs font-semibold ${selected ? 'text-purple-400' : 'text-[var(--text-secondary)]'}`}>
        {label}
      </p>
      <p className="mt-1 text-[10px] leading-snug text-[var(--text-muted)]">{description}</p>
    </button>
  );
}
