/**
 * Skeletons for characters, from their OWN computer (Blender animation plan,
 * Phase 3, 17 Dec 2026). His call: the skeleton always comes from a real file
 * of theirs, never from us. Ava ships only facts (skeleton-facts.ts); the
 * shapes and places come from:
 *   - their own Unreal: the mannequin exported once, by their own Unreal, from
 *     the content that came with it, through a throwaway project in the temp
 *     folder (nothing of theirs is opened or changed), and kept;
 *   - their own game: a skeleton file of theirs, copied in.
 * Kept in the skeletons folder beside their work, with a note of where each
 * came from. ava_rig_character() reads them from there.
 *
 * Which Unreal has what, read from the installs on his machine (17 Dec 2026):
 * 5.9's AnimGenOffline plugin has Unreal 5's Manny and Quinn, the Unreal 4
 * Mannequin and the UEFN Mannequin. 5.8 has Unreal 5's Manny only (MoverTests,
 * MoverExamples).
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import type { Tool, ToolExecutionContext, ToolResult, ToolRiskLevel } from '../types.js';
import type { FunctionSchema } from '../../providers/types.js';
import { unrealInstallDirs } from '../../mcp/unreal-local.js';
import { clipsDir, skeletonsDir } from './paths.js';

type Kind = 'ue5' | 'ue4' | 'uefn';
interface Source { plugin: string; asset: string; file: string; kind: Kind; body?: 'manny' | 'quinn' }

/** Where each mannequin is, best first. Content paths are the plugin's own. */
const SOURCES: Source[] = [
  { kind: 'ue5', body: 'manny', plugin: 'AnimGenOffline', asset: 'Characters/UE5_Mannequins/Meshes/SKM_Manny', file: 'UE5_Manny' },
  { kind: 'ue5', body: 'manny', plugin: 'MoverTests', asset: 'Characters/Mannequins/Meshes/SKM_Manny', file: 'UE5_Manny' },
  { kind: 'ue5', body: 'manny', plugin: 'MoverExamples', asset: 'Characters/Mannequins/Meshes/SKM_Manny_Simple', file: 'UE5_Manny' },
  { kind: 'ue5', body: 'quinn', plugin: 'AnimGenOffline', asset: 'Characters/UE5_Mannequins/Meshes/SKM_Quinn', file: 'UE5_Quinn' },
  { kind: 'ue4', plugin: 'AnimGenOffline', asset: 'Characters/UE4_Mannequin/Meshes/SKM_UE4_Mannequin', file: 'UE4_Mannequin' },
  { kind: 'uefn', plugin: 'AnimGenOffline', asset: 'Characters/UEFN_Mannequin/Meshes/SKM_UEFN_Mannequin', file: 'UEFN_Mannequin' },
];
const KIND_WORDS: Record<Kind, string> = { ue5: "Unreal 5's mannequin", ue4: 'the Unreal 4 Mannequin', uefn: 'the UEFN Mannequin' };
const FILE_TYPES = ['.fbx', '.glb', '.gltf'];

/** A plugin's folder inside an engine, found by its .uplugin (a few levels down). */
async function pluginDir(engine: string, name: string): Promise<string | null> {
  const want = `${name.toLowerCase()}.uplugin`;
  let level = [join(engine, 'Engine', 'Plugins')];
  for (let depth = 0; depth < 4 && level.length; depth++) {
    const next: string[] = [];
    for (const dir of level) {
      let items;
      try { items = await readdir(dir, { withFileTypes: true }); } catch { continue; }
      if (items.some((i) => i.isFile() && i.name.toLowerCase() === want)) return dir;
      for (const i of items) if (i.isDirectory() && !/^(Binaries|Intermediate|Source|Resources|Content|Config|Shaders)$/i.test(i.name)) next.push(join(dir, i.name));
    }
    level = next;
  }
  return null;
}

