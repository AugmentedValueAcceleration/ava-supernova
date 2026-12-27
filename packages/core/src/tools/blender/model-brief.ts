/**
 * The brief for a 3D model — agreed before anything is built.
 *
 * His lesson from the Albert Bridge (28 Oct 2026): the brief decides the
 * result, and research comes before the first polygon. Most people don't know
 * what to ask for, so the studio asks — and Ava proposes the answers with her
 * reasoning, because the person learns by questioning a position.
 *
 * Stored as brief.json in the model's own folder, so it travels with the model
 * (duplicate, copy to project) and both surfaces read the same file.
 *
 * ENFORCED, not advised: design_build_model refuses to run until the person
 * has agreed the brief on the card. Ava cannot agree it herself — the only way
 * to 'agreed' is agreeModelBrief, which the surfaces call from his button.
 * Re-proposing an agreed brief puts it back to 'proposed': a changed brief is
 * a new agreement.
 */

import { existsSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Tool, ToolExecutionContext, ToolResult, ToolRiskLevel } from '../types.js';
import type { FunctionSchema } from '../../providers/types.js';
import { modelsDir, modelSlug } from './paths.js';
import { briefStore, type BriefRecord } from '../brief-store.js';
import { readModelHistory, type ModelStep } from './model-history.js';
import { readModelOptions, type ModelOptions } from './options.js';
import { listModelReferences } from './references.js';
import { readFoundPictures, type FoundPicture } from './found-pictures.js';
import { readClipBriefs, type ClipBrief } from './clip-briefs.js';
import { getTextContent, type Message } from '../../core/types.js';
import { isMetaPrefix } from '../../agent/context-continuity.js';
import { personsWords } from '../making-record.js';

export interface ModelBriefFields {
  picture: string;     // what THEY want to see, in their own words (18 Dec 2026)
  what: string;        // what it is / who they are
  where: string;       // where it lives / what it is for
  style: string;       // low-poly / stylised / realistic …
  dimensions: string;  // real-world size, researched (a prop)
  references: string;  // what the references show
  target: string;      // Unreal / Unity / Godot / 3D print / renders …
  budget: string;      // detail budget: triangles, texture size
  condition: string;   // pristine → ruined (a prop)
  movement: string;    // a prop's moving parts; a character's animations
  extras: string;      // icon, variants, LODs … or "none" (a prop)
  purpose: string;     // own project / marketplace …
  body: string;        // a character's height, build and proportions
  skeleton: string;    // a character's skeleton: Manny/Quinn, or their own
  clothing: string;    // a character's clothes and gear
  measures: string;    // what core measures after every build: size or height, and the triangle cap (Phase 4)
}

/**
 * What is being made, chosen when the brief starts (Blender brief plan, Phase
 * 1, 18 Dec 2026). Each kind asks what it needs. A brief from before kinds has
 * none, and keeps the fields it was written with.
 */
export type ModelKind = 'prop' | 'character';
export const MODEL_KINDS: ModelKind[] = ['prop', 'character'];

export interface ModelBrief extends ModelBriefFields, BriefRecord {
  kind?: ModelKind;
  /** Where "what you want to see" came from: quoted from the chat, or typed by them on the card. */
  pictureFrom?: 'chat' | 'card';
  /** A stand-in: Unreal's mannequin, animated for this character (its slug) until its body is built. */
  standInFor?: string;
  mannequin?: 'quinn' | 'manny';
}

type Field = [keyof ModelBriefFields, string, string];

/** Theirs, first on every brief. Ava can quote it; she cannot write it. */
const PICTURE: Field = ['picture', 'What you want to see', 'THEIR description, in THEIR words, quoted word for word from what they said in the chat (several pieces may be joined with " … "). Never yours, never a summary: it is checked against what they said'];
const F = {
  where: ['where', 'Where it lives / what it is for', 'e.g. "the ruined London dock in the Earth chapter" or "a product shot for my shop"'] as Field,
  style: ['style', 'Style', 'low-poly, stylised or realistic — and why that suits where it lives'] as Field,
  references: ['references', 'References', 'what the reference images you found show: construction, materials, details worth copying'] as Field,
  target: ['target', 'Where it goes', 'name it plainly: Unreal, Unity, Godot, a 3D print, or renders only. The files are made ready for what is named here'] as Field,
  budget: ['budget', 'Detail budget', 'triangles and texture size, e.g. "~2k triangles, 2K textures"'] as Field,
  purpose: ['purpose', 'Purpose', 'their own project, or for sale (a marketplace has stricter checks)'] as Field,
};

