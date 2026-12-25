/**
 * What the Creative Studio's panels offer for each maker: lengths, sizes,
 * languages, voices, samples and what a piece costs. Browser-safe, and read by
 * both apps, so the extension and the IDE cannot offer different things.
 */
import { CLIP_SECONDS, minimaxVoiceFor, minimaxVoicesFor, MINIMAX_DEFAULT_VOICE, type MediaMaker } from './media-makers.js';
import { MINIMAX_VOICES, MINIMAX_VOICE_LANGUAGES } from './minimax-voices.js';
import { TTS_VOICE_CATALOGUE, type TtsVoiceInfo } from './voices.js';

// ── Clips ────────────────────────────────────────────────────────────────────

const LENGTHS = [5, 10, 15, 30];

/** The lengths to offer. One Ava asked for that is not a round number is listed too, so the panel shows the truth. */
export function clipLengths(maker: MediaMaker, current?: number): number[] {
  const { min, max } = CLIP_SECONDS[maker];
  const fits = (s: number) => s >= min && s <= max;
  const own = LENGTHS.filter(fits);
  return current && fits(current) && !own.includes(current) ? [...own, current].sort((a, b) => a - b) : own;
}

/** The nearest length this maker can do: used when somebody switches maker, never on a length that was asked for. */
export function fitClipLength(maker: MediaMaker, seconds: number): number {
  const { min, max } = CLIP_SECONDS[maker];
  return Math.min(max, Math.max(min, Math.round(seconds) || min));
}

/** The value is what the studio sends; the label is what this maker really makes. */
export const clipResolutions = (maker: MediaMaker): { value: '720p' | '1080p'; label: string }[] => [
  { value: '720p', label: maker === 'minimax' ? '768p' : '720p' },
  { value: '1080p', label: '1080p' },
];

// ── Pictures ─────────────────────────────────────────────────────────────────

/** Square, wide and tall, the same for both makers and both apps (his call, 25 Dec 2026: the larger sizes everywhere). */
export const PICTURE_SIZES = ['1280*1280', '1664*928', '928*1664'] as const;

/** The size asked for, if it is one the studio makes; otherwise the one on the panel. */
export const pictureSize = (asked: unknown, current: string): string =>
  ((PICTURE_SIZES as readonly unknown[]).includes(asked) ? asked as string : current);

// ── Voices ───────────────────────────────────────────────────────────────────

export interface StudioVoice {
  id: string;
  name: string;
  about: string;
  /** Qwen's three kinds, shown as headings. MiniMax's are listed by language instead. */
  group?: TtsVoiceInfo['group'];
}

const QWEN_LANGUAGES = ['English', 'French', 'Spanish', 'German', 'Japanese', 'Korean', 'Italian', 'Portuguese', 'Chinese', 'Russian'];

/** The languages to offer, plus one Ava asked for that the maker has no voices of its own in. */
export function studioLanguages(maker: MediaMaker, current?: string): string[] {
  const own = maker === 'minimax' ? [...MINIMAX_VOICE_LANGUAGES] : QWEN_LANGUAGES;
  return current && !own.includes(current) ? [...own, current] : own;
}

const fromQwen = (v: TtsVoiceInfo): StudioVoice => ({ id: v.id, name: v.id, about: v.style, group: v.group });
const fromMinimax = (v: { id: string; name: string; about: string }): StudioVoice => ({ id: v.id, name: v.name, about: v.about });

/** The voices to list. Every Qwen voice reads all ten languages; MiniMax's belong to one each. */
export const studioVoices = (maker: MediaMaker, language: string): StudioVoice[] =>
  (maker === 'minimax' ? minimaxVoicesFor(language).map(fromMinimax) : TTS_VOICE_CATALOGUE.map(fromQwen));

/** The voice each maker starts on. */
export const STARTING_VOICE: Record<MediaMaker, string> = { qwen: 'Cherry', minimax: MINIMAX_DEFAULT_VOICE };

