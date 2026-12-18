/**
 * A brief per animation clip (brief plan, Phase 3, 18 Dec 2026).
 *
 * A character keeps ONE brief for its body. Each animation gets its own brief
 * inside it, with its own picture (their words), feel and agreement, so a new
 * clip never puts the whole character back to "needs agreeing" — manny-wave's
 * one brief was rewritten for the Wave, the Jump Kick and the Roundhouse, and
 * every rewrite did exactly that.
 *
 * Enforced where the clip is saved, not in her prompt: a step that changes a
 * clip on a character with no agreed clip brief is not saved (runner-py
 * headless, design_live_save Live). Clips brought in from their own files
 * (ava_bring_clip) are theirs and need none until she changes them.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Tool, ToolExecutionContext, ToolResult, ToolRiskLevel } from '../types.js';
import type { FunctionSchema } from '../../providers/types.js';
import { appendMaking, avaContext, beforeChange } from '../making-record.js';
import { modelsDir, modelSlug } from './paths.js';
import { readModelBrief, quotesThem } from './model-brief.js';

export interface ClipBriefFields {
  /** Theirs: what they want to see, quoted from the chat or typed on the card. */
  picture: string;
  feel: string;
  loops: string;
  travel: string;
  reference: string;
}

export interface ClipBrief extends ClipBriefFields {
  clip: string;
  pictureFrom: 'chat' | 'card';
  reasoning: string;
  status: 'proposed' | 'agreed';
  proposedAt: string;
  agreedAt?: string;
  editedByPerson?: boolean;
  /** The last time a step that changed this clip was saved. */
  madeAt?: string;
  /** Made on a stand-in ("Quinn"), not yet on the character itself. */
  madeOn?: string;
}

type Field = [keyof ClipBriefFields, string, string];
export const CLIP_FIELDS: Field[] = [
  ['picture', 'What you want to see', 'THEIR description of the move, in THEIR words, quoted word for word from the chat (pieces may be joined with " … "). Never yours: it is checked against what they said'],
  ['feel', 'The feel', 'fast or heavy, snappy or floaty, where the weight and the impact land — from their picture'],
  ['loops', 'Loops or once', '"loops" (an idle, a walk) or "once" (a kick, a wave), and why'],
  ['travel', 'On the spot or moving', 'stays on the spot, or moves the character (root motion), and how far'],
  ['reference', 'Reference', 'what you are working from: their art, pictures you found (by file), a video they named, or a clip in their Unreal'],
];
const KEYS = CLIP_FIELDS.map(([k]) => k);

/** How a clip's name is matched: case, spaces and underscores aside ("Spin Kick" = "spin_kick"). */
export const clipKey = (name: string) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '');

const file = (slug: string) => join(modelsDir(), slug, 'clip-briefs.json');

/** Whose clip briefs these are: a stand-in's belong to its character. */
export async function clipOwner(slug: string): Promise<{ slug: string; standIn: string | null }> {
  const b = await readModelBrief(slug);
  const of = b?.standInFor && modelSlug(b.standInFor) === b.standInFor ? b.standInFor : null;
  return of ? { slug: of, standIn: b!.mannequin === 'manny' ? 'Manny' : 'Quinn' } : { slug, standIn: null };
}

export async function readClipBriefs(slug: string): Promise<ClipBrief[]> {
  try {
    const got = JSON.parse(await readFile(file(slug), 'utf-8')) as { clips?: ClipBrief[] };
    return Array.isArray(got.clips) ? got.clips.filter((c) => c && typeof c.clip === 'string') : [];
  } catch { return []; }
}

async function writeClipBriefs(slug: string, clips: ClipBrief[]): Promise<void> {
  await mkdir(join(modelsDir(), slug), { recursive: true });
  await writeFile(file(slug), JSON.stringify({ clips }, null, 2), 'utf-8');
}

async function change(slug: string, clip: string, fn: (b: ClipBrief) => boolean): Promise<ClipBrief | null> {
  const clips = await readClipBriefs(slug);
  const b = clips.find((c) => clipKey(c.clip) === clipKey(clip));
  if (!b || !fn(b)) return b ?? null;
  await writeClipBriefs(slug, clips);
  return b;
}

/** His button on the clip's card. The ONLY way a clip brief becomes agreed. */
export async function agreeClipBrief(at: string, clip: string): Promise<ClipBrief | null> {
  const slug = (await clipOwner(at)).slug;
  let did = false;
  const b = await change(slug, clip, (c) => { c.status = 'agreed'; c.agreedAt = new Date().toISOString(); did = true; return true; });
  if (b && did) {
    const dir = join(modelsDir(), slug);
    await beforeChange(dir, 'blender');
    await appendMaking(dir, { event: 'clip_brief_agreed', by: 'person', tool: 'blender', clip: b.clip });
  }
  return b;
}

