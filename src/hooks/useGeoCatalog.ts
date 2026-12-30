import { useEffect, useMemo, useState } from 'react';
import { suggestPlace, type GeoSuggestion, type SuggestInput } from '@/lib/geo/classify';
import { geoCatalogIfLoaded, loadGeoCatalog, type GeoCatalog } from '@/lib/geo/catalog';

/** CP26: the geography, loaded once (a separate chunk) and kept for the session. Null until it's ready. */
export function useGeoCatalog(enabled = true): GeoCatalog | null {
  const [cat, setCat] = useState<GeoCatalog | null>(() => geoCatalogIfLoaded());
  useEffect(() => {
    if (!enabled || cat) return;
    let live = true;
    loadGeoCatalog().then((c) => { if (live) setCat(c); }).catch(() => { /* fields still work as plain text */ });
    return () => { live = false; };
  }, [enabled, cat]);
  return cat;
}

/** A suggestion for this item while its field is empty (recomputed as the name changes), or null. */
export function useGeoSuggestion(cat: GeoCatalog | null, input: SuggestInput | null): GeoSuggestion | null {
  const key = input ? `${input.preset}|${input.name}|${JSON.stringify(input.values)}` : '';
  return useMemo(() => (cat && input ? suggestPlace(cat, input) : null), [cat, key]); // eslint-disable-line react-hooks/exhaustive-deps
}

