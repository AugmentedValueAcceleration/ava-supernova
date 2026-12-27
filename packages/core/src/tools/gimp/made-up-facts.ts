/**
 * Facts on a finished picture that nobody gave her (27 Dec 2026). A real run put
 * "Baked since 2016", an address and three prices on a bakery's page without a word
 * about them: somebody could have published it. So every finished file is read for
 * the kinds of words that are facts, and the ones the person never said are named.
 */
const STREET = 'street|st|road|rd|lane|ln|avenue|ave|square|way|drive|close|court|place|terrace|row|hill|quay|rue|strasse|straße|via|calle|rua';
const FACTS: RegExp[] = [
  /[£$€¥₹₩]\s?\d[\d.,]*|\b\d[\d.,]*\s?(?:€|zł|kr\b|USD\b|EUR\b|GBP\b)/gi,
  /\b(?:since|est\.?|established|founded(?: in)?)\s+(?:1[5-9]|20)\d\d\b/gi,
  new RegExp(`\\b\\d{1,4}[a-z]?\\s+(?:[\\p{L}'’]+\\s+){1,3}(?:${STREET})\\b`, 'giu'),
  /\b[\w.+-]+@[\w-]+\.[\w.]+\b|\b(?:www\.)[\w-]+\.[\w.]+\b/gi,
  /(?:\+|\b0)\d[\d\s()-]{7,}\d/g,
  /\b(?:[01]?\d|2[0-3])[:.][0-5]\d\s?(?:am|pm)?\b/gi,
  /\b\d[\d.,]*\s?[km]?\+?\s(?:happy\s)?(?:customers|users|reviews|members|downloads|players|swimmers|families|clients)\b/gi,
  /\b[0-5](?:\.\d)?\s?(?:stars?\b|\/\s?5\b|★)|\b\d+(?:\.\d+)?\s?%/gi,
];
const same = (s: string) => s.toLowerCase().replace(/\s+/g, '').replace(/[.,;]+$/, '');

/** The facts in these words that the person never said, in the order they stand. */
export function madeUpFacts(words: string[], said: string[]): string[] {
  const theirs = said.map(same).join('\n');
  const out: string[] = [];
  for (const text of words) {
    let left = text;
    for (const kind of FACTS) {
      left = left.replace(kind, (hit) => {
        const fact = hit.trim().replace(/[.,;]+$/, '');
        if (!theirs.includes(same(fact)) && !out.some((o) => same(o) === same(fact))) out.push(fact);
        return ' ';
      });
    }
  }
  return out;
}
