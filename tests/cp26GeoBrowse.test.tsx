/**
 * CP26.1: the whole geographic catalog can be browsed and scrolled without typing, two levels deep, and the
 * picker only mounts the rows near what is on screen.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import admin1 from '@/components/globe/assets/admin1.json';
import { buildCatalog, type Admin1Data } from '@/lib/geo/catalog';
import { browseCountry, browseReach, browseTop } from '@/lib/geo/browse';
import { GeoSelect } from '@/components/geo/GeoSelect';

const cat = buildCatalog(admin1 as unknown as Admin1Data);

describe('browse model', () => {
  it('reaches every place in the catalog for every field, without typing', () => {
    for (const field of ['cuisine', 'coffee', 'wine', 'travel'] as const) {
      expect(browseReach(cat, field).size).toBe(cat.places.length);
    }
  });

  it('top level: the field’s own areas, multi-country regions, then every country A-Z with how many places it holds', () => {
    const top = browseTop(cat, 'wine');
    const headers = top.filter((r) => r.type === 'header').map((r) => (r.type === 'header' ? r.text : ''));
    expect(headers.slice(0, 3)).toEqual(['Wine regions', 'Multi-country regions', 'A']);
    const countries = top.flatMap((r) => (r.type === 'place' && r.place.kind === 'country' ? [r] : []));
    expect(countries.length).toBe(cat.places.filter((p) => p.kind === 'country').length);
    const names = countries.map((r) => r.place.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })));
    expect(countries.find((r) => r.place.name === 'Italy')!.children).toBeGreaterThan(100);
    // Coffee areas are not offered at the top of a wine field (they stay reachable inside their country).
    expect(top.some((r) => r.type === 'place' && r.place.kind === 'coffee')).toBe(false);
    expect(browseTop(cat, 'travel').some((r) => r.type === 'place' && (r.place.kind === 'wine' || r.place.kind === 'coffee'))).toBe(false);
  });

  it('one country: the whole country first, then regions, wine and coffee regions, and every subdivision', () => {
    const italy = browseCountry(cat, 'Italy');
    expect(italy[0]).toMatchObject({ type: 'place', hint: 'All of Italy', place: { id: 'country:ITA' } });
    const ids = italy.flatMap((r) => (r.type === 'place' ? [r.place.id] : []));
    expect(ids).toContain('reg:ITA:Toscana');
    expect(ids.some((id) => id.startsWith('adm:IT-'))).toBe(true);
    const eth = browseCountry(cat, 'Ethiopia').flatMap((r) => (r.type === 'place' ? [r.place.label] : []));
    expect(eth).toEqual(expect.arrayContaining(['Yirgacheffe, Ethiopia', 'Sidama, Ethiopia']));
  });
});

function Harness() {
  const [v, setV] = useState('');
  return (
    <>
      <GeoSelect label="Country" field="travel" value={v} onChange={setV} />
      <output data-testid="value">{v}</output>
    </>
  );
}

describe('picker', () => {
  it('opens on a scrollable list of all countries, mounts only a window of rows, and drills into a country', async () => {
    // jsdom has no layout: give the scroll area a height so the window is computed as on a phone.
    const spy = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
    render(<QueryClientProvider client={new QueryClient()}><Harness /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Choose country' }));
    const list = await screen.findByTestId('geo-results');
    await waitFor(() => expect(within(list).getAllByTestId('geo-option').length).toBeGreaterThan(5));
    const mounted = within(list).getAllByTestId('geo-option').length;
    expect(mounted).toBeLessThan(40); // of 250+ rows at the top level

    // Scroll far down: the window moves (a country late in the alphabet is mounted, the first rows are not).
    list.scrollTop = 56 * 240;
    fireEvent.scroll(list);
    await waitFor(() => expect(within(list).queryByRole('button', { name: /^Zimbabwe/ })).not.toBeNull());
    expect(within(list).getAllByTestId('geo-option').length).toBeLessThan(40);

    list.scrollTop = 0;
    fireEvent.scroll(list);
    const italyOpen = await waitFor(() => {
      const b = within(list).getAllByTestId('geo-browse-open').find((el) => el.getAttribute('data-country') === 'Italy');
      expect(b).toBeTruthy();
      return b!;
    });
    fireEvent.click(italyOpen);
    expect(await screen.findByTestId('geo-browse-back')).toBeTruthy();
    expect(list.scrollTop).toBe(0);
    list.scrollTop = 56 * 12;
    fireEvent.scroll(list);
    fireEvent.click(await within(list).findByRole('button', { name: /^Tuscany/ }));
    await waitFor(() => expect(screen.getByTestId('value').textContent).toBe('Tuscany, Italy'));
    spy.mockRestore();
  });
});
