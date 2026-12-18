/**
 * Changes made to a model outside the room, picked up (his call, 18 Dec 2026).
 *
 * He fixed a wave straight in Blender, and the room went on showing the old
 * one: the Library card, the history and the exports are only made when Ava
 * runs a step, so a file saved in Blender itself was never looked at. Now the
 * room checks when it loads, and when he presses Refresh.
 *
 * A model counts as changed when its .blend is not the one in its latest
 * history step: that step is what the room and the Library show. (Not the
 * making record's fingerprints: editing a brief notes an outside change there,
 * and the room still showed the old one. Found by the test, 18 Dec.) For each one, in
 * a Blender of our own with no window: the exports again (.glb, .fbx if it had
 * one, the engine files the brief asks for), a new preview and fresh Library
 * cards for its clips, then a history step, "Changed in Blender", so it can't
 * be lost by going back. Their file is opened and never saved: it stays exactly
 * as they made it. What Ava last saw of its clips is left alone, so her next
 * step still shows her what changed.
 */

import { createReadStream, existsSync } from 'node:fs';
import { readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { modelsDir } from './paths.js';
import { findBlender } from './find-blender.js';
import { runBlender } from './run-blender.js';
import { BLENDER_FINISH_PY } from './finish-py.js';
import { BLENDER_ART_PY } from './art-py.js';
import { BLENDER_CHECKS_PY } from './checks-py.js';
import { BLENDER_ASK_PY, BLENDER_LOOK_PY } from './look-py.js';
import { modelTargets } from './game-py.js';
import { readModelBrief } from './model-brief.js';
import { readModelHistory, recordModelStep } from './model-history.js';
import { upsertLibraryEntry } from './build-model.js';
import { beforeChange } from '../making-record.js';
import { fileLinkedWork } from '../../creative/library-folders.js';

/** Where the check's own pictures go, beside the model, and gone after. Not .look: that is Ava's. */
const SIDE = '.outside';
export const OUTSIDE_STEP_LABEL = 'Changed in Blender';

// prettier-ignore
const CATCH_UP_PY = String.raw`import sys, os, json
import bpy
JOB = json.load(open(sys.argv[sys.argv.index('--') + 1], encoding='utf-8'))
ASSET_DIR = os.path.realpath(JOB['dir'])
NAME = JOB['name']
out = {'ok': False, 'files': [], 'warnings': [], 'preview': False}
${BLENDER_ART_PY}
${BLENDER_CHECKS_PY}
${BLENDER_FINISH_PY}
${BLENDER_ASK_PY}
${BLENDER_LOOK_PY}
try:
    done = ava_finish(ASSET_DIR, NAME, JOB['fbx'], JOB['targets'])
    out['files'] += done.pop('files'); out['warnings'] += done.pop('warnings')
    out['triangles'] = done.get('triangles'); out['size_m'] = done.get('size_m')
    if 'size_m' in done:
        try:
            ava_preview(os.path.join(ASSET_DIR, 'preview.png'), done['center'], done['size_m'])
            out['preview'] = True
        except Exception as e:
            out['warnings'].append(f'Preview render failed: {e}')
    # The cards are made by the clip look, into the model's anims/. No sheet,
    # no clip pictures: nobody is looking at them.
    got = ava_take_looks(os.path.join(ASSET_DIR, '${SIDE}'), None, [], False, False)
    out['warnings'] += got['warnings']
    out['ok'] = True
except Exception as e:
    out['error'] = str(e)
out['version'] = bpy.app.version_string
sys.stdout.write('\n@@AVA_CATCH_UP@@' + json.dumps(out) + '\n'); sys.stdout.flush()
`;

export interface OutsideChange {
  slug: string;
  name: string;
  ok: boolean;
  /** The history step it was saved as. */
  step?: number;
  error?: string;
}

export interface OutsideCheck {
  /** How many models were looked at. */
  checked: number;
  /** The ones that had changed, and what became of each. */
  changed: OutsideChange[];
  /** Why nothing could be done (no Blender). */
  error?: string;
}

let running: Promise<OutsideCheck> | null = null;

/**
 * Check every model in the room. One check at a time: a second call while one
 * runs gets the same answer. `skip`: models not to touch now (Ava is working on
 * one). `onStart` is told each model as its catch-up begins.
 */
export function checkOutsideChanges(opts: { skip?: string[]; onStart?: (slug: string) => void; signal?: AbortSignal } = {}): Promise<OutsideCheck> {
  running ??= run(opts).finally(() => { running = null; });
  return running;
}

async function run(opts: { skip?: string[]; onStart?: (slug: string) => void; signal?: AbortSignal }): Promise<OutsideCheck> {
  const root = modelsDir();
  const slugs = (await readdir(root, { withFileTypes: true }).catch(() => []))
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && existsSync(join(root, e.name, `${e.name}.blend`)))
    .map((e) => e.name);
  const waiting: string[] = [];
  for (const slug of slugs) {
    if (opts.skip?.includes(slug)) continue;
    // A run that is under way (or was cut off) has its copy aside: not ours to judge.
    if (existsSync(join(root, slug, '.before'))) continue;
    if (await changedSinceStep(slug)) waiting.push(slug);
  }
  const result: OutsideCheck = { checked: slugs.length, changed: [] };
  if (!waiting.length) return result;
  const blender = await findBlender();
  if (!blender) return { ...result, error: 'Blender was not found, so the changes could not be picked up.' };
  for (const slug of waiting) {
    if (opts.signal?.aborted) break;
    opts.onStart?.(slug);
    result.changed.push(await catchUp(blender.path, slug, opts.signal));
  }
  return result;
}

