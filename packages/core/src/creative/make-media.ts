/**
 * Make a picture, a clip or a voiceover with whichever maker they chose, on
 * their own key. The one door both apps use, so Ava, the panel and the GIMP
 * room can never disagree about who makes what.
 */
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AVA_HOME } from '../core/constants.js';
import { qwenImage, qwenTts, waitForClip, wanStatus, wanSubmit } from './dashscope.js';
import { minimaxImage, minimaxTts, minimaxVideoStatus, minimaxVideoSubmit } from './minimax.js';
import {
  CLIP_SECONDS, MEDIA_KINDS, MEDIA_MAKERS, clipTooLong, pickMaker,
  type MakerChoices, type MediaKind, type MediaMaker,
} from './media-makers.js';

// ── The choice ───────────────────────────────────────────────────────────────

/** In ~/.ava, so a choice made in one app is the choice in the other. */
export const makerChoicesFile = () => process.env.AVA_MEDIA_MAKERS_FILE || join(AVA_HOME, 'media-makers.json');

/** What they chose for each kind. Empty when they have not, or the file cannot be read. */
export function readMakerChoices(): MakerChoices {
  const out: MakerChoices = {};
  try {
    const file = makerChoicesFile();
    if (!existsSync(file)) return out;
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    for (const kind of MEDIA_KINDS) {
      if (MEDIA_MAKERS.includes(saved?.[kind] as MediaMaker)) out[kind] = saved[kind] as MediaMaker;
    }
  } catch { /* no choice made */ }
  return out;
}

export async function saveMakerChoice(kind: MediaKind, maker: MediaMaker): Promise<MakerChoices> {
  if (!MEDIA_KINDS.includes(kind) || !MEDIA_MAKERS.includes(maker)) throw new Error('Not a maker or a kind of piece the studio knows');
  const next = { ...readMakerChoices(), [kind]: maker };
  const file = makerChoicesFile();
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID().slice(0, 8)}.tmp`;
  await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  await rename(tmp, file);
  return next;
}

export type MakerKeys = Partial<Record<MediaMaker, string | undefined>>;

/** Who makes this kind of piece now, and with which key. Null with neither key. */
export function resolveMaker(kind: MediaKind, keys: MakerKeys): { maker: MediaMaker; key: string } | null {
  const maker = pickMaker(readMakerChoices()[kind], (m) => !!keys[m]);
  return maker ? { maker, key: keys[maker]! } : null;
}

// ── The making ───────────────────────────────────────────────────────────────

export interface MadeWith { maker: MediaMaker; key: string }

export interface ImageRequest {
  prompt: string;
  referenceImage?: string;
  size?: string;
  negativePrompt?: string;
  signal?: AbortSignal;
}

export const makeImage = (w: MadeWith, o: ImageRequest): Promise<{ url: string; model: string }> =>
  (w.maker === 'minimax' ? minimaxImage(w.key, o) : qwenImage(w.key, o));

export interface VoiceRequest {
  text: string;
  voice?: string;
  language?: string;
  speechRate?: number;
  volume?: number;
  /** MiniMax only: Qwen's voices take their tone from the voice itself. */
  emotion?: string;
  signal?: AbortSignal;
}

/** The voice that read it comes back too: a Qwen name is matched to a MiniMax voice. */
export async function makeVoice(w: MadeWith, o: VoiceRequest): Promise<{ url: string; model: string; voice: string }> {
  if (w.maker === 'minimax') return minimaxTts(w.key, o);
  const { emotion: _emotion, ...rest } = o;
  return { ...await qwenTts(w.key, rest), voice: o.voice || 'Cherry' };
}

export interface ClipRequest {
  prompt: string;
  duration?: unknown;
  resolution?: string;
  aspect?: string;
  signal?: AbortSignal;
}

/** Ask for a clip. `seconds` is the length that will really be made, and charged. */
export async function startClip(w: MadeWith, o: ClipRequest): Promise<{ taskId: string; model: string; seconds: number }> {
  if (w.maker === 'minimax') return minimaxVideoSubmit(w.key, o);
  const { min, max } = CLIP_SECONDS.qwen;
  const asked = o.duration === undefined || o.duration === null || o.duration === '' ? NaN : Number(o.duration);
  const tooLong = clipTooLong('qwen', asked);
  if (tooLong) throw new Error(tooLong);
  const seconds = Number.isFinite(asked) ? Math.min(max, Math.max(min, Math.round(asked))) : 5;
  const { signal, ...request } = o;
  const { taskId, model } = await wanSubmit(w.key, { ...request, duration: seconds }, signal);
  return { taskId, model, seconds };
}

/** Wait for a clip that was asked for. The address it returns is temporary: save it. */
export const finishClip = (
  w: MadeWith, taskId: string, opts: { signal?: AbortSignal; onTick?: () => void; ceilingMs?: number } = {},
): Promise<string> =>
  waitForClip((signal) => (w.maker === 'minimax' ? minimaxVideoStatus(w.key, taskId, signal) : wanStatus(w.key, taskId, signal)), opts);
