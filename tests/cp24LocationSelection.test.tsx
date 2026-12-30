import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { eligibleDocumentLocation, matchesListLocation } from '@/lib/listLocation';
import { fetchListPages } from '@/lib/listPages';
import { useListSelection } from '@/hooks/useListSelection';
import { privateDetailsOff, selectedDocument, selectedDocumentPdf, selectedDocumentText } from '@/lib/selectedListDocument';

describe('CP24 location and selection', () => {
  const location = { address: '10 Main St, Upper East Side, Manhattan, New York, NY 10028, USA' };
  it.each(['Upper East Side', 'Manhattan', 'NYC', 'New York City', 'New York State', 'United States', '10 Main St'])('finds %s', (query) => {
    expect(matchesListLocation(location, query)).toBe(true);
  });
  it('keeps missing and unrelated locations out and uses qualified geographic relationships', () => {
    expect(matchesListLocation({}, '')).toBe(true);
    expect(matchesListLocation({}, 'Manhattan')).toBe(false);
    expect(matchesListLocation({ address: '1 First St, Manhattan Beach, CA 90266' }, 'Manhattan')).toBe(false);
    expect(matchesListLocation({ address: '2 Main St, New York, NY 10028' }, 'Manhattan')).toBe(true);
    expect(matchesListLocation({ address: 'Brooklyn, NY 11204' }, 'Manhattan')).toBe(false);
    expect(matchesListLocation({ address: 'Québec, Canada' }, 'quebec')).toBe(true);
    expect(matchesListLocation({ countryCode: 'JP' }, 'Japan')).toBe(true);
  });

  it.each([
    ['123 Main St, Apt 5, Wicker Park, Chicago IL 60622, USA', 'Wicker Park, Chicago, Illinois, United States', 'Illinois'],
    ['123 Main St, Chicago, Illinois', 'Chicago, Illinois', 'IL'],
    ['10 Rue Exemple, 75001 Paris, France', 'Paris, France', 'Paris'],
    ['Private entrance, Toronto, ON M5V 2T6, Canada', 'Toronto, Ontario, Canada', 'ON'],
    ['Unit 3, Sydney NSW 2000, Australia', 'Sydney, New South Wales, Australia', 'NSW'],
    ['Suite B, Shibuya, Tokyo, Japan', 'Shibuya, Tokyo, Japan', 'Shibuya'],
    ['Private house, Île-de-France, France', 'Île-de-France, France', 'ile-de-france'],
    ['Private entrance, Atlanta, Georgia', 'Atlanta, Georgia', 'GA'],
    ['Portugal', 'Portugal', 'Portugal'],
  ])('exports only the qualified broad labels in %s', (address, expected, query) => {
    expect(eligibleDocumentLocation({ address })).toBe(expected);
    expect(matchesListLocation({ address }, query)).toBe(true);
  });

  it('leaves out unknown labels, provider-derived geography and unqualified abbreviations', () => {
    expect(eligibleDocumentLocation({ address: 'Private home, Our Building, France' })).toBe('France');
    expect(eligibleDocumentLocation({ address: 'Rear unit, Example House' })).toBeNull();
    expect(eligibleDocumentLocation({ address: 'Paris, France', appleFilled: { address: true, pin: true } })).toBeNull();
    expect(eligibleDocumentLocation({ address: '5 Example Avenue', countryCode: 'FR' })).toBeNull();
    expect(matchesListLocation({ address: 'Unit IL, Toronto, ON, Canada' }, 'IL')).toBe(false);
    expect(matchesListLocation({ address: '1 Main, Chicago, IL 60622' }, 'Illinois')).toBe(true);
    const exported = selectedDocumentText(selectedDocument('Places', [
      { id: 'a', name: 'Coffee', user_id: 'me', address: '2 Private House, Unit 5, Chicago, IL, USA' },
      { id: 'b', name: 'Tea', user_id: 'me', address: '17 Apple Lane, Tokyo, Japan', appleFilled: { address: true, pin: true } },
    ], 'me', privateDetailsOff));
    expect(exported).toContain('Chicago, Illinois, United States');
    expect(exported).not.toMatch(/Private House|Unit 5|Apple Lane|Tokyo|Japan/);
  });

  it('selects every matching page, supports exceptions, and clears on scope or access changes', async () => {
    const all = Array.from({ length: 1240 }, (_, i) => ({ id: String(i) }));
    const requests: number[] = [];
    const rows = await fetchListPages(async (start, end) => {
      requests.push(start);
      return { data: all.slice(start, end + 1), error: null };
    });
    expect(rows).toHaveLength(1240);
    expect(requests).toEqual([0, 200, 400, 600, 800, 1000, 1200]);
    const active = rows.filter((row) => Number(row.id) % 2 === 0);
    const { result, rerender } = renderHook(useListSelection, { initialProps: { available: true, scope: 'first', active, all: rows } });
    act(() => result.current.start());
    act(() => result.current.selectAll());
    expect(result.current.selected).toHaveLength(620);
    act(() => result.current.setAllStatuses(true));
    expect(result.current.selected).toHaveLength(0);
    act(() => result.current.selectAll());
    act(() => result.current.toggle('1239'));
    expect(result.current.selected).toHaveLength(1239);
    rerender({ available: true, scope: 'location changed', active: [], all: [] });
    expect(result.current.selected).toEqual([]);
    rerender({ available: false, scope: 'location changed', active, all: rows });
    expect(result.current.enabled).toBe(false);
  });

  it('fails the whole paginated read when a later page fails', async () => {
    await expect(fetchListPages(async (start) => start === 0
      ? { data: Array.from({ length: 200 }, (_, i) => ({ id: String(i) })), error: null }
      : { data: null, error: new Error('page interrupted') })).rejects.toThrow('page interrupted');
  });

  it('uses the same privacy-filtered preview for text and PDF', async () => {
    const rows = [
      { id: 'a', user_id: 'me', name: 'Café', notes: 'private note', rating: 8, address: location.address, images: ['secret photo'] },
      { id: 'b', added_by: 'friend', name: 'Café Two', notes: 'partner note', rating: 9, address: 'partner street' },
      { id: 'c', user_id: 'me', name: 'Café Three', address: 'Apple road', appleFilled: { address: true, pin: true } },
    ];
    const doc = selectedDocument('Lunch', rows, 'me', privateDetailsOff);
    const text = selectedDocumentText(doc);
    expect(text).toContain('3 selected items');
    expect(text).toContain('Manhattan, New York City');
    expect(text).not.toMatch(/Main St|private note|partner|Apple road|secret photo|Rating:/);
    const optedIn = selectedDocumentText(selectedDocument('Lunch', rows, 'me', { notes: true, ratings: true, addresses: true }));
    expect(optedIn).toMatch(/Main St/);
    expect(optedIn).toMatch(/private note/);
    expect(optedIn).not.toMatch(/partner|Apple road|secret photo/);
    const pdf = await selectedDocumentPdf(doc);
    expect(pdf.type).toBe('application/pdf');
    expect(pdf.size).toBeGreaterThan(1000);
  });
});