const hash = (path: string) => new Promise<string>((ok, bad) => {
  const h = createHash('sha256');
  createReadStream(path).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', bad);
});

/**
 * Whether the .blend is not the one saved in its latest step. A model with no
 * steps has nothing to compare with, and is left. A file not saved since its
 * step was recorded isn't read at all, so checking a whole room stays quick.
 */
async function changedSinceStep(slug: string): Promise<boolean> {
  try {
    const last = (await readModelHistory(slug)).at(-1);
    if (!last) return false;
    const dir = join(modelsDir(), slug);
    const main = join(dir, `${slug}.blend`), kept = join(dir, 'history', String(last.number), `${slug}.blend`);
    const [now, then] = await Promise.all([stat(main), stat(kept).catch(() => null)]);
    if (!then) return false;
    if (now.mtimeMs <= Date.parse(last.at) && now.size === then.size) return false;
    return now.size !== then.size || (await hash(main)) !== (await hash(kept));
  } catch { return false; }
}

async function catchUp(exe: string, slug: string, signal?: AbortSignal): Promise<OutsideChange> {
  const dir = join(modelsDir(), slug);
  const blend = join(dir, `${slug}.blend`);
  const brief = await readModelBrief(slug).catch(() => null);
  const name = brief?.name || slug;
  const id = randomUUID();
  const script = join(tmpdir(), `ava-blender-outside-${id}.py`);
  const job = join(tmpdir(), `ava-blender-outside-${id}.json`);
  try {
    await writeFile(script, CATCH_UP_PY, 'utf-8');
    await writeFile(job, JSON.stringify({
      dir, name: slug, fbx: existsSync(join(dir, `${slug}.fbx`)), targets: modelTargets(brief?.target),
    }), 'utf-8');
    const ran = await runBlender(exe, ['-b', blend, '--factory-startup', '--disable-autoexec', '--python', script, '--', job], dir, 300_000, signal);
    const at = ran.stdout.lastIndexOf('@@AVA_CATCH_UP@@');
    const out = at < 0 ? null : JSON.parse(ran.stdout.slice(at + '@@AVA_CATCH_UP@@'.length).split(/\r?\n/)[0]) as {
      ok: boolean; files: string[]; warnings: string[]; preview: boolean; triangles?: number; size_m?: number[]; version?: string; error?: string;
    };
    if (!out?.ok) {
      const why = out?.error ?? (ran.timedOut ? 'Blender took too long' : ran.aborted ? 'it was stopped' : 'Blender could not open it');
      return { slug, name, ok: false, error: why };
    }
    // The record first: this is a change made outside Ava, and it says so.
    await beforeChange(dir, 'blender');
    const files = [`${slug}.blend`, ...new Set(out.files), ...(out.preview ? ['preview.png'] : [])].filter((f) => existsSync(join(dir, f)));
    await upsertLibraryEntry({
      slug, name, files, blenderVersion: out.version ?? '?', triangles: out.triangles || undefined, sizeM: out.size_m,
    }).catch(() => {});
    const step = await recordModelStep(slug, OUTSIDE_STEP_LABEL, { freshPreview: out.preview }).catch(() => null);
    await fileLinkedWork('blender', slug).catch(() => {});
    return { slug, name, ok: true, ...(step ? { step: step.number } : {}) };
  } catch (err) {
    return { slug, name, ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    await rm(script, { force: true }).catch(() => {});
    await rm(job, { force: true }).catch(() => {});
    await rm(join(dir, SIDE), { recursive: true, force: true }).catch(() => {});
  }
}
