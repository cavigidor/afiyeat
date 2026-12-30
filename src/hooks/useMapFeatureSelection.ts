// CP25 correction: identifying an Apple point of interest the person tapped on the Explore map.
//
// The tapped MapFeatureAnnotation's own fields are only a first glimpse (name, coordinate, category). The
// authoritative Apple Place ID comes from MapKit JS's documented PlaceLookup.getPlace(annotation), which is
// always attempted - also when the annotation shows no ID of its own. Until it answers, the selection is
// 'resolving' and nothing can be saved. Every tap starts a new generation: an answer for an earlier tap,
// or one arriving after the person deselected, closed the preview, changed chip or left, is dropped.
// Apple's details live in this state only (memory), never in storage or the query cache.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MapFeature, MapPlace } from '@/lib/mapSearch';
import type { FeatureStatus } from '@/lib/mapFeatures';

export interface FeatureSelection {
  /** What the person tapped, with the authoritative Place ID and category once Apple answers. */
  feature: MapFeature;
  status: FeatureStatus;
  /** Apple's place (address and so on) once identified; memory only. */
  place: MapPlace | null;
}

export function useMapFeatureSelection(resolve: (annotation: unknown) => Promise<MapPlace | null>) {
  const [selection, setSelection] = useState<FeatureSelection | null>(null);
  const generation = useRef(0);
  const current = useRef<{ annotation: unknown; feature: MapFeature } | null>(null);
  const resolveRef = useRef(resolve);
  resolveRef.current = resolve;

  const lookup = useCallback((annotation: unknown, feature: MapFeature) => {
    const mine = ++generation.current;
    current.current = { annotation, feature };
    setSelection({ feature, status: 'resolving', place: null });
    void Promise.resolve()
      .then(() => resolveRef.current(annotation))
      .catch(() => null)
      .then((place) => {
        if (mine !== generation.current) return; // a newer tap, a deselect or a clear came first
        setSelection(
          place?.appleId
            ? { feature: { ...feature, appleId: place.appleId, category: place.category ?? feature.category }, status: 'ready', place }
            : { feature, status: 'failed', place: null },
        );
      });
  }, []);

  /** A new tap: forget the previous one (and its pending answer) and identify this one. */
  const select = useCallback((feature: MapFeature, annotation: unknown) => lookup(annotation, feature), [lookup]);

  /** Try the lookup again for the same tap (after a failure). */
  const retry = useCallback(() => {
    const c = current.current;
    if (c) lookup(c.annotation, c.feature);
  }, [lookup]);

  /** MapKit deselected an annotation: only clears when it is the one shown (a newer tap stays). */
  const deselect = useCallback((annotation?: unknown) => {
    if (annotation !== undefined && current.current && annotation !== current.current.annotation) return;
    generation.current += 1;
    current.current = null;
    setSelection(null);
  }, []);

  /** Nothing selected any more (preview closed, chip changed, an own pin opened, Explore left). */
  const clear = useCallback(() => deselect(), [deselect]);

  // Unmounting drops any answer still on its way.
  useEffect(() => () => { generation.current += 1; }, []);

  return { selection, select, retry, deselect, clear };
}
