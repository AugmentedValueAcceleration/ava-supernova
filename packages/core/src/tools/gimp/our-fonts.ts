/**
 * The 20 fonts Ava brings with her, for GIMP (plan 2026-12-25-gimp-then-blender,
 * part 2). GIMP is started with their folder added to its own, so they work with
 * nothing installed and the person's GIMP is never changed: the added folder is
 * in a copy of their settings, used for Ava's run and then deleted.
 *
 * Tested on GIMP 3.2.8 on Windows, 25 Dec 2026: a file made with one of these
 * looks right in a GIMP that doesn't have the font. Only retyping the words
 * changes the letters.
 *
 * All are OFL. Their licence files sit in licenses/ beside them and ship too.
 */

import { existsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export interface OurFont {
  family: string;
  /** The one weight she brings, in the words people use. */
  style: string;
  weight: number;
  file: string;
  /** What GIMP calls it, which for some is not what anyone would type. */
  gimp: string;
}

export const OUR_FONTS: readonly OurFont[] = [
  { family: 'Anton', style: 'Regular', weight: 400, file: 'Anton-Regular.ttf', gimp: 'Anton Regular' },
  { family: 'Archivo', style: 'Bold', weight: 700, file: 'Archivo-Bold.ttf', gimp: 'Archivo SemiBold Bold' },
  { family: 'Bebas Neue', style: 'Regular', weight: 400, file: 'BebasNeue-Regular.ttf', gimp: 'Bebas Neue Regular' },
  { family: 'Bitter', style: 'SemiBold', weight: 600, file: 'Bitter-SemiBold.ttf', gimp: 'Bitter Thin SemiBold' },
  { family: 'Bricolage Grotesque', style: 'Bold', weight: 700, file: 'BricolageGrotesque-Bold.ttf', gimp: 'Bricolage Grotesque 96pt ExtraBold Bold' },
  { family: 'DM Sans', style: 'Bold', weight: 700, file: 'DMSans-Bold.ttf', gimp: 'DM Sans 9pt Bold' },
  { family: 'Fraunces', style: 'SemiBold', weight: 600, file: 'Fraunces-SemiBold.ttf', gimp: 'Fraunces SemiBold' },
  { family: 'Great Vibes', style: 'Regular', weight: 400, file: 'GreatVibes-Regular.ttf', gimp: 'Great Vibes Regular' },
  { family: 'Inter', style: 'Bold', weight: 700, file: 'Inter-Bold.ttf', gimp: 'Inter Bold' },
  { family: 'Lobster', style: 'Regular', weight: 400, file: 'Lobster-Regular.ttf', gimp: 'Lobster Regular' },
  { family: 'Montserrat', style: 'Bold', weight: 700, file: 'Montserrat-Bold.ttf', gimp: 'Montserrat Thin Bold' },
  { family: 'Pacifico', style: 'Regular', weight: 400, file: 'Pacifico-Regular.ttf', gimp: 'Pacifico Regular' },
  { family: 'Playfair Display', style: 'Bold', weight: 700, file: 'PlayfairDisplay-Bold.ttf', gimp: 'Playfair Display Bold' },
  { family: 'Righteous', style: 'Regular', weight: 400, file: 'Righteous-Regular.ttf', gimp: 'Righteous Regular' },
  { family: 'Sacramento', style: 'Regular', weight: 400, file: 'Sacramento-Regular.ttf', gimp: 'Sacramento Regular' },
  { family: 'Sora', style: 'Bold', weight: 700, file: 'Sora-Bold.ttf', gimp: 'Sora Bold' },
  { family: 'Space Grotesk', style: 'SemiBold', weight: 600, file: 'SpaceGrotesk-SemiBold.ttf', gimp: 'Space Grotesk Light SemiBold' },
  { family: 'Space Mono', style: 'Bold', weight: 700, file: 'SpaceMono-Bold.ttf', gimp: 'Space Mono Bold' },
  { family: 'Work Sans', style: 'SemiBold', weight: 600, file: 'WorkSans-SemiBold.ttf', gimp: 'Work Sans SemiBold' },
  { family: 'Zilla Slab', style: 'SemiBold', weight: 600, file: 'ZillaSlab-SemiBold.ttf', gimp: 'Zilla Slab SemiBold Regular' },
];

/** "Bitter SemiBold": the name she uses and the person reads. */
export const ourFontName = (f: OurFont): string => `${f.family} ${f.style}`;

/** One of hers, by family, by family and weight, or by GIMP's name for it. */
export function ourFont(name: string): OurFont | null {
  const low = name.trim().toLowerCase();
  return OUR_FONTS.find((f) => [f.family, ourFontName(f), f.gimp].some((n) => n.toLowerCase() === low)) ?? null;
}

/** Where they are: beside the bundle in both apps, or in core's vendor folder. */
export function ourFontsDir(): string | null {
  const candidates: string[] = [];
  if (typeof __dirname !== 'undefined') candidates.push(join(__dirname, 'design-fonts'));
  try {
    candidates.push(fileURLToPath(new URL('../../../vendor/design-fonts', import.meta.url)));
  } catch { /* bundled: no import.meta */ }
  return candidates.find((d) => existsSync(join(d, OUR_FONTS[0].file))) ?? null;
}

/** The folder where GIMP keeps this person's settings. */
export function gimpProfileDir(version: string, platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
  if (env.GIMP3_DIRECTORY) return env.GIMP3_DIRECTORY;
  const series = version.split('.').slice(0, 2).join('.');
  if (platform === 'win32') return join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'GIMP', series);
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'GIMP', series);
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'GIMP', series);
}

const FONT_PATH = /\(font-path\s+"((?:[^"\\]|\\.)*)"\s*\)/g;

/** Their settings with one folder added to where GIMP looks for fonts. */
export function gimprcWithFonts(theirs: string, folder: string, sep: string = delimiter): string {
  // The last one wins in GIMP, so that is the one to add to.
  const now = [...theirs.matchAll(FONT_PATH)].at(-1)?.[1] ?? `\${gimp_dir}/fonts${sep}\${gimp_data_dir}/fonts`;
  const ours = folder.replace(/\\/g, '/').replace(/"/g, '\\"');
  return `${theirs.replace(FONT_PATH, '').trimEnd()}\n(font-path "${now}${sep}${ours}")\n`;
}

/**
 * What to add when starting GIMP so it has her fonts. Empty when that can't be
 * done safely: a run without her fonts beats one without the person's settings.
 */
export async function withOurFonts(version: string): Promise<{ args: string[]; done: () => Promise<void> }> {
  const none = { args: [], done: async () => {} };
  const folder = ourFontsDir();
  if (!folder) return none;
  let theirs = '';
  try {
    theirs = await readFile(join(gimpProfileDir(version), 'gimprc'), 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') return none;
  }
  const path = join(tmpdir(), `ava-gimprc-${randomUUID()}`);
  try {
    await writeFile(path, gimprcWithFonts(theirs, folder), 'utf-8');
  } catch { return none; }
  return { args: ['--gimprc', path], done: () => rm(path, { force: true }).catch(() => {}) };
}

/** For the runner: the names people use → GIMP's names. */
export function ourFontsForRunner(): Array<{ family: string; name: string; gimp: string }> {
  return OUR_FONTS.map((f) => ({ family: f.family, name: ourFontName(f), gimp: f.gimp }));
}
