import { readdir, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path';
import type { Tool, ToolResult, ToolExecutionContext, ToolRiskLevel } from './types.js';
import type { FunctionSchema } from '../providers/types.js';
import { creativeDir as defaultCreativeDir } from './blender/paths.js';
import { clipsLine, refreshLibraryClips, type LibraryClip } from '../creative/library-clips.js';
import { findFolder, folderPath, type LibraryFolder } from '../creative/library-folders.js';

/**
 * Browse what the user has made, so it can be used in their projects.
 *
 * Two places:
 *  1. The project: images/, public/, src/assets/ and so on. Paths come back
 *     relative to the project, ready to wire into code.
 *  2. The Library (the Creative Studio's store, ~/.ava/creative, shared by the
 *     extension and the IDE). Paths come back absolute.
 *
 * The Library is read as WORKS, not files (29 Nov 2026). Before this the tool
 * only knew image, video, audio and document extensions and listed raw files,
 * so 3D models (.glb/.blend/.fbx) and GIMP work (.xcf) were invisible, a logo
 * came back as seven unrelated SVGs, nothing had a name, and the 50-per-type
 * cap was already cutting the list short. Now:
 *  - the Library's own index (metadata.json) gives each work its title, prompt
 *    and files: a model is one entry with its .glb/.fbx/.blend, a GIMP work is
 *    one entry with its finals and .xcf sources;
 *  - logo variants are grouped into one logo set;
 *  - files on disk with no index entry (older work) are still listed;
 *  - the Library's folders are shown, and can be filtered by;
 *  - search, type filter and paging replace the silent cap.
 *
 * Read-only: folders.json is parsed directly rather than through readFolders(),
 * which tidies the file as it reads.
 */

export type Kind = 'image' | 'logo' | 'icon' | 'video' | 'audio' | 'model' | 'animation' | 'design' | 'document' | 'spreadsheet' | 'font';

const KINDS: Kind[] = ['image', 'logo', 'icon', 'video', 'audio', 'model', 'animation', 'design', 'document', 'spreadsheet', 'font'];

export const KIND_LABEL: Record<Kind, string> = {
  image: 'image', logo: 'logo', icon: 'icon', video: 'video', audio: 'audio',
  model: '3D model', animation: 'animation', design: 'GIMP design', document: 'document', spreadsheet: 'spreadsheet', font: 'font',
};

const EXT_KIND: Record<string, Kind> = {
  '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.gif': 'image', '.svg': 'image',
  '.webp': 'image', '.ico': 'image', '.bmp': 'image', '.avif': 'image',
  '.mp4': 'video', '.webm': 'video', '.mov': 'video',
  '.mp3': 'audio', '.wav': 'audio', '.ogg': 'audio', '.m4a': 'audio', '.flac': 'audio',
  '.glb': 'model', '.gltf': 'model', '.fbx': 'model', '.obj': 'model', '.blend': 'model',
  '.stl': 'model', '.usdz': 'model', '.usd': 'model', '.dae': 'model',
  '.xcf': 'design', '.psd': 'design',
  '.pdf': 'document', '.docx': 'document',
  '.xlsx': 'spreadsheet',
  '.ttf': 'font', '.otf': 'font', '.woff': 'font', '.woff2': 'font',
};

/** Where a project's assets usually live. */
const PROJECT_DIRS = ['images', '.ava/creative', 'public', 'src/assets', 'assets', 'static', 'media'];

/** Never assets: build output, and the working parts of a Studio work. */
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.next', '__pycache__', 'history', 'versions', 'scripts']);

/** Library subfolders that hold one work per subfolder. */
const WORK_ROOTS: Record<string, Kind> = { blender: 'model', gimp: 'design', uploads: 'model' };

const PAGE = 40;

export interface Item {
  /** Index id, logo group, work folder, or the file path: what folders point at, and what library_rename takes. */
  key: string;
  kind: Kind;
  title: string;
  prompt?: string;
  detail?: string;
  /** The file to use. Absolute in the Library, project-relative in the project. */
  main: string;
  /** Other files of the same work, same form as `main`. */
  others: string[];
  folders: string[];
  when: number;
  bytes?: number;
}

type Meta = Record<string, unknown> & { id?: string; kind?: string; designType?: string };

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

function size(n: number | undefined): string {
  if (typeof n !== 'number') return '';
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function kindOfMeta(m: Meta): Kind {
  const dt = (str(m.designType) ?? '').toLowerCase();
  const k = (str(m.kind) ?? '').toLowerCase();
  if (k === 'model' || dt === 'model') return 'model';
  if (k === 'animation') return 'animation';
  if (k === 'gimp' || dt === 'gimp') return 'design';
  if (dt === 'logo') return 'logo';
  if (dt === 'icon') return 'icon';
  if (k === 'video') return 'video';
  if (k === 'voice' || k === 'music' || k === 'sfx' || k === 'audio') return 'audio';
  const ext = extname(str(m.path) ?? '').toLowerCase();
  return EXT_KIND[ext] ?? 'image';
}

/** "logo_1793811750994_mono-dark" → ["logo_1793811750994", "mono-dark"]. */
export function logoParts(name: string): [string, string] | null {
  const m = /^(logo_\d+)_([a-z0-9-]+)$/i.exec(name);
  return m ? [m[1], m[2]] : null;
}

const timeOf = (v: unknown): number => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : 0;
};

async function listFiles(dir: string, depth = 0, out: string[] = []): Promise<string[]> {
  if (depth > 6) return out;
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name.startsWith('.') && e.name !== '.ava') continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) await listFiles(full, depth + 1, out);
    } else if (e.isFile() && EXT_KIND[extname(e.name).toLowerCase()]) {
      out.push(full);
    }
  }
  return out;
}

