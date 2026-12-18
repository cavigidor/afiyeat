// Shared-list photos are stored with a 60-second cache lifetime so Supabase's CDN cannot keep serving
// an expired 60-second signed URL for the default hour; other buckets keep the platform default.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from './fakeSupabase';

const fake = vi.hoisted(() => ({ current: null as unknown as FakeSupabase }));
vi.mock('@/integrations/supabase/client', () => ({
  get supabase() {
    return fake.current.client;
  },
}));

import { uploadRestaurantPhotos, uploadSharedListPhotos } from '@/lib/photoUpload';
import { SHARED_PHOTO_CACHE_SECONDS } from '@/lib/storage';

const jpeg = () => new File(['jpeg-bytes'], 'p.jpg', { type: 'image/jpeg' });
const fast = { timeouts: { upload: 30, insert: 30, lookup: 30 } };
let f: FakeSupabase;
beforeEach(() => {
  f = fake.current = createFakeSupabase();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
const uploads = () => f.calls.filter((c) => c.op === 'upload');

describe('shared-list photo cache lifetime', () => {
  it('matches the 60-second signature', () => {
    expect(SHARED_PHOTO_CACHE_SECONDS).toBe('60');
  });

  it('shared-list uploads carry cacheControl 60', async () => {
    await uploadSharedListPhotos('user-1', 'list-1', 'item-1', [jpeg()], fast).catch(() => undefined);
    const shared = uploads().filter((c) => c.bucket === 'shared-list-images');
    expect(shared.length).toBeGreaterThan(0);
    for (const c of shared) expect(c.options).toMatchObject({ cacheControl: '60', upsert: false, contentType: 'image/jpeg' });
  });

  it('restaurant photos keep the platform default (no cacheControl option)', async () => {
    await uploadRestaurantPhotos('user-1', 'r1', [jpeg()], fast);
    const rest = uploads().filter((c) => c.bucket === 'restaurant-images');
    expect(rest.length).toBeGreaterThan(0);
    for (const c of rest) expect(c.options && 'cacheControl' in c.options).toBe(false);
  });
});
