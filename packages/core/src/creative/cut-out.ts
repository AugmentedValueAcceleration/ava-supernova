/**
 * Cutting a piece out of the flat background it was made on (plan
 * 2026-12-25-gimp-then-blender, part 3).
 *
 * matteWhite (image-local.ts) clears every near-white pixel wherever it is, so
 * a highlight, an eye or a white label goes see-through with the background.
 * This starts at the edges of the picture and clears only what the background
 * really reaches, on any flat colour. Then it takes the background's colour back
 * out of the soft edge, so there is no pale rim on a dark page.
 */
import { decodeImage, encodePng, type RawImage } from './image-local.js';

export interface CutOut {
  png: Buffer;
  /** Its size once the empty space round it is gone. */
  width: number;
  height: number;
  /** Closed-in gaps that were cleared too, such as the inside of a handle. */
  holes: number;
  /** A soft glow painted round it: taken off, or left on because it had no clear end. */
  haze: 'none' | 'removed' | 'left';
  /** The piece runs off the edge of the picture, so part of it is missing. */
  cropped: boolean;
}

/** The background has to be this even, or it can't be told from the piece. */
const EVEN = 28;
/** How far from the background's colour still counts as background. */
const SAME = 16;
/** A painted glow fades out into the background: no paler than this, and no steeper than this from pixel to pixel. */
const HAZE = 70;
const HAZE_STEP = 6;
/** Pixels in from the edge that hold a mix of piece and background. */
const BAND = 3;

function backgroundOf(img: RawImage): { colour: [number, number, number]; spread: number } {
  const { width: w, height: h, data: d } = img;
  const at: number[] = [];
  const ring = Math.max(2, Math.round(Math.min(w, h) * 0.01));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < ring || y < ring || x >= w - ring || y >= h - ring) at.push((y * w + x) * 4);
  const mid = [0, 1, 2].map((c) => at.map((i) => d[i + c]).sort((a, b) => a - b)[at.length >> 1]) as [number, number, number];
  const off = at.map((i) => Math.max(...mid.map((m, c) => Math.abs(d[i + c] - m)))).sort((a, b) => a - b);
  // Four fifths, so a piece touching one edge doesn't read as an uneven background.
  return { colour: mid, spread: off[Math.floor(off.length * 0.8)] };
}

