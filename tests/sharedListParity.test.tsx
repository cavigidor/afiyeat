/**
 * CP15.1: shared lists on the Lists V2 screen, page-level, against the demo backend (a PostgREST emulator
 * over fixture data shaped like shared_lists_v2.sql applied). Covers loading an existing list, status tabs
 * with counts, categories with No category, the item sheet (added by, visit date, comments), moving between
 * statuses without losing the visit date, quick add, edits that keep hidden values, Customize without
 * public visibility, and the older-backend fallback.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { createDemoFetch, type DemoDb } from '@/demo/backend';
import { demoFixtures, DEMO_USER } from '@/demo/fixtures';

const BASE = 'https://demo.afiyeat.invalid';
const h = vi.hoisted(() => ({
  db: null as unknown as DemoDb,
  writes: [] as { method: string; url: string; body: unknown }[],
  /** CP20.1: reads of this table fail (as when access can't be re-verified). */
  fail: null as string | null,
  client: null as unknown as import('@tanstack/react-query').QueryClient,
}));

vi.mock('@/integrations/supabase/client', () => {
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const url = String(input).replace(BASE, '');
    if (h.fail && method === 'GET' && url.startsWith(`/rest/v1/${h.fail}?`)) {
      return new Response(JSON.stringify({ code: '500', message: 'unavailable' }), { status: 500, headers: { 'content-type': 'application/json' } });
    }
    if (method !== 'GET' && method !== 'HEAD' && url.includes('/rest/v1/') && !url.includes('/rpc/')) {
      h.writes.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null });
    }
    return createDemoFetch({ baseUrl: BASE, user: DEMO_USER, db: h.db })(input, init);
  };
  return { supabase: createClient(BASE, 'k', { auth: { persistSession: false }, global: { fetch } }) };
});
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: DEMO_USER.id, email: DEMO_USER.email }, loading: false }) }));
vi.mock('@/components/layout/Navbar', () => ({ Navbar: () => null }));
vi.mock('@/lib/haptics', () => ({ hapticSuccess: vi.fn(), hapticTap: vi.fn(), hapticWarning: vi.fn() }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() }) }));
vi.mock('@/hooks/usePlaceAutocomplete', async () => {
  const { useState } = await import('react');
  return { usePlaceAutocomplete: () => {
    // Typing goes into the query; nothing is found (so it's added "without a place").
    const [q, setQ] = useState('');
    return {
      searchQuery: q, setSearchQuery: setQ, searchResults: [], searching: false,
      setShowResults: () => {}, noResults: false, dropdownVisible: false, selectPlace: () => {}, resetSearch: () => setQ(''),
    };
  } };
});

const { default: SharedListDetailPage } = await import('@/pages/SharedListDetail');

type Row = Record<string, unknown>;
const rows = (t: string) => ((h.db as unknown as Record<string, Row[]>)[t] ??= []);
const list = () => rows('shared_lists')[0];
const item = (name: string) => rows('shared_list_items').find((i) => i.name === name)!;
const statusNamed = (name: string) => rows('shared_list_statuses').find((s) => s.name === name)!;

