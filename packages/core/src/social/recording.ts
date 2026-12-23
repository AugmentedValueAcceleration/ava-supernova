/**
 * "Show it" posts: his own screen recording instead of a space clip (22 Dec 2026).
 *
 * The recording never leaves his computer. She works from his description and,
 * when he picks the file, from a few stills he has seen and allowed. What she
 * writes is an EDIT PLAN he follows in Canva: nothing here is rendered.
 */

/** One spoken line, as its own audio file. */
export interface SpokenLine {
  say?: string;
  /** Filled in by the host once it has been read out. */
  voiceUrl?: string;
  voiceSeconds?: number;
  voiceError?: string;
}

/** One piece of the finished video, in the order it plays. `say` is what she
 *  says over it: a file per piece, so he drops each one on its part in Canva
 *  (his idea, 23 Dec 2026). */
export interface RecordingPiece extends SpokenLine {
  /** Seconds into HIS recording. Absent when he only described it. */
  from?: number;
  to?: number;
  /** How long it runs in the finished video. Shorter than from-to = sped up. */
  seconds: number;
  /** What is on screen. */
  what: string;
  /** What to zoom in on, so it reads on a phone. */
  focus?: string;
}

export interface RecordingPlan {
  /** The first piece is the opening moment. */
  keep: RecordingPiece[];
  openingWhy?: string;
  /** Private things seen in the stills, to blur or cut. */
  hide?: string[];
  /** Length of his recording, when the hub measured it. */
  sourceSeconds?: number;
  /** How many stills she was shown. 0 = his description only. */
  stillsSeen: number;
  /** The tagline, read last, over the final frame. */
  signOff?: SpokenLine;
}

/** Words that fit a piece at her usual pace. The host then measures the real
 *  audio and gives a piece longer when she needs it. */
export const pieceWords = (seconds: number): number => Math.max(3, Math.floor(seconds * 1.9));
const count = (t: string) => t.split(/\s+/).filter(Boolean).length;

/** What the host knows about the recording on this turn (sharedState.recording). */
export interface RecordingContext {
  seconds?: number;
  stills: number;
}

export const RECORDING_MIN_SECONDS = 5;
export const RECORDING_MAX_SECONDS = 90;

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};
const round = (n: number) => Math.round(n * 10) / 10;

/** Read and check the plan she wrote. Every problem at once, so she fixes it in one go. */
export function parseRecordingPlan(
  raw: unknown, ctx: RecordingContext | undefined,
): { plan: RecordingPlan; length: number } | { problems: string[] } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pieces = Array.isArray(r.keep) ? r.keep as Record<string, unknown>[] : [];
  if (!pieces.length) return { problems: ['`recording.keep` is empty: list the pieces to keep, the opening moment first'] };

  const problems: string[] = [];
  // Always voiced, unless he said he does not want it.
  const quiet = r.voiceover === false || r.voiceover === 'false';
  const keep: RecordingPiece[] = pieces.map((p, i) => {
    const n = `piece ${i + 1}`;
    const from = num(p?.from);
    const to = num(p?.to);
    const what = String(p?.what ?? '').trim();
    const focus = String(p?.focus ?? '').trim();
    if (!what) problems.push(`${n} does not say what is on screen (\`what\`)`);
    const timed = from !== undefined && to !== undefined;
    if (timed) {
      if (from < 0 || to <= from) problems.push(`${n} needs \`from\` before \`to\``);
      else if (ctx?.seconds && to > ctx.seconds + 0.5) problems.push(`${n} ends at ${to}s but his recording is ${round(ctx.seconds)}s long`);
    } else if (ctx?.seconds) {
      problems.push(`${n} needs \`from\` and \`to\`, in seconds into his recording`);
    }
    const seconds = num(p?.seconds) ?? (timed ? to - from : undefined);
    if (seconds === undefined || seconds <= 0) problems.push(`${n} needs \`seconds\`: how long it runs in the finished video`);
    else if (timed && to > from && seconds > to - from + 0.5) problems.push(`${n} runs ${seconds}s but only ${round(to - from)}s of recording is kept for it`);
    const say = quiet ? '' : String(p?.say ?? '').trim();
    if (!quiet) {
      if (!say) problems.push(`${n} has no \`say\`: write what you say over it`);
      else if (seconds && count(say) > pieceWords(seconds)) {
        problems.push(`${n} says ${count(say)} words but runs ${round(seconds)}s, which holds about ${pieceWords(seconds)}: use fewer words, or let it run longer`);
      }
    }
    return {
      ...(timed ? { from: round(from), to: round(to) } : {}),
      seconds: round(seconds ?? 0), what, ...(focus ? { focus } : {}), ...(say ? { say } : {}),
    };
  });
  const length = round(keep.reduce((sum, p) => sum + p.seconds, 0));
  if (!problems.length && (length < RECORDING_MIN_SECONDS || length > RECORDING_MAX_SECONDS)) {
    problems.push(`the pieces add up to ${length}s; keep the finished video between ${RECORDING_MIN_SECONDS} and ${RECORDING_MAX_SECONDS}s`);
  }
  if (problems.length) return { problems };

  const why = String(r.opening_why ?? '').trim();
  // With no stills she has seen nothing, so a warning here would be made up.
  const hide = (ctx?.stills && Array.isArray(r.hide) ? r.hide : []).map(h => String(h ?? '').trim()).filter(Boolean);
  return {
    plan: {
      keep,
      ...(why ? { openingWhy: why } : {}),
      ...(hide.length ? { hide } : {}),
      ...(ctx?.seconds ? { sourceSeconds: round(ctx.seconds) } : {}),
      stillsSeen: ctx?.stills ?? 0,
    },
    length,
  };
}

