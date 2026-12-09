// CP15 fix B: remembered provider answers never outlive a failed fresh check.
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ isNative: vi.fn(() => true) }));
vi.mock('@/lib/native', () => native);

import { useSocialProviders } from '@/lib/socialAuth/providers';

const CACHE_KEY = 'afiyeat-auth-providers';

beforeEach(() => {
  localStorage.clear();
  native.isNative.mockReturnValue(true);
});

describe('useSocialProviders', () => {
  it('hides remembered buttons when the fresh check fails, and forgets them', async () => {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ apple: true, google: true }));
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const { result } = renderHook(() => useSocialProviders());
    expect(result.current).toEqual(['apple', 'google']); // remembered, while the check runs
    await waitFor(() => expect(result.current).toEqual([]));
    expect(localStorage.getItem(CACHE_KEY)).toBeNull();
  });

  it('shows what the backend says now', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      String(url).endsWith('/auth/v1/settings')
        ? new Response(JSON.stringify({ external: { apple: true, google: true } }), { status: 200 })
        : new Response(JSON.stringify('v1'), { status: 200 })));
    const { result } = renderHook(() => useSocialProviders());
    await waitFor(() => expect(result.current).toEqual(['apple', 'google']));
  });

  it('iPhone app: Google alone (Apple off) shows nothing', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      String(url).endsWith('/auth/v1/settings')
        ? new Response(JSON.stringify({ external: { apple: false, google: true } }), { status: 200 })
        : new Response(JSON.stringify('v1'), { status: 200 })));
    const { result } = renderHook(() => useSocialProviders());
    await waitFor(() => expect(localStorage.getItem(CACHE_KEY)).not.toBeNull());
    expect(result.current).toEqual([]);
  });
});
