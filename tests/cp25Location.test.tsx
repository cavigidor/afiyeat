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
    expect(result.current).toEqual({ coords: { latitude: 41.9, longitude: -87.6 }, allowed: true });
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);

    rerender({ active: false, key: 0 });
    expect(geo.clearWatch).toHaveBeenCalledTimes(1);

    rerender({ active: true, key: 0 });
    await act(async () => {});
    expect(geo.watchPosition).toHaveBeenCalledTimes(2);

    // App in the background: stop; back in front: permission re-checked and watching starts again.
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
    // Never more than one watcher running.
    expect(geo.watchPosition.mock.calls.length - geo.clearWatch.mock.calls.length).toBe(1);
  });

  it('stays empty without permission, and never asks', async () => {
    permission = 'prompt';
    const { result } = renderHook(() => useLiveLocation(true));
    await act(async () => {});
    expect(result.current).toEqual({ coords: null, allowed: false });
    expect(geo.watchPosition).not.toHaveBeenCalled();
    expect(geo.getCurrentPosition).not.toHaveBeenCalled();
  });

  it('back from the background with permission withdrawn: the position is cleared, no prompt', async () => {
    const { result } = renderHook(() => useLiveLocation(true));
    await act(async () => {});
    expect(result.current.coords).not.toBeNull();
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    permission = 'denied';
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await act(async () => {});
    expect(result.current).toEqual({ coords: null, allowed: false });
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
  });

  it('permission withdrawn while watching (website permission change or a device permission error): cleared and stopped', async () => {
    const listeners: (() => void)[] = [];
    const status = { state: 'granted', addEventListener: (_: string, f: () => void) => listeners.push(f), removeEventListener: vi.fn() };
    Object.defineProperty(navigator, 'permissions', { value: { query: async () => status }, configurable: true });
    const { result } = renderHook(() => useLiveLocation(true));
    await act(async () => {});
    expect(result.current.allowed).toBe(true);
    status.state = 'denied';
    act(() => listeners.forEach((f) => f()));
    expect(result.current).toEqual({ coords: null, allowed: false });
    expect(geo.clearWatch).toHaveBeenCalledTimes(1);

    // A device permission error (code 1) does the same.
    let fail!: (e: unknown) => void;
    geo.watchPosition.mockImplementation((_ok: unknown, err: (e: unknown) => void) => { fail = err; return 8; });
    status.state = 'granted';
    const second = renderHook(() => useLiveLocation(true, 1));
    await act(async () => {});
    act(() => fail({ code: 1, message: 'User denied Geolocation' }));
    expect(second.result.current).toEqual({ coords: null, allowed: false });
    expect(geo.clearWatch).toHaveBeenCalledWith(8);
  });

  it('another account: the previous position is gone at once and a fresh check runs', async () => {
    const { result, rerender } = renderHook(({ account }) => useLiveLocation(true, 0, account), { initialProps: { account: 'a' } });
    await act(async () => {});
    expect(result.current.coords).not.toBeNull();
    geo.watchPosition.mockImplementation(() => 9); // no fix yet for the new account
    rerender({ account: 'b' });
    expect(result.current.coords).toBeNull();
    await act(async () => {});
    expect(result.current.coords).toBeNull();
    expect(geo.clearWatch).toHaveBeenCalledWith(7);
  });

  it('a watcher that starts after it is no longer wanted is stopped at once, and its callbacks ignored', async () => {
    let grant!: (v: { state: string }) => void;
    Object.defineProperty(navigator, 'permissions', { value: { query: () => new Promise((r) => { grant = r; }) }, configurable: true });
    const { result, rerender } = renderHook(({ active }) => useLiveLocation(active), { initialProps: { active: true } });
    rerender({ active: false });
    await act(async () => { grant({ state: 'granted' }); });
    await act(async () => {});
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
    expect(geo.clearWatch).toHaveBeenCalledWith(7);
    expect(result.current.coords).toBeNull();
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

  it('only places Apple identified (a Place ID from PlaceLookup), of kinds Afiyeat lists cover, are saved from the map', () => {
    expect(featureSaveNote({ appleId: 'I1', category: 'Cafe' })).toBeNull();
    expect(featureSaveNote({ appleId: 'I1', category: 'Museum' })).toBeNull();
    expect(featureSaveNote({ appleId: 'I1', category: null })).toBeNull();
    expect(featureSaveNote({ appleId: null, category: 'Cafe', status: 'resolving' })).toMatch(/Finding this place/);
    expect(featureSaveNote({ appleId: null, category: 'Cafe', status: 'failed' })).toMatch(/couldn't identify this place/);
    expect(featureSaveNote({ appleId: null, category: 'Cafe' })).toMatch(/couldn't identify this place/);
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

describe('resolveMapFeature (CP25 correction)', () => {
  it('asks PlaceLookup.getPlace with the MapFeatureAnnotation itself and keeps only Apple\'s authoritative Place ID', async () => {
    vi.resetModules();
    const annotation = { title: 'Gallery Nine', id: 'not-a-place-id' };
    const getPlace = vi.fn(async (arg: unknown) => {
      if (arg === 'fail') throw new Error('network');
      if (arg === 'noid') return { name: 'Somewhere', coordinate: { latitude: 1, longitude: 2 } };
      return { id: 'I63802885C8189B2B', name: 'Gallery Nine', formattedAddress: '9 Art St', pointOfInterestCategory: 'Museum', coordinate: { latitude: 41.9, longitude: -87.6 } };
    });
    let mk: Record<string, unknown> = { PlaceLookup: class { getPlace = getPlace; } };
    vi.doMock('@/lib/appleMaps', () => ({ loadMapKit: async () => mk }));
    const { resolveMapFeature } = await import('@/lib/mapSearch');
    const p = await resolveMapFeature(annotation);
    expect(getPlace).toHaveBeenCalledWith(annotation);
    expect(p).toMatchObject({ appleId: 'I63802885C8189B2B', address: '9 Art St', category: 'Museum' });
    expect(await resolveMapFeature('fail')).toBeNull(); // a failed lookup
    expect(await resolveMapFeature('noid')).toBeNull(); // a place without a Place ID can't be saved
    expect(await resolveMapFeature(null)).toBeNull();
    mk = {};
    expect(await resolveMapFeature(annotation)).toBeNull(); // no PlaceLookup in this MapKit
    vi.doUnmock('@/lib/appleMaps');
  });
});

describe('useMapFeatureSelection', () => {
  it('resolving -> ready with the Place ID; stale answers after a newer tap or a deselect are dropped', async () => {
    const { renderHook, act: hookAct } = await import('@testing-library/react');
    const { useMapFeatureSelection } = await import('@/hooks/useMapFeatureSelection');
    const pending = new Map<unknown, (v: unknown) => void>();
    const resolve = vi.fn((a: unknown) => new Promise((r) => pending.set(a, r)));
    const { result } = renderHook(() => useMapFeatureSelection(resolve as never));
    const f = (name: string) => ({ appleId: null, name, latitude: 1, longitude: 2, category: 'Cafe' });
    const a1 = { n: 1 }, a2 = { n: 2 };
    hookAct(() => result.current.select(f('One'), a1));
    expect(result.current.selection).toMatchObject({ status: 'resolving', feature: { appleId: null } });
    hookAct(() => result.current.select(f('Two'), a2));
    await hookAct(async () => { await Promise.resolve(); pending.get(a2)?.({ appleId: 'T2', name: 'Two', category: 'Bakery' }); });
    await hookAct(async () => { pending.get(a1)?.({ appleId: 'O1', name: 'One', category: 'Cafe' }); });
    expect(result.current.selection).toMatchObject({ status: 'ready', feature: { name: 'Two', appleId: 'T2', category: 'Bakery' } });
    // A deselect of an older annotation changes nothing; of the current one clears it.
    hookAct(() => result.current.deselect(a1));
    expect(result.current.selection).not.toBeNull();
    hookAct(() => result.current.deselect(a2));
    expect(result.current.selection).toBeNull();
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

describe('useAppForeground (iPhone app)', () => {
  it('follows Capacitor appStateChange, starting from the current state, and removes its listener', async () => {
    vi.resetModules();
    let listener: ((s: { isActive: boolean }) => void) | null = null;
    const remove = vi.fn();
    vi.doMock('@/lib/native', () => ({ isNative: () => true }));
    vi.doMock('@capacitor/app', () => ({
      App: {
        addListener: async (_: string, f: (s: { isActive: boolean }) => void) => { listener = f; return { remove }; },
        getState: async () => ({ isActive: true }),
      },
    }));
    const { useAppForeground } = await import('@/hooks/useAppForeground');
    const { result, unmount } = renderHook(() => useAppForeground());
    await act(async () => {});
    expect(result.current).toBe(true);
    act(() => listener!({ isActive: false }));
    expect(result.current).toBe(false);
    act(() => listener!({ isActive: true }));
    expect(result.current).toBe(true);
    unmount();
    expect(remove).toHaveBeenCalled();
    vi.doUnmock('@/lib/native');
    vi.doUnmock('@capacitor/app');
  });
});
