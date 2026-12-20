/**
 * Blender Live — Ava's tools for working in the person's open Blender.
 * Plan: Decisions/plans/2026-11-16-blender-mcp.md (private), Phase 2.
 *
 * Live work lands exactly where headless work does — the model's own folder
 * (~/.ava/creative/blender/<slug>/): its .blend, .glb (+ .fbx), preview.png,
 * history steps, Library entry and making record — so the Library, versions,
 * Duplicate and Restore don't care which way a model was made.
 *
 *   design_live_open_model — open (or start) the model's .blend in their Blender
 *   design_live_step       — one small step of her Python, checked first, then a look
 *   design_live_save       — save, export, preview, record a step, update the Library
 *
 * Plus Blender's own tools from the server (scene summaries, screenshots,
 * jumping the view, API/manual search), minus the background "_for_cli" ones
 * (that's Headless) and raw code-running (which goes through design_live_step).
 *
 * Safety (his call, 17 Nov: "Ava is safe by design … dont need to be very
 * heavy"): the same script check as Headless before every step, running code
 * asks first through the normal approval, renders stay inside the model folder.
 * The brief comes first, as in Headless.
 */

import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Tool, ToolExecutionContext, ToolResult, ToolRiskLevel } from '../types.js';
import type { FunctionSchema } from '../../providers/types.js';
import { mcpToolsForAva } from '../../mcp/tools.js';
import type { McpConnection } from '../../mcp/connection.js';
import type { GenerationManager } from '../generation-manager.js';
import { BlenderLive } from './live.js';
import { BLENDER_HELPERS_PY } from './runner-py.js';
import { BLENDER_FINISH_PY } from './finish-py.js';
import { BLENDER_ART_PY } from './art-py.js';
import { MARK_FILE_PY, runPy, useLib } from './live-file.js';
import { blendSavedIn, OLDER_OK } from './blender-for-file.js';
import { allBlenders, olderSeries } from './find-blender.js';
import { BLENDER_CHECKS_PY } from './checks-py.js';
import { BLENDER_ASK_PY } from './look-py.js';
import { BLENDER_GAME_PY, modelTargets } from './game-py.js';
import { CLIPS_SHORT, oldAnimationCode } from './motion-py.js';
import { CHARACTERS_SHORT } from './character-py.js';
import { MOVES_SHORT } from './moves-py.js';
import { GESTURES_SHORT } from './gestures-py.js';
import { HOLD_SHORT } from './hold-py.js';
import { CHECK_MOVE_SHORT } from './check-move-py.js';
import { lookPictures, modelCheckLines, pictureMetadata, takeLooks, type Look } from './looks.js';
import { KIT_PY } from '../../brand/kit-py.js';
import { kitForScripts } from '../../brand/brand-kits.js';
import { modelsDir, modelSlug, skeletonsDir } from './paths.js';
import { readModelBrief, measuresReport } from './model-brief.js';
import { clipGate, clipGateRefusal, markClipsMade, unbriefedClips, beatsReport } from './clip-briefs.js';
import { checkBlenderScript, upsertLibraryEntry } from './build-model.js';
import { recordModelStep } from './model-history.js';
import { appendMaking, avaContext, beforeChange, fontLicences, sourcesNow } from '../making-record.js';
import { fileLinkedWork } from '../../creative/library-folders.js';

/** The model open in their Blender right now (kept on BlenderLive, so Headless can see it). */
export const liveModelNow = () => BlenderLive.current().openModel;

const py = (s: string) => JSON.stringify(s); // a JSON string is a valid Python string literal

async function readyConnection(): Promise<McpConnection | ToolResult> {
  const live = BlenderLive.current();
  if (!live.connection) {
    return { success: false, output: `MCP isn't connected (${live.lastStatus.message}). Work headless with design_build_model, or ask them to switch the room to MCP.` };
  }
  const s = await live.refresh();
  if (s.state !== 'ready') return { success: false, output: `${s.message} Tell them, and wait — or work headless.` };
  return live.connection!;
}

async function agreedBrief(name: string, slug: string): Promise<ToolResult | null> {
  const brief = await readModelBrief(slug);
  if (!brief) return { success: false, output: `"${name}" has no brief yet. Research it, then propose the brief with design_propose_model_brief — they agree it on the card first, Live or not.` };
  if (brief.status !== 'agreed') return { success: false, output: `The brief for "${name}" is still waiting for them to agree it on the card.` };
  return null;
}

function schema(name: string, description: string, properties: Record<string, unknown>, required: string[]): FunctionSchema {
  return { name, description, parameters: { type: 'object', properties, required } };
}

// ── Looking ──────────────────────────────────────────────────────────────────
// Tested on his Blender 5.2.2 (17 Nov): the server's screenshot tools came back
// pure black (window and area), while an OFF-SCREEN render of the 3D view gave
// exactly what he sees, in half a second. So Ava looks with that, falling back
// to Blender's thumbnail render (the camera view), then a screenshot.