/** His edits on the clip's card. Kept agreed only if nothing moved. */
export async function saveClipBriefEdits(at: string, clip: string, fields: Partial<Record<keyof ClipBriefFields, string>>): Promise<ClipBrief | null> {
  const slug = (await clipOwner(at)).slug;
  const changed: Record<string, { from: string; to: string }> = {};
  const b = await change(slug, clip, (c) => {
    for (const k of KEYS) {
      const v = typeof fields[k] === 'string' ? fields[k]!.trim() : undefined;
      if (v !== undefined && v !== (c[k] ?? '')) { changed[k] = { from: c[k] ?? '', to: v }; c[k] = v; }
    }
    if (!Object.keys(changed).length) return false;
    if (changed.picture) c.pictureFrom = 'card';
    c.editedByPerson = true; c.status = 'proposed'; delete c.agreedAt;
    return true;
  });
  if (b && Object.keys(changed).length) {
    const dir = join(modelsDir(), slug);
    await beforeChange(dir, 'blender');
    await appendMaking(dir, { event: 'clip_brief_edited', by: 'person', tool: 'blender', clip: b.clip, changed });
  }
  return b;
}

/** After a saved step: the clips it changed that have a brief are made. */
export async function markClipsMade(where: string, names: string[]): Promise<void> {
  if (!names.length) return;
  const { slug, standIn } = await clipOwner(where);
  const keys = new Set(names.map(clipKey));
  const clips = await readClipBriefs(slug);
  const at = new Date().toISOString();
  let any = false;
  for (const c of clips) {
    if (!keys.has(clipKey(c.clip))) continue;
    c.madeAt = at; any = true;
    if (standIn) c.madeOn = standIn; else delete c.madeOn;   // on the character itself now
  }
  if (any) await writeClipBriefs(slug, clips);
}

/**
 * For a character: the clips with an agreed brief, which the run lets her
 * change. Null for anything else (a prop's moving parts are in its own brief).
 */
export async function clipGate(where: string): Promise<{ agreed: string[] } | null> {
  const slug = (await clipOwner(where)).slug;
  const brief = await readModelBrief(slug);
  if (brief?.kind !== 'character') return null;
  return { agreed: (await readClipBriefs(slug)).filter((c) => c.status === 'agreed').map((c) => c.clip) };
}

/** The same rule as the run's (motion-py _ava_clips_unbriefed): a version beside an agreed clip is covered by it. */
export function unbriefedClips(changed: string[], agreed: string[]): string[] {
  const ok = agreed.map(clipKey).filter(Boolean);
  return changed.filter((n) => !ok.some((k) => clipKey(n).startsWith(k)));
}

/** What she is told when a step changed clips with no agreed brief. */
export async function clipGateRefusal(where: string, names: string[]): Promise<string> {
  const briefs = await readClipBriefs((await clipOwner(where)).slug);
  const waiting = names.filter((n) => briefs.some((c) => clipKey(c.clip) === clipKey(n)));
  const none = names.filter((n) => !waiting.includes(n));
  return [
    none.length ? `${none.map((n) => `"${n}"`).join(', ')} ${none.length === 1 ? 'has' : 'have'} no clip brief.` : '',
    waiting.length ? `The clip brief for ${waiting.map((n) => `"${n}"`).join(', ')} is waiting for them to agree it on the card.` : '',
    'Every animation on a character starts with what THEY want to see: ask them, in one or two plain questions, how the move should look and feel, wait for their answer, then propose it with design_propose_clip_brief (the clip\'s name exactly as your script names it). It is built once they agree it.',
  ].filter(Boolean).join(' ');
}

export function formatClipBrief(c: ClipBrief): string {
  return [`Clip "${c.clip}" (${c.status === 'agreed' ? 'AGREED' : 'waiting for their agreement'}${c.editedByPerson ? ', THEY EDITED IT' : ''})`,
    ...CLIP_FIELDS.map(([k, label]) => k === 'picture' ? `  What they want to see (THEIR words): ${c.picture || 'not given yet'}` : `  ${label}: ${c[k] || '—'}`)].join('\n');
}

// ── design_propose_clip_brief ────────────────────────────────────────────────

