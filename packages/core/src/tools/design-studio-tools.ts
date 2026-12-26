import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { imagesDir, modelSlug, modelsDir } from './blender/paths.js';
import { readImageFinals } from './gimp/build-image.js';
import { logoSetsIn } from '../creative/icon-sizes.js';
import { loadFreshDesignContext } from '../agent/design-reinjection.js';
import { missingFonts, missingFontsNote, oneWeightNote } from './design-fonts.js';
import { BRAND_KIT_KINDS, saveFileToKit, type BrandLogoSlot, knownProjects, projectKey, proposeBrandKit, brandKitSummary, checkPairings, kitPieceDefs, setBrandPiece, type BrandKitKind, type BrandPieceState, createBrandKit, deleteBrandKit, kitForProject, linkBrandKit, listBrandKits, readBrandKit, setActiveBrandKit, unlinkBrandKit, updateBrandKit, type BrandKitFields, type BrandKitRecord } from '../brand/brand-kits.js';
import type { Tool, ToolResult, ToolExecutionContext, ToolRiskLevel } from './types.js';
import type { FunctionSchema } from '../providers/types.js';
import {
  MEDIA_MAKERS, MINIMAX_EMOTIONS_TEXT, TTS_VOICES, TTS_VOICE_CATALOGUE, minimaxVoiceFor, minimaxVoicesFor,
  type MediaKind, type MediaMaker,
  PICTURE_SIZES,
} from '../creative/index.js';
import { resolveMaker } from '../creative/make-media.js';

/**
 * Design Studio tools — Ava the Design Architect's kit. Same shape-as-dial
 * pipeline the canvas already runs (Lucide armature → qwen-image-3.0-pro →
 * server matte), driven by Ava instead of a button click. Scope: icons.
 *
 * These tools are deliberately THIN. The actual work (searching shapes,
 * rendering the armature, calling the platform, saving the PNG, reading the
 * brand kit) lives in the Design Studio surface, which owns that code and the
 * open canvas. The tool hands a command to the surface via the host-injected
 * `designControl` callback on shared state and reports back what happened —
 * exactly the pattern health_plan_create uses with `generateHealthPlanDays`.
 *
 * `designControl(command, args)` resolves to { ok, data?, error? }. When it's
 * absent (e.g. the CLI, or the canvas isn't open) the tool says so plainly
 * rather than pretending it worked.
 */

type DesignControl = (
  command: string,
  args: Record<string, unknown>,
) => Promise<{ ok: boolean; data?: unknown; error?: string }>;

/** Who makes this kind of piece for them now, or null with no key (or no way to ask). */
function makerFor(kind: MediaKind, context: ToolExecutionContext): MediaMaker | null {
  const state = context.sharedState as Record<string, unknown> | undefined;
  const getKey = state?.getProviderKey as ((p: string) => string | undefined) | undefined;
  const key = (p: MediaMaker) => getKey?.(p) ?? (state?.[`${p}ApiKey`] as string | undefined);
  return resolveMaker(kind, { qwen: key('qwen'), minimax: key('minimax') })?.maker ?? null;
}

function getControl(context: ToolExecutionContext): DesignControl | undefined {
  return context.sharedState?.designControl as DesignControl | undefined;
}

/**
 * The GIMP and Blender rooms make things by hand: the brief, then real files.
 * Generation is only an aid there, so these makers refuse in those rooms. A
 * prompt alone didn't hold: on 4 Nov 2026 she answered a logo request in the
 * GIMP room with the logo generator, and no brief or file ever existed.
 */
function headlessRoomRefusal(context: ToolExecutionContext): ToolResult | null {
  const room = (context.sharedState?.designRoom as (() => string) | undefined)?.();
  if (room === 'brandkit') {
    return {
      success: false,
      output: 'Not in this room: a kit\'s pieces are made in their own rooms, not generated here. Tell them which pieces are waiting and let them choose. When they click one on the kit, its room opens and you work on it there.',
    };
  }
  if (room !== 'gimp' && room !== 'model') return null;
  const maker = room === 'gimp' ? 'GIMP' : 'Blender';
  const tool = room === 'gimp' ? 'design_propose_image_brief, then design_build_image' : 'design_propose_model_brief, then design_build_model';
  return {
    success: false,
    output: `Not in this room: here the work is made in ${maker}, not generated. Research, propose the brief (${tool}), and make it once they agree.` +
      (room === 'gimp' ? ' For a rich icon, the brief can say the picture maker paints it: then it is design_make_icon_art, finished in GIMP.' : ''),
  };
}

const NO_CANVAS =
  'The Creative Studio canvas isn\'t open here, so I can\'t drive it. This tool works inside the Creative Studio in the app.';

// ── design_find_shape ────────────────────────────────────────────────────────
// Discovery step — pull the Lucide armature(s) that match a subject. The shape
// is the stick-man; Ava picks one, then generates onto it.
// ── Names (29 Nov 2026, his call) ────────────────────────────────────────────
// Everything made here is saved to the Library under a name Ava suggests from
// the brief, instead of the first words of the prompt or "camera-metal". She
// tells them the name; library_rename changes it if they want another.
const NAME_PARAM = {
  type: 'string',
  description:
    'The name it is saved under in their Library. Suggest it yourself, from what they asked for: two to five words a person ' +
    'would use, e.g. "Tavern sign, hand-painted" or "Launch trailer". Never a filename or an id. Say the name when you show ' +
    'it to them; if they want another, rename it with library_rename.',
};

/** A name from the tool args: one line, at most 80 characters, or undefined. */
function pieceName(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const n = v.replace(/\s+/g, ' ').trim().slice(0, 80);
  return n || undefined;
}

/** What she tells them about where it went. */
function savedAs(name: string | undefined): string {
  return name
    ? `Saved to their Library as "${name}". Tell them the name; they can ask for a different one.`
    : 'Saved to their Library, named from the prompt. Suggest a proper name, and rename it with library_rename if they like it.';
}