const LOOK_PY = (out: string) => `import bpy, os
out = ${py(out)}
os.makedirs(os.path.dirname(out), exist_ok=True)
win = area = None
for w in bpy.context.window_manager.windows:
    for a in w.screen.areas:
        if a.type == "VIEW_3D":
            win, area = w, a
            break
    if area:
        break
if area is None:
    result = {"ok": False, "why": "no 3D viewport is open"}
else:
    region = next(r for r in area.regions if r.type == "WINDOW")
    with bpy.context.temp_override(window=win, area=area, region=region):
        bpy.ops.render.opengl(view_context=True)
    bpy.data.images["Render Result"].save_render(out)
    result = {"ok": os.path.exists(out)}
`;

/** Copy the file a render-to-path tool reports (the add-on writes in its own temp folder). */
async function copyReported(text: string, to: string): Promise<boolean> {
  try {
    const body = JSON.parse(text) as { result?: { filepath?: string; path?: string }; filepath?: string };
    const from = body.result?.filepath ?? body.result?.path ?? body.filepath;
    if (!from || !existsSync(from)) return false;
    await copyFile(from, to);
    return true;
  } catch {
    return false;
  }
}

/** A picture of the model as it is now, as base64 PNG — or null. */
export async function liveLook(conn: McpConnection, modelDir: string): Promise<string | null> {
  const out = join(modelDir, '.live', 'view.png');
  const view = await runPy(conn, LOOK_PY(out)).catch(() => null);
  if (view?.ok && view.result?.ok && existsSync(out)) return (await readFile(out)).toString('base64');
  const thumb = await conn.call('render_thumbnail_to_path', { output_path: out }, { timeoutMs: 120_000 }).catch(() => null);
  if (thumb && !thumb.isError && (await copyReported(thumb.text, out))) return (await readFile(out)).toString('base64');
  const shot = await conn.call('get_screenshot_of_area_as_image', { area_ui_type: 'VIEW_3D' }, { timeoutMs: 30_000 }).catch(() => null);
  return shot?.images[0]?.data ?? null;
}

type LiveModel = NonNullable<ReturnType<typeof liveModelNow>>;

/**
 * Show live work in the sidebar's Studio bar, as Headless does. One row per
 * model: each step starts the same row again, so quick steps don't pile up.
 */
async function onStudioBar(context: ToolExecutionContext, model: LiveModel, work: () => Promise<ToolResult>): Promise<ToolResult> {
  const jobs = context.sharedState?.generationManager as GenerationManager | undefined;
  if (!jobs) return work();
  const id = `blender-live-${model.slug}`;
  jobs.create({ id, type: 'blender', prompt: model.name, filename: model.slug, targetPath: model.dir });
  jobs.update(id, { status: 'generating' });
  try {
    const res = await work();
    if (res.success) jobs.complete(id); else jobs.fail(id, res.output.split('\n')[0]);
    return res;
  } catch (err) {
    jobs.fail(id, err instanceof Error ? err.message : String(err));
    throw err;
  }
}

// ── design_live_open_model ───────────────────────────────────────────────────

export class DesignLiveOpenModelTool implements Tool {
  readonly name = 'design_live_open_model';
  readonly description = 'Open a model in their open Blender (Live), or start it there if it is new.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;
  readonly schema = schema(this.name,
    'Open the model\'s own .blend in THEIR open Blender so you can work on it Live, or start it on an empty scene if it is new. ' +
    'Do this before design_live_step. If their Blender has unsaved work in another file, nothing is opened — ask them to save it first. Needs an agreed brief.',
    { name: { type: 'string', description: 'The model\'s name, e.g. "Worn Supply Crate".' }, older_blender_ok: OLDER_OK }, ['name']);

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const name = String(args.name ?? '').trim();
    const slug = modelSlug(name);
    if (!slug) return { success: false, output: 'Missing `name`.' };
    const brief = await agreedBrief(name, slug);
    if (brief) return brief;
    const conn = await readyConnection();
    if (!('call' in conn)) return conn;

