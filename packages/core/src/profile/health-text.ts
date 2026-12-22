/**
 * The health profile and plans, as text Ava reads. ONE copy for every host.
 *
 * These lived twice until 27 Nov 2026: in the extension (AvaViewProvider) and
 * in the IDE sidecar, and the two had drifted. The sidecar never sent training
 * (experience, days, training days, baseline lifts) or the kitchen (cooking
 * level, household, budget), so the IDE's Health room planned a week without
 * knowing how often someone can train. Now both call this, and so do the
 * profile index and profile_lookup.
 *
 * Pure: no node built-ins. Each host reads its own files and passes the parsed
 * JSON in (profile/sources.ts does it for Node hosts).
 */

import { summariseEquipment } from '../health/equipment-load.js';
import { summariseCookingTime } from '../health/profile-fields.js';
import { cuisineName } from '../health/cuisines.js';
import { goalsOf } from '../health/goals.js';
import type { HealthPlanRecord } from '../health/types.js';

// Loosely typed on purpose: these are the raw files from disk, of any age.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Raw = any;

/** Which part of a person a profile line is about. */
export type HealthLineTag = 'goal' | 'body' | 'training' | 'eating';
export interface HealthLine { tag: HealthLineTag; text: string }

/** The choices as sentences Ava can act on. */
const ADVENTURE_TEXT: Record<string, string> = {
  close_to_home: 'close to home (mostly their home cooking, then neighbouring cuisines)',
  a_mix: 'a mix (home cooking as the base, a few dishes a week from elsewhere)',
  surprise_me: 'surprise me (the whole library, with variety across the week)',
};
const BATCH_TEXT: Record<string, string> = {
  cook_fresh: 'cooks fresh each time',
  eat_twice: 'happy to cook once and eat twice',
  freeze_extra: 'happy to cook extra and freeze some',
};

const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);

/**
 * Fill `food`, `constraints`, `training` and `kitchen` out to whole objects.
 * The profile-fill card writes one leaf at a time and builds the parent as
 * `{}`, so a section can be present and partial. Absent stays absent.
 *
 * Every section SPREADS what is on disk first. Rebuilding one from a fixed
 * list drops any field the list does not know, and the next save makes that
 * permanent: an answer from a newer app would vanish without a word.
 */
export function normaliseHealthProfile(p: Raw): Raw {
  if (!p || typeof p !== 'object') return p;
  if (p.food) {
    p.food = {
      ...p.food,
      likes: arr(p.food.likes), dislikes: arr(p.food.dislikes), cuisines: arr(p.food.cuisines),
      home_cuisines: arr(p.food.home_cuisines), adventure: p.food.adventure ?? null,
    };
  }
  if (p.constraints) {
    p.constraints = {
      ...p.constraints,
      allergens: arr(p.constraints.allergens),
      dietary: arr(p.constraints.dietary),
      injuries: arr(p.constraints.injuries),
      equipment_available: arr(p.constraints.equipment_available),
      minutes_per_day_target: p.constraints.minutes_per_day_target ?? null,
    };
  }
  if (p.training) {
    p.training = {
      ...p.training,
      experience: p.training.experience ?? null,
      days_per_week: p.training.days_per_week ?? null,
      training_days: arr(p.training.training_days),
      baseline_lifts: arr(p.training.baseline_lifts),
      focus_areas: arr(p.training.focus_areas),
      exercises_liked: arr(p.training.exercises_liked),
      exercises_disliked: arr(p.training.exercises_disliked),
    };
  }
  if (p.kitchen) {
    p.kitchen = {
      ...p.kitchen,
      level: p.kitchen.level ?? null,
      minutes_weekday: p.kitchen.minutes_weekday ?? null,
      minutes_weekend: p.kitchen.minutes_weekend ?? null,
      household_size: p.kitchen.household_size ?? null,
      cost_tier: p.kitchen.cost_tier ?? null,
      batch_cooking: p.kitchen.batch_cooking ?? null,
    };
  }
  return p;
}

/**
 * Every line of the health profile, tagged. Body basics come from the general
 * profile (general.json), falling back to the legacy health.body.
 */
