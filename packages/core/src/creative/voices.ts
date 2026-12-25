/**
 * Every voice qwen3-tts-flash has, with what it is.
 *
 * VERIFIED id by id against the API — all 48 on 2026-10-11, the eleven before
 * them on 2026-08-28. This list exists because the two surfaces once drifted
 * onto different rosters that shared exactly one name, and seven of the IDE's
 * nine did not exist at all, including its default, so picking almost any
 * voice there failed outright. A bogus id returns 400, so verification is one
 * call. Adding a name without making that call is how the drift happened.
 *
 * It was ELEVEN until 2026-10-11 — a shortlist inherited from the retired
 * qwen3-tts-instruct-flash. Operator: *"we want to include every voice that is
 * offered as every user will have a different need"*. He is right, and it
 * matters more than it looks: this model IGNORES written delivery direction
 * (see voiceSpeechRate below), so the VOICE is the tone. Offering a quarter of
 * the roster was offering a quarter of the expressive range.
 *
 * `group` exists so a 48-item picker stays usable:
 *   neutral — intended to read English straight
 *   accent  — a character accent by design (Spanish, Korean, French and so
 *             on); they speak English, but audibly as that character
 *   dialect — Chinese regional voices; right for a localised read, wrong for
 *             an English brand read
 *
 * `gender` and `style` come from Alibaba's published roster rather than from
 * listening, so treat them as labels and not as the decision. The roster calls
 * Vivian "cute, slightly temperamental", and on hearing her the operator said
 * she was the voice this project had spent months failing to find. Listen
 * first, always.
 */
export interface TtsVoiceInfo {
  id: string;
  gender: 'female' | 'male';
  style: string;
  group: 'neutral' | 'accent' | 'dialect';
}

export const TTS_VOICE_CATALOGUE: readonly TtsVoiceInfo[] = [
  // ── Reads English straight ──
  { id: 'Cherry',      gender: 'female', style: 'sunny, friendly',             group: 'neutral' },
  { id: 'Serena',      gender: 'female', style: 'gentle, warm',                group: 'neutral' },
  { id: 'Vivian',      gender: 'female', style: 'bright, characterful',        group: 'neutral' },
  { id: 'Maia',        gender: 'female', style: 'intellect and gentleness',    group: 'neutral' },
  { id: 'Bellona',     gender: 'female', style: 'clear, carrying, articulate', group: 'neutral' },
  { id: 'Katerina',    gender: 'female', style: 'mature, resonant',            group: 'neutral' },
  { id: 'Jennifer',    gender: 'female', style: 'cinematic American',          group: 'neutral' },
  { id: 'Bella',       gender: 'female', style: 'youthful, lively',            group: 'neutral' },
  { id: 'Mia',         gender: 'female', style: 'soft, even',                  group: 'neutral' },
  { id: 'Stella',      gender: 'female', style: 'playful, spirited',           group: 'neutral' },
  { id: 'Seren',       gender: 'female', style: 'soothing, slow',              group: 'neutral' },
  { id: 'Nini',        gender: 'female', style: 'sweet, close',                group: 'neutral' },
  { id: 'Chelsie',     gender: 'female', style: 'animated, companionable',     group: 'neutral' },
  { id: 'Momo',        gender: 'female', style: 'playful, humorous',           group: 'neutral' },
  { id: 'Bunny',       gender: 'female', style: 'very cute, childlike',        group: 'neutral' },
  { id: 'Elias',       gender: 'female', style: 'instructional, explanatory',  group: 'neutral' },
  { id: 'Ethan',       gender: 'male',   style: 'warm, energetic',             group: 'neutral' },
  { id: 'Moon',        gender: 'male',   style: 'bold, confident',             group: 'neutral' },
  { id: 'Kai',         gender: 'male',   style: 'soothing',                    group: 'neutral' },
  { id: 'Neil',        gender: 'male',   style: 'news-anchor precision',       group: 'neutral' },
  { id: 'Vincent',     gender: 'male',   style: 'raspy, cinematic',            group: 'neutral' },
  { id: 'Nofish',      gender: 'male',   style: 'casual, offhand',             group: 'neutral' },
  { id: 'Ryan',        gender: 'male',   style: 'theatrical, high energy',     group: 'neutral' },
  { id: 'Aiden',       gender: 'male',   style: 'friendly American',           group: 'neutral' },
  { id: 'Andre',       gender: 'male',   style: 'magnetic, composed',          group: 'neutral' },
  { id: 'Arthur',      gender: 'male',   style: 'elderly storyteller',         group: 'neutral' },
  { id: 'Eldric Sage', gender: 'male',   style: 'wise elder',                  group: 'neutral' },
  { id: 'Mochi',       gender: 'male',   style: 'bright, precocious child',    group: 'neutral' },
  { id: 'Pip',         gender: 'male',   style: 'mischievous child',           group: 'neutral' },

  // ── A character accent by design ──
  { id: 'Sonrisa',     gender: 'female', style: 'warm Latin American',         group: 'accent' },
  { id: 'Sohee',       gender: 'female', style: 'warm, expressive Korean',     group: 'accent' },
  { id: 'Ono Anna',    gender: 'female', style: 'playful Japanese',            group: 'accent' },
  { id: 'Bodega',      gender: 'male',   style: 'enthusiastic Spanish',        group: 'accent' },
  { id: 'Alek',        gender: 'male',   style: 'Russian, cool then warm',     group: 'accent' },
  { id: 'Dolce',       gender: 'male',   style: 'languid Italian',             group: 'accent' },
  { id: 'Lenn',        gender: 'male',   style: 'rational German',             group: 'accent' },
  { id: 'Emilien',     gender: 'male',   style: 'romantic French',             group: 'accent' },
  { id: 'Radio Gol',   gender: 'male',   style: 'football commentator',        group: 'accent' },

  // ── Chinese regional ──
  { id: 'Jada',        gender: 'female', style: 'Shanghai, spirited',          group: 'dialect' },
  { id: 'Sunny',       gender: 'female', style: 'Sichuan, sweet',              group: 'dialect' },
  { id: 'Kiki',        gender: 'female', style: 'Cantonese, sweet',            group: 'dialect' },
  { id: 'Dylan',       gender: 'male',   style: 'Beijing, youthful',           group: 'dialect' },
  { id: 'Li',          gender: 'male',   style: 'Nanjing, patient',            group: 'dialect' },
  { id: 'Marcus',      gender: 'male',   style: 'Shaanxi, earthy',             group: 'dialect' },
  { id: 'Roy',         gender: 'male',   style: 'Minnan, witty',               group: 'dialect' },
  { id: 'Peter',       gender: 'male',   style: 'Tianjin, comic',              group: 'dialect' },
  { id: 'Eric',        gender: 'male',   style: 'Sichuan, modern',             group: 'dialect' },
  { id: 'Rocky',       gender: 'male',   style: 'Cantonese, humorous',         group: 'dialect' },
];

/** Just the ids — the shape the tool schemas and the pickers want. */
export const TTS_VOICES: readonly string[] = TTS_VOICE_CATALOGUE.map((v) => v.id);
export type TtsVoice = string;
