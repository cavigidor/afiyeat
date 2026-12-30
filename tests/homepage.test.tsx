/**
 * CP19 public homepage: content and order, every navigation action, the 14 presets from the shared
 * definitions, Afiyeat Picks only from real guest-approved collections (omitted when empty or unavailable),
 * launch redirects, and the static metadata.
 */
import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ALL_PRESETS, presetsForHomepage } from '@/lib/listPresets';

const h = vi.hoisted(() => ({
  auth: { user: null as { id: string } | null, loading: false },
  native: false,
  rpc: vi.fn(),
  from: vi.fn(),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => h.auth }));
vi.mock('@/lib/native', async (orig) => ({ ...(await orig<typeof import('@/lib/native')>()), isNative: () => h.native }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: h.rpc, from: h.from } }));

import Index from '@/pages/Index';

const ok = (data: unknown) => Promise.resolve({ data, error: null });
const PICKS = [
  { list_id: 'c1', title: 'Chicago - Coffee', description: null, preset_key: 'coffee_shops', city: 'Chicago', cover: 'sunrise', item_count: 2 },
  { list_id: 'c2', title: 'Rainy-day Movies', description: null, preset_key: 'movies', city: null, cover: 'sunrise', item_count: 5 },
  { list_id: 'c3', title: 'Weekend Wines', description: null, preset_key: 'wines', city: null, cover: 'sunrise', item_count: 4 },
];

function Where() { const l = useLocation(); return <div data-testid="where">{l.pathname}{l.search}</div>; }
function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <HelmetProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="*" element={<div />} />
          </Routes>
          <Where />
        </MemoryRouter>
      </QueryClientProvider>
    </HelmetProvider>,
  );
}
const where = () => screen.getByTestId('where').textContent;

beforeEach(() => {
  h.auth = { user: null, loading: false };
  h.native = false;
  h.rpc.mockReset();
  h.from.mockReset();
  h.from.mockImplementation(() => { throw new Error('the homepage must not read tables'); });
  h.rpc.mockImplementation(() => ok([]));
});

describe('CP19 homepage', () => {
  it('has exactly the approved content, in order, and none of the old marketing', async () => {
    const { container } = open();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Make more out of your everyday life.');
    expect(screen.getByText('Discover new favorites. Keep track of what you love.')).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 2 }).map((x) => x.textContent)).toEqual(['Explore your interests']);
    const text = container.textContent ?? '';
    for (const gone of ['food journey', 'Join Afiyeat', 'I already have an account', 'Browse lists', 'Food is better with friends',
      'Start your food map', 'Corner noodle bar', 'Nebbiolo', 'Passport', 'App Store']) {
      expect(text, gone).not.toContain(gone);
    }
    expect(container.innerHTML).not.toMatch(/gradient/);
    // One sign-up action only.
    expect(screen.getAllByText(/Create an account/)).toHaveLength(1);
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('guest_collections', { p_preset: null, p_limit: 3, p_offset: 0 }));
  });

  it.each([
    ['Sign in', '/auth'],
    ['Start exploring', '/picks'],
    ['Create an account', '/auth?mode=signup'],
    ['Terms', '/terms'],
    ['Privacy', '/privacy'],
    ['Support', '/support'],
  ])('%s goes to %s', (name, path) => {
    open();
    fireEvent.click(screen.getByRole('link', { name }));
    expect(where()).toBe(path);
  });

  it('shows all 14 presets from the shared definitions, each opening its Picks filter', () => {
    open();
    const list = screen.getByRole('heading', { name: 'Explore your interests' }).nextElementSibling as HTMLElement;
    const links = within(list).getAllByRole('link');
    expect(ALL_PRESETS).toHaveLength(14);
    // Every shared preset, in the homepage order (interests first, tastings last; 29 Dec 2026).
    expect(links.map((a) => a.textContent)).toEqual(presetsForHomepage().map((p) => `${p.icon}${p.label}`));
    expect(links.map((a) => a.getAttribute('href'))).toEqual(presetsForHomepage().map((p) => `/picks?preset=${p.key}`));
    expect(presetsForHomepage()).toHaveLength(ALL_PRESETS.length);
    fireEvent.click(within(list).getByRole('link', { name: /Things to Do/ }));
    expect(where()).toBe('/picks?preset=things_to_do');
    expect(readFileSync('src/pages/Index.tsx', 'utf8')).not.toMatch(/'restaurants'|'coffee_shops'|🍷/);
  });

  it('Afiyeat Picks shows up to three real collections from the guest reader', async () => {
    h.rpc.mockImplementation((fn: string) => (fn === 'guest_collections' ? ok([...PICKS, { ...PICKS[0], list_id: 'c4', title: 'Fourth' }]) : ok(null)));
    open();
    const section = await screen.findByTestId('home-picks');
    expect(within(section).getByRole('heading', { name: 'Afiyeat Picks' })).toBeTruthy();
    expect(within(section).getAllByRole('link', { name: /collection$/ }).map((a) => a.getAttribute('href'))).toEqual(['/picks/c1', '/picks/c2', '/picks/c3']);
    expect(within(section).queryByText('Fourth')).toBeNull();
    fireEvent.click(within(section).getByRole('link', { name: /See all/ }));
    expect(where()).toBe('/picks');
  });

  it('omits Afiyeat Picks when there are no collections, the reader is missing, or it fails', async () => {
    for (const reply of [
      () => ok([]),
      () => Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.guest_collections' } }),
      () => Promise.resolve({ data: null, error: { code: '500', message: 'boom' } }),
    ]) {
      h.rpc.mockReset();
      h.rpc.mockImplementation(reply);
      const r = open();
      await waitFor(() => expect(h.rpc).toHaveBeenCalled());
      await new Promise((res) => setTimeout(res, 20));
      expect(screen.queryByTestId('home-picks')).toBeNull();
      expect(screen.queryByText('Afiyeat Picks')).toBeNull();
      r.unmount();
    }
  });

  it('signed-in visitors open Explore; the native app opens Picks or Explore and never shows this page', () => {
    h.auth = { user: { id: 'me' }, loading: false };
    let r = open();
    expect(where()).toBe('/explore');
    r.unmount();
    h.native = true;
    r = open();
    expect(where()).toBe('/explore');
    r.unmount();
    h.auth = { user: null, loading: false };
    r = open();
    expect(where()).toBe('/picks');
    r.unmount();
    h.auth = { user: null, loading: true };
    r = open();
    expect(where()).toBe('/');
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('static metadata describes a lifestyle app, not only restaurants', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toMatch(/<title>Afiyeat — Make more out of your everyday life<\/title>/);
    expect(html).not.toMatch(/Restaurant Tracker|restaurant tracker|Recipe Sharing App/);
    expect(html).toMatch(/og:description" content="Discover new favorites/);
    expect(readFileSync('src/pages/Index.tsx', 'utf8')).toMatch(/title="Afiyeat — Make more out of your everyday life"/);
  });
});
