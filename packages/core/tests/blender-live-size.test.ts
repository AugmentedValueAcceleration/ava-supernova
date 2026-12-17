/**
 * Blender's MCP add-on reads a request 4 KB a tick and drops a caller that is
 * too slow to send it all: in his Blender 5.3, 100 KB got through and 160 KB did
 * not (17 Dec 2026). Every live step had grown to 260 KB and timed out, even an
 * empty one. Our helpers now go across once, in small pieces, and stay there.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runPy, useLib } from '../src/tools/blender/live-file.js';
import { BLENDER_GAME_PY } from '../src/tools/blender/game-py.js';
import { BLENDER_HELPERS_PY } from '../src/tools/blender/runner-py.js';
import { findBlender } from '../src/tools/blender/find-blender.js';
import { realBlenderConnection } from './fixtures/real-blender.js';

const blender = await findBlender();
const LIMIT = 64 * 1024;

describe.skipIf(!blender)('what goes to their Blender', () => {
  let dir: string;
  let conn: Awaited<ReturnType<typeof realBlenderConnection>>;
  const sizes: number[] = [];
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ava-live-size-'));
    const real = await realBlenderConnection(blender!.path, dir);
    conn = new Proxy(real, {
      get: (t, k) => (k === 'call'
        ? (tool: string, args: { code: string }, o?: unknown) => { sizes.push(Buffer.byteLength(args.code)); return (t as never as { call: Function }).call(tool, args, o); }
        : (t as never as Record<string | symbol, unknown>)[k]),
    }) as typeof real;
  }, 60_000);
  afterAll(async () => { (conn as unknown as { close?: () => void }).close?.(); await rm(dir, { recursive: true, force: true }).catch(() => {}); });

  it('every request stays small, and the helpers go across once', async () => {
    const lib = useLib(`${BLENDER_HELPERS_PY}\n${BLENDER_GAME_PY}\n`);
    expect(BLENDER_HELPERS_PY.length + BLENDER_GAME_PY.length).toBeGreaterThan(LIMIT);
    const step = (n: number) => `import bpy, os, json, math\nASSET_DIR = ${JSON.stringify(dir)}\nSKELETONS_DIR = ''\nJOB = {}\n${lib}\nresult = {"n": ${n}, "rig": callable(ava_rig_character), "clip": callable(ava_clip)}`;
    const a = await runPy(conn as never, step(1));
    expect(a.ok, a.message).toBe(true);
    expect(a.result).toEqual({ n: 1, rig: true, clip: true });
    const sent = sizes.length;
    const b = await runPy(conn as never, step(2));
    expect(b.ok, b.message).toBe(true);
    expect(sizes.length - sent).toBe(1);
    for (const s of sizes) expect(s).toBeLessThan(LIMIT);
  }, 120_000);

  it('an error in a helper still names the helper and its line', async () => {
    const lib = useLib('def ava_boom():\n    raise ValueError("boom here")\n');
    const r = await runPy(conn as never, `import bpy\n${lib}\nava_boom()`);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/ava_helpers\.py", line 2[\s\S]*boom here/);
  }, 60_000);
});
