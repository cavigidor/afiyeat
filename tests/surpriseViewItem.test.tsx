/**
 * CP15: Surprise Me's "View item", page-level, against the demo backend (a PostgREST emulator over
 * fixture data): /my-lists/:id?item=<id> opens that saved item in a preset list and in a classic list,
 * on its own status; /my-list?item=<id> opens a My Restaurants place. Nothing is created or changed.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { createDemoFetch, type DemoDb } from '@/demo/backend';
import { demoFixtures, DEMO_USER } from '@/demo/fixtures';

const BASE = 'https://demo.afiyeat.invalid';
const h = vi.hoisted(() => ({ db: null as unknown as DemoDb, writes: [] as string[] }));

vi.mock('@/integrations/supabase/client', () => {
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    // Any table write is recorded (rpc calls and storage URL signing are reads made with POST).
    if (method !== 'GET' && method !== 'HEAD' && String(input).includes('/rest/v1/') && !String(input).includes('/rpc/')) h.writes.push(`${method} ${String(input).replace(BASE, '')}`);
    return createDemoFetch({ baseUrl: BASE, user: DEMO_USER, db: h.db })(input, init);
  };
  return { supabase: createClient(BASE, 'k', { auth: { persistSession: false }, global: { fetch } }) };
});
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: DEMO_USER.id, email: DEMO_USER.email }, loading: false }) }));
vi.mock('@/components/layout/Navbar', () => ({ Navbar: () => null }));
vi.mock('@/lib/haptics', () => ({ hapticSuccess: vi.fn(), hapticTap: vi.fn(), hapticWarning: vi.fn() }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

const { default: CustomListDetail } = await import('@/pages/CustomListDetail');
const { default: MyList } = await import('@/pages/MyList');

function Where() { const l = useLocation(); return <p data-testid="where">{l.pathname + l.search}</p>; }
function at(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <Routes>
          <Route path="/my-lists/:listId" element={<CustomListDetail />} />
          <Route path="/my-list" element={<MyList />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
type Row = Record<string, unknown>;
const rows = (t: string) => (h.db as unknown as Record<string, Row[]>)[t];
const listNamed = (name: string) => rows('custom_lists').find((l) => l.name === name)!;
const statusOf = (item: Row) => rows('custom_list_statuses').find((s) => s.id === item.status_id)!.name as string;
const snapshot = () => JSON.stringify([rows('custom_list_items'), rows('restaurants')]);

beforeEach(() => {
  h.db = demoFixtures();
  h.writes = [];
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
});

/** The item's own sheet is open, titled with its name, showing its own status as selected. */
async function expectItemSheet(name: string, status: string) {
  const dialog = await screen.findByRole('dialog');
  await waitFor(() => expect(within(dialog).getByText(name)).toBeTruthy());
  const group = within(dialog).getByRole('group', { name: 'Status' });
  const current = within(group).getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true');
  expect(current.map((b) => b.textContent)).toEqual([expect.stringContaining(status)]);
}

describe('View item opens the saved item where it lives', () => {
  it('a preset list (Books): the item\'s sheet, on its own status', async () => {
    const books = listNamed('Books');
    const wish = rows('custom_list_items').find((i) => i.list_id === books.id && statusOf(i) === 'Want to Read')!;
    const before = snapshot();
    at(`/my-lists/${books.id}?item=${wish.id}`);
    await expectItemSheet(wish.name as string, 'Want to Read');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(`/my-lists/${books.id}`)); // the link is used once
    expect(snapshot()).toBe(before);
    expect(h.writes).toEqual([]);
  });

  it('a classic (legacy) list: the item\'s sheet, on its own status', async () => {
    const gifts = listNamed('Gift ideas');
    const todo = rows('custom_list_items').find((i) => i.list_id === gifts.id && statusOf(i) === 'To Do')!;
    const before = snapshot();
    at(`/my-lists/${gifts.id}?item=${todo.id}`);
    await expectItemSheet(todo.name as string, 'To Do');
    expect(snapshot()).toBe(before);
    expect(h.writes).toEqual([]);
  });

  it('My Restaurants: the place\'s details, on the To Go tab', async () => {
    const place = rows('restaurants').find((r) => r.status === 'to_go' && r.user_id === DEMO_USER.id)!;
    const before = snapshot();
    at(`/my-list?item=${place.id}`);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByText(place.name as string)).toBeTruthy());
    expect(within(dialog).getByText('To Go')).toBeTruthy();
    expect(snapshot()).toBe(before);
    expect(h.writes).toEqual([]);
  });

  it('an item that\'s gone: the list opens as usual, nothing is created', async () => {
    const books = listNamed('Books');
    at(`/my-lists/${books.id}?item=00000000-0000-4000-8000-00000000dead`);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(`/my-lists/${books.id}`));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(h.writes).toEqual([]);
  });
});
