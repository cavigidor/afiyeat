/**
 * CP27: Google Maps links built and read only by Google's documented Maps URLs, and the export plan:
 * shortlists of genuine Place IDs (at most 20 each, within 2,048 characters), the person's own links, and a
 * search for everything else - counted, never dropped, never called "saved".
 */
import { describe, expect, it } from 'vitest';
import {
  googleLinkKind, isGooglePlaceId, nameFromMapsUrl, placeIdFromMapsUrl, safeGoogleMapsLink, searchLink, shortlistBatches,
  shortlistLink, SHORTLIST_MAX, URL_MAX,
} from '@/lib/googleMaps/links';
import { exportableLink, exportAddress, isPlacePreset, planGoogleExport } from '@/lib/googleMaps/exportPlan';

// Synthetic IDs in the documented Place ID alphabet; not real places.
const gid = (n: number) => `ChIJTEST${String(n).padStart(4, '0')}abcdefghij_-XYZ`;
const ids = (n: number) => Array.from({ length: n }, (_, i) => gid(i + 1));
const linkFor = (id: string, name = 'Place') => searchLink(name, null, id);

describe('Google Place IDs', () => {
  it('accepts the documented alphabet and rejects Apple Place IDs, blanks and junk', () => {
    expect(isGooglePlaceId('ChIJN1t_tDeuEmsRUsoyG83frY4')).toBe(true);
    expect(isGooglePlaceId(gid(1))).toBe(true);
    expect(isGooglePlaceId('I63802885C8189B2B')).toBe(false); // an Apple Place ID is never a Google one
    expect(isGooglePlaceId('')).toBe(false);
    expect(isGooglePlaceId('short')).toBe(false);
    expect(isGooglePlaceId('ChIJ has spaces in it')).toBe(false);
    expect(isGooglePlaceId('ChIJ,comma,separated,ids')).toBe(false);
    expect(isGooglePlaceId(null)).toBe(false);
  });

  it('read only from documented Maps URL parameters - never invented from a name or a /place/ path', () => {
    expect(placeIdFromMapsUrl(`https://www.google.com/maps/search/?api=1&query=Aba&query_place_id=${gid(1)}`)).toBe(gid(1));
    // Directions and shortlists (even of one) are not a single verified place.
    expect(placeIdFromMapsUrl(`https://www.google.com/maps/dir/?api=1&destination=Aba&destination_place_id=${gid(2)}`)).toBeNull();
    expect(placeIdFromMapsUrl(`https://www.google.com/maps/@?api=1&map_action=shortlist&place_ids=${gid(3)}`)).toBeNull();
    // Two query_place_id values: ambiguous, so none.
    expect(placeIdFromMapsUrl(`https://www.google.com/maps/search/?api=1&query=Aba&query_place_id=${gid(1)}&query_place_id=${gid(2)}`)).toBeNull();
    // Several IDs in one shortlist: not one place.
    expect(placeIdFromMapsUrl(`https://www.google.com/maps/@?api=1&map_action=shortlist&place_ids=${gid(3)}%2C${gid(4)}`)).toBeNull();
    // Without api=1, or an undocumented URL shape: nothing.
    expect(placeIdFromMapsUrl(`https://www.google.com/maps/search/?query=Aba&query_place_id=${gid(1)}`)).toBeNull();
    expect(placeIdFromMapsUrl('https://www.google.com/maps/place/Aba/@41.88,-87.65,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x123')).toBeNull();
    expect(placeIdFromMapsUrl('https://maps.app.goo.gl/AbCdEf123')).toBeNull();
    expect(placeIdFromMapsUrl(`https://evil.example/maps/search/?api=1&query_place_id=${gid(1)}`)).toBeNull();
    expect(placeIdFromMapsUrl('not a url')).toBeNull();
  });

  it('names come only from a documented "query", never from coordinates', () => {
    expect(nameFromMapsUrl('https://www.google.com/maps/search/?api=1&query=Caf%C3%A9%20de%20Flore%2C%20Paris')).toBe('Café de Flore, Paris');
    expect(nameFromMapsUrl('https://www.google.com/maps/search/?api=1&query=47.5951518%2C-122.3316393')).toBeNull();
    expect(nameFromMapsUrl('https://maps.app.goo.gl/AbCdEf123')).toBeNull();
  });

  it('link kinds and safety: https Google Maps hosts only', () => {
    expect(googleLinkKind('https://www.google.com/maps/search/?api=1&query=x')).toBe('maps');
    expect(googleLinkKind('https://maps.google.co.uk/maps?q=x')).toBe('maps');
    expect(googleLinkKind('https://maps.app.goo.gl/x')).toBe('short');
    expect(googleLinkKind('https://www.google.com/shopping/product/1')).toBe('other');
    expect(googleLinkKind('javascript:alert(1)')).toBe('invalid');
    // Older Takeout links may be http: opened over https only.
    expect(safeGoogleMapsLink('http://maps.google.com/?cid=1234567890')).toBe('https://maps.google.com/?cid=1234567890');
    expect(safeGoogleMapsLink('https://google.com.evil.example/maps')).toBeNull();
    expect(safeGoogleMapsLink('https://www.google.com/maps/search/?api=1&query=x')).toBe('https://www.google.com/maps/search/?api=1&query=x');
  });
});

