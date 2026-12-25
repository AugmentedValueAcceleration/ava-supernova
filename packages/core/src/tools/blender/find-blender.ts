/**
 * Find Blender on this machine.
 *
 * Order: the path the person set in settings (`preferences.blenderPath` in
 * ~/.ava/config.json, so it follows them between the extension and the IDE),
 * then AVA_BLENDER, then the newest one installed, then one that was only
 * unpacked from a download. Nothing found → null, and the tool says so with a
 * link instead of failing quietly.
 *
 * Linux (checked 16 Dec 2026): the Snap is published with classic confinement,
 * so it works like any other. The Flatpak is sealed off: it has its own /tmp,
 * where Ava hands Blender its work, and reports a path that only exists inside
 * it. It is named, not used, the same as GIMP's.
 */

import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFile } from 'node:child_process';
import { CONFIG_PATH } from '../../core/constants.js';

export interface BlenderInstall {
  path: string;
  /** e.g. "5.2.2 LTS" — read from Blender itself, not from the folder name. */
  version: string;
  /** Where it was found: settings | env | detected | path. */
  source: 'settings' | 'env' | 'detected' | 'path';
}

export const BLENDER_DOWNLOAD_URL = 'https://www.blender.org/download/';

const EXE = process.platform === 'win32' ? 'blender.exe' : 'blender';

const WIN = process.platform === 'win32';
const MAC = process.platform === 'darwin';
const HOME = homedir;

const under = (dir: string, match: RegExp): string[] => {
  try { return readdirSync(dir).filter((n) => match.test(n)).map((n) => join(dir, n)); } catch { return []; }
};

/** The program inside a Mac app, or in an app one folder down ("Blender 5.2/Blender.app"). */
const macApps = (root: string): string[] => under(root, /^blender/i)
  .flatMap((p) => (/\.app$/i.test(p) ? [p] : under(p, /^blender.*\.app$/i)))
  .map((app) => join(app, 'Contents', 'MacOS', 'Blender'));