async function readJson<T>(file: string): Promise<T | null> {
  try { return JSON.parse(await readFile(file, 'utf-8')) as T; } catch { return null; }
}

/** One Studio work folder (a model or a GIMP design): what to use, and the rest. */
async function workFiles(folder: string, listed: string[] | undefined, kind: Kind): Promise<{ main: string; others: string[] }> {
  const all = listed && listed.length
    ? listed.map((f) => join(folder, f)).filter((f) => existsSync(f))
    : await listFiles(folder);
  const isPreview = (f: string) => basename(f).toLowerCase() === 'preview.png';
  let main: string | undefined;
  if (kind === 'model') {
    main = all.find((f) => /\.glb$/i.test(f)) ?? all.find((f) => /\.(gltf|fbx|obj)$/i.test(f)) ?? all.find((f) => /\.blend$/i.test(f));
  } else {
    // A GIMP work's finals are the pieces they signed off; finals.json names them.
    const finals = await readJson<unknown[]>(join(folder, 'finals.json'));
    const firstFinal = Array.isArray(finals) ? finals.find((f): f is string => typeof f === 'string') : undefined;
    if (firstFinal && existsSync(join(folder, firstFinal))) main = join(folder, firstFinal);
    main ??= all.find((f) => /[\\/]final[\\/]/i.test(f)) ?? all.find((f) => /\.png$/i.test(f) && !isPreview(f)) ?? all[0];
  }
  main ??= all.find(isPreview) ?? folder;
  return { main, others: all.filter((f) => f !== main && !isPreview(f)) };
}

