import { useEffect, useRef, useState } from 'react';
import { t, tt, useLocale } from '../i18n';
import { post } from '../App';
import type { HealthProfile, HealthTaxonomies } from '../types/messages';
import { Section, FieldGrid, Field, NumberInput, TimeInput, PickerChips, inputCls } from './ProfilePrimitives';
import { CookingTimeGrid, type CookTime, type MealCook } from '../components/CookingTimeGrid';
import { Select } from '../components/Select';
import { CuisinePicker } from '../components/CuisinePicker';
import { HEALTH_GOALS, goalsOf, tapGoal } from '../../../../core/dist/health/goals.js';
import { ADVENTURE_OPTIONS, BATCH_COOKING_OPTIONS, FOCUS_AREA_OPTIONS } from '../../../../core/dist/health/profile-fields.js';
import type { FoodAdventure } from '../../../../core/dist/health/cuisines.js';

/**
 * Profile tab on the Health page — body stats, goals, constraints,
 * schedule, privacy controls. Local-first: changes autosave to
 * VSCode globalState via the extension host. Works fully for BYOK /
 * no-account users.
 *
 * Aesthetic register matches the rest of the dashboard — calm,
 * generous spacing, sectioned. Health data is intimate; the form
 * should feel like a journal, not an admin panel.
 */


interface Props {
  profile: HealthProfile | null;
  taxonomies: HealthTaxonomies | null;
  onSave: (next: HealthProfile) => void;
  onLoadTaxonomies: () => void;
}