describe('search links (places with no Google identifier)', () => {
  it('documented form, "name, address", every character encoded', () => {
    const url = searchLink('Bavette’s Bar & Boeuf', '218 W Kinzie St, Chicago');
    expect(url.startsWith('https://www.google.com/maps/search/?api=1&query=')).toBe(true);
    const q = new URL(url).searchParams.get('query');
    expect(q).toBe('Bavette’s Bar & Boeuf, 218 W Kinzie St, Chicago');
    expect(url).not.toContain('&B'); // the ampersand is encoded, not a new parameter
    expect(url).not.toContain(' ');
  });

  it('international names survive the round trip', () => {
    for (const name of ['すきやばし次郎', 'Café Müller', 'مطعم الأمير', 'Ресторан «Пушкин»', 'Taquería #1 "El Güero"', '🍜 Ramen + Gyoza']) {
      expect(new URL(searchLink(name)).searchParams.get('query')).toBe(name);
    }
  });

  it('adds query_place_id only for a genuine Google Place ID', () => {
    expect(new URL(searchLink('Aba', null, gid(1))).searchParams.get('query_place_id')).toBe(gid(1));
    expect(new URL(searchLink('Aba', null, 'I63802885C8189B2B')).searchParams.get('query_place_id')).toBeNull();
  });
});

describe('shortlists', () => {
  it('1 place: one shortlist', () => {
    const b = shortlistBatches(ids(1));
    expect(b).toHaveLength(1);
    const u = new URL(b[0].url);
    expect(u.searchParams.get('api')).toBe('1');
    expect(u.searchParams.get('map_action')).toBe('shortlist');
    expect(u.searchParams.get('place_ids')).toBe(gid(1));
  });

  it('20 places: one shortlist (the documented maximum), ids separated by an encoded comma', () => {
    const b = shortlistBatches(ids(20));
    expect(b).toHaveLength(1);
    expect(b[0].placeIds).toEqual(ids(20));
    expect(b[0].url).toContain('%2C');
    expect(b[0].url.split('%2C')).toHaveLength(20);
  });

  it('21 places: two batches, 20 then 1, in order', () => {
    const b = shortlistBatches(ids(21));
    expect(b.map((x) => x.placeIds.length)).toEqual([20, 1]);
    expect(b.flatMap((x) => x.placeIds)).toEqual(ids(21));
  });

  it('100 places: five batches of 20, none over 2,048 characters, nothing lost or repeated', () => {
    const b = shortlistBatches(ids(100));
    expect(b.map((x) => x.placeIds.length)).toEqual([20, 20, 20, 20, 20]);
    expect(b.every((x) => x.url.length <= URL_MAX)).toBe(true);
    expect(new Set(b.flatMap((x) => x.placeIds)).size).toBe(100);
  });

  it('long IDs: fewer per batch so every link stays within 2,048 characters', () => {
    const long = Array.from({ length: 20 }, (_, i) => `ChIJ${'x'.repeat(140)}${i}`);
    const b = shortlistBatches(long);
    expect(b.length).toBeGreaterThan(1);
    expect(b.every((x) => x.url.length <= URL_MAX && x.placeIds.length <= SHORTLIST_MAX)).toBe(true);
    expect(b.flatMap((x) => x.placeIds)).toEqual(long);
  });

  it('refuses anything but 1-20 genuine Google Place IDs', () => {
    expect(() => shortlistLink([])).toThrow();
    expect(() => shortlistLink(ids(21))).toThrow();
    expect(() => shortlistLink(['I63802885C8189B2B'])).toThrow();
  });
});