/** The Unreal installs that have this mannequin: [{ version, dir, source }], newest first. */
export async function unrealsWith(kind: Kind, body: 'manny' | 'quinn' = 'manny') {
  const out: Array<{ version: string; dir: string; source: Source }> = [];
  for (const install of unrealInstallDirs()) {
    for (const s of SOURCES.filter((x) => x.kind === kind && (kind !== 'ue5' || x.body === body))) {
      const p = await pluginDir(install.dir, s.plugin);
      if (p && existsSync(join(p, 'Content', `${s.asset}.uasset`))) { out.push({ ...install, source: s }); break; }
    }
  }
  return out;
}

function editorExe(engine: string): string {
  if (process.platform === 'win32') return join(engine, 'Engine', 'Binaries', 'Win64', 'UnrealEditor.exe');
  if (process.platform === 'darwin') return join(engine, 'Engine', 'Binaries', 'Mac', 'UnrealEditor.app', 'Contents', 'MacOS', 'UnrealEditor');
  return join(engine, 'Engine', 'Binaries', 'Linux', 'UnrealEditor');
}

/** Run their Unreal on a throwaway project until it quits; stopped on time or on request. */
function runEditor(exe: string, args: string[], timeoutMs: number, signal?: AbortSignal): Promise<'done' | 'timeout' | 'stopped'> {
  return new Promise((done) => {
    const child = spawn(exe, args, { windowsHide: true, stdio: 'ignore' });
    let end: 'done' | 'timeout' | 'stopped' = 'done';
    const stop = (why: 'timeout' | 'stopped') => {
      end = why;
      // Only the editor this tool started, and what it started.
      if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      else child.kill('SIGKILL');
    };
    const timer = setTimeout(() => stop('timeout'), timeoutMs);
    const onAbort = () => stop('stopped');
    signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', () => { clearTimeout(timer); done('done'); });
    child.on('exit', () => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); done(end); });
  });
}

const py = (s: string) => JSON.stringify(s);