/** Everything in the Library, as works. */
export async function readLibrary(root: string): Promise<{ items: Item[]; folders: LibraryFolder[] }> {
  const items: Item[] = [];
  const covered = new Set<string>();        // files already part of an item
  const coveredDirs = new Set<string>();    // work folders already read
  const norm = (p: string) => resolve(p).toLowerCase();

  await refreshLibraryClips(join(root, 'metadata.json')).catch(() => {});
  const meta = await readJson<unknown>(join(root, 'metadata.json'));
  const entries: Meta[] = Array.isArray(meta) ? meta.filter((m): m is Meta => !!m && typeof m === 'object') : [];
  // A logo is saved as one file per variant (logo_<n>_primary, _wordmark, …):
  // one set, with the primary as the file to use.
  const logos = new Map<string, Item>();
  const addLogo = (group: string, variant: string, file: string, when: number, title?: string, prompt?: string): void => {
    let set = logos.get(group);
    if (!set) {
      set = { key: group, kind: 'logo', title: 'Logo', main: file, others: [], folders: [], when };
      logos.set(group, set);
      items.push(set);
    } else if (variant === 'primary') {
      set.others.unshift(set.main);
      set.main = file;
    } else {
      set.others.push(file);
    }
    // Titles are saved per variant ("Acme — mono dark"); the set takes the name without it.
    if (title && set.title === 'Logo') {
      const v = variant.replace(/[^a-z0-9]+/gi, '[ _-]');
      set.title = title.replace(new RegExp(`\\s*[-–—(:]?\\s*${v}\\)?$`, 'i'), '').trim() || 'Logo';
    }
    if (prompt && !set.prompt) set.prompt = prompt;
    set.when = Math.max(set.when, when);
    set.detail = `${1 + set.others.length} variants`;
  };

  for (const m of entries) {
    const id = str(m.id);
    if (!id) continue;
    const kind = kindOfMeta(m);
    const when = timeOf(m.updatedAt) || timeOf(m.createdAt);
    const title = str(m.title);
    const prompt = str(m.prompt);

    const folderRel = str(m.folder);
    if ((kind === 'model' || kind === 'design') && folderRel) {
      const folder = str(m.absoluteFolder) && existsSync(String(m.absoluteFolder)) ? String(m.absoluteFolder) : join(root, folderRel);
      const files = Array.isArray(m.files) ? m.files.filter((f): f is string => typeof f === 'string') : undefined;
      const { main, others } = await workFiles(folder, files, kind);
      const bits: string[] = [];
      if (typeof m.triangles === 'number') bits.push(`${m.triangles.toLocaleString('en-GB')} triangles`);
      if (Array.isArray(m.sizeM) && m.sizeM.every((n) => typeof n === 'number')) bits.push(`${(m.sizeM as number[]).map((n) => +n.toFixed(2)).join(' × ')} m`);
      const clips = Array.isArray(m.clips) ? (m.clips as LibraryClip[]).filter((c) => c && typeof c.name === 'string' && typeof c.seconds === 'number') : [];
      if (clips.length) bits.push(`animations: ${clipsLine(clips)}`);
      coveredDirs.add(norm(folder));
      items.push({ key: id, kind, title: title ?? basename(folder), prompt, detail: bits.join(' · ') || undefined, main, others, folders: [], when, bytes: typeof m.bytes === 'number' ? m.bytes : undefined });
      continue;
    }

    if (kind === 'animation') {
      // A clip on a game skeleton, with its own card: its engine file first, then the model it was made on.
      const at = (rel: unknown) => (str(rel) ? join(root, String(rel)) : undefined);
      const files = [at(m.fbx), at(m.glb), at(m.path)].filter((f): f is string => !!f && existsSync(f));
      if (!files.length) continue;
      const bits = [`on ${str(m.ofTitle) ?? 'a model'}`];
      if (typeof m.seconds === 'number') bits.push(`${+m.seconds.toFixed(2)} s`);
      bits.push(m.loop ? 'loops' : 'plays once');
      if (str(m.skeleton)) bits.push(`${m.skeleton} skeleton`);
      if (typeof m.travelM === 'number' && m.travelM > 0) bits.push(`moves ${+m.travelM.toFixed(2)} m forward (root motion)`);
      if (str(m.cameFrom)) bits.push(`brought in from ${m.cameFrom}`);
      items.push({ key: id, kind, title: title ?? 'Animation', prompt, detail: bits.join(' · '), main: files[0], others: files.slice(1), folders: [], when, bytes: typeof m.bytes === 'number' ? m.bytes : undefined });
      continue;
    }

    const abs = str(m.absolutePath) && existsSync(String(m.absolutePath)) ? String(m.absolutePath) : str(m.path) ? join(root, String(m.path)) : undefined;
    if (!abs) continue;
    covered.add(norm(abs));
    const lp = logoParts(id);
    if (lp) { addLogo(lp[0], lp[1], abs, when, title, prompt); continue; }
    items.push({ key: id, kind, title: title ?? (prompt ? prompt.slice(0, 60) : basename(abs)), prompt, main: abs, others: [], folders: [], when, bytes: typeof m.bytes === 'number' ? m.bytes : undefined });
  }

  // Work folders with no index entry: one item per folder.
  for (const [dir, kind] of Object.entries(WORK_ROOTS)) {
    let subs;
    try { subs = await readdir(join(root, dir), { withFileTypes: true }); } catch { continue; }
    for (const s of subs) {
      if (!s.isDirectory() || s.name.startsWith('.')) continue;
      const folder = join(root, dir, s.name);
      if (coveredDirs.has(norm(folder))) continue;
      const { main, others } = await workFiles(folder, undefined, kind);
      if (main === folder) continue; // nothing usable in it
      let when = 0;
      try { when = (await stat(folder)).mtimeMs; } catch { /* keep 0 */ }
      coveredDirs.add(norm(folder));
      items.push({ key: `${dir}/${s.name}`, kind, title: s.name.replace(/[-_]+/g, ' '), main, others, folders: [], when });
    }
  }

  // Loose files with no index entry (older work): logos grouped, the rest one each.
  for (const file of await listFiles(root)) {
    const n = norm(file);
    if (covered.has(n)) continue;
    if ([...coveredDirs].some((d) => n.startsWith(d + '\\') || n.startsWith(d + '/'))) continue;
    const rel = relative(root, file).replace(/\\/g, '/');
    const top = rel.split('/')[0];
    if (WORK_ROOTS[top]) continue;
    let st;
    try { st = await stat(file); } catch { continue; }
    const name = basename(file, extname(file));
    const lp = logoParts(name);
    if (lp) { addLogo(lp[0], lp[1], file, st.mtimeMs); continue; }
    const kind: Kind = top === 'icons' ? 'icon' : top === 'logos' ? 'logo' : EXT_KIND[extname(file).toLowerCase()] ?? 'image';
    items.push({ key: file, kind, title: basename(file), main: file, others: [], folders: [], when: st.mtimeMs, bytes: st.size });
  }

  // Folders: which work sits in which, by the same references the Library uses.
  const raw = await readJson<{ folders?: unknown }>(join(root, 'folders.json'));
  const folders: LibraryFolder[] = Array.isArray(raw?.folders)
    ? (raw!.folders as LibraryFolder[]).filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string' && Array.isArray(f.members))
    : [];
  const byKey = new Map(items.map((i) => [i.key, i]));
  for (const f of folders) {
    const name = folderPath(folders, f);
    for (const mem of f.members) {
      const ref = String(mem?.ref ?? '');
      const it = ref.startsWith('creative:') ? byKey.get(ref.slice(9)) ?? byKey.get(logoParts(ref.slice(9))?.[0] ?? '')
        : ref.startsWith('logo:') ? byKey.get(ref.slice(5))
        : undefined;
      if (it && !it.folders.includes(name)) it.folders.push(name);
    }
  }

  items.sort((a, b) => b.when - a.when);
  return { items, folders };
}

