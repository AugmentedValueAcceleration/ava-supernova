/**
 * Design Studio 3D — Ava builds game assets in Blender with no window.
 *
 * design_build_model runs her Python inside Blender (`blender -b`), in the
 * model's own folder under ~/.ava/creative/blender/<model>/, then saves the
 * .blend, exports a .glb (always — the Library viewer reads it) and an .fbx
 * when asked, renders a preview, and hands that preview back as an image so
 * she SEES what she built before she says anything about it.
 *
 * How a model grows (his call, 3 Nov 2026): the first run starts from an empty
 * scene; every later run OPENS the saved .blend — including anything he changed
 * by hand in Blender — and works on top of it. A new canvas only after he says
 * yes. Every run keeps the previous five versions in versions/. A run that
 * fails saves nothing, so the model is exactly as it was.
 *
 * Safety (his call, 3 Nov 2026): a guard, not per-run approval. Two layers —
 * this file refuses the obvious escape hatches in the script text, and the
 * runner installs a Python audit hook inside Blender that refuses starting
 * programs, network access, native code and any write outside the model
 * folder. It is a guard, not a sandbox: Blender's own C code is not visible to
 * the hook, which is why absolute paths are refused in the script itself.
 *
 * Runs here, in core, on purpose: the extension host and the IDE sidecar both
 * run core in Node, so both surfaces get the same tool with no host wiring.
 */

import { existsSync } from 'node:fs';
import { mkdir, writeFile, readFile, readdir, stat, cp, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Tool, ToolResult, ToolExecutionContext, ToolRiskLevel } from '../types.js';
import type { FunctionSchema } from '../../providers/types.js';
import type { GenerationManager } from '../generation-manager.js';
import { designRunRefusal, recordDesignRun } from '../design-checkin.js';
import { modelsDir, metadataFile, modelSlug } from './paths.js';
import { putLibraryEntry, updateLibraryIndex } from '../../creative/library-index.js';
import { syncAnimationCards } from '../../creative/library-clips.js';
import { kitForScripts } from '../../brand/brand-kits.js';
import { readModelBrief, formatModelBrief, measuresReport } from './model-brief.js';
import { clipGate, clipGateRefusal, markClipsMade, beatsReport } from './clip-briefs.js';
import { appendMaking, avaContext, beforeChange, fontLicences, sourcesNow } from '../making-record.js';
import { fileLinkedWork } from '../../creative/library-folders.js';
import { recordModelStep, restoreModelStep, readModelHistory } from './model-history.js';
import { modelTargets } from './game-py.js';
import { CLIPS_SHORT, oldAnimationCode } from './motion-py.js';
import { CHARACTERS_SHORT } from './character-py.js';
import { MOVES_SHORT } from './moves-py.js';
import { GESTURES_SHORT } from './gestures-py.js';
import { HOLD_SHORT } from './hold-py.js';
import { CHECK_MOVE_SHORT } from './check-move-py.js';

export { modelsDir, modelSlug } from './paths.js';
import { findBlender, blenderMissingMessage } from './find-blender.js';
import { blenderFor, olderBlenderRefusal, OLDER_OK, switchedNote } from './blender-for-file.js';
import { runModelScript, scriptOutput } from './run-model.js';
import { UnsavedInBlenderError } from './live-file.js';
import { BlenderLive } from './live.js';
import { checkBlenderScript } from './script-check.js';
import { pointAtOwnFiles } from './own-files.js';
import { lookPictures, modelCheckLines, pictureMetadata } from './looks.js';
import { keepBefore } from './before-run.js';

export { checkBlenderScript } from './script-check.js';

export const DEFAULT_TIMEOUT_S = 300;
export const MAX_TIMEOUT_S = 900;

/** The brand kit for the project the room is on, for KIT in her scripts. */
export const roomKit = (context: ToolExecutionContext) =>
  kitForScripts((context.sharedState?.designProject as (() => string | null | undefined) | undefined)?.());

// ── Library entry (one asset, one folder) ────────────────────────────────────
// The same metadata.json the extension and the IDE both read. `path` points at
// the preview so the Library shows the model's picture; `folder` is the whole
// asset; `bytes` is the whole folder, re-measured after every run.

async function folderBytes(dir: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) total += await folderBytes(p);
    else total += (await stat(p).catch(() => ({ size: 0 }))).size;
  }
  return total;
}

