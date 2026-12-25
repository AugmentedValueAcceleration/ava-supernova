/**
 * MiniMax, called DIRECTLY with the user's own key: pictures, clips and
 * voiceovers. The twin of dashscope.ts, and like it nothing passes through us.
 *
 * Every shape here was proved against the real API on 25 Dec 2026.
 */
import { CLIP_SECONDS, MINIMAX_EMOTIONS, clipTooLong, minimaxVoiceFor, minimaxVoicesFor } from './media-makers.js';

export const MINIMAX_BASE = 'https://api.minimax.io';
export const MINIMAX_IMAGE_MODEL = 'MiniMax-H3-Image';
export const MINIMAX_VIDEO_MODEL = 'MiniMax-H3-Max-Turbo';
export const MINIMAX_TTS_MODEL = 'speech-2.8-turbo';

const headers = (apiKey: string) => ({ Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' });

/** What went wrong, in the maker's own words: the image and clip services say `error.message`, voice says `base_resp`. */
function reason(text: string): string {
  try {
    const d = JSON.parse(text) as { error?: { message?: string } | string; message?: string; base_resp?: { status_msg?: string } };
    const said = (typeof d.error === 'string' ? d.error : d.error?.message) || d.message || d.base_resp?.status_msg;
    if (said) return said.slice(0, 400);
  } catch { /* not JSON: said as it came */ }
  return text.trim().slice(0, 400) || 'no reason given';
}

const parse = <T>(text: string): T | null => { try { return JSON.parse(text) as T; } catch { return null; } };

// ── Pictures ─────────────────────────────────────────────────────────────────

export interface MinimaxImageOptions {
  prompt: string;
  /** A picture to work from: the prompt then says what to do with it. */
  referenceImage?: string;
  /** `W*H` or `WxH`. */
  size?: string;
  negativePrompt?: string;
  signal?: AbortSignal;
}

/** Their server works on one picture for up to ten minutes, and charges for it even if nobody waited. */
const IMAGE_TIMEOUT_MS = 600_000;

/** Make one picture. Never retried here: a second ask is a second charge. */
export async function minimaxImage(apiKey: string, o: MinimaxImageOptions): Promise<{ url: string; model: string }> {
  const timeout = AbortSignal.timeout(IMAGE_TIMEOUT_MS);
  const avoid = o.negativePrompt?.trim();
  const res = await fetch(`${MINIMAX_BASE}/v1/images/${o.referenceImage ? 'edits' : 'generations'}`, {
    method: 'POST',
    headers: headers(apiKey),
    body: JSON.stringify({
      model: MINIMAX_IMAGE_MODEL,
      // It takes no separate list of what to keep out, so that joins the prompt.
      prompt: avoid ? `${o.prompt}\n\nKeep all of these out of the picture: ${avoid}` : o.prompt,
      size: (o.size || '1024*1024').replace('*', 'x'),
      n: 1,
      response_format: 'url',
      output_format: 'png',
      ...(o.referenceImage ? { images: [{ image_url: o.referenceImage }] } : {}),
    }),
    signal: o.signal ? AbortSignal.any([o.signal, timeout]) : timeout,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`MiniMax picture error (${res.status}): ${reason(text)}`);
  const item = parse<{ data?: Array<{ url?: string; error?: { message?: string } }> }>(text)?.data?.[0];
  if (!item?.url) throw new Error(`MiniMax made no picture: ${item?.error?.message ?? reason(text)}`);
  return { url: item.url, model: MINIMAX_IMAGE_MODEL };
}

// ── Voice ────────────────────────────────────────────────────────────────────

export interface MinimaxTtsOptions {
  text: string;
  voice?: string;
  language?: string;
  /** 0.5-2.0, 1 is the voice's own pace. */
  speechRate?: number;
  /** 0-100 with 75 as normal, the scale the studio already uses. */
  volume?: number;
  emotion?: string;
  signal?: AbortSignal;
}

/** The longest script it reads in one go. */
export const MINIMAX_TTS_MAX_CHARS = 10_000;

/** The names MiniMax uses for a language hint. Anything else is left for it to work out. */
const LANGUAGE_HINTS = new Set([
  'Chinese', 'English', 'Arabic', 'Russian', 'Spanish', 'French', 'Portuguese', 'German', 'Turkish', 'Dutch', 'Ukrainian',
  'Vietnamese', 'Indonesian', 'Japanese', 'Italian', 'Korean', 'Thai', 'Polish', 'Romanian', 'Greek', 'Czech', 'Finnish',
  'Hindi', 'Bulgarian', 'Danish', 'Hebrew', 'Malay', 'Persian', 'Slovak', 'Swedish', 'Croatian', 'Filipino', 'Hungarian',
  'Norwegian', 'Slovenian', 'Catalan', 'Nynorsk', 'Tamil', 'Afrikaans',
]);

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Read a script aloud. The sound comes back as a data: URL, so there is nothing left to download. */
export async function minimaxTts(apiKey: string, o: MinimaxTtsOptions): Promise<{ url: string; model: string; voice: string }> {
  if (o.text.length >= MINIMAX_TTS_MAX_CHARS) {
    throw new Error(`MiniMax reads up to ${MINIMAX_TTS_MAX_CHARS.toLocaleString('en')} characters at a time, and this script has ${o.text.length.toLocaleString('en')}. Split it in two. Nothing was charged.`);
  }
  const voice = minimaxVoiceFor(o.voice, o.language);
  if (!voice) {
    throw new Error(`MiniMax has no voice called "${o.voice}". Its voices for this language: ${minimaxVoicesFor(o.language).map((v) => v.id).join(', ')}. Nothing was charged.`);
  }
  const language = o.language?.trim() || 'English';
  const hint = language.toLowerCase() === 'cantonese' ? 'Chinese,Yue' : LANGUAGE_HINTS.has(language) ? language : 'auto';
  const emotion = o.emotion?.trim().toLowerCase();
  const res = await fetch(`${MINIMAX_BASE}/v1/t2a_v2`, {
    method: 'POST',
    headers: headers(apiKey),
    body: JSON.stringify({
      model: MINIMAX_TTS_MODEL,
      text: o.text,
      stream: false,
      language_boost: hint,
      voice_setting: {
        voice_id: voice.id,
        speed: Number.isFinite(o.speechRate) ? clamp(o.speechRate!, 0.5, 2) : 1,
        // The studio counts 0-100 with 75 as normal; MiniMax has 1 as normal and refuses 0.
        vol: Number.isFinite(o.volume) ? Math.max(0.01, Number((clamp(o.volume!, 0, 100) / 75).toFixed(2))) : 1,
        pitch: 0,
        ...((MINIMAX_EMOTIONS as readonly string[]).includes(emotion ?? '') ? { emotion } : {}),
      },
      audio_setting: { format: 'mp3', sample_rate: 32000, bitrate: 128000 },
    }),
    signal: o.signal,
  });
  const text = await res.text();
  // A refusal comes back as a 200 with the reason inside.
  const data = parse<{ data?: { audio?: string }; base_resp?: { status_code?: number } }>(text);
  const audio = data?.data?.audio;
  if (!res.ok || data?.base_resp?.status_code || !audio) throw new Error(`MiniMax voice error: ${reason(text)}`);
  return { url: `data:audio/mpeg;base64,${Buffer.from(audio, 'hex').toString('base64')}`, model: MINIMAX_TTS_MODEL, voice: voice.id };
}

// ── Clips ────────────────────────────────────────────────────────────────────

export interface MinimaxVideoOptions {
  prompt: string;
  duration?: unknown;
  resolution?: unknown;
  aspect?: string;
  signal?: AbortSignal;
}

/** Ask for a clip: accepted at once, rendered over a minute or so. */
export async function minimaxVideoSubmit(apiKey: string, o: MinimaxVideoOptions): Promise<{ taskId: string; model: string; seconds: number }> {
  const asked = o.duration === undefined || o.duration === null || o.duration === '' ? NaN : Number(o.duration);
  const tooLong = clipTooLong('minimax', asked);
  if (tooLong) throw new Error(tooLong);
  const seconds = Number.isFinite(asked) ? Math.max(CLIP_SECONDS.minimax.min, Math.round(asked)) : CLIP_SECONDS.minimax.min;
  const res = await fetch(`${MINIMAX_BASE}/v2/video_generation`, {
    method: 'POST',
    headers: headers(apiKey),
    body: JSON.stringify({
      model: MINIMAX_VIDEO_MODEL,
      content: [{ type: 'text', text: o.prompt }],
      resolution: /1080/.test(String(o.resolution ?? '')) ? '1080P' : '768P',
      duration: seconds,
      ratio: ['16:9', '9:16', '1:1', '4:3', '3:4'].includes(o.aspect ?? '') ? o.aspect : '16:9',
    }),
    signal: o.signal,
  });
  const text = await res.text();
  const taskId = parse<{ task_id?: string }>(text)?.task_id;
  if (!res.ok || !taskId) throw new Error(`MiniMax video error (${res.status}): ${reason(text)}`);
  return { taskId, model: MINIMAX_VIDEO_MODEL, seconds };
}

export type MinimaxVideoStatus =
  | { status: 'processing' }
  | { status: 'success'; url: string }
  | { status: 'failed'; error: string };

export async function minimaxVideoStatus(apiKey: string, taskId: string, signal?: AbortSignal): Promise<MinimaxVideoStatus> {
  const res = await fetch(`${MINIMAX_BASE}/v2/query/video_generation/${encodeURIComponent(taskId)}`, { headers: headers(apiKey), signal });
  if (res.status === 429 || res.status >= 500) return { status: 'processing' }; // a stumble is not a failed render
  const text = await res.text();
  if (!res.ok) return { status: 'failed', error: `MiniMax no longer has this clip (${res.status}): ${reason(text)}` };
  const task = parse<{ task?: { status?: string; content?: { url?: string }; error?: { message?: string } } }>(text)?.task;
  if (task?.status === 'succeeded') {
    return task.content?.url ? { status: 'success', url: task.content.url } : { status: 'failed', error: 'MiniMax finished with no video' };
  }
  if (task?.status === 'queued' || task?.status === 'running') return { status: 'processing' };
  return { status: 'failed', error: task?.error?.message || `MiniMax video ${task?.status ?? 'failed'}` };
}
