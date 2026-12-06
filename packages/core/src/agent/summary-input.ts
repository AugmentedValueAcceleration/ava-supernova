/**
 * What the summariser is shown of one message (1 Dec 2026, plan
 * 2026-12-01-compression, step 2).
 *
 * Compression summarises in chunks built from WHOLE messages, so one message
 * bigger than a chunk could never fit: an Unreal viewport capture arrived as
 * 5,159,225 characters of PNG-in-JSON, every compression attempt failed on it,
 * and the conversation could not be shortened again. The summariser does not
 * need picture bytes or the middle of a huge output — it needs to know what
 * happened. Full outputs stay in the transcript (conversation_recall reads
 * them); this only shapes the summary's input.
 */

/** The most of one message the summariser sees, in characters (~10K tokens). */
export const SUMMARY_MESSAGE_MAX_CHARS = 30_000;

const DATA_URL = /data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi;
/** A long unbroken run of base64 — image or file bytes carried as text (Unreal's returnValue.image.data). */
const BASE64_RUN = /[A-Za-z0-9+/]{2000,}={0,2}/g;

/** Picture and file bytes out, then cut to a size: head and tail kept, the middle noted. */
export function shrinkForSummary(text: string, max = SUMMARY_MESSAGE_MAX_CHARS): string {
  const t = text
    .replace(DATA_URL, (m) => `[image data, ${m.length} characters, left out]`)
    .replace(BASE64_RUN, (m) => `[binary data, ${m.length} characters, left out]`);
  if (t.length <= max) return t;
  const head = Math.floor(max * 0.7);
  const tail = max - head;
  return `${t.slice(0, head)}\n[… ${t.length - head - tail} characters of this message left out of the summary; the full text is still in the conversation …]\n${t.slice(-tail)}`;
}
