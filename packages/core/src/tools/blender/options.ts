/**
 * Two to four versions of a model, side by side, for the person to choose
 * between by eye (Blender room upgrade, Phase 4, 16 Dec 2026). GIMP's room has
 * had this from the start; here every option is a real model they can turn.
 *
 * Each option is built on its own COPY of the saved model, so the model is
 * untouched until they choose. Choosing makes that copy the model, as a step.
 * The others stay, and can still be chosen.
 *
 * options/<set>/set.json   what was asked, and what each option is
 * options/<set>/<n>/<slug>/ the option: its .blend, .glb, preview and textures.
 *   The last folder carries the model's own name because a bake names its
 *   textures and material after the folder it runs in.
 * options/.draft/          the set being built. Nothing shows until all work.
 *
 * What is on the stage is worked out from the step history, never stored: a set
 * belongs to the step it was made from. So building on takes it off the stage,
 * and going back to that step brings it back.
 */

import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Tool, ToolResult, ToolExecutionContext, ToolRiskLevel } from '../types.js';
import type { FunctionSchema } from '../../providers/types.js';
import type { GenerationManager } from '../generation-manager.js';
import { designRunRefusal, recordDesignRun } from '../design-checkin.js';
import { appendMaking, avaContext, beforeChange, fontLicences, sourcesNow, type MakingAi } from '../making-record.js';
import { fileLinkedWork } from '../../creative/library-folders.js';
import { modelsDir, modelSlug } from './paths.js';
import { readModelBrief, formatModelBrief, measuresReport } from './model-brief.js';
import { clipGate, clipGateRefusal, beatsReport } from './clip-briefs.js';
import { dropMadeFiles, readModelHistory, recordModelStep, type ModelStep } from './model-history.js';
import { copyWithTimes, filesIn, keepIfNotAStep } from './before-run.js';
import { checkBlenderScript } from './script-check.js';
import { blenderMissingMessage } from './find-blender.js';
import { blenderFor, olderBlenderRefusal, OLDER_OK, switchedNote } from './blender-for-file.js';
import { beforeReplacing, openInBlender, reopenInBlender, UnsavedInBlenderError } from './live-file.js';
import { runModelScript, scriptOutput } from './run-model.js';
import { lookPictures, modelCheckLines, pictureMetadata } from './looks.js';
import { DEFAULT_TIMEOUT_S, MAX_TIMEOUT_S, fmtSize, roomKit, upsertLibraryEntry } from './build-model.js';

/** Sets kept for going back to. Each option is a whole model, so not many. */
const KEEP_SETS = 3;
const DRAFT = '.draft';

export interface ModelOption {
  label: string;
  note?: string;
  /** Its folder, relative to the model's. */
  dir: string;
  triangles?: number;
  sizeM?: number[];
  blenderVersion?: string;
  files?: string[];
  fonts?: string[];
  imagesUsed?: string[];
  kitLogos?: string[];
}

interface OptionSet {
  id: string;
  question: string;
  options: ModelOption[];
  proposedAt: string;
  /** The step they were made from. 0 = nothing was built yet. */
  fromStep: number;
  /** Which step came of choosing which option. */
  picks: Array<{ step: number; index: number }>;
}

/** What is on the stage now. */
export interface ModelOptions {
  set: string;
  question: string;
  options: Array<ModelOption & { preview: string; glb: string }>;
  status: 'waiting' | 'picked';
  picked?: number;
}

const optionsDir = (slug: string) => join(modelsDir(), slug, 'options');
const setFile = (slug: string, id: string) => join(optionsDir(slug), id, 'set.json');

async function readSets(slug: string): Promise<OptionSet[]> {
  const out: OptionSet[] = [];
  for (const id of (await readdir(optionsDir(slug)).catch(() => [] as string[])).sort().reverse()) {
    if (id.startsWith('.')) continue;
    try {
      const s = JSON.parse(await readFile(setFile(slug, id), 'utf-8')) as OptionSet;
      if (Array.isArray(s.options)) out.push(s);
    } catch { /* not a set */ }
  }
  return out;
}

/** A "Back to" step is the step it went back to. */
const standsAt = (s: ModelStep | undefined): number => (s ? s.backTo ?? s.number : 0);

export async function readModelOptions(slug: string, history?: ModelStep[]): Promise<ModelOptions | null> {
  const at = standsAt((history ?? await readModelHistory(slug)).at(-1));
  for (const s of await readSets(slug)) {
    const pick = s.picks.find((p) => p.step === at);
    if (s.fromStep !== at && !pick) continue;
    return {
      set: s.id, question: s.question, status: pick ? 'picked' : 'waiting', ...(pick ? { picked: pick.index } : {}),
      options: s.options.map((o) => ({ ...o, preview: `${o.dir}/preview.png`, glb: `${o.dir}/${slug}.glb` })),
    };
  }
  return null;
}

