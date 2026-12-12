import { useState, useEffect, useMemo } from 'react';
import { t, useLocale, dateLocale } from '../i18n';
import { post } from '../App';
import { Select } from '../components/Select';
import type { ReleaseNote } from '../types/messages';

function formatMonth(date: Date): string {
  return date.toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' });
}

function getMonthKey(dateStr: string): string {
  const d = new Date(dateStr);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const PLAT_COLOURS: Record<string, string> = { core: '#89b4fa', extension: '#a855f7', ide: '#a6e3a1', companion: '#fab387' };
// i18n keys for platform names, resolved with t() at render time.
const PLAT_LABEL_KEYS: Record<string, string> = { core: 'dash.releases.core', extension: 'dash.releases.extension', ide: 'dash.releases.ide', companion: 'dash.releases.companion' };
const platLabel = (p: string): string => (PLAT_LABEL_KEYS[p] ? t(PLAT_LABEL_KEYS[p]) : p);

export function Releases({ releases }: { releases: ReleaseNote[] }) {
  useLocale();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [platformTab, setPlatformTab] = useState('all');

  useEffect(() => { post({ type: 'load_releases' }); }, []);

  // Auto-expand the newest release — and leave the month filter alone.
  //
  // Seeding selectedMonth here meant opening the page already filtered to one
  // month, with the rest of the history behind a control people may not notice.
  // The IDE did the same and it was outright fatal there: it has a hardcoded
  // fallback list, so on first render the effect latched onto an April 2026
  // date, the API returned June-to-August, and the page read "No releases" over
  // a full database. This surface was spared only because it has no fallback —
  // the month it picked always existed. Same line, same intent, one accident of
  // data apart.
  //
  // Fixed the same way on both, because the extension and the IDE are meant to
  // behave identically. Choosing a month is the user's to do; the default is
  // all of them.
  useEffect(() => {
    if (releases.length > 0 && !expanded) {
      setExpanded(releases[0].id);
    }
  }, [releases, expanded]);

  const months = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of releases) {
      const key = getMonthKey(r.published_at);
      if (!seen.has(key)) seen.set(key, formatMonth(new Date(r.published_at)));
    }
    return Array.from(seen.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [releases]);

  // A month that is no longer on offer must not go on filtering. If a refetch
  // or a locale change drops the selected month, the list would silently empty
  // while Select shows its placeholder — the same lie the IDE was telling.
  useEffect(() => {
    if (!selectedMonth) return;
    if (months.some(([key]) => key === selectedMonth)) return;
    setSelectedMonth('');
  }, [months, selectedMonth]);

  const filtered = useMemo(() => {
    let list = releases as any[];
    if (platformTab !== 'all') list = list.filter(r => (r.platform || 'extension') === platformTab);
    if (selectedMonth) list = list.filter(r => getMonthKey(r.published_at) === selectedMonth);
    return list;
  }, [releases, selectedMonth, platformTab]);

  if (releases.length === 0) {
    return (
      <div className="flex items-center justify-center h-40 text-sm text-[var(--text-muted)]">
        {t('releases.loading')}
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-[22px] font-semibold text-[#cdd6f4]">{t('dash.releases.title')}</h1>
          <p className="text-[13px] text-[#6c7086] mt-1.5">
            {t('dash.releases.subtitle')}
          </p>
        </div>

        <div style={{ width: 160 }}>
          <Select
            value={selectedMonth}
            onChange={setSelectedMonth}
            options={[
              { value: '', label: t('dash.releases.all_months') },
              ...months.map(([key, label]) => ({ value: key, label })),
            ]}
          />
        </div>
      </div>

      {/* Platform tabs */}
      <div className="flex gap-1 mb-5 flex-wrap">
        {['all', 'core', 'extension', 'ide', 'companion'].map(tab => (
          <button
            key={tab}
            onClick={() => setPlatformTab(tab)}
            className="px-3 py-1 rounded-full text-[11px] font-semibold border-none cursor-pointer transition"
            style={{
              background: platformTab === tab ? (tab === 'all' ? 'var(--accent)' : PLAT_COLOURS[tab]) : 'var(--bg-input)',
              color: platformTab === tab ? (tab === 'core' || tab === 'extension' ? '#fff' : '#11111b') : 'var(--text-muted)',
            }}
          >
            {tab === 'all' ? t('dash.releases.all') : platLabel(tab)}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {filtered.map((release) => {
          const isExpanded = expanded === release.id;
          const isLatest = release.id === releases[0]?.id;

          return (
            <div
              key={release.id}
              className={`rounded-lg border bg-[var(--bg-card)] overflow-hidden transition ${
                isLatest ? 'border-[var(--accent)]/30' : 'border-[var(--border-card)]'
              }`}
            >
              <button
                onClick={() => setExpanded(isExpanded ? null : release.id)}
                className="flex items-center justify-between w-full px-4 py-3 text-left hover:bg-[var(--bg-input)] transition"
              >
                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold text-white">v{release.version}</span>
                  <span
                    className="text-[9px] font-bold px-1.5 py-0.5 rounded tracking-wide uppercase"
                    style={{
                      color: PLAT_COLOURS[(release as any).platform || 'extension'] || '#6c7086',
                      background: `${PLAT_COLOURS[(release as any).platform || 'extension'] || '#6c7086'}18`,
                    }}
                  >
                    {platLabel((release as any).platform || 'extension')}
                  </span>
                  {isLatest && (
                    <span className="text-[9px] font-bold text-[var(--accent)] bg-[var(--accent)]/10 px-1.5 py-0.5 rounded tracking-wider">
                      {t('dash.releases.latest')}
                    </span>
                  )}
                  <span className="text-sm text-[var(--text-secondary)]">{release.title}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-[var(--text-muted)] bg-[var(--bg-input)] px-1.5 py-0.5 rounded">
                    {t('dash.releases.tools_count', { count: release.tool_count })}
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {new Date(release.published_at).toLocaleDateString(dateLocale(), { day: '2-digit', month: '2-digit', year: 'numeric' })}
                  </span>
                  <svg
                    className={`w-4 h-4 text-[var(--text-muted)] transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                    fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                  </svg>
                </div>
              </button>

              {isExpanded && (
                <div className="px-4 pb-4 border-t border-[var(--border-card)]">
                  {release.highlights.length > 0 && (
                    <div className="mt-3 mb-4 rounded-lg bg-[var(--bg-input)] p-3">
                      <h3 className="text-xs font-semibold text-white mb-2">{t('dash.releases.highlights')}</h3>
                      <ul className="space-y-1">
                        {release.highlights.map((h: string, i: number) => (
                          <li key={i} className="flex items-start gap-2 text-xs text-[var(--text-secondary)]">
                            <span className="text-[var(--accent)] mt-0.5">•</span>
                            {h}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="text-xs text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap">
                    {release.body}
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="text-center text-sm text-[var(--text-muted)] py-8">
            {t('dash.releases.no_releases')}
          </div>
        )}
      </div>
    </div>
  );
}