export function HealthProfilePage({ profile, taxonomies, onSave, onLoadTaxonomies }: Props) {
  useLocale();
  // Local working copy — operator edits this, autosave pushes it
  // to the host on a debounce. Initial state mirrors the loaded
  // profile; resets when the profile prop changes.
  const [draft, setDraft] = useState<HealthProfile | null>(profile);
  useEffect(() => { setDraft(profile); }, [profile]);

  // 600ms debounced autosave — typing in a number field shouldn't
  // fire ten saves; pausing for half a second flushes.
  const saveTimer = useRef<number | null>(null);
  useEffect(() => {
    if (!draft || !profile) return;
    // Skip the first render (when draft === profile) — only save
    // when the operator's edits actually diverge.
    if (JSON.stringify(draft) === JSON.stringify(profile)) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => onSave(draft), 600);
    return () => { if (saveTimer.current) window.clearTimeout(saveTimer.current); };
  }, [draft, profile, onSave]);

  // Lazy-load taxonomies the first time the tab opens — needed for
  // the allergen / dietary / equipment pickers below.
  useEffect(() => {
    if (!taxonomies) onLoadTaxonomies();
  }, [taxonomies, onLoadTaxonomies]);

  if (!draft) {
    return (
      <div className="py-12 text-center text-[12px] text-[var(--text-muted)]">{t('health.profile.loading')}</div>
    );
  }

  const patchGoals = (next: Partial<HealthProfile['goals']>) =>
    setDraft({ ...draft, goals: { ...draft.goals, ...next } });
  const patchConstraints = (next: Partial<HealthProfile['constraints']>) =>
    setDraft({ ...draft, constraints: { ...draft.constraints, ...next } });
  const patchSchedule = (next: Partial<HealthProfile['schedule']>) =>
    setDraft({ ...draft, schedule: { ...draft.schedule, ...next } });
  // Food section is optional on legacy profiles — default it so the controls
  // always have arrays to bind to.
  // Field-by-field, not `?? {}`. A profile Ava filled in has `food` PRESENT
  // with only the one key she wrote, so the object-level fallback never fires
  // and `food.likes.join()` throws — blanking the whole tab. The store
  // normalises this on read too; this is the cheap insurance that a bad
  // profile from any other path cannot take the page down.
  const rawFood = draft.food;
  const food = {
    ...rawFood,
    likes: rawFood?.likes ?? [],
    dislikes: rawFood?.dislikes ?? [],
    cuisines: rawFood?.cuisines ?? [],
    home_cuisines: rawFood?.home_cuisines ?? [],
  };
  const { main, second } = goalsOf(draft.goals);
  const patchFood = (next: Partial<NonNullable<HealthProfile['food']>>) =>
    setDraft({ ...draft, food: { ...food, ...next } });

  // Training and kitchen are optional on the type — core, the IDE and every
  // profile written before 28 Jul predate them — so each setter fills the whole
  // object rather than patching one that may not be there.
  const training = draft.training ?? null;
  const kitchen = draft.kitchen ?? null;
  const patchTraining = (next: Partial<NonNullable<HealthProfile['training']>>) =>
    setDraft({
      ...draft,
      training: { experience: null, days_per_week: null, training_days: [], baseline_lifts: [], ...(training ?? {}), ...next },
    });
  const patchKitchen = (next: Partial<NonNullable<HealthProfile['kitchen']>>) =>
    setDraft({
      ...draft,
      kitchen: { level: null, minutes_weekday: null, minutes_weekend: null, household_size: null, cost_tier: null, ...(kitchen ?? {}), ...next },
    });

  return (
    <div className="w-full space-y-8 pb-12">
      <Intro />

      {/* Never — the hard rules (Health Part 2, mockup approved 14 Nov 2026).
          Kept apart from preferences so people can see which answers are
          guarantees: anything that breaks one is never offered, anywhere. */}
      <RuleSection kind="never" title={tt('health.profile.never.title', 'Never')}
        body={tt('health.profile.never.body', 'Ava keeps to these everywhere: plans she builds, the wizard, the library, For you. Anything that breaks one is never offered. Checked on this computer.')}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Field label={tt('health.profile.never.allergies', 'Allergies')} hint={tt('health.profile.never.allergies_hint', 'Fish, sesame, mustard and a few others can only be checked from the ingredients. Ava will say so when that is all there is.')}>
          <PickerChips
            selected={draft.constraints.allergens ?? []}
            options={(taxonomies?.allergens ?? []).map(a => ({ slug: a.slug, label: a.name }))}
            onToggle={slug => {
              const exists = (draft.constraints.allergens ?? []).includes(slug);
              const next = exists
                ? (draft.constraints.allergens ?? []).filter(s => s !== slug)
                : [...draft.constraints.allergens, slug];
              patchConstraints({ allergens: next });
            }}
            emptyHint={t('health.profile.allergens_loading')}
          />
        </Field>
        <Field label={tt('health.profile.never.diet', 'Diet')}>
          <PickerChips
            selected={draft.constraints.dietary ?? []}
            options={DEFAULT_DIETARY_OPTIONS.map(o => ({ slug: o.slug, label: t(o.labelKey) }))}
            onToggle={slug => {
              const exists = (draft.constraints.dietary ?? []).includes(slug);
              const next = exists
                ? (draft.constraints.dietary ?? []).filter(s => s !== slug)
                : [...draft.constraints.dietary, slug];
              patchConstraints({ dietary: next });
            }}
          />
          <button type="button" onClick={() => post({ type: 'open_url', url: 'https://avasupernova.com/guides/diets-explained' } as never)}
            className="mt-2 cursor-pointer border-none bg-transparent p-0 text-[11px] text-[var(--accent)] hover:underline">
            {tt('health.profile.never.diet_link', 'What do these mean?')}
          </button>
        </Field>
        <Field label={t('health.profile.injuries')} hint={tt('health.profile.never.injuries_hint', 'Exercises to avoid are left out. Ones to take care with stay, marked, with an easier version.')}>
          <textarea
            rows={2}
            value={(draft.constraints.injuries ?? []).join('\n')}
            onChange={e => patchConstraints({ injuries: e.target.value.split('\n').map(s => s.trim()).filter(Boolean) })}
            placeholder={t('health.profile.injuries_placeholder')}
            className={`${inputCls} resize-y font-[inherit]`}
          />
        </Field>
        <Field label={tt('health.profile.never.kit', 'Kit you have')} hint={tt('health.profile.never.kit_hint', 'Bodyweight is always included. Leave this empty and nothing is filtered by kit.')}>
          <PickerChips
            selected={draft.constraints.equipment_available ?? []}
            options={DEFAULT_EQUIPMENT_OPTIONS.map(o => ({ slug: o.slug, label: t(o.labelKey) }))}
            onToggle={slug => {
              const exists = (draft.constraints.equipment_available ?? []).includes(slug);
              const next = exists
                ? (draft.constraints.equipment_available ?? []).filter(s => s !== slug)
                : [...draft.constraints.equipment_available, slug];
              patchConstraints({ equipment_available: next });
            }}
          />
        </Field>
        </div>
      </RuleSection>

      {/* Prefer — steers, never hides. */}
      <RuleSection kind="prefer" title={tt('health.profile.prefer.title', 'Prefer')}
        body={tt('health.profile.prefer.body', 'Ava leans this way: what you like comes first, what you dislike comes last. Nothing is hidden for these.')}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Field label={tt('health.profile.prefer.likes', 'Foods you like')}>
          <textarea
            rows={2}
            value={food.likes.join('\n')}
            onChange={e => patchFood({ likes: e.target.value.split('\n').map(s => s.trim()).filter(Boolean) })}
            placeholder={t('health.profile.likes_placeholder')}
            className={`${inputCls} resize-y font-[inherit]`}
          />
        </Field>
        <Field label={tt('health.profile.prefer.dislikes', 'Foods you\'d rather not')}>
          <textarea
            rows={2}
            value={food.dislikes.join('\n')}
            onChange={e => patchFood({ dislikes: e.target.value.split('\n').map(s => s.trim()).filter(Boolean) })}
            placeholder={t('health.profile.dislikes_placeholder')}
            className={`${inputCls} resize-y font-[inherit]`}
          />
        </Field>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Field label={t('health.fill.field.home_cuisines')} hint={t('health.profile.home_hint')}>
          <CuisinePicker selected={food.home_cuisines} onChange={home_cuisines => patchFood({ home_cuisines })} />
        </Field>
        <Field label={tt('health.profile.prefer.cuisines', 'Favourite cuisines')}>
          <CuisinePicker selected={food.cuisines} onChange={cuisines => patchFood({ cuisines })} />
        </Field>
        </div>
        <Field label={t('health.fill.field.adventure')} className="mt-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {ADVENTURE_OPTIONS.map(o => {
              const active = food.adventure === o.value;
              return (
                <button key={o.value} type="button" aria-pressed={active}
                  onClick={() => patchFood({ adventure: active ? null : o.value as FoodAdventure })}
                  className={`rounded-lg border p-3 text-left transition cursor-pointer ${active ? 'border-[var(--accent)] bg-[var(--accent)]/10' : 'border-[var(--border)] bg-transparent hover:border-[var(--accent)]/40'}`}>
                  <div className={`text-[12px] font-medium ${active ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'}`}>{t(o.labelKey!)}</div>
                  <div className="mt-1 text-[10px] leading-relaxed text-[var(--text-muted)]">{t(o.hintKey!)}</div>
                </button>
              );
            })}
          </div>
        </Field>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {(['exercises_liked', 'exercises_disliked'] as const).map(k => (
          <Field key={k} label={t(`health.fill.field.${k}`)}>
            <textarea
              rows={2}
              value={(training?.[k] ?? []).join('\n')}
              onChange={e => patchTraining({ [k]: e.target.value.split('\n').map(s => s.trim()).filter(Boolean) })}
              placeholder={t(`health.profile.${k}_placeholder`)}
              className={`${inputCls} resize-y font-[inherit]`}
            />
          </Field>
        ))}
        </div>
      </RuleSection>

      {/* About you — how Ava shapes a plan. */}
      <div>
        <h2 className="text-[15px] font-medium text-[var(--text-primary)]">{tt('health.profile.about.title', 'About you')}</h2>
        <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{tt('health.profile.about.body', 'How Ava shapes a plan around you.')}</p>
      </div>

      {/* Goals */}
      <Section title={t('health.profile.goals')} subtitle={t('health.profile.goals_subtitle')}>
        <p className="mb-2 text-[11px] text-[var(--text-muted)]">{t('health.profile.goals_pick')}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {HEALTH_GOALS.map(g => {
            const active = main === g.value || second === g.value;
            return (
              <button
                key={g.value}
                aria-pressed={active}
                type="button"
                onClick={() => patchGoals(tapGoal(draft.goals, g.value))}
                className={`text-left rounded-lg border p-3 transition cursor-pointer ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                    : 'border-[var(--border)] bg-transparent hover:border-[var(--accent)]/40'
                }`}
              >
                <div className={`text-[12px] font-medium ${active ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'}`}>{t(g.labelKey)}{active && <span className="ml-2 rounded-full border border-[var(--accent)]/50 px-1.5 py-0.5 text-[9px] font-normal">{t(main === g.value ? 'health.profile.goal_main' : 'health.profile.goal_second')}</span>}</div>
                <div className="text-[10px] text-[var(--text-muted)] mt-1 leading-relaxed">{t(g.hintKey)}</div>
              </button>
            );
          })}
        </div>
        <Field label={t('health.profile.weekly_focus')} className="mt-3">
          <input
            type="text"
            value={draft.goals.weekly_focus ?? ''}
            onChange={e => patchGoals({ weekly_focus: e.target.value || null })}
            placeholder={t('health.profile.weekly_focus_placeholder')}
            maxLength={120}
            className={inputCls}
          />
        </Field>
      </Section>

      {/* Training — how often, and WHICH days. The training window said when in
          the day; nothing said Mon/Wed/Fri, and you cannot shape a week without
          it. Both fields already reach generation; only the editor was missing. */}
      <Section title={t('health.profile.training')} subtitle={t('health.profile.training_subtitle')}>
        <FieldGrid>
          <Field label={t('health.profile.experience')} hint={t('health.profile.experience_hint')}>
            <Select
              value={training?.experience ?? ''}
              onChange={v => patchTraining({ experience: (v || null) as NonNullable<HealthProfile['training']>['experience'] })}
              options={[
                { value: '', label: t('health.profile.unset') },
                { value: 'beginner', label: t('health.profile.level.beginner') },
                { value: 'intermediate', label: t('health.profile.level.intermediate') },
                { value: 'advanced', label: t('health.profile.level.advanced') },
              ]}
            />
          </Field>
          <Field label={t('health.profile.days_per_week')}>
            <Select
              value={training?.days_per_week != null ? String(training.days_per_week) : ''}
              onChange={v => patchTraining({ days_per_week: v ? Number(v) : null })}
              options={[{ value: '', label: t('health.profile.unset') }, ...[1, 2, 3, 4, 5, 6, 7].map(n => ({ value: String(n), label: String(n) }))]}
            />
          </Field>
        </FieldGrid>
        <Field label={t('health.profile.training_days')} hint={t('health.profile.training_days_hint')} className="mt-3">
          <div className="flex gap-1.5">
            {WEEKDAYS.map(({ slug, labelKey }) => {
              const on = (training?.training_days ?? []).includes(slug);
              return (
                <button
                  key={slug}
                  type="button"
                  onClick={() => {
                    const cur = training?.training_days ?? [];
                    patchTraining({ training_days: on ? cur.filter(d => d !== slug) : [...cur, slug] });
                  }}
                  className={`flex-1 rounded-lg border py-2 text-[11px] transition cursor-pointer ${
                    on
                      ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]'
                      : 'border-[var(--border)] bg-transparent text-[var(--text-muted)] hover:border-[var(--accent)]/40'
                  }`}
                >
                  {t(labelKey)}
                </button>
              );
            })}
          </div>
        </Field>
        <Field label={t('health.fill.field.focus_areas')} className="mt-3">
          <PickerChips
            selected={training?.focus_areas ?? []}
            options={FOCUS_AREA_OPTIONS.map(o => ({ slug: o.value, label: t(o.labelKey!) }))}
            onToggle={slug => {
              const cur = training?.focus_areas ?? [];
              patchTraining({ focus_areas: cur.includes(slug) ? cur.filter(s => s !== slug) : [...cur, slug] });
            }}
          />
        </Field>
        <Field label={t('health.profile.minutes_per_day')} className="mt-3">
          <NumberInput
            value={draft.constraints.minutes_per_day_target}
            onChange={v => patchConstraints({ minutes_per_day_target: v })}
            placeholder="45"
          />
        </Field>
      </Section>

      {/* Kitchen — household size drives servings and therefore every quantity
          on a shopping list; the two time budgets are a shortcut into the
          cooking grid below, which is canonical (decision 25). */}
      <Section title={t('health.profile.kitchen')} subtitle={t('health.profile.kitchen_subtitle')}>
        <FieldGrid>
          <Field label={t('health.profile.household')} hint={t('health.profile.household_hint')}>
            <Select
              value={kitchen?.household_size != null ? String(kitchen.household_size) : ''}
              onChange={v => patchKitchen({ household_size: v ? Number(v) : null })}
              options={[{ value: '', label: t('health.profile.unset') }, ...[1, 2, 3, 4, 5, 6, 7, 8].map(n => ({ value: String(n), label: String(n) }))]}
            />
          </Field>
          <Field label={t('health.profile.cooking_level')} hint={t('health.profile.cooking_level_hint')}>
            <Select
              value={kitchen?.level ?? ''}
              onChange={v => patchKitchen({ level: (v || null) as NonNullable<HealthProfile['kitchen']>['level'] })}
              options={[
                { value: '', label: t('health.profile.unset') },
                { value: 'beginner', label: t('health.profile.level.beginner') },
                { value: 'intermediate', label: t('health.profile.level.intermediate') },
                { value: 'expert', label: t('health.profile.level.expert') },
              ]}
            />
          </Field>
          <Field label={t('health.profile.budget')} hint={t('health.profile.budget_hint')}>
            <Select
              value={kitchen?.cost_tier ?? ''}
              onChange={v => patchKitchen({ cost_tier: v || null })}
              options={[
                { value: '', label: t('health.profile.unset') },
                { value: 'budget', label: t('health.profile.budget.budget') },
                { value: 'moderate', label: t('health.profile.budget.moderate') },
                { value: 'special', label: t('health.profile.budget.special') },
              ]}
            />
          </Field>
          <Field label={t('health.fill.field.batch_cooking')}>
            <Select
              value={kitchen?.batch_cooking ?? ''}
              onChange={v => patchKitchen({ batch_cooking: v || null })}
              options={[{ value: '', label: t('health.profile.unset') }, ...BATCH_COOKING_OPTIONS.map(o => ({ value: o.value, label: t(o.labelKey!) }))]}
            />
          </Field>
          <Field label={t('health.profile.minutes_weekday')}>
            <NumberInput value={kitchen?.minutes_weekday ?? null} onChange={v => patchKitchen({ minutes_weekday: v })} placeholder="20" />
          </Field>
          <Field label={t('health.profile.minutes_weekend')}>
            <NumberInput value={kitchen?.minutes_weekend ?? null} onChange={v => patchKitchen({ minutes_weekend: v })} placeholder="60" />
          </Field>
        </FieldGrid>
        <div className="mt-3 flex items-start gap-3">
          <p className="flex-1 text-[11px] leading-relaxed text-[var(--text-muted)]">{t('health.profile.minutes_fill_hint')}</p>
          <button
            type="button"
            disabled={kitchen?.minutes_weekday == null && kitchen?.minutes_weekend == null}
            onClick={() => patchSchedule({
              cooking_time: fillGridFromMinutes(draft.schedule.cooking_time, kitchen?.minutes_weekday ?? null, kitchen?.minutes_weekend ?? null),
            })}
            className="shrink-0 rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-[11px] font-medium text-[var(--accent)] transition enabled:cursor-pointer enabled:hover:bg-[var(--accent)]/20 disabled:opacity-40"
          >
            {t('health.profile.minutes_fill_action')}
          </button>
        </div>
      </Section>

      {/* Schedule */}
      <Section title={t('health.profile.schedule')} subtitle={t('health.profile.schedule_subtitle')}>
        <FieldGrid>
          <Field label={t('health.profile.training_start')}>
            <TimeInput value={draft.schedule.training_window.start} onChange={v => patchSchedule({ training_window: { ...draft.schedule.training_window, start: v } })} />
          </Field>
          <Field label={t('health.profile.training_end')}>
            <TimeInput value={draft.schedule.training_window.end} onChange={v => patchSchedule({ training_window: { ...draft.schedule.training_window, end: v } })} />
          </Field>
          <Field label={t('health.profile.breakfast')}>
            <TimeInput value={draft.schedule.meal_times.breakfast} onChange={v => patchSchedule({ meal_times: { ...draft.schedule.meal_times, breakfast: v } })} />
          </Field>
          <Field label={t('health.profile.lunch')}>
            <TimeInput value={draft.schedule.meal_times.lunch} onChange={v => patchSchedule({ meal_times: { ...draft.schedule.meal_times, lunch: v } })} />
          </Field>
          <Field label={t('health.profile.dinner')}>
            <TimeInput value={draft.schedule.meal_times.dinner} onChange={v => patchSchedule({ meal_times: { ...draft.schedule.meal_times, dinner: v } })} />
          </Field>
          <Field label={t('health.profile.bedtime')}>
            <TimeInput value={draft.schedule.sleep_target.bedtime} onChange={v => patchSchedule({ sleep_target: { ...draft.schedule.sleep_target, bedtime: v } })} />
          </Field>
          <Field label={t('health.profile.wake')}>
            <TimeInput value={draft.schedule.sleep_target.wake} onChange={v => patchSchedule({ sleep_target: { ...draft.schedule.sleep_target, wake: v } })} />
          </Field>
        </FieldGrid>
        <CookingTimeField value={draft.schedule.cooking_time} onChange={v => patchSchedule({ cooking_time: v })} />
      </Section>

    </div>
  );
}

