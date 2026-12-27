import { describe, expect, it } from 'vitest';
import { madeUpFacts } from '../src/tools/gimp/made-up-facts.js';

describe('facts nobody gave her', () => {
  it('names the ones on the bakery page (real Ava, 27 Dec 2026)', () => {
    const page = ['OAKRISE   ·   MARKET TOWN   ·   BAKED SINCE 2016', 'No. 1', '£6.50', '£7.20', '8.00  to  15.30', 'OAKRISE BAKERY · 14 MILL STREET', 'Call 01632 960 123', 'Loved by 2,000 customers', '4.9 stars'];
    expect(madeUpFacts(page, ['a small bakery that does Saturday bread boxes'])).toEqual(['SINCE 2016', '£6.50', '£7.20', '8.00', '15.30', '14 MILL STREET', '01632 960 123', '2,000 customers', '4.9 stars']);
  });
  it('leaves out what they said, however it was spaced or written', () => {
    expect(madeUpFacts(['Since 2016', '£6.50', '8.00 to 15.30'], ['we opened, baked since 2016', 'a loaf is £ 6.50, and we open 8.00 to 15.30'])).toEqual([]);
  });
  it('is not set off by a game or a plain page', () => {
    expect(madeUpFacts(['CONTINUE', 'New Game', 'Chapter 3', 'Embers 3,240', 'Bread that takes its time.', 'No. 2', 'The 3 breads'], [])).toEqual([]);
  });
});