export function healthProfileLines(p: Raw, g: Raw, now: number = Date.now()): HealthLine[] {
  const lines: HealthLine[] = [];
  const add = (tag: HealthLineTag, text: string) => lines.push({ tag, text });
  const sex = g?.sex ?? p?.body?.sex;
  const dob = g?.date_of_birth ?? p?.body?.date_of_birth;
  const heightCm = g?.height_cm ?? p?.body?.height_cm;
  const weightKg = g?.weight_kg ?? p?.body?.weight_kg;
  const { main, second } = goalsOf<string>(p?.goals);
  if (main) add('goal', `Primary goal: ${String(main).replace(/_/g, ' ')}`);
  if (second) add('goal', `Second goal: ${String(second).replace(/_/g, ' ')}`);
  if (p?.goals?.weekly_focus) add('goal', `This week's focus: ${p.goals.weekly_focus}`);
  if (sex) add('body', `Sex: ${sex}`);
  if (dob) {
    const age = Math.floor((now - new Date(dob).getTime()) / (365.25 * 24 * 3600 * 1000));
    if (age > 0 && age < 130) add('body', `Age: ${age}`);
  }
  if (heightCm) add('body', `Height: ${heightCm} cm`);
  if (weightKg) add('body', `Weight: ${weightKg} kg`);
  if (p?.constraints?.allergens?.length) add('eating', `Allergens: ${p.constraints.allergens.join(', ')}`);
  if (p?.constraints?.dietary?.length) add('eating', `Dietary preferences: ${p.constraints.dietary.join(', ')}`);
  if (p?.constraints?.injuries?.length) add('training', `Injuries / limitations: ${p.constraints.injuries.join(', ')}`);
  // Places, load ranges and gym days, not a flat list of slugs.
  for (const line of summariseEquipment(p?.constraints?.equipment_available, p?.constraints?.equipment_loads, p?.constraints?.gym_days)) add('training', line);
  if (p?.constraints?.minutes_per_day_target) add('training', `Time budget per day: ${p.constraints.minutes_per_day_target} minutes`);
  const tw = p?.schedule?.training_window;
  if (tw?.start && tw?.end) add('training', `Training window: ${tw.start}–${tw.end}`);
  const mt = p?.schedule?.meal_times;
  if (mt && (mt.breakfast || mt.lunch || mt.dinner)) {
    const parts = [mt.breakfast && `breakfast ${mt.breakfast}`, mt.lunch && `lunch ${mt.lunch}`, mt.dinner && `dinner ${mt.dinner}`].filter(Boolean);
    if (parts.length) add('eating', `Meal times: ${parts.join(', ')}`);
  }
  const cookLine = summariseCookingTime(p?.schedule?.cooking_time);
  if (cookLine) add('eating', cookLine);
  const tr = p?.training;
  if (tr?.experience) add('training', `Training experience: ${tr.experience}`);
  if (tr?.days_per_week) add('training', `Training days per week: ${tr.days_per_week}`);
  if (tr?.training_days?.length) add('training', `Trains on: ${tr.training_days.join(', ')}`);
  if (tr?.baseline_lifts?.length) {
    const lifts = arr(tr.baseline_lifts)
      .filter((l) => l?.name)
      .map((l) => [l.name, l.weight_kg != null ? `${l.weight_kg} kg` : null, l.reps != null ? `× ${l.reps}` : null].filter(Boolean).join(' '));
    if (lifts.length) add('training', `Baseline lifts: ${lifts.join('; ')}`);
  }
  if (tr?.focus_areas?.length) add('training', `Areas to work on: ${tr.focus_areas.map((a: string) => `${a.replace(/_/g, ' ')}${a === 'upper' || a === 'lower' ? ' body' : ''}`).join(', ')}`);
  if (tr?.exercises_liked?.length) add('training', `Exercises they enjoy: ${tr.exercises_liked.join(', ')}`);
  if (tr?.exercises_disliked?.length) add('training', `Exercises they hate (keep out of plans): ${tr.exercises_disliked.join(', ')}`);
  const k = p?.kitchen;
  if (k?.level) add('eating', `Cooking level: ${k.level}`);
  if (k?.household_size) add('eating', `Cooks for: ${k.household_size} ${k.household_size === 1 ? 'person' : 'people'}`);
  if (k?.cost_tier) add('eating', `Budget: ${k.cost_tier}`);
  const batch = k?.batch_cooking ? BATCH_TEXT[k.batch_cooking] : undefined;
  if (batch) add('eating', `Batch cooking: ${batch}`);
  // minutes_weekday / _weekend are a shortcut that writes the cooking grid,
  // which cookLine already states. Not repeated.
  if (p?.food?.likes?.length) add('eating', `Food likes: ${p.food.likes.join(', ')}`);
  if (p?.food?.dislikes?.length) add('eating', `Food dislikes (keep out of plans): ${p.food.dislikes.join(', ')}`);
  if (p?.food?.cuisines?.length) add('eating', `Favourite cuisines: ${p.food.cuisines.map(cuisineName).join(', ')}`);
  if (p?.food?.home_cuisines?.length) add('eating', `Home cooking (their everyday food): ${p.food.home_cuisines.map(cuisineName).join(', ')}`);
  const adventure = p?.food?.adventure ? ADVENTURE_TEXT[p.food.adventure] : undefined;
  if (adventure) add('eating', `How adventurous with food: ${adventure}`);
  return lines;
}

/** The Health room's profile summary: every line, undefined when empty. */
export function healthProfileSummary(p: Raw, g: Raw, now: number = Date.now()): string | undefined {
  const lines = healthProfileLines(p, g, now);
  return lines.length ? lines.map((l) => l.text).join('\n') : undefined;
}

/** The Health room's plan list, so Ava can edit what exists. Undefined when none. */
export function healthPlansSummary(plans: HealthPlanRecord[]): string | undefined {
  const lines: string[] = [];
  for (const p of plans) {
    if (!p || p.status === 'archived') continue;
    const days = Array.isArray(p.days) ? p.days : [];
    const dayBits = days.map((d) => {
      const bits: string[] = [`day ${d.day_index}`, d.kind || 'rest'];
      if (d.title) bits.push(d.title);
      const tc = Array.isArray(d.training) ? d.training.length : 0;
      const mc = Array.isArray(d.meals) ? d.meals.length : 0;
      if (tc) bits.push(`${tc} exercise${tc === 1 ? '' : 's'}`);
      if (mc) bits.push(`${mc} meal${mc === 1 ? '' : 's'}`);
      return bits.join(' · ');
    });
    const started = p.start_date ? `, started ${p.start_date}` : '';
    lines.push(`- "${p.title}" (${p.type}, ${p.status}${started}, ${days.length} days) — id: ${p.id}\n  ${dayBits.join('\n  ')}`);
  }
  return lines.length ? lines.join('\n') : undefined;
}
