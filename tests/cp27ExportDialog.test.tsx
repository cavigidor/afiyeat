/**
 * CP27 "Open in Google Maps" for selected places: counts of Google places, own links and places to check;
 * numbered shortlists; a search link for every unresolved place (never dropped); links are only "Opened",
 * never "Saved"; Apple's place details are never passed to Google. Only lists of places get the action.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ values: {} as Record<string, Record<string, unknown>>, reads: [] as string[], fail: false, fields: [{ key: 'c_google_maps', label: 'Google Maps', type: 'text' }] as unknown[] | null }));
vi.mock('@/lib/itemDetails', async (orig) => ({
  ...(await orig<typeof import('@/lib/itemDetails')>()),
  fetchListValues: async (id: string) => { h.reads.push(id); if (h.fail) throw new Error('offline'); return h.values; },
  fetchListFields: async (id: string) => { h.reads.push(`fields:${id}`); if (h.fail) throw new Error('offline'); return { available: true, fields: h.fields }; },
}));
vi.mock('@/hooks/useFollowing', () => ({ useFollowing: () => ({ data: [], isSuccess: true }) }));

import { GoogleMapsExportDialog } from '@/components/lists/GoogleMapsExportDialog';
import { BulkListActions } from '@/components/lists/BulkListActions';
import type { BulkSource } from '@/lib/copySelectedItems';

const gid = (n: number) => `ChIJTEST${String(n).padStart(4, '0')}abcdefghij_-XYZ`;
const link = (name: string, n: number) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}&query_place_id=${gid(n)}`;
const source: BulkSource = { kind: 'personal', id: 'L1', name: 'Restaurants to try', icon: '🍽️', showNotes: true, showRating: true, showLocation: true };
type Item = { id: string; name: string; address: string | null; apple_place_id?: string | null; appleFilled?: { address: boolean; pin: boolean } };

let client: QueryClient;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  h.values = {}; h.reads = []; h.fail = false; h.fields = [{ key: 'c_google_maps', label: 'Google Maps', type: 'text' }];
});

describe('Open in Google Maps', () => {
  it('splits the selection honestly and links every place', async () => {
    const items: Item[] = [
      ...Array.from({ length: 21 }, (_, i) => ({ id: `g${i}`, name: `Google ${i}`, address: null })),
      { id: 'own', name: 'Kasama', address: null },
      { id: 'typed', name: 'Monteverde', address: '1020 W Madison St' },
      // Picked from Apple Maps: Apple's address is shown in Afiyeat but never sent to Google.
      { id: 'apple', name: 'Aba', address: '302 N Green St', apple_place_id: 'I63802885C8189B2B', appleFilled: { address: true, pin: true } },
    ];
    h.values = Object.fromEntries(items.slice(0, 21).map((it, i) => [it.id, { c_google_maps: link(it.name, i + 1) }]));
    h.values.own = { c_google_maps: 'https://www.google.com/maps/place/Kasama/@41.9,-87.6,17z' };
    wrap(<GoogleMapsExportDialog source={source} items={items} viewer="me" onClose={vi.fn()} />);
    const dialog = await screen.findByTestId('google-export');
    await within(dialog).findByText('Batch 1 of 2 · 20 places');
    const summary = within(within(dialog).getByRole('list', { name: 'Summary' }));
    expect(summary.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['21Google places', '1Google link', '2to check']);

    const hrefs = within(dialog).getAllByTestId('google-export-link').map((a) => a.getAttribute('href')!);
    expect(hrefs).toHaveLength(2 + 1 + 2);
    expect(hrefs.slice(0, 2).every((u) => u.includes('map_action=shortlist'))).toBe(true);
    expect(hrefs[2]).toBe('https://www.google.com/maps/place/Kasama/@41.9,-87.6,17z');
    expect(new URL(hrefs[3]).searchParams.get('query')).toBe('Monteverde, 1020 W Madison St');
    expect(new URL(hrefs[4]).searchParams.get('query')).toBe('Aba');
    expect(hrefs.join(' ')).not.toContain('Green St');
    // Real links that leave the app safely.
    for (const a of within(dialog).getAllByTestId('google-export-link')) {
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toContain('noopener');
    }

    // Opening shows "Opened" - never "Saved".
    fireEvent.click(within(dialog).getAllByTestId('google-export-link')[0]);
    expect(within(dialog).getByText('1 opened')).toBeTruthy();
    expect(dialog.textContent).toContain('Opened');
    expect(dialog.textContent).not.toMatch(/\bsaved to Google|Saved\b/);
  });

  it('a list\'s links can\'t be read: every place opens as a search, and the person is told', async () => {
    h.fail = true;
    wrap(<GoogleMapsExportDialog source={source} items={[{ id: 'a', name: 'Aba', address: null }]} viewer="me" onClose={vi.fn()} />);
    expect(await screen.findByText(/every place opens as a search/)).toBeTruthy();
    expect(screen.getAllByTestId('google-export-link')).toHaveLength(1);
  });

  it('shared lists and My Restaurants have no kept links: no details are read, places open as searches', async () => {
    wrap(<GoogleMapsExportDialog source={{ ...source, kind: 'shared', id: 'S1' }} items={[{ id: 'a', name: 'Aba', address: null }]} viewer="me" onClose={vi.fn()} />);
    await screen.findByText('Check these in Google Maps');
    expect(h.reads).toEqual([]);
  });
});

describe('CP27 correction: hidden details and provenance', () => {
  const items: Item[] = [{ id: 'a', name: 'Aba', address: null }];
  it('a hidden "Google Maps" detail is neither shown nor exported; its values aren\'t even read', async () => {
    h.fields = [{ key: 'c_google_maps', label: 'Google Maps', type: 'text', hidden: true }];
    h.values = { a: { c_google_maps: link('Aba', 1) } };
    wrap(<GoogleMapsExportDialog source={source} items={items} viewer="me" onClose={vi.fn()} />);
    await screen.findByText('Check these in Google Maps');
    const hrefs = screen.getAllByTestId('google-export-link').map((x) => x.getAttribute('href')!);
    expect(hrefs.join(' ')).not.toContain('query_place_id');
    expect(h.reads).toEqual(['fields:L1']);
  });

  it('no "Google Maps" detail on the list: searches only', async () => {
    h.fields = null;
    h.values = { a: { c_google_maps: link('Aba', 1) } };
    wrap(<GoogleMapsExportDialog source={source} items={items} viewer="me" onClose={vi.fn()} />);
    await screen.findByText('Check these in Google Maps');
    expect(h.reads).toEqual(['fields:L1']);
  });

  it('a place linked to Apple Maps is searched by name only, even with a stored address (provenance unknown)', async () => {
    wrap(<GoogleMapsExportDialog source={source} viewer="me" onClose={vi.fn()} items={[
      { id: 'legacy', name: 'Sushi Komorebi', address: '120 W Kinzie St', apple_place_id: 'I0123456789ABCDEF' },
      { id: 'typed', name: 'The Larder', address: '901 N State St' },
    ]} />);
    await screen.findByText('Check these in Google Maps');
    const queries = screen.getAllByTestId('google-export-link').map((x) => new URL(x.getAttribute('href')!).searchParams.get('query'));
    expect(queries).toEqual(['Sushi Komorebi', 'The Larder, 901 N State St']);
    expect(screen.getByText(/Apple’s details aren’t shared with Google/)).toBeTruthy();
    // Nothing but name and typed address: no coordinates or Apple IDs in any link.
    expect(screen.getAllByTestId('google-export-link').map((x) => x.getAttribute('href')).join(' ')).not.toMatch(/I0123456789ABCDEF|41\.|-87\./);
  });
});

describe('the selection bar', () => {
  const selection = (items: Item[]) => ({
    enabled: true, allStatuses: false, visible: items, selected: items, ids: new Set(items.map((i) => i.id)),
    start: vi.fn(), stop: vi.fn(), startWithAll: vi.fn(), setAllStatuses: vi.fn(), selectAll: vi.fn(), deselectAll: vi.fn(), toggle: vi.fn(),
  });
  const items: Item[] = [{ id: 'a', name: 'Aba', address: null }];

  it('lists of places get "Open in Google Maps"', async () => {
    wrap(<BulkListActions selection={selection(items) as never} source={source} viewer="me" recheck={async () => items as never} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open in Google Maps' }));
    expect(await screen.findByTestId('google-export')).toBeTruthy();
  });

  it('lists of things (wines, books) don\'t', () => {
    wrap(<BulkListActions selection={selection(items) as never} source={{ ...source, icon: '🍷', showLocation: false }} viewer="me" recheck={async () => items as never} />);
    expect(screen.queryByRole('button', { name: 'Open in Google Maps' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Share' })).toBeTruthy();
  });
});
