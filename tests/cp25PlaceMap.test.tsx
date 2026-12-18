/**
 * CP25: the map component's new interactions, against a recording stand-in for MapKit JS (no Apple
 * contact): turning the map with a compass that puts north back up, tapping Apple's own points of
 * interest, and a "you are here" dot that is never a pin. Maps that don't ask for these keep behaving
 * as before.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
/* eslint-disable @typescript-eslint/no-explicit-any */

const h = vi.hoisted(() => ({ maps: [] as any[] }));

class Coordinate { constructor(public latitude: number, public longitude: number) {} }
class CoordinateSpan { constructor(public latitudeDelta: number, public longitudeDelta: number) {} }
class CoordinateRegion { constructor(public center: Coordinate, public span: CoordinateSpan) {} }
class Annotation {
  constructor(public coordinate: Coordinate, public factory: () => HTMLElement, public options: any = {}) {}
  get data() { return this.options.data; }
  get title() { return this.options.title; }
}
class FakeMap {
  annotations: any[] = [];
  listeners: Record<string, ((e: any) => void)[]> = {};
  region = new CoordinateRegion(new Coordinate(41.9, -87.6), new CoordinateSpan(0.04, 0.04));
  rotation = 0;
  selectedAnnotation: any = 'something';
  setRotationAnimated = vi.fn((deg: number) => { this.rotation = deg; });
  constructor(public el: HTMLElement, public options: any) { h.maps.push(this); }
  addEventListener(n: string, f: (e: any) => void) { (this.listeners[n] ??= []).push(f); }
  emit(n: string, e: any = {}) { (this.listeners[n] ?? []).forEach((f) => f(e)); }
  addAnnotations(list: any[]) { this.annotations.push(...list); }
  removeAnnotations(list: any[]) { this.annotations = this.annotations.filter((a) => !list.includes(a)); }
  setRegionAnimated(r: CoordinateRegion) { this.region = r; }
  showItems() {}
  destroy() {}
}
const mk = {
  Map: FakeMap, Annotation, Coordinate, CoordinateSpan, CoordinateRegion, Padding: class {},
  FeatureVisibility: { Hidden: 'hidden', Visible: 'visible', Adaptive: 'adaptive' },
  MapFeatureType: { PointOfInterest: 'PointOfInterest', Territory: 'Territory', PhysicalFeature: 'PhysicalFeature' },
};

vi.mock('@/lib/appleMaps', () => ({ loadMapKit: async () => mk }));
vi.mock('@/hooks/useLocationPermission', () => ({ useLocationPermission: () => ({ requestLocation: vi.fn() }) }));

import { PlaceMap } from '@/components/maps/PlaceMap';

const pins = [{ id: 'pin-1', name: 'Osteria', latitude: 41.9, longitude: -87.63, dot: { background: '#000', svgPath: 'M0 0' } }];
const ourPins = (map: FakeMap) => map.annotations.filter((a) => a.data?.id);
const userDot = (map: FakeMap) => map.annotations.find((a) => a.data?.userLocation);

// jsdom has no DOMPoint (the pin anchor offset); a plain stand-in is enough here.
(globalThis as any).DOMPoint ??= class { constructor(public x = 0, public y = 0) {} };

beforeEach(() => { h.maps = []; });

describe('maps that do not opt in', () => {
  it('stay north-up and Apple points of interest are not selectable', async () => {
    render(<PlaceMap points={pins} />);
    await waitFor(() => expect(h.maps).toHaveLength(1));
    const { options } = h.maps[0];
    expect(options.isRotationEnabled).toBe(false);
    expect(options.selectableMapFeatures).toBeUndefined();
    expect(options.showsCompass).toBe('hidden');
  });
});