/** One voice by its id, or null when this maker does not have it. */
export function studioVoice(maker: MediaMaker, id: string): StudioVoice | null {
  const word = id.trim().toLowerCase();
  if (maker === 'minimax') {
    const v = MINIMAX_VOICES.find((x) => x.id.toLowerCase() === word);
    return v ? fromMinimax(v) : null;
  }
  const v = TTS_VOICE_CATALOGUE.find((x) => x.id.toLowerCase() === word);
  return v ? fromQwen(v) : null;
}

/** The voice to have picked after a change of language: the same one if it is on the list, otherwise one like it. */
export function voiceForLanguage(maker: MediaMaker, id: string, language: string): string {
  if (maker !== 'minimax') return id;
  const roster = minimaxVoicesFor(language);
  if (roster.some((v) => v.id === id)) return id;
  const gender = MINIMAX_VOICES.find((v) => v.id === id)?.gender;
  return (roster.find((v) => v.gender === gender) ?? minimaxVoiceFor(undefined, language) ?? roster[0]).id;
}

/** The voices whose name or description has every word typed. */
export function searchVoices(voices: readonly StudioVoice[], typed: string): StudioVoice[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return voices.filter((v) => { const text = `${v.name} ${v.about}`.toLowerCase(); return words.every((w) => text.includes(w)); });
}

/** One short recording of each voice, made once by us, so hearing one costs nobody anything. */
export const VOICE_SAMPLES = 'https://avasupernova.com/voices';
const sampleName = (id: string) => id.normalize('NFKC').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
export const voiceSampleUrl = (maker: MediaMaker, id: string) => `${VOICE_SAMPLES}/${maker}/${sampleName(id)}.mp3`;

// ── What it costs ────────────────────────────────────────────────────────────

/**
 * US dollars, from both companies' own price pages on 25 Dec 2026 (Alibaba's
 * international table, MiniMax pay as you go). A guide: the bill is theirs.
 */
export const STUDIO_PRICES = {
  qwen: { picture: [0.04, 0.075], second: { '720p': 0.10, '1080p': 0.20 }, thousandCharacters: 0.01 },
  minimax: { picture: [0.022, 0.023], second: { '720p': 0.04, '1080p': 0.08 }, thousandCharacters: 0.06 },
} as const;

const dollars = (n: number) => `$${(Math.round(n * 100 + 1e-6) / 100).toFixed(2)}`;

export const pictureCost = (maker: MediaMaker): string => {
  const [low, high] = STUDIO_PRICES[maker].picture.map(dollars);
  return low === high ? low : `${low}-${high}`;
};
export const clipCost = (maker: MediaMaker, seconds: number, resolution: string): string =>
  dollars(STUDIO_PRICES[maker].second[resolution === '720p' ? '720p' : '1080p'] * fitClipLength(maker, seconds));
/** For 1,000 characters, about a minute of reading. */
export const voiceCost = (maker: MediaMaker): string => dollars(STUDIO_PRICES[maker].thousandCharacters);

// ── What Ava is told ─────────────────────────────────────────────────────────

/** The panel in one line, sent with each message, so she knows who is making it and which voice is picked. */
export function mediaPanelLine(kind: 'image' | 'video' | 'voice', maker: MediaMaker, set: {
  size?: string; seconds?: string; aspect?: string; resolution?: string; voice?: string; language?: string;
}): string {
  const who = `made with: ${maker === 'minimax' ? 'MiniMax' : 'Qwen'}`;
  if (kind === 'image') return `${who} · size: ${set.size}`;
  if (kind === 'video') return `${who} · length: ${set.seconds}s (this maker does ${CLIP_SECONDS[maker].min} to ${CLIP_SECONDS[maker].max}) · shape: ${set.aspect} · resolution: ${set.resolution}`;
  const v = studioVoice(maker, set.voice ?? '');
  return `${who} · voice they picked: ${v ? `${v.name}${v.id === v.name ? '' : ` [${v.id}]`}, ${v.about}` : 'none'} · language: ${set.language}`;
}