// Stored Mon-first as three-letter slugs — NOT the 0–6 Sun-first keying the
// cooking grid uses. Two different fields with two different shapes already on
// disk across both surfaces; converging them would rewrite live profiles.
const WEEKDAYS: { slug: 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'; labelKey: string }[] = [
  { slug: 'mon', labelKey: 'health.plans.weekday.1' },
  { slug: 'tue', labelKey: 'health.plans.weekday.2' },
  { slug: 'wed', labelKey: 'health.plans.weekday.3' },
  { slug: 'thu', labelKey: 'health.plans.weekday.4' },
  { slug: 'fri', labelKey: 'health.plans.weekday.5' },
  { slug: 'sat', labelKey: 'health.plans.weekday.6' },
  { slug: 'sun', labelKey: 'health.plans.weekday.0' },
];

/**
 * The coarse weekday/weekend pair written into the canonical grid (decision 25,
 * 28 Jul). Two numbers fill twenty-one cells; the grid stays the single truth.
 *
 * Deliberately an explicit action rather than an effect on every keystroke —
 * typing "2" on the way to "20" must not wipe cells somebody set by hand. And
 * it only writes days the pair actually covers: an unset weekend leaves Sat/Sun
 * exactly as they were rather than clearing them, because no answer is not the
 * answer "no limit".
 */
