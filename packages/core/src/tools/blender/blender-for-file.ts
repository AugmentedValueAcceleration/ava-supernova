/**
 * Which Blender opens a saved model.
 *
 * An older Blender opens a newer one's file but drops what it doesn't know, and
 * saving makes that loss permanent (Blender's manual, "Compatibility"). With
 * two versions side by side that is easy to do by accident. So the Blender in
 * use is checked against the file first, and a newer one on this computer takes
 * over when the file needs it (Phase 5, 16 Dec 2026).
 */

import { open } from 'node:fs/promises';
import * as zlib from 'node:zlib';
import { allBlenders, findBlender, olderSeries, type BlenderInstall } from './find-blender.js';

/** The start of a file, unpacked: Blender compresses with zstd (3.0 on) or gzip (before). */
function unpackStart(head: Buffer): Promise<Buffer | null> {
  const zstd = (zlib as unknown as { createZstdDecompress?: () => zlib.Gunzip }).createZstdDecompress;
  const stream = head.readUInt32LE(0) === 0xfd2fb528 ? zstd?.() : head[0] === 0x1f && head[1] === 0x8b ? zlib.createGunzip() : null;
  if (!stream) return Promise.resolve(null);
  return new Promise((done) => {
    stream.on('data', (d: Buffer) => { done(d); stream.destroy(); });
    stream.on('error', () => done(null));
    stream.on('end', () => done(null));
    // end, not write: a damaged or empty file must answer too, not wait for more.
    stream.end(head);
  });
}

/** The Blender that last saved this file, e.g. "5.3". Null when it can't be told. */
export async function blendSavedIn(blend: string): Promise<string | null> {
  const file = await open(blend, 'r').catch(() => null);
  if (!file) return null;
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(256 * 1024), 0, 256 * 1024, 0);
    const head = buffer.subarray(0, bytesRead);
    if (head.length < 12) return null;
    const start = head.toString('latin1', 0, 7) === 'BLENDER' ? head : await unpackStart(head);
    // "BLENDER-v405" until 4.5, "BLENDER17-01v0503" from 5.0.
    const m = /^BLENDER(?:[-_][vV](\d)(\d\d)|\d\d-\d\d[vV](\d\d)(\d\d))/.exec(start?.toString('latin1', 0, 20) ?? '');
    return m ? `${Number(m[1] ?? m[3])}.${Number(m[2] ?? m[4])}` : null;
  } catch {
    return null;
  } finally {
    await file.close();
  }
}

export interface BlenderForFile {
  /** The one to open it with. Null when there is no Blender here. */
  install: BlenderInstall | null;
  /** The one they normally use, when the file needed a newer one instead. */
  insteadOf?: BlenderInstall;
  /** No Blender here is new enough: the version the file was saved in. */
  tooNew?: string;
}

/** The Blender for a file that may not exist yet. */
export async function blenderFor(blend: string): Promise<BlenderForFile> {
  const install = await findBlender();
  if (!install) return { install };
  const saved = await blendSavedIn(blend);
  if (!saved || !olderSeries(install.version, saved)) return { install };
  const newer = (await allBlenders()).find((b) => !olderSeries(b.version, saved));
  return newer ? { install: newer, insteadOf: install } : { install, tooNew: saved };
}

/** For the person, before an older Blender opens it. */
export const olderBlenderWarning = (saved: string, have: string) =>
  `This model was last saved in Blender ${saved}, and the newest one Ava can find here is ${have}. An older Blender can lose what the newer one added, and saving makes that permanent.`;

/** For Ava, when a step would save it in an older one. */
export const olderBlenderRefusal = (name: string, saved: string, have: string) =>
  `Nothing was opened: "${name}" was last saved in Blender ${saved}, and the newest one here is ${have}. An older Blender can lose what the newer one added, and saving makes that permanent. ` +
  `Tell them. The safe way is to install Blender ${saved} or newer (free, beside the one they have). If they say to go on with ${have} anyway, send this again with older_blender_ok.`;

export const OLDER_OK = {
  type: 'boolean',
  description: 'Open a model saved in a newer Blender with the older one here. ONLY after the tool refused for that reason and they said to go on.',
} as const;

export const switchedNote = (f: BlenderForFile) => (f.insteadOf && f.install
  ? `Used Blender ${f.install.version} instead of their usual ${f.insteadOf.version}, because this model was last saved in a newer one. Tell them once.` : null);
