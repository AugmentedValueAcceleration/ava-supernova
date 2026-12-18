/**
 * Their own art in the Blender room (Phase 4, 16 Dec 2026): pictures, textures
 * and models they add with "Add your art" are copied into the model's
 * references/ folder, where her scripts can use them (ava_bring_in) and she can
 * look at them (design_look_at_art). Only their own button adds anything.
 */

import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import type { Tool, ToolExecutionContext, ToolResult, ToolRiskLevel } from '../types.js';
import type { FunctionSchema } from '../../providers/types.js';
import { appendMaking, beforeChange, libraryOrigin } from '../making-record.js';
import { modelsDir, modelSlug } from './paths.js';
import { findBlender, blenderMissingMessage } from './find-blender.js';
import { lookAtArt } from './looks.js';
import { readFoundPictures, FOUND_DIR } from './found-pictures.js';

/** What the file dialog offers. */
export const ART_PICTURES = ['png', 'jpg', 'jpeg', 'webp'];
export const ART_TEXTURES = ['tga', 'exr', 'hdr'];
export const ART_MODELS = ['glb', 'fbx', 'obj'];
export const MODEL_ART_TYPES = [...ART_PICTURES, ...ART_TEXTURES, ...ART_MODELS];
const MAX_PICTURE = 50 * 1024 * 1024;
const MAX_MODEL = 200 * 1024 * 1024;

const kindOf = (file: string): 'picture' | 'texture' | 'model' | null => {
  const ext = extname(file).slice(1).toLowerCase();
  return ART_PICTURES.includes(ext) ? 'picture' : ART_TEXTURES.includes(ext) ? 'texture' : ART_MODELS.includes(ext) ? 'model' : null;
};
const safeName = (file: string) => basename(file).replace(/[^\w.-]+/g, '-').replace(/^[.-]+/, '') || 'art';

/** Their art, relative to references/. An .obj's material and textures are part of it, not listed. */
export async function listModelReferences(slug: string): Promise<string[]> {
  const home = join(modelsDir(), slug, 'references');
  const out: string[] = [];
  for (const e of await readdir(home, { withFileTypes: true }).catch(() => [])) {
    if (e.isFile() && kindOf(e.name)) out.push(e.name);
    else if (e.isDirectory()) {
      for (const f of await readdir(join(home, e.name)).catch(() => [] as string[])) if (kindOf(f) === 'model') out.push(`${e.name}/${f}`);
    }
  }
  return out.sort();
}

/**
 * An .obj is text that names its materials (.mtl), which name their pictures.
 * Only files that really sit beside it, or under it, come along.
 */
async function objParts(source: string): Promise<string[]> {
  const home = dirname(source);
  const beside = (name: string): string | null => {
    const full = resolve(home, name.trim().replace(/\\/g, '/'));
    if (full.startsWith(home + sep) && existsSync(full)) return full;
    const flat = join(home, basename(name.trim().replace(/\\/g, '/')));  // often an absolute path from another computer
    return basename(flat) && existsSync(flat) ? flat : null;
  };
  const out: string[] = [];
  const obj = await readFile(source, 'utf-8');
  for (const [, name] of obj.matchAll(/^\s*mtllib\s+(.+)$/gm)) {
    const mtl = beside(name);
    if (!mtl) continue;
    out.push(mtl);
    for (const [, rest] of (await readFile(mtl, 'utf-8')).matchAll(/^\s*(?:map_\w+|bump|disp|decal|norm|refl)\s+(.+)$/gim)) {
      // Settings may come before the name ("-bm 1.0 wood.png"); the name itself may hold spaces.
      const words = rest.trim().split(/\s+/);
      for (let i = 0; i < words.length; i++) {
        const hit = beside(words.slice(i).join(' '));
        if (hit && kindOf(hit) && kindOf(hit) !== 'model') { out.push(hit); break; }
      }
    }
  }
  return [...new Set(out)];
}

