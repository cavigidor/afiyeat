/**
 * CP15 Apple Maps presentation audit: text-only search results show names (no Apple address or category
 * detached from a map) and say they come from Apple Maps; pickers keep the address (to tell branches apart)
 * with the same attribution. See docs/release/cp15/APPLE_MAPS_RETENTION_PLAN.md (surface audit).
 */
import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/usePlaceAutocomplete', () => ({
  usePlaceAutocomplete: () => ({
    setSearchQuery: () => {},
    searching: false,
    noResults: false,
    searchResults: [{ id: 'A1', name: 'Bean There', address: '1 Apple St, Chicago', category: 'Cafe', latitude: 41.9, longitude: -87.6 }],
  }),
}));

import { PlaceResults } from '@/components/search/PlaceResults';
import { PlaceResultsDropdown } from '@/components/shared/PlaceResultsDropdown';

describe('Apple Maps presentation', () => {
  it('Search: names only, with attribution - no Apple address or category without a map', () => {
    render(<PlaceResults query="bean" onSave={() => {}} />);
    expect(screen.getByText('Bean There')).toBeTruthy();
    expect(screen.queryByText(/1 Apple St/)).toBeNull();
    expect(screen.queryByText(/Cafe/)).toBeNull();
    expect(screen.getByTestId('apple-maps-attribution').textContent).toBe('Results from Apple Maps');
  });

  it('pickers: the address helps choose the right branch, and is attributed', () => {
    render(<PlaceResultsDropdown results={[{ id: 'A1', name: 'Bean There', address: '1 Apple St' } as never]} onSelect={() => {}} onClose={() => {}} />);
    expect(screen.getByText('1 Apple St')).toBeTruthy();
    expect(screen.getByTestId('apple-maps-attribution')).toBeTruthy();
  });

  it('Surprise Me never shows a saved address (often copied from Apple) away from its map', () => {
    const src = readFileSync('src/lib/surprise.ts', 'utf8');
    expect(src).not.toMatch(/info:[^\n]*address/);
  });
});
