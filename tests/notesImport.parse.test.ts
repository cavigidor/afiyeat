// CP12: the local notes parser. Every non-blank line survives as a row; unsure ones are flagged for review.
import { describe, expect, it } from 'vitest';
import { MAX_INPUT_CHARS, MAX_ROWS, parseNotes, splitAddress, suggestPreset } from '@/lib/notesImport/parse';

const names = (text: string) => parseNotes(text).rows.map((r) => r.name);

describe('formats from the brief', () => {
  it('bullets with a title', () => {
    const r = parseNotes('Restaurants to try\n\n- Monteverde\n- Bavette\'s\n- Aba');
    expect(r.title).toBe('Restaurants to try');
    expect(r.rows.map((x) => [x.name, x.kind, x.checked])).toEqual([['Monteverde', 'item', null], ["Bavette's", 'item', null], ['Aba', 'item', null]]);
  });

  it('Markdown checklist keeps each box state', () => {
    const r = parseNotes('Movies\n\n- [x] Interstellar\n- [ ] Dune\n- [ ] Arrival');
    expect(r.title).toBe('Movies');
    expect(r.rows.map((x) => [x.name, x.checked])).toEqual([['Interstellar', true], ['Dune', false], ['Arrival', false]]);
  });

  it('numbered list', () => {
    const r = parseNotes('Books\n\n1. The Alchemist\n2. The Psychology of Money\n3. Sapiens');
    expect(r.title).toBe('Books');
    expect(r.rows.map((x) => x.name)).toEqual(['The Alchemist', 'The Psychology of Money', 'Sapiens']);
  });
});

describe('other common shapes', () => {
  it('one item per line, no title when nothing marks one', () => {
    const r = parseNotes('Monteverde\nAba\nGirl & the Goat');
    expect(r.title).toBeNull();
    expect(r.rows.map((x) => x.name)).toEqual(['Monteverde', 'Aba', 'Girl & the Goat']);
  });

  it('other bullets and numbering styles, blank lines ignored', () => {
    expect(names('* a\n+ b\n• c\n\n– d\n1) e\n(2) f\n◦ g')).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
  });

  it('Unicode checkboxes (Apple Notes and others)', () => {
    const r = parseNotes('☐ Dune\n☑ Arrival\n✅ Heat\n☒ Ran\n□ Up');
    expect(r.rows.map((x) => [x.name, x.checked])).toEqual([['Dune', false], ['Arrival', true], ['Heat', true], ['Ran', true], ['Up', false]]);
  });

  it('Markdown headings: the first is the title, later ones are shown as headings (not imported by default)', () => {
    const r = parseNotes('# Chicago eats\n## Italian\n- Monteverde\n## Steak\n- Bavette\'s');
    expect(r.title).toBe('Chicago eats');
    expect(r.rows.map((x) => [x.name, x.kind])).toEqual([['Italian', 'heading'], ['Monteverde', 'item'], ['Steak', 'heading'], ["Bavette's", 'item']]);
  });

  it('a short line ending in ":" among items is a sub-heading', () => {
    const r = parseNotes('Trip\n\nMuseums:\n- Art Institute\nParks:\n- Lincoln Park');
    expect(r.rows.find((x) => x.name === 'Museums')?.kind).toBe('heading');
  });

  it('indented lines under an item are shown as details for review, never dropped', () => {
    const r = parseNotes('- Monteverde\n    - get the cacio e pepe\n- Aba');
    expect(r.rows.map((x) => [x.name, x.kind])).toEqual([['Monteverde', 'item'], ['get the cacio e pepe', 'detail'], ['Aba', 'item']]);
  });

  it('a sentence-like line is flagged, not silently treated as an item', () => {
    const r = parseNotes('- Aba\n- Remember to book these at least two weeks ahead because they fill up fast on weekends.');
    expect(r.rows[1].kind).toBe('long');
  });

  it('Markdown emphasis around a name is removed; punctuation inside names kept', () => {
    expect(names('- **Aba**\n- _Dune: Part Two_\n- Ramen-San (Fulton)')).toEqual(['Aba', 'Dune: Part Two', 'Ramen-San (Fulton)']);
  });
});

describe('international text', () => {
  it('keeps accents, non-Latin scripts and emoji exactly', () => {
    const list = ['Café Mélange', 'Amélie', 'すきやばし次郎', '红楼梦', 'مطعم الأرز', 'Ресторан Пушкинъ', '🍜 Ramen Tatsu-ya', 'Crème brûlée spot 👨‍🍳'];
    expect(names(list.map((n) => `- ${n}`).join('\n'))).toEqual(list);
  });

  it('a heading in another language is still the title', () => {
    expect(parseNotes('Películas por ver\n\n- Roma\n- Amores perros').title).toBe('Películas por ver');
  });
});