    const dir = join(modelsDir(), slug);
    const blend = join(dir, `${slug}.blend`);
    // Their open Blender may be the older of two: opening is safe, saving is not.
    const saved = await blendSavedIn(blend);
    const theirs = BlenderLive.current().lastStatus.blenderVersion;
    const olderOk = args.older_blender_ok === true;
    if (saved && theirs && olderSeries(theirs, saved) && !olderOk) {
      const newer = (await allBlenders()).find((b) => !olderSeries(b.version, saved));
      return {
        success: false,
        output: `Nothing was opened: "${name}" was last saved in Blender ${saved}, and the Blender they have open is ${theirs}. An older Blender can lose what the newer one added, and saving makes that permanent. ` +
          (newer ? `Blender ${newer.version} is on this computer too: ask them to close this one and open that (it needs the MCP add-on; design_live_setup_check shows if it has it), or switch the room to Headless, which uses the newer one by itself.` : `The safe way is to install Blender ${saved} or newer, beside the one they have.`) +
          ` If they say to go on in ${theirs} anyway, send this again with older_blender_ok.`,
      };
    }
    await mkdir(dir, { recursive: true });
    await beforeChange(dir, 'blender');
    const isNew = !existsSync(blend);
    // Opening a file inside the add-on's own request is avoided: it is scheduled
    // for just after Blender answers, then checked.
    const check = await runPy(conn, `import bpy, os
target = ${py(blend)}
cur = bpy.data.filepath
same = bool(cur) and os.path.normcase(os.path.abspath(cur)) == os.path.normcase(os.path.abspath(target))
# The same path, but another file: an option or an earlier step took its place.
stale = same and os.path.exists(target) and bpy.app.driver_namespace.get("ava_file_time") != os.stat(target).st_mtime_ns
if same and (bpy.data.is_dirty or not stale):
    result = {"state": "already"}
elif bpy.data.is_dirty:
    result = {"state": "unsaved", "file": cur or "a new file that was never saved"}
else:
    def _ava_open():
        if os.path.exists(target):
            bpy.ops.wm.open_mainfile(filepath=target)
        else:
            bpy.ops.wm.read_homefile(use_empty=True)
            bpy.ops.wm.save_as_mainfile(filepath=target)
        ${MARK_FILE_PY}
        return None
    bpy.app.driver_namespace.pop("ava_file_time", None)
    bpy.app.timers.register(_ava_open, first_interval=0.2)
    result = {"state": "opening"}
`, context.signal);
    if (!check.ok) return { success: false, output: `Blender couldn't open "${name}": ${check.message}` };
    if (check.result?.state === 'unsaved') {
      return { success: false, output: `Nothing was opened: their Blender has unsaved work in ${String(check.result.file)}. Ask them to save it (or close it without saving, their choice), then try again. Never discard it yourself.` };
    }
    if (check.result?.state === 'opening') {
      let opened = false;
      for (let i = 0; i < 20 && !opened; i++) {
        await new Promise((r) => setTimeout(r, 500));
        const now = await runPy(conn, `import bpy, os\nresult = {"file": bpy.data.filepath, "done": "ava_file_time" in bpy.app.driver_namespace}`).catch(() => null);
        const f = String(now?.result?.file ?? '');
        opened = now?.result?.done === true && !!f && resolve(f).toLowerCase() === resolve(blend).toLowerCase();
      }
      if (!opened) return { success: false, output: `Blender didn't open "${name}" in time. Ask them to look at Blender, then try again.` };
    }
    BlenderLive.current().openModel = { slug, name, dir, blend, ...(olderOk ? { olderOk } : {}) };
    return {
      success: true,
      output: `"${name}" is open in their Blender${isNew ? ' on an empty scene (no default cube, camera or light)' : ''}. ` +
        'Work in small steps with design_live_step, talk them through each one, and design_live_save when a step is worth keeping. They can take the mouse at any time.',
    };
  }
}

/**
 * One step, as ONE undo step. Python run by the add-on leaves no mark in
 * Blender's undo history, so Ctrl+Z used to jump back past Ava's work to the
 * person's own last edit and take that too (found 16 Dec 2026). A mark before
 * keeps their work as it was; a mark after, even when the step fails, makes
 * one Ctrl+Z take back exactly this step.
 */
// Kept inside their Blender once, not sent with every step (see useLib).
export const STEP_SRC = `${KIT_PY}\n${BLENDER_HELPERS_PY}\n${BLENDER_GAME_PY}\n${BLENDER_CHECKS_PY}\n${BLENDER_ASK_PY}\n${BLENDER_ART_PY}\n`;
export const SAVE_SRC = `${BLENDER_CHECKS_PY}\n${BLENDER_FINISH_PY}\n${BLENDER_ART_PY}\n`;
const STEP_LIB = () => useLib(STEP_SRC);
const SAVE_LIB = () => useLib(SAVE_SRC);