/** A file they picked themselves in the Add your art dialog. */
export async function addModelReference(slug: string, source: string): Promise<{ ok: true; file: string } | { ok: false; error: string }> {
  const work = join(modelsDir(), slug);
  if (modelSlug(slug) !== slug || !existsSync(work)) return { ok: false, error: 'That model could not be found.' };
  const kind = kindOf(source);
  if (!kind) return { ok: false, error: 'Use a picture (PNG, JPEG, WebP, TGA, EXR, HDR) or a model (GLB, FBX, OBJ).' };
  const size = (await stat(source).catch(() => null))?.size;
  if (size === undefined) return { ok: false, error: 'That file could not be read.' };
  if (size > (kind === 'model' ? MAX_MODEL : MAX_PICTURE)) return { ok: false, error: kind === 'model' ? 'That model is over 200 MB.' : 'That picture is over 50 MB.' };

  let file = safeName(source);
  const home = join(work, 'references');
  const parts = extname(source).toLowerCase() === '.obj' ? await objParts(source).catch(() => []) : [];
  if (parts.length) {
    // Its material and textures stay where the .obj expects them.
    const folder = file.slice(0, -4) || 'model';
    await rm(join(home, folder), { recursive: true, force: true });
    for (const p of parts) {
      if ((await stat(p)).size > MAX_PICTURE) continue;
      const to = join(home, folder, relative(dirname(source), p));
      await mkdir(dirname(to), { recursive: true });
      await copyFile(p, to);
    }
    file = `${folder}/${file}`;
  } else {
    await mkdir(home, { recursive: true });
  }
  await copyFile(source, join(home, file));
  await beforeChange(work, 'blender');
  await appendMaking(work, { event: 'brought_in', by: 'person', tool: 'blender', file: `references/${file}`, original: basename(source), ...(await libraryOrigin(source)) });
  return { ok: true, file: `references/${file}` };
}

// ── design_look_at_art ───────────────────────────────────────────────────────

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
/** Past this a picture is shown smaller, through Blender. */
const SEND_AS_IS = 4 * 1024 * 1024;

export class DesignLookAtArtTool implements Tool {
  readonly name = 'design_look_at_art';
  readonly description = 'See the pictures and models they added to a 3D model with "Add your art".';
  // Reads their art and takes a picture of it; changes nothing.
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;
  readonly schema: FunctionSchema = {
    name: 'design_look_at_art',
    description:
      'SEE what they added to a 3D model with "Add your art": a picture as it is, or a model (.glb, .fbx, .obj) from six sides with its real size, triangles and parts. ' +
      'Do this before you use it or say anything about it. Without `file` you get the list. Use it in the build with ava_bring_in(). ' +
      'Pictures you found with design_find_references are here too, as "found/<file>", to look at again.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The model\'s name.' },
        file: { type: 'string', description: 'One file from the list, e.g. "front.png" or "chair.glb".' },
      },
      required: ['name'],
    },
  };

  async execute(args: Record<string, unknown>, context?: ToolExecutionContext): Promise<ToolResult> {
    const name = String(args.name ?? '').trim();
    const slug = modelSlug(name);
    const dir = join(modelsDir(), slug);
    if (!slug || !existsSync(dir)) return { success: false, output: `There is no model called "${name}".` };
    const theirs = await listModelReferences(slug);
    const found = (await readFoundPictures(slug)).map((p) => `${FOUND_DIR}/${p.file}`);
    const have = [...theirs, ...found];
    if (!have.length) return { success: true, output: `They haven't added any art to "${name}" yet. They can, with "Add your art" in the room.` };
    const asked = String(args.file ?? '').trim().replace(/\\/g, '/').replace(/^references\//, '');
    const file = asked ? have.find((f) => f.toLowerCase() === asked.toLowerCase()) ?? have.find((f) => basename(f).toLowerCase() === asked.toLowerCase()) : have.length === 1 ? have[0] : undefined;
    if (!file) {
      return { success: !asked, output: `${asked ? `There is no "${asked}" in their art. ` : ''}Their art for "${name}": ${theirs.join(', ') || 'none yet'}.${found.length ? ` Pictures you found: ${found.join(', ')}.` : ''} Ask for one with \`file\`.` };
    }
    const path = join(dir, 'references', file);
    const mime = MIME[extname(file).slice(1).toLowerCase()];
    if (mime && (await stat(path)).size <= SEND_AS_IS) {
      return { success: true, output: `${file.startsWith(`${FOUND_DIR}/`) ? 'A picture you found' : 'Their art'}: ${file}. Say what you see in it that matters for this model.`, metadata: { base64_image: (await readFile(path)).toString('base64'), mime_type: mime } };
    }
    const blender = await findBlender();
    if (!blender) return { success: false, output: `${file} can't be shown. ${blenderMissingMessage()}` };
    const seen = await lookAtArt(blender.path, dir, file, kindOf(file) === 'model', context?.signal);
    if (!seen.image) return { success: false, output: `${file} could not be opened${seen.said ? `: ${seen.said}` : ''}. Tell them plainly; don't guess what is in it.` };
    return {
      success: true,
      output: kindOf(file) === 'model'
        ? `Their art: ${file}, from six sides (front, right side, from behind; back, top, underneath).\n${seen.said}\nJudge its size and its way round before you use it. In the build: ava_bring_in("${file}"), or with as_guide=True to build against it.`
        : `Their art: ${file}, shown smaller here. ${seen.said}`,
      metadata: { base64_image: seen.image, mime_type: 'image/png' },
    };
  }
}
