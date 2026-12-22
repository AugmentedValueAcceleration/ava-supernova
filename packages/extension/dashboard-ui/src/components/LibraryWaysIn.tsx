import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { t, tt } from '../i18n';
import { RECIPE_SHELVES } from '../../../../core/dist/health/recipe-shelves.js';
import { EXERCISE_BODY_PARTS, EXERCISE_SHELVES, EXERCISE_GOAL_CHIPS } from '../../../../core/dist/health/exercise-shelves.js';
import {
  EVERYTHING, hasHomeCooking, isEverything, offerNeighbours, openingWaysIn, tapBodyPart, tapCategory, tapHome, tapShelf, type WaysIn,
} from '../../../../core/dist/health/ways-in.js';

/**
 * The ways into the library while building a plan by hand (Health planning,
 * Part 3, 22 Dec 2026): the library tabs' shelves, body parts and goal chips,
 * plus "Close to home". Used by the new-plan wizard, the plan editor's picker
 * and the day view's add and swap. What each one means is core's
 * (health/ways-in).
 *
 * THIS FILE IS IDENTICAL in the extension and the IDE apart from the import
 * lines, like PlanWizard. Change one, copy it to the other.
 */

type Kind = 'exercise' | 'recipe';
type Profile = Parameters<typeof openingWaysIn>[1];

/**
 * What is on. It opens on what suits the profile (which may arrive late, or
 * change in the wizard's rules step) until they choose for themselves. Typing
 * a search before that looks through the whole library: a filter they never
 * chose must not hide the dish they are asking for.
 */
export function useWaysIn(kind: Kind, profile: Profile, query: string, open = true) {
  const start = () => (open ? openingWaysIn(kind, profile) : EVERYTHING);
  const [chosen, setChosen] = useState<WaysIn>(start);
  const touched = useRef(false);
  useEffect(() => {
    // The same answer keeps the same object, so opening searches once, not twice.
    if (!touched.current) setChosen((was) => { const now = start(); return JSON.stringify(now) === JSON.stringify(was) ? was : now; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);
  const ways = !touched.current && query.trim() ? EVERYTHING : chosen;
  const setWays = (w: WaysIn) => { touched.current = true; setChosen(w); };
  return { ways, setWays };
}

const row: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 };
const link: CSSProperties = { border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', color: 'var(--accent)', fontSize: 11, fontFamily: 'inherit' };

function Chip({ on, onClick, title, emoji, children }: { on: boolean; onClick: () => void; title?: string; emoji?: string; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} title={title} style={{
      display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer', borderRadius: 999, padding: '3px 10px', fontSize: 11, fontWeight: 500, fontFamily: 'inherit',
      border: `1px solid ${on ? 'var(--accent)' : 'var(--border)'}`,
      background: on ? 'color-mix(in srgb, var(--accent) 15%, transparent)' : 'transparent',
      color: on ? 'var(--accent)' : 'var(--text-muted)',
    }}>
      {emoji && <span aria-hidden="true">{emoji}</span>}
      {children}
    </button>
  );
}

export function LibraryWaysIn({ kind, ways, onChange, profile, total, loading, categories, meal, tucked }: {
  kind: Kind;
  ways: WaysIn;
  onChange: (w: WaysIn) => void;
  profile: Profile;
  /** How many the current search found, for offering the neighbours. */
  total: number;
  loading: boolean;
  /** Activity types or courses to offer as chips; none leaves that row out. */
  categories?: readonly string[];
  /** The course being filled (wizard): the everyday shelves are all main meals. */
  meal?: string;
  /** Narrow space: show what is on, and the rest behind "Browse by". */
  tucked?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const isEx = kind === 'exercise';
  const categoryLabel = (c: string) => !isEx ? t(`health.browse.course.${c}`)
    : (EXERCISE_GOAL_CHIPS as readonly string[]).includes(c) ? t(`health.browse.goal.${c}`) : t(`health.browse.workout.${c}`);
  const all = !tucked || open;
  const show = (on: boolean) => all || on;

  const places = isEx ? [
    ...EXERCISE_BODY_PARTS.filter((b) => show(ways.bodyPart === b.slug)).map((b) => (
      <Chip key={b.slug} on={ways.bodyPart === b.slug} emoji={b.emoji} title={t(`health.browse.body.${b.slug}_hint`)} onClick={() => onChange(tapBodyPart(ways, b.slug))}>{t(`health.browse.body.${b.slug}`)}</Chip>
    )),
    ...EXERCISE_SHELVES.filter((s) => show(ways.shelf === s.slug)).map((s) => (
      <Chip key={s.slug} on={ways.shelf === s.slug} emoji={s.emoji} title={t(`health.browse.exshelf.${s.slug}_hint`)} onClick={() => onChange(tapShelf(kind, ways, s.slug))}>{t(`health.browse.exshelf.${s.slug}`)}</Chip>
    )),
  ] : [
    ...(hasHomeCooking(profile) ? [
      <Chip key="home" on={!!ways.home} emoji="🏡" title={t('health.profile.adventure.close.hint')} onClick={() => onChange(tapHome(ways))}>{t('health.profile.adventure.close')}</Chip>,
    ] : []),
    ...(!meal || meal === 'main' ? RECIPE_SHELVES.map((s) => (
      <Chip key={s.slug} on={ways.shelf === s.slug} emoji={s.emoji} title={t(`health.browse.shelf.${s.slug}_hint`)} onClick={() => onChange(tapShelf(kind, ways, s.slug))}>{t(`health.browse.shelf.${s.slug}`)}</Chip>
    )) : []),
  ];
  const cats = (categories ?? []).filter((c) => show(ways.category === c)).map((c) => (
    <Chip key={c} on={ways.category === c} onClick={() => onChange(tapCategory(kind, ways, c))}>{categoryLabel(c)}</Chip>
  ));
  const clear = !isEverything(ways) && (
    <button type="button" style={link} onClick={() => onChange(EVERYTHING)}>{tt('health.ways.everything', 'Show everything')}</button>
  );
  const toggle = tucked && (
    <button type="button" aria-expanded={open} style={{ ...link, color: 'var(--text-secondary)' }} onClick={() => setOpen(!open)}>
      {tt('health.ways.browse_by', 'Browse by')} <span aria-hidden="true">{open ? '▾' : '▸'}</span>
    </button>
  );
  if (!places.length && !cats.length && !toggle) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {tucked && !open
        ? <div style={row}>{toggle}{places}{cats}{clear}</div>
        : <>
          {toggle && <div style={row}>{toggle}{clear}</div>}
          {places.length > 0 && <div style={row}>{places}{!cats.length && !toggle && clear}</div>}
          {cats.length > 0 && <div style={row}>{cats}{!toggle && clear}</div>}
        </>}
      {!isEx && !loading && offerNeighbours(ways, profile, total) && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          {tt('health.ways.few_home', 'Not many of your home dishes here.')}{' '}
          <button type="button" style={link} onClick={() => onChange({ ...ways, home: 'near' })}>{tt('health.ways.neighbours', 'Add dishes from neighbouring cuisines')}</button>
        </div>
      )}
    </div>
  );
}