export interface ModelEntry {
  slug: string; name: string; description?: string; files: string[];
  blenderVersion: string; triangles?: number; sizeM?: number[];
}

export async function upsertLibraryEntry(m: ModelEntry): Promise<void> {
  const id = `model_${m.slug}`;
  const folder = join(modelsDir(), m.slug);
  const now = new Date().toISOString();
  const bytes = await folderBytes(folder);
  await putLibraryEntry(id, (existing) => ({
    ...(existing ?? {}),
    id,
    kind: 'model',
    designType: 'model',
    path: `blender/${m.slug}/preview.png`,
    absolutePath: join(folder, 'preview.png'),
    folder: `blender/${m.slug}`,
    absoluteFolder: folder,
    glb: `blender/${m.slug}/${m.slug}.glb`,
    files: m.files,
    prompt: m.description ?? (existing?.prompt as string | undefined) ?? '',
    title: m.name,
    blenderVersion: m.blenderVersion,
    triangles: m.triangles,
    sizeM: m.sizeM,
    createdAt: (existing?.createdAt as string | undefined) ?? now,
    updatedAt: now,
    bytes,
  }));
  await syncAnimationCards(m.slug, m.name);
}

// ── Running Blender ──────────────────────────────────────────────────────────

export const fmtSize = (s?: number[]) => (s && s.length === 3 ? `${s[0]} × ${s[1]} × ${s[2]} m` : 'unknown');

// ── design_build_model ───────────────────────────────────────────────────────