function fillGridFromMinutes(current: CookTime | undefined, weekday: number | null, weekend: number | null): CookTime {
  // Round UP to the tier that still honours the stated ceiling: 45 minutes is a
  // ≤60 slot, not a ≤30 one, so the plan is never given LESS time than stated.
  const tier = (mins: number): string => (mins <= 15 ? '15' : mins <= 30 ? '30' : mins <= 60 ? '60' : '60+');
  const by_day: Record<string, MealCook> = { ...(current?.by_day ?? {}) };
  const apply = (days: number[], mins: number | null) => {
    if (mins == null || !Number.isFinite(mins) || mins <= 0) return;
    const v = tier(mins);
    for (const d of days) by_day[String(d)] = { breakfast: v, lunch: v, dinner: v };
  };
  apply([1, 2, 3, 4, 5], weekday);
  apply([6, 0], weekend);
  return { by_day };
}

// ── Cooking-time field — title + hint wrapping the shared CookingTimeGrid (the
// same grid the Health-room fill card renders). How long the user has to cook,
// per day AND per meal, so Ava can slot the right recipe into each real meal.
function CookingTimeField({ value, onChange }: { value: CookTime | undefined; onChange: (v: CookTime) => void }) {
  return (
    <div className="mt-4">
      <div className="text-sm font-medium text-gray-200">{t('health.profile.cooking_time')}</div>
      <p className="mt-1 text-xs text-gray-500">{t('health.profile.cooking_time_hint')}</p>
      <div className="mt-3">
        <CookingTimeGrid value={value} onChange={onChange} />
      </div>
    </div>
  );
}