export const PROP_FIELDS: Field[] = [
  PICTURE,
  ['what', 'What it is', 'e.g. "a worn wooden supply crate with iron corner brackets"'],
  F.where, F.style,
  ['dimensions', 'Real dimensions', 'researched, in metres, e.g. "1.2 × 0.8 × 0.8 m — a standard shipping crate"'],
  F.references,
  ['condition', 'Condition', 'pristine → worn → ruined, and what that means for this object'],
  ['movement', 'Moving parts', 'what moves and how: a lid that opens, a door, a wheel, and whether it loops. Or "none, it stays still"'],
  F.target, F.budget,
  ['measures', 'Measured after every build', 'written exactly like this: "size 1.80 × 0.05 × 0.05 m; up to 2,000 triangles" — the size from the real dimensions, the cap from the budget. Core measures every build against it'],
  ['extras', 'Extras', 'inventory icon, variants, LODs — or "none"'],
  F.purpose,
];

export const CHARACTER_FIELDS: Field[] = [
  PICTURE,
  ['what', 'Who they are', 'who this character is, in a line: e.g. "a tired dock worker in his fifties"'],
  F.where, F.style,
  ['body', 'Body', 'height, build and proportions, researched: e.g. "1.78 m, broad shoulders, a slight stoop"'],
  F.references,
  ['skeleton', 'Skeleton', 'Unreal\'s Manny or Quinn (to share Unreal\'s animations), or their own, and why'],
  ['clothing', 'Clothes and gear', 'what they wear and carry, and what that says about them'],
  ['movement', 'Animations', 'which animations (idle, walk, run, jump, a swing, a hit …), which of them loop, 30 frames a second for games, and whether walking and running stay on the spot or move the character (root motion)'],
  F.target, F.budget,
  ['measures', 'Measured after every build', 'written exactly like this: "height 1.78 m; up to 30,000 triangles" — the height from the body, the cap from the budget. Core measures every build against it (height in the rest pose, anything held left out)'],
  F.purpose,
];

/** A brief written before kinds: the fields it was written with, and their picture not given yet. */
const LEGACY_FIELDS: Field[] = [
  PICTURE,
  ['what', 'What it is', ''], F.where, F.style, ['dimensions', 'Real dimensions', ''], F.references, F.target, F.budget,
  ['condition', 'Condition', ''], ['movement', 'Movement', ''], ['extras', 'Extras', ''], F.purpose,
];

/** The fields this brief asks, in order. */
export function briefFieldsFor(b: Pick<ModelBrief, 'kind'> | null | undefined): Field[] {
  return b?.kind === 'character' ? CHARACTER_FIELDS : b?.kind === 'prop' ? PROP_FIELDS : LEGACY_FIELDS;
}

/** The prop's fields: kept under the old name for what already reads it. */
export const BRIEF_FIELDS = PROP_FIELDS;
const ALL_KEYS = [...new Set([...PROP_FIELDS, ...CHARACTER_FIELDS].map(([k]) => k))];

const store = briefStore<ModelBrief>(modelsDir, () => ALL_KEYS, 'blender');

export const briefPath = store.path;
export const readModelBrief = store.read;
/** Written by the tools only: a stand-in takes its character's agreed brief. */
export const writeModelBrief = store.write;

