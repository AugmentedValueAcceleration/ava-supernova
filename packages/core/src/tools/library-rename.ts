import { readFile, rename, stat, writeFile, mkdir } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import { basename, extname, join, relative, resolve } from 'node:path';
import type { Tool, ToolResult, ToolExecutionContext, ToolRiskLevel } from './types.js';
import type { FunctionSchema } from '../providers/types.js';
import { creativeDir as defaultCreativeDir } from './blender/paths.js';
import { readLibrary, logoParts, KIND_LABEL, type Item } from './browse-library.js';

/**
 * Rename a piece in the Library (29 Nov 2026, his call: Ava suggests a name for
 * everything she makes, and changes it when they want another).
 *
 * Only the title in the Library's index (metadata.json) changes, exactly as the
 * Library page's own Rename does. Files keep their names, so every path already
 * handed out — to a project, a folder, a brand kit — stays valid.
 *
 * Older work that has no index entry (files saved before the index, a model
 * folder with no card) gets one, in the same shape the apps write, so the name
 * has somewhere to live and the piece shows in the Library under it.
 */

type Entry = Record<string, unknown> & { id?: string };

const VARIANT_LABEL = (v: string): string => v.split('-').map((w, i) => (i === 0 ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');

const norm = (p: string): string => resolve(p).toLowerCase();

/** Kind and design type for a file the apps never indexed, by the folder it sits in. */
function shapeFor(root: string, file: string): { kind: string; designType?: string } {
  const top = relative(root, file).replace(/\\/g, '/').split('/')[0];
  if (top === 'video') return { kind: 'video' };
  if (top === 'voice') return { kind: 'voice' };
  if (top === 'audio') return { kind: 'music' };
  if (top === 'sfx') return { kind: 'sfx' };
  if (top === 'icons') return { kind: 'image', designType: 'icon' };
  if (top === 'logos') return { kind: 'image', designType: 'logo' };
  return { kind: 'image', ...(top !== 'images' ? { designType: top } : {}) };
}

async function readIndex(file: string): Promise<Entry[] | null> {
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(await readFile(file, 'utf-8'));
    return Array.isArray(parsed) ? parsed : null;
  } catch { return null; }
}

async function writeIndex(root: string, items: Entry[]): Promise<void> {
  await mkdir(root, { recursive: true });
  const file = join(root, 'metadata.json');
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, JSON.stringify(items, null, 2), 'utf-8');
  await rename(tmp, file);
}

/** Find the piece they mean: by its id, its file path, or its current name. */
function findPiece(items: Item[], piece: string): Item | Item[] | null {
  const p = piece.trim();
  const byKey = items.find((i) => i.key === p || norm(i.main) === norm(p) || i.others.some((o) => norm(o) === norm(p)));
  if (byKey) return byKey;
  const low = p.toLowerCase();
  const exact = items.filter((i) => i.title.toLowerCase() === low);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return exact;
  const part = items.filter((i) => i.title.toLowerCase().includes(low));
  if (part.length === 1) return part[0];
  return part.length ? part : null;
}