/** Export one mannequin from their Unreal into the skeletons folder. */
export async function exportFromUnreal(engine: { version: string; dir: string; source: Source }, dest: string, signal?: AbortSignal, timeoutMs = 20 * 60_000) {
  const work = join(tmpdir(), `ava-unreal-skeleton-${randomUUID()}`);
  await mkdir(work, { recursive: true });
  try {
    const project = join(work, 'AvaSkeleton.uproject');
    await writeFile(project, JSON.stringify({
      FileVersion: 3, EngineAssociation: engine.version,
      Plugins: [{ Name: 'PythonScriptPlugin', Enabled: true }, { Name: 'EditorScriptingUtilities', Enabled: true }, { Name: engine.source.plugin, Enabled: true }],
    }), 'utf-8');
    const result = join(work, 'result.json');
    // Unreal runs a project's Content/Python/init_unreal.py by itself at start, so
    // no path goes on the command line (quoted there, it reached Unreal empty).
    // It waits a few editor ticks, so everything is loaded, then exports and quits.
    await mkdir(join(work, 'Content', 'Python'), { recursive: true });
    const script = join(work, 'Content', 'Python', 'init_unreal.py');
    await writeFile(script, `import unreal, os, json
_ticks = [0]
def _export(dt):
    _ticks[0] += 1
    if _ticks[0] < 10:
        return
    unreal.unregister_slate_post_tick_callback(_handle)
    _run()
    unreal.SystemLibrary.quit_editor()
def _run():
  out = {'ok': False}
  try:
    a = unreal.EditorAssetLibrary.load_asset(${py(`/${engine.source.plugin}/${engine.source.asset}`)})
    if a is None:
        out['error'] = 'not found in this Unreal'
    else:
        t = unreal.AssetExportTask(); t.object = a; t.filename = ${py(dest)}; t.automated = True; t.prompt = False; t.replace_identical = True
        o = unreal.FbxExportOption(); o.collision = False; o.level_of_detail = False; o.export_morph_targets = False; t.options = o
        ok = unreal.Exporter.run_asset_export_task(t)
        out = {'ok': bool(ok) and os.path.exists(${py(dest)})}
  except Exception as e:
    out = {'ok': False, 'error': str(e)}
  with open(${py(result)}, 'w') as f:
    json.dump(out, f)
_handle = unreal.register_slate_post_tick_callback(_export)
`, 'utf-8');
    const end = await runEditor(editorExe(engine.dir), [project, '-nullrhi', '-unattended', '-nosplash', '-nop4', '-nosound'], timeoutMs, signal);
    if (end !== 'done') return { ok: false, error: end === 'timeout' ? `Unreal ${engine.version} did not finish in ${Math.round(timeoutMs / 60_000)} minutes` : 'stopped' };
    try {
      return JSON.parse(await readFile(result, 'utf-8')) as { ok: boolean; error?: string };
    } catch {
      return { ok: false, error: `Unreal ${engine.version} closed without exporting` };
    }
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

/** The clips waiting in their clips folder: file names. */
export async function clipsHere(): Promise<string[]> {
  try { return (await readdir(clipsDir())).filter((x) => FILE_TYPES.includes(extname(x).toLowerCase())).sort(); } catch { return []; }
}

/** The skeletons they have: [{ file, kind, from }]. */
export async function skeletonsHere(): Promise<Array<{ file: string; kind?: string; from?: string }>> {
  const dir = skeletonsDir();
  let names: string[] = [];
  try { names = await readdir(dir); } catch { return []; }
  const out = [];
  for (const n of names.filter((x) => FILE_TYPES.includes(extname(x).toLowerCase()))) {
    let note: { kind?: string; from?: string } = {};
    try { note = JSON.parse(await readFile(join(dir, n.replace(/\.[^.]+$/, '.json')), 'utf-8')) as typeof note; } catch { /* no note */ }
    out.push({ file: n, ...note });
  }
  return out;
}

export class DesignGetSkeletonTool implements Tool {
  readonly name = 'design_get_skeleton';
  readonly description = 'Bring a game skeleton into their skeletons folder, for characters: from their own Unreal, or a file from their own game. Also brings in an animation file made elsewhere (clip=).';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;
  readonly schema: FunctionSchema = {
    name: this.name,
    description:
      'Bring a real game skeleton into their skeletons folder, so ava_rig_character() can fit it to a character, or ava_use_rigged() can use the mannequin itself to animate on. Skeletons always come from their own computer, never from Ava. ' +
      'skeleton="ue5" (Manny, or body="quinn"), "ue4" or "uefn": their own Unreal exports that mannequin once (a few minutes, in a throwaway project; their projects are not touched) and it is kept. ' +
      'file="...": a skeleton file from their own game (.fbx, .glb, .gltf, with its body skinned to it), copied in. ' +
      'clip="...": an ANIMATION made elsewhere (Kimodo or any clip exported from their Unreal as .fbx, motion capture, another program), copied into their clips folder; then ava_bring_clip("<its name>") puts it on the character in a build step. ' +
      'With none of these, lists the skeletons and clips they have. Ask before fetching a mannequin: it runs their Unreal for a few minutes.',
    parameters: {
      type: 'object',
      properties: {
        skeleton: { type: 'string', enum: ['ue5', 'ue4', 'uefn'], description: 'Which Unreal mannequin to export from their own Unreal.' },
        body: { type: 'string', enum: ['manny', 'quinn'], description: "For ue5: Manny (default) or Quinn. Same skeleton; only the body used for fitting differs." },
        file: { type: 'string', description: 'A skeleton file of their own game to copy in: the full path they gave.' },
        clip: { type: 'string', description: 'An animation file made elsewhere to copy into their clips folder (.fbx, .glb, .gltf): the full path they gave, or one Unreal exported.' },
        again: { type: 'boolean', description: 'Fetch it again even though they have it.' },
      },
      required: [],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const dir = skeletonsDir();
    const have = await skeletonsHere();
    const list = () => have.length ? have.map((s) => `${s.file}${s.from ? ` (from ${s.from})` : ''}`).join('; ') : 'none yet';
    if (typeof args.clip === 'string' && args.clip.trim()) {
      const src = resolve(args.clip.trim());
      const ext = extname(src).toLowerCase();
      if (!FILE_TYPES.includes(ext)) return { success: false, output: `A clip file is .fbx, .glb or .gltf; ${basename(src)} is not.` };
      if (!existsSync(src)) return { success: false, output: `There is no file at ${src}.` };
      const into = clipsDir();
      await mkdir(into, { recursive: true });
      const name = basename(src).replace(/[^\w.-]+/g, '_');
      if (resolve(join(into, name)) !== src) await copyFile(src, join(into, name));
      const stem = name.replace(/\.[^.]+$/, '');
      return { success: true, output: `${basename(src)} is in their clips folder as ${name}. In a build step on a character with controls, ava_bring_clip("${stem}", name="...") puts it on.` };
    }
    if (typeof args.file === 'string' && args.file.trim()) {
      const src = resolve(args.file.trim());
      const ext = extname(src).toLowerCase();
      if (!FILE_TYPES.includes(ext)) return { success: false, output: `A skeleton file is .fbx, .glb or .gltf; ${basename(src)} is not.` };
      if (!existsSync(src)) return { success: false, output: `There is no file at ${src}.` };
      await mkdir(dir, { recursive: true });
      const name = basename(src).replace(/[^\w.-]+/g, '_');
      await copyFile(src, join(dir, name));
      await writeFile(join(dir, name.replace(/\.[^.]+$/, '.json')), JSON.stringify({ from: `their file ${src}`, made: new Date().toISOString() }, null, 2), 'utf-8');
      return { success: true, output: `Copied ${basename(src)} into their skeletons folder as ${name}. In a build step, ava_skeleton("${name.replace(/\.[^.]+$/, '')}") says what it is, and ava_rig_character(skeleton="${name.replace(/\.[^.]+$/, '')}") fits it.` };
    }
    const kind = args.skeleton as Kind | undefined;
    if (!kind) {
      const clips = await clipsHere();
      return { success: true, output: `Skeletons they have: ${list()}. Folder: ${dir}. Clips waiting to be brought onto a character: ${clips.join(', ') || 'none'} (folder: ${clipsDir()}).` };
    }
    if (!['ue5', 'ue4', 'uefn'].includes(kind)) return { success: false, output: 'skeleton is "ue5", "ue4" or "uefn".' };
    const body = args.body === 'quinn' ? 'quinn' : 'manny';
    const unreals = await unrealsWith(kind, body);
    const file = unreals[0]?.source.file ?? SOURCES.find((s) => s.kind === kind && (kind !== 'ue5' || s.body === body))!.file;
    const dest = join(dir, `${file}.fbx`);
    if (existsSync(dest) && args.again !== true) {
      return { success: true, output: `They have it already: ${file}.fbx. ava_rig_character(skeleton="${kind}") uses it. again=true fetches it again.` };
    }
    if (!unreals.length) {
      const all = unrealInstallDirs().map((u) => u.version);
      return {
        success: false,
        output: `None of their Unreal installs (${all.join(', ') || 'none found'}) has ${KIND_WORDS[kind]}${kind === 'ue5' && body === 'quinn' ? ' as Quinn' : ''} in its own content` +
          (kind !== 'ue5' || body === 'quinn' ? ' (Unreal 5.9 has it, in its AnimGenOffline plugin)' : '') +
          '. They can export it from any project that has it (right-click the skeletal mesh, Asset Actions, Export, FBX) and give you the file for file=.',
      };
    }
    await mkdir(dir, { recursive: true });
    const got = await exportFromUnreal(unreals[0], dest, context.signal);
    if (!got.ok) return { success: false, output: `Their Unreal ${unreals[0].version} could not export it: ${got.error ?? 'no reason given'}.` };
    const asset = basename(unreals[0].source.asset);
    await writeFile(join(dir, `${file}.json`), JSON.stringify({ kind, from: `their Unreal ${unreals[0].version}, ${asset}`, made: new Date().toISOString() }, null, 2), 'utf-8');
    return { success: true, output: `Exported ${KIND_WORDS[kind]} (${asset}) from their own Unreal ${unreals[0].version} into their skeletons folder as ${file}.fbx, kept for next time. ava_rig_character(skeleton="${kind}") fits it to a character.` };
  }
}