/**
 * Make one of the options on the stage the model. Their click, or Ava when they
 * name one in the chat. Null when it isn't there any more. Throws
 * UnsavedInBlenderError when the model is open in their Blender with unsaved work.
 */
export async function pickModelOption(
  slug: string, set: string, index: number,
  who: { by: 'ava'; ai: MakingAi | null; ask: string | null } | { by: 'person' } = { by: 'person' },
): Promise<{ label: string; step: number } | null> {
  if (modelSlug(slug) !== slug) return null;
  const steps = await readModelHistory(slug);
  const stage = await readModelOptions(slug, steps);
  const option = stage?.set === set ? stage.options[index] : undefined;
  if (!stage || !option) return null;
  if (stage.picked === index) return { label: option.label, step: steps.at(-1)!.number };
  const dir = join(modelsDir(), slug);
  const from = join(dir, option.dir);
  if (!existsSync(join(from, `${slug}.blend`))) return null;

  const open = await beforeReplacing(slug);
  await beforeChange(dir, 'blender');
  await keepIfNotAStep(dir, slug, steps.at(-1)?.number ?? null);
  await dropMadeFiles(dir, slug);
  await rm(join(dir, 'textures'), { recursive: true, force: true });
  for (const f of await filesIn(from)) {
    // Textures keep their time, which is how steps tell them apart. The model itself is new now.
    await (/^textures[\\/]/.test(f) ? copyWithTimes : copyFile)(join(from, f), join(dir, f));
  }

  const brief = await readModelBrief(slug);
  await upsertLibraryEntry({
    slug, name: brief?.name ?? slug, files: option.files ?? [], blenderVersion: option.blenderVersion ?? '',
    triangles: option.triangles, sizeM: option.sizeM,
  }).catch((err) => console.error(`[library] ${err instanceof Error ? err.message : String(err)}`));
  const step = await recordModelStep(slug, option.label);
  if (step) {
    const saved = JSON.parse(await readFile(setFile(slug, set), 'utf-8')) as OptionSet;
    saved.picks.push({ step: step.number, index });
    await writeFile(setFile(slug, set), JSON.stringify(saved, null, 2), 'utf-8');
  }
  await fileLinkedWork('blender', slug).catch(() => {});
  await appendMaking(dir, {
    ...who, event: 'option_picked', tool: 'blender', question: stage.question, label: option.label, historyStep: step?.number ?? null,
    files: option.files ?? [], fonts: await fontLicences(option.fonts ?? []), imagesUsed: option.imagesUsed ?? [], kitLogos: option.kitLogos ?? [],
    sources: await sourcesNow(dir, 'blender'),
  });
  if (open) await reopenInBlender(slug);
  return { label: option.label, step: step?.number ?? 0 };
}

// ── design_model_options ─────────────────────────────────────────────────────

interface Draft { base: string; made: Array<{ option: ModelOption; script: string; said: string[] }> }