async function readProject(cwd: string, dirs: string[]): Promise<Item[]> {
  const out: Item[] = [];
  for (const d of dirs) {
    for (const file of await listFiles(join(cwd, d))) {
      let st;
      try { st = await stat(file); } catch { continue; }
      const rel = relative(cwd, file).replace(/\\/g, '/');
      out.push({ key: rel, kind: EXT_KIND[extname(file).toLowerCase()] ?? 'image', title: rel, main: rel, others: [], folders: [], when: st.mtimeMs, bytes: st.size });
    }
  }
  return out;
}

function matches(it: Item, words: string[]): boolean {
  if (!words.length) return true;
  const hay = [it.title, it.prompt, it.key, it.kind, KIND_LABEL[it.kind], it.detail, ...it.folders, basename(it.main), ...it.others.map((o) => basename(o))]
    .filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}

function describe(it: Item, inProject: boolean): string {
  const head = [KIND_LABEL[it.kind], it.detail, it.bytes ? size(it.bytes) : '', it.when ? new Date(it.when).toISOString().slice(0, 10) : '']
    .filter(Boolean).join(' · ');
  const lines = [`• ${inProject ? it.main : it.title} (${head})`];
  if (it.folders.length) lines.push(`  in folder: ${it.folders.map((f) => `"${f}"`).join(', ')}`);
  if (it.prompt && it.prompt !== it.title) lines.push(`  made from: ${it.prompt.length > 140 ? it.prompt.slice(0, 140) + '…' : it.prompt}`);
  if (!inProject) lines.push(`  use: ${it.main}`);
  // The handle library_rename takes. A loose file's handle is its path, already shown.
  if (!inProject && it.key !== it.main) lines.push(`  id: ${it.key}`);
  if (it.others.length) {
    const shown = it.others.slice(0, 10).map((o) => (inProject ? o : basename(o)));
    lines.push(`  also: ${shown.join(', ')}${it.others.length > 10 ? ` … and ${it.others.length - 10} more` : ''}`);
  }
  return lines.join('\n');
}

