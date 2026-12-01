/**
 * Pictures inside a tool's TEXT become real pictures (1 Dec 2026, plan
 * 2026-12-01-compression, step 4).
 *
 * Unreal's viewport capture returns its PNG inside JSON
 * (`{"returnValue":{"image":{"mimeType":"image/png","data":"iVBOR…"}}}`), so it
 * arrived as 5,159,225 characters of text that Ava could not see and every
 * later turn re-sent. Here the picture is taken out of the text, handed on as
 * a real image the way her screenshots are (resized by the caller), and the
 * text keeps a short marker in its place. She still sees the viewport; it costs
 * about as much as one screenshot.
 *
 * Found by content, not by field name: a data: URL, or a long base64 run whose
 * first bytes are a PNG, JPEG, GIF or WebP signature. Any tool, any server.
 */

/** The most pictures taken from one result; the rest are noted, not shown. */
export const MAX_INLINE_IMAGES = 4;

export interface InlineImage { data: string; mimeType: string }

const DATA_URL = /data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})/gi;
const BASE64_RUN = /[A-Za-z0-9+/]{2000,}={0,2}/g;

/** The picture type a base64 run starts with, or null when it is not a picture. */
export function imageTypeOf(base64: string): string | null {
  let head: Buffer;
  try { head = Buffer.from(base64.slice(0, 24), 'base64'); } catch { return null; }
  if (head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'image/png';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.length >= 6 && head.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (head.length >= 12 && head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/**
 * The text with its pictures taken out, and the pictures. Text with no
 * pictures comes back unchanged (same string).
 */
export function extractInlineImages(
  text: string,
  label: (n: number) => string = (n) => `[picture ${n}, shown to you as an image]`,
): { text: string; images: InlineImage[] } {
  if (typeof text !== 'string' || text.length < 2000) return { text, images: [] };
  const images: InlineImage[] = [];
  const take = (data: string, mimeType: string): string => {
    if (images.length >= MAX_INLINE_IMAGES) return `[picture left out: more than ${MAX_INLINE_IMAGES} in one result]`;
    images.push({ data, mimeType });
    return label(images.length);
  };
  let out = text.replace(DATA_URL, (m, mime: string, data: string) => (data.length >= 100 ? take(data, mime.toLowerCase()) : m));
  out = out.replace(BASE64_RUN, (m) => {
    const type = imageTypeOf(m);
    return type ? take(m, type) : m;
  });
  return images.length ? { text: out, images } : { text, images: [] };
}

/**
 * Add pictures to a tool result's metadata the way tools already return them
 * (base64_image + mime_type, then more_images + more_mime_types), after any the
 * tool returned itself.
 */
export function mergeImagesIntoMetadata(
  metadata: Record<string, unknown> | undefined,
  images: InlineImage[],
): Record<string, unknown> | undefined {
  if (!images.length) return metadata;
  const m: Record<string, unknown> = { ...(metadata ?? {}) };
  const all: InlineImage[] = [];
  if (typeof m.base64_image === 'string') {
    const firstMime = (m.mime_type as string) || 'image/png';
    all.push({ data: m.base64_image, mimeType: firstMime });
    const more = (m.more_images as string[] | undefined) ?? [];
    const moreMimes = (m.more_mime_types as string[] | undefined) ?? [];
    more.forEach((d, i) => all.push({ data: d, mimeType: moreMimes[i] || firstMime }));
  }
  all.push(...images);
  const [first, ...rest] = all;
  m.base64_image = first.data;
  m.mime_type = first.mimeType;
  if (rest.length) {
    m.more_images = rest.map((i) => i.data);
    m.more_mime_types = rest.map((i) => i.mimeType);
  } else {
    delete m.more_images;
    delete m.more_mime_types;
  }
  return m;
}
