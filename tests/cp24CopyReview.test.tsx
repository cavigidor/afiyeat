import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BulkListActions } from '@/components/lists/BulkListActions';
import { useListSelection } from '@/hooks/useListSelection';
import { CopyAccessLost, CopyReviewChanged, type BulkSource } from '@/lib/copySelectedItems';

const { review, copy } = vi.hoisted(() => ({ review: vi.fn(), copy: vi.fn() }));
vi.mock('@/lib/copySelectedItems', async (original) => ({
  ...await original<typeof import('@/lib/copySelectedItems')>(),
  reviewSelectedItems: review,
  copySelectedItems: copy,
}));
vi.mock('@/hooks/useFollowing', () => ({
  useFollowing: () => ({ data: [{ user_id: 'alex', display_name: 'Alex' }], isSuccess: true }),
}));
vi.mock('@/lib/screenQuery', async (original) => ({
  ...await original<typeof import('@/lib/screenQuery')>(),
  useQuery: () => ({ data: [], isLoading: false }),
}));

const source: BulkSource = { kind: 'restaurants', id: null, name: 'My Restaurants', icon: '🍽️', showNotes: true, showRating: true, showLocation: true };
const original = [{ id: 'restaurant', name: 'Reviewed restaurant', updated_at: '2026-12-15T18:00:00Z' }];

function Harness({ items = original, list = source }: { items?: typeof original; list?: BulkSource }) {
  const selection = useListSelection({ scope: 'restaurants', available: true, active: items, all: items });
  return <>
    <button onClick={selection.start}>Start selection</button>
    <button onClick={selection.selectAll}>Select all here</button>
    <BulkListActions viewer="sam" selection={selection} source={list} recheck={async () => items} />
  </>;
}
function mount() {
  const user = userEvent.setup();
  const client = new QueryClient();
  const show = (items = original, list = source) => <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <QueryClientProvider client={client}><Harness items={items} list={list} /></QueryClientProvider>
  </MemoryRouter>;
  const rendered = render(show());
  return { user, refresh: (items = original, list = source) => rendered.rerender(show(items, list)) };
}

async function openReview(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Start selection' }));
  await user.click(screen.getByRole('button', { name: 'Select all here' }));
  await user.click(screen.getByRole('button', { name: 'Create shared list' }));
  await user.type(screen.getByRole('textbox', { name: 'New list name' }), 'Dinner');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Collaborator' }), 'alex');
  await user.click(screen.getByRole('button', { name: 'Review 1 item' }));
  await screen.findByRole('button', { name: 'Confirm and create' });
}

beforeEach(() => {
  copy.mockReset();
  review.mockReset();
  review.mockResolvedValue({ version: 'frozen-preview', sourceName: 'My Restaurants', icon: '🍽️', destinationName: 'Dinner',
    items: [{ ...original[0], revision: original[0].updated_at, meaning: 'wish', label: 'To Go', target_label: 'To Go', category_map: [] }] });
});

describe('CP24 confirmation snapshot', () => {
  it('does not update the review or submit refreshed items automatically', async () => {
    const { user, refresh } = mount();
    await openReview(user);
    refresh([{ ...original[0], name: 'An unreviewed edit', updated_at: '2026-12-16T18:00:00Z' }]);
    expect(screen.getByText('Reviewed restaurant')).toBeTruthy();
    expect(screen.queryByText('An unreviewed edit')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirm and create' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Review updated selection' }));
    expect(copy).not.toHaveBeenCalled();
  });

  it('rejects a changed source setting before submitting', async () => {
    const { user, refresh } = mount();
    await openReview(user);
    refresh(original, { ...source, showLocation: false });
    expect(screen.getByRole('button', { name: 'Review updated selection' })).toBeTruthy();
    expect(copy).not.toHaveBeenCalled();
  });

  it('removes the review after the server reports revoked access', async () => {
    copy.mockRejectedValueOnce(new CopyAccessLost('A list or collaborator is no longer available.'));
    const { user } = mount();
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Confirm and create' }));
    expect((await screen.findByRole('alert')).textContent).toContain('no longer available');
    expect(screen.queryByText('Reviewed restaurant')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirm and create' })).toBeNull();
  });

  it('uses the same reviewed request after an interrupted response and clears a rejected review', async () => {
    let fail!: (reason: Error) => void;
    copy.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }))
      .mockRejectedValueOnce(new CopyReviewChanged('The selection or list settings changed. Review the items again.'));
    const { user, refresh } = mount();
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Confirm and create' }));
    refresh([{ ...original[0], updated_at: '2026-12-16T18:00:00Z' }]);
    await act(async () => fail(new Error('Connection interrupted')));
    await user.click(await screen.findByRole('button', { name: 'Retry copy' }));
    await waitFor(() => expect(copy).toHaveBeenCalledTimes(2));
    expect(copy.mock.calls[0][0]).toEqual(copy.mock.calls[1][0]);
    expect(copy.mock.calls[0][0]).toMatchObject({ ids: ['restaurant'], version: 'frozen-preview', name: 'Dinner', partner: 'alex' });
    expect(await screen.findByRole('button', { name: 'Review updated selection' })).toBeTruthy();
  });
});
