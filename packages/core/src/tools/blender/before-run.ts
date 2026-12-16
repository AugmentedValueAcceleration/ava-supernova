/**
 * "Nothing was saved" has to be true (16 Dec 2026).
 *
 * A run writes as it goes: a bake rewrites textures/, then the .blend is saved,
 * then exported. When something later failed, the earlier files had already
 * changed while the tool said nothing had. So the model's files are copied
 * aside before every run, and put back if the run ends in any way but success:
 * an error, a failed export, a timeout, Stop, or Blender crashing.
 *
 * GIMP's room solves the same problem with a holding area. That doesn't suit
 * Blender: a .blend remembers WHERE its textures are, so building it in one
 * folder and moving it to another would break those links.
 */

import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, stat, utimes } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

const COPY = '.before';
/** Records and the person's own files: never touched by putting a model back. */
const LEAVE = new Set([COPY, '.live', '.look', 'versions', 'history', 'history.json', 'scripts', 'script.py', 'references', 'options', 'brief.json', 'making.jsonl']);
const KEEP_VERSIONS = 5;

/** The model's own files: not its records, and not what they brought in. */
export async function filesIn(dir: string, top = dir): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (dir === top && LEAVE.has(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...await filesIn(p, top));
    else if (e.isFile()) out.push(relative(top, p));
  }
  return out;
}

/** Copy with the original times: step history tells textures apart by them. */
export async function copyWithTimes(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true });
  const s = await stat(from);
  await copyFile(from, to);
  await utimes(to, s.atime, s.mtime);
}

const stamp = (d = new Date()) => d.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');

/** Add a .blend to versions/, keeping the newest five. */
async function addVersion(dir: string, blend: string): Promise<string> {
  const versions = join(dir, 'versions');
  await mkdir(versions, { recursive: true });
  let name = `${stamp()}.blend`;
  for (let i = 2; existsSync(join(versions, name)); i++) name = `${stamp()}-${i}.blend`;
  await copyFile(blend, join(versions, name));
  for (const old of (await readdir(versions)).sort().slice(0, -KEEP_VERSIONS)) await rm(join(versions, old), { force: true });
  return name;
}

/**
 * The .blend is about to be replaced by another one (going back a step, picking
 * an option). If it holds something no step has, changes made by hand in
 * Blender, it goes to versions/ first. Returns the version's name, or null.
 */
export async function keepIfNotAStep(dir: string, slug: string, lastStep: number | null): Promise<string | null> {
  const blend = join(dir, `${slug}.blend`);
  const now = await readFile(blend).catch(() => null);
  if (!now) return null;
  const was = lastStep === null ? null : await readFile(join(dir, 'history', String(lastStep), `${slug}.blend`)).catch(() => null);
  if (was && now.equals(was)) return null;
  return addVersion(dir, blend);
}

export interface BeforeRun {
  /** The run worked: the model from before it becomes a version, and the copy goes. */
  worked(): Promise<void>;
  /**
   * Put everything back. Returns what could not be put back (a file another
   * program holds open), and then the copy stays so nothing is lost.
   * `blendIsTheirs`: our run never reached saving, so if the .blend changed
   * meanwhile it was the person saving their own work. It is left alone.
   */
  putBack(blendIsTheirs: boolean): Promise<string[]>;
}

/** Copy the model aside. `interrupted` names a version kept from a run that never finished (the app closed). */
export async function keepBefore(dir: string, slug: string): Promise<BeforeRun & { interrupted: string | null }> {
  const copy = join(dir, COPY);
  const blend = `${slug}.blend`;
  let interrupted: string | null = null;
  if (existsSync(copy)) {
    // Left by a run that was cut off with the app itself. The person may have
    // worked on the model since, so nothing is put back over it: the earlier
    // model goes to versions/ where it can be found.
    if (existsSync(join(copy, blend))) interrupted = await addVersion(dir, join(copy, blend));
    await rm(copy, { recursive: true, force: true });
  }
  const files = await filesIn(dir);
  await mkdir(copy, { recursive: true });
  for (const f of files) await copyWithTimes(join(dir, f), join(copy, f));

  return {
    interrupted,
    async worked() {
      if (existsSync(join(copy, blend))) await addVersion(dir, join(copy, blend));
      await rm(copy, { recursive: true, force: true });
    },
    async putBack(blendIsTheirs) {
      const stuck: string[] = [];
      const had = new Set(files);
      const theirs = (f: string) => blendIsTheirs && f === blend;
      for (const f of await filesIn(dir)) {
        if (had.has(f) || theirs(f)) continue;
        await rm(join(dir, f), { force: true }).catch(() => stuck.push(f));
      }
      for (const f of files) {
        if (theirs(f)) continue;
        const [now, was] = await Promise.all([stat(join(dir, f)).catch(() => null), stat(join(copy, f))]);
        if (now && now.size === was.size && Math.abs(now.mtimeMs - was.mtimeMs) < 2) continue;
        await copyWithTimes(join(copy, f), join(dir, f)).catch(() => stuck.push(f));
      }
      if (!stuck.length) await rm(copy, { recursive: true, force: true }).catch(() => {});
      return stuck;
    },
  };
}
