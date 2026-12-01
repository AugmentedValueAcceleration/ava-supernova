/**
 * One line per compression attempt (1 Dec 2026, plan 2026-12-01-compression,
 * step 0). Compression went wrong for weeks with nothing on record: a failed
 * attempt left no trace in either app's log, so "it compresses after every
 * message" could not be traced. Every attempt now reports where it came from,
 * the model and its window, the numbers, and the outcome in words.
 */

export interface CompressionReport {
  /** between = the host before a turn; in-turn = the agent's own safety net; manual = he pressed it. */
  source: 'between' | 'in-turn' | 'manual';
  model: string;
  window: number;
  /** The token count that triggers it (70% of the window, capped at 400K). */
  threshold: number;
  tokensBefore: number;
  tokensAfter: number;
  messages: number;
  /** Messages summarised (the rest are kept word for word). */
  summarised: number;
  chunks: number;
  /** The single largest message going in, estimated tokens — the usual culprit. */
  largestMessage: number;
  ok: boolean;
  /** Why it did nothing, or why it failed, in words. */
  reason?: string;
  ms: number;
}

const k = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}K` : String(n));

/** The log line both apps write. */
export function describeCompressionReport(r: CompressionReport): string {
  const head = `Compression (${r.source}) on ${r.model} [window ${k(r.window)}, threshold ${k(r.threshold)}]:`;
  const nums = `${r.messages} messages, ~${k(r.tokensBefore)} tokens, largest message ~${k(r.largestMessage)}`;
  return r.ok
    ? `${head} OK — ${nums}; summarised ${r.summarised} in ${r.chunks} chunk(s) → ~${k(r.tokensAfter)} tokens (${r.ms} ms)`
    : `${head} FAILED — ${nums}; ${r.reason ?? 'no reason given'} (${r.ms} ms)`;
}
