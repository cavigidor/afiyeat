/**
 * CP25: following the device for Explore's "you are here" dot never asks for location: it starts only
 * when location is already allowed, stops when Explore isn't showing or the app is in the background,
 * and restarts after the person allows location (recenter). Plus the small map rules and the Apple place
 * lookup for a tapped point of interest (memory only, null when Apple has nothing).
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchPositionIfGranted } from '@/lib/native';
import { useLiveLocation } from '@/hooks/useLiveLocation';
import { featureSaveNote, isTurned, normalizedRotation } from '@/lib/mapFeatures';

const geo = { watchPosition: vi.fn(), clearWatch: vi.fn(), getCurrentPosition: vi.fn() };
let permission = 'granted';

beforeEach(() => {
  permission = 'granted';
  geo.watchPosition.mockReset().mockImplementation((ok: (p: unknown) => void) => {
    ok({ coords: { latitude: 41.9, longitude: -87.6 } });
    return 7;
  });
  geo.clearWatch.mockReset();
  Object.defineProperty(navigator, 'geolocation', { value: geo, configurable: true });
  Object.defineProperty(navigator, 'permissions', { value: { query: async () => ({ state: permission }) }, configurable: true });
});
afterEach(() => vi.restoreAllMocks());

describe('watchPositionIfGranted (website)', () => {
  it('follows the device only when location is already allowed, and stops cleanly', async () => {
    const seen: unknown[] = [];
    const stop = await watchPositionIfGranted((c) => seen.push(c));
    expect(seen).toEqual([{ latitude: 41.9, longitude: -87.6 }]);
    expect(geo.watchPosition.mock.calls[0][2]).toMatchObject({ enableHighAccuracy: false });
    stop!();
    expect(geo.clearWatch).toHaveBeenCalledWith(7);
  });

  it('never prompts: not yet allowed or denied means no watching at all', async () => {
    for (const state of ['prompt', 'denied']) {
      permission = state;
      expect(await watchPositionIfGranted(() => {})).toBeNull();
    }
    expect(geo.watchPosition).not.toHaveBeenCalled();
    expect(geo.getCurrentPosition).not.toHaveBeenCalled();
  });
});

describe('useLiveLocation', () => {
  it('watches while active, stops when inactive or hidden, and restarts on the key', async () => {
    const { result, rerender } = renderHook(({ active, key }) => useLiveLocation(active, key), { initialProps: { active: true, key: 0 } });
    await act(async () => {});
    expect(result.current).toEqual({ latitude: 41.9, longitude: -87.6 });
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);

    rerender({ active: false, key: 0 });
    expect(geo.clearWatch).toHaveBeenCalledTimes(1);

    rerender({ active: true, key: 0 });
    await act(async () => {});
    expect(geo.watchPosition).toHaveBeenCalledTimes(2);

    // App in the background: stop; back in front: start again.
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(geo.clearWatch).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await act(async () => {});
    expect(geo.watchPosition).toHaveBeenCalledTimes(3);

    // Allowed later (recenter): a new key starts a fresh watch.
    rerender({ active: true, key: 1 });
    await act(async () => {});
    expect(geo.watchPosition).toHaveBeenCalledTimes(4);
  });

  it('stays empty without permission', async () => {
    permission = 'prompt';
    const { result } = renderHook(() => useLiveLocation(true));
    await act(async () => {});
    expect(result.current).toBeNull();
    expect(geo.watchPosition).not.toHaveBeenCalled();
  });
});

describe('map rules', () => {
  it('rotation is read as 0-359 and the compass ignores float noise near north', () => {
    expect(normalizedRotation(-90)).toBe(270);
    expect(normalizedRotation(450)).toBe(90);
    expect(normalizedRotation(undefined)).toBe(0);
    expect(normalizedRotation(Number.NaN)).toBe(0);
    expect(isTurned(0)).toBe(false);
    expect(isTurned(0.3)).toBe(false);
    expect(isTurned(359.8)).toBe(false);
    expect(isTurned(12)).toBe(true);
  });

  it('only places with an Apple Place ID, of kinds Afiyeat lists cover, are saved from the map', () => {
    expect(featureSaveNote({ appleId: 'I1', category: 'Cafe' })).toBeNull();
    expect(featureSaveNote({ appleId: 'I1', category: 'Museum' })).toBeNull();
    expect(featureSaveNote({ appleId: 'I1', category: null })).toBeNull();
    expect(featureSaveNote({ appleId: null, category: 'Cafe' })).toMatch(/doesn't share this place/);
    expect(featureSaveNote({ appleId: 'I1', category: 'ATM' })).toMatch(/don't include this kind of place/);
    expect(featureSaveNote({ appleId: 'I1', category: 'Parking' })).toMatch(/don't include this kind of place/);
  });
});

describe('lookupApplePlace', () => {
  it('returns Apple\'s details for a Place ID, or null when Apple has none or the lookup is missing', async () => {
    vi.resetModules();
    const getPlace = vi.fn(async (id: string) => {
      if (id === 'none') throw new Error('not found');
      return { id, name: 'Gallery Nine', formattedAddress: '9 Art St', pointOfInterestCategory: 'Museum', coordinate: { latitude: 41.9, longitude: -87.6 } };
    });
    let mk: Record<string, unknown> = { PlaceLookup: class { getPlace = getPlace; } };
    vi.doMock('@/lib/appleMaps', () => ({ loadMapKit: async () => mk }));
    const { lookupApplePlace } = await import('@/lib/mapSearch');
    expect(await lookupApplePlace('I9')).toEqual({ id: 'I9', appleId: 'I9', name: 'Gallery Nine', address: '9 Art St', latitude: 41.9, longitude: -87.6, category: 'Museum' });
    expect(await lookupApplePlace('none')).toBeNull();
    mk = {};
    expect(await lookupApplePlace('I9')).toBeNull();
    vi.doUnmock('@/lib/appleMaps');
  });
});

describe('Apple Maps terms (CP25 saves)', () => {
  it('a tapped point of interest is saved by its Apple Place ID only: no Apple address or coordinates are stored', async () => {
    const { itemBasics } = await import('@/lib/quickSave');
    const { placeColumnsForSave } = await import('@/lib/appleMaps');
    const basics = itemBasics({ name: 'Gallery Nine', appleId: 'P9', address: '9 Art St, Chicago', latitude: 41.905, longitude: -87.64, category: 'Museum', presetKey: null });
    expect(placeColumnsForSave(basics.picked, basics)).toEqual({ apple_place_id: 'P9', address: null, latitude: null, longitude: null });
  });
});
