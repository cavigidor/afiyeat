/**
 * Release 1.1 correction: the achievement celebration's Nice! button dismisses the notification - on its
 * own, when several tiers were earned at once, while an editor sheet is open, and however many dismiss
 * paths fire together. Dismissing never closes or disturbs an open sheet.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AchievementData, ItemRow } from '@/lib/achievements/compute';

const h = vi.hoisted(() => ({ data: null as unknown, fetches: 0 }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' }, loading: false }) }));
vi.mock('@/lib/haptics', () => ({ hapticSuccess: vi.fn(), hapticTap: vi.fn() }));
vi.mock('@/lib/achievements/data', () => ({
  fetchAchievementData: async () => {
    h.fetches += 1;
    return h.data as AchievementData;
  },
}));

import { AchievementWatcher } from '@/components/achievements/AchievementWatcher';
import { CELEBRATION_AUTO_DISMISS_MS, UnlockCelebration } from '@/components/achievements/UnlockCelebration';
import { BADGES } from '@/lib/achievements/definitions';
import { achievementsKey } from '@/hooks/useAchievements';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';

let seq = 0;
const LISTS = [{ id: 'movies', icon: '🎬' }, { id: 'books', icon: '📚' }];
const statuses = [
  { id: 'movies-done', list_id: 'movies', name: 'Watched' }, { id: 'movies-want', list_id: 'movies', name: 'Want to Watch' },
  { id: 'books-done', list_id: 'books', name: 'Read' }, { id: 'books-want', list_id: 'books', name: 'Want to Read' },
];
const item = (list: string): ItemRow => ({ id: `i${++seq}`, list_id: list, name: `${list} ${seq}`, address: null, latitude: null, longitude: null, apple_place_id: null, status_id: `${list}-done` });
const many = (list: string, k: number) => Array.from({ length: k }, () => item(list));
const data = (items: ItemRow[]): AchievementData => ({ restaurants: [], lists: LISTS, statuses, items, values: {} });

function Harness({ client, withSheet = false, onSheetChange = () => undefined }: { client: QueryClient; withSheet?: boolean; onSheetChange?: (o: boolean) => void }) {
  const [open, setOpen] = useState(withSheet);
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Sheet open={open} onOpenChange={(o) => { onSheetChange(o); setOpen(o); }}>
          <SheetContent side="bottom">
            <SheetTitle>Edit item</SheetTitle>
            <input aria-label="Item name" defaultValue="typing in progress" />
          </SheetContent>
        </Sheet>
        <AchievementWatcher />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

async function earn(client: QueryClient, items: ItemRow[]) {
  await waitFor(() => expect(h.fetches).toBeGreaterThan(0));
  h.data = data(items);
  await act(async () => { await client.invalidateQueries({ queryKey: achievementsKey('me') }); });
}

beforeEach(() => {
  seq = 0;
  h.fetches = 0;
  h.data = data(many('books', 4));
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe('Nice! dismisses the achievement celebration', () => {
  it('closes a single celebration, and it does not come back on the next refresh', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<Harness client={client} />);
    await earn(client, many('books', 5));
    const dialog = await screen.findByRole('dialog', { name: 'Bookworm Bronze unlocked' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Nice!' }));
    expect(screen.queryByRole('dialog', { name: /unlocked/ })).toBeNull();
    await act(async () => { await client.invalidateQueries({ queryKey: achievementsKey('me') }); });
    expect(screen.queryByRole('dialog', { name: /unlocked/ })).toBeNull();
  });

  it('tiers earned together show as one celebration, and one Nice! dismisses all of them', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<Harness client={client} />);
    await earn(client, [...many('books', 4), ...many('movies', 150)]);
    const dialogs = await screen.findAllByRole('dialog', { name: /unlocked/ });
    expect(dialogs).toHaveLength(1);
    expect(within(dialogs[0]).getByTestId('celebration-more').textContent).toMatch(/and \d+ more/);
    fireEvent.click(within(dialogs[0]).getByRole('button', { name: 'Nice!' }));
    expect(screen.queryByRole('dialog', { name: /unlocked/ })).toBeNull();
    // Nothing queued behind it pops up afterwards.
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(screen.queryByRole('dialog', { name: /unlocked/ })).toBeNull();
  });

  it('works while an editor sheet is open, and leaves the sheet (and its typing) open', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onSheetChange = vi.fn();
    render(<Harness client={client} withSheet onSheetChange={onSheetChange} />);
    await earn(client, many('books', 5));
    const dialog = await screen.findByRole('dialog', { name: 'Bookworm Bronze unlocked' });
    // The celebration lives on <body>, outside the sheet, and takes pointer events itself.
    expect(dialog.parentElement).toBe(document.body);
    expect(dialog.style.pointerEvents).toBe('auto');
    const nice = within(dialog).getByRole('button', { name: 'Nice!' });
    fireEvent.pointerDown(nice);
    fireEvent.mouseDown(nice);
    fireEvent.click(nice);
    expect(screen.queryByRole('dialog', { name: /unlocked/ })).toBeNull();
    expect(onSheetChange).not.toHaveBeenCalled();
    expect((screen.getByLabelText('Item name') as HTMLInputElement).value).toBe('typing in progress');
  });

  it('Escape closes the celebration only, not the sheet behind it', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onSheetChange = vi.fn();
    render(<Harness client={client} withSheet onSheetChange={onSheetChange} />);
    await earn(client, many('books', 5));
    await screen.findByRole('dialog', { name: 'Bookworm Bronze unlocked' });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /unlocked/ })).toBeNull();
    expect(onSheetChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Edit item' })).toBeTruthy();
  });

  it('a later unlock after dismissing is still celebrated', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<Harness client={client} />);
    await earn(client, many('books', 5));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Bookworm Bronze unlocked' })).getByRole('button', { name: 'Nice!' }));
    await earn(client, many('books', 15)); // Bookworm Silver and Explorer Bronze, together
    const next = await screen.findByRole('dialog', { name: /unlocked/ });
    expect(next.textContent).toMatch(/Bookworm/);
    expect(next.textContent).toMatch(/Silver/);
    fireEvent.click(within(next).getByRole('button', { name: 'Nice!' }));
    expect(screen.queryByRole('dialog', { name: /unlocked/ })).toBeNull();
  });
});

describe('the celebration closes exactly once', () => {
  it('Nice!, the backdrop, Escape and the timer together call dismiss once', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<UnlockCelebration badge={BADGES[0]} tier={1} onDismiss={onDismiss} />);
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Nice!' }));
    fireEvent.click(dialog);
    fireEvent.keyDown(window, { key: 'Escape' });
    act(() => { vi.advanceTimersByTime(CELEBRATION_AUTO_DISMISS_MS + 10); });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('dismisses itself after the timeout when left alone', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<UnlockCelebration badge={BADGES[0]} tier={1} onDismiss={onDismiss} />);
    act(() => { vi.advanceTimersByTime(CELEBRATION_AUTO_DISMISS_MS - 10); });
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(20); });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('a tap on the card itself does not dismiss', () => {
    const onDismiss = vi.fn();
    render(<UnlockCelebration badge={BADGES[0]} tier={1} onDismiss={onDismiss} />);
    fireEvent.click(screen.getByText('New badge tier'));
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
