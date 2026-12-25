/**
 * design_make_icon_art: the picture maker paints an icon, GIMP finishes it (plan
 * 2026-12-25-gimp-then-blender, part 3).
 *
 * The Icon tab beat the GIMP room because a picture model painted its art, while
 * she built a flame out of shapes. And she had no way to use one here:
 * design_generate_image hands its picture to the Image tab, which takes the
 * person out of the room, and GIMP can only open what is in the work's folder.
 * So this makes the art, cuts it out and puts it there, ready for ava_icon.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FunctionSchema } from '../../providers/types.js';
import type { Tool, ToolExecutionContext, ToolResult, ToolRiskLevel } from '../types.js';
import { MAKER_NAME, MEDIA_MAKERS, type MediaMaker } from '../../creative/media-makers.js';
import { makeImage, resolveMaker } from '../../creative/make-media.js';
import { cutOut } from '../../creative/cut-out.js';
import { imagesDir, modelSlug } from '../blender/paths.js';
import { appendMaking, avaContext, beforeChange } from '../making-record.js';
import { readImageBrief } from './build-image.js';
import { findGimp, gimpMissingMessage } from './find-gimp.js';

const MOST_AT_ONCE = 12;
/** They pay for each one: this many since they last spoke, then she has to ask. */
const MOST_PER_TURN = 16;
const AT_THE_SAME_TIME = 3;
const FETCH_TIMEOUT_MS = 60_000;

const BACKGROUNDS = { white: 'pure white #FFFFFF', black: 'pure black #000000', green: 'bright green #00FF00' } as const;
type Background = keyof typeof BACKGROUNDS;

const KEEP_OUT = 'text, letters, numbers, watermark, frame, border, scene, scenery, ground, floor, cast shadow, reflection, gradient background, glow around the object, several objects, collage, cropped object';

export function iconPrompt(subject: string, look: string, background: Background, matching: boolean): string {
  const place = `Close-up: the object is LARGE and fills the picture, about 85% of its height or width, whole and centred, with only a narrow empty margin. One single object, all its parts joined, on a completely flat ${BACKGROUNDS[background]} background: no shadow, no ground, no scenery, no text. Any light or glow stays INSIDE the object: its outline is crisp, and the background right beside it is still perfectly flat.`;
  return matching
    ? `Draw a different icon that belongs to the same set as the reference picture: ${subject}. Copy the reference's style exactly: the same material, line weight, light direction, level of detail, colours and viewing angle. Do NOT copy its subject. ${look} ${place}`
    : `A single icon: ${subject}. ${look} A bold, simple silhouette that is easy to recognise when it is tiny. ${place}`;
}

const spent = new WeakMap<object, { turn: unknown; made: number }>();
function room(context: ToolExecutionContext, want: number): { left: number; took: (n: number) => void } {
  const shared = context.sharedState;
  if (!shared?.designTurnId) return { left: MOST_PER_TURN, took: () => {} };
  let t = spent.get(shared);
  if (!t || t.turn !== shared.designTurnId) { t = { turn: shared.designTurnId, made: 0 }; spent.set(shared, t); }
  const tally = t;
  return { left: MOST_PER_TURN - tally.made - want, took: (n) => { tally.made += n; } };
}

const dataUrl = (b: Buffer) => `data:image/png;base64,${b.toString('base64')}`;

export interface IconArtDeps { gimp?: () => Promise<unknown>; make?: typeof makeImage; get?: (url: string, signal?: AbortSignal) => Promise<Buffer> }