export class DesignModelOptionsTool implements Tool {
  readonly name = 'design_model_options';
  readonly description = 'Build two to four versions of a 3D model side by side for the person to turn around and choose between.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_model_options',
    description:
      'Put 2 to 4 versions of a 3D model on the stage, side by side, each one a real model they can turn. For DESIGN choices best judged by eye: proportions, a silhouette, a lid or handle, a colour and material direction. Never for technical choices; those are yours to solve. ' +
      'Each option is your Blender Python, run on its OWN COPY of the saved model (or an empty scene if nothing is built yet), so write only what makes that version different. The model itself does not change. The same helpers as design_build_model work; bake in each option if its look is live shader nodes, or they will see it flat. ' +
      'You get a picture of each. If one fails, nothing goes on the stage: send the call again with that one fixed, and leave `script` out of the ones that worked. ' +
      'Then STOP and wait. Their click makes that option the model, as a new step, and comes back as their next message; the others are kept. ' +
      'If they tell you their choice in the chat instead of clicking, send `pick` with its label, and nothing else but the name. Never pick for them.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The model\'s name.' },
        question: { type: 'string', description: 'What they are choosing, in plain words, e.g. "Which lid suits the crate?"' },
        options: {
          type: 'array',
          description: '2 to 4 versions, clearly different from each other.',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string', description: 'A short name, e.g. "Iron bands".' },
              note: { type: 'string', description: 'One line on what this version does.' },
              script: { type: 'string', description: 'Blender Python for this version only.' },
            },
            required: ['label'],
          },
        },
        pick: { type: 'string', description: 'The label they chose in their own words. Only when they have said it.' },
        older_blender_ok: OLDER_OK,
        timeout_seconds: { type: 'number', description: `How long each version may run. Default ${DEFAULT_TIMEOUT_S}, most ${MAX_TIMEOUT_S}.` },
      },
      required: ['name'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const name = String(args.name ?? '').trim();
    const slug = modelSlug(name);
    if (!slug) return { success: false, output: 'Missing `name`, the model\'s name.' };
    if (typeof args.pick === 'string' && args.pick.trim()) return this.pick(name, slug, args.pick.trim(), context);

    const wait = designRunRefusal(context);
    if (wait) return { success: false, output: wait };
    const jobs = context.sharedState?.generationManager as GenerationManager | undefined;
    let jobId: string | undefined;
    const started = () => {
      jobId = `blender_${randomUUID()}`;
      jobs?.create({ id: jobId, type: 'blender', prompt: name, filename: slug, targetPath: join(modelsDir(), slug) });
      jobs?.update(jobId, { status: 'generating' });
    };
    try {
      const res = await this.build(args, name, slug, context, started);
      if (jobId) {
        if (res.success) jobs?.complete(jobId); else jobs?.fail(jobId, res.output.split('\n')[0]);
        const checkIn = recordDesignRun(context, res.success);
        if (checkIn) res.output += `\n\n${checkIn}`;
      }
      return res;
    } catch (err) {
      if (jobId) jobs?.fail(jobId, err instanceof Error ? err.message : String(err));
      throw err;
    }
  }

  private async pick(name: string, slug: string, label: string, context: ToolExecutionContext): Promise<ToolResult> {
    const stage = await readModelOptions(slug);
    if (!stage) return { success: false, output: `There are no options on the stage for "${name}".` };
    const index = stage.options.findIndex((o) => o.label.toLowerCase() === label.toLowerCase());
    if (index < 0) return { success: false, output: `There is no option called "${label}". On the stage: ${stage.options.map((o) => `"${o.label}"`).join(', ')}. If it isn't clear which they mean, ask them.` };
    try {
      const picked = await pickModelOption(slug, stage.set, index, { by: 'ava', ...avaContext(context) });
      if (!picked) return { success: false, output: `"${label}" could not be found any more. Tell them.` };
      const preview = await readFile(join(modelsDir(), slug, 'preview.png')).catch(() => null);
      return {
        success: true,
        output: `"${picked.label}" is the model now, saved as step ${picked.step}. The others are kept. The next step builds on it.`,
        metadata: { model: slug, ...pictureMetadata(preview ? [preview.toString('base64')] : []) },
      };
    } catch (err) {
      if (err instanceof UnsavedInBlenderError) return { success: false, output: `Nothing changed: ${err.message} Save it with design_live_save if they want those changes kept.` };
      throw err;
    }
  }

  private async build(args: Record<string, unknown>, name: string, slug: string, context: ToolExecutionContext, started: () => void): Promise<ToolResult> {
    const question = String(args.question ?? '').trim();
    const raw = Array.isArray(args.options) ? args.options as Array<Record<string, unknown>> : [];
    if (!question) return { success: false, output: 'Say what they are choosing, in `question`.' };
    if (raw.length < 2 || raw.length > 4) return { success: false, output: 'Show 2 to 4 options.' };
    const asked = raw.map((o, i) => ({
      label: String(o.label ?? '').trim().slice(0, 60) || `Option ${i + 1}`, note: String(o.note ?? '').trim(), script: String(o.script ?? ''),
    }));
    if (new Set(asked.map((o) => o.label.toLowerCase())).size !== asked.length) return { success: false, output: 'Two options have the same label. Give each its own.' };

    const brief = await readModelBrief(slug);
    if (!brief) return { success: false, output: `Nothing was built: "${name}" has no brief yet. Research it, then propose the brief with design_propose_model_brief; the person agrees it on the card first.` };
    if (brief.status !== 'agreed') return { success: false, output: `Nothing was built: the brief for "${name}" is still waiting for the person to agree it on the card.` };
    for (const o of asked) {
      const refused = o.script.trim() ? checkBlenderScript(o.script) : null;
      if (refused) return { success: false, output: `"${o.label}": ${refused}` };
    }

    // Options start from the saved file, so what they have open must be in it.
    const open = await openInBlender(slug);
    if (open?.dirty) return { success: false, output: `"${name}" is open in their Blender with changes that aren't saved, and options are made from the saved model. Save it with design_live_save first, then send this again.` };
    const dir = join(modelsDir(), slug);
    const blend = join(dir, `${slug}.blend`);
    const which = await blenderFor(blend);
    const blender = which.install;
    const exe = open?.exe ?? blender?.path;
    if (!exe) return { success: false, output: blenderMissingMessage() };
    if (!open && which.tooNew && args.older_blender_ok !== true) return { success: false, output: olderBlenderRefusal(name, which.tooNew, blender!.version) };
    const continuing = existsSync(blend);
    await mkdir(dir, { recursive: true });
    await beforeChange(dir, 'blender');
    const base = JSON.stringify(await sourcesNow(dir, 'blender'));

    // Options that worked in the last try, when another one didn't.
    const draft = join(optionsDir(slug), DRAFT);
    const draftFile = join(draft, 'draft.json');
    let had: Draft | null = null;
    try { had = JSON.parse(await readFile(draftFile, 'utf-8')) as Draft; } catch { /* a first try */ }
    if (had?.base !== base) { had = null; await rm(draft, { recursive: true, force: true }); }
    const kept = new Map((had?.made ?? []).map((m) => [m.option.label.toLowerCase(), m]));
    const lacking = asked.filter((o) => !o.script.trim() && !kept.has(o.label.toLowerCase()));
    if (lacking.length) return { success: false, output: `Nothing was built: ${lacking.map((o) => `"${o.label}"`).join(', ')} needs a \`script\`. It can only be left out for an option that worked in the try just before this one.` };

    started();
    const timeoutS = Math.min(MAX_TIMEOUT_S, Math.max(30, Number(args.timeout_seconds) || DEFAULT_TIMEOUT_S));
    const kit = await roomKit(context);
    const gate = await clipGate(slug);
    const made: Draft['made'] = [];
    const failed: string[] = [];
    for (const o of asked) {
      const before = kept.get(o.label.toLowerCase());
      if (before && (!o.script.trim() || o.script === before.script)) {
        made.push({ ...before, option: { ...before.option, label: o.label, ...(o.note ? { note: o.note } : {}) } });
        continue;
      }
      const home = join(draft, randomUUID().slice(0, 8), slug);
      await mkdir(home, { recursive: true });
      // The model and its own files, and their art for the run.
      for (const f of await filesIn(dir)) {
        if (/^(unreal|unity|godot|print|[^\\/]+\.fbm)[\\/]/.test(f) || f === `${slug}.fbx` || f === `${slug}.glb` || f === 'preview.png') continue;
        await copyWithTimes(join(dir, f), join(home, f));
      }
      // What she has already seen of its clips: an option shows only the ones it changes.
      const seen = join(dir, '.look', 'motion.json');
      if (existsSync(seen)) await copyWithTimes(seen, join(home, '.look', 'motion.json'));
      for (const f of await filesIn(join(dir, 'references'))) await copyWithTimes(join(dir, 'references', f), join(home, 'references', f));
      await writeFile(join(home, 'script.py'), o.script, 'utf-8');

      const run = await runModelScript({ exe, assetDir: home, slug, continuing, fbx: false, targets: [], kit, sheet: false, timeoutMs: timeoutS * 1000, signal: context.signal, clipGate: gate });
      if (run.end === 'stopped') {
        await rm(draft, { recursive: true, force: true });
        return { success: false, output: `Stopped. Nothing went on the stage, and "${name}" is as it was.` };
      }
      const printed = scriptOutput(run.stdout);
      const why = run.end === 'timeout' ? `it was still running after ${timeoutS}s`
        : run.end !== 'finished' ? `Blender closed without finishing:\n${(run.stderr || run.stdout).split(/\r?\n/).slice(-12).join('\n')}`
        : run.result.error === 'clip-brief-needed' ? `it changed ${(run.result.clips_unbriefed ?? []).map((n) => `"${n}"`).join(', ')}. ${await clipGateRefusal(slug, run.result.clips_unbriefed ?? [])}`
        : !run.result.ok ? (run.result.error ?? '').trim()
        : !run.result.files.includes(`${slug}.glb`) || !run.result.triangles ? 'there is nothing to see in it' : null;
      if (why !== null || run.end !== 'finished') {
        failed.push(`"${o.label}": ${why}${printed ? `\nIt printed:\n${printed}` : ''}`);
        await rm(dirname(home), { recursive: true, force: true });
        continue;
      }
      const r = run.result;
      // Their art is in the model's own folder: an option needs it only while it is made.
      for (const f of ['references', 'script.py']) await rm(join(home, f), { recursive: true, force: true });
      made.push({
        script: o.script,
        option: {
          label: o.label, ...(o.note ? { note: o.note } : {}), dir: home.slice(dir.length + 1).replace(/\\/g, '/'),
          triangles: r.triangles, sizeM: r.size_m, blenderVersion: blender?.path === exe ? blender.version : undefined,
          files: r.files, fonts: r.fonts ?? [], imagesUsed: r.images_used ?? [], kitLogos: r.kit_logos ?? [],
        },
        said: [
          `${r.triangles} triangles, ${fmtSize(r.size_m)}, ${r.seconds ?? '?'}s.`,
          ...(r.warnings?.length ? [`Warnings: ${r.warnings.join(' ')}`] : []), ...modelCheckLines({ checks: r.checks, motion: r.motion }),
          ...(printed ? [`It printed:\n${printed.slice(-800)}`] : []),
          ...(beatsReport(r.beats) ? [beatsReport(r.beats)] : []),
          ...[measuresReport(brief, { triangles: r.triangles, sizeM: r.size_m, heightM: r.height_m })].filter(Boolean),
        ],
      });
    }
    if (failed.length) {
      await writeFile(draftFile, JSON.stringify({ base, made } satisfies Draft), 'utf-8').catch(() => {});
      return {
        success: false,
        output: `Nothing went on the stage, and "${name}" is as it was. ${failed.length} of ${asked.length} failed:\n\n${failed.join('\n\n')}\n\n` +
          (made.length ? `These worked and are kept for your next try, so send them with their label and no script: ${made.map((m) => `"${m.option.label}"`).join(', ')}.` : 'Fix them and send it again.'),
      };
    }

    // All of them worked: the set takes its place, pictures and all.
    const id = `${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}-${randomUUID().slice(0, 4)}`;
    const home = join(optionsDir(slug), id);
    await mkdir(home, { recursive: true });
    await mkdir(join(dir, 'scripts'), { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const images: string[] = [];
    const lines: string[] = [];
    const scripts: string[] = [];
    for (const [i, m] of made.entries()) {
      await rename(dirname(join(dir, m.option.dir)), join(home, String(i + 1)));
      m.option.dir = `options/${id}/${i + 1}/${slug}`;
      const at = join(dir, m.option.dir);
      const seen = await lookPictures(at, (await readdir(join(at, '.look')).catch(() => [] as string[])).filter((f) => /^(look|motion)\d+\.png$/.test(f)).sort().slice(0, 2).map((file) => ({ file, label: 'a closer look' })), true);
      images.push(...seen.images);
      await rm(join(at, '.look'), { recursive: true, force: true });
      lines.push(`${i + 1}. "${m.option.label}": ${m.said.join('\n')}${seen.images.length ? `\n(${seen.images.length === 1 ? 'picture' : 'pictures'} ${images.length - seen.images.length + 1}${seen.images.length > 1 ? ` to ${images.length}` : ''})` : '\n(no picture)'}`);
      scripts.push(`scripts/${stamp}-option-${i + 1}.py`);
      await writeFile(join(dir, scripts[i]), m.script, 'utf-8');
    }
    const set: OptionSet = { id, question, options: made.map((m) => m.option), proposedAt: new Date().toISOString(), fromStep: standsAt((await readModelHistory(slug)).at(-1)), picks: [] };
    await writeFile(setFile(slug, id), JSON.stringify(set, null, 2), 'utf-8');
    await rm(draft, { recursive: true, force: true });
    for (const old of (await readSets(slug)).slice(KEEP_SETS)) await rm(join(optionsDir(slug), old.id), { recursive: true, force: true });

    const who = avaContext(context);
    await appendMaking(dir, {
      event: 'options_shown', by: 'ava', ai: who.ai, ask: who.ask, tool: 'blender', app: blender?.path === exe ? `Blender ${blender.version}` : 'Blender',
      question, options: made.map((m, i) => ({ label: m.option.label, ...(m.option.note ? { note: m.option.note } : {}), script: scripts[i] })),
    });
    return {
      success: true,
      output: `${made.length} options are on the stage for "${name}", each one a model they can turn. ${continuing ? 'The model itself has not changed.' : 'Nothing is built until they choose.'}${!open && which.insteadOf ? `\n${switchedNote(which)}` : ''}\n\n${lines.join('\n\n')}\n\n` +
        `The agreed brief:\n${formatModelBrief(brief)}\n\nLOOK at each one first. If one is broken, say so and fix it. Then stop here and wait: tell them in a line or two which you'd pick and why, and end your turn. Their click makes it the model and comes back as their next message.`,
      metadata: { model: slug, folder: dir, ...pictureMetadata(images) },
    };
  }
}
