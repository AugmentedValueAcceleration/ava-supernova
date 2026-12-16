/** Make a copied model folder stand on its own: its .blend reads its own files, not the original's. */

import { randomUUID } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { BLENDER_ART_PY } from './art-py.js';
import { modelsDir } from './paths.js';
import { runBlender } from './run-blender.js';

// prettier-ignore
const OWN_PY = String.raw`import bpy, os, sys
ASSET_DIR, MODELS = sys.argv[sys.argv.index('--') + 1:][:2]
${BLENDER_ART_PY}
bpy.context.preferences.filepaths.save_version = 0
_ava_own_files(ASSET_DIR, MODELS)
bpy.ops.wm.save_mainfile()
`;

/** Best effort: if it can't run, the next step on the copy does the same. */
export async function pointAtOwnFiles(exe: string, blend: string, signal?: AbortSignal): Promise<void> {
  const script = join(tmpdir(), `ava-own-files-${randomUUID()}.py`);
  try {
    await writeFile(script, OWN_PY, 'utf-8');
    await runBlender(exe, ['-b', blend, '--factory-startup', '--disable-autoexec', '--python', script, '--', dirname(blend), modelsDir()], dirname(blend), 60_000, signal);
  } catch { /* the next step does it */ } finally {
    await rm(script, { force: true }).catch(() => {});
  }
}