function open(path = `/my-lists/shared/${list().id}`) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  h.client = client;
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path="/my-lists/shared/:listId" element={<SharedListDetailPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const tab = (label: RegExp) => screen.findByRole('tab', { name: label }).catch(() => screen.findByRole('button', { name: label }));
const sheet = async () => (await screen.findAllByRole('dialog')).at(-1)!;

beforeEach(() => {
  h.db = demoFixtures();
  h.writes = [];
  h.fail = null;
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
});

describe('an existing shared list on the Lists V2 screen', () => {
  it('loads with its partner, status tabs with counts, and categories', async () => {
    open();
    expect(await screen.findByRole('heading', { name: 'Date nights' })).toBeTruthy();
    expect(screen.getByText('With Alex')).toBeTruthy();
    expect(screen.getByLabelText('Only the two of you can see this list')).toBeTruthy();
    expect((await tab(/To Go/)).textContent).toContain('2');
    expect((await tab(/Been There/)).textContent).toContain('1');
    await screen.findByText('Rooftop at The Vista');
    expect(screen.getByText('Little Goat Diner')).toBeTruthy();
    expect(screen.queryByText('Pasta Nonna')).toBeNull(); // on Been There
    fireEvent.click(screen.getAllByRole('button', { name: /Drinks/ }).find((b) => b.hasAttribute('aria-pressed'))!);
    await waitFor(() => expect(screen.queryByText('Little Goat Diner')).toBeNull());
    expect(screen.getByText('Rooftop at The Vista')).toBeTruthy();
    expect(h.writes).toEqual([]);
  });

  it('offers "No category" once a category exists and an item has none, and filters by it', async () => {
    rows('shared_list_items').push({ ...item('Little Goat Diner'), id: 'loose', name: 'Taco stand', type_ids: [] });
    open();
    await screen.findByText('Taco stand');
    fireEvent.click(screen.getByRole('button', { name: 'No category' }));
    await waitFor(() => expect(screen.queryByText('Rooftop at The Vista')).toBeNull());
    expect(screen.getByText('Taco stand')).toBeTruthy();
  });

  it('a change made by the other member shows for this member', async () => {
    rows('shared_list_items').push({ ...item('Rooftop at The Vista'), id: 'from-alex', name: 'Alex’s pick', added_by: 'demo-friend' });
    open();
    expect(await screen.findByText('Alex’s pick')).toBeTruthy();
  });
});

describe('the item sheet', () => {
  it('shows who added it and the comments; a done item shows its visit date', async () => {
    rows('shared_list_item_comments').push({ id: 'c1', item_id: item('Pasta Nonna').id, list_id: list().id, user_id: rows('shared_lists')[0].user_b, comment: 'Best carbonara', created_at: new Date().toISOString() });
    open(`/my-lists/shared/${list().id}?item=${item('Pasta Nonna').id}`);
    const d = await sheet();
    await within(d).findByText('Best carbonara');
    expect(within(d).getByTestId('shared-item-meta').textContent).toMatch(/Added by You/);
    expect(within(d).getByTestId('shared-item-meta').textContent).toMatch(/Visited/);
  });

  it('moving between statuses writes the status row and the legacy value, and never erases the visit date', async () => {
    const pasta = item('Pasta Nonna');
    const visited = pasta.visited_at;
    open(`/my-lists/shared/${list().id}?item=${pasta.id}`);
    const d = await sheet();
    fireEvent.click(await within(d).findByRole('button', { name: /To Go/ }));
    await waitFor(() => expect(h.writes.length).toBe(1));
    expect(h.writes[0].body).toEqual({ status_id: statusNamed('To Go').id, status: 'to_go' });
    expect(item('Pasta Nonna').visited_at).toBe(visited);
  });

  it('marking an item done delegates visit dating to the database', async () => {
    open(`/my-lists/shared/${list().id}?item=${item('Little Goat Diner').id}`);
    const d = await sheet();
    fireEvent.click(await within(d).findByRole('button', { name: /Been There/ }));
    await waitFor(() => expect(h.writes.length).toBe(1));
    expect(h.writes[0].body).toMatchObject({ status_id: statusNamed('Been There').id, status: 'went_to' });
    await waitFor(() => expect(within(d).getByRole('button', { name: /Been There/ }).hasAttribute('data-motion-confirmed')).toBe(true));
    expect(d.isConnected).toBe(true);
  });
});

describe('adding and editing', () => {
  it('quick add saves into the status being looked at, as this member', async () => {
    open();
    await screen.findByText('Rooftop at The Vista');
    fireEvent.click(screen.getByText(/Search a/));
    const d = await sheet();
    const input = within(d).getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Girl & the Goat' } });
    fireEvent.click(await within(d).findByRole('button', { name: /without a place/ }));
    await waitFor(() => expect(rows('shared_list_items').some((i) => i.name === 'Girl & the Goat')).toBe(true));
    const added = item('Girl & the Goat');
    expect(added).toMatchObject({ added_by: DEMO_USER.id, status_id: statusNamed('To Go').id, status: 'to_go', list_id: list().id });
  });

  it('edits only what the list shows: a hidden field keeps its value', async () => {
    Object.assign(list(), { show_notes: false });
    open(`/my-lists/shared/${list().id}?item=${item('Rooftop at The Vista').id}`);
    const d = await sheet();
    fireEvent.click(await within(d).findByRole('button', { name: /Edit/ }));
    const editor = await screen.findByTestId('compact-editor');
    expect(within(editor).queryByTestId('row-notes')).toBeNull();
    fireEvent.change(within(editor).getByLabelText('Name'), { target: { value: 'Rooftop at The Vista Hotel' } });
    fireEvent.click(within(editor).getByTestId('editor-save'));
    await waitFor(() => expect(item('Rooftop at The Vista Hotel')).toBeTruthy());
    const write = h.writes.find((w) => w.method === 'PATCH')!.body as Row;
    expect('notes' in write).toBe(false);
    expect('added_by' in write).toBe(false);
    expect('status' in write).toBe(false); // unchanged status isn't rewritten
    expect(item('Rooftop at The Vista Hotel').notes).toBe('Sunset!');
  });
});

describe('Customize', () => {
  it('is the same sheet as personal lists, without public visibility or All settings', async () => {
    open();
    await screen.findByText('Rooftop at The Vista');
    const u = userEvent.setup();
    await u.click(screen.getByRole('button', { name: 'List options' }));
    await u.click(await screen.findByRole('menuitem', { name: /Customize list/ }));
    const d = await sheet();
    expect(within(d).getByText('Just the two of you')).toBeTruthy();
    expect(within(d).queryByText('All settings')).toBeNull();
    expect(within(d).queryByText(/Everyone|Anonymous|Followers/)).toBeNull();
    expect(within(d).getByText('Statuses')).toBeTruthy();
    expect(within(d).getByText('Fields')).toBeTruthy();
  });
});

describe('an older backend (shared_lists_v2.sql not applied)', () => {
  beforeEach(() => {
    // Only the legacy columns exist; the V2 tables answer as missing (empty).
    delete (h.db as unknown as Record<string, unknown>).shared_list_statuses;
    delete (h.db as unknown as Record<string, unknown>).shared_list_types;
  });

  it('still shows To Go / Been There from the legacy status, and moving writes only the legacy column', async () => {
    open(`/my-lists/shared/${list().id}?item=${item('Little Goat Diner').id}`);
    const d = await sheet();
    fireEvent.click(await within(d).findByRole('button', { name: /Been There/ }));
    await waitFor(() => expect(h.writes.length).toBe(1));
    expect(h.writes[0].body).toMatchObject({ status: 'went_to' });
    expect(h.writes[0].body).not.toHaveProperty('status_id');
  });

  it('Customize offers only the name and says why', async () => {
    open();
    await screen.findByText('Rooftop at The Vista');
    const u = userEvent.setup();
    await u.click(screen.getByRole('button', { name: 'List options' }));
    await u.click(await screen.findByRole('menuitem', { name: /Customize list/ }));
    const d = await sheet();
    expect(within(d).getByText(/need an update on Afiyeat’s side/)).toBeTruthy();
    expect(within(d).queryByText('Statuses')).toBeNull();
  });
});

describe('not a member', () => {
  it('a list that isn’t returned shows as unavailable, never someone else’s items', async () => {
    const id = list().id;
    h.db = { ...h.db, shared_lists: [] } as DemoDb;
    open(`/my-lists/shared/${id}`);
    expect(await screen.findByText(/isn’t available/)).toBeTruthy();
    expect(screen.queryByText('Rooftop at The Vista')).toBeNull();
  });
});

describe('CP20.1: when access can\'t be re-verified, nothing cached stays on screen', () => {
  it('items refresh fails with the item sheet open: the sheet closes and no cached item is shown anywhere', async () => {
    open(`/my-lists/shared/${list().id}?item=${item('Pasta Nonna').id}`);
    const d = await sheet();
    expect(within(d).getAllByText('Pasta Nonna').length).toBeGreaterThan(0);
    h.fail = 'shared_list_items';
    await h.client.refetchQueries();
    expect(await screen.findByText('Couldn’t load the items')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Pasta Nonna')).toBeNull());
    expect(screen.queryByText('Rooftop at The Vista')).toBeNull();
    expect((await tab(/To Go/)).textContent).not.toMatch(/\d/); // no cached counts
  });

  it('the list itself can\'t be re-read: the whole screen, its sheets and editors give way to the failure', async () => {
    open(`/my-lists/shared/${list().id}?item=${item('Pasta Nonna').id}`);
    await sheet();
    h.fail = 'shared_lists';
    await h.client.refetchQueries();
    expect(await screen.findByText('Couldn’t load this list')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Date nights' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('Pasta Nonna')).toBeNull();
  });

  it('revokes a live editor and never reopens it while retaining only typed text for a fresh manual edit', async () => {
    const original = rows('shared_lists');
    open(`/my-lists/shared/${list().id}?item=${item('Rooftop at The Vista').id}`);
    fireEvent.click(await within(await sheet()).findByRole('button', { name: /Edit/ }));
    const editor = await screen.findByTestId('compact-editor');
    fireEvent.change(within(editor).getByLabelText('Name'), { target: { value: 'Typed draft' } });
    (h.db as unknown as Record<string, Row[]>).shared_lists = [];
    await h.client.refetchQueries();
    await screen.findByText(/This shared list isn’t available/);
    expect(screen.queryByDisplayValue('Typed draft')).toBeNull();
    expect(screen.queryByTestId('compact-editor')).toBeNull();
    (h.db as unknown as Record<string, Row[]>).shared_lists = original;
    await h.client.refetchQueries();
    const row = await screen.findByText('Rooftop at The Vista');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(row);
    fireEvent.click(await within(await sheet()).findByRole('button', { name: /Edit/ }));
    expect(await screen.findByDisplayValue('Typed draft')).toBeTruthy();
  });

  it('membership withdrawn: after the next check the list is unavailable, with nothing from before', async () => {
    open();
    expect(await screen.findByText('Rooftop at The Vista')).toBeTruthy();
    (h.db as unknown as Record<string, Row[]>).shared_lists = [];
    await h.client.refetchQueries();
    expect(await screen.findByText(/This shared list isn’t available/)).toBeTruthy();
    expect(screen.queryByText('Rooftop at The Vista')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Date nights' })).toBeNull();
  });
});
