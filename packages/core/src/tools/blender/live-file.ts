/**
 * The model's file, when it is open in their Blender through MCP.
 *
 * Going back a step or picking an option replaces the file on disk. With the
 * old one still open in Blender, the next save there would quietly undo that.
 * So: never replace it while they have unsaved work, and have their Blender
 * open the new one straight after (Phase 4, 16 Dec 2026).
 */

import type { McpConnection } from '../../mcp/connection.js';
import { BlenderLive } from './live.js';

export interface PyRun { ok: boolean; result?: Record<string, unknown>; message: string; stdout: string }

/** Run code in their Blender through the server; read Blender's {status, result | message, stdout}. */
export async function runPy(conn: McpConnection, code: string, signal?: AbortSignal): Promise<PyRun> {
  const r = await conn.call('execute_blender_code', { code }, { signal, timeoutMs: 300_000 });
  let body: Record<string, unknown> = {};
  try { body = JSON.parse(r.text); } catch { /* not JSON: report the text */ }
  const stdout = typeof body.stdout === 'string' ? body.stdout.trim() : '';
  if (r.isError || body.status === 'error' || (!('status' in body) && r.isError)) {
    return { ok: false, message: String(body.message ?? r.text ?? 'Blender reported an error.').trim(), stdout };
  }
  const result = (body.result && typeof body.result === 'object' ? body.result : {}) as Record<string, unknown>;
  return { ok: true, result, message: '', stdout };
}

/** The file would be replaced under work they have not saved. */
export class UnsavedInBlenderError extends Error {
  constructor(readonly model: string) {
    super(`"${model}" is open in Blender with changes that aren't saved. Save it there first, then try again.`);
    this.name = 'UnsavedInBlenderError';
  }
}

/**
 * Remembers, inside their Blender, which saved file it has open: "the same
 * path" does not mean "the same file" once something else has replaced it.
 * Needs `target`, `bpy` and `os`.
 */
export const MARK_FILE_PY = 'bpy.app.driver_namespace["ava_file_time"] = os.stat(target).st_mtime_ns';

export interface OpenInBlender { dirty: boolean; exe: string | null }

/** Their Blender, when it has this model open through MCP. Null when it doesn't. */
export async function openInBlender(slug: string): Promise<OpenInBlender | null> {
  const live = BlenderLive.current();
  const model = live.openModel;
  if (!live.connection || model?.slug !== slug) return null;
  const r = await runPy(live.connection, `import bpy, os
target = ${JSON.stringify(model.blend)}
cur = bpy.data.filepath
result = {"open": bool(cur) and os.path.normcase(os.path.abspath(cur)) == os.path.normcase(os.path.abspath(target)), "dirty": bpy.data.is_dirty, "exe": bpy.app.binary_path}`).catch(() => null);
  if (!r?.ok || r.result?.open !== true) return null;
  return { dirty: r.result.dirty === true, exe: typeof r.result.exe === 'string' ? r.result.exe : null };
}

/** Before the file is replaced. Throws when that would lose their work. */
export async function beforeReplacing(slug: string): Promise<boolean> {
  const open = await openInBlender(slug);
  if (open?.dirty) throw new UnsavedInBlenderError(BlenderLive.current().openModel?.name ?? slug);
  return !!open;
}

/** After it was replaced: show them the new one. */
export async function reopenInBlender(slug: string): Promise<void> {
  const live = BlenderLive.current();
  const model = live.openModel;
  if (!live.connection || model?.slug !== slug) return;
  await runPy(live.connection, `import bpy, os
target = ${JSON.stringify(model.blend)}
def _ava_open():
    bpy.ops.wm.open_mainfile(filepath=target)
    ${MARK_FILE_PY}
    return None
bpy.app.timers.register(_ava_open, first_interval=0.2)
result = {}`).catch(() => {});
}
