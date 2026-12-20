/**
 * What a run tells Ava about the model: its pictures and its checks, worded the
 * same for Headless and MCP (Blender room upgrade, Phase 2, 16 Dec 2026).
 */

import { randomUUID } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BLENDER_FINISH_PY } from './finish-py.js';
import { BLENDER_ART_PY } from './art-py.js';
import { BLENDER_ASK_PY, BLENDER_LOOK_PY } from './look-py.js';
import { runBlender } from './run-blender.js';
import { knowledgeHints } from '../blender-knowledge.js';

/** Where a model's latest pictures are kept, beside it. Replaced every run. */
export const LOOK_DIR = '.look';

export interface Look { file: string; label: string }

/** Triangles part by part beside the agreed budget, then anything the checks found. */
export function modelCheckLines(r: { triangles?: number; parts?: Array<[string, number]>; checks?: string[]; motion?: string[] }, budget?: string): string[] {
  const lines: string[] = [];
  const parts = r.parts ?? [];
  if (parts.length > 1) {
    lines.push(`Triangles by part: ${parts.slice(0, 10).map(([name, n]) => `${name} ${n}`).join(', ')}${parts.length > 10 ? `, and ${parts.length - 10} smaller ones` : ''}.`);
  }
  if (budget?.trim()) lines.push(`The brief's budget, to hold ${r.triangles ?? 0} triangles against: ${budget.trim()}`);
  if (r.motion?.length) lines.push(`MOVEMENT, measured as it plays (right, left, up and so on are the model's own, seen from the front):\n${r.motion.map((m) => `- ${m}`).join('\n')}`);
  if (r.checks?.length) {
    lines.push(`CHECK THESE (they don't stop anything; some are right for this model, so judge each one):\n${r.checks.map((c) => `- ${c}`).join('\n')}`);
    // The pack that explains each fault comes with it (plan 2026-12-20-blender-knowledge).
    const hints = knowledgeHints(r.checks);
    if (hints) lines.push(hints);
  }
  return lines;
}

/** The pictures for the model to see, in order: the preview, the sheet, then what she asked for. */
export async function lookPictures(assetDir: string, looks: Look[], preview: boolean): Promise<{ images: string[]; said: string | null }> {
  const images: string[] = [];
  const said: string[] = [];
  const add = async (path: string, label: string) => {
    try { images.push((await readFile(path)).toString('base64')); said.push(label); } catch { /* the next one may be there */ }
  };
  if (preview) await add(join(assetDir, 'preview.png'), 'the preview');
  for (const l of looks) await add(join(assetDir, LOOK_DIR, l.file), l.label);
  if (!said.length) return { images, said: null };
  // The blind check (his call, 18 Dec 2026): she passed a karate chop as a wave
  // and a spell as a wave, because she checked her numbers, not the look.
  const moving = said.some((l) => l.startsWith('the clip '));
  return {
    images,
    said: `You are looking at, in order: ${said.join('; ')}.` + (moving
      ? ' For each clip, FIRST say in one line what the character is doing, as someone who never read the brief would put it ("raises an arm and chops down"), THEN compare that with what was asked. If that line is not the move asked for, it is wrong, whatever the numbers say: fix it before anything else.'
      : ''),
  };
}

/** Pictures as tool metadata. */
export const pictureMetadata = (images: string[]): Record<string, unknown> => (images.length
  ? { base64_image: images[0], mime_type: 'image/png', ...(images.length > 1 ? { more_images: images.slice(1) } : {}) }
  : {});

// prettier-ignore
const LOOK_RUNNER_PY = String.raw`import sys, os, json
import bpy
JOB = json.load(open(sys.argv[sys.argv.index('--') + 1], encoding='utf-8'))
${BLENDER_FINISH_PY}
${BLENDER_ASK_PY}
${BLENDER_LOOK_PY}
out = {'looks': [], 'warnings': [], 'motion': [], 'checks': [], 'files': [], 'preview': False}
glb = JOB.get('glb')
try:
    if not glb and any(a['kind'] == 'proof' for a in JOB['asked']):
        glb = os.path.join(JOB['folder'], '_proof.glb')
        os.makedirs(JOB['folder'], exist_ok=True)
        _ava_export_glb(glb)
    if JOB.get('preview'):
        try:
            ava_preview(JOB['preview'], JOB['center'], JOB['size_m'])
            out['preview'] = True
        except Exception as e:
            out['warnings'].append(f'Preview render failed: {e}')
    got = ava_take_looks(JOB['folder'], glb, JOB['asked'], JOB['sheet'])
    for k in ('looks', 'warnings', 'motion', 'checks', 'files'):
        out[k] += got[k]
except Exception as e:
    out['warnings'].append(f'The pictures could not be taken: {e}')
finally:
    if not JOB.get('glb') and glb and os.path.exists(glb):
        os.remove(glb)
sys.stdout.write('\n@@AVA_LOOKS@@' + json.dumps(out) + '\n'); sys.stdout.flush()
`;

