/**
 * The model's file, when it is open in their Blender through MCP.
 *
 * Going back a step or picking an option replaces the file on disk. With the
 * old one still open in Blender, the next save there would quietly undo that.
 * So: never replace it while they have unsaved work, and have their Blender
 * open the new one straight after (Phase 4, 16 Dec 2026).
 */

import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import type { McpConnection } from '../../mcp/connection.js';
import { BlenderLive } from './live.js';

export interface PyRun { ok: boolean; result?: Record<string, unknown>; message: string; stdout: string }

/*
 * Our helpers go into their Blender ONCE, not with every call (17 Dec 2026).
 * Blender's MCP add-on reads a request 4 KB at a time on its timer and drops a
 * caller that has not sent it all within its count of ticks. Measured in his
 * Blender 5.3: 100 KB arrived in 11 s; 160 KB and 260 KB were dropped ("Client
 * timed out"), even for a step that did nothing. The helpers had grown to 260 KB.
 * So they are sent in small compressed pieces, compiled and kept inside Blender
 * under their fingerprint, and each call carries one line to run them.
 */
const LIBS = new Map<string, string>();
const PIECE = 24 * 1024;
const MISSING = 'AVA_LIB_MISSING';

/** The line that runs these helpers in a call to runPy (bpy must be imported above it). */
export function useLib(src: string): string {
  const h = createHash('sha1').update(src).digest('hex').slice(0, 16);
  LIBS.set(h, src);
  return `exec(bpy.app.driver_namespace["ava_lib"][${JSON.stringify(h)}], globals())  # @@AVA_LIB:${h}`;
}

const needed = (code: string) => [...code.matchAll(/# @@AVA_LIB:([0-9a-f]{16})/g)].map((m) => m[1]);

/** Send helpers to their Blender in pieces small enough for the add-on, and keep them there compiled. */
async function sendLib(conn: McpConnection, h: string, signal?: AbortSignal): Promise<string | null> {
  const src = LIBS.get(h);
  if (src === undefined) return `helpers ${h} are not known here`;
  const packed = deflateSync(Buffer.from(src, 'utf-8')).toString('base64');
  const pieces = Math.ceil(packed.length / PIECE);
  for (let i = 0; i < pieces; i++) {
    const last = i === pieces - 1;
    const code = `import bpy
_p = bpy.app.driver_namespace.setdefault("ava_lib_parts", {}).setdefault(${JSON.stringify(h)}, {})
_p[${i}] = ${JSON.stringify(packed.slice(i * PIECE, (i + 1) * PIECE))}
${last ? `import base64, zlib, linecache
_src = zlib.decompress(base64.b64decode("".join(_p[k] for k in range(${pieces})))).decode("utf-8")
linecache.cache["ava_helpers.py"] = (len(_src), None, _src.splitlines(True), "ava_helpers.py")
bpy.app.driver_namespace.setdefault("ava_lib", {})[${JSON.stringify(h)}] = compile(_src, "ava_helpers.py", "exec")
bpy.app.driver_namespace["ava_lib_parts"].pop(${JSON.stringify(h)}, None)` : ''}
result = {}`;
    const r = await callPy(conn, code, signal);
    if (!r.ok) return r.message;
  }
  return null;
}

/**
 * Run code in their Blender through the server; read Blender's {status, result | message, stdout}.
 * Helpers placed with useLib() are checked for first, before anything runs, and sent if Blender
 * does not have them yet (a new Blender, or a new version of Ava).
 */
export async function runPy(conn: McpConnection, code: string, signal?: AbortSignal): Promise<PyRun> {
  const want = needed(code);
  if (!want.length) return callPy(conn, code, signal);
  const guarded = `import bpy
_ava_missing = [h for h in ${JSON.stringify(want)} if h not in bpy.app.driver_namespace.get("ava_lib", {})]
if _ava_missing:
    raise RuntimeError("${MISSING} " + " ".join(_ava_missing))
${code}`;
  const first = await callPy(conn, guarded, signal);
  if (first.ok || !first.message.includes(MISSING)) return first;
  const gone = /AVA_LIB_MISSING ([0-9a-f ]+)/.exec(first.message)?.[1].trim().split(/\s+/) ?? want;
  for (const h of gone) {
    const failed = await sendLib(conn, h, signal);
    if (failed) return { ok: false, message: `Ava's helpers could not be put into their Blender: ${failed}`, stdout: '' };
  }
  return callPy(conn, guarded, signal);
}

async function callPy(conn: McpConnection, code: string, signal?: AbortSignal): Promise<PyRun> {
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