async function getPicture(url: string, signal?: AbortSignal): Promise<Buffer> {
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!res.ok) throw new Error(`the picture was made but could not be downloaded (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

export class DesignMakeIconArtTool implements Tool {
  readonly name = 'design_make_icon_art';
  readonly requiresProviderKey = MEDIA_MAKERS;
  readonly description = 'Paint the art for an icon or a matching set with the picture maker on their own key, cut out and ready to finish in GIMP.';
  readonly riskLevel: ToolRiskLevel = 'write';
  // The brief they agree on the card names this route and how many pictures.
  readonly requiresConfirmation = false;
  readonly schema: FunctionSchema = {
    name: 'design_make_icon_art',
    description:
      'NEEDS AN AGREED BRIEF that says the picture maker paints this. Paints a RICH icon (depth, light, material: fire, glass, metal, clay, food, creatures), or a whole matching set, ' +
      'then cuts each one out and saves it in the work as art/<name>.png. Next, finish them all in ONE design_build_image run with ava_icon and ava_icon_set. ' +
      'Each picture is a real charge on their own account. Not for flat icons, logos, or anything that must be an SVG: draw those with ava_shape. ' +
      'You see every picture: judge it before you finish it. If one is wrong, ask for that ONE again with a better subject line, not the whole set.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The name of the work, exactly as on its agreed brief.' },
        icons: {
          type: 'array',
          description: `1 to ${MOST_AT_ONCE} icons. The first sets the look and the rest are painted to match it.`,
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Short file name, e.g. "campfire".' },
              subject: { type: 'string', description: 'What it shows, as you would brief an illustrator: the thing, its parts, its pose. "Three crossed logs with a tall rounded flame in three clear tongues".' },
            },
            required: ['name', 'subject'],
          },
        },
        look: { type: 'string', description: 'One art direction for all of them: material, finish, light direction, colours as hex, mood. Never a glow or halo AROUND it: that cannot be cut out, and ava_icon with glow= adds a real one behind it. If it must work on dark AND light, say so here: dark parts need a lighter rim, pale parts a deeper edge.' },
        background: { type: 'string', enum: Object.keys(BACKGROUNDS), description: 'The flat colour it is painted on before it is cut out. white suits most. Use green for white or very pale things, unless they are green; black for glowing or glassy ones.' },
        match: { type: 'string', description: 'When redoing or adding to a set: the art file to match, e.g. "art/campfire.png".' },
      },
      required: ['name', 'icons', 'look'],
    },
  };

  constructor(private readonly deps: IconArtDeps = {}) {}

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const name = String(args.name ?? '').trim();
    const slug = modelSlug(name);
    const brief = slug ? await readImageBrief(slug) : null;
    if (!slug || !brief) return { success: false, output: `Nothing was made or charged: "${name}" has no brief. Propose it first with design_propose_image_brief, saying how many pictures you will make.` };
    if (brief.status !== 'agreed') return { success: false, output: `Nothing was made or charged: the brief for "${name}" is still waiting for them to agree it on the card.` };

    const look = String(args.look ?? '').trim();
    const background: Background = args.background === 'black' || args.background === 'green' ? args.background : 'white';
    const icons = (Array.isArray(args.icons) ? args.icons as Array<Record<string, unknown>> : [])
      .map((i) => ({ file: modelSlug(String(i?.name ?? '')), subject: String(i?.subject ?? '').trim() }));
    if (!look) return { success: false, output: 'Nothing was made or charged: give `look`, the art direction they share.' };
    if (!icons.length || icons.some((i) => !i.file || !i.subject)) return { success: false, output: 'Nothing was made or charged: every icon needs a `name` and a `subject`.' };
    if (new Set(icons.map((i) => i.file)).size !== icons.length) return { success: false, output: 'Nothing was made or charged: two icons have the same name.' };
    if (icons.length > MOST_AT_ONCE) return { success: false, output: `Nothing was made or charged: ${MOST_AT_ONCE} at a time at most.` };
    const tally = room(context, icons.length);
    if (tally.left < 0) return { success: false, output: `Nothing was made or charged: that would be more than ${MOST_PER_TURN} pictures since they last spoke, and they pay for each. Show them what you have, say how many more you'd make and why, and wait.` };

    const state = context.sharedState as Record<string, unknown> | undefined;
    const getKey = state?.getProviderKey as ((p: string) => string | undefined) | undefined;
    const key = (p: MediaMaker) => getKey?.(p) ?? (state?.[`${p}ApiKey`] as string | undefined);
    const maker = resolveMaker('image', { qwen: key('qwen'), minimax: key('minimax') });
    if (!maker) return { success: false, output: 'Nothing was made: painting needs a Qwen or a MiniMax key in Settings. Tell them that in one line, and offer to draw it with shapes instead.' };

    // Before they are charged: with no GIMP here, the art could be painted but never finished.
    if (!(await (this.deps.gimp ?? findGimp)())) return { success: false, output: `Nothing was made or charged. ${gimpMissingMessage()} Tell them that, and walk them through it if they'd like: download it, run the installer with its usual choices, then say "done" and carry on here.` };

    const work = join(imagesDir(), slug);
    const art = join(work, 'art');
    await mkdir(art, { recursive: true });
    await beforeChange(work, 'gimp');

    let match: string | undefined;
    if (typeof args.match === 'string' && args.match.trim()) {
      const file = modelSlug(args.match.replace(/^art\//, '').replace(/\.png$/i, ''));
      const { readFile } = await import('node:fs/promises');
      // The uncut one: it is the picture as the maker painted it.
      const found = await readFile(join(art, 'uncut', `${file}.png`)).catch(() => null);
      if (!found) return { success: false, output: `Nothing was made or charged: there is no "${args.match}" in this work to match.` };
      match = dataUrl(found);
    }

    const make = this.deps.make ?? makeImage;
    const get = this.deps.get ?? getPicture;
    const lines: string[] = [];
    const pictures: string[] = [];
    let made = 0, model = '';
    const paint = async (icon: { file: string; subject: string }, reference?: string): Promise<Buffer | null> => {
      try {
        context.onOutput?.(`Painting ${icon.file}...\n`);
        const pic = await make(maker, { prompt: iconPrompt(icon.subject, look, background, !!reference), negativePrompt: KEEP_OUT, size: '1280*1280', referenceImage: reference, signal: context.signal });
        made++; tally.took(1); model = pic.model;
        const raw = await get(pic.url, context.signal);
        await mkdir(join(art, 'uncut'), { recursive: true });
        await writeFile(join(art, 'uncut', `${icon.file}.png`), raw);
        const cut = await cutOut(raw);
        if (!cut) {
          lines.push(`${icon.file}: painted, but NOT cut out, because its background isn't one flat colour. Look at it; ask for this one again, perhaps on another background.`);
          pictures.push(raw.toString('base64'));
          return null;
        }
        await writeFile(join(art, `${icon.file}.png`), cut.png);
        const small = Math.max(cut.width, cut.height) < 600;
        lines.push(`art/${icon.file}.png, ${cut.width}×${cut.height}, cut out${cut.holes ? `. ${cut.holes} closed-in gap${cut.holes === 1 ? '' : 's'} inside it ${cut.holes === 1 ? 'was' : 'were'} cleared too: check that is right` : ''}${cut.haze === 'removed' ? '. A soft glow painted round it was taken off (ava_icon can add a real one: glow="#hex")' : cut.haze === 'left' ? '. A pale haze may be left round it: look at it on dark, and if it is there ask for this one again on another background' : ''}${cut.cropped ? '. It RUNS OFF THE EDGE of the picture, so part is missing: ask for it again' : ''}${small ? '. It came out small in its frame, so it will be soft at 1024: ask for it again, filling the frame' : ''}.`);
        pictures.push(cut.png.toString('base64'));
        await appendMaking(work, { event: 'art_generated', ...((w) => ({ by: 'ava' as const, ai: w.ai, ask: w.ask }))(avaContext(context)), tool: 'gimp', file: `art/${icon.file}.png`, aiModel: pic.model, prompt: icon.subject, look });
        return raw;
      } catch (err) {
        if (context.signal?.aborted) throw err;
        lines.push(`${icon.file}: not made. ${err instanceof Error ? err.message : String(err)}`);
        return null;
      }
    };

    try {
      let rest = icons;
      if (!match) {
        // The first one sets the look, so it has to be there before the others start.
        const first = await paint(icons[0]);
        rest = icons.slice(1);
        if (rest.length && !first) {
          lines.push('The others were not started: they are painted to match the first.');
          rest = [];
        } else if (first) match = dataUrl(first);
      }
      const queue = [...rest];
      await Promise.all(Array.from({ length: Math.min(AT_THE_SAME_TIME, queue.length) }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) await paint(next, match);
      }));
    } catch {
      return { success: false, output: `Stopped. ${made ? `${made} picture${made === 1 ? ' was' : 's were'} made and charged first.` : 'Nothing was charged.'}` };
    }

    const good = lines.filter((l) => l.startsWith('art/')).length;
    return {
      success: good > 0,
      output: [
        `${made} picture${made === 1 ? '' : 's'} painted by ${MAKER_NAME[maker.maker]}${model ? ` (${model})` : ''} on their own key.`,
        ...lines,
        good ? 'LOOK at each one now: is it plainly the thing, whole, clean at the edges, and do they match? If one is wrong, redo that one. When they are right, finish them all in ONE design_build_image run. This is the whole script, nothing to look up:\n' +
          icons.filter((i) => lines.some((l) => l.startsWith(`art/${i.file}.png`))).map((i) => { const v = i.file.replace(/[^a-z0-9]+/g, '_'); return `i_${v} = ava_icon("${i.file}", "art/${i.file}.png")   # with glow="#hex" when the brief wants a glow round it\nava_icon_set(i_${v}, "${i.file}")`; }).join('\n') +
          '\nDo not recolour, trim or key painted art with filters: that spoils it (a yellow flame turned see-through that way). If the art itself is wrong, ask for that one again. These are painted pixels, so no SVG: say that plainly if they expected one.' : 'None can be used yet. Fix what is said above before trying again; each try is a charge.',
      ].join('\n'),
      metadata: { work: slug, ...(pictures.length ? { base64_image: pictures[0], mime_type: 'image/png', more_images: pictures.slice(1) } : {}) },
    };
  }
}