describe('Explore map (CP25)', () => {
  const setup = (extra: Record<string, unknown> = {}) => {
    const onSelect = vi.fn();
    const onFeatureSelect = vi.fn();
    const onFeatureDeselect = vi.fn();
    const controllerRef = { current: null as any };
    const view = render(<PlaceMap points={pins} rotatable onSelect={onSelect} onFeatureSelect={onFeatureSelect} onFeatureDeselect={onFeatureDeselect} controllerRef={controllerRef} fit="none" {...extra} />);
    return { onSelect, onFeatureSelect, onFeatureDeselect, controllerRef, view };
  };

  it('can be turned; Apple points of interest are selectable without Apple\'s own place card', async () => {
    setup();
    await waitFor(() => expect(h.maps).toHaveLength(1));
    const { options } = h.maps[0];
    expect(options.isRotationEnabled).toBe(true);
    expect(options.selectableMapFeatures).toEqual(['PointOfInterest']);
    expect(options.selectableMapFeatureSelectionAccessory).toBeUndefined();
  });

  it('a compass appears only while the map is turned, and tapping it puts north back up', async () => {
    setup();
    await waitFor(() => expect(h.maps).toHaveLength(1));
    const map = h.maps[0];
    expect(screen.queryByRole('button', { name: 'Reset map to north' })).toBeNull();
    act(() => { map.rotation = 90; map.emit('rotation-end'); });
    const compass = screen.getByRole('button', { name: 'Reset map to north' });
    expect((compass.querySelector('svg') as SVGElement).style.transform).toBe('rotate(-90deg)');
    fireEvent.click(compass);
    expect(map.setRotationAnimated).toHaveBeenCalledWith(0, true);
    expect(screen.queryByRole('button', { name: 'Reset map to north' })).toBeNull();
    // A turn the other way (negative degrees) and float noise near north.
    act(() => { map.rotation = -45; map.emit('region-change-end'); });
    expect(screen.getByRole('button', { name: 'Reset map to north' })).toBeTruthy();
    act(() => { map.rotation = 359.9; map.emit('region-change-end'); });
    expect(screen.queryByRole('button', { name: 'Reset map to north' })).toBeNull();
  });

  it('our pins still select by id; a tapped Apple point of interest reports its name, coordinate, category and annotation - never the annotation id as a Place ID', async () => {
    const { onSelect, onFeatureSelect, onFeatureDeselect } = setup();
    await waitFor(() => expect(ourPins(h.maps[0])).toHaveLength(1));
    const map = h.maps[0];
    act(() => map.emit('select', { annotation: ourPins(map)[0] }));
    expect(onSelect).toHaveBeenCalledWith('pin-1');
    expect(onFeatureSelect).not.toHaveBeenCalled();
    const feature = { id: 'I63A1', title: 'Gallery Nine', coordinate: new Coordinate(41.905, -87.64), featureType: 'PointOfInterest', pointOfInterestCategory: 'Museum' };
    act(() => map.emit('select', { annotation: feature }));
    // The annotation's own id is not Apple's documented Place ID: the page resolves it with PlaceLookup.
    expect(onFeatureSelect).toHaveBeenCalledWith({ appleId: null, name: 'Gallery Nine', latitude: 41.905, longitude: -87.64, category: 'Museum' }, feature);
    // Not points of interest, or nothing usable: ignored.
    onFeatureSelect.mockClear();
    act(() => map.emit('select', { annotation: { ...feature, featureType: 'Territory' } }));
    act(() => map.emit('select', { annotation: { ...feature, title: '' } }));
    act(() => map.emit('select', { annotation: { title: 'Your location', coordinate: feature.coordinate, data: { userLocation: true } } }));
    expect(onFeatureSelect).not.toHaveBeenCalled();
    // No ID of its own: still reported, with the annotation, so the page can look it up.
    const bare = { ...feature, id: null };
    act(() => map.emit('select', { annotation: bare }));
    expect(onFeatureSelect).toHaveBeenCalledWith(expect.objectContaining({ appleId: null, name: 'Gallery Nine' }), bare);
    // Deselecting an Apple feature is reported (our pins and the location dot are not).
    act(() => map.emit('deselect', { annotation: bare }));
    act(() => map.emit('deselect', { annotation: ourPins(map)[0] }));
    expect(onFeatureDeselect).toHaveBeenCalledTimes(1);
    expect(onFeatureDeselect).toHaveBeenCalledWith(bare);
  });

  it('the page can clear the map selection', async () => {
    const { controllerRef } = setup();
    await waitFor(() => expect(controllerRef.current).toBeTruthy());
    controllerRef.current.clearSelection();
    expect(h.maps[0].selectedAnnotation).toBeNull();
  });

  it('shows a "you are here" dot that cannot be tapped, moves with the device, survives pin changes, and goes when location does', async () => {
    const { view } = setup({ userLocation: { latitude: 41.91, longitude: -87.62 } });
    await waitFor(() => expect(userDot(h.maps[0])).toBeTruthy());
    const map = h.maps[0];
    const dot = userDot(map);
    expect(dot.options).toMatchObject({ enabled: false, calloutEnabled: false, title: 'Your location' });
    expect(dot.coordinate).toMatchObject({ latitude: 41.91, longitude: -87.62 });
    expect(dot.factory().getAttribute('aria-label')).toBe('Your location');
    // Moving: the same dot, a new coordinate.
    view.rerender(<PlaceMap points={pins} rotatable onFeatureSelect={() => {}} fit="none" userLocation={{ latitude: 41.92, longitude: -87.61 }} />);
    expect(userDot(map)).toBe(dot);
    expect(dot.coordinate).toMatchObject({ latitude: 41.92, longitude: -87.61 });
    // New pins replace only our pins.
    view.rerender(<PlaceMap points={[{ ...pins[0], id: 'pin-2' }]} rotatable onFeatureSelect={() => {}} fit="none" userLocation={{ latitude: 41.92, longitude: -87.61 }} />);
    await waitFor(() => expect(ourPins(map).map((a) => a.data.id)).toEqual(['pin-2']));
    expect(userDot(map)).toBe(dot);
    // Location gone: no dot.
    view.rerender(<PlaceMap points={pins} rotatable onFeatureSelect={() => {}} fit="none" userLocation={null} />);
    expect(userDot(map)).toBeUndefined();
  });
});