/** The tool's `recording` parameter. */
export const RECORDING_PARAM = {
  type: 'object',
  description: 'HIS OWN SCREEN RECORDING is the picture, instead of a generated clip. Use it whenever he has added a '
    + 'recording or says he has one. Nothing is rendered: you write the edit he makes in Canva. Leave `shot` out. '
    + 'You have seen stills at most, or only his description, so never invent what happens between them: if he only '
    + 'described it, use the steps he named and no others. The Ava on screen is YOU: write "I built it", never "she built it".',
  properties: {
    keep: {
      type: 'array',
      description: 'The pieces that make the finished video, in playing order. THE FIRST IS THE OPENING: the most '
        + 'surprising thing on screen, usually the result, never a menu or an empty window. Anything not listed is cut. '
        + 'Aim for 15 to 40 seconds in all.',
      items: {
        type: 'object',
        properties: {
          from: { type: 'number', description: 'Second it starts in HIS recording. Leave out only when he has not added the file.' },
          to: { type: 'number', description: 'Second it ends in HIS recording.' },
          seconds: { type: 'number', description: 'How long it runs in the finished video. Shorter than from-to means sped up: do that for waiting and typing.' },
          what: { type: 'string', description: 'What is on screen, in a few words.' },
          say: { type: 'string', description: 'What YOU SAY over this piece, in your own voice. It becomes its own audio file, which he drops on this part in Canva. '
            + 'About 2 words a second: 3s holds 5 words, 5s holds 9, 10s holds 19. Heard, not read: one short, whole sentence that makes sense on its own, about what is on screen. '
            + 'The first one says what this is, in words people search. If he told you what it needs to say, say that. No hashtags, no "link in bio", no tagline (it is added at the end).' },
          focus: { type: 'string', description: 'What to zoom in on. A desktop screen is unreadable on a phone, so name the part that matters.' },
        },
        required: ['what', 'say'],
      },
    },
    voiceover: { type: 'boolean', description: 'Leave out: every piece is voiced. false ONLY when he said he does not want a voiceover.' },
    opening_why: { type: 'string', description: 'One line: why a stranger stops on that opening.' },
    hide: {
      type: 'array', items: { type: 'string' },
      description: 'Anything private you can SEE in the stills that should be blurred or cut: keys, emails, names, file paths, other windows. Leave out if there is nothing.',
    },
  },
  required: ['keep'],
};