describe('export plan', () => {
  it('Place IDs -> shortlists; own links -> opened as they are; the rest -> search, counted as unresolved', () => {
    const plan = planGoogleExport([
      { id: 'a', name: 'Aba', address: null, googleLink: linkFor(gid(1), 'Aba') },
      { id: 'b', name: 'Monteverde', address: '1020 W Madison St', googleLink: null },
      { id: 'c', name: 'Kasama', address: null, googleLink: 'https://www.google.com/maps/place/Kasama/@41.9,-87.6,17z' },
      { id: 'd', name: 'Aba (again)', address: null, googleLink: linkFor(gid(1), 'Aba') },
    ]);
    expect(plan.total).toBe(4);
    expect(plan.batches).toHaveLength(1);
    expect(plan.batches[0].places.map((p) => p.id)).toEqual(['a']);
    expect(plan.repeated.map((p) => p.id)).toEqual(['d']);
    expect(plan.linked.map((l) => [l.place.id, l.url])).toEqual([['c', 'https://www.google.com/maps/place/Kasama/@41.9,-87.6,17z']]);
    expect(plan.unresolved.map((u) => u.place.id)).toEqual(['b']);
    expect(new URL(plan.unresolved[0].url).searchParams.get('query')).toBe('Monteverde, 1020 W Madison St');
    // Every place is accounted for.
    expect(plan.batches.flatMap((b) => b.places).length + plan.repeated.length + plan.linked.length + plan.unresolved.length).toBe(4);
  });

  it('a stored link that isn\'t a Google Maps link is never opened; the place is searched instead', () => {
    const plan = planGoogleExport([{ id: 'x', name: 'Evil', googleLink: 'https://evil.example/maps?api=1' }]);
    expect(plan.linked).toHaveLength(0);
    expect(plan.unresolved[0].url.startsWith('https://www.google.com/maps/search/?api=1')).toBe(true);
  });

  it('45 places with IDs: three numbered batches of 20, 20 and 5', () => {
    const places = ids(45).map((id, i) => ({ id: `p${i}`, name: `P${i}`, googleLink: linkFor(id) }));
    const plan = planGoogleExport(places);
    expect(plan.batches.map((b) => [b.number, b.places.length])).toEqual([[1, 20], [2, 20], [3, 5]]);
    expect(plan.unresolved).toHaveLength(0);
  });

  it('only lists of places can be exported', () => {
    expect(isPlacePreset({ show_location: true })).toBe(true);
    expect(isPlacePreset({ show_location: false })).toBe(false);
    expect(isPlacePreset(null)).toBe(false);
  });
});

