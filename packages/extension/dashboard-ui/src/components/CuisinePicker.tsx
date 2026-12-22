import { useState } from 'react';
import { t, tt, useLocale } from '../i18n';
import { CUISINE_GROUPS, cuisineKey, cuisineName } from '../../../../core/dist/health/cuisines.js';

/**
 * Every cuisine in the library, by region (Health planning, Part 2, 22 Dec
 * 2026). What they chose sits on top; a region opens to show its cuisines, so
 * 52 choices never land on screen at once. The IDE has the same picker.
 */
export function CuisinePicker({ selected, onChange }: { selected: string[]; onChange: (next: string[]) => void }) {
  useLocale();
  const [open, setOpen] = useState<string | null>(null);
  const has = (slug: string) => selected.some((s) => cuisineKey(s) === slug);
  const toggle = (slug: string) => onChange(has(slug) ? selected.filter((s) => cuisineKey(s) !== slug) : [...selected, slug]);
  const group = CUISINE_GROUPS.find((g) => g.slug === open);
  const pill = 'rounded-full border px-2.5 py-1 text-[10px] transition cursor-pointer';
  return (
    <div className="space-y-2">
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((s) => (
            <button key={s} type="button" onClick={() => onChange(selected.filter((x) => x !== s))}
              aria-label={tt('health.wizard.remove', 'Remove {x}').replace('{x}', cuisineName(s))}
              className={`${pill} border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]`}>{cuisineName(s)} ×</button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {CUISINE_GROUPS.map((g) => {
          const n = g.cuisines.filter((c) => has(c.slug)).length;
          return (
            <button key={g.slug} type="button" aria-expanded={open === g.slug} onClick={() => setOpen(open === g.slug ? null : g.slug)}
              className={`rounded-md border px-2 py-1 text-[10px] transition cursor-pointer ${open === g.slug ? 'border-[var(--accent)]/60 text-[var(--text-primary)]' : 'border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--accent)]/40'}`}>
              {t(g.labelKey)}{n > 0 ? ` · ${n}` : ''} {open === g.slug ? '▾' : '▸'}
            </button>
          );
        })}
      </div>
      {group && (
        <div className="flex flex-wrap gap-1.5 rounded-md border border-[var(--border)] p-2">
          {group.cuisines.map((c) => (
            <button key={c.slug} type="button" aria-pressed={has(c.slug)} onClick={() => toggle(c.slug)}
              className={`${pill} ${has(c.slug) ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]' : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[var(--accent)]/40'}`}>{c.name}</button>
          ))}
        </div>
      )}
    </div>
  );
}
