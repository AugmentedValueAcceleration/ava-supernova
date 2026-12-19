/**
 * Run her script on a model folder in a windowless Blender, and read back what
 * happened. Used by design_build_model and, on copies, by design_model_options.
 */

import { randomUUID } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BLENDER_RUNNER_PY } from './runner-py.js';
import { runBlender } from './run-blender.js';
import { modelsDir, skeletonsDir } from './paths.js';
import type { ModelTarget } from './game-py.js';
import type { Look } from './looks.js';

export interface RunnerResult {
  ok: boolean; files: string[]; warnings: string[]; error?: string;
  objects?: number; triangles?: number; size_m?: number[]; height_m?: number;
  preview?: 'hers' | 'auto'; preview_camera?: 'auto'; seconds?: number;
  fonts?: string[]; images_used?: string[]; kit_logos?: string[]; left_out?: string[];
  engines?: string[]; looks?: Look[]; parts?: Array<[string, number]>; checks?: string[];
  /** Every clip in the exported file, and what each new or changed one does, measured. */
  clips?: string[]; motion?: string[];
  /** The clips this step made or changed, and those with no agreed clip brief (a character's). */
  clips_changed?: string[]; clips_unbriefed?: string[];
  /** Each changed clip measured against its agreed beats (brief plan, Phase 4). */
  beats?: Array<{ clip: string; brief: string; ok: boolean; measured: number; missed: number; lines: string[] }>;
  /** Clips brought in this step (theirs, or from a stand-in): on the character now. */
  clips_carried?: string[];
}

export interface ModelRun {
  exe: string;
  /** The folder it works in; `script.py` is already there. */
  assetDir: string;
  slug: string;
  /** Open the saved .blend, or start from an empty scene. */
  continuing: boolean;
  fbx: boolean;
  targets: ModelTarget[];
  kit: unknown;
  /** The six-view sheet. */
  sheet: boolean;
  timeoutMs: number;
  signal?: AbortSignal;
  /** A character: the clips with an agreed clip brief. A step changing any other is not saved. */
  clipGate?: { agreed: string[]; beats?: Record<string, unknown> } | null;
}

export type ModelRunEnd =
  | { end: 'finished'; result: RunnerResult }
  | { end: 'stopped' } | { end: 'timeout' } | { end: 'no-report' } | { end: 'bad-report' };

export async function runModelScript(job: ModelRun): Promise<ModelRunEnd & { stdout: string; stderr: string; reachedSaving: boolean }> {
  const id = randomUUID();
  const runner = join(tmpdir(), `ava-blender-runner-${id}.py`);
  const file = join(tmpdir(), `ava-blender-job-${id}.json`);
  await writeFile(runner, BLENDER_RUNNER_PY, 'utf-8');
  await writeFile(file, JSON.stringify({
    assetDir: job.assetDir, modelsDir: modelsDir(), skeletonsDir: skeletonsDir(), name: job.slug, continue: job.continuing,
    fbx: job.fbx, targets: job.targets, kit: job.kit, sheet: job.sheet, clipGate: job.clipGate ?? null,
  }), 'utf-8');
  const args = [
    '-b', ...(job.continuing ? [join(job.assetDir, `${job.slug}.blend`)] : []),
    '--factory-startup', '--disable-autoexec', '--python', runner, '--', file,
  ];
  let run;
  try {
    run = await runBlender(job.exe, args, job.assetDir, job.timeoutMs, job.signal);
  } finally {
    await rm(runner, { force: true }).catch(() => {});
    await rm(file, { force: true }).catch(() => {});
  }
  const said = { stdout: run.stdout, stderr: run.stderr, reachedSaving: run.stdout.includes('@@AVA_SAVING@@') };
  if (run.aborted) return { end: 'stopped', ...said };
  if (run.timedOut) return { end: 'timeout', ...said };
  const marker = run.stdout.lastIndexOf('@@AVA_RESULT@@');
  if (marker < 0) return { end: 'no-report', ...said };
  try {
    return { end: 'finished', result: JSON.parse(run.stdout.slice(marker + '@@AVA_RESULT@@'.length).split(/\r?\n/)[0]) as RunnerResult, ...said };
  } catch {
    return { end: 'bad-report', ...said };
  }
}

/** Her own print() lines, without Blender's start-up and render chatter. */
export function scriptOutput(stdout: string): string {
  const noise = /^(Blender \d|Read prefs|Read blend|Fra:|Saved: |Time: |Info: |Warning: Unable|Blender quit|DracoDecoder |Color management|@@AVA_SAVING@@|Timer '|\(bpy\.data\.armatures\[|FBX export starting|export finished in |INFO (?:Draco|MeshOptimizer) |\d\d:\d\d:\d\d \| (?:INFO|WARNING): |\s*$|@@AVA_RESULT@@|\d\d:\d\d\.\d{3}\s)/;
  const lines = stdout.split(/\r?\n/).filter((l) => !noise.test(l));
  return lines.slice(-30).join('\n').slice(-3000);
}