export class DesignBuildModelTool implements Tool {
  readonly name = 'design_build_model';
  readonly description =
    'Build or change a 3D model in Blender with no window: run your Blender Python on the model, save it, export it and see a preview. Free — Blender runs on their own computer.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_build_model',
    description:
      'Run YOUR Blender Python (bpy) on a 3D model and get back a preview image of the result. ' +
      'KIT is the brand kit for this project: KIT.rgba("primary") for a linear Base Color, KIT.colour("primary") for hex, KIT.logo("mark") for a real file path. If (not KIT) there is none: ask them. ' +
      'The FIRST run of a model starts from an EMPTY scene (no default cube, camera or light). EVERY LATER RUN OPENS THE SAVED MODEL — ' +
      'including anything the person changed by hand in Blender — so write ONLY the change for this step, never rebuild what is already there. ' +
      'Starting again on a new canvas (start_fresh) throws the current scene away for this run: ALWAYS ask the person first and only send it after they say yes. ' +
      'Never save, open or reset the file yourself: after your script runs, the tool saves the .blend, exports a .glb (and an .fbx if asked), and renders preview.png ' +
      '(your own camera if the scene has one, otherwise a three-quarter view). If YOU write preview.png yourself, yours is used. ' +
      'ASSET_DIR is predefined: the model\'s own folder. Write every file inside it (os.path.join(ASSET_DIR, "icon.png")) — absolute paths, "..", ' +
      'other programs, network and native code are refused. Units are metres, Z is up. If the script errors, nothing is saved and you get the traceback: fix it and run again. ' +
      'TEXTURING: live shader nodes (noise, math, ramps, bump) do NOT export — engines and the Library viewer show the model flat until it is baked. ' +
      'Two helpers are predefined for that: ava_unwrap() packs every object\'s UVs into one shared, non-overlapping square (your old layout is kept as "LiveUV" and your shader keeps reading it, so the look does not change; bevels, wall thickness and cut holes are applied first, so finish the shape before it), ' +
      'and ava_bake(size=2048) bakes colour, roughness, metal and normal (and glow and see-through parts, when the material has them) into textures/ and puts an export-ready material on the objects (your live material is kept for re-baking — change it and call ava_bake() again). ' +
      'Use them rather than writing your own bake. Glass, skin, clear coat and fabric sheen cannot be baked: the report names them, so tell them. ' +
      'SEEING: every run brings back the preview and a sheet of six views (front, right, from behind, back, top, underneath). To see more, call these in your script: ' +
      'ava_show("Lid", angle="front", wireframe=False, alone=False, zoom=1) for a close-up of a part, its faces drawn on it, or any angle (a name, or (degrees round, degrees up)); ' +
      'ava_proof() for the model beside the exported file opened again, which shows anything the export lost. Up to 4 a run, taken as the model is when the step ends. ' +
      'CHECK THESE in the report lists holes, walls with no inside (see-through in an engine), wrong-way faces, loose points, scale, UVs and materials on the model as exported. ava_clean() (or ava_clean(["Lid"])) joins doubled points, turns faces round, removes leftovers and applies scale. ' +
      'GAME-READY, set once and made fresh at every save: ava_pivot("Door", "back bottom", separate=True) puts a part\'s turning point where it belongs, and separate=True gives a part that moves (lid, door, wheel) its own piece; ava_pivot() alone stands the whole model on the floor, centred. ' +
      'ava_collision("Crate", "box") (or "convex", "pieces", "sphere", "capsule", or a list of your own simple objects for something hollow). ava_lods() sets lighter versions at (0.5, 0.25, 0.1) of the detail. ' +
      'ava_bake_from("Detailed", "Light") bakes a very detailed version onto a light one with UVs. Check with ava_show(lod=2) and ava_show(collision=True). ' +
      `${CLIPS_SHORT} ${CHARACTERS_SHORT} ${MOVES_SHORT} ${GESTURES_SHORT} ${HOLD_SHORT} ${CHECK_MOVE_SHORT} ` +
      'The brief\'s "Where it goes" decides the files: unreal/, unity/, godot/ or print/ (.stl and .3mf) beside the model, named the way that engine reads. ' +
      'THEIR ART: what they added with "Add your art" is in references/. ava_bring_in("photo.png") returns the picture for a texture; ava_bring_in("chair.glb") brings in a model (.glb, .fbx, .obj) and returns its objects; as_guide=True keeps it to build against and out of the finished model. See it first with design_look_at_art. ' +
      'HIDDEN objects (hidden in the view or from renders) stay in the .blend but are LEFT OUT of the export, so hide a shape that only cuts a hole; the report lists them. ' +
      'Cycles IS available for baking even though Blender\'s engine list only shows EEVEE. ' +
      'The Blender Python API changes between versions — the result tells you the installed version; check its API docs when unsure.',
    parameters: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'The model\'s name, e.g. "Worn Supply Crate". The same name continues the same model; its folder is named from it.',
        },
        script: {
          type: 'string',
          description: 'Blender Python for THIS step only. `bpy` and `ASSET_DIR` are already defined. On a later run the saved model is already open — change it, don\'t rebuild it.',
        },
        description: {
          type: 'string',
          description: 'One line on what the model is, for the Library card (e.g. "Worn wooden supply crate, ruined London dock, ~2k tris").',
        },
        start_fresh: {
          type: 'boolean',
          description: 'Start this run from an EMPTY scene instead of the saved model. ONLY after the person has said yes to a new canvas — always ask first. The previous version is kept in versions/.',
        },
        fbx: {
          type: 'boolean',
          description: 'Also export an .fbx — for characters, and for moving models going to Unity. Props go to Unreal as a .glb, moving ones too: the file in unreal/ has the mesh and every clip (tested on Unreal 5.9 and 5.8: cleaner import, proper materials).',
        },
        older_blender_ok: OLDER_OK,
        timeout_seconds: {
          type: 'number',
          description: `How long Blender may run before it is stopped. Default ${DEFAULT_TIMEOUT_S}, most ${MAX_TIMEOUT_S}. Raise it only for heavy renders or bakes.`,
        },
      },
      required: ['name', 'script'],
    },
  };

  /**
   * Every real run shows in the sidebar's Studio rail, like an image or a clip
   * being made (his ask, 4 Nov 2026). Registered only once Blender is about to
   * start, so a refusal (no brief, a blocked script) never appears as a job.
   */
  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const wait = designRunRefusal(context);
    if (wait) return { success: false, output: wait };
    const jobs = context.sharedState?.generationManager as GenerationManager | undefined;
    let jobId: string | undefined;
    const started = (name: string, slug: string, assetDir: string) => {
      jobId = `blender_${randomUUID()}`;
      jobs?.create({ id: jobId, type: 'blender', prompt: name, filename: slug, targetPath: assetDir });
      jobs?.update(jobId, { status: 'generating' });
    };
    try {
      const res = await this.step(args, context, started);
      if (jobId) {
        if (res.success) jobs?.complete(jobId);
        else jobs?.fail(jobId, res.output.split('\n')[0]);
        // Runs Blender/GIMP actually made. A refusal is not a run.
        const checkIn = recordDesignRun(context, res.success);
        if (checkIn) res.output += `\n\n${checkIn}`;
      }
      return res;
    } catch (err) {
      if (jobId) jobs?.fail(jobId, err instanceof Error ? err.message : String(err));
      throw err;
    }
  }

  private async step(
    args: Record<string, unknown>,
    context: ToolExecutionContext,
    started: (name: string, slug: string, assetDir: string) => void,
  ): Promise<ToolResult> {
    const name = String(args.name ?? '').trim();
    const script = String(args.script ?? '');
    const slug = modelSlug(name);
    if (!slug) return { success: false, output: 'Missing `name` — the model\'s name, e.g. "Worn Supply Crate".' };
    if (!script.trim()) return { success: false, output: 'Missing `script` — the Blender Python for this step.' };

    // The brief comes first — enforced here, not only asked for in her prompt.
    // Only the person agrees it (on the card), so this cannot be talked past.
    const brief = await readModelBrief(slug);
    if (!brief) {
      return {
        success: false,
        output: `Nothing was built: "${name}" has no brief yet. Research it, then propose the brief with design_propose_model_brief — the person agrees it on the card before the first build.`,
      };
    }
    if (brief.status !== 'agreed') {
      return {
        success: false,
        output: `Nothing was built: the brief for "${name}" is still waiting for the person to agree it on the card` +
          `${brief.editedByPerson ? ' (they edited it — read their changes in the room context and talk them through)' : ''}. Ask them to agree it, or change it with design_propose_model_brief if they want something different.`,
      };
    }

    const refused = checkBlenderScript(script);
    if (refused) return { success: false, output: refused };

    // One model, one place: while it's open Live, their Blender holds the file.
    const live = BlenderLive.current();
    if (live.connection && live.openModel?.slug === slug) {
      return {
        success: false,
        output: `"${name}" is open in their Blender through MCP, so Headless won't touch it — two Blenders writing one file would lose work. Keep working with design_live_step, including baking: KIT, ava_unwrap() and ava_bake() work there too. To build headless instead, save it with design_live_save and ask them to switch the room to Headless.`,
      };
    }

    const assetDir = join(modelsDir(), slug);
    const blendPath = join(assetDir, `${slug}.blend`);
    const hadModel = existsSync(blendPath);
    const continuing = hadModel && args.start_fresh !== true;
    const which = continuing ? await blenderFor(blendPath) : { install: await findBlender() };
    const blender = which.install;
    if (!blender) return { success: false, output: blenderMissingMessage() };
    if (which.tooNew && args.older_blender_ok !== true) return { success: false, output: olderBlenderRefusal(name, which.tooNew, blender.version) };
    await mkdir(assetDir, { recursive: true });
    // Before anything changes: start the record, or note hand edits since the last step.
    await beforeChange(assetDir, 'blender');
    await writeFile(join(assetDir, 'script.py'), script, 'utf-8');

    // Keep every step's script beside the model, so what ran is always visible.
    const scriptsDir = join(assetDir, 'scripts');
    await mkdir(scriptsDir, { recursive: true });
    const scriptFile = `scripts/${new Date().toISOString().replace(/[:.]/g, '-')}.py`;
    await writeFile(join(assetDir, scriptFile), script, 'utf-8');

    const timeoutS = Math.min(MAX_TIMEOUT_S, Math.max(30, Number(args.timeout_seconds) || DEFAULT_TIMEOUT_S));
    // An .fbx they already have is kept up to date, never left showing an older model.
    const before = await keepBefore(assetDir, slug);
    const notSaved = async (blendIsTheirs: boolean): Promise<string> => {
      const stuck = await before.putBack(blendIsTheirs);
      return stuck.length
        ? `Some files could not be put back (another program is using them): ${stuck.join(', ')}. The model from before this run is safe in ${join(assetDir, '.before')}. Tell them.`
        : `Nothing was saved — "${name}" is exactly as it was before this run.`;
    };

    started(name, slug, assetDir);
    const run = await runModelScript({
      exe: blender.path, assetDir, slug, continuing,
      fbx: args.fbx === true || existsSync(join(assetDir, `${slug}.fbx`)), targets: modelTargets(brief.target),
      kit: await roomKit(context), sheet: true, timeoutMs: timeoutS * 1000, signal: context.signal,
      clipGate: await clipGate(slug),
    });
    const { reachedSaving } = run;
    if (run.end === 'stopped') return { success: false, output: `Stopped before Blender finished. ${await notSaved(!reachedSaving)}` };
    if (run.end === 'timeout') {
      return {
        success: false,
        output: `Blender was stopped after ${timeoutS}s. ${await notSaved(!reachedSaving)} Make the step smaller, lower render samples, or raise timeout_seconds if it is a heavy bake.`,
      };
    }
    if (run.end === 'no-report') {
      const tail = (run.stderr || run.stdout).split(/\r?\n/).slice(-25).join('\n');
      return { success: false, output: `Blender closed without finishing the run. ${await notSaved(!reachedSaving)} Its last output:\n${tail}` };
    }
    if (run.end === 'bad-report') return { success: false, output: `Blender finished, but its report could not be read. ${await notSaved(!reachedSaving)}` };
    const { result } = run;

    const printed = scriptOutput(run.stdout);
    if (result.error === 'changed-by-person') {
      await before.putBack(true);
      return {
        success: false,
        output: `They saved "${name}" in their own Blender while this step was running, so this step was NOT saved over their work. Run it again: it will start from what they saved.`,
      };
    }
    if (result.error === 'clip-brief-needed') {
      return {
        success: false,
        output: `${await notSaved(true)} This step changed ${(result.clips_unbriefed ?? []).map((n) => `"${n}"`).join(', ')}. ` +
          await clipGateRefusal(slug, result.clips_unbriefed ?? []),
      };
    }
    if (!result.ok) {
      const kept = await notSaved(!reachedSaving);
      return {
        success: false,
        output:
          `${reachedSaving ? 'Saving or exporting failed' : 'Your script stopped with an error'} in Blender ${blender.version}. ${kept}\n\n` +
          `${(result.error ?? '').trim()}` +
          (oldAnimationCode(result.error ?? '') ? `\n\n${oldAnimationCode(result.error ?? '')}` : '') +
          (printed ? `\n\nWhat the script printed:\n${printed}` : '') +
          '\n\nFix it and run the step again.',
      };
    }

    await before.worked().catch(() => {});
    await markClipsMade(slug, [...(result.clips_changed ?? []), ...(result.clips_carried ?? [])]).catch(() => {});

    let libraryProblem: string | null = null;
    await upsertLibraryEntry({
      slug, name, description: typeof args.description === 'string' ? args.description : undefined,
      files: result.files, blenderVersion: blender.version, triangles: result.triangles, sizeM: result.size_m,
    }).catch((err) => { libraryProblem = err instanceof Error ? err.message : String(err); });

    // Every step is saved, with its picture, so they can go back to it (the GIMP room's strip).
    const saved = await recordModelStep(slug, typeof args.description === 'string' ? args.description : '', { freshPreview: result.files.includes('preview.png') }).catch(() => null);

    // A pack plan that names this model files it into its place in the pack.
    await fileLinkedWork('blender', slug);

    // The making record: written here, by the tool, never by her.
    const who = avaContext(context);
    await appendMaking(assetDir, {
      event: 'step', by: 'ava', ai: who.ai, ask: who.ask, tool: 'blender', app: `Blender ${blender.version}`,
      description: typeof args.description === 'string' ? args.description : null,
      script: scriptFile, historyStep: saved?.number ?? null, start: continuing ? 'continued' : hadModel ? 'new_canvas' : 'empty_scene',
      files: result.files, fonts: await fontLicences(result.fonts ?? []),
      imagesUsed: result.images_used ?? [], kitLogos: result.kit_logos ?? [],
      sources: await sourcesNow(assetDir, 'blender'),
    });

    const how = continuing ? 'on top of the saved model' : hadModel ? 'on a new canvas (the previous version is in versions/)' : 'from an empty scene';
    const lines = [
      `Built "${name}" ${how} in ${result.seconds ?? '?'}s with Blender ${blender.version}.${saved ? ` Saved as step ${saved.number}.` : ''}`,
      `${result.objects ?? 0} mesh objects, ${result.triangles ?? 0} triangles, overall size ${fmtSize(result.size_m)} (X × Y × Z, Z is up).`,
      `Files in ${assetDir}: ${result.files.join(', ')}.`,
    ];
    const switched = switchedNote(which);
    if (switched) lines.push(switched);
    if (result.warnings?.length) lines.push(`Warnings: ${result.warnings.join(' ')}`);
    lines.push(...(result.engines ?? []), ...modelCheckLines(result, brief.budget));
    if (libraryProblem) lines.push(`The model is saved, but its Library card could not be updated: ${libraryProblem} Tell them.`);
    if (before.interrupted) lines.push(`An earlier run was cut off when the app closed. The model from before it is kept as versions/${before.interrupted}.`);
    if (printed) lines.push(`What the script printed:\n${printed}`);
    const measured = beatsReport(result.beats);
    if (measured) lines.push(measured);
    const sized = measuresReport(brief, { triangles: result.triangles, sizeM: result.size_m, heightM: result.height_m });
    if (sized) lines.push(sized);

    const seen = await lookPictures(assetDir, result.looks ?? [], result.files.includes('preview.png'));
    lines.push(`The agreed brief:
${formatModelBrief(brief)}`);
    if (seen.said) lines.push(seen.said);
    lines.push(seen.images.length
      ? 'LOOK at every side now and check it against the brief — shape, proportions, true scale, detail, condition. Anything too small to judge: ava_show() that part in the next step. Say plainly what is off and fix it; the next run opens this saved model, so write only the change.'
      : 'There is no preview image this time (the Library still shows the one from before) — say so rather than describing what you think it looks like.');

    return {
      success: true,
      output: lines.join('\n'),
      metadata: {
        model: slug, folder: assetDir, files: result.files, triangles: result.triangles, sizeM: result.size_m,
        blenderVersion: blender.version,
        ...pictureMetadata(seen.images),
      },
    };
  }
}