export class DesignFindShapeTool implements Tool {
  readonly name = 'design_find_shape';
  readonly description =
    'Find a known-good Lucide shape (the armature) that matches an icon subject. Always call this before generating — the shape hands the model correct geometry so the icon reads as the thing.';
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_find_shape',
    description:
      'Search the Lucide shape library for an icon armature matching a subject (e.g. "camera", "shopping cart"). ' +
      'Returns candidate shapes with their ids and labels. Use the id with design_generate_icon. ' +
      'Call this first — never generate from a blank prompt.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The subject to find a shape for — a plain noun works best ("bell", "camera", "lock").',
        },
      },
      required: ['query'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const control = getControl(context);
    if (!control) return { success: false, output: NO_CANVAS };
    const query = (args.query as string | undefined)?.trim();
    if (!query) return { success: false, output: 'Missing `query` — the icon subject to search for.' };
    try {
      const res = await control('find_shape', { query });
      if (!res.ok) return { success: false, output: res.error || `No shapes found for "${query}".` };
      const shapes = (res.data as { shapes?: { id: string; label: string }[] })?.shapes ?? [];
      if (shapes.length === 0) {
        return { success: true, output: `No clean Lucide shape matches "${query}". Tell the user, and offer the closest alternative subject.` };
      }
      const list = shapes.map((s) => `${s.label} (id: ${s.id})`).join(', ');
      return {
        success: true,
        output: `Shapes for "${query}": ${list}. Pick the id that best fits and pass it to design_generate_icon.`,
        metadata: { shapes },
      };
    } catch (err) {
      return { success: false, output: `Shape search failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
}

// ── design_generate_icon ─────────────────────────────────────────────────────
// The core move: render the shape to a white-silhouette armature and let
// the image model restyle it in the material + colour, then matte it to a
// transparent icon. A real charge on the user's own key — the persona asks first.
export class DesignGenerateIconTool implements Tool {
  readonly name = 'design_generate_icon';
  readonly requiresProviderKey = MEDIA_MAKERS;
  readonly description =
    'Generate one on-brand icon from a shape armature: pick shape + material + colour, run shape-as-dial (Lucide → image model → matte). Each one is a real charge on their own account — say what you will make and get a yes first.';
  readonly riskLevel: ToolRiskLevel = 'write';
  // The persona quotes the cost and gets a yes in conversation, so no extra modal.
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_generate_icon',
    description:
      'Generate a single icon on the canvas. YOU write the look (art_direction); the shape becomes a reference the ' +
      'model paints onto, then the result is matted to a clean transparent PNG. The system locks the matte-critical ' +
      'rules (silhouette, white background, isolation, no text) — you own the finish, material, lighting and mood. ' +
      'Each one is a real charge on their own account — say what you will make and get a yes first.',
    parameters: {
      type: 'object',
      properties: {
        shape: {
          type: 'string',
          description: 'The Lucide shape id from design_find_shape (e.g. "Camera"). A plain subject also works — the canvas resolves the closest shape.',
        },
        art_direction: {
          type: 'string',
          description:
            'YOU author this — the creative heart. Describe the LOOK the way a designer briefs an illustrator: material, ' +
            'finish, surface detail, lighting, mood, depth. Write from what you gauged the user wants, e.g. "brushed ' +
            'stainless steel with a soft top-down key light and a faint cool rim, premium and industrial, subtle bevel". ' +
            'Only describe surface/finish/lighting — the shape itself is fixed by the armature. Prefer this over `material`; ' +
            'the system wraps it in the locked isolation rules so you can\'t break the matte.',
        },
        material: {
          type: 'string',
          enum: ['glass', 'clay', 'glossy', 'metal', 'neon3d'],
          description: 'Optional preset shortcut when you don\'t need custom art_direction. glass/metal = premium; clay/glossy = friendly 3D; neon3d = glowing. Used only if art_direction is omitted. There is no flat — that belongs in the free Library.',
        },
        colour: {
          type: 'string',
          description: 'Primary colour as a hex (e.g. "#A855F7"). Omit to use the brand-kit colour already on the canvas.',
        },
        size: {
          type: 'number',
          enum: [1024, 512, 256, 128, 64, 32],
          description: 'Export size in px (generated at a 1024 master). Optional — defaults to the current canvas size.',
        },
        name: NAME_PARAM,
      },
      required: ['shape'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const refused = headlessRoomRefusal(context);
    if (refused) return refused;
    const control = getControl(context);
    if (!control) return { success: false, output: NO_CANVAS };
    const shape = (args.shape as string | undefined)?.trim();
    if (!shape) return { success: false, output: 'Missing `shape` — the icon subject or Lucide id.' };
    try {
      const res = await control('generate_icon', {
        shape,
        art_direction: args.art_direction,
        material: args.material,
        colour: args.colour,
        size: args.size,
        name: pieceName(args.name),
      });
      if (!res.ok) return { success: false, output: res.error || 'Generation failed.' };
      const d = res.data as { label?: string; material?: string; credits?: number } | undefined;
      const label = d?.label || shape;
      return {
        success: true,
        output: `Generated a ${d?.material || ''} "${label}" icon — it's on the canvas, matted clean. ${savedAs(pieceName(args.name))}`.replace(/\s+/g, ' ').trim(),
        metadata: d,
      };
    } catch (err) {
      return { success: false, output: `Generation failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
}

// ── design_generate_set ──────────────────────────────────────────────────────
// A matched family — same material/colour/lighting held constant, only the
// subject varies. N images on the user's own key; the persona says how many first.
export class DesignGenerateSetTool implements Tool {
  readonly name = 'design_generate_set';
  readonly requiresProviderKey = MEDIA_MAKERS;
  readonly description =
    'Generate a matched set of icons — same material, colour and lighting held constant so they sit together as a family. One image per icon on their own key — say how many and get a yes first.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_generate_set',
    description:
      'Generate a consistent icon set (2–12). Hold material + colour constant across all so they read as a family — ' +
      'only the subject varies. Each icon is a real image on their own key — say how many ("six icons") and get a yes ' +
      'before calling. Each icon lands on the canvas in turn.',
    parameters: {
      type: 'object',
      properties: {
        shapes: {
          type: 'array',
          description: 'The subjects/Lucide ids for the set, in order (e.g. ["Home","Search","Bell","User"]).',
          items: { type: 'string' },
        },
        art_direction: {
          type: 'string',
          description:
            'YOU author this — ONE look description applied to every icon so the set reads as a family (material, finish, ' +
            'lighting, mood held constant; only the subject varies). e.g. "soft matte clay, gentle top light, friendly and ' +
            'rounded". Prefer this over `material`. The system locks the isolation rules per icon.',
        },
        material: {
          type: 'string',
          enum: ['glass', 'clay', 'glossy', 'metal', 'neon3d'],
          description: 'Optional preset shortcut for the whole set when you don\'t need custom art_direction (never plain flat). Used only if art_direction is omitted.',
        },
        colour: {
          type: 'string',
          description: 'One primary hex colour for the whole set. Omit to use the brand-kit colour.',
        },
        name: {
          type: 'string',
          description: 'A name for the set that you suggest, e.g. "Tavern icons". Each icon is saved to their Library as "<name> — <subject>". Say it when you show them; they can ask for another.',
        },
      },
      required: ['shapes'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const refused = headlessRoomRefusal(context);
    if (refused) return refused;
    const control = getControl(context);
    if (!control) return { success: false, output: NO_CANVAS };
    const shapes = Array.isArray(args.shapes) ? (args.shapes as unknown[]).map(String).map((s) => s.trim()).filter(Boolean) : [];
    if (shapes.length === 0) return { success: false, output: 'Missing `shapes` — the list of subjects for the set.' };
    if (shapes.length > 12) return { success: false, output: 'A set is capped at 12 icons. Split larger runs into batches so the cost stays legible.' };
    try {
      const res = await control('generate_set', { shapes, art_direction: args.art_direction, material: args.material, colour: args.colour, name: pieceName(args.name) });
      if (!res.ok) return { success: false, output: res.error || 'Set generation failed.' };
      const d = res.data as { made?: number; failed?: string[]; credits?: number } | undefined;
      const made = d?.made ?? 0;
      const parts = [`Made ${made} of ${shapes.length} icons as a matched set.`];
      if (d?.failed?.length) parts.push(`Couldn't place: ${d.failed.join(', ')}.`);
      const setName = pieceName(args.name);
      parts.push(setName
        ? `They're on the canvas, and saved to their Library as "${setName} — <subject>". Tell them; they can ask for different names.`
        : 'They\'re on the canvas and saved to their Library, named by subject. Suggest a name for the set if they want one.');
      return { success: true, output: parts.join(' '), metadata: d };
    } catch (err) {
      return { success: false, output: `Set generation failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
}

// ── design_brand_kit ─────────────────────────────────────────────────────────
// Read (default) or update the persistent brand kit every tool composes from.
export class DesignBrandKitTool implements Tool {
  readonly name = 'design_brand_kit';
  readonly description =
    'Manage the user\'s brand kits — multiple named identities, each belonging to its projects. Inside a linked project, that project\'s kit is the one in use; with no project open, the active kit is. Each kit carries Look (palette + style) AND Voice (tone, do/don\'t, hashtags). List, read, create, link to a project, update, rename, or delete (they always confirm a delete).';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_brand_kit',
    description:
      'The user\'s brand kits — MULTIPLE named identities (e.g. one per business or game). Each kit BELONGS TO ' +
      'its projects: inside a linked project that kit is the one in use (it is in your context every turn), and a ' +
      'project with no kit has none — ask whether to link one or make one, never borrow another. The ACTIVE kit ' +
      'is only the fallback when no project is open. Each kit holds Look (palette + style ' +
      'words + logo) and Voice (tone, do/don\'t rules, default hashtags/link). Actions: "list" all kits; "read" ' +
      'a kit (the active one, or a given kit_id); "create" a new kit; "set_active" to switch which kit is in use; ' +
      '"update" a kit\'s fields; "rename"; "delete". A standing brand colour belongs in a kit; a one-off colour ' +
      'goes on design_generate_icon instead.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'read', 'create', 'update', 'set_active', 'rename', 'delete', 'set_logo', 'link_project', 'unlink_project', 'set_piece', 'read_project'],
          description: 'list all kits · read one · create a new kit · update fields · set_active (switch) · rename · delete · set_logo (assign the asset currently on the canvas as this kit\'s logo) · link_project / unlink_project (tie this kit to the open project, or let it go; ask them first) · read_project (read a project\'s Decisions folder, to learn what it is, before proposing a kit) · set_piece (move a piece of the kit on: not_made, in_progress, agreed; agreed only once they have said so).',
        },
        kit_id: { type: 'string', description: 'Target kit id (from "list"). Omit for read/update/set_logo to mean the ACTIVE kit. Required for set_active / delete / a specific rename.' },
        slot: { type: 'string', enum: ['primary', 'mark', 'light', 'dark'], description: 'For set_logo — which logo slot to assign the current canvas asset to. Defaults to "primary".' },
        name: { type: 'string', description: 'The kit/brand name — for create, rename, or update.' },
        // ── Look ──
        palette: {
          type: 'object',
          description: 'For update — any of the five roles as hex. Only pass the ones changing.',
          properties: {
            primary: { type: 'string' }, secondary: { type: 'string' }, accent: { type: 'string' },
            neutral: { type: 'string' }, surface: { type: 'string' },
          },
        },
        styleTags: { type: 'array', items: { type: 'string' }, description: 'For update — direction words ("calm", "premium", "playful").' },
        project: { type: 'string', description: 'For read_project — the project path, as given in their message.' },
        // ── The kit's shape ──
        kind: { type: 'string', enum: ['game', 'app', 'website', 'business'], description: 'For create/update — what the project is; it decides which pieces the kit asks for. Ask them for an existing kit; never guess.' },
        piece: { type: 'string', description: 'For set_piece — the piece id, as listed by "read".' },
        state: { type: 'string', enum: ['not_made', 'in_progress', 'agreed'], description: 'For set_piece.' },
        note: { type: 'string', description: 'For set_piece — a short note, optional.' },
        fonts: { type: 'object', description: 'For update — installed font names by use.', properties: { heading: { type: 'string' }, body: { type: 'string' }, ui: { type: 'string' } } },
        pairings: {
          type: 'array',
          description: 'For update — which colour goes on which. Roles ("primary") or hex. Contrast is worked out for you.',
          items: { type: 'object', properties: { ink: { type: 'string' }, on: { type: 'string' }, use: { type: 'string' } }, required: ['ink', 'on'] },
        },
        imageStyle: { type: 'string', description: 'For update — how images for this brand look.' },
        visualDo: { type: 'array', items: { type: 'string' }, description: 'For update — visual rules to always follow.' },
        visualDont: { type: 'array', items: { type: 'string' }, description: 'For update — visual rules to never break.' },
        // ── Identity ──
        tagline: { type: 'string', description: 'For update — the brand tagline / one-liner.' },
        positioning: { type: 'string', description: 'For update — one line: what the brand is + who it\'s for.' },
        // ── Voice ──
        voice: { type: 'string', description: 'For update — the brand\'s voice/tone (how it writes). Flows into posts.' },
        doRules: { type: 'array', items: { type: 'string' }, description: 'For update — voice red lines to always follow.' },
        dontRules: { type: 'array', items: { type: 'string' }, description: 'For update — voice red lines to never break.' },
        defaultHashtags: { type: 'array', items: { type: 'string' }, description: 'For update — default post hashtags (no leading #).' },
        defaultLink: { type: 'string', description: 'For update — the brand\'s default link/URL.' },
      },
      required: ['action'],
    },
  };

  private last: Promise<unknown> = Promise.resolve();

  /** One at a time, in the order asked: calls sent together run together, and "set
   *  the logo" must not overtake the "create" before it. */
  execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const mine = this.last.then(() => this.change(args, context));
    this.last = mine.catch(() => undefined);
    return mine;
  }

  private async change(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const allowed = ['list', 'read', 'create', 'update', 'set_active', 'rename', 'delete', 'set_logo', 'link_project', 'unlink_project', 'set_piece', 'read_project'];
    const action = allowed.includes(args.action as string) ? (args.action as string) : 'read';
    const project = (context.sharedState?.designProject as (() => string | null | undefined) | undefined)?.() ?? null;
    const named = typeof args.kit_id === 'string' && args.kit_id ? args.kit_id : undefined;
    const fields: BrandKitFields = {
      name: args.name as string | undefined,
      palette: args.palette as BrandKitFields['palette'],
      styleTags: args.styleTags as string[] | undefined,
      tagline: args.tagline as string | undefined,
      positioning: args.positioning as string | undefined,
      voice: args.voice as string | undefined,
      doRules: args.doRules as string[] | undefined,
      dontRules: args.dontRules as string[] | undefined,
      defaultHashtags: args.defaultHashtags as string[] | undefined,
      defaultLink: args.defaultLink as string | undefined,
      kind: args.kind as BrandKitKind | undefined,
      fonts: args.fonts as BrandKitFields['fonts'],
      pairings: args.pairings as BrandKitFields['pairings'],
      imageStyle: args.imageStyle as string | undefined,
      visualDo: args.visualDo as string[] | undefined,
      visualDont: args.visualDont as string[] | undefined,
    };
    if (fields.kind && !BRAND_KIT_KINDS.some((k) => k.id === fields.kind)) {
      return { success: false, output: `A kit's kind is one of: ${BRAND_KIT_KINDS.map((k) => k.id).join(', ')}.` };
    }

    try {
      // With no kit named, "the kit" is the one in use here, never another brand's.
      const inUse = await kitForProject(project);
      const kitId = named ?? inUse.kit?.id;

      if (action === 'link_project' || action === 'unlink_project') {
        if (!project) return { success: false, output: 'No project is open, so there is nothing to link.' };
        if (!kitId) return { success: false, output: 'Say which kit: this needs a kit_id from "list".' };
        const done = action === 'link_project' ? await linkBrandKit(kitId, project) : await unlinkBrandKit(kitId, project);
        if (!done) return { success: false, output: 'There is no kit with that id.' };
        return { success: true, output: action === 'link_project' ? `Linked — "${done.name}" is now this project's kit.` : `Unlinked — "${done.name}" no longer belongs to this project.` };
      }

      if (action === 'read_project') {
        const wanted = typeof args.project === 'string' && args.project ? args.project : project;
        if (!wanted) return { success: false, output: 'Say which project: this needs its path.' };
        // Only somewhere they have opened: this is not a way to read any folder.
        const known = (await knownProjects()).find((p) => projectKey(p.path) === projectKey(wanted));
        if (!known) return { success: false, output: 'That is not one of their projects.' };
        const context_ = await loadFreshDesignContext(known.path).catch(() => null);
        return { success: true, output: context_ ? `From the Decisions folder of "${known.name}":\n\n${context_}` : `"${known.name}" has no Decisions folder to read. Ask them what it is.` };
      }

      if (action === 'set_piece') {
        if (!kitId) return { success: false, output: 'Say which kit: this needs a kit_id from "list".' };
        const target = await readBrandKit(kitId);
        if (!target) return { success: false, output: 'There is no kit with that id.' };
        const piece = String(args.piece ?? '');
        const state = args.state as BrandPieceState;
        const defs = kitPieceDefs(target.kind);
        if (!defs.some((d) => d.id === piece)) return { success: false, output: `This kit has no piece "${piece}". It has: ${defs.map((d) => d.id).join(', ')}.` };
        if (!['not_made', 'in_progress', 'agreed'].includes(state)) return { success: false, output: 'state is not_made, in_progress or agreed.' };
        await setBrandPiece(kitId, piece, state, typeof args.note === 'string' ? args.note : undefined);
        return { success: true, output: `"${piece}" is now ${state.replace('_', ' ')} on "${target.name}".` };
      }

      if (action === 'list') {
        const { kits, activeId } = await listBrandKits();
        if (!kits.length) return { success: true, output: 'No brand kits yet — create one with action="create".' };
        const roster = kits.map((k) => `${k.name}${k.id === activeId ? ' (active)' : ''} [${k.id}]`).join(', ');
        return { success: true, output: `Brand kits: ${roster}.`, metadata: { kits: kits.map((k) => ({ id: k.id, name: k.name, active: k.id === activeId })) } };
      }

      // Assigning what's on the canvas is the one action that needs the canvas.
      if (action === 'set_logo') {
        const control = getControl(context);
        if (!control) return { success: false, output: NO_CANVAS };
        // The canvas is told which kit, and handed it: one made a moment ago may not have
        // reached it yet, and it then put the logo on a new "My brand" (26 Dec 2026).
        const target = kitId ? await readBrandKit(kitId) : null;
        if (!target) return { success: false, output: named ? 'There is no kit with that id.' : 'There is no brand kit in use yet. Make one with action="create" first, then set its logo.' };
        const res = await control('brand_kit', { action, kit_id: target.id, kit: target, slot: args.slot });
        if (!res.ok) return { success: false, output: res.error || 'Could not set the logo.' };
        const made = res.data as { name?: string; slot?: string } | undefined;
        return { success: true, output: `Logo set — "${made?.name || 'brand'}", ${made?.slot || 'primary'} slot.`, metadata: made as Record<string, unknown> | undefined };
      }

      if (action === 'delete') {
        if (!kitId) return { success: false, output: 'Say which kit: delete needs a kit_id from "list".' };
        const target = await readBrandKit(kitId);
        if (!target || !(await deleteBrandKit(kitId))) return { success: false, output: 'There is no kit with that id.' };
        return { success: true, output: `Deleted — "${target.name}".` };
      }

      let kit: BrandKitRecord | null;
      if (action === 'create') kit = await createBrandKit(fields);
      else if (action === 'set_active') {
        if (!kitId) return { success: false, output: 'Say which kit: set_active needs a kit_id from "list".' };
        kit = await setActiveBrandKit(kitId);
      } else if (action === 'update' || action === 'rename') kit = await updateBrandKit(kitId, fields);
      else if (!kitId) return { success: true, output: brandKitSummary(inUse) };
      else kit = await readBrandKit(kitId);
      if (!kit) return { success: false, output: named ? 'There is no kit with that id.' : brandKitSummary(inUse) };

      const pal = Object.entries(kit.palette).map(([k, v]) => `${k} ${String(v).toUpperCase()}`).join(', ');
      const tags = kit.styleTags?.length ? ` · style: ${kit.styleTags.join(', ')}` : '';
      const voice = kit.voice ? ' · voice set' : '';
      const weak = checkPairings(kit).filter((p) => p.verdict === 'too low').map((p) => `${p.ink} on ${p.on} is only ${p.ratio}:1`);
      const verb = action === 'create' ? 'Created' : action === 'set_active' ? 'Now active' : action === 'rename' ? 'Renamed' : action === 'update' ? 'Updated' : 'Brand kit';
      return {
        success: true,
        output: `${verb} — "${kit.name}" [${kit.id}]: ${pal}${tags}${voice}.${action === 'set_active' ? ' Design and posts now come out on this brand.' : ''}\n${action === 'read' ? brandKitSummary({ status: 'active', kit }) : ''}${weak.length ? `\nToo low to read: ${weak.join('; ')}.` : ''}`.trim(),
        metadata: kit as unknown as Record<string, unknown>,
      };
    } catch (err) {
      return { success: false, output: `Brand kit failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
}

// ── design_save_to_kit ───────────────────────────────────────────────────────

export class DesignSaveToKitTool implements Tool {
  readonly name = 'design_save_to_kit';
  readonly description = 'Save a finished file into a brand kit as one of its pieces, after asking the person.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_save_to_kit',
    description:
      'Save a FINISHED file into the brand kit: it becomes that piece of the kit, and the piece shows Agreed. ALWAYS ask them first and only call this once they have said yes. ' +
      'GIMP files must be finals (final/...). For one logo file, pass logo_slot and it also becomes the kit\'s logo, usable through KIT.logo. For a whole set from ava_logo_set, pass logo_set instead of file: one call fills every logo slot.',
    parameters: {
      type: 'object',
      properties: {
        kit_id: { type: 'string', description: 'The kit. Omit for the kit in use here.' },
        piece: { type: 'string', description: 'The piece id, e.g. "title_logo".' },
        tool: { type: 'string', enum: ['gimp', 'blender'], description: 'Which room made it.' },
        work: { type: 'string', description: 'The name of the work.' },
        file: { type: 'string', description: 'The file, relative to the work, e.g. "final/logo.png".' },
        logo_set: { type: 'string', description: 'A finished logo set, e.g. "final/fernhollow". Fills primary, mark, light and dark, adds the SVGs, and the favicon if the kit has that piece. Leave out file and piece.' },
        logo_slot: { type: 'string', enum: ['primary', 'mark', 'light', 'dark'], description: 'For a logo: which logo this is.' },
      },
      required: ['tool', 'work'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const project = (context.sharedState?.designProject as (() => string | null | undefined) | undefined)?.() ?? null;
    const kitId = typeof args.kit_id === 'string' && args.kit_id ? args.kit_id : (await kitForProject(project)).kit?.id;
    if (!kitId) return { success: false, output: 'There is no kit in use here. Ask them which kit this belongs to.' };
    const kit = await readBrandKit(kitId);
    if (!kit) return { success: false, output: 'There is no kit with that id.' };
    if (kit.status === 'proposed') return { success: false, output: `"${kit.name}" isn't agreed yet, so nothing can be saved to it.` };
    const defs = kitPieceDefs(kit.kind);
    if (typeof args.logo_set === 'string' && args.logo_set.trim()) return this.saveLogoSet(kitId, kit.name, defs, args);
    const piece = String(args.piece ?? '');
    if (!defs.some((d) => d.id === piece)) return { success: false, output: `This kit has no piece "${piece}". It has: ${defs.map((d) => d.id).join(', ')}.` };

    const gimp = args.tool === 'gimp';
    const slug = modelSlug(String(args.work ?? ''));
    const root = resolve(gimp ? imagesDir() : modelsDir(), slug);
    const file = String(args.file ?? '').replace(/\\\\/g, '/').replace(/^\.\//, '');
    const full = resolve(root, file);
    if (!slug || !full.startsWith(root + sep) || !existsSync(full)) return { success: false, output: `There is no file at ${file} in that work.` };
    if (gimp && !(await readImageFinals(slug)).includes(file)) return { success: false, output: `${file} isn't a final. Only finished files go in a kit: make it with ava_final first.` };

    const slot = (['primary', 'mark', 'light', 'dark'] as const).find((s) => s === args.logo_slot) as BrandLogoSlot | undefined;
    await saveFileToKit(kitId, piece, full, slot);
    return { success: true, output: `Saved to "${kit.name}": ${defs.find((d) => d.id === piece)?.label} is agreed${slot ? `, and it's the ${slot} logo` : ''}.` };
  }

  /** Every logo slot in one go. PNGs go in the slots, since Blender and other tools read those; the SVGs sit with them. */
  private async saveLogoSet(kitId: string, kitName: string, defs: ReturnType<typeof kitPieceDefs>, args: Record<string, unknown>): Promise<ToolResult> {
    const slug = modelSlug(String(args.work ?? ''));
    const set = String(args.logo_set).trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^(?!final\/)/, 'final/').replace(/-logo(-on-(light|dark)\.(png|svg))?$/, '');
    const finals = slug ? await readImageFinals(slug) : [];
    const sets = logoSetsIn(finals);
    if (!sets.includes(set)) return { success: false, output: `There is no finished logo set called "${set}" in that work. ${sets.length ? `It has: ${sets.join(', ')}.` : 'Make one with ava_logo_set first.'}` };
    const full = (file: string) => resolve(imagesDir(), slug, file);
    const has = (file: string) => finals.includes(file) && existsSync(full(file));
    // The piece this kit keeps its logo under: its own logo piece, or its list of versions.
    const piece = (defs.find((d) => d.slot === 'primary') ?? defs.find((d) => d.id === 'logo_versions'))?.id ?? 'logo';
    const filled: string[] = [];
    const put = async (file: string, slot?: BrandLogoSlot) => {
      if (!has(file)) return;
      await saveFileToKit(kitId, piece, full(file), slot);
      if (slot) filled.push(slot);
    };
    for (const p of ['logo', 'mark']) for (const look of ['on-light', 'on-dark']) await put(`${set}-${p}-${look}.svg`);
    await put(`${set}-mark-on-light.png`, 'mark');
    await put(`${set}-logo-on-dark.png`, 'dark');
    await put(`${set}-logo-on-light.png`, 'light');
    await put(`${set}-logo-on-light.png`, 'primary');
    const icon = defs.some((d) => d.id === 'favicon') && has(`${set}-favicon-512.png`);
    if (icon) for (const f of [`${set}-favicon-512.png`, `${set}-favicon.ico`]) if (has(f)) await saveFileToKit(kitId, 'favicon', full(f));
    return {
      success: true,
      output: `Saved to "${kitName}": the ${filled.reverse().join(', ')} logos are filled, with their SVGs${icon ? ', and the favicon' : ''}. "light" is the logo for light backgrounds, "dark" the one for dark backgrounds.${filled.includes('mark') ? '' : ' This logo has no separate mark, so that slot was left as it was.'}`,
    };
  }
}

// ── design_propose_kit ───────────────────────────────────────────────────────

export class DesignProposeKitTool implements Tool {
  readonly name = 'design_propose_kit';
  readonly description = 'Propose a brand kit for the person to question, edit and agree. Nothing is in use until they agree it.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_propose_kit',
    description:
      'Put a proposed brand kit in front of the person, after reading the project and researching. Give YOUR point of view on every field, with your reasoning; never hand the questions back. ' +
      'They question it, may edit it, and agree it in the kit panel: you cannot agree it yourself, and it is used nowhere until they do. Call again with kit_id when the discussion changes it.',
    parameters: {
      type: 'object',
      properties: {
        kit_id: { type: 'string', description: 'The kit, when revising your proposal. Omit for a new one.' },
        project: { type: 'string', description: 'The project path this kit is for, as given in their message. Omit if there is none.' },
        name: { type: 'string', description: 'The brand name.' },
        kind: { type: 'string', enum: ['game', 'app', 'website', 'business'], description: 'What the project is.' },
        positioning: { type: 'string', description: 'One line: what it is and who it is for.' },
        tagline: { type: 'string' },
        palette: { type: 'object', description: 'All five roles as hex.', properties: { primary: { type: 'string' }, secondary: { type: 'string' }, accent: { type: 'string' }, neutral: { type: 'string' }, surface: { type: 'string' } } },
        pairings: { type: 'array', description: 'Which colour goes on which. Contrast is worked out for you.', items: { type: 'object', properties: { ink: { type: 'string' }, on: { type: 'string' }, use: { type: 'string' } }, required: ['ink', 'on'] } },
        fonts: { type: 'object', description: 'Installed font names by use.', properties: { heading: { type: 'string' }, body: { type: 'string' }, ui: { type: 'string' } } },
        styleTags: { type: 'array', items: { type: 'string' } },
        imageStyle: { type: 'string', description: 'How images for this brand look.' },
        visualDo: { type: 'array', items: { type: 'string' } },
        visualDont: { type: 'array', items: { type: 'string' } },
        voice: { type: 'string', description: 'How it writes.' },
        reasoning: { type: 'string', description: 'Why you made these calls, and the one thing you most want them to weigh.' },
      },
      required: ['name', 'kind', 'palette', 'reasoning'],
    },
  };

  async execute(args: Record<string, unknown>): Promise<ToolResult> {
    const reasoning = String(args.reasoning ?? '').trim();
    if (!reasoning) return { success: false, output: 'Give your reasoning: it is what they question.' };
    if (!BRAND_KIT_KINDS.some((k) => k.id === args.kind)) return { success: false, output: `A kit's kind is one of: ${BRAND_KIT_KINDS.map((k) => k.id).join(', ')}.` };
    let project: string | null = null;
    if (typeof args.project === 'string' && args.project) {
      const known = (await knownProjects()).find((p) => projectKey(p.path) === projectKey(args.project as string));
      if (!known) return { success: false, output: 'That is not one of their projects. Use the path from their message.' };
      project = known.path;
    }
    const made = await proposeBrandKit(typeof args.kit_id === 'string' && args.kit_id ? args.kit_id : undefined, {
      name: args.name as string, kind: args.kind as BrandKitKind, positioning: args.positioning as string | undefined, tagline: args.tagline as string | undefined,
      palette: args.palette as BrandKitFields['palette'], pairings: args.pairings as BrandKitFields['pairings'], fonts: args.fonts as BrandKitFields['fonts'],
      styleTags: args.styleTags as string[] | undefined, imageStyle: args.imageStyle as string | undefined,
      visualDo: args.visualDo as string[] | undefined, visualDont: args.visualDont as string[] | undefined, voice: args.voice as string | undefined,
    }, reasoning, project);
    if ('refused' in made) return { success: false, output: made.refused };
    const weak = checkPairings(made).filter((p) => p.verdict === 'too low').map((p) => `${p.ink} on ${p.on} is only ${p.ratio}:1`);
    const fontNames = Object.values((args.fonts ?? {}) as Record<string, unknown>).filter((f): f is string => typeof f === 'string');
    const fontNote = missingFontsNote(await missingFonts(fontNames)) + await oneWeightNote(fontNames);
    return {
      success: true,
      output: `"${made.name}" is in front of them [${made.id}]. Talk them through it in a few lines, and stop: they agree it in the kit panel.${fontNote}${weak.length ? ` Fix before they see it: ${weak.join('; ')}.` : ''}`,
      metadata: { kit_id: made.id },
    };
  }
}

// ── design_save ──────────────────────────────────────────────────────────────
// Save the icon currently on the canvas to the local creative library.
export class DesignSaveTool implements Tool {
  readonly name = 'design_save';
  readonly description =
    'Save the icon currently on the canvas to the user\'s local creative library (transparent PNG). Local-first, on their machine.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_save',
    description:
      'Save the icon currently shown on the canvas to the local creative library as a transparent PNG. ' +
      'Call after the user is happy with a generated icon. There must be a generated icon on the canvas.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Optional filename/title (e.g. "camera-metal"). A sensible name is derived if omitted.' },
      },
      required: [],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const control = getControl(context);
    if (!control) return { success: false, output: NO_CANVAS };
    try {
      const res = await control('save', { title: args.title });
      if (!res.ok) return { success: false, output: res.error || 'Nothing on the canvas to save yet — generate an icon first.' };
      const d = res.data as { title?: string } | undefined;
      return { success: true, output: `Saved${d?.title ? ` "${d.title}"` : ''} to their creative library.`, metadata: d };
    } catch (err) {
      return { success: false, output: `Save failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
}

// ── design_generate_video ────────────────────────────────────────────────────
// A short video, by the maker they chose (Qwen or MiniMax). YOU author the prompt — the shot, subject,
// motion, mood, lighting — from what you gauged the user wants. It runs on the
// Open Canvas video player. It takes minutes and comes with a soundtrack.
export class DesignGenerateVideoTool implements Tool {
  readonly name = 'design_generate_video';
  readonly requiresProviderKey = MEDIA_MAKERS;
  readonly description =
    'Generate a short video on the Open Canvas from an authored prompt (shot / subject / motion / mood). YOU write the prompt from what you gauged the user wants. It is a real charge on their own account — say what you will make and get a yes first.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_generate_video',
    description:
      'Generate a short video clip on the canvas. YOU author the prompt: describe the shot, subject, camera motion, ' +
      'mood and lighting the way a director briefs a shot — drawn from what you gauged the user wants. It takes ' +
      'a few minutes and comes with a soundtrack. Clips are 2 to 30 seconds when Qwen makes them and 5 to 15 when MiniMax does. The cost on their own ' +
      'account scales with LENGTH and resolution — 30s costs about six times 5s — so say what you will make ' +
      'and get a yes before calling.',
    parameters: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description:
            'YOU author this — the creative heart. Describe the shot fully: subject, setting, camera move (dolly, pan, ' +
            'orbit, static), pace, mood, lighting, time of day, style. e.g. "slow dolly-in through a neon-lit rainy ' +
            'Tokyo alley at night, reflections on wet asphalt, cinematic, shallow depth of field, moody teal-and-magenta".',
        },
        duration: {
          type: 'string',
          description:
            'Clip length in seconds: 2 to 30 with Qwen, 5 to 15 with MiniMax. Default 5. Ask for what the SHOT needs — a held mood or a single '
            + 'movement is 5, a demonstration or a walkthrough earns 15 or 30. It is billed by the second on the '
            + 'user\'s own key, so thirty seconds is not a free upgrade: it costs about six times five seconds and takes several times as '
            + 'long to render.',
        },
        aspect: {
          type: 'string',
          enum: ['16:9', '9:16', '1:1'],
          description: 'Aspect ratio. 16:9 landscape, 9:16 vertical/social, 1:1 square. Default 16:9.',
        },
        resolution: {
          type: 'string',
          enum: ['720p', '1080p'],
          description: 'Output resolution. Default 1080p.',
        },
        name: NAME_PARAM,
      },
      required: ['prompt'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const refused = headlessRoomRefusal(context);
    if (refused) return refused;
    const control = getControl(context);
    if (!control) return { success: false, output: NO_CANVAS };
    const prompt = (args.prompt as string | undefined)?.trim();
    if (!prompt) return { success: false, output: 'Missing `prompt` — the shot you want, authored by you.' };
    try {
      const res = await control('generate_video', {
        prompt,
        duration: args.duration,
        aspect: args.aspect,
        resolution: args.resolution,
        name: pieceName(args.name),
      });
      if (!res.ok) return { success: false, output: res.error || 'Video generation failed.' };
      const d = res.data as { duration?: string; credits?: number } | undefined;
      const secs = d?.duration ? `${d.duration}s ` : '';
      return {
        success: true,
        output: `Generated a ${secs}clip — it's playing on the canvas. ${savedAs(pieceName(args.name))} Ask if they want a different take.`.replace(/\s+/g, ' ').trim(),
        metadata: d,
      };
    } catch (err) {
      return { success: false, output: `Video generation failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
}

// ── design_generate_image ────────────────────────────────────────────────────
// A free-form image via the same route the icons use, but full-frame
// (NO matte, no armature). YOU author the whole prompt — subject, style,
// composition, lighting, mood — from what you gauged the user wants. It renders
// to the Open Canvas Image stage. This is NOT the icon pipeline.
export class DesignGenerateImageTool implements Tool {
  readonly name = 'design_generate_image';
  readonly requiresProviderKey = MEDIA_MAKERS;
  readonly description =
    'Generate a free-form image on the Open Canvas from an authored prompt (subject / style / composition / lighting / mood). YOU write the full prompt from what you gauged the user wants. This is NOT an icon — no armature, no matte. It is a real charge on their own account — say what you will make and get a yes first.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_generate_image',
    description:
      'Generate a single free-form image on the canvas (a hero shot, illustration, background, scene) — NOT an icon. ' +
      'YOU author the full prompt: describe the subject, style, composition, lighting and mood the way a designer briefs ' +
      'an image, drawn from what you gauged the user wants. It renders full-frame with no matte and no shape armature. ' +
      'It is a real charge on their own account — say what you will make and get a yes first.',
    parameters: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description:
            'YOU author this — the creative heart. Describe the image fully: subject, style, composition, lighting, ' +
            'mood. e.g. "a sleek matte-black product on a soft purple gradient studio backdrop, cinematic side lighting, ' +
            'shallow depth of field, premium and minimal".',
        },
        size: {
          type: 'string',
          enum: [...PICTURE_SIZES],
          description: 'Output dimensions. 1280*1280 square, 1664*928 landscape (16:9), 928*1664 portrait (9:16). Leave it out to use the size chosen in the studio.',
        },
        name: NAME_PARAM,
      },
      required: ['prompt'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const control = getControl(context);
    if (!control) return { success: false, output: NO_CANVAS };
    const prompt = (args.prompt as string | undefined)?.trim();
    if (!prompt) return { success: false, output: 'Missing `prompt` — the image you want, authored by you.' };
    try {
      const res = await control('generate_image', {
        prompt,
        size: args.size,
        name: pieceName(args.name),
      });
      if (!res.ok) return { success: false, output: res.error || 'Image generation failed.' };
      const d = res.data as { credits?: number } | undefined;
      return {
        success: true,
        output: `Generated the image — it's on the canvas. ${savedAs(pieceName(args.name))} Ask if they want a different take.`.replace(/\s+/g, ' ').trim(),
        metadata: d,
      };
    } catch (err) {
      return { success: false, output: `Image generation failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
}

// ── design_generate_logo ─────────────────────────────────────────────────────
// A full logo SYSTEM: a generative symbol (traced to clean vector) paired with a
// real-font wordmark, composed into the pro variant set. Brand name, palette and
// feel come from the ACTIVE brand kit; Ava authors the symbol concept + font.
export class DesignGenerateLogoTool implements Tool {
  readonly name = 'design_generate_logo';
  readonly description =
    'Design a full LOGO SYSTEM for the active brand — a mark YOU construct as exact vector geometry, plus a real-font wordmark, composed into lockups, symbol-only, wordmark-only, mono (light/dark) and favicon. No image model, instant, and free — it runs on this machine. Name/palette/feel come from the active brand kit. After it renders, offer to set it as the brand logo (design_brand_kit set_logo).';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_generate_logo',
    description:
      'Design a complete logo system for the active brand kit. YOU construct the mark — parametric vector geometry you compose yourself (see the mark primitives in your Logo-room brief) — and the brand NAME is typeset in a real bundled font. Both are exact vector: nothing is generated as pixels, nothing is traced, and it renders instantly, free, on this machine. ' +
      'Whatever you leave out, the operator\'s panel supplies. Author the `direction` (what the mark means) and choose a `font` by brand feel. After it renders, offer to make it the brand logo.',
    parameters: {
      type: 'object',
      properties: {
        form: {
          type: 'string',
          enum: ['combination', 'emblem'],
          description: 'The logo\'s FORM. "combination" = the mark beside/above the name (the default). "emblem" = a badge: everything enclosed in a ring, the name curved over the top, the mark centred, an optional tagline curved under the bottom — right for coffee, breweries, craft, heritage, institutions. Choose the form deliberately; it is a big part of a logo\'s character. Omit to use the panel.',
        },
        tagline: {
          type: 'string',
          description: 'Emblem only — the small curved text under the bottom: a tagline, date or locale ("ROASTERS", "EST 2026", "LONDON"). Optional.',
        },
        mark_type: {
          type: 'string',
          enum: ['geometry', 'letter', 'icon'],
          description:
            '"geometry" = a mark YOU construct via mark_spec — where distinctiveness lives, and the preferred choice. "letter" = a lettermark from the brand initial in its own font (always clean, always safe). "icon" = a Lucide shape (find it with design_find_shape first) for when a literal object genuinely fits. Omit to use the panel.',
        },
        mark_spec: {
          type: 'string',
          description:
            'For mark_type "geometry" — a JSON string: {"concept":"one line on what the mark means","elements":[ ... ]}. Elements are the primitives from your Logo-room brief (disc, ring, polygon, star, arc, leaf, chevron, bar, drop, cut, radial). Everything sits in a 24x24 box centred on (12,12). Reach for "cut" — negative space is the single strongest device you have. Two or three elements, never five.',
        },
        container: {
          type: 'string',
          enum: ['none', 'ring'],
          description: 'For a lettermark only: "none" (the letter alone) or "ring" (the letter set inside an emblem ring).',
        },
        mark: {
          type: 'string',
          description: 'For mark_type "icon" only — a Lucide id from design_find_shape. Pick laterally, not literally.',
        },
        direction: {
          type: 'string',
          description:
            'YOU author this — the concept a designer would brief: what the mark evokes and why. e.g. "a rising arc suggesting momentum", "a leaf cut from a disc — growth, and the space it grows into". One simple idea; great marks are minimal.',
        },
        style: {
          type: 'string',
          enum: ['flat', 'gradient', 'line', 'duotone'],
          description: 'How the mark is painted — a real vector paint, not a prompt word. "flat" (solid fill), "gradient" (a true SVG gradient between the two colours), "line" (an even monoline outline), "duotone" (two-tone). Omit to use the panel.',
        },
        colour: { type: 'string', description: 'The mark\'s colour as #rrggbb. Omit to use the panel / brand primary.' },
        secondary: { type: 'string', description: 'Second colour as #rrggbb — used by the gradient and duotone styles. Omit to use the panel / brand accent.' },
        wordmark_colour: {
          type: 'string',
          description: 'The WORDMARK\'s colour, which is its own decision: "ink" (a deep tint of the brand hue — the usual choice, keeps the mark dominant), "brand" (the brand colour itself — bolder, can fight the mark), or an explicit #rrggbb. Omit to use the panel.',
        },
        font: {
          type: 'string',
          description:
            'Wordmark font, chosen by brand feel. Sans: Montserrat, Sora, Inter, Space Grotesk, Archivo, Work Sans, DM Sans. Serif/slab: Fraunces, Playfair Display, Zilla Slab, Bitter. Display: Bricolage Grotesque, Anton, Bebas Neue (CAPS ONLY), Righteous. Script/cursive: Great Vibes (formal calligraphy), Lobster (retro sign-painter), Pacifico (casual brush), Sacramento (delicate monoline — weak at small sizes). Mono: Space Mono. A script or display face is a real commitment — pick one when the brand genuinely calls for it, not by default. Omit to auto-pick from the brand style words.',
        },
        brand_name: { type: 'string', description: "The name to typeset. Omit to use the active brand kit's name." },
      },
      required: ['direction'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const refused = headlessRoomRefusal(context);
    if (refused) return refused;
    const control = getControl(context);
    if (!control) return { success: false, output: NO_CANVAS };
    const direction = (args.direction as string | undefined)?.trim();
    if (!direction) return { success: false, output: 'Missing `direction` — the concept of the mark, authored by you.' };
    // Fail here rather than in the canvas: a bad spec should tell her exactly what broke.
    if (args.mark_type === 'geometry' && typeof args.mark_spec === 'string') {
      try {
        const parsed = JSON.parse(args.mark_spec) as { elements?: unknown };
        if (!Array.isArray(parsed.elements) || parsed.elements.length === 0) {
          return { success: false, output: 'mark_spec parsed but has no `elements` array. Compose the mark from the primitives — two or three elements.' };
        }
      } catch (err) {
        return { success: false, output: `mark_spec is not valid JSON (${err instanceof Error ? err.message : String(err)}). Send it as a JSON string: {"concept":"…","elements":[…]}` };
      }
    }
    try {
      const res = await control('generate_logo', {
        direction, form: args.form, tagline: args.tagline, mark_type: args.mark_type, mark_spec: args.mark_spec,
        container: args.container, mark: args.mark, style: args.style, colour: args.colour, secondary: args.secondary,
        wordmark_colour: args.wordmark_colour, font: args.font, brand_name: args.brand_name,
      });
      if (!res.ok) return { success: false, output: res.error || 'Logo generation failed.' };
      const d = res.data as { brandName?: string; font?: string; variants?: number; markType?: string; style?: string; concept?: string; preview?: string } | undefined;
      // The rendered lockup comes back as base64 so the agent's vision pipeline
      // feeds it to Ava as an image — she SEES what she made instead of designing
      // blind, which is the whole difference between iterating and re-describing.
      const { preview, ...meta } = d ?? {};
      return {
        success: true,
        output: `Designed the logo for "${d?.brandName ?? 'the brand'}" — ${d?.markType ?? 'a'} mark${d?.concept ? ` (${d.concept})` : ''}, ${d?.style ?? 'flat'} style, set in ${d?.font ?? 'a real font'}; ${d?.variants ?? 'several'} variants on the canvas.` +
          (preview
            ? ` LOOK at the image of the primary lockup now. Judge it honestly as a designer would: does the mark read and feel distinctive (not a generic star/blob)? Does the TYPE suit the brand's emotion, or is it a safe default? Do the mark and word sit well together? If any of that is weak, say so plainly and remake it BETTER — a different font register, a stronger mark idea — don't just re-describe the same thing. If it genuinely works, say why, then offer to set it as the brand logo.`
            : ` Describe what you made and why, then offer to set it as the brand logo or try another direction.`),
        metadata: {
          ...meta,
          ...(preview ? { base64_image: preview, mime_type: 'image/png' } : {}),
        } as Record<string, unknown>,
      };
    } catch (err) {
      return { success: false, output: `Logo generation failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
}

// ── design_explore_logos ─────────────────────────────────────────────────────
// Best-of-N. YOU author several DISTINCT directions; this renders them all into
// one numbered contact sheet and returns it as an image so you can SEE them side
// by side and pick — the way a designer works, not one blind shot.
export class DesignExploreLogosTool implements Tool {
  readonly name = 'design_explore_logos';
  readonly description =
    'Explore several logo DIRECTIONS at once. You author 3–4 genuinely different candidates (different mark ideas, forms, fonts); it renders them all into one numbered grid and returns it as an image so you can compare and pick the strongest. Instant and free — it runs on this machine. Use this to lead with real options instead of one guess.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_explore_logos',
    description:
      'Render 2–5 DISTINCT logo directions into one numbered contact sheet (returned as an image) so you can compare them and pick. Author candidates that genuinely differ — vary the mark concept, the form (combination vs emblem), and the font — don\'t submit five near-identical marks. After you see them, pick the strongest, say why, and make it with design_generate_logo. Brand name/palette come from the active kit unless a candidate overrides.',
    parameters: {
      type: 'object',
      properties: {
        brand_name: { type: 'string', description: "The name to typeset across all candidates. Omit to use the active brand kit's name." },
        candidates: {
          type: 'array',
          description: '2–5 distinct directions. Each is the same shape as a design_generate_logo call: { direction, form?, tagline?, mark_type?, mark_spec?, container?, mark?, style?, colour?, secondary?, wordmark_colour?, font? }. Make them genuinely different from each other.',
          items: {
            type: 'object',
            properties: {
              direction: { type: 'string', description: 'The concept of this candidate — what the mark means.' },
              form: { type: 'string', enum: ['combination', 'emblem'] },
              tagline: { type: 'string' },
              mark_type: { type: 'string', enum: ['geometry', 'letter', 'icon'] },
              mark_spec: { type: 'string', description: 'For geometry — the JSON mark spec string.' },
              container: { type: 'string', enum: ['none', 'ring'] },
              mark: { type: 'string' },
              style: { type: 'string', enum: ['flat', 'gradient', 'line', 'duotone'] },
              colour: { type: 'string' },
              secondary: { type: 'string' },
              wordmark_colour: { type: 'string' },
              font: { type: 'string' },
            },
            required: ['direction'],
          },
        },
      },
      required: ['candidates'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const refused = headlessRoomRefusal(context);
    if (refused) return refused;
    const control = getControl(context);
    if (!control) return { success: false, output: NO_CANVAS };
    const candidates = Array.isArray(args.candidates) ? args.candidates as Record<string, unknown>[] : [];
    if (candidates.length < 2) return { success: false, output: 'Give at least two distinct candidates to explore.' };
    // Validate any geometry specs up front so a bad one names itself.
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (c.mark_type === 'geometry' && typeof c.mark_spec === 'string') {
        try {
          const parsed = JSON.parse(c.mark_spec) as { elements?: unknown };
          if (!Array.isArray(parsed.elements) || parsed.elements.length === 0) return { success: false, output: `Candidate ${i + 1}: mark_spec has no elements.` };
        } catch (err) {
          return { success: false, output: `Candidate ${i + 1}: mark_spec is not valid JSON (${err instanceof Error ? err.message : String(err)}).` };
        }
      }
    }
    try {
      const res = await control('explore_logos', { brand_name: args.brand_name, candidates });
      if (!res.ok) return { success: false, output: res.error || 'Exploration failed.' };
      const d = res.data as { count?: number; preview?: string } | undefined;
      const { preview, ...meta } = d ?? {};
      return {
        success: true,
        output: `Rendered ${d?.count ?? 'several'} directions into one grid, numbered left to right, top to bottom.` +
          (preview
            ? ` LOOK at the image now and judge them as a designer: which mark is most distinctive, which type best fits the brand's emotion, which lockup sits best? Pick the strongest (or the best parts of two), say plainly WHY it wins over the others, then make it properly with design_generate_logo. If none are good enough, say so and explore a fresh set.`
            : ` Compare them, pick the strongest, and make it with design_generate_logo.`),
        metadata: {
          ...meta,
          ...(preview ? { base64_image: preview, mime_type: 'image/png' } : {}),
        } as Record<string, unknown>,
      };
    } catch (err) {
      return { success: false, output: `Exploration failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
}

// ── design_generate_voice ────────────────────────────────────────────────────
// A voiceover, by the maker they chose (Qwen or MiniMax). YOU author the script
// (the exact words) and choose the voice, pace and loudness from what you gauged. To voice a translated read, translate the
// script yourself and set `language` — the same voice speaks it. Renders
// synchronously to the Open Canvas as a scrubable waveform.
export class DesignGenerateVoiceTool implements Tool {
  readonly name = 'design_generate_voice';
  readonly requiresProviderKey = MEDIA_MAKERS;
  readonly description =
    'Generate a voiceover on the Open Canvas. YOU author the script (the exact words) and choose the voice, pace and loudness from what you gauged. Pick a voice from the roster of whoever makes it; translate the script yourself and set the language to voice it in another language in the SAME voice. It is a real charge on their own account — say what you will make and get a yes first.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_generate_voice',
    description:
      'Generate a spoken voiceover on the canvas. YOU author the script (the exact words to speak, verbatim) and ' +
      'choose the voice, pace and loudness, drawn from what you gauged the user wants. Two makers read aloud, Qwen and ' +
      'MiniMax, each with its own voices, and the studio uses the one they chose. Call this with voice "list" to see that ' +
      'maker\'s voices for a language: it makes nothing and costs nothing. To voice a TRANSLATED read, translate the script YOURSELF into the target language and set `language` — ' +
      'the same voice speaks it. Pace and volume are real numeric controls; tone comes from the voice, ' +
      'so choose the voice for the tone you want. It takes a few seconds and appears as a scrubable waveform. ' +
      'It is a real charge on their own account — say what you will make and get a yes first.',
    parameters: {
      type: 'object',
      properties: {
        script: {
          type: 'string',
          description:
            'YOU author this — the exact words to be spoken, verbatim. Write the read the way a scriptwriter would: ' +
            'natural, paced for the ear, with punctuation that shapes the delivery.',
        },
        voice: {
          type: 'string',
          description:
            'Which voice reads it, or "list" to see the voices of whoever is making it. MiniMax has 331, so list them for ' +
            'the language you want. Qwen has these: ' +
            TTS_VOICE_CATALOGUE.map((v) => `${v.id} (${v.gender === 'female' ? 'F' : 'M'}, ${v.style})`).join(', ') +
            '. This is the MOST important choice you make, because written delivery direction is ignored: ' +
            'tone comes from the voice. The ones marked with a place or a language ' +
            'carry that accent audibly, so pick one only when the read wants it. Leave it out to use the voice already chosen in the studio.',
        },
        language: {
          type: 'string',
          description:
            'The SPOKEN language (e.g. "English", "French", "Japanese"). Default "English". When the user wants a ' +
            'translated voiceover, translate the script YOURSELF into that language and set this — the SAME voice speaks it.',
        },
        speech_rate: {
          type: 'number',
          description:
            'How fast it is read, as a multiplier on the natural pace of the voice. 1.0 is the voice as-is, ' +
            '0.5 half speed, 2.0 double; outside 0.5-2.0 is refused. MEASURED, and one of only two delivery ' +
            'controls that change the read. Omit it to leave the voice at its own pace.',
        },
        volume: {
          type: 'number',
          description:
            'How loud, 0-100. MEASURED as linear, and the DEFAULT is 75 — so sending 50 makes it quieter, ' +
            'not neutral. 100 does not clip. Omit it unless the user asked for a change.',
        },
        emotion: {
          type: 'string',
          description:
            `Only when MiniMax makes it: ${MINIMAX_EMOTIONS_TEXT}. Leave it out for the voice's natural read, which suits most scripts.`,
        },
        name: NAME_PARAM,
      },
      required: ['script'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const refused = headlessRoomRefusal(context);
    if (refused) return refused;
    // Who would make it decides which voices exist, so a voice is checked here,
    // before anything is charged.
    const language = (args.language as string | undefined)?.trim();
    const asked = (args.voice as string | undefined)?.trim();
    const maker = makerFor('voice', context);
    let voice = asked;
    if (maker && asked) {
      const roster = maker === 'minimax'
        ? minimaxVoicesFor(language).map((v) => `${v.id}${v.about ? `: ${v.about}` : ''}`)
        : TTS_VOICE_CATALOGUE.map((v) => `${v.id}: ${v.gender}, ${v.style}`);
      const who = maker === 'minimax' ? 'MiniMax' : 'Qwen';
      if (asked.toLowerCase() === 'list') {
        return { success: true, output: `${who} is making voiceovers. Its voices${maker === 'minimax' ? ` for ${language || 'English'}` : ''}:\n${roster.join('\n')}` };
      }
      voice = maker === 'minimax'
        ? minimaxVoiceFor(asked, language)?.id
        : TTS_VOICES.find((v) => v.toLowerCase() === asked.toLowerCase());
      if (!voice) {
        return { success: false, output: `${who} has no voice called "${asked}", so nothing was made or charged. Choose one of these:\n${roster.join('\n')}` };
      }
    }
    const control = getControl(context);
    if (!control) return { success: false, output: NO_CANVAS };
    const script = (args.script as string | undefined)?.trim();
    if (!script) return { success: false, output: 'Missing `script` — the words to speak, authored by you.' };
    try {
      const res = await control('generate_voice', {
        script,
        voice,
        language: args.language,
        speech_rate: args.speech_rate,
        volume: args.volume,
        emotion: args.emotion,
        name: pieceName(args.name),
      });
      if (!res.ok) return { success: false, output: res.error || 'Voice generation failed.' };
      const d = res.data as { voice?: string; credits?: number } | undefined;
      return {
        success: true,
        output: `Voiced it — it's on the canvas. ${savedAs(pieceName(args.name))} Ask if they want a different read.`.replace(/\s+/g, ' ').trim(),
        metadata: d,
      };
    } catch (err) {
      return { success: false, output: `Voice generation failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
}