/** Null when the background isn't one flat colour: there is nothing safe to cut along. */
export function cutOutPixels(img: RawImage): { img: RawImage; holes: number; cropped: boolean; haze: CutOut['haze'] } | null {
  const { width: w, height: h, data: d } = img;
  const n = w * h;
  const { colour: B, spread } = backgroundOf(img);
  if (spread > EVEN) return null;
  const off = new Uint8Array(n);
  for (let i = 0; i < n; i++) off[i] = Math.max(Math.abs(d[i * 4] - B[0]), Math.abs(d[i * 4 + 1] - B[1]), Math.abs(d[i * 4 + 2] - B[2]));

  const clear = new Uint8Array(n);
  const queue = new Int32Array(n);
  const spreadFrom = (start: number[], limit: number, seen: Uint8Array): number => {
    let head = 0, tail = 0;
    for (const s of start) if (!seen[s] && off[s] <= limit) { seen[s] = 1; queue[tail++] = s; }
    while (head < tail) {
      const p = queue[head++], x = p % w;
      for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (q >= 0 && q < n && !seen[q] && off[q] <= limit) { seen[q] = 1; queue[tail++] = q; }
      }
    }
    return tail;
  };
  const edge: number[] = [];
  for (let x = 0; x < w; x++) edge.push(x, n - w + x);
  for (let y = 0; y < h; y++) edge.push(y * w, y * w + w - 1);
  spreadFrom(edge, SAME, clear);
  // On a strong colour such as green, a near match can only be background: the art
  // is asked for in anything but. On white or black it could be a pale or dark part.
  const keyed = Math.max(...B) - Math.min(...B) > 100;
  if (keyed) {
    const rim: number[] = [];
    for (let i = 0; i < n; i++) if (!clear[i] && off[i] <= HAZE && [i % w ? i - 1 : -1, i % w < w - 1 ? i + 1 : -1, i - w, i + w].some((q) => q >= 0 && q < n && clear[q])) rim.push(i);
    spreadFrom(rim, HAZE, clear);
  }
  const cropped = edge.filter((p) => !clear[p]).length > (w + h) * 0.02;

  // Gaps the background can't reach. Big, and exactly the background's colour:
  // a highlight is small or shades off, a gap in a handle is flat.
  let holes = 0;
  const looked = clear.slice();
  for (let i = 0; i < n; i++) {
    if (looked[i] || off[i] > SAME / 2) continue;
    const size = spreadFrom([i], SAME / 2, looked);
    if (size < (keyed ? 12 : n * 0.004)) continue;
    holes++;
    const gap = Array.from(queue.subarray(0, size));
    spreadFrom(gap, SAME, clear);
  }

  // A glow painted round the piece is a smooth fade that stops dead at the piece's
  // own edge. Left on, it is a cream sticker on a dark page. Follow the fade, and
  // take it off only if it really does stop at an edge: a pale piece shades off
  // the same way but never stops, and clearing that would eat the piece.
  let haze: CutOut['haze'] = 'none';
  {
    const fade = clear.slice();
    const glow: Int32Array[] = [];
    let head = 0, tail = 0;
    const beside = (p: number) => { const x = p % w; return [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]; };
    for (let i = 0; i < n; i++) if (clear[i] && beside(i).some((q) => q >= 0 && q < n && !clear[q])) queue[tail++] = i;
    const start = tail;
    while (head < tail) {
      const p = queue[head++];
      for (const q of beside(p)) {
        if (q < 0 || q >= n || fade[q]) continue;
        if (off[q] <= HAZE && Math.abs(off[q] - off[p]) <= HAZE_STEP) { fade[q] = 1; queue[tail++] = q; }
      }
    }
    // Looked for a few pixels on, because the edge itself is softened.
    const cliff = (p: number) => {
      const x = p % w, y = (p - x) / w;
      for (let v = Math.max(0, y - 4); v <= Math.min(h - 1, y + 4); v++) for (let u = Math.max(0, x - 4); u <= Math.min(w - 1, x + 4); u++) if (off[v * w + u] > HAZE * 2) return true;
      return false;
    };
    // Each patch of fade is judged on its own. A glow meets the background all along
    // its outside; a pale bevel has an edge there, and was only reached through a
    // soft spot in it.
    let piece = 0;
    for (let i = 0; i < n; i++) if (!fade[i]) piece++;
    const patches = queue.slice(start, tail);
    const done = clear.slice();
    for (const first of patches) {
      if (done[first]) continue;
      done[first] = 1; head = 0; tail = 0; queue[tail++] = first;
      let open = 0, stops = 0, runsOn = 0;
      while (head < tail) {
        const p = queue[head++];
        let atBack = false, atPiece = false;
        for (const q of beside(p)) {
          if (q < 0 || q >= n) continue;
          if (clear[q]) { if (Math.abs(off[p] - off[q]) <= HAZE_STEP) atBack = true; }
          else if (!fade[q]) atPiece = true;
          else if (!done[q]) { done[q] = 1; queue[tail++] = q; }
        }
        if (atBack) open++;
        if (atPiece) { if (cliff(p)) stops++; else runsOn++; }
      }
      if (tail < n * 0.001) continue;
      if (stops > runsOn && open > stops * 0.5 && tail < piece * 3) { glow.push(queue.slice(0, tail)); } else if (runsOn >= stops) haze = 'left';
    }
    if (glow.length) { haze = 'removed'; for (const g of glow) for (const p of g) clear[p] = 1; }
  }

  // Crumbs of background left standing on their own, too small to be anything painted.
  // One pixel in a corner also makes the piece measure as big as the whole picture.
  {
    const seen = clear.slice();
    for (let i = 0; i < n; i++) {
      if (seen[i] || off[i] > HAZE * 2) continue;
      const size = spreadFrom([i], 255, seen);
      if (size < 60) for (let k = 0; k < size; k++) clear[queue[k]] = 1;
    }
  }

  // How far in from the clear part each edge pixel is, and the nearest colour
  // from properly inside, which is what the piece is really made of there.
  const depth = new Uint8Array(n).fill(255);
  let layer: number[] = [];
  for (let i = 0; i < n; i++) if (clear[i]) depth[i] = 0;
  const near = (p: number) => { const x = p % w; return [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w].filter((q) => q >= 0 && q < n); };
  for (let i = 0; i < n; i++) if (!clear[i] && near(i).some((q) => clear[q])) { depth[i] = 1; layer.push(i); }
  const band = [...layer];
  for (let k = 2; k <= BAND; k++) {
    const next: number[] = [];
    for (const p of layer) for (const q of near(p)) if (depth[q] === 255) { depth[q] = k; next.push(q); }
    band.push(...next); layer = next;
  }
  const from = new Int32Array(n).fill(-1);
  let ahead: number[] = [];
  for (const p of band) for (const q of near(p)) if (depth[q] === 255 && from[q] < 0) { from[q] = q; ahead.push(q); }
  while (ahead.length) {
    const next: number[] = [];
    for (const p of ahead) for (const q of near(p)) if (from[q] < 0 && depth[q] > 0 && depth[q] < 255) { from[q] = from[p]; next.push(q); }
    ahead = next;
  }

  const out = new Uint8Array(d);
  for (let i = 0; i < n; i++) if (clear[i]) out.fill(0, i * 4, i * 4 + 4);
  // The backdrop's own colour never shows on the piece's edge.
  const key = B.indexOf(Math.max(...B)), others = [0, 1, 2].filter((c) => c !== key);
  const spill = (p: number) => { out[p * 4 + key] = Math.min(out[p * 4 + key], Math.max(out[p * 4 + others[0]], out[p * 4 + others[1]])); };
  for (const p of band) {
    const f = from[p];
    if (f < 0) { if (keyed) spill(p); continue; }   // too thin to have an inside: a fine line stays as it was drawn
    let up = 0, down = 0;
    for (let c = 0; c < 3; c++) { const F = d[f * 4 + c] - B[c]; up += (d[p * 4 + c] - B[c]) * F; down += F * F; }
    if (down < 900) { if (keyed) spill(p); continue; }   // the piece is about the background's colour here
    const a = Math.min(1, Math.max(0, up / down));
    if (a >= 0.98) { if (keyed) spill(p); continue; }
    out[p * 4 + 3] = Math.round(a * 255);
    for (let c = 0; c < 3; c++) out[p * 4 + c] = a < 0.04 ? 0 : Math.min(255, Math.max(0, Math.round((d[p * 4 + c] - B[c] * (1 - a)) / a)));
    if (keyed) spill(p);
  }
  return { img: { width: w, height: h, data: out }, holes, cropped, haze };
}

/** Everything see-through round the piece, gone. Null when nothing is left. */
function trim(img: RawImage): RawImage | null {
  const { width: w, height: h, data: d } = img;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = y; }
  if (x1 < 0) return null;
  const W = x1 - x0 + 1, H = y1 - y0 + 1;
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) data.set(d.subarray(((y + y0) * w + x0) * 4, ((y + y0) * w + x0 + W) * 4), y * W * 4);
  return { width: W, height: H, data };
}

/** Cut a PNG or JPEG out of its flat background. Null when it can't be done cleanly. */
export async function cutOut(buf: Uint8Array): Promise<CutOut | null> {
  const cut = cutOutPixels(await decodeImage(buf));
  const piece = cut && trim(cut.img);
  if (!cut || !piece) return null;
  return { png: await encodePng(piece), width: piece.width, height: piece.height, holes: cut.holes, cropped: cut.cropped, haze: cut.haze };
}