describe('CP27 correction: strict Google Maps hosts and paths', () => {
  const kind = googleLinkKind;
  it('genuine Google Maps hosts and paths', () => {
    for (const u of [
      'https://www.google.com/maps/place/Aba/@41.88,-87.65,17z',
      'https://google.com/maps/search/?api=1&query=Aba',
      'https://www.google.co.uk/maps/place/Dishoom',
      'https://www.google.com.au/maps?q=Sydney',
      'https://www.google.de/maps/search/?api=1&query=Caf%C3%A9',
      'https://maps.google.com/?cid=1234567890',
      'https://maps.google.co.jp/maps?q=Kyoto',
      'HTTPS://WWW.GOOGLE.COM/maps/place/Aba',
    ]) expect(kind(u), u).toBe('maps');
  });

  it('lookalike domains are not Google', () => {
    for (const u of [
      'https://google.com.evil.example/maps/search/?api=1&query=x',
      'https://www.google.com.evil.example/maps',
      'https://maps.google.co.evil/maps',
      'https://google-maps.com/maps',
      'https://www.googie.com/maps',
      'https://evilgoogle.com/maps',
      'https://maps.google.attack/maps',
      'https://google.evil/maps',
      'https://www.google.com.mx.evil.example/maps',
      'https://xn--ggle-0nda.com/maps',
      'https://mail.google.com/maps',
      'https://www.google.com./maps',
    ]) expect(kind(u), u).not.toBe('maps');
  });

  it('credentials, ports and odd schemes are refused', () => {
    for (const u of [
      'https://user:pass@www.google.com/maps/search/?api=1&query=x',
      'https://evil.example@www.google.com/maps',
      'https://www.google.com:8443/maps/search/?api=1&query=x',
      'https://www.google.com:443/maps',
      'ftp://www.google.com/maps',
      'javascript:alert(1)//https://www.google.com/maps',
      '//www.google.com/maps',
      'www.google.com/maps',
      'https://www.google.com\\@evil.example/maps',
    ]) {
      expect(kind(u), u).not.toBe('maps');
      expect(safeGoogleMapsLink(u), u).toBeNull();
    }
  });

  it('non-Maps Google pages are not places', () => {
    for (const u of ['https://www.google.com/search?q=aba', 'https://www.google.com/shopping/product/1', 'https://www.google.com/', 'https://www.google.com/mapsevil', 'https://maps.google.com/settings'])
      expect(kind(u), u).toBe('other');
  });

  it('short links: only Maps share links, and never resolved or named', () => {
    expect(kind('https://maps.app.goo.gl/AbC123')).toBe('short');
    expect(kind('https://goo.gl/maps/AbC123')).toBe('short');
    expect(kind('https://goo.gl/AbC123')).toBe('other'); // not a Maps short link
    expect(kind('https://maps.app.goo.gl/AbC123/extra')).toBe('other');
    expect(nameFromMapsUrl('https://maps.app.goo.gl/AbC123')).toBeNull();
    expect(placeIdFromMapsUrl('https://maps.app.goo.gl/AbC123')).toBeNull();
  });

  it('names and IDs only from the documented search path - not /maps/place, ?q=, ?cid= or directions', () => {
    expect(nameFromMapsUrl('https://www.google.com/maps/dir/?api=1&query=Aba')).toBeNull();
    expect(nameFromMapsUrl('https://www.google.com/maps/place/?api=1&query=Aba')).toBeNull();
    expect(nameFromMapsUrl('https://www.google.com/maps?q=Aba')).toBeNull();
    expect(placeIdFromMapsUrl('https://maps.google.com/?cid=1234567890&api=1&query_place_id=ChIJN1t_tDeuEmsRUsoyG83frY4')).toBeNull();
    expect(placeIdFromMapsUrl('https://www.google.com/maps/search/?api=1&query=Aba&query_place_id=I63802885C8189B2B')).toBeNull();
    expect(placeIdFromMapsUrl('https://www.google.co.uk/maps/search/?api=1&query=Dishoom&query_place_id=ChIJN1t_tDeuEmsRUsoyG83frY4')).toBe('ChIJN1t_tDeuEmsRUsoyG83frY4');
  });

  it('safe links drop the fragment and are always https', () => {
    expect(safeGoogleMapsLink('http://maps.google.com/?cid=1#frag')).toBe('https://maps.google.com/?cid=1');
  });
});

describe('CP27 correction: what may leave Afiyeat in an export', () => {
  it('addresses: only ones the person entered; nothing for places linked to Apple Maps', () => {
    expect(exportAddress({ address: ' 901 N State St ' })).toBe('901 N State St');
    expect(exportAddress({ address: '302 N Green St', appleFilled: { address: true } })).toBeNull();
    expect(exportAddress({ address: '120 W Kinzie St', apple_place_id: 'I0123456789ABCDEF' })).toBeNull();
    expect(exportAddress({ address: null })).toBeNull();
  });
  it('kept links: only while the "Google Maps" detail is visible', () => {
    expect(exportableLink('https://www.google.com/maps/place/x', true)).toBe('https://www.google.com/maps/place/x');
    expect(exportableLink('https://www.google.com/maps/place/x', false)).toBeNull();
    expect(exportableLink(42, true)).toBeNull();
  });
});