/** Where Blender is when it was installed: by its installer, a store or a package manager. */
function installedPlaces(): string[] {
  const home = HOME();
  if (WIN) {
    const roots = [...new Set([process.env.ProgramFiles, process.env['ProgramFiles(x86)'], 'C:\\Program Files', process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs')].filter((r): r is string => !!r))];
    const scoop = [process.env.SCOOP || join(home, 'scoop'), process.env.SCOOP_GLOBAL || join(process.env.ProgramData || 'C:\\ProgramData', 'scoop')];
    return [
      ...roots.flatMap((r) => under(join(r, 'Blender Foundation'), /./).map((d) => join(d, EXE))),
      ...roots.map((r) => join(r, 'Steam', 'steamapps', 'common', 'Blender', EXE)),
      ...scoop.flatMap((s) => under(join(s, 'apps'), /^blender/i).map((d) => join(d, 'current', EXE))),
    ];
  }
  if (MAC) {
    return [...macApps('/Applications'), ...macApps(join(home, 'Applications')),
      ...macApps(join(home, 'Library', 'Application Support', 'Steam', 'steamapps', 'common', 'Blender'))];
  }
  return ['/usr/bin/blender', '/usr/local/bin/blender', '/snap/bin/blender',
    ...['.steam/steam', '.local/share/Steam'].map((s) => join(home, s, 'steamapps', 'common', 'Blender', 'blender'))];
}

/**
 * Copies that were only unpacked: Blender's .zip (Windows) and .tar.xz (Linux),
 * or a Mac app left in Downloads. Their folders are named "blender-5.3.1-…".
 * Blender's own numbered folder beside the program must be there too, so a
 * stray file called blender.exe is never started.
 */
export function unpackedPlaces(roots?: string[]): string[] {
  const home = HOME();
  const places = roots ?? [
    home, ...['Downloads', 'Desktop', 'Documents', 'Apps', 'Applications', 'Programs', 'Tools', 'OneDrive/Desktop', 'OneDrive/Documents'].map((d) => join(home, d)),
    ...(WIN ? [process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs'), process.env.ProgramFiles, 'C:\\', 'C:\\Tools', 'C:\\Apps', 'C:\\Portable', 'D:\\', 'D:\\Tools', 'D:\\Apps', 'D:\\Portable'].filter((r): r is string => !!r) : []),
    ...(!WIN && !MAC ? ['/opt', join(home, '.local', 'opt'), join(home, 'opt')] : []),
  ];
  if (MAC) return places.flatMap(macApps);
  const real = (dir: string) => existsSync(join(dir, EXE)) && under(dir, /^\d+\.\d+$/).length > 0;
  // "Extract all" on Windows puts the folder inside another of the same name.
  return places.flatMap((r) => under(r, /^blender/i)).flatMap((d) => [d, ...under(d, /^blender/i)]).filter(real).map((d) => join(d, EXE));
}

function onPath(): string[] {
  return (process.env.PATH || '').split(WIN ? ';' : ':').filter(Boolean).map((d) => join(d, EXE));
}

/** A Flatpak Blender is on this Linux computer. */
const hasFlatpak = () => !WIN && !MAC
  && ['/var/lib/flatpak', join(HOME(), '.local', 'share', 'flatpak')].some((d) => existsSync(join(d, 'app', 'org.blender.Blender')));

/** What to say when there is no Blender Ava can use. */
export function blenderMissingMessage(flatpak = hasFlatpak()): string {
  if (flatpak) {
    return `Blender is installed here as a Flatpak. That version runs sealed off from the rest of the computer, so it can't reach the files Ava hands it. Install Blender from ${BLENDER_DOWNLOAD_URL} or as a Snap, and she'll pick it up.`;
  }
  return `Blender isn't installed on this computer, or Ava can't find it. It's free from ${BLENDER_DOWNLOAD_URL} If it's somewhere unusual, its path can be set in Settings.`;
}

/** "5.3" of "5.3.1 LTS", as numbers. */
const series = (v: string): [number, number] => { const [a, b] = v.split('.').map((n) => parseInt(n, 10) || 0); return [a, b ?? 0]; };
/** Files change between series (5.2 → 5.3), never inside one (5.3.0 → 5.3.1). */
export const olderSeries = (a: string, b: string): boolean => {
  const [x, y] = [series(a), series(b)];
  return x[0] !== y[0] ? x[0] < y[0] : x[1] < y[1];
};
/** Newest first, but a test build ("blender-5.4.0-alpha+main…") only after the finished ones. */
const testBuild = (b: BlenderInstall) => Number(/alpha|beta|candidate/i.test(b.path));
const newestFirst = (a: BlenderInstall, b: BlenderInstall) => testBuild(a) - testBuild(b) || b.version.localeCompare(a.version, undefined, { numeric: true });

const sameFile = (p: string) => { try { return realpathSync(p).toLowerCase(); } catch { return p.toLowerCase(); } };

/** Every Blender on this computer: installed ones first, newest first, then the same for unpacked ones. */
export async function allBlenders(): Promise<BlenderInstall[]> {
  const seen = new Set<string>();
  const found = ([[installedPlaces(), 'detected', 0], [onPath(), 'path', 0], [unpackedPlaces(), 'detected', 1]] as const)
    .flatMap(([paths, source, rank]) => paths.map((path) => ({ path, source, rank })))
    .filter(({ path }) => existsSync(path) && !seen.has(sameFile(path)) && !!seen.add(sameFile(path)));
  const versions = await Promise.all(found.map((f) => readBlenderVersion(f.path)));
  const working = found.flatMap(({ path, source, rank }, i) => (versions[i] ? [{ rank, install: { path, source, version: versions[i]! } }] : []));
  return working.sort((a, b) => a.rank - b.rank || newestFirst(a.install, b.install)).map((w) => w.install);
}

/** Ask Blender its version. Null when the file is not a working Blender. */
export function readBlenderVersion(exe: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(exe, ['-b', '--factory-startup', '--version'], { timeout: 30_000, windowsHide: true }, (err, stdout) => {
      if (err && !stdout) return resolve(null);
      const m = /Blender\s+(\d+\.\d+(?:\.\d+)?(?:\s+LTS)?)/.exec(String(stdout));
      resolve(m ? m[1] : null);
    });
  });
}

async function configuredPath(): Promise<string | undefined> {
  try {
    const cfg = JSON.parse(await readFile(CONFIG_PATH, 'utf-8')) as { preferences?: { blenderPath?: string } };
    return cfg.preferences?.blenderPath?.trim() || undefined;
  } catch {
    return undefined;
  }
}

let cached: { key: string; install: BlenderInstall | null } | null = null;

/**
 * Locate Blender. Cached per configured path, so changing the setting is
 * picked up on the next call without a restart.
 */
export async function findBlender(opts: { refresh?: boolean } = {}): Promise<BlenderInstall | null> {
  const configured = await configuredPath();
  const key = `${configured ?? ''}|${process.env.AVA_BLENDER ?? ''}`;
  if (!opts.refresh && cached?.key === key && cached.install) return cached.install;

  let install: BlenderInstall | null = null;
  for (const [path, source] of [[configured, 'settings'], [process.env.AVA_BLENDER, 'env']] as const) {
    if (!path || install || !existsSync(path)) continue;
    const version = await readBlenderVersion(path);
    if (version) install = { path, version, source };
  }
  install ??= (await allBlenders())[0] ?? null;
  cached = { key, install };
  return install;
}

/**
 * Save (or clear, with null) the Blender path the person chose in Settings.
 * Checked first — a path that isn't a working Blender is refused with a
 * reason, never saved. Lives in ~/.ava/config.json so the extension and the
 * IDE share it.
 */
export async function setBlenderPath(path: string | null): Promise<{ ok: boolean; install?: BlenderInstall | null; error?: string }> {
  const chosen = path?.trim() || null;
  if (chosen) {
    if (!existsSync(chosen)) return { ok: false, error: 'There is no file at that path.' };
    const version = await readBlenderVersion(chosen);
    if (!version) return { ok: false, error: 'That file did not answer as Blender. Pick blender.exe inside the Blender folder.' };
  }
  let cfg: Record<string, unknown> = {};
  try { cfg = JSON.parse(await readFile(CONFIG_PATH, 'utf-8')); } catch { /* none yet */ }
  const prefs = { ...((cfg.preferences as Record<string, unknown> | undefined) ?? {}) };
  if (chosen) prefs.blenderPath = chosen; else delete prefs.blenderPath;
  cfg.preferences = prefs;
  await mkdir(dirname(CONFIG_PATH), { recursive: true });
  const tmp = `${CONFIG_PATH}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(cfg, null, 2), 'utf-8');
  await rename(tmp, CONFIG_PATH);
  return { ok: true, install: await findBlender({ refresh: true }) };
}

/** What Settings shows: the Blender in use, and whether it was chosen by hand. */
export async function blenderStatus(): Promise<{ install: BlenderInstall | null; configured: string | null }> {
  return { install: await findBlender({ refresh: true }), configured: (await configuredPath()) ?? null };
}
