/**
 * An icon is finished as one file per size (fire-1024.png down to fire-16.png,
 * and fire.ico). They are all real finished files, but one thing to look at, so
 * lists show them as one tile. Pure: the apps' screens read this too.
 *
 * A logo set is the same idea: each piece (the logo, side by side, the mark) is one
 * tile holding its light, dark and one-colour files as SVG and PNG.
 */

const SIZED = /^(.*?)-(\d{2,4})(?:x\2)?\.(?:png|webp)$/i;
const ICO = /^(.*?)\.ico$/i;

/** "final/fire-64.png" is 64px of "final/fire"; an .ico is size 0. Null when the name carries no size. */
export function iconSizeOf(file: string): { base: string; size: number } | null {
  const sized = SIZED.exec(file);
  // Under 16 it is a number in a name ("idea-12"), not an icon's size.
  if (sized && Number(sized[2]) >= 16) return { base: sized[1], size: Number(sized[2]) };
  const ico = ICO.exec(file);
  return ico ? { base: ico[1], size: 0 } : null;
}

const LOGO = /^(.+)-(logo|side|stacked|mark|name)-(on-light|on-dark|black|white)\.(png|svg)$/i;

/** "final/fern-mark-on-dark.svg" is the piece "mark" of the set "final/fern". Null for anything else. */
export function logoPieceOf(file: string): { set: string; piece: string; look: string; type: string } | null {
  const m = LOGO.exec(file);
  return m ? { set: m[1], piece: m[2].toLowerCase(), look: m[3].toLowerCase(), type: m[4].toLowerCase() } : null;
}

/** The logo sets among these files: the ones with the logo itself, light and dark. */
export function logoSetsIn(files: readonly string[]): string[] {
  return [...new Set(files.flatMap((f) => { const p = logoPieceOf(f); return p?.piece === 'logo' ? [p.set] : []; }))]
    .filter((s) => files.includes(`${s}-logo-on-light.png`) && files.includes(`${s}-logo-on-dark.png`));
}

const STATE = /^(.+?)-(blank-)?(normal|hover|pressed|disabled|focused|selected)(?:@\dx)?\.(png|webp|svg)$/i;

/** A UI set's files carry their scale: "final/panel@2x.png" is "final/panel" at twice the size.
 *  The 1x file has no mark, so its scale is 1. */
export function uiScaleOf(file: string): { base: string; scale: number } {
  const m = /^(.*?)(?:@(\d)x)?(?:\.9)?\.[^./\\]+$/.exec(file);
  return { base: m?.[1] ?? file, scale: Number(m?.[2] ?? 1) };
}

/** "final/play-blank-hover.png" is the hover state of the control "final/play". Null for anything else. */
export function uiStateOf(file: string): { control: string; state: string; blank: boolean } | null {
  const m = STATE.exec(file);
  return m ? { control: m[1], state: m[3].toLowerCase(), blank: !!m[2] } : null;
}

/** The controls among these files: the ones with a normal state and at least one more. */
export function uiControlsIn(files: readonly string[]): string[] {
  const got = files.flatMap((f) => { const s = uiStateOf(f); return s && !s.blank ? [s] : []; });
  return [...new Set(got.filter((s) => s.state === 'normal').map((s) => s.control))]
    .filter((c) => got.some((s) => s.control === c && s.state !== 'normal'));
}

/** The files that belong beside a finished one: a sprite sheet's map, and the borders of
 *  a panel or control that stretches. Names only; whether they exist is the caller's to check. */
export function sideFilesOf(file: string): string[] {
  const stem = file.replace(/(\.9)?\.[^./\\]+$/, '');
  return [`${stem}.json`, `${uiStateOf(file)?.control ?? uiScaleOf(file).base}-borders.json`];
}

export interface FinalTile<T> { item: T; files: string[] }

/** Finished files as tiles, in order: an icon's sizes are one tile, shown by its largest,
 *  each
 *  piece of a logo set is one, shown by its PNG for light backgrounds, and so is a
 *  control with its states, shown by its normal one. A UI piece at several scales is
 *  one too, with its SVG, shown by its real-size file. */
export function groupFinals<T extends { file: string }>(finals: readonly T[]): Array<FinalTile<T>> {
  const count = new Map<string, number>();
  for (const f of finals) { const s = iconSizeOf(f.file); if (s?.size) count.set(s.base, (count.get(s.base) ?? 0) + 1); }
  const tiles: Array<FinalTile<T>> = [];
  const at = new Map<string, FinalTile<T>>();
  const sets = new Set(logoSetsIn(finals.map((f) => f.file)));
  const controls = new Set(uiControlsIn(finals.map((f) => f.file)));
  const scaled = new Set(finals.map((f) => uiScaleOf(f.file)).filter((s) => s.scale > 1).map((s) => s.base));
  for (const item of finals) {
    const l = logoPieceOf(item.file);
    if (l && sets.has(l.set)) {
      const key = `${l.set}|${l.piece}`;
      const have = at.get(key);
      if (!have) { const tile = { item, files: [item.file] }; tiles.push(tile); at.set(key, tile); continue; }
      have.files.push(item.file);
      if (l.look === 'on-light' && l.type === 'png') have.item = item;
      continue;
    }
    const u = uiStateOf(item.file);
    // A control's SVG carries no state: play.svg, and play-blank.svg without its words.
    const drawn = /^(.*?)(?:-blank)?\.svg$/i.exec(item.file)?.[1];
    const control = u && controls.has(u.control) ? u.control : drawn && controls.has(drawn) ? drawn : null;
    if (control) {
      const key = `${control}|states`;
      const have = at.get(key);
      if (!have) { const tile = { item, files: [item.file] }; tiles.push(tile); at.set(key, tile); continue; }
      have.files.push(item.file);
      if (u?.state === 'normal' && !u.blank && uiScaleOf(item.file).scale === 1) have.item = item;
      continue;
    }
    const { base, scale } = uiScaleOf(item.file);
    if (scaled.has(base)) {
      const key = `${base}|scales`;
      const have = at.get(key);
      if (!have) { const tile = { item, files: [item.file] }; tiles.push(tile); at.set(key, tile); continue; }
      have.files.push(item.file);
      if (scale === 1 && /[^9]\.png$/i.test(item.file) && !/\.9\.png$/i.test(item.file)) have.item = item;
      continue;
    }
    const s = iconSizeOf(item.file);
    const key = s && (count.get(s.base) ?? 0) >= 2 ? s.base : null;
    const have = key === null ? undefined : at.get(key);
    if (!have) {
      const tile = { item, files: [item.file] };
      tiles.push(tile);
      if (key !== null) at.set(key, tile);
      continue;
    }
    have.files.push(item.file);
    if ((s?.size ?? 0) > (iconSizeOf(have.item.file)?.size ?? 0)) have.item = item;
  }
  return tiles;
}