describe('addresses', () => {
  it('splits only an explicit street address', () => {
    expect(splitAddress('Monteverde - 1020 W Madison St')).toEqual({ name: 'Monteverde', address: '1020 W Madison St' });
    expect(splitAddress('Aba, 302 N Green St, Chicago')).toEqual({ name: 'Aba', address: '302 N Green St, Chicago' });
    expect(splitAddress('Sapiens, A Brief History')).toEqual({ name: 'Sapiens, A Brief History', address: null });
    expect(splitAddress('Blade Runner 2049')).toEqual({ name: 'Blade Runner 2049', address: null });
    expect(splitAddress('Pizza - the good one')).toEqual({ name: 'Pizza - the good one', address: null });
  });

  it('carries the address on the row', () => {
    const r = parseNotes('- Starbucks - 1 N State St\n- Starbucks - 900 W Randolph St');
    expect(r.rows.map((x) => [x.name, x.address])).toEqual([['Starbucks', '1 N State St'], ['Starbucks', '900 W Randolph St']]);
  });
});

describe('preset suggestion (never a decision)', () => {
  it('matches the examples', () => {
    expect(suggestPreset('Movies to watch')).toBe('movies');
    expect(suggestPreset('Restaurants in Chicago')).toBe('restaurants');
    expect(suggestPreset('Books to read')).toBe('books');
    expect(suggestPreset('Cafés to try')).toBe('coffee_shops');
    expect(suggestPreset('Coffee shops')).toBe('coffee_shops');
    expect(suggestPreset('Wines')).toBe('wines');
    expect(suggestPreset('Things to do in Lisbon')).toBe('things_to_do');
  });

  it('says nothing when unclear', () => {
    expect(suggestPreset(null)).toBeNull();
    expect(suggestPreset('Stuff')).toBeNull();
    expect(suggestPreset('Movies and books')).toBeNull();
    expect(suggestPreset('Grocery list')).toBeNull();
  });
});

describe('empty, malformed and large input', () => {
  it('empty or whitespace gives no rows', () => {
    expect(parseNotes('').rows).toEqual([]);
    expect(parseNotes('   \n\n\t').rows).toEqual([]);
  });

  it('bare markers and empty boxes are skipped; nothing with text is lost', () => {
    const r = parseNotes('-\n- [ ]\n*\n- real\n???');
    expect(r.rows.map((x) => x.name)).toEqual(['real', '???']);
  });

  it('Windows line endings and non-breaking spaces', () => {
    expect(names('- a\r\n- b c\r\n')).toEqual(['a', 'b c']);
  });

  it('caps rows and tells how many were left out', () => {
    const many = Array.from({ length: MAX_ROWS + 25 }, (_, i) => `- Item ${i}`).join('\n');
    const r = parseNotes(many);
    expect(r.rows).toHaveLength(MAX_ROWS);
    expect(r.overflow).toBe(25);
  });

  it('caps input length and says so', () => {
    const r = parseNotes('- x\n'.repeat(MAX_INPUT_CHARS));
    expect(r.truncated).toBe(true);
  });

  it('CP15: an over-long line is never shortened silently: it\'s kept for review and says so', () => {
    const r = parseNotes(`- ${'a'.repeat(300)}`);
    expect(r.rows[0]).toMatchObject({ kind: 'long' });
    expect(r.rows[0].name).toHaveLength(200);
    expect(r.rows[0].note).toMatch(/Over 200 characters: only the first 200 would be imported/);
    // Indented and sentence-like lines keep their own reason and add the length note.
    const d = parseNotes(`- Dune\n    ${'b '.repeat(150)}`);
    expect(d.rows[1]).toMatchObject({ kind: 'detail' });
    expect(d.rows[1].note).toMatch(/Indented under the item above · Over 200 characters/);
  });
});

describe('CP15: the title line can be put back as an item', () => {
  it('a first line taken as the title is offered back as an importable row', () => {
    const r = parseNotes('Interstellar\n- Dune\n- Arrival');
    expect(r.title).toBe('Interstellar');
    expect(r.rows.map((x) => x.name)).toEqual(['Dune', 'Arrival']);
    expect(r.titleRow).toMatchObject({ kind: 'item', name: 'Interstellar', line: 1, note: 'Was used as the list name' });
  });
  it('a Markdown heading too; no title, no titleRow', () => {
    expect(parseNotes('# Movies to watch\n\n- Dune').titleRow).toMatchObject({ name: 'Movies to watch' });
    expect(parseNotes('- Dune\n- Arrival').titleRow).toBeNull();
  });
});