export interface LookJob {
  /** The Blender program: the one they have open, so a newer file always opens. */
  exe: string;
  /** Opened and never saved. */
  blend: string;
  assetDir: string;
  glb?: string;
  asked: unknown[];
  sheet: boolean;
  /** Render the Library's preview too, framed on the measured model. */
  preview?: { path: string; center: number[]; sizeM: number[] };
}

export interface LooksTaken {
  looks: Look[]; warnings: string[]; preview: boolean;
  /** What each clip does, what looks wrong in it, and any video made. */
  motion: string[]; checks: string[]; files: string[];
}

/** Take the pictures in a Blender of our own, with no window. Null when it couldn't. */
export async function takeLooks(job: LookJob, signal?: AbortSignal): Promise<LooksTaken | null> {
  const id = randomUUID();
  const script = join(tmpdir(), `ava-blender-look-${id}.py`);
  const file = join(tmpdir(), `ava-blender-look-${id}.json`);
  try {
    await writeFile(script, LOOK_RUNNER_PY, 'utf-8');
    await writeFile(file, JSON.stringify({
      folder: join(job.assetDir, LOOK_DIR), glb: job.glb ?? null, asked: job.asked, sheet: job.sheet,
      preview: job.preview?.path ?? null, center: job.preview?.center, size_m: job.preview?.sizeM,
    }), 'utf-8');
    const run = await runBlender(job.exe, ['-b', job.blend, '--factory-startup', '--disable-autoexec', '--python', script, '--', file], job.assetDir, 300_000, signal);
    const at = run.stdout.lastIndexOf('@@AVA_LOOKS@@');
    if (at < 0) return null;
    return JSON.parse(run.stdout.slice(at + '@@AVA_LOOKS@@'.length).split(/\r?\n/)[0]);
  } catch {
    return null;
  } finally {
    await rm(script, { force: true }).catch(() => {});
    await rm(file, { force: true }).catch(() => {});
  }
}

// prettier-ignore
const ART_RUNNER_PY = String.raw`import sys, os, json, traceback
import bpy
JOB = json.load(open(sys.argv[sys.argv.index('--') + 1], encoding='utf-8'))
ASSET_DIR = JOB['dir']
bpy.ops.wm.read_factory_settings(use_empty=True)
${BLENDER_FINISH_PY}
${BLENDER_ART_PY}
${BLENDER_ASK_PY}
${BLENDER_LOOK_PY}
out = {'ok': False, 'error': ''}
try:
    if JOB['model']:
        ava_bring_in(JOB['file'])
        got = ava_take_looks(JOB['to'], None, [], True)
        out['ok'] = any(l['file'] == 'sheet.png' for l in got['looks'])
        out['error'] = ' '.join(got['warnings'])
    else:
        img = bpy.data.images.load(os.path.join(ASSET_DIR, 'references', JOB['file']))
        w, h = img.size
        if not w or not h:
            raise ValueError('it is empty, or not a picture Blender can read')
        print(f'AVA_BRING_IN: {w} x {h} pixels')
        k = min(1.0, 1024 / max(w, h))
        img.scale(max(1, round(w * k)), max(1, round(h * k)))
        os.makedirs(JOB['to'], exist_ok=True)
        sc = bpy.context.scene
        sc.render.image_settings.file_format = 'PNG'
        img.save_render(os.path.join(JOB['to'], 'sheet.png'), scene=sc)
        out['ok'] = True
except Exception as e:
    out['error'] = str(e)
sys.stdout.write('\n@@AVA_ART@@' + json.dumps(out) + '\n'); sys.stdout.flush()
`;

/** A picture of something they added: a model from six sides, or a large picture made smaller. */
export async function lookAtArt(exe: string, dir: string, file: string, model: boolean, signal?: AbortSignal): Promise<{ image: string | null; said: string }> {
  const id = randomUUID();
  const script = join(tmpdir(), `ava-blender-art-${id}.py`);
  const job = join(tmpdir(), `ava-blender-art-${id}.json`);
  const to = join(tmpdir(), `ava-blender-art-${id}`);
  try {
    await writeFile(script, ART_RUNNER_PY, 'utf-8');
    await writeFile(job, JSON.stringify({ dir, file, model, to }), 'utf-8');
    const run = await runBlender(exe, ['-b', '--factory-startup', '--disable-autoexec', '--python', script, '--', job], dir, 180_000, signal);
    const at = run.stdout.lastIndexOf('@@AVA_ART@@');
    if (at < 0) return { image: null, said: run.aborted ? 'it was stopped' : run.timedOut ? 'it took longer than three minutes' : '' };
    const out = JSON.parse(run.stdout.slice(at + '@@AVA_ART@@'.length).split(/\r?\n/)[0]) as { ok: boolean; error: string };
    const said = [...run.stdout.matchAll(/^AVA_BRING_IN: (.+)$/gm)].map((m) => m[1].trim()).join('\n');
    if (!out.ok) return { image: null, said: out.error };
    return { image: (await readFile(join(to, 'sheet.png'))).toString('base64'), said };
  } catch (err) {
    return { image: null, said: err instanceof Error ? err.message : String(err) };
  } finally {
    await rm(script, { force: true }).catch(() => {});
    await rm(job, { force: true }).catch(() => {});
    await rm(to, { recursive: true, force: true }).catch(() => {});
  }
}
