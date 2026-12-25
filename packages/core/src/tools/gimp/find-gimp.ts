/**
 * Find GIMP's console build on this machine — the one that runs with no window.
 *
 * Order: the path chosen in Settings (`preferences.gimpPath`, shared by the
 * extension and the IDE), then AVA_GIMP, then the usual install places, then
 * PATH. GIMP 3 only: its Python API is a different world from 2.10's.
 */

import { existsSync, readdirSync } from 'node:fs';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { join, dirname, basename } from 'node:path';
import { homedir } from 'node:os';
import { execFile } from 'node:child_process';
import { CONFIG_PATH } from '../../core/constants.js';

export interface GimpInstall {
  /** gimp-console — what Ava runs. */
  path: string;
  /** The windowed GIMP beside it — what the person opens their work in. */
  appPath: string;
  version: string;
  source: 'settings' | 'env' | 'detected' | 'path';
}

export const GIMP_DOWNLOAD_URL = 'https://www.gimp.org/downloads/';

const WIN = process.platform === 'win32';

const newestFirst = (a: string, b: string) => b.localeCompare(a, undefined, { numeric: true });

/**
 * What to run in a folder: the versioned console (gimp-console-3.2.exe), newest
 * first. Where a build has no console beside it (a macOS app may not), GIMP
 * itself, which runs with no window when given -i, as every run is. Either way
 * nothing is used until it answers --version as GIMP 3.
 */
function consoleIn(binDir: string): string | null {
  if (!existsSync(binDir)) return null;
  let names: string[];
  try { names = readdirSync(binDir); } catch { return null; }
  const pick = (re: RegExp) => names.filter((n) => re.test(n)).sort(newestFirst)[0];
  const found = pick(/^gimp-console(-\d+(\.\d+)*)?(\.exe)?$/i) ?? pick(/^gimp(-\d+(\.\d+)*)?(\.exe)?$/i);
  return found ? join(binDir, found) : null;
}

/** Folders under root whose names match, newest version first. */
function subdirs(root: string, re: RegExp): string[] {
  try { return readdirSync(root).filter((d) => re.test(d)).sort(newestFirst).map((d) => join(root, d)); } catch { return []; }
}

/**
 * The usual places GIMP is installed (Phase 6, 14 Dec 2026): Windows per-user
 * and all-users installs, Program Files (x86), and Scoop (per-user and global);
 * macOS apps in /Applications or ~/Applications under any name (GIMP.app,
 * GIMP-3.2.app ...); Linux system and local installs.
 */
export function gimpInstallDirs(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string[] {
  const dirs: string[] = [];
  if (platform === 'win32') {
    const roots = [env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs'), env.ProgramFiles, 'C:\\Program Files', env['ProgramFiles(x86)'], 'C:\\Program Files (x86)']
      .filter((r): r is string => !!r);
    for (const root of new Set(roots)) for (const f of subdirs(root, /^GIMP/i)) dirs.push(join(f, 'bin'));
    for (const scoop of new Set([env.SCOOP || join(home, 'scoop'), env.SCOOP_GLOBAL || 'C:\\ProgramData\\scoop'])) {
      dirs.push(join(scoop, 'apps', 'gimp', 'current', 'bin'));
    }
  } else if (platform === 'darwin') {
    for (const root of ['/Applications', join(home, 'Applications')]) {
      for (const app of subdirs(root, /^GIMP.*\.app$/i)) dirs.push(join(app, 'Contents', 'MacOS'));
    }
  } else {
    dirs.push('/usr/bin', '/usr/local/bin', join(home, '.local', 'bin'));
  }
  return dirs;
}

/**
 * Flatpak and Snap GIMP (Phase 6, 14 Dec 2026). Both run GIMP sealed off: its
 * own temp folder, where Ava hands it each job, and (Snap) no hidden folders in
 * home, where her work lives in ~/.ava. Ava doesn't use them; if one is all
 * there is, she says why and what to install instead. Not run: these are
 * folder checks, so they can be tested off Linux.
 */
export type SandboxedGimp = 'flatpak' | 'snap';

/** A path inside a Snap or Flatpak (Ubuntu puts /snap/bin on PATH). */
export function isSandboxedPath(p: string): boolean {
  const s = p.replace(/\\/g, '/');
  return s.startsWith('/snap/') || s.includes('/flatpak/');
}

export function findSandboxedGimp(platform: NodeJS.Platform = process.platform, home: string = homedir(), exists: (p: string) => boolean = existsSync): SandboxedGimp | null {
  if (platform !== 'linux') return null;
  const flatpak = ['/var/lib/flatpak/app/org.gimp.GIMP', join(home, '.local', 'share', 'flatpak', 'app', 'org.gimp.GIMP')];
  if (flatpak.some(exists)) return 'flatpak';
  if (['/snap/gimp', '/snap/bin/gimp'].some(exists)) return 'snap';
  return null;
}

/** What to say when no usable GIMP is found. */
export function gimpMissingMessage(sandboxed: SandboxedGimp | null = findSandboxedGimp()): string {
  if (sandboxed) {
    const kind = sandboxed === 'flatpak' ? 'a Flatpak' : 'a Snap';
    return `GIMP is installed here as ${kind}. That version runs sealed off from the rest of the computer, so it can't reach the files Ava hands it, and she can't work with it. Install GIMP 3 from your Linux's own software source or from ${GIMP_DOWNLOAD_URL}, and she'll pick it up.`;
  }
  return `GIMP 3 isn't installed on this computer, or Ava can't find it. It's free from ${GIMP_DOWNLOAD_URL} — if it's somewhere unusual, its path can be set in Settings.`;
}

function detected(): string[] {
  return gimpInstallDirs().map(consoleIn).filter((p): p is string => !!p);
}

function onPath(): string | null {
  for (const d of (process.env.PATH || '').split(WIN ? ';' : ':')) {
    if (!d || isSandboxedPath(d)) continue;
    const hit = consoleIn(d);
    if (hit) return hit;
  }
  return null;
}

/** Ask GIMP its version. Null unless it answers as GIMP 3 or newer. */
export function readGimpVersion(exe: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(exe, ['--version'], { timeout: 30_000, windowsHide: true }, (_err, stdout) => {
      const m = /version\s+(\d+)\.(\d+)(?:\.(\d+))?/i.exec(String(stdout));
      if (!m || Number(m[1]) < 3) return resolve(null);
      resolve(m.slice(1).filter(Boolean).join('.'));
    });
  });
}