export const stepPy = (script: string, label: string) => `def _ava_mark(message):
    try:
        with bpy.context.temp_override(window=bpy.context.window_manager.windows[0]):
            bpy.ops.ed.undo_push(message=message)
    except Exception as e:
        print("This step could not be marked for undo:", e)
_ava_src = ${py(script)}
import linecache as _lc
_lc.cache["step.py"] = (len(_ava_src), None, _ava_src.splitlines(True), "step.py")
_ava_mark("Before Ava")
_ava_was = _ava_range()
try:
    _ava_clips_was = _ava_clip_prints()
except Exception:
    _ava_clips_was = None
try:
    exec(compile(_ava_src, "step.py", "exec"), globals())
finally:
    # The clips HER steps changed, kept until design_live_save: a character's
    # are saved only once each has an agreed clip brief. Their own hand edits are not hers.
    if _ava_clips_was is not None:
        try:
            _ava_ch = _ava_clips_changed(_ava_clips_was)
            _ava_t = bpy.app.driver_namespace.setdefault("ava_clips_touched", [])
            _ava_t.extend(n for n in _ava_ch if n not in _ava_t)
            print("@@AVA_CLIPS@@" + json.dumps(_ava_ch))
            # Each clip this step changed, measured against its agreed beats (Phase 4).
            _ava_bt = (globals().get("JOB") or {}).get("beats") or {}
            if _ava_bt and _ava_ch:
                _ava_rep = []
                for _n in _ava_ch:
                    _k = _ava_clip_key(_n)
                    _o = max((b for b in _ava_bt if _ava_clip_key(b) and _k.startswith(_ava_clip_key(b))), key=lambda b: len(_ava_clip_key(b)), default=None)
                    if _o is None:
                        continue
                    try:
                        _g = _avk_beats(_n, _ava_bt[_o])
                        _ava_rep.append({"clip": _n, "brief": _o, "ok": _g["ok"], "measured": _g.get("measured", 0), "missed": _g.get("missed", 0), "lines": _g["lines"]})
                    except Exception as _e:
                        _ava_rep.append({"clip": _n, "brief": _o, "ok": False, "measured": 0, "missed": 0, "lines": ["could not be measured: %s" % _e]})
                print("@@AVA_BEATS@@" + json.dumps(_ava_rep))
        except Exception:
            pass
    if KIT_LOGOS_USED:
        _used = bpy.app.driver_namespace.setdefault("ava_kit_logos", [])
        _used.extend(x for x in KIT_LOGOS_USED if x not in _used)
    try:
        _ava_keep_clips()      # or their own Ctrl+S drops a clip no part is set to
        _ava_fit_timeline(_ava_was)
    except Exception:
        pass
    _ava_mark(${py(`Ava: ${label}`)})
_ava_asked = list(globals().get("_AVA_LOOKS", []))
try:
    _ava_asked += _ava_unseen(os.path.join(ASSET_DIR, ".look"), _ava_asked)   # a clip she has not seen move
except Exception:
    pass
bpy.app.driver_namespace["ava_looks"] = _ava_asked
`;

/** A step that asks for a picture, or that may have touched a clip. */
const WANTS_PICTURES = /\bava_(show|proof|rename_bone|clip)|keyframe|action|animat|fcurve|\bnla/i;

// ── design_live_step ─────────────────────────────────────────────────────────

