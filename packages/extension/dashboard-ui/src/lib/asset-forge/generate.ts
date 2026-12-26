// The user's brand, laid onto a picture's prompt. The same in both apps.

/** Layer the active brand — style words + palette — onto a free-form image
 *  prompt. Light touch: appended as direction so the model applies the brand
 *  feel/colours where they fit rather than overriding the subject. Returns the
 *  prompt unchanged when the kit carries neither. */
export function withBrandDirection(
  prompt: string,
  opts: { styleTags?: string[]; palette?: { primary?: string; accent?: string } },
): string {
  const tags = (opts.styleTags ?? []).map((t) => t.trim()).filter(Boolean);
  const bits: string[] = [];
  if (tags.length) bits.push(`style: ${tags.join(', ')}`);
  const pal = [opts.palette?.primary, opts.palette?.accent].filter(Boolean);
  if (pal.length) bits.push(`brand palette ${pal.join(' and ')} where it fits`);
  return bits.length ? `${prompt.trim()} — ${bits.join('; ')}.` : prompt;
}