/** The windowed GIMP beside a console build. */
function windowedBeside(consolePath: string): string {
  const name = basename(consolePath).replace(/^gimp-console/i, 'gimp');
  const beside = join(dirname(consolePath), name);
  return existsSync(beside) ? beside : consolePath;
}

async function configuredPath(): Promise<string | undefined> {
  try {
    const cfg = JSON.parse(await readFile(CONFIG_PATH, 'utf-8')) as { preferences?: { gimpPath?: string } };
    return cfg.preferences?.gimpPath?.trim() || undefined;
  } catch {
    return undefined;
  }
}

let cached: { key: string; install: GimpInstall | null } | null = null;

export async function findGimp(opts: { refresh?: boolean } = {}): Promise<GimpInstall | null> {
  const configured = await configuredPath();
  const key = `${configured ?? ''}|${process.env.AVA_GIMP ?? ''}`;
  // Only a GIMP that was found is remembered: someone who installs it now can carry on without a restart.
  if (!opts.refresh && cached?.key === key && cached.install) return cached.install;

  const tries: Array<{ path: string; source: GimpInstall['source'] }> = [];
  if (configured) tries.push({ path: configured, source: 'settings' });
  if (process.env.AVA_GIMP) tries.push({ path: process.env.AVA_GIMP, source: 'env' });
  for (const p of detected()) tries.push({ path: p, source: 'detected' });
  const fromPath = onPath();
  if (fromPath) tries.push({ path: fromPath, source: 'path' });

  let install: GimpInstall | null = null;
  for (const t of tries) {
    if (!existsSync(t.path) || isSandboxedPath(t.path)) continue;
    // Someone may pick gimp.exe in Settings; use the console beside it.
    const exe = consoleIn(dirname(t.path)) ?? t.path;
    const version = await readGimpVersion(exe);
    if (version) { install = { path: exe, appPath: windowedBeside(exe), version, source: t.source }; break; }
  }
  cached = { key, install };
  return install;
}

/** Save (or clear, with null) the path chosen in Settings. Checked first. */
export async function setGimpPath(path: string | null): Promise<{ ok: boolean; install?: GimpInstall | null; error?: string }> {
  const chosen = path?.trim() || null;
  if (chosen) {
    if (!existsSync(chosen)) return { ok: false, error: 'There is no file at that path.' };
    if (isSandboxedPath(chosen)) return { ok: false, error: gimpMissingMessage(chosen.replace(/\\/g, '/').startsWith('/snap/') ? 'snap' : 'flatpak') };
    const exe = consoleIn(dirname(chosen)) ?? chosen;
    if (!(await readGimpVersion(exe))) return { ok: false, error: 'That did not answer as GIMP 3. Pick gimp.exe inside the GIMP 3 bin folder.' };
  }
  let cfg: Record<string, unknown> = {};
  try { cfg = JSON.parse(await readFile(CONFIG_PATH, 'utf-8')); } catch { /* none yet */ }
  const prefs = { ...((cfg.preferences as Record<string, unknown> | undefined) ?? {}) };
  if (chosen) prefs.gimpPath = chosen; else delete prefs.gimpPath;
  cfg.preferences = prefs;
  await mkdir(dirname(CONFIG_PATH), { recursive: true });
  const tmp = `${CONFIG_PATH}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(cfg, null, 2), 'utf-8');
  await rename(tmp, CONFIG_PATH);
  return { ok: true, install: await findGimp({ refresh: true }) };
}

export async function gimpStatus(): Promise<{ install: GimpInstall | null; configured: string | null; note: string | null }> {
  const install = await findGimp({ refresh: true });
  const sandboxed = install ? null : findSandboxedGimp();
  return { install, configured: (await configuredPath()) ?? null, note: sandboxed ? gimpMissingMessage(sandboxed) : null };
}