export class DesignLiveStepTool implements Tool {
  readonly name = 'design_live_step';
  readonly description = 'Run one small step of Blender Python in their open Blender, then see the viewport.';
  readonly riskLevel: ToolRiskLevel = 'dangerous';
  readonly requiresConfirmation = true;
  readonly schema = schema(this.name,
    'Run ONE small step of your Blender Python (bpy) in THEIR open Blender, on the model opened with design_live_open_model, then get a picture of the 3D viewport so you SEE the result. ' +
    'They watch it happen and may have changed things by hand since your last step — read the scene first when unsure (blender_live_get_objects_summary). ' +
    'ASSET_DIR (the model\'s folder), KIT (the brand kit) and the helpers ava_unwrap(), ava_bake(), ava_bake_from(), ava_pivot(), ava_collision(), ava_lods(), ava_clean(), ava_bring_in(), ava_show(), ava_bone(), ava_clip(), ava_show_motion(), ava_rename_bone(), ava_proof(), and for characters ava_skeleton(), ava_rig_character(), ava_use_rigged(), ava_show_joints(), ava_move_joint(), ava_skin(), ava_check_bend(), ava_move(), ava_walk(), ava_run(), ava_idle(), ava_jump(), ava_fall(), ava_swing(), ava_hit(), ava_bring_clip(), ava_gesture(), ava_gestures(), ava_hands(), ava_hold() and ava_check_move(), are predefined, exactly as in Headless. ava_show("Lid", angle="front", wireframe=False, alone=False, zoom=1) brings back a close-up of a part or any angle, and ava_proof() the model beside the exported file, without moving their view. ' +
    `${CLIPS_SHORT} ${CHARACTERS_SHORT} ${MOVES_SHORT} ${GESTURES_SHORT} ${HOLD_SHORT} ${CHECK_MOVE_SHORT} ` +
    'Bake here when the look is right; Blender is busy while it bakes, so tell them first. Write files only inside ASSET_DIR. Don\'t save, open or reset files yourself — design_live_save does that. ' +
    'To return values, set `result` to a JSON-serialisable dict. Units are metres, Z is up.',
    {
      script: { type: 'string', description: 'The Blender Python for this one step.' },
      description: { type: 'string', description: 'What this step does, in a few words (shown to them and kept with the script).' },
    }, ['script']);

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const script = String(args.script ?? '');
    if (!script.trim()) return { success: false, output: 'Missing `script`.' };
    const model = liveModelNow();
    if (!model) return { success: false, output: 'No model is open Live. Open one with design_live_open_model first.' };
    const refused = checkBlenderScript(script);
    if (refused) return { success: false, output: refused };
    const conn = await readyConnection();
    if (!('call' in conn)) return conn;
    return onStudioBar(context, model, () => this.step(script, args, model, conn, context));
  }

  private async step(script: string, args: Record<string, unknown>, model: LiveModel, conn: McpConnection, context: ToolExecutionContext): Promise<ToolResult> {
    // Keep every step's script beside the model, as Headless does.
    const scriptsDir = join(model.dir, 'scripts');
    await mkdir(scriptsDir, { recursive: true });
    await writeFile(join(scriptsDir, `${new Date().toISOString().replace(/[:.]/g, '-')}-live.py`), script, 'utf-8');

    // The same helpers and brand kit as Headless: KIT, ava_unwrap(), ava_bake().
    const kit = await kitForScripts((context.sharedState?.designProject as (() => string | null | undefined) | undefined)?.()).catch(() => null);
    const gate = await clipGate(model.slug);
    const prelude = `import bpy, os, json, math
ASSET_DIR = ${py(model.dir)}
SKELETONS_DIR = ${py(skeletonsDir())}
JOB = json.loads(${py(JSON.stringify({ kit: kit ?? null, beats: gate?.beats ?? {} }))})
${STEP_LIB()}
if os.path.normcase(os.path.abspath(bpy.data.filepath or "")) != os.path.normcase(os.path.abspath(${py(model.blend)})):
    raise RuntimeError("The file open in Blender isn't the model any more (they may have opened another). Open it again with design_live_open_model.")
`;
    const label = (typeof args.description === 'string' && args.description.trim().slice(0, 60)) || 'step';
    const run = await runPy(conn, `${prelude}\n${stepPy(script, label)}`, context.signal);
    const picture = await liveLook(conn, model.dir);
    const image = picture ? { data: picture, mimeType: 'image/png' } : undefined;
    const asked = run.ok && WANTS_PICTURES.test(script) ? await this.lookCloser(conn, model.dir, context.signal) : { images: [], lines: [] };
    const clipsLine = /^@@AVA_CLIPS@@(.*)$/m.exec(run.stdout ?? '');
    const changedClips: string[] = (() => { try { return clipsLine ? JSON.parse(clipsLine[1]) as string[] : []; } catch { return []; } })();
    const beatsLine = /^@@AVA_BEATS@@(.*)$/m.exec(run.stdout ?? '');
    const measured = (() => { try { return beatsLine ? beatsReport(JSON.parse(beatsLine[1])) : ''; } catch { return ''; } })();
    const stdout = (run.stdout ?? '').replace(/^@@AVA_CLIPS@@.*$\n?/m, '').replace(/^@@AVA_BEATS@@.*$\n?/m, '').trim();
    const unbriefed = gate ? unbriefedClips(changedClips, gate.agreed) : [];
    const gateLine = unbriefed.length
      ? `\n\nNOT SAVEABLE YET: this step changed ${unbriefed.map((n) => `"${n}"`).join(', ')}, and design_live_save will refuse until ${unbriefed.length === 1 ? 'it has' : 'each has'} an agreed clip brief. ${await clipGateRefusal(model.slug, unbriefed)}`
      : '';
    const said = [stdout && `What the script printed:\n${stdout.slice(-4000)}`].filter(Boolean).join('\n');
    if (!run.ok) {
      return {
        success: false,
        output: `The step stopped with an error in their Blender — anything it did before the error is still in the scene (one Ctrl+Z in Blender undoes this step and nothing of theirs). Nothing was saved.\n\n${run.message.slice(-4000)}${oldAnimationCode(run.message) ? `\n\n${oldAnimationCode(run.message)}` : ''}${said ? `\n\n${said}` : ''}${gateLine}`,
        metadata: image ? { base64_image: image.data, mime_type: image.mimeType } : undefined,
      };
    }
    const result = run.result && Object.keys(run.result).length ? `\nresult: ${JSON.stringify(run.result).slice(0, 4000)}` : '';
    return {
      success: true,
      output: `Step done in their Blender${typeof args.description === 'string' ? ` (${args.description})` : ''}.${result}${said ? `\n${said}` : ''}\n${asked.lines.map((l) => `${l}\n`).join('')}` +
        (image ? 'Here is the 3D view now — check it against the brief before you say anything about it.' : 'No picture could be taken of the 3D view (is a 3D viewport open?). Read the scene with blender_live_get_objects_summary instead.') + gateLine + (measured ? `\n\n${measured}` : ''),
      metadata: pictureMetadata([...(image ? [image.data] : []), ...asked.images]),
    };
  }

  /**
   * What she asked to see with ava_show() and ava_proof(). Taken from a copy, in
   * a Blender of our own: their scene, camera and lights stay as they are.
   */
  private async lookCloser(conn: McpConnection, dir: string, signal?: AbortSignal): Promise<{ images: string[]; lines: string[] }> {
    const copy = join(dir, '.live', 'look.blend');
    const got = await runPy(conn, `import bpy, os
asked = bpy.app.driver_namespace.pop("ava_looks", [])
copy = ${py(copy)}
if asked:
    os.makedirs(os.path.dirname(copy), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=copy, copy=True)
result = {"asked": asked, "exe": bpy.app.binary_path}`, signal).catch(() => null);
    const asked = Array.isArray(got?.result?.asked) ? got.result.asked as unknown[] : [];
    if (!asked.length) return { images: [], lines: got?.ok === false ? [`The pictures you asked for could not be taken: ${got.message.slice(-400)}`] : [] };
    const taken = await takeLooks({ exe: String(got!.result!.exe), blend: copy, assetDir: dir, asked, sheet: false }, signal);
    await rm(copy, { force: true }).catch(() => {});
    if (!taken) return { images: [], lines: ['The pictures you asked for could not be taken. Say so rather than describing them.'] };
    const seen = await lookPictures(dir, taken.looks, false);
    return { images: seen.images, lines: [
      ...modelCheckLines({ motion: taken.motion, checks: taken.checks }),
      ...(taken.looks.length ? [`After the 3D view, in order: ${taken.looks.map((l) => l.label).join('; ')}.`] : []),
      ...taken.warnings,
    ] };
  }
}