/** His button on the card. The ONLY way a brief becomes agreed. */
export const agreeModelBrief = store.agree;
/** His edits on the card. Saving changes keeps it agreed only if nothing moved. */
export async function saveModelBriefEdits(slug: string, fields: Partial<ModelBriefFields>): Promise<ModelBrief | null> {
  const was = (await readModelBrief(slug))?.picture ?? '';
  const brief = await store.saveEdits(slug, fields);
  // Typed by them on the card: theirs by definition.
  if (brief && (brief.picture ?? '') !== was) { brief.pictureFrom = 'card'; await store.write(slug, brief); }
  return brief;
}

export interface ModelSummary {
  slug: string;
  name: string;
  brief: ModelBrief | null;
  built: boolean;
  updatedAt: string;
  /** Every saved step, oldest first, so they can look back and return to one. */
  history: ModelStep[];
  /** Versions on the stage for them to choose between. */
  options: ModelOptions | null;
  /** Their own art, in references/. */
  references: string[];
  /** Pictures Ava found, in references/found/, with their credits. */
  found: FoundPicture[];
  /** A character's animations, each with its own brief. */
  clips: ClipBrief[];
}

/** Every model folder — including ones with a brief and nothing built yet. */
export async function listModels(): Promise<ModelSummary[]> {
  const out: ModelSummary[] = [];
  for (const e of await readdir(modelsDir(), { withFileTypes: true }).catch(() => [])) {
    if (!e.isDirectory()) continue;
    const dir = join(modelsDir(), e.name);
    const brief = await readModelBrief(e.name);
    const blend = join(dir, `${e.name}.blend`);
    const built = existsSync(blend);
    const mtime = (await stat(built ? blend : dir).catch(() => null))?.mtime ?? new Date(0);
    const briefTime = brief?.agreedAt || brief?.proposedAt;
    const updatedAt = briefTime && new Date(briefTime) > mtime ? briefTime : mtime.toISOString();
    const history = await readModelHistory(e.name);
    out.push({
      slug: e.name, name: brief?.name || e.name, brief, built, updatedAt, history,
      options: await readModelOptions(e.name, history), references: await listModelReferences(e.name),
      found: await readFoundPictures(e.name),
      // A stand-in's clips are its character's: one list, shown on both.
      clips: await readClipBriefs(brief?.standInFor || e.name),
    });
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** A readable brief, for her context and the tool replies. */
export function formatModelBrief(b: ModelBrief): string {
  const kind = b.kind === 'character' ? 'Making: a character\n' : b.kind === 'prop' ? 'Making: a prop or object\n' : '';
  return kind + briefFieldsFor(b).map(([k, label]) => k === 'picture'
    ? `What they want to see (THEIR words, what everything serves): ${b.picture || 'not given yet — ask them, in their own words, before the next step'}`
    : `${label}: ${b[k] || '—'}`).join('\n');
}

// ── Measured after every build (brief plan, Phase 4 item 4) ─────────────────

export interface Measures {
  /** Overall size in metres, any order: compared largest to largest, so how it is turned does not matter. */
  size?: number[];
  /** A character's height in metres, in the rest pose. */
  height?: number;
  /** The most triangles it may have. */
  triangles?: number;
  /** What was written that is not in these words: kept, not measured. */
  unread: string[];
}

const UNIT: Record<string, number> = { m: 1, cm: 0.01, mm: 0.001 };

/** The brief's "Measured after every build" line, read. */
export function parseMeasures(text: string | undefined): Measures {
  const out: Measures = { unread: [] };
  for (const raw of String(text ?? '').split(/[;\n]/)) {
    const piece = raw.trim();
    if (!piece) continue;
    const low = piece.toLowerCase();
    if (/tri|poly/.test(low)) {
      const m = /(\d[\d,\s.]*?)\s*(k)?\s*(?:tri|poly)/.exec(low.replace(/(\d)[,\s](?=\d{3}\b)/g, '$1'));
      const n = m ? Number(m[1].replace(/[,\s]/g, '')) * (m[2] ? 1000 : 1) : NaN;
      if (Number.isFinite(n) && n > 0) { out.triangles = Math.round(n); continue; }
    } else if (/size|dimension/.test(low)) {
      const unit = UNIT[(/\b(mm|cm|m)\b(?!.*\b(mm|cm|m)\b)/.exec(low)?.[1]) ?? 'm'] ?? 1;
      const nums = (low.replace(/(\d),(\d)/g, '$1.$2').match(/\d+(?:\.\d+)?/g) ?? []).map((n) => Number(n) * unit);
      if (nums.length === 3 && nums.every((n) => n > 0)) { out.size = nums; continue; }
    } else if (/height|tall/.test(low)) {
      const m = /(\d+(?:[.,]\d+)?)\s*(mm|cm|m)?\b/.exec(low);
      const n = m ? Number(m[1].replace(',', '.')) * (UNIT[m[2] ?? 'm'] ?? 1) : NaN;
      if (Number.isFinite(n) && n > 0) { out.height = n; continue; }
    }
    out.unread.push(piece);
  }
  return out;
}

/** What a proposal's measures are missing for its kind, said plainly; null when they can be measured. */
export function measuresProblem(kind: ModelKind, text: string): string | null {
  const m = parseMeasures(text);
  const form = kind === 'character' ? '"height 1.78 m; up to 30,000 triangles"' : '"size 1.80 × 0.05 × 0.05 m; up to 2,000 triangles"';
  const lacks = [
    kind === 'character' ? (m.height ? '' : 'a height') : (m.size ? '' : 'a size (three numbers)'),
    m.triangles ? '' : 'a triangle cap',
  ].filter(Boolean);
  if (!lacks.length && !m.unread.length) return null;
  return `"Measured after every build" cannot be read${lacks.length ? `: it is missing ${lacks.join(' and ')}` : ''}${m.unread.length ? `${lacks.length ? ', and' : ':'} "${m.unread.join('; ')}" is not in its words` : ''}. Write it exactly like ${form}.`;
}

const metres = (n: number) => `${n < 0.1 ? n.toFixed(3) : n.toFixed(2)}`;
const within = (got: number, want: number, share: number, floor: number) => Math.abs(got - want) <= Math.max(want * share, floor);

/**
 * What she is told after a build: the model measured against the agreed
 * brief's size or height and triangle cap. Empty when the brief has none, or
 * for a stand-in (Unreal's mannequin is not the character's size).
 */
export function measuresReport(brief: ModelBrief | null | undefined, got: { triangles?: number; sizeM?: number[]; heightM?: number }): string {
  if (!brief?.measures?.trim() || brief.standInFor) return '';
  const want = parseMeasures(brief.measures);
  const lines: string[] = []; let missed = 0;
  if (want.size && got.sizeM?.length === 3) {
    const a = [...want.size].sort((x, y) => y - x), b = [...got.sizeM].sort((x, y) => y - x);
    const ok = a.every((w, i) => within(b[i], w, 0.1, 0.01));
    if (!ok) missed++;
    lines.push(`Size: agreed ${a.map(metres).join(' × ')} m, built ${b.map(metres).join(' × ')} m (largest to smallest)${ok ? ' — right, within 10%.' : ' — MISSES (more than 10% out on ' + a.map((w, i) => within(b[i], w, 0.1, 0.01) ? '' : ['the longest side', 'the middle side', 'the shortest side'][i]).filter(Boolean).join(', ') + ').'}`);
  }
  const height = got.heightM ?? got.sizeM?.[2];
  if (want.height && height) {
    const ok = within(height, want.height, 0.05, 0.02);
    if (!ok) missed++;
    lines.push(`Height: agreed ${metres(want.height)} m, built ${metres(height)} m${got.heightM === undefined ? ' (everything in the scene, top to bottom)' : ' (rest pose, anything held left out)'}${ok ? ' — right, within 5%.' : ` — MISSES by ${Math.round(Math.abs(height - want.height) / want.height * 100)}%.`}`);
  }
  if (want.triangles && got.triangles !== undefined) {
    const ok = got.triangles <= want.triangles;
    if (!ok) missed++;
    lines.push(`Triangles: ${got.triangles.toLocaleString('en-GB')} of the agreed ${want.triangles.toLocaleString('en-GB')}${ok ? ' — within the budget.' : ` — OVER by ${Math.round((got.triangles - want.triangles) / want.triangles * 100)}%.`}`);
  }
  if (want.unread.length) lines.push(`Not measurable as written: "${want.unread.join('; ')}".`);
  if (!lines.length) return '';
  return `MEASURED AGAINST THE AGREED BRIEF (core does this after every build):\n${lines.map((l) => `- ${l}`).join('\n')}` +
    (missed ? '\nFIX THE MISSES BEFORE YOU SHOW THEM: scale it, or cut detail where it is not seen, and build again; it is measured again. If the brief is what is wrong, say so plainly and why, and propose the change.' : '');
}

// ── Their words ──────────────────────────────────────────────────────────────

const plain = (t: string) => t.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[^\p{L}\p{N}']+/gu, ' ').trim();

/** Everything they said in this chat, their answers to her questions included. Null when there is no chat. */
export function theirWords(context?: ToolExecutionContext): string[] | null {
  const shared = context?.sharedState as Record<string, unknown> | undefined;
  if (!Array.isArray(shared?.recallTranscript)) return null;
  const said = (shared.recallTranscript as Message[])
    .filter((m) => m.role === 'user')
    .map((m) => getTextContent(m.content))
    .filter((t) => t.trim() && !isMetaPrefix(t))
    .map((t) => personsWords(t) ?? '');
  // The transcript is taken as the turn starts, so answers given since are kept apart.
  return [...said, ...((shared.askAnswers as string[] | undefined) ?? [])].filter((t) => t.trim());
}

/**
 * Why "What you want to see" was refused. With their own words in front of her
 * she can quote them; without, she asked them again for what they had already
 * said, three times over (26 Dec 2026).
 */
export function notTheirWords(picture: string, context: ToolExecutionContext | undefined, ask: string): string {
  const said = (theirWords(context) ?? []).filter((t) => t.trim().split(/\s+/).length >= 5).slice(-4)
    .map((t) => `"${t.trim().replace(/\s+/g, ' ').slice(0, 700)}"`);
  return (picture
    ? '"What you want to see" has to be THEIR words, quoted word for word from what they said in this chat, and these are not. '
    : 'The brief starts with what they want to see, in their own words, and you have not got it. ') +
    (said.length ? `What they have said here: ${said.join(' … ')}. If that describes it, copy the part that does, exactly as written, and propose again now: don't ask them to repeat it. If it doesn't, nothing` : 'Nothing') +
    ` is proposed until they have described it. Ask them now, in one or two plain questions: ${ask}. Then wait for their answer, and quote them.`;
}

/**
 * Whether their picture is really theirs: every piece of it (pieces joined by
 * "…" or "...", or on separate lines) found word for word in something they
 * said in this chat. Null when there is no chat to check against (a script, a
 * test): nothing to refuse on.
 */
export function quotesThem(picture: string, context?: ToolExecutionContext): boolean | null {
  const words = theirWords(context);
  if (!words) return null;
  const said = words.map(plain).filter(Boolean);
  // Sentence by sentence: leaving one of theirs out does not make the rest hers.
  const pieces = picture.split(/\u2026|\.\.\.|\n|[.!?;]\s+/).map(plain).filter((p) => p.length > 0);
  return pieces.length > 0 && pieces.every((p) => said.some((t) => t.includes(p)));
}

// ── design_propose_model_brief ───────────────────────────────────────────────

export class DesignProposeModelBriefTool implements Tool {
  readonly name = 'design_propose_model_brief';
  readonly description =
    'Propose the brief for a 3D model — a prop or a character — built around what THEY want to see, in their own words, for them to question and agree BEFORE anything is built.';
  // Writes only the brief file in the model's own folder; builds nothing.
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_propose_model_brief',
    description:
      'Put the BRIEF for a 3D model on the card in the room, before anything is built. FIRST THEIR PICTURE: what they want to see, in their own words. ' +
      'Until they have told you, do not call this: ask them, in one or two plain questions (how it looks, how it should feel, what matters most about it), and wait for their answer. ' +
      '"picture" is quoted word for word from what they said and is checked against it; it is refused if it is yours. ' +
      'Then everything technical is yours: research (web_search for references and REAL dimensions) and propose your point of view on every other field with your reasoning, all of it serving their picture. ' +
      'kind: "prop" (an object, a building, a vehicle, anything that is not a character) or "character" (a person or creature with a skeleton). Each kind has its own fields; fill the ones for that kind. ' +
      'The person questions it, may edit it on the card, and agrees it there. design_build_model will not run until they have agreed. ' +
      'Call again with the full brief whenever the discussion changes it; a changed brief has to be agreed again. You cannot agree it yourself.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The model\'s name, e.g. "Worn Supply Crate". The same name is used for design_build_model.' },
        kind: { type: 'string', enum: MODEL_KINDS, description: 'What is being made: "prop" or "character".' },
        ...Object.fromEntries(ALL_KEYS.map((k) => {
          const inProp = PROP_FIELDS.find(([x]) => x === k), inChar = CHARACTER_FIELDS.find(([x]) => x === k);
          const both = inProp && inChar;
          const say = both && inProp![1] !== inChar![1]
            ? `A prop: ${inProp![1]} — ${inProp![2]}. A character: ${inChar![1]} — ${inChar![2]}.`
            : `${(inProp ?? inChar)![1]} — ${(inProp ?? inChar)![2]}.${both ? '' : inProp ? ' (a prop only)' : ' (a character only)'}`;
          return [k, { type: 'string', description: say }];
        })),
        reasoning: { type: 'string', description: 'Why this brief: what you found in your research, what you weighed and rejected, and how it serves their picture. This is the part they learn from.' },
      },
      required: ['name', 'kind', 'picture', 'reasoning'],
    },
  };

  async execute(args: Record<string, unknown>, context?: ToolExecutionContext): Promise<ToolResult> {
    const str = (k: string) => (typeof args[k] === 'string' ? (args[k] as string).trim() : '');
    const name = str('name');
    const slug = modelSlug(name);
    if (!slug) return { success: false, output: 'Missing `name` — the model\'s name.' };
    const kind: ModelKind = str('kind') === 'character' ? 'character' : 'prop';
    const fields = briefFieldsFor({ kind });

    // Theirs first, and enforced: no brief is proposed on a picture they never gave.
    const picture = str('picture');
    const theirs = picture ? quotesThem(picture, context) : false;
    if (!picture || theirs === false) {
      return {
        success: false,
        output: notTheirWords(picture, context, 'what it looks like, how it should feel, what matters most about it'),
      };
    }

    const missing = fields.filter(([k]) => !str(k)).map(([, label]) => label);
    if (!str('reasoning')) missing.push('your reasoning');
    if (missing.length) {
      return { success: false, output: `The brief for a ${kind} is missing: ${missing.join(', ')}. Every part shapes the model — a hole here is filled by guesswork when it is built.` };
    }
    const unmeasurable = measuresProblem(kind, str('measures'));
    if (unmeasurable) return { success: false, output: `Nothing is proposed: ${unmeasurable}` };

    const previous = await readModelBrief(slug);
    const brief: ModelBrief = {
      name,
      kind,
      ...(Object.fromEntries(fields.map(([k]) => [k, str(k)])) as unknown as ModelBriefFields),
      pictureFrom: 'chat',
      reasoning: str('reasoning'),
      status: 'proposed',
      proposedAt: new Date().toISOString(),
    };
    await store.propose(slug, brief, context);

    const wasAgreed = previous?.status === 'agreed';
    return {
      success: true,
      output:
        `Brief for "${name}" is on the card${wasAgreed ? ' — it changed, so it needs agreeing again before the next build' : ''}. ` +
        'Talk them through your reasoning and how it serves what they described, answer their questions, change it where they have a point. They agree it on the card; nothing is built until they do. ' +
        'Once it is built, every build is measured against "Measured after every build", and a miss comes back to you with the numbers: fix it before you show them.',
      metadata: { model: slug },
    };
  }
}