// ── Defaults for the picker chips when the platform taxonomy isn't
// loaded yet (BYOK / offline). Kept short — the platform taxonomies
// expand these once the network call lands.

// `slug` is the persisted value (sent to plans/recipes); only the display
// label is translated, and it's resolved through t() at the render site.
const DEFAULT_DIETARY_OPTIONS = [
  { slug: 'vegan',          labelKey: 'health.profile.diet.vegan' },
  { slug: 'vegetarian',     labelKey: 'health.profile.diet.vegetarian' },
  { slug: 'pescatarian',    labelKey: 'health.profile.diet.pescatarian' },
  { slug: 'gluten_free',    labelKey: 'health.profile.diet.gluten_free' },
  { slug: 'dairy_free',     labelKey: 'health.profile.diet.dairy_free' },
  { slug: 'low_fodmap',     labelKey: 'health.profile.diet.low_fodmap' },
  { slug: 'keto',           labelKey: 'health.profile.diet.keto' },
  { slug: 'mediterranean',  labelKey: 'health.profile.diet.mediterranean' },
  { slug: 'halal',          labelKey: 'health.profile.diet.halal' },
  { slug: 'kosher',         labelKey: 'health.profile.diet.kosher' },
];

const DEFAULT_EQUIPMENT_OPTIONS = [
  { slug: 'bodyweight',    labelKey: 'health.profile.equip.bodyweight' },
  { slug: 'dumbbells',     labelKey: 'health.profile.equip.dumbbells' },
  { slug: 'barbell',       labelKey: 'health.profile.equip.barbell' },
  { slug: 'kettlebell',    labelKey: 'health.profile.equip.kettlebell' },
  { slug: 'pull_up_bar',   labelKey: 'health.profile.equip.pull_up_bar' },
  { slug: 'bench',         labelKey: 'health.profile.equip.bench' },
  { slug: 'squat_rack',    labelKey: 'health.profile.equip.squat_rack' },
  { slug: 'cable_machine', labelKey: 'health.profile.equip.cable_machine' },
  { slug: 'rowing_machine',labelKey: 'health.profile.equip.rowing_machine' },
  { slug: 'treadmill',     labelKey: 'health.profile.equip.treadmill' },
  { slug: 'exercise_bike', labelKey: 'health.profile.equip.exercise_bike' },
  { slug: 'mat',           labelKey: 'health.profile.equip.mat' },
  { slug: 'resistance_bands', labelKey: 'health.profile.equip.resistance_bands' },
  { slug: 'foam_roller',   labelKey: 'health.profile.equip.foam_roller' },
];