// ── design_live_save ─────────────────────────────────────────────────────────

export class DesignLiveSaveTool implements Tool {
  readonly name = 'design_live_save';
  readonly description = 'Save the Live model: its .blend, a .glb (and .fbx if asked), a preview, a history step and the Library entry.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;
  readonly schema = schema(this.name,
    'Save the model open Live in their Blender — the .blend, a .glb for the Library viewer (and an .fbx if asked), a preview picture — and keep it as a history step they can go back to. ' +
    'Do this when a step is worth keeping, and always before stopping. Their own changes in Blender are saved with it.',
    {
      description: { type: 'string', description: 'What this saved step is, in a few words.' },
      fbx: { type: 'boolean', description: 'Also export an .fbx — for characters, and for moving models going to Unity. Props go to Unreal as a .glb, moving ones too: the file in unreal/ has the mesh and every clip (tested on Unreal 5.9 and 5.8: cleaner import, proper materials).' },
    }, []);

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const model = liveModelNow();
    if (!model) return { success: false, output: 'No model is open Live.' };
    const conn = await readyConnection();
    if (!('call' in conn)) return conn;
    return onStudioBar(context, model, () => this.save(args, model, conn, context));
  }

  private async save(args: Record<string, unknown>, model: LiveModel, conn: McpConnection, context: ToolExecutionContext): Promise<ToolResult> {
    const live = BlenderLive.current();
    const fbx = join(model.dir, `${model.slug}.fbx`);
    const brief = await readModelBrief(model.slug);
    // The same export and checks as Headless, from the same Python. The .blend is
    // saved last, so their Blender doesn't show unsaved changes afterwards.
    const gate = await clipGate(model.slug);
    const saved = await runPy(conn, `import bpy, os, json, re
target = ${py(model.blend)}
if os.path.normcase(os.path.abspath(bpy.data.filepath or "")) != os.path.normcase(os.path.abspath(target)):
    raise RuntimeError("The file open in Blender isn't the model any more. Open it again with design_live_open_model.")
if bpy.data.version[:2] > bpy.app.version[:2] and not ${model.olderOk ? 'True' : 'False'}:
    raise RuntimeError("This step was saved in Blender %d.%d, and this is %d.%d: saving here could lose what the newer one added, for good. Nothing was saved. Tell them. If they say to go on, open it again with design_live_open_model and older_blender_ok." % (*bpy.data.version[:2], *bpy.app.version[:2]))
_ava_touched = list(bpy.app.driver_namespace.get("ava_clips_touched", []))
_ava_gate = ${gate ? py(JSON.stringify(gate.agreed)) : 'None'}
if _ava_gate is not None:
    _ava_ok = [k for k in (re.sub(r'[^a-z0-9]+', '', n.lower()) for n in json.loads(_ava_gate)) if k]
    _ava_bad = [n for n in _ava_touched if not any(re.sub(r'[^a-z0-9]+', '', n.lower()).startswith(k) for k in _ava_ok)]
    if _ava_bad:
        raise RuntimeError("AVA_CLIP_GATE:" + json.dumps(_ava_bad))
${SAVE_LIB()}
_ava_own_files(${py(model.dir)}, ${py(modelsDir())})
result = ava_finish(${py(model.dir)}, ${py(model.slug)}, ${args.fbx === true || existsSync(fbx) ? 'True' : 'False'}, ${JSON.stringify(modelTargets(brief?.target))})
_ava_keep_clips()
try:
    _ava_fit_timeline(_ava_range())
except Exception:
    pass
bpy.ops.wm.save_mainfile()
${MARK_FILE_PY}
result["version"] = bpy.app.version_string
result["exe"] = bpy.app.binary_path
result["kit_logos"] = bpy.app.driver_namespace.pop("ava_kit_logos", [])
result["clips_touched"] = _ava_touched
bpy.app.driver_namespace["ava_clips_touched"] = []
`, context.signal);
    if (!saved.ok) {
      const gated = /AVA_CLIP_GATE:(\[.*?\])/.exec(saved.message);
      if (gated) {
        let names: string[] = [];
        try { names = JSON.parse(gated[1]) as string[]; } catch { /* named below anyway */ }
        return { success: false, output: `Nothing was saved. Your steps changed ${names.map((n) => `"${n}"`).join(', ')}. ${await clipGateRefusal(model.slug, names)} Then save again: the scene in their Blender is as your steps left it.` };
      }
      return { success: false, output: `Saving didn't finish: ${saved.message.slice(-3000)}` };
    }
    await markClipsMade(model.slug, Array.isArray(saved.result?.clips_touched) ? (saved.result!.clips_touched as unknown[]).map(String) : []).catch(() => {});
    // The preview and the sheet, exactly as Headless takes them, in a Blender of
    // our own from the file just saved. If that can't run: Blender's own
    // thumbnail render (the add-on writes it in its temp folder and reports the
    // path), then the 3D view as it is.
    const previewPath = join(model.dir, 'preview.png');
    const nums = (k: string) => (Array.isArray(saved.result?.[k]) ? (saved.result[k] as unknown[]).map(Number) : undefined);
    const center = nums('center'), sizeM = nums('size_m');
    const taken = saved.result?.exe && center && sizeM
      ? await takeLooks({
          exe: String(saved.result.exe), blend: model.blend, assetDir: model.dir, glb: join(model.dir, `${model.slug}.glb`),
          asked: [], sheet: true, preview: { path: previewPath, center, sizeM },
        }, context.signal)
      : null;
    const looks: Look[] = taken?.looks ?? [];
    let fresh = true;
    const thumb = taken?.preview ? null : await conn.call('render_thumbnail_to_path', { output_path: previewPath }, { timeoutMs: 120_000 }).catch(() => null);
    if (!taken?.preview && !(thumb && !thumb.isError && (await copyReported(thumb.text, previewPath)))) {
      const view = await liveLook(conn, model.dir);
      if (view) await writeFile(previewPath, Buffer.from(view, 'base64')); else fresh = false;
    }

    const list = (k: string) => (Array.isArray(saved.result?.[k]) ? (saved.result[k] as unknown[]).map(String) : []);
    const files = [`${model.slug}.blend`, ...new Set([...list('files'), ...(taken?.files ?? [])]), ...(fresh ? ['preview.png'] : [])]
      .filter((f) => existsSync(join(model.dir, f)));
    const version = String(saved.result?.version ?? live.lastStatus.blenderVersion ?? '?');
    const description = typeof args.description === 'string' ? args.description : undefined;
    let libraryProblem: string | null = null;
    await upsertLibraryEntry({
      slug: model.slug, name: model.name, description, files, blenderVersion: version,
      triangles: Number(saved.result?.triangles) || undefined, sizeM: saved.result?.size_m as number[] | undefined,
    }).catch((err) => { libraryProblem = err instanceof Error ? err.message : String(err); });
    const step = await recordModelStep(model.slug, description ?? '', { freshPreview: fresh }).catch(() => null);
    await fileLinkedWork('blender', model.slug).catch(() => {});
    const who = avaContext(context);
    await appendMaking(model.dir, {
      event: 'step', by: 'ava', ai: who.ai, ask: who.ask, tool: 'blender', app: `Blender ${version} (Live)`,
      description: description ?? null, live: true, historyStep: step?.number ?? null, files,
      fonts: await fontLicences(list('fonts')), imagesUsed: list('images_used'), kitLogos: list('kit_logos'),
      sources: await sourcesNow(model.dir, 'blender'),
    }).catch(() => {});

    const seen = await lookPictures(model.dir, looks, fresh);
    const warnings = [...list('warnings'), ...(taken?.warnings ?? [])];
    const checks = modelCheckLines({
      triangles: Number(saved.result?.triangles) || 0, checks: [...list('checks'), ...(taken?.checks ?? [])], motion: taken?.motion,
      parts: Array.isArray(saved.result?.parts) ? saved.result.parts as Array<[string, number]> : [],
    }, brief?.budget);
    const sized = measuresReport(brief, {
      triangles: Number(saved.result?.triangles) || 0, sizeM: saved.result?.size_m as number[] | undefined,
      heightM: typeof saved.result?.height_m === 'number' ? saved.result.height_m as number : undefined,
    });
    if (sized) checks.push(sized);
    return {
      success: true,
      output: `Saved "${model.name}"${step ? ` as step ${step.number}` : ''}: ${files.join(', ')}. ` +
        `${saved.result?.triangles ?? 0} triangles, size ${(saved.result?.size_m as number[] | undefined)?.join(' × ') ?? '?'} m (X × Y × Z). ${libraryProblem ? `Its Library card could not be updated: ${libraryProblem} Tell them.` : 'It\'s in the Library.'}` +
        (warnings.length ? `\nWarnings: ${warnings.join(' ')}` : '') +
        (list('engines').length ? `\n${list('engines').join('\n')}` : '') +
        (checks.length ? `\n${checks.join('\n')}` : '') +
        (seen.said ? `\n${seen.said} LOOK at every side and say plainly what is off.` : '\nNo new picture could be taken this time: say so rather than describing it.'),
      metadata: pictureMetadata(seen.images),
    };
  }
}

