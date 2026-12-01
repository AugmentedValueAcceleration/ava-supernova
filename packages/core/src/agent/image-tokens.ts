/**
 * What one picture costs in the context, by its size (1 Dec 2026, plan
 * 2026-12-01-compression, step 5).
 *
 * The estimate counted every picture as 85 tokens. Vision models price a
 * picture by its pixels in 28×28 patches (Qwen VL; others land close), so a
 * 1024×577 screenshot is ~750 tokens, not 85. The size is read from the PNG
 * or JPEG header; anything unreadable counts as a typical screenshot.
 */

/** A picture whose size can't be read: a resized screenshot's worth. */
const UNKNOWN_IMAGE_TOKENS = 800;
const MIN_IMAGE_TOKENS = 85;
/** Pictures are resized to 1024 at most before sending, and providers cap too. */
const MAX_IMAGE_TOKENS = 1_600;
const PATCH = 28 * 28;

/** Width and height from a PNG or JPEG's opening bytes, or null. */
export function imageSize(bytes: Buffer): { width: number; height: number } | null {
  // PNG: signature, then the IHDR chunk with width and height at 16 and 20.
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  // JPEG: walk the segments to the first start-of-frame.
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) { i++; continue; }
      const marker = bytes[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: bytes.readUInt16BE(i + 7), height: bytes.readUInt16BE(i + 5) };
      }
      i += 2 + bytes.readUInt16BE(i + 2);
    }
  }
  return null;
}

/** Tokens for one image_url part (a data: URL, or a link the provider fetches). */
export function estimateImageTokens(url: string | undefined): number {
  if (!url) return UNKNOWN_IMAGE_TOKENS;
  const comma = url.indexOf(',');
  if (!url.startsWith('data:') || comma < 0) return UNKNOWN_IMAGE_TOKENS;
  let size: { width: number; height: number } | null = null;
  try {
    // A PNG says its size in the first bytes. A JPEG's frame header can sit
    // after its metadata, so only a JPEG reads further (this runs on every
    // estimate, for every picture in the chat).
    const data = url.slice(comma + 1);
    const head = Buffer.from(data.slice(0, 64), 'base64');
    size = imageSize(head);
    if (!size && head[0] === 0xff && head[1] === 0xd8) size = imageSize(Buffer.from(data.slice(0, 87_384), 'base64'));
  } catch { size = null; }
  if (!size || !size.width || !size.height) return UNKNOWN_IMAGE_TOKENS;
  const tokens = Math.ceil((size.width * size.height) / PATCH);
  return Math.max(MIN_IMAGE_TOKENS, Math.min(MAX_IMAGE_TOKENS, tokens));
}