export class BrowseLibraryTool implements Tool {
  readonly name = 'browse_library';
  readonly description = 'Find what the user has already made — in their Library (images, logos, icons, video, voice and music, 3D models, GIMP designs) and in the open project — with each piece\'s name, folder and real file path, so it can be used in their work.';
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'browse_library',
    description:
      'Find what the user has already made, so it can be used: everything in their Library (made in the Creative Studio or brought in: ' +
      'images, logos, icons, video, voice and music, 3D models with their .glb/.fbx/.blend files, GIMP designs with their finals and .xcf sources) ' +
      'and the assets already in the open project. Each piece comes back with its name, what it was made from, its folders and its real file path. ' +
      'Use it whenever a project or plan needs an asset, and before suggesting that something be made: making new media costs the user money, ' +
      'reusing what they own does not. Never invent or guess a filename; take the path from here. ' +
      'Library paths are absolute and outside the project, so copy a file into the project to use it there. ' +
      'Narrow with query (words in the name, prompt or folder), type, or folder; results come in pages of 40, so pass offset for the next page.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Words to look for in the name, what it was made from, its files or its folder, e.g. "crate" or "dawnsets logo".',
        },
        type: {
          type: 'string',
          enum: ['all', ...KINDS],
          description: 'Only this kind. model = 3D models; animation = a character\'s clips that have cards of their own; design = GIMP work. Default: all.',
        },
        folder: {
          type: 'string',
          description: 'Only what is in this Library folder (its name, or a path like "Pack / Icons"); includes its subfolders.',
        },
        where: {
          type: 'string',
          enum: ['both', 'library', 'project'],
          description: 'Look in the Library, the open project, or both. Default: both.',
        },
        offset: {
          type: 'number',
          description: 'Skip this many results, for the next page. Default 0.',
        },
        directory: {
          type: 'string',
          description: 'Scan one directory of the project (relative to its root) instead of the usual asset folders.',
        },
      },
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const type = typeof args.type === 'string' && (KINDS as string[]).includes(args.type) ? args.type as Kind : null;
    const words = String(args.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const where = args.where === 'library' || args.where === 'project' ? args.where : 'both';
    const offset = Math.max(0, Math.floor(Number(args.offset) || 0));
    const dirArg = typeof args.directory === 'string' && args.directory.trim() ? args.directory.trim() : undefined;
    const root = typeof context.sharedState?.creativeDir === 'string' ? context.sharedState.creativeDir as string : defaultCreativeDir();

    if (dirArg && (isAbsolute(dirArg) || relative(context.cwd, resolve(context.cwd, dirArg)).startsWith('..'))) {
      return { success: false, output: 'directory must be a folder inside the project.' };
    }

    const lib = where !== 'project' && !dirArg ? await readLibrary(root) : { items: [], folders: [] };
    const project = where !== 'library' ? await readProject(context.cwd, dirArg ? [dirArg] : PROJECT_DIRS) : [];

    let libItems = lib.items;
    if (typeof args.folder === 'string' && args.folder.trim()) {
      const f = findFolder(lib.folders, args.folder);
      if (!f) {
        const names = lib.folders.map((x) => `"${folderPath(lib.folders, x)}"`).join(', ');
        return { success: true, output: `There is no Library folder called "${args.folder}".${names ? ` The folders are: ${names}.` : ' The Library has no folders yet.'}` };
      }
      const under = new Set<string>();
      const walk = (id: string) => { under.add(folderPath(lib.folders, lib.folders.find((x) => x.id === id)!)); for (const c of lib.folders.filter((x) => x.parentId === id)) walk(c.id); };
      walk(f.id);
      libItems = libItems.filter((i) => i.folders.some((n) => under.has(n)));
    }
    const pick = (list: Item[]) => list.filter((i) => (!type || i.kind === type) && matches(i, words));
    const libHits = pick(libItems);
    const projHits = typeof args.folder === 'string' && args.folder.trim() ? [] : pick(project);

    const total = libHits.length + projHits.length;
    const what = [type ? KIND_LABEL[type] : '', words.length ? `matching "${words.join(' ')}"` : ''].filter(Boolean).join(' ');
    if (total === 0) {
      const looked = [where !== 'project' && !dirArg ? 'the Library' : '', where !== 'library' ? (dirArg ? `the project's ${dirArg}` : 'the project\'s asset folders') : ''].filter(Boolean).join(' and ');
      return { success: true, output: `Nothing ${what || 'made yet'} in ${looked}.`, metadata: { totalAssets: 0 } };
    }

    // One page across both lists: the Library first, then the project.
    const all = [...libHits.map((i) => ({ i, p: false })), ...projHits.map((i) => ({ i, p: true }))];
    const page = all.slice(offset, offset + PAGE);
    let out = '';
    const libPage = page.filter((x) => !x.p);
    const projPage = page.filter((x) => x.p);
    if (libPage.length) {
      out += `In their Library — ${libHits.length} piece${libHits.length === 1 ? '' : 's'}${what ? ` ${what}` : ''}. These live outside the project, so the paths are absolute: copy a file into the project to use it there.\n`;
      if (lib.folders.length && offset === 0 && !args.folder) {
        out += `Folders: ${lib.folders.map((f) => `"${folderPath(lib.folders, f)}" (${f.members.length})${f.note ? ` — ${f.note}` : ''}`).join('; ')}\n`;
      }
      out += '\n' + libPage.map((x) => describe(x.i, false)).join('\n') + '\n\n';
    }
    if (projPage.length) {
      out += `In the project — ${projHits.length} file${projHits.length === 1 ? '' : 's'}${what ? ` ${what}` : ''}. Paths are project-relative; use them as they are.\n\n`;
      out += projPage.map((x) => describe(x.i, true)).join('\n') + '\n\n';
    }
    const shownTo = offset + page.length;
    if (shownTo < total) out += `Showing ${offset + 1}–${shownTo} of ${total}. For more, call again with offset ${shownTo}, or narrow it with query, type or folder.\n`;
    else if (offset > 0) out += `Showing ${offset + 1}–${shownTo} of ${total}; that is the end.\n`;

    const byType: Record<string, number> = {};
    for (const x of all) byType[x.i.kind] = (byType[x.i.kind] ?? 0) + 1;
    return {
      success: true,
      output: out.trimEnd(),
      metadata: { totalAssets: total, projectAssets: projHits.length, studioAssets: libHits.length, byType },
    };
  }
}