// ── design_live_look ─────────────────────────────────────────────────────────

export class DesignLiveLookTool implements Tool {
  readonly name = 'design_live_look';
  readonly description = 'See the 3D view of their open Blender right now.';
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;
  readonly schema = schema(this.name,
    'Get a picture of the 3D view in THEIR open Blender, as they see it — after they change something by hand, or before you decide the next step.',
    {}, []);

  async execute(): Promise<ToolResult> {
    const conn = await readyConnection();
    if (!('call' in conn)) return conn;
    const dir = liveModelNow()?.dir ?? join(modelsDir(), '.live');
    const picture = await liveLook(conn, dir);
    if (!picture) return { success: false, output: 'No picture could be taken of the 3D view (is a 3D viewport open in Blender?).' };
    return { success: true, output: 'Here is their 3D view now.', metadata: { base64_image: picture, mime_type: 'image/png' } };
  }
}

// ── Blender's own tools, as Ava's ────────────────────────────────────────────

/**
 * Blender's server tools for Live, minus: the background "_for_cli" ones
 * (that's Headless), raw code-running (design_live_step), and the image
 * screenshots and render-to-path tools (black / written to the add-on's temp
 * folder on his machine — design_live_look and design_live_save cover them).
 */
export function blenderLiveServerTools(conn: McpConnection): Tool[] {
  const keep = conn.tools().map((t) => t.name).filter((n) =>
    !n.endsWith('_for_cli') && n !== 'execute_blender_code' && !n.startsWith('render_') && !/^get_screenshot_.*_as_image$/.test(n));
  return mcpToolsForAva(conn, {
    only: keep,
    // Moving the view or switching a tab changes nothing in their work.
    risk: (t) => (t.name.startsWith('jump_to_') ? 'safe' : undefined),
  });
}

/** Ava's Live tool names, and Blender's (for taking them away again). */
export const isBlenderLiveTool = (name: string) => name.startsWith('design_live_') || name.startsWith('blender_live_');

/**
 * Put Ava's Live tools in a registry, or take them away: call on start and on
 * every BlenderLive change. Live tools exist only while Blender is ready.
 */
export function syncBlenderLiveTools(registry: { register(t: Tool): void; unregisterWhere(m: (n: string) => boolean): number }): number {
  registry.unregisterWhere(isBlenderLiveTool);
  if (BlenderLive.current().lastStatus.state !== 'ready') return 0;
  const tools = blenderLiveTools();
  for (const t of tools) registry.register(t);
  return tools.length;
}

/** Ava's own MCP tools (Blender's come from the server once connected). */
export function blenderLiveOwnTools(): Tool[] {
  return [new DesignLiveOpenModelTool(), new DesignLiveStepTool(), new DesignLiveLookTool(), new DesignLiveSaveTool()];
}

/** Everything Ava gets while Live is connected. */
export function blenderLiveTools(): Tool[] {
  const conn = BlenderLive.current().connection;
  if (!conn) return [];
  return [...blenderLiveOwnTools(), ...blenderLiveServerTools(conn)];
}