// ── design_duplicate_model ───────────────────────────────────────────────────

export class DesignDuplicateModelTool implements Tool {
  readonly name = 'design_duplicate_model';
  readonly description =
    'Copy a 3D model to a new name, so an idea can be tried on the copy while the original stays untouched.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_duplicate_model',
    description:
      'Duplicate a model made with design_build_model under a new name — for trying something without touching the original. ' +
      'Then build on the copy by calling design_build_model with the NEW name.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'The existing model\'s name.' },
        to: { type: 'string', description: 'The new model\'s name, e.g. "Worn Supply Crate — burnt".' },
      },
      required: ['from', 'to'],
    },
  };

  async execute(args: Record<string, unknown>, context?: ToolExecutionContext): Promise<ToolResult> {
    const fromName = String(args.from ?? '').trim();
    const toName = String(args.to ?? '').trim();
    const from = modelSlug(fromName);
    const to = modelSlug(toName);
    if (!from || !to) return { success: false, output: 'Give both names: `from` (the existing model) and `to` (the new one).' };
    if (from === to) return { success: false, output: 'The new name must be different from the original.' };
    const src = join(modelsDir(), from);
    const dst = join(modelsDir(), to);
    if (!existsSync(join(src, `${from}.blend`))) return { success: false, output: `There is no saved model called "${fromName}".` };
    if (existsSync(dst)) return { success: false, output: `A model called "${toName}" already exists. Pick another name.` };

    // The model as it stands now — not its history, which belongs to the original.
    // Its making record DOES travel: the copy was made the same way, up to here.
    await beforeChange(src, 'blender');
    // Its own history starts fresh: the original's steps name the original's files.
    // So do the engine files; the copy's first step makes its own.
    await cp(src, dst, { recursive: true, filter: (p) => !/[\\/](versions|scripts|history|options|\.before|\.live|\.look|unreal|unity|godot|print)([\\/]|$)|[\\/]history\.json$/.test(p.slice(src.length)) });
    for (const ext of ['blend', 'glb', 'fbx']) {
      if (existsSync(join(dst, `${from}.${ext}`))) await rename(join(dst, `${from}.${ext}`), join(dst, `${to}.${ext}`));
    }
    // The copy reads its own textures from now on, not the original's.
    // (Not by an older Blender than it was saved in: that would save it down.)
    const copied = join(dst, `${to}.blend`);
    const { install, tooNew } = await blenderFor(copied);
    if (install && !tooNew) await pointAtOwnFiles(install.path, copied, context?.signal);
    const who = avaContext(context);
    await appendMaking(dst, {
      event: 'copied_from', by: 'ava', ai: who.ai, ask: who.ask, tool: 'blender', from: fromName,
      note: 'The lines above belong to the original; its step scripts stay with it.',
      sources: await sourcesNow(dst, 'blender'),
    });
    // The copy carries the original's brief (and its agreement) under its own name.
    const brief = await readModelBrief(to);
    if (brief) {
      brief.name = toName;
      await writeFile(join(dst, 'brief.json'), JSON.stringify(brief, null, 2), 'utf-8');
    }
    const files = (await readdir(dst, { withFileTypes: true })).filter((e) => e.isFile() && e.name !== 'brief.json').map((e) => e.name);

    let original: Record<string, unknown> | undefined;
    try {
      const items = JSON.parse(await readFile(metadataFile(), 'utf-8')) as Array<Record<string, unknown>>;
      original = items.find((i) => i.id === `model_${from}`);
    } catch { /* no library yet */ }
    await upsertLibraryEntry({
      slug: to, name: toName, description: original?.prompt as string | undefined, files,
      blenderVersion: (original?.blenderVersion as string | undefined) ?? '',
      triangles: original?.triangles as number | undefined, sizeM: original?.sizeM as number[] | undefined,
    }).catch(() => {});

    return {
      success: true,
      output: `Copied "${fromName}" to "${toName}". The original is untouched. Build on the copy with design_build_model, name "${toName}".`,
      metadata: { model: to, folder: dst },
    };
  }
}