// ── Layout primitives ─────────────────────────────────────────────────

function Intro() {
  useLocale();
  return (
    <div>
      <h2 className="text-[16px] font-medium text-[var(--text-primary)]">{t('health.profile.your_profile')}</h2>
      <p className="mt-1 text-[12px] text-[var(--text-muted)] leading-relaxed max-w-prose">
        {t('health.profile.intro_blurb')}
      </p>
    </div>
  );
}

/**
 * Never (green, a shield) and Prefer (blue, a heart): the two kinds of answer
 * kept visibly apart, so nobody mistakes a guarantee for a nudge or the other
 * way round. Mirrors the wizard's split.
 */
function RuleSection({ kind, title, body, children }: { kind: 'never' | 'prefer'; title: string; body: string; children: React.ReactNode }) {
  const never = kind === 'never';
  return (
    <section className="rounded-xl border p-5" style={{ borderColor: never ? '#5f8f5a' : '#5a5f8f', background: never ? 'rgba(166,227,161,0.06)' : 'rgba(137,180,250,0.06)' }}>
      <div className="mb-4 flex items-start gap-3">
        {never ? (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#a6e3a1" strokeWidth="2" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="M9 12l2 2 4-4" /></svg>
        ) : (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#89b4fa" strokeWidth="2" aria-hidden="true"><path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" /></svg>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">{title}</h2>
          <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">{body}</p>
        </div>
      </div>
      {children}
    </section>
  );
}