export async function renameLibraryPiece(root: string, piece: string, name: string): Promise<{ ok: true; item: Item; was: string } | { ok: false; error: string }> {
  const index = await readIndex(join(root, 'metadata.json'));
  if (!index) return { ok: false, error: 'The Library index could not be read cleanly, so nothing was changed. Rename it on the Library page instead.' };

  const { items } = await readLibrary(root);
  const found = findPiece(items, piece);
  if (!found) return { ok: false, error: `Nothing in the Library matches "${piece}". Use browse_library to find its id.` };
  if (Array.isArray(found)) {
    return { ok: false, error: `More than one piece matches "${piece}": ${found.slice(0, 8).map((i) => `"${i.title}" (${KIND_LABEL[i.kind]}, id ${i.key})`).join('; ')}. Pass the id of the one they mean.` };
  }
  const item = found;
  const was = item.title;
  const now = new Date().toISOString();

  // A model or a GIMP design: one entry for the whole work folder.
  if (item.kind === 'model' || item.kind === 'design') {
    const entry = index.find((e) => e.id === item.key);
    if (entry) {
      entry.title = name;
      entry.updatedAt = now;
    } else {
      // A work folder with no card: key is "<blender|gimp|uploads>/<slug>".
      const [dir, slug] = item.key.split('/');
      const folder = join(root, dir, slug);
      const id = dir === 'gimp' ? `gimp_${slug}` : dir === 'uploads' ? `upload_${slug}` : `model_${slug}`;
      const kind = dir === 'gimp' ? 'gimp' : 'model';
      const files = [item.main, ...item.others].map((f) => relative(folder, f).replace(/\\/g, '/'));
      const preview = existsSync(join(folder, 'preview.png')) ? join(folder, 'preview.png') : item.main;
      const glb = item.main.toLowerCase().endsWith('.glb') ? relative(root, item.main).replace(/\\/g, '/') : undefined;
      let created = now;
      try { created = (await stat(folder)).mtime.toISOString(); } catch { /* keep now */ }
      index.unshift({
        id, kind, designType: kind,
        path: relative(root, preview).replace(/\\/g, '/'), absolutePath: preview,
        folder: `${dir}/${slug}`, absoluteFolder: folder,
        ...(glb ? { glb } : {}),
        files: existsSync(join(folder, 'preview.png')) ? [...files, 'preview.png'] : files,
        prompt: '', title: name, createdAt: created, updatedAt: now,
      });
    }
    await writeIndex(root, index);
    return { ok: true, item: { ...item, title: name }, was };
  }

  // Everything else is one file, or a logo set of one file per variant.
  const files = [item.main, ...item.others];
  for (const file of files) {
    const rel = relative(root, file).replace(/\\/g, '/');
    const lp = item.kind === 'logo' ? logoParts(basename(file, extname(file))) : null;
    const title = lp ? `${name} — ${VARIANT_LABEL(lp[1])}` : name;
    const entry = index.find((e) => (typeof e.absolutePath === 'string' && norm(e.absolutePath) === norm(file)) || e.path === rel);
    if (entry) {
      entry.title = title;
      continue;
    }
    let st;
    try { st = await stat(file); } catch { continue; }
    index.unshift({
      id: basename(file, extname(file)),
      ...shapeFor(root, file),
      path: rel, absolutePath: file,
      prompt: '', title,
      createdAt: st.mtime.toISOString(), bytes: st.size,
    });
  }
  await writeIndex(root, index);
  return { ok: true, item: { ...item, title: name }, was };
}

export class LibraryRenameTool implements Tool {
  readonly name = 'library_rename';
  readonly description = 'Rename a piece in the user\'s Library — what it is called there, not its file.';
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'library_rename',
    description:
      'Give a piece in their Library a new name: when they ask for one, or when they agree to a name you suggested. ' +
      'Only the name in the Library changes; its files keep their names, so paths already used in a project stay valid. ' +
      'A logo set is renamed as a whole. Works on older pieces that have no name yet, too.',
    parameters: {
      type: 'object',
      properties: {
        piece: {
          type: 'string',
          description: 'Which piece: its id or file path from browse_library, or its current name.',
        },
        name: {
          type: 'string',
          description: 'The new name: two to five words a person would use, e.g. "Dawn Co logo". Not a filename.',
        },
      },
      required: ['piece', 'name'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const piece = typeof args.piece === 'string' ? args.piece.trim() : '';
    const name = typeof args.name === 'string' ? args.name.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    if (!piece) return { success: false, output: 'Say which piece: its id or path from browse_library, or its current name.' };
    if (!name) return { success: false, output: 'The new name is empty.' };
    const root = typeof context.sharedState?.creativeDir === 'string' ? context.sharedState.creativeDir as string : defaultCreativeDir();
    if (!existsSync(root) || readdirSync(root).length === 0) return { success: false, output: 'Their Library is empty.' };
    const r = await renameLibraryPiece(root, piece, name);
    if (!r.ok) return { success: false, output: r.error };
    const set = r.item.kind === 'logo' ? ` (all ${1 + r.item.others.length} variants)` : '';
    return {
      success: true,
      output: `Renamed "${r.was}" to "${name}"${set} in their Library. Its files are unchanged.`,
      metadata: { id: r.item.key, name, was: r.was },
    };
  }
}