// ── design_restore_model ─────────────────────────────────────────────────────

export class DesignRestoreModelTool implements Tool {
  readonly name = 'design_restore_model';
  readonly description = 'Put a 3D model back as it was at an earlier step, when they ask.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;
  readonly schema: FunctionSchema = {
    name: 'design_restore_model',
    description:
      'Put a model back to an earlier step, when they say they preferred it. The steps are numbered in each run\'s report and on the strip in the room. ' +
      'The .blend, .glb, preview and that step\'s baked textures all come back. Later steps stay in the history, so they can go forward again.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The model\'s name.' },
        step: { type: 'number', description: 'The step to go back to.' },
      },
      required: ['name', 'step'],
    },
  };

  async execute(args: Record<string, unknown>, context?: ToolExecutionContext): Promise<ToolResult> {
    const slug = modelSlug(String(args.name ?? ''));
    const number = Number(args.step);
    const steps = slug ? await readModelHistory(slug) : [];
    const hadFbx = !!slug && existsSync(join(modelsDir(), slug, `${slug}.fbx`));
    let step = null;
    try {
      step = slug ? await restoreModelStep(slug, number, { by: 'ava', ...avaContext(context) }) : null;
    } catch (err) {
      if (err instanceof UnsavedInBlenderError) return { success: false, output: `Nothing changed: ${err.message} Save it with design_live_save if they want those changes kept.` };
    }
    if (!step) {
      return { success: false, output: `There is no step ${args.step} on "${args.name}". Steps here: ${steps.map((s) => s.number).join(', ') || 'none yet'}.` };
    }
    // The Library entry's time moves, so viewers show the model as it now is.
    await touchLibraryEntry(slug).catch(() => {});
    const preview = await readFile(join(modelsDir(), slug, 'preview.png')).catch(() => null);
    return {
      success: true,
      output: `"${args.name}" is back as it was at step ${number} (${step.label}).${hadFbx ? ' Its .fbx was from a later step, so it was removed: send fbx on the next run to make a new one.' : ''} Later steps are still in the history. LOOK at it and carry on from here; the next run opens this.`,
      metadata: { model: slug, ...(preview ? { base64_image: preview.toString('base64'), mime_type: 'image/png' } : {}) },
    };
  }
}

/** A going-back changes the files without a build: move the entry's time so every view refreshes. */
export async function touchLibraryEntry(slug: string, kind: 'model' | 'gimp' = 'model'): Promise<void> {
  await updateLibraryIndex((items) => {
    const entry = items.find((i) => i.id === `${kind}_${slug}`);
    if (!entry) return null;
    entry.updatedAt = new Date().toISOString();
    // Going back can take files away (an .fbx from a later step), so the card stops listing them.
    if (kind === 'model' && Array.isArray(entry.files)) {
      entry.files = entry.files.filter((f) => existsSync(join(modelsDir(), slug, String(f))));
    }
    return items;
  });
}