export class DesignProposeClipBriefTool implements Tool {
  readonly name = 'design_propose_clip_brief';
  readonly description = 'Propose the brief for one animation of a character, built around what THEY want to see, for them to agree before it is made.';
  // Writes only the clip-briefs file in the model's folder; makes nothing.
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;
  readonly schema: FunctionSchema = {
    name: 'design_propose_clip_brief',
    description:
      'Put the brief for ONE animation of a character on the card, before it is made. Each clip has its own; the character\'s own brief is not touched and stays agreed. ' +
      'FIRST THEIR PICTURE of the move, in their own words: until they have told you, do not call this — ask one or two plain questions (how it looks, how it should feel, the moment that matters) and wait. ' +
      '"picture" is quoted word for word from what they said and checked against it. Everything else is yours, serving their picture: the feel, loops or once, on the spot or moving, and what you work from (find pictures of the key poses with design_find_references). ' +
      'A step that changes a clip on a character is NOT saved until that clip\'s brief is agreed. Call again with the whole clip brief when the talk changes it; a changed clip brief is agreed again.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The character\'s name, as its brief has it.' },
        clip: { type: 'string', description: 'The clip\'s name, exactly as your script will name it, e.g. "Jumping Roundhouse".' },
        ...Object.fromEntries(CLIP_FIELDS.map(([k, label, hint]) => [k, { type: 'string', description: `${label} — ${hint}.` }])),
        reasoning: { type: 'string', description: 'Why: what you found, what you weighed, and how it serves their picture.' },
      },
      required: ['name', 'clip', 'picture', 'reasoning'],
    },
  };

  async execute(args: Record<string, unknown>, context?: ToolExecutionContext): Promise<ToolResult> {
    const str = (k: string) => (typeof args[k] === 'string' ? (args[k] as string).trim() : '');
    let name = str('name');
    const clip = str('clip').slice(0, 60);
    if (!modelSlug(name) || !clip) return { success: false, output: 'Missing `name` (the character) or `clip` (the animation\'s name).' };
    // Named by its stand-in: the brief is still the character's.
    const slug = (await clipOwner(modelSlug(name))).slug;
    const brief = await readModelBrief(slug);
    if (brief && slug !== modelSlug(name)) name = brief.name;
    if (!brief) return { success: false, output: `There is no model called "${name}" with a brief. A character's own brief comes first (design_propose_model_brief).` };
    if (brief.kind !== 'character') {
      return {
        success: false,
        output: brief.kind === 'prop'
          ? `"${name}" is a prop: its moving parts belong in its own brief ("Moving parts"), not in clip briefs.`
          : `"${name}"'s brief was written before briefs had kinds. Ask them what they want to see in the character, propose its brief again with kind "character" (design_propose_model_brief), and once they agree it, propose this clip.`,
      };
    }

    const picture = str('picture');
    const theirs = picture ? quotesThem(picture, context) : false;
    if (!picture || theirs === false) {
      return {
        success: false,
        output: (picture
          ? '"What you want to see" has to be THEIR words, quoted word for word from what they said in this chat, and these are not. '
          : 'A clip brief starts with what they want to see, in their own words, and you have not got it. ') +
          'Nothing is proposed until they have described the move. Ask them now, in one or two plain questions: how it looks, how it should feel, the moment that matters. Then wait for their answer, and quote them.',
      };
    }
    const missing = CLIP_FIELDS.filter(([k]) => !str(k)).map(([, label]) => label);
    if (!str('reasoning')) missing.push('your reasoning');
    if (missing.length) return { success: false, output: `The clip brief is missing: ${missing.join(', ')}.` };

    const clips = await readClipBriefs(slug);
    const old = clips.find((c) => clipKey(c.clip) === clipKey(clip));
    const next: ClipBrief = {
      clip, ...(Object.fromEntries(KEYS.map((k) => [k, str(k)])) as unknown as ClipBriefFields),
      pictureFrom: 'chat', reasoning: str('reasoning'), status: 'proposed', proposedAt: new Date().toISOString(),
      ...(old?.madeAt ? { madeAt: old.madeAt } : {}),
    };
    await writeClipBriefs(slug, [...clips.filter((c) => c !== old), next]);
    const dir = join(modelsDir(), slug);
    await beforeChange(dir, 'blender');
    const who = avaContext(context);
    await appendMaking(dir, { event: 'clip_brief_proposed', by: 'ava', ai: who.ai, ask: who.ask, tool: 'blender', clip, brief: { ...next } });
    return {
      success: true,
      output: `The brief for "${clip}" is on "${name}"'s card${old?.status === 'agreed' ? ' — it changed, so it needs agreeing again' : ''}. The character's own brief is untouched. ` +
        'Talk them through how it serves what they described. They agree it on the card; a step that changes this clip is not saved until they do. ' +
        'If you have not said it yet in this conversation, tell them now, plainly and once: character animation is a work in progress, still being actively developed and tuned, so this move may need a few rounds.',
      metadata: { model: slug, clip },
    };
  }
}
