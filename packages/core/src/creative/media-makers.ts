/**
 * Who makes the pictures, clips and voiceovers in the Creative Studio: Qwen or
 * MiniMax, on the user's own key (plan 2026-12-25-studio-makers).
 *
 * Browser-safe: both studios and the hosts read the same rules. The saved
 * choice and the calls themselves are in make-media.ts.
 */
import { MINIMAX_VOICES, type MinimaxVoice } from './minimax-voices.js';
import { TTS_VOICE_CATALOGUE } from './voices.js';

export type MediaMaker = 'qwen' | 'minimax';
export type MediaKind = 'image' | 'video' | 'voice';

/** In the order they are picked: with both keys and no choice made, Qwen (his call, 25 Dec 2026). */
export const MEDIA_MAKERS: readonly MediaMaker[] = ['qwen', 'minimax'];
export const MEDIA_KINDS: readonly MediaKind[] = ['image', 'video', 'voice'];
export const MAKER_NAME: Record<MediaMaker, string> = { qwen: 'Qwen', minimax: 'MiniMax' };

export type MakerChoices = Partial<Record<MediaKind, MediaMaker>>;

/**
 * The maker for one kind of piece: the one they chose, if its key is here,
 * otherwise the one they do have a key for. Null with neither.
 *
 * This is decided BEFORE anything is made. A maker that then fails is never
 * swapped for the other: that would spend on a key they did not pick, and hide
 * the real reason.
 */
export function pickMaker(chosen: MediaMaker | undefined, hasKey: (maker: MediaMaker) => boolean): MediaMaker | null {
  if (chosen && hasKey(chosen)) return chosen;
  return MEDIA_MAKERS.find(hasKey) ?? null;
}

/** How long one clip can be, in seconds. */
export const CLIP_SECONDS: Record<MediaMaker, { min: number; max: number }> = {
  qwen: { min: 2, max: 30 },
  minimax: { min: 5, max: 15 },
};

/** Said when a clip is longer than its maker can do. Refused, not cut short: a short clip is still charged. */
export function clipTooLong(maker: MediaMaker, seconds: number): string | null {
  const { max } = CLIP_SECONDS[maker];
  if (!(seconds > max)) return null;
  return `${MAKER_NAME[maker]} makes clips of up to ${max} seconds, and this one is ${Math.round(seconds)}. Make it ${max} or shorter`
    + `${maker === 'minimax' ? `, or choose Qwen for the Video tab, which goes to ${CLIP_SECONDS.qwen.max}` : ''}. Nothing was made or charged.`;
}

/** Said when there is no key for either maker. */
export const NO_MAKER_KEY = 'This needs a Qwen or a MiniMax key. Add one in Settings.';

/** Who made something, from the model name saved with it. */
export const makerOfModel = (model: string): MediaMaker =>
  (/^(minimax|speech-)/i.test(model) ? 'minimax' : 'qwen');

/** The voices of one language, or the English ones where MiniMax has none of its own. Every voice can read every language. */
export function minimaxVoicesFor(language?: string): readonly MinimaxVoice[] {
  const want = (language ?? 'English').trim().toLowerCase();
  const own = MINIMAX_VOICES.filter((v) => v.language.toLowerCase() === want || (want.startsWith('chinese') && v.language === 'Chinese'));
  return own.length ? own : MINIMAX_VOICES.filter((v) => v.language === 'English');
}

/** How a MiniMax read can be coloured. Left alone, the voice reads the script as it sees fit. */
export const MINIMAX_EMOTIONS = ['happy', 'sad', 'angry', 'fearful', 'disgusted', 'surprised', 'calm'] as const;
export const MINIMAX_EMOTIONS_TEXT = MINIMAX_EMOTIONS.join(', ');

/** The voice used until they pick one. */
export const MINIMAX_DEFAULT_VOICE = 'English_compelling_lady1';

/**
 * A MiniMax voice for whatever was asked for: its own id or name, a Qwen voice
 * name (somebody switched maker, so the same gender in the same language), or
 * nothing at all. Null for a name neither maker has.
 */
export function minimaxVoiceFor(asked: string | undefined, language?: string): MinimaxVoice | null {
  const roster = minimaxVoicesFor(language);
  const word = asked?.trim().toLowerCase();
  if (word) {
    const exact = MINIMAX_VOICES.find((v) => v.id.toLowerCase() === word)
      ?? roster.find((v) => v.name.toLowerCase() === word)
      ?? MINIMAX_VOICES.find((v) => v.name.toLowerCase() === word);
    if (exact) return exact;
  }
  const qwen = word ? TTS_VOICE_CATALOGUE.find((v) => v.id.toLowerCase() === word) : undefined;
  if (word && !qwen) return null;
  const gender = qwen?.gender ?? 'female';
  const preferred = roster.find((v) => v.id === MINIMAX_DEFAULT_VOICE && v.gender === gender);
  return preferred ?? roster.find((v) => v.gender === gender) ?? roster[0];
}
