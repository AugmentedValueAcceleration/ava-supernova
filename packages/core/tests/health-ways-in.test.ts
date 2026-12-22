import { describe, it, expect } from 'vitest';
import {
  EVERYTHING, openingWaysIn, tapCategory, tapShelf, tapBodyPart, tapHome, searchFor, offerNeighbours, orderExercises, hasHomeCooking,
} from '../src/health/ways-in.js';
import { placeExercises, missingBookends } from '../src/health/session-roles.js';

const home = { food: { home_cuisines: ['polish'], adventure: 'close_to_home' } };

describe('where the library opens', () => {
  it('opens on everything with no profile or an empty one', () => {
    expect(openingWaysIn('recipe', null)).toEqual(EVERYTHING);
    expect(openingWaysIn('exercise', {})).toEqual(EVERYTHING);
  });
  it('opens on home cooking only when they asked to stay close to home', () => {
    expect(openingWaysIn('recipe', home).home).toBe('home');
    expect(openingWaysIn('recipe', { food: { ...home.food, adventure: 'a_mix' } }).home).toBeNull();
    expect(openingWaysIn('recipe', { food: { home_cuisines: [], adventure: 'close_to_home' } }).home).toBeNull();
  });
  it('opens on a body part only when there is exactly one', () => {
    expect(openingWaysIn('exercise', { training: { focus_areas: ['core'] } }).bodyPart).toBe('core');
    expect(openingWaysIn('exercise', { training: { focus_areas: ['core', 'upper'] } }).bodyPart).toBeNull();
  });
  it('opens on no equipment when that is all they have, before beginner', () => {
    const t = { experience: 'beginner' };
    expect(openingWaysIn('exercise', { training: t }).shelf).toBe('beginner');
    expect(openingWaysIn('exercise', { training: t, constraints: { equipment_available: ['bodyweight', 'mat'] } }).shelf).toBe('no_equipment');
    expect(openingWaysIn('exercise', { constraints: { equipment_available: ['bodyweight', 'dumbbells'] } }).shelf).toBeNull();
  });
});

describe('the search each way in makes', () => {
  it('sends home cuisines, then the neighbours as well', () => {
    expect(searchFor({ ...EVERYTHING, home: 'home' }, home, { q: ' ', offset: 0 })).toEqual({ q: '', offset: 0, category: null, cuisines: ['polish'] });
    const near = searchFor({ ...EVERYTHING, home: 'near' }, home, { q: '', offset: 0 }).cuisines!;
    expect(near[0]).toBe('polish');
    expect(near).toContain('hungarian');
    expect(near).not.toContain('thai');
  });
  it('does not ask for a main-meal shelf while filling breakfast', () => {
    const w = { ...EVERYTHING, shelf: 'quick' };
    expect(searchFor(w, null, { q: '', offset: 0, course: 'breakfast' }).shelf).toBeUndefined();
    expect(searchFor(w, null, { q: '', offset: 0, course: 'main' }).shelf).toBe('quick');
  });
  it('a recipe shelf and another course replace each other; exercises combine', () => {
    expect(tapShelf('recipe', { ...EVERYTHING, category: 'dessert' }, 'budget')).toMatchObject({ category: null, shelf: 'budget' });
    expect(tapShelf('recipe', { ...EVERYTHING, category: 'main' }, 'budget')).toMatchObject({ category: 'main', shelf: 'budget' });
    expect(tapCategory('recipe', { ...EVERYTHING, shelf: 'budget' }, 'dessert')).toMatchObject({ category: 'dessert', shelf: null });
    expect(tapCategory('exercise', { ...EVERYTHING, shelf: 'beginner' }, 'mobility')).toMatchObject({ category: 'mobility', shelf: 'beginner' });
  });
  it('a second tap takes each one off', () => {
    const w = tapBodyPart(tapHome(tapShelf('exercise', tapCategory('exercise', EVERYTHING, 'yoga'), 'sweat')), 'core');
    expect(tapBodyPart(tapHome(tapShelf('exercise', tapCategory('exercise', w, 'yoga'), 'sweat')), 'core')).toEqual(EVERYTHING);
  });
  it('offers the neighbours only when home has little to show', () => {
    const w = { ...EVERYTHING, home: 'home' as const };
    expect(offerNeighbours(w, home, 6)).toBe(true);
    expect(offerNeighbours(w, home, 40)).toBe(false);
    expect(offerNeighbours({ ...w, home: 'near' }, home, 6)).toBe(false);
  });
  it('knows whether home cooking is set', () => {
    expect(hasHomeCooking(home)).toBe(true);
    expect(hasHomeCooking({ food: {} })).toBe(false);
  });
});

describe('exercises they enjoy and hate', () => {
  it('moves them first and last and keeps every one', () => {
    const items = ['Burpee', 'Plank', 'Rowing machine', 'Squat'].map((name) => ({ name }));
    expect(orderExercises(items, { training: { exercises_liked: ['rowing'], exercises_disliked: ['Burpees'] } }).map((x) => x.name))
      .toEqual(['Rowing machine', 'Plank', 'Squat', 'Burpee']);
  });
});

describe('warm-ups first, cool-downs last', () => {
  const ex = (slug: string) => ({ name: slug, ref: { slug } });
  const roles = { arm: 'warmup', leg: 'warmup', squat: 'main', press: null, calm: 'cooldown' };
  const day = (...s: string[]) => [{ day_index: 1, training: s.map(ex) }];
  it('puts each move where it is trained', () => {
    const names = placeExercises([ex('squat')], [ex('calm'), ex('arm'), ex('press'), ex('leg')], roles).map((e) => e.name);
    expect(names).toEqual(['arm', 'leg', 'squat', 'press', 'calm']);
  });
  it('says what a training day is missing', () => {
    expect(missingBookends(day('squat'), roles)).toEqual([{ day_index: 1, warmup: true, cooldown: true }]);
    expect(missingBookends(day('arm', 'squat'), roles)).toEqual([{ day_index: 1, warmup: false, cooldown: true }]);
    expect(missingBookends(day('arm', 'squat', 'calm'), roles)).toEqual([]);
  });
  it('says nothing about a rest day, a stretching day, or a move not looked up yet', () => {
    expect(missingBookends(day(), roles)).toEqual([]);
    expect(missingBookends(day('calm'), roles)).toEqual([]);
    expect(missingBookends(day('squat', 'mystery'), roles)).toEqual([]);
  });
});
