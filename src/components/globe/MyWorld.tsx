// My World (CP22): the person's experiences on a topographic globe, in My Passport. Three separate
// categories - Travel, Cuisines, Coffee origins - never added together. The globe itself loads on demand;
// the counts, the country list and every country's details work without it (and are the accessible way
// in, and the fallback when WebGL isn't available).
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronRight, Maximize2, Minimize2, Minus, Palette, Plus, RotateCcw, Search, X } from 'lucide-react';
import { useSelectionMotion } from '@/lib/motion/selection';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { categoryDef, highlightedA3, WORLD_CATEGORIES, type WorldCategoryId, type WorldCountry, type WorldData, type WorldEntry } from '@/lib/globe/world';
import {
  combineGeoViews, GEO_CATEGORIES, geoCategoryDef, placeAt,
  type GeoCategoryDef, type GeoCategoryId, type GeoCombinedPlace, type GeoCombinedView, type GeoWorldData, type GeoWorldPlace, type GeoWorldView,
} from '@/lib/globe/geoWorld';
import { DEFAULT_HIGHLIGHT, HIGHLIGHT_SWATCHES, originColorFor, useHighlightColor } from '@/lib/globe/highlightColor';
import type { GlobeHandle, GlobeStatus } from './GlobeCanvas';
import type { GlobeQuality } from './GlobeRenderer';
import { QUALITY_GPU_MB, useGlobeQuality } from '@/lib/globe/quality';
import type { CountryMeta } from './geo';
import { NAME_BY_A3, PLACE_BY_A3, searchPlaces } from './places';

const GlobeCanvas = lazy(() => import('./GlobeCanvas'));

const reduceMotionQuery = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export interface MyWorldProps {
  world: WorldData;
  /**
   * CP26: the same records by place (regions and multi-country regions, four categories, per list). When
   * given, the globe shows exactly the places chosen; without it (still loading) it shows countries.
   */
  geo?: GeoWorldData | null;
  /** The signed-in account (the remembered camera belongs to it only). */
  account: string | null;
  /** Demo preview only: synthetic items have no list to open. */
  onOpenEntry?: (entry: WorldEntry) => void;
  /** Demo preview only: show the no-WebGL fallback. */
  forceFallback?: boolean;
  globeRef?: React.MutableRefObject<GlobeHandle | null>;
}

const ALL_LISTS = 'all';
/** Subdivision areas smaller than this (pixels on the id texture) get a marker when highlighted. */
const TINY_REGION_PX = 40;

type Picked =
  | { kind: 'place'; id: string }
  | { kind: 'country'; a3: string };

export function MyWorld({ world, geo, account, onOpenEntry, forceFallback, globeRef }: MyWorldProps) {
  const [category, setCategory] = useState<string>('travel');
  // CP26.2: one preset, every preset, or several together. More than one shows a combined globe.
  const [several, setSeveral] = useState<GeoCategoryId[] | null>(null);
  const [chooseOpen, setChooseOpen] = useState(false);
  const [listId, setListId] = useState<string>(ALL_LISTS);
  const [color, setColor] = useHighlightColor();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState<GlobeStatus>('loading');
  const [quality, qualityChosen, setQuality] = useGlobeQuality();
  // After a start or recovery had to fall back to standard, stay there for this visit unless the person
  // picks high again.
  const [loaded, setLoaded] = useState<GlobeQuality | null>(null);
  const [fallback, setFallback] = useState<GlobeQuality | null>(null);
  const effectiveQuality = fallback ?? quality;
  const onQuality = useCallback((q: GlobeQuality) => {
    setLoaded(q);
    setFallback(q === quality ? null : q);
  }, [quality]);
  const chooseQuality = useCallback((q: GlobeQuality | null) => { setFallback(null); setQuality(q); }, [setQuality]);
  const ownRef = useRef<GlobeHandle | null>(null);
  const handle = globeRef ?? ownRef;
  // Demo builds only: the acceptance checks and the preview panel read the globe through this handle.
  if (import.meta.env.VITE_DEMO === '1') (window as unknown as { __afiyeatGlobe?: unknown }).__afiyeatGlobe = handle;

  // ---- what's shown: by place (CP26) when the geography is ready, else by country (CP22)
  const geoMode = !!geo;
  const categories = geoMode ? GEO_CATEGORIES : WORLD_CATEGORIES;
  const catId = (categories.some((c) => c.id === category) ? category : 'travel');
  const legacyCat = world[(catId === 'wines' ? 'travel' : catId) as WorldCategoryId];
  const legacyDef = categoryDef((catId === 'wines' ? 'travel' : catId) as WorldCategoryId);
  const geoCat = geo ? geo[catId as GeoCategoryId] : null;
  const geoDef = geoMode ? geoCategoryDef(catId as GeoCategoryId) : null;
  const lists = geoCat?.lists ?? [];
  const activeList = lists.find((l) => l.id === listId) ?? null;
  const singleView: GeoWorldView | null = geoCat ? (activeList?.view ?? geoCat.all) : null;
  // CP26.2: several presets at once - each keeps its own count; places visited and origins stay apart.
  const combined: GeoCombinedView | null = useMemo(() => {
    if (!geo || !several || several.length < 2) return null;
    return combineGeoViews(GEO_CATEGORIES.filter((c) => several.includes(c.id)).map((def) => ({ def, view: geo[def.id].all })));
  }, [geo, several]);
  const view: GeoWorldView | GeoCombinedView | null = combined ?? singleView;
  const mixedKinds = !!combined && combined.parts.some((p) => p.def.kind === 'visit') && combined.parts.some((p) => p.def.kind === 'origin');
  const originColor = useMemo(() => originColorFor(color), [color]);
  const choosePresets = useCallback((ids: GeoCategoryId[]) => {
    const keep = GEO_CATEGORIES.map((c) => c.id).filter((id) => ids.includes(id));
    if (keep.length === 1) { setSeveral(null); setCategory(keep[0]); setListId(ALL_LISTS); }
    else if (keep.length > 1) { setSeveral(keep); setListId(ALL_LISTS); }
    setPicked(null);
    setDetailOpen(false);
  }, []);
  useEffect(() => { if (listId !== ALL_LISTS && !activeList) setListId(ALL_LISTS); }, [listId, activeList]);

  const def = geoDef ?? legacyDef;
  const available = geoCat ? geoCat.available : legacyCat.available;
  // One kind on the globe: everything in the chosen colour, as before. Visits and origins together: places
  // visited in the chosen colour, origins in a second one (with a legend).
  const highlights = useMemo(() => {
    if (combined) return mixedKinds ? combined.visit.countries : [...new Set([...combined.visit.countries, ...combined.origin.countries])];
    return singleView ? singleView.countries : highlightedA3(legacyCat);
  }, [combined, mixedKinds, singleView, legacyCat]);
  const regionHighlights = useMemo(() => {
    if (combined) return mixedKinds ? combined.visit.admin : [...new Set([...combined.visit.admin, ...combined.origin.admin])];
    return singleView?.admin ?? [];
  }, [combined, mixedKinds, singleView]);
  const originLayer = useMemo(
    () => (combined && mixedKinds ? { countries: combined.origin.countries, admin: combined.origin.admin, color: originColor } : null),
    [combined, mixedKinds, originColor],
  );
  const regionApproximate = useMemo(() => view?.approxAdmin ?? [], [view]);
  const regionMarkers = useMemo(
    () => (view ? view.completed.filter((p) => p.admin.length > 0 && p.px < TINY_REGION_PX).map((p) => ({ lon: p.lon, lat: p.lat })) : []),
    [view],
  );
  // A country stays open across categories and lists (its details follow); a region or multi-country
  // region belongs to the view it was opened in.
  const pickedA3 = picked?.kind === 'country' ? picked.a3 : null;
  const pickedPlace: GeoWorldPlace | GeoCombinedPlace | null = view
    ? (picked?.kind === 'place' ? view.places.get(picked.id) ?? null : pickedA3 ? view.places.get(`country:${pickedA3}`) ?? null : null)
    : null;
  const keepCountryOnly = useCallback(() => {
    setPicked((p) => {
      if (!p || p.kind === 'country') return p;
      if (p.id.startsWith('country:')) return { kind: 'country', a3: p.id.slice(8) };
      setDetailOpen(false);
      return null;
    });
  }, []);
  const selection = useMemo(() => {
    if (!geoMode) return undefined;
    if (pickedPlace) {
      const p = pickedPlace.place;
      return { countries: p.countries, admin: p.admin, marker: p.admin.length && p.px < TINY_REGION_PX ? { lon: p.lon, lat: p.lat } : null };
    }
    return pickedA3 ? { countries: [pickedA3], admin: [] } : null;
  }, [geoMode, pickedPlace, pickedA3]);
  const selectedA3 = pickedA3 ?? (pickedPlace?.place.kind === 'country' ? pickedPlace.place.countries[0] ?? null : null);
  const reduceMotion = useCallback(() => reduceMotionQuery(), []);

  const stage = useRef<HTMLDivElement>(null);
  const bringIntoView = useCallback(() => {
    // Opened from search or the list (not a tap on the globe itself, which mustn't move under the finger):
    // bring the globe to the top of the page so the half-height details sheet doesn't cover it.
    if (!expanded && stage.current && typeof stage.current.scrollIntoView === 'function') {
      stage.current.scrollIntoView({ block: 'start', behavior: reduceMotionQuery() ? 'auto' : 'smooth' });
    }
  }, [expanded]);
  const openCountry = useCallback((a3: string, fly = true) => {
    setPicked({ kind: 'country', a3 });
    setDetailOpen(true);
    if (fly) { bringIntoView(); handle.current?.flyTo(a3); }
  }, [handle, bringIntoView]);
  const openPlace = useCallback((wp: GeoWorldPlace, fly = true) => {
    setPicked({ kind: 'place', id: wp.place.id });
    setDetailOpen(true);
    if (fly) {
      bringIntoView();
      const p = wp.place;
      if (p.kind === 'country' && p.countries[0]) handle.current?.flyTo(p.countries[0]);
      else handle.current?.flyToPoint(p.lon, p.lat, p.r);
    }
  }, [handle, bringIntoView]);

  const onSelect = useCallback((c: CountryMeta | null, at?: { admin: number; lon: number; lat: number }) => {
    if (view) {
      const hit = placeAt(view, c?.a3 ?? null, at?.admin ?? 0);
      if (hit) { openPlace(hit, false); return; }
    }
    if (!c) { setPicked(null); setDetailOpen(false); return; }
    openCountry(c.a3, false);
  }, [view, openPlace, openCountry]);

  useEffect(() => {
    if (!expanded) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !detailOpen && !listOpen && !colorOpen) setExpanded(false); };
    window.addEventListener('keydown', esc);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', esc); };
  }, [expanded, detailOpen, listOpen, colorOpen]);

  const failed = status === 'failed' || forceFallback;
  const count = singleView ? singleView.count : legacyCat.completedCountries.length;
  const missing = combined ? 0 : singleView ? singleView.missing : legacyCat.missing;
  const unclear = combined ? 0 : singleView ? singleView.unclear : legacyCat.unclear;
  const unsupported = combined ? 0 : geoCat ? geoCat.unsupported : legacyCat.unsupported;
  const hints = available ? [
    missing ? `${missing} without ${/^[AEIOU]/.test(def.fieldLabel) ? 'an' : 'a'} ${def.fieldLabel} yet - choose one to count it.` : '',
    unclear ? `${unclear} ${def.fieldLabel.toLowerCase()} ${unclear === 1 ? 'value' : 'values'} didn’t name a place Afiyeat can map.` : '',
    unsupported ? `${unsupported} in My Restaurants can’t hold a ${def.fieldLabel} on this version.` : '',
    combined ? '' : singleView?.approximate.length ? `Approximate area, drawn hatched: ${singleView.approximate.map((p) => p.name).join(', ')} (tap for what is shaded).` : '',
    combined ? '' : singleView?.unshaded.length ? `No map boundary for ${singleView.unshaded.map((p) => p.name).join(', ')}: listed, not shaded, and never shown as the whole country.` : '',
  ].filter(Boolean) : [];

  return (
    <section aria-labelledby="my-world" className="space-y-3" data-testid="my-world">
      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 id="my-world" className="type-section">My World</h2>
        </div>
        <div className="flex shrink-0 items-center">
          <IconButton label="Globe appearance" onClick={() => setColorOpen(true)}>
            <span className="h-5 w-5 rounded-full border border-border" style={{ backgroundColor: color }} aria-hidden />
          </IconButton>
          <IconButton label={geoMode ? 'Find a place' : 'Find a country'} onClick={() => setListOpen(true)}><Search className="h-5 w-5" /></IconButton>
        </div>
      </div>

      {geoMode ? (
        <PresetChips
          selected={several ?? [catId as GeoCategoryId]}
          onOne={(id) => { setSeveral(null); setCategory(id); setListId(ALL_LISTS); keepCountryOnly(); }}
          onAll={() => choosePresets(GEO_CATEGORIES.map((c) => c.id))}
          onChoose={() => setChooseOpen(true)}
        />
      ) : (
        <Tabs value={catId} onValueChange={(v) => { setCategory(v); setListId(ALL_LISTS); keepCountryOnly(); }}>
          <TabsList className="grid w-full grid-cols-3">
            {categories.map((c) => <TabsTrigger key={c.id} value={c.id} data-testid={`world-tab-${c.id}`}>{c.label}</TabsTrigger>)}
          </TabsList>
        </Tabs>
      )}

      {combined ? (
        <CombinedSummary view={combined} mixed={mixedKinds} color={color} originColor={originColor} />
      ) : (<>
      {geoMode && lists.length > 1 && (
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Showing</span>
          <select
            value={activeList ? activeList.id : ALL_LISTS}
            onChange={(e) => { setListId(e.target.value); keepCountryOnly(); }}
            className="h-11 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-base sm:text-sm"
            aria-label="Which list"
            data-testid="world-list"
          >
            <option value={ALL_LISTS}>All {def.label.toLowerCase()} lists</option>
            {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
      )}

      <div aria-live="polite">
        <p className="type-number" data-testid="world-count">{available ? count : '–'}</p>
        <p className="type-meta">
          {available ? def.total(count).replace(/^\d+ /, '') : `${def.fieldLabel} details aren’t available on this version yet.`}
          {available && singleView && catId === 'travel' && singleView.regions > 0 ? ` · ${singleView.regions} ${singleView.regions === 1 ? 'region' : 'regions'}` : ''}
          {available && singleView && catId !== 'travel' && singleView.countryNames.length > 0
            ? ` · from ${singleView.countryNames.length} ${singleView.countryNames.length === 1 ? 'country' : 'countries'}`
            : ''}
        </p>
        {available && singleView && singleView.regional > 0 && (
          <p className="type-caption mt-0.5" data-testid="world-regional">
            {singleView.regional} {singleView.regional === 1 ? 'is' : 'are'} filed under a multi-country region, shown on the globe but not counted as {catId === 'travel' ? 'a country visited' : 'a country'}.
          </p>
        )}
        {available && count === 0 && <p className="type-caption mt-0.5">{def.empty}</p>}
        {hints.map((h) => <p key={h} className="type-caption mt-0.5">{h}</p>)}
        <p className="type-caption mt-0.5">
          {geoMode
            ? 'Each is counted on its own: a Tuscan wine shades Tuscany under Wines, not a place visited.'
            : 'Each is counted on its own: a Japanese restaurant adds a cuisine, not a country visited.'}
        </p>
      </div>
      </>)}

      {failed ? (
        combined
          ? <CombinedFallback view={combined} onOpen={(wp) => openPlace(wp, false)} />
          : geoMode && singleView
          ? <PlaceFallback view={singleView} def={geoDef!} onOpen={(wp) => openPlace(wp, false)} />
          : <CountryFallback world={world} category={catId as WorldCategoryId} onOpen={(a3) => openCountry(a3, false)} />
      ) : (
        <div
          className={cn(
            expanded ? 'fixed inset-0 z-50 flex flex-col bg-background pt-safe pb-safe' : 'relative -mx-4 scroll-mt-16 sm:mx-0',
          )}
          ref={stage}
          data-testid="globe-stage"
          data-expanded={expanded || undefined}
        >
          {expanded && (
            <div className="flex items-center justify-between px-2 py-1">
              <IconButton label="Close globe" onClick={() => setExpanded(false)}><Minimize2 className="h-5 w-5" /></IconButton>
              <p className="type-meta">{combined ? combinedTitle(combined) : `${def.label} · ${def.total(count)}`}</p>
              <IconButton label={geoMode ? 'Find a place' : 'Find a country'} onClick={() => setListOpen(true)}><Search className="h-5 w-5" /></IconButton>
            </div>
          )}
          {/* CP26: inline, the globe takes every touch that lands on it (one finger turns it any way, two pinch);
              it is sized so there is always page above and below it to scroll by. */}
          <div className={cn('relative w-full', expanded ? 'min-h-0 flex-1' : 'mx-auto aspect-square max-h-[min(78vw,460px)] max-w-[min(78vw,460px)] sm:max-h-[460px] sm:max-w-[460px]')}>
            {/* A soft contact shadow under the globe: it reads as an object on the page. */}
            <div aria-hidden className="pointer-events-none absolute inset-x-[18%] bottom-[3%] h-[9%] rounded-[50%] bg-[radial-gradient(closest-side,hsl(var(--foreground)/0.18),transparent)] blur-md" />
            {status !== 'ready' && status !== 'lost' && (
              <div className="absolute inset-0 flex items-center justify-center" data-testid="globe-loading">
                <div className="aspect-square w-[64%] max-w-[300px] animate-pulse rounded-full bg-[radial-gradient(circle_at_35%_30%,#e9ddc2,#9fb0a3_55%,#2c5a55)] opacity-40" />
                <span className="sr-only">Loading globe</span>
              </div>
            )}
            <Suspense fallback={null}>
              <div
                className="absolute inset-0"
                role="img"
                aria-label={`Globe: ${combined ? combinedTitle(combined) : def.total(count)}. Use ${geoMode ? 'Find a place' : 'Find a country'} for the full list.`}
              >
                <GlobeCanvas
                  ref={handle}
                  account={account}
                  quality={effectiveQuality}
                  onQuality={onQuality}
                  highlights={highlights}
                  regionHighlights={regionHighlights}
                  regionMarkers={regionMarkers}
                  regionApproximate={regionApproximate}
                  origin={originLayer}
                  color={color}
                  selected={selectedA3}
                  selection={selection}
                  inline={!expanded}
                  onSelect={onSelect}
                  onStatus={setStatus}
                  reduceMotion={reduceMotion}
                />
              </div>
            </Suspense>
            {status === 'lost' && <p className="absolute inset-x-0 top-2 text-center type-caption" role="status">Restoring the globe…</p>}
            {view && view.approximate.length > 0 && !failed && (
              <p
                className="pointer-events-none absolute bottom-2 left-2 flex max-w-[calc(100%-4.5rem)] items-center gap-1.5 rounded-full bg-background/90 px-2.5 py-1 text-[11px] leading-tight shadow-sm"
                data-testid="approx-legend"
              >
                <svg viewBox="0 0 12 12" className="h-3 w-3 shrink-0 rounded-sm" aria-hidden>
                  <rect width="12" height="12" fill={color} />
                  <path d="M-3 9 L9 -3 M0 15 L15 0 M6 15 L15 6" stroke="hsl(var(--background))" strokeWidth="2.2" opacity="0.75" />
                </svg>
                <span className="truncate">Hatched: approximate area · {view.approximate.map((p) => p.name).join(', ')}</span>
              </p>
            )}
            <div className="absolute bottom-2 right-2 flex flex-col gap-1.5 sm:right-0">
              <FloatButton label="Zoom in" onClick={() => handle.current?.zoomBy(0.75)}><Plus className="h-4 w-4" /></FloatButton>
              <FloatButton label="Zoom out" onClick={() => handle.current?.zoomBy(1.33)}><Minus className="h-4 w-4" /></FloatButton>
              <FloatButton label="Reset view" onClick={() => { setPicked(null); handle.current?.reset(); }}><RotateCcw className="h-4 w-4" /></FloatButton>
              {!expanded && <FloatButton label="Expand globe" onClick={() => setExpanded(true)}><Maximize2 className="h-4 w-4" /></FloatButton>}
            </div>
          </div>
          {!expanded && (
            <p className="px-4 type-caption sm:px-0">Drag to turn the globe, pinch or use + and − to zoom, tap a place. Scroll the page from outside the globe. <button type="button" className="underline underline-offset-2" onClick={() => setListOpen(true)}>{geoMode ? 'All places' : 'All countries'}</button></p>
          )}
        </div>
      )}

      {combined ? (
        <>
          <CombinedPlaceSheet
            open={detailOpen}
            onOpenChange={(o) => { setDetailOpen(o); if (!o) setPicked(null); }}
            place={(pickedPlace as GeoCombinedPlace | null) ?? null}
            a3={pickedA3}
            onOpenEntry={onOpenEntry}
          />
          <CombinedPlaceListSheet
            open={listOpen}
            onOpenChange={setListOpen}
            view={combined}
            onPickPlace={(wp) => { setListOpen(false); openPlace(wp); }}
            onPickCountry={(a3) => { setListOpen(false); openCountry(a3); }}
          />
        </>
      ) : geoMode && singleView ? (
        <>
          <PlaceSheet
            open={detailOpen}
            onOpenChange={(o) => { setDetailOpen(o); if (!o) setPicked(null); }}
            place={pickedPlace}
            a3={pickedA3}
            def={geoDef!}
            listName={activeList?.name ?? null}
            available={available}
            onOpenEntry={onOpenEntry}
          />
          <PlaceListSheet
            open={listOpen}
            onOpenChange={setListOpen}
            view={singleView}
            def={geoDef!}
            onPickPlace={(wp) => { setListOpen(false); openPlace(wp); }}
            onPickCountry={(a3) => { setListOpen(false); openCountry(a3); }}
          />
        </>
      ) : (
        <>
          <CountrySheet
            open={detailOpen}
            onOpenChange={(o) => { setDetailOpen(o); if (!o) setPicked(null); }}
            a3={pickedA3}
            country={pickedA3 ? legacyCat.countries.get(PLACE_BY_A3.get(pickedA3)?.name ?? '') : undefined}
            category={catId as WorldCategoryId}
            available={legacyCat.available}
            onOpenEntry={onOpenEntry}
          />
          <CountryListSheet open={listOpen} onOpenChange={setListOpen} world={world} category={catId as WorldCategoryId} onPick={(a3) => { setListOpen(false); openCountry(a3); }} />
        </>
      )}
      {geoMode && (
        <ChoosePresetsSheet open={chooseOpen} onOpenChange={setChooseOpen} selected={several ?? [catId as GeoCategoryId]} onApply={(ids) => { setChooseOpen(false); choosePresets(ids); }} />
      )}
      <AppearanceSheet
        open={colorOpen} onOpenChange={setColorOpen} color={color} onChange={setColor}
        quality={loaded ?? effectiveQuality} qualityChosen={qualityChosen} onQuality={chooseQuality} globeAvailable={!failed}
      />
    </section>
  );
}

/** CP26: a place's details - what it is, how it's drawn, and the things behind it in this view. */
function PlaceSheet({ open, onOpenChange, place, a3, def, listName, available, onOpenEntry }: {
  open: boolean; onOpenChange: (o: boolean) => void; place: GeoWorldPlace | null; a3: string | null;
  def: GeoCategoryDef; listName: string | null; available: boolean; onOpenEntry?: (e: WorldEntry) => void;
}) {
  const p = place?.place;
  const title = p ? p.label : a3 ? PLACE_BY_A3.get(a3)?.name ?? 'Country' : 'Place';
  const done = place?.completed.length ?? 0;
  const saved = place?.saved.length ?? 0;
  const tracked = !!(a3 && NAME_BY_A3.has(a3));
  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      <SheetContent
        side="bottom"
        className="flex max-h-[52dvh] flex-col rounded-t-3xl px-4 pt-3 sm:mx-auto sm:max-w-lg"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        data-testid="country-sheet"
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetTitle className="text-xl">{title}</SheetTitle>
          <SheetDescription className="mt-1" data-testid="place-context">
            {[p?.typeLabel ?? (a3 ? 'Country' : null), def.label, listName].filter(Boolean).join(' · ')}
          </SheetDescription>
          {p?.kind === 'group' && (
            <p className="mt-2 type-caption" data-testid="place-basis">
              {p.basis}: {p.members?.join(', ')}.{' '}
              {def.id === 'travel' ? 'Choosing it doesn’t count as visiting each country.' : 'It shades the whole region, not a record of each country.'}
            </p>
          )}
          {p?.note && (
            <p className="mt-2 type-caption" data-testid="place-note">
              {p.noBoundary ? '' : 'Approximate area, drawn hatched on the globe. '}{p.note}
            </p>
          )}
          {!available ? (
            <p className="mt-4 text-sm text-muted-foreground">{def.fieldLabel} details aren’t available on this version yet.</p>
          ) : (
            <>
              <div className="mt-3 space-y-0.5">
                <p className="text-sm font-semibold" data-testid="country-done">{def.done(done)}</p>
                {saved > 0 && <p className="text-sm text-muted-foreground" data-testid="country-saved">{def.saved(saved)}</p>}
              </div>
              {done === 0 && saved === 0 && (
                <p className="mt-3 text-sm text-muted-foreground">
                  {p || tracked ? `Nothing here yet for ${def.label}.` : `${title} isn’t one of the countries Afiyeat counts.`}
                </p>
              )}
              {done === 0 && saved > 0 && <p className="mt-2 type-caption">Saved isn’t completed, so this isn’t highlighted yet.</p>}
              <EntryList title="Completed" entries={place?.completed ?? []} onOpenEntry={onOpenEntry} />
              <EntryList title="Saved for later" entries={place?.saved ?? []} onOpenEntry={onOpenEntry} />
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** CP26: the accessible way to every place in the view - including ones too small to tap - and every country. */
function PlaceListSheet({ open, onOpenChange, view, def, onPickPlace, onPickCountry }: {
  open: boolean; onOpenChange: (o: boolean) => void; view: GeoWorldView; def: GeoCategoryDef;
  onPickPlace: (wp: GeoWorldPlace) => void; onPickCountry: (a3: string) => void;
}) {
  const [q, setQ] = useState('');
  useEffect(() => { if (!open) setQ(''); }, [open]);
  const f = q.trim().toLowerCase();
  const mine = [...view.places.values()]
    .filter((wp) => !f || wp.place.label.toLowerCase().includes(f))
    .sort((a, b) => b.completed.length - a.completed.length || a.place.label.localeCompare(b.place.label));
  const countries = searchPlaces(q).filter((r) => !mine.some((wp) => wp.place.kind === 'country' && wp.place.countries[0] === r.a3));
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="flex h-[85dvh] flex-col rounded-t-3xl px-4 pt-3 sm:mx-auto sm:max-w-lg" data-testid="country-list-sheet">
        <SheetTitle className="text-xl">Places</SheetTitle>
        <SheetDescription className="mt-1">{def.label} · {def.total(view.count)}</SheetDescription>
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search places and countries" aria-label="Search places and countries" className="h-11 pl-9" data-testid="country-search" />
          {q && <button type="button" aria-label="Clear search" onClick={() => setQ('')} className="absolute right-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center"><X className="h-4 w-4" /></button>}
        </div>
        <ul className="mt-2 min-h-0 flex-1 divide-y overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]" data-testid="country-results">
          {mine.map((wp) => (
            <li key={wp.place.id}>
              <button type="button" className="flex min-h-12 w-full items-center gap-3 py-2 text-left active-press" onClick={() => onPickPlace(wp)} data-testid="place-row" data-id={wp.place.id}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{wp.place.label}</span>
                  <span className="block text-xs text-muted-foreground">{[wp.place.typeLabel, wp.completed.length ? def.done(wp.completed.length) : '', wp.saved.length ? def.saved(wp.saved.length) : ''].filter(Boolean).join(' · ')}</span>
                </span>
                {wp.completed.length > 0 && <Check className="h-4 w-4 shrink-0 text-primary" aria-label="Completed" />}
              </button>
            </li>
          ))}
          {mine.length > 0 && <li className="pt-3 pb-1 text-xs font-medium text-muted-foreground">All countries</li>}
          {countries.map((r) => (
            <li key={r.a3}>
              <button type="button" className="flex min-h-12 w-full items-center gap-3 py-2 text-left active-press" onClick={() => onPickCountry(r.a3)} data-testid="country-row" data-a3={r.a3}>
                <span className="min-w-0 flex-1 truncate text-sm">{r.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </SheetContent>
    </Sheet>
  );
}

/** CP26, without WebGL: the same places and details, as a list. */
function PlaceFallback({ view, def, onOpen }: { view: GeoWorldView; def: GeoCategoryDef; onOpen: (wp: GeoWorldPlace) => void }) {
  const rows = [...view.places.values()].sort((a, b) => b.completed.length - a.completed.length || a.place.label.localeCompare(b.place.label));
  return (
    <div data-testid="globe-fallback">
      <p className="type-caption">The 3D globe isn’t available on this device, so your places are listed instead.</p>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{def.empty}</p>
      ) : (
        <ul className="mt-2 divide-y border-y border-border">
          {rows.map((wp) => (
            <li key={wp.place.id}>
              <button type="button" className="flex min-h-12 w-full items-center gap-3 py-2 text-left active-press" onClick={() => onOpen(wp)} data-testid="fallback-row">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{wp.place.label}</span>
                  <span className="block text-xs text-muted-foreground">{[wp.completed.length ? def.done(wp.completed.length) : '', wp.saved.length ? def.saved(wp.saved.length) : ''].filter(Boolean).join(' · ')}</span>
                </span>
                {wp.completed.length > 0 && <Check className="h-4 w-4 shrink-0 text-primary" aria-label="Completed" />}
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-foreground active-press">
      {children}
    </button>
  );
}

function FloatButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button" aria-label={label} title={label} onClick={onClick}
      className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card/90 text-foreground shadow-sm backdrop-blur active-press"
    >
      {children}
    </button>
  );
}

/** A country's numbers for one category (counts only; nothing invented). */
function countsFor(c: WorldCountry | undefined) {
  return { done: c?.completed.length ?? 0, saved: c?.saved.length ?? 0 };
}

function EntryList({ title, entries, onOpenEntry }: { title: string; entries: WorldEntry[]; onOpenEntry?: (e: WorldEntry) => void }) {
  if (!entries.length) return null;
  return (
    <div className="mt-4">
      <h3 className="type-meta">{title}</h3>
      <ul className="mt-1 divide-y border-y border-border">
        {entries.map((e) => {
          const body = (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{e.name}</span>
                {e.status && <span className="block text-xs text-muted-foreground">{e.status}{e.copies > 1 ? ` · saved in ${e.copies} lists` : ''}</span>}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </>
          );
          return (
            <li key={e.key}>
              {onOpenEntry ? (
                <button type="button" className="flex min-h-11 w-full items-center gap-2 py-2 text-left active-press" onClick={() => onOpenEntry(e)} data-testid="world-entry">{body}</button>
              ) : (
                <Link to={e.path} className="flex min-h-11 items-center gap-2 py-2 active-press" data-testid="world-entry">{body}</Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function CountrySheet({ open, onOpenChange, a3, country, category, available, onOpenEntry }: {
  open: boolean; onOpenChange: (o: boolean) => void; a3: string | null; country: WorldCountry | undefined;
  category: WorldCategoryId; available: boolean; onOpenEntry?: (e: WorldEntry) => void;
}) {
  const def = categoryDef(category);
  const place = a3 ? PLACE_BY_A3.get(a3) : undefined;
  const { done, saved } = countsFor(country);
  const tracked = !!(a3 && NAME_BY_A3.has(a3));
  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      <SheetContent
        side="bottom"
        className="flex max-h-[48dvh] flex-col rounded-t-3xl px-4 pt-3 sm:mx-auto sm:max-w-lg"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        data-testid="country-sheet"
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetTitle className="text-xl">{place?.name ?? 'Country'}</SheetTitle>
          <SheetDescription className="mt-1">{def.label}</SheetDescription>
          {!available ? (
            <p className="mt-4 text-sm text-muted-foreground">{def.fieldLabel} details aren’t available on this version yet.</p>
          ) : (
            <>
              <div className="mt-3 space-y-0.5">
                <p className="text-sm font-semibold" data-testid="country-done">{def.done(done)}</p>
                {saved > 0 && <p className="text-sm text-muted-foreground" data-testid="country-saved">{def.saved(saved)}</p>}
              </div>
              {done === 0 && saved === 0 && (
                <p className="mt-3 text-sm text-muted-foreground">
                  {tracked ? `Nothing here yet for ${def.label}.` : `${place?.name ?? 'This place'} isn’t one of the countries Afiyeat counts.`}
                </p>
              )}
              {done === 0 && saved > 0 && <p className="mt-2 type-caption">Saved isn’t completed, so this country isn’t highlighted yet.</p>}
              <EntryList title="Completed" entries={country?.completed ?? []} onOpenEntry={onOpenEntry} />
              <EntryList title="Saved for later" entries={country?.saved ?? []} onOpenEntry={onOpenEntry} />
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** The accessible way into every country - including ones too small to tap - and search. */
function CountryListSheet({ open, onOpenChange, world, category, onPick }: {
  open: boolean; onOpenChange: (o: boolean) => void; world: WorldData; category: WorldCategoryId; onPick: (a3: string) => void;
}) {
  const [q, setQ] = useState('');
  const cat = world[category];
  const def = categoryDef(category);
  const results = useMemo(() => {
    const rows = searchPlaces(q);
    if (q.trim()) return rows;
    // Without a search: the person's countries first, then everything else.
    const withAny = rows.filter((r) => cat.countries.has(r.name));
    return [...withAny, ...rows.filter((r) => !cat.countries.has(r.name))];
  }, [q, cat]);
  useEffect(() => { if (!open) setQ(''); }, [open]);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="flex h-[85dvh] flex-col rounded-t-3xl px-4 pt-3 sm:mx-auto sm:max-w-lg" data-testid="country-list-sheet">
        <SheetTitle className="text-xl">Countries</SheetTitle>
        <SheetDescription className="mt-1">{def.label} · {def.total(cat.completedCountries.length)}</SheetDescription>
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search countries" aria-label="Search countries" className="h-11 pl-9" data-testid="country-search" />
          {q && <button type="button" aria-label="Clear search" onClick={() => setQ('')} className="absolute right-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center"><X className="h-4 w-4" /></button>}
        </div>
        <ul className="mt-2 min-h-0 flex-1 divide-y overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]" data-testid="country-results">
          {results.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">No country matches “{q}”.</li>}
          {results.map((r) => {
            const c = cat.countries.get(r.name);
            const { done, saved } = countsFor(c);
            return (
              <li key={r.a3}>
                <button type="button" className="flex min-h-12 w-full items-center gap-3 py-2 text-left active-press" onClick={() => onPick(r.a3)} data-testid="country-row" data-a3={r.a3}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{r.name}</span>
                    {(done > 0 || saved > 0) && (
                      <span className="block text-xs text-muted-foreground">{[done ? def.done(done) : '', saved ? def.saved(saved) : ''].filter(Boolean).join(' · ')}</span>
                    )}
                  </span>
                  {done > 0 && <Check className="h-4 w-4 shrink-0 text-primary" aria-label="Completed" />}
                </button>
              </li>
            );
          })}
        </ul>
      </SheetContent>
    </Sheet>
  );
}

/** Without WebGL: the same numbers and details, as a list. Never a flat map, never fewer facts. */
function CountryFallback({ world, category, onOpen }: { world: WorldData; category: WorldCategoryId; onOpen: (a3: string) => void }) {
  const cat = world[category];
  const def = categoryDef(category);
  const rows = [...cat.countries.values()].sort((a, b) => b.completed.length - a.completed.length || a.name.localeCompare(b.name));
  return (
    <div data-testid="globe-fallback">
      <p className="type-caption">The 3D globe isn’t available on this device, so your countries are listed instead.</p>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{def.empty}</p>
      ) : (
        <ul className="mt-2 divide-y border-y border-border">
          {rows.map((c) => (
            <li key={c.a3}>
              <button type="button" className="flex min-h-12 w-full items-center gap-3 py-2 text-left active-press" onClick={() => onOpen(c.a3)} data-testid="fallback-row">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{c.name}</span>
                  <span className="block text-xs text-muted-foreground">{[c.completed.length ? def.done(c.completed.length) : '', c.saved.length ? def.saved(c.saved.length) : ''].filter(Boolean).join(' · ')}</span>
                </span>
                {c.completed.length > 0 && <Check className="h-4 w-4 shrink-0 text-primary" aria-label="Completed" />}
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AppearanceSheet({ open, onOpenChange, color, onChange, quality, qualityChosen, onQuality, globeAvailable }: {
  open: boolean; onOpenChange: (o: boolean) => void; color: string; onChange: (hex: string | null) => void;
  quality: GlobeQuality; qualityChosen: boolean; onQuality: (q: GlobeQuality | null) => void; globeAvailable: boolean;
}) {
  const preset = HIGHLIGHT_SWATCHES.find((s) => s.hex.toUpperCase() === color.toUpperCase());
  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      <SheetContent side="bottom" className="rounded-t-3xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:mx-auto sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()} data-testid="color-sheet">
        <SheetTitle className="text-xl">Globe appearance</SheetTitle>
        <SheetDescription className="mt-1">How completed countries look. Only changes the look - never your counts.</SheetDescription>
        <h3 className="type-meta mt-4">Highlight colour</h3>
        <div role="radiogroup" aria-label="Highlight colour" className="mt-2 grid grid-cols-4 gap-3">
          {HIGHLIGHT_SWATCHES.map((s) => {
            const on = preset?.id === s.id;
            return (
              <button
                key={s.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(s.hex)} data-testid={`swatch-${s.id}`}
                className="flex flex-col items-center gap-1.5 rounded-xl py-1 active-press"
              >
                <span className={cn('relative flex h-11 w-11 items-center justify-center rounded-full border border-black/10', on && 'ring-2 ring-foreground ring-offset-2 ring-offset-background')} style={{ backgroundColor: s.hex }}>
                  {on && <Check className="h-5 w-5 text-white drop-shadow" aria-hidden />}
                </span>
                <span className="text-xs">{s.label}</span>
              </button>
            );
          })}
          <label className="flex cursor-pointer flex-col items-center gap-1.5 rounded-xl py-1" data-testid="swatch-custom">
            <span className={cn('relative flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border border-black/10 bg-[conic-gradient(#c77549,#c9962e,#3f7a55,#4f78a6,#8a79b8,#c46a7e,#c77549)]', !preset && 'ring-2 ring-foreground ring-offset-2 ring-offset-background')}>
              {!preset && <span className="h-6 w-6 rounded-full border-2 border-white" style={{ backgroundColor: color }} aria-hidden />}
              <input type="color" value={color.toLowerCase()} onChange={(e) => onChange(e.target.value)} aria-label="Custom colour" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
            </span>
            <span className="text-xs">Custom</span>
          </label>
        </div>
        <div className="mt-4 flex items-center justify-between">
          <Palette className="h-4 w-4 text-muted-foreground" aria-hidden />
          <Button variant="ghost" className="min-h-11" onClick={() => onChange(null)} disabled={color.toUpperCase() === DEFAULT_HIGHLIGHT} data-testid="color-reset">
            Reset to Terracotta
          </Button>
        </div>
        {globeAvailable && (
          <>
            <h3 className="type-meta mt-2">Terrain detail</h3>
            <div role="radiogroup" aria-label="Terrain detail" className="mt-2 grid grid-cols-2 gap-2">
              {(['standard', 'high'] as const).map((q) => (
                <button
                  key={q} type="button" role="radio" aria-checked={quality === q} onClick={() => onQuality(q)} data-testid={`quality-${q}`}
                  className={cn('min-h-12 rounded-xl border px-3 py-2 text-left active-press', quality === q ? 'border-foreground' : 'border-border')}
                >
                  <span className="block text-sm font-medium">{q === 'standard' ? 'Standard' : 'High'}</span>
                  <span className="block text-xs text-muted-foreground">{q === 'standard' ? 'Lighter on memory' : 'Sharper close up'} · ~{QUALITY_GPU_MB[q]} MB</span>
                </button>
              ))}
            </div>
            {qualityChosen && (
              <Button variant="ghost" className="mt-1 min-h-11 px-0" onClick={() => onQuality(null)} data-testid="quality-auto">Use the default for this device</Button>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

export default MyWorld;

// ---------------------------------------------------------------------------------------- CP26.2

const VISIT_LABEL = 'Where you’ve been';
const ORIGIN_LABEL = 'Where things come from';

/** "Travel, Cuisines and Wines" */
function combinedTitle(view: GeoCombinedView) {
  const names = view.parts.map((p) => p.def.label);
  return names.length === GEO_CATEGORIES.length ? 'All presets' : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';
}

/**
 * CP26.2: which presets the globe shows. A tap shows one preset (with its own lists, counts and map, as
 * before); All shows every preset; Choose several picks any combination. Places visited (Travel) and origins
 * (Cuisines, Coffee, Wines, Beers, Drinks) are grouped apart.
 */
function PresetChips({ selected, onOne, onAll, onChoose }: {
  selected: GeoCategoryId[]; onOne: (id: GeoCategoryId) => void; onAll: () => void; onChoose: () => void;
}) {
  const all = selected.length === GEO_CATEGORIES.length;
  const chip = (on: boolean) => cn(
    'h-9 shrink-0 rounded-full border px-3 text-sm font-medium active-press',
    on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground',
  );
  const group = (kind: 'visit' | 'origin') => GEO_CATEGORIES.filter((c) => c.kind === kind);
  // The newly selected chip settles in like every other pill row (CP23); one observer per level of chips.
  const rowMotion = useSelectionMotion<HTMLDivElement>();
  const visitMotion = useSelectionMotion<HTMLSpanElement>();
  const originMotion = useSelectionMotion<HTMLSpanElement>();
  return (
    <div className="space-y-1.5" role="group" aria-label="Show on the globe" data-testid="world-presets">
      <div ref={rowMotion} data-motion-chips="" className="-mx-4 flex items-center gap-1.5 scroll-x px-4 pb-0.5 sm:mx-0 sm:px-0">
        <button type="button" className={chip(all)} aria-pressed={all} onClick={onAll} data-testid="world-tab-all">All</button>
        {(['visit', 'origin'] as const).map((kind) => (
          <span key={kind} ref={kind === 'visit' ? visitMotion : originMotion} data-motion-chips="" className="flex shrink-0 items-center gap-1.5" data-kind={kind}>
            <span className="ml-1 shrink-0 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{kind === 'visit' ? 'Been' : 'From'}</span>
            {group(kind).map((c) => {
              const on = selected.includes(c.id);
              return (
                <button key={c.id} type="button" className={chip(on && !all)} aria-pressed={on} onClick={() => onOne(c.id)} data-testid={`world-tab-${c.id}`}
                  data-state={on && selected.length === 1 ? 'active' : 'inactive'}
                  aria-label={`${c.label} (${kind === 'visit' ? 'places visited' : 'origins'})`}>
                  {c.label}
                </button>
              );
            })}
          </span>
        ))}
        <button type="button" className={chip(selected.length > 1 && !all)} onClick={onChoose} data-testid="world-choose">Choose several…</button>
      </div>
    </div>
  );
}

/** CP26.2: pick any combination of presets (at least one). */
function ChoosePresetsSheet({ open, onOpenChange, selected, onApply }: {
  open: boolean; onOpenChange: (o: boolean) => void; selected: GeoCategoryId[]; onApply: (ids: GeoCategoryId[]) => void;
}) {
  const [draft, setDraft] = useState<GeoCategoryId[]>(selected);
  useEffect(() => { if (open) setDraft(selected); }, [open, selected]);
  const toggle = (id: GeoCategoryId) => setDraft((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]));
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-3xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:mx-auto sm:max-w-lg" data-testid="world-choose-sheet">
        <SheetTitle className="text-xl">Show on the globe</SheetTitle>
        <SheetDescription className="mt-1">Each preset is counted on its own. Places you’ve been and where things come from are drawn in different colours.</SheetDescription>
        {(['visit', 'origin'] as const).map((kind) => (
          <fieldset key={kind} className="mt-4">
            <legend className="text-sm font-semibold">{kind === 'visit' ? VISIT_LABEL : ORIGIN_LABEL}</legend>
            <div className="mt-1 divide-y">
              {GEO_CATEGORIES.filter((c) => c.kind === kind).map((c) => (
                <label key={c.id} className="flex min-h-12 items-center gap-3 py-2 text-sm">
                  <input type="checkbox" className="h-5 w-5 accent-[hsl(var(--primary))]" checked={draft.includes(c.id)} onChange={() => toggle(c.id)} data-testid={`world-choose-${c.id}`} />
                  <span className="flex-1">{c.label}<span className="block text-xs text-muted-foreground">{c.fieldLabel}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <div className="mt-4 flex gap-2">
          <Button type="button" variant="outline" className="flex-1" onClick={() => setDraft(GEO_CATEGORIES.map((c) => c.id))}>Select all</Button>
          <Button type="button" className="flex-1" disabled={draft.length === 0} onClick={() => onApply(draft)} data-testid="world-choose-apply">Show</Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** CP26.2: the counts of a combined view - one line per preset, places visited and origins apart. Never a sum. */
function CombinedSummary({ view, mixed, color, originColor }: { view: GeoCombinedView; mixed: boolean; color: string; originColor: string }) {
  const kinds = (['visit', 'origin'] as const).map((kind) => ({ kind, parts: view.parts.filter((p) => p.def.kind === kind) })).filter((k) => k.parts.length);
  return (
    <div aria-live="polite" className="space-y-2" data-testid="world-combined">
      {kinds.map(({ kind, parts }) => (
        <div key={kind} data-kind={kind}>
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: mixed && kind === 'origin' ? originColor : color }} aria-hidden />
            {kind === 'visit' ? VISIT_LABEL : ORIGIN_LABEL}
          </p>
          <ul className="mt-0.5 space-y-0.5">
            {parts.map(({ def, view: v }) => (
              <li key={def.id} className="type-meta" data-testid={`world-count-${def.id}`}>
                <span className="font-medium text-foreground">{def.label}</span> · {def.total(v.count)}
                {def.id === 'travel' && v.regions > 0 ? ` · ${v.regions} ${v.regions === 1 ? 'region' : 'regions'}` : ''}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p className="type-caption">
        {mixed
          ? 'Places you’ve been and where things come from are drawn in different colours and never added together: a Japanese restaurant shades Japan as a cuisine, not a place visited.'
          : 'Each preset is counted on its own; nothing here is added together.'}
      </p>
      {view.approximate.length > 0 && <p className="type-caption">Approximate area, drawn hatched: {view.approximate.map((p) => p.name).join(', ')}.</p>}
      {view.unshaded.length > 0 && <p className="type-caption">No map boundary for {view.unshaded.map((p) => p.name).join(', ')}: listed, not shaded.</p>}
    </div>
  );
}

/** CP26.2: a place in a combined view - each preset's things there, visits and origins apart. */
function CombinedPlaceSheet({ open, onOpenChange, place, a3, onOpenEntry }: {
  open: boolean; onOpenChange: (o: boolean) => void; place: GeoCombinedPlace | null; a3: string | null; onOpenEntry?: (e: WorldEntry) => void;
}) {
  const p = place?.place;
  const title = p ? p.label : a3 ? PLACE_BY_A3.get(a3)?.name ?? 'Country' : 'Place';
  const parts = place?.parts ?? [];
  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      <SheetContent
        side="bottom"
        className="flex max-h-[52dvh] flex-col rounded-t-3xl px-4 pt-3 sm:mx-auto sm:max-w-lg"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        data-testid="country-sheet"
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetTitle className="text-xl">{title}</SheetTitle>
          <SheetDescription className="mt-1" data-testid="place-context">{[p?.typeLabel ?? (a3 ? 'Country' : null), 'Several presets'].filter(Boolean).join(' · ')}</SheetDescription>
          {p?.note && <p className="mt-2 type-caption" data-testid="place-note">{p.noBoundary ? '' : 'Approximate area, drawn hatched on the globe. '}{p.note}</p>}
          {parts.length === 0 && <p className="mt-3 text-sm text-muted-foreground">Nothing here yet for the presets shown.</p>}
          {(['visit', 'origin'] as const).map((kind) => {
            const here = parts.filter((x) => x.def.kind === kind);
            if (!here.length) return null;
            return (
              <section key={kind} className="mt-3" data-kind={kind} aria-label={kind === 'visit' ? VISIT_LABEL : ORIGIN_LABEL}>
                <p className="type-label">{kind === 'visit' ? VISIT_LABEL : ORIGIN_LABEL}</p>
                {here.map((x) => (
                  <div key={x.def.id} className="mt-1.5" data-testid={`place-part-${x.def.id}`}>
                    <p className="text-sm font-semibold">{x.def.label} · {x.def.done(x.completed.length)}</p>
                    {x.saved.length > 0 && <p className="text-sm text-muted-foreground">{x.def.saved(x.saved.length)}</p>}
                    <EntryList title="Completed" entries={x.completed} onOpenEntry={onOpenEntry} />
                    <EntryList title="Saved for later" entries={x.saved} onOpenEntry={onOpenEntry} />
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      </SheetContent>
    </Sheet>
  );
}

const partsLine = (wp: GeoCombinedPlace) => wp.parts.map((x) => `${x.def.label}: ${x.completed.length ? x.def.done(x.completed.length) : x.def.saved(x.saved.length)}`).join(' · ');

/** CP26.2: every place in a combined view, and every country. */
function CombinedPlaceListSheet({ open, onOpenChange, view, onPickPlace, onPickCountry }: {
  open: boolean; onOpenChange: (o: boolean) => void; view: GeoCombinedView;
  onPickPlace: (wp: GeoCombinedPlace) => void; onPickCountry: (a3: string) => void;
}) {
  const [q, setQ] = useState('');
  useEffect(() => { if (!open) setQ(''); }, [open]);
  const f = q.trim().toLowerCase();
  const mine = [...view.places.values()]
    .filter((wp) => !f || wp.place.label.toLowerCase().includes(f))
    .sort((a, b) => b.completed.length - a.completed.length || a.place.label.localeCompare(b.place.label));
  const countries = searchPlaces(q).filter((r) => !mine.some((wp) => wp.place.kind === 'country' && wp.place.countries[0] === r.a3));
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="flex h-[85dvh] flex-col rounded-t-3xl px-4 pt-3 sm:mx-auto sm:max-w-lg" data-testid="country-list-sheet">
        <SheetTitle className="text-xl">Places</SheetTitle>
        <SheetDescription className="mt-1">{combinedTitle(view)}</SheetDescription>
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search places and countries" aria-label="Search places and countries" className="h-11 pl-9" data-testid="country-search" />
        </div>
        <ul className="mt-2 min-h-0 flex-1 divide-y overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]" data-testid="country-results">
          {mine.map((wp) => (
            <li key={wp.place.id}>
              <button type="button" className="flex min-h-12 w-full items-center gap-3 py-2 text-left active-press" onClick={() => onPickPlace(wp)} data-testid="place-row" data-id={wp.place.id}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{wp.place.label}</span>
                  <span className="block text-xs text-muted-foreground">{[wp.place.typeLabel, partsLine(wp)].join(' · ')}</span>
                </span>
                {wp.completed.length > 0 && <Check className="h-4 w-4 shrink-0 text-primary" aria-label="Completed" />}
              </button>
            </li>
          ))}
          {mine.length > 0 && <li className="pt-3 pb-1 text-xs font-medium text-muted-foreground">All countries</li>}
          {countries.map((r) => (
            <li key={r.a3}>
              <button type="button" className="flex min-h-12 w-full items-center gap-3 py-2 text-left active-press" onClick={() => onPickCountry(r.a3)} data-testid="country-row" data-a3={r.a3}>
                <span className="min-w-0 flex-1 truncate text-sm">{r.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </SheetContent>
    </Sheet>
  );
}

/** CP26.2, without WebGL: a combined view as a list. */
function CombinedFallback({ view, onOpen }: { view: GeoCombinedView; onOpen: (wp: GeoCombinedPlace) => void }) {
  const rows = [...view.places.values()].sort((a, b) => b.completed.length - a.completed.length || a.place.label.localeCompare(b.place.label));
  return (
    <div data-testid="globe-fallback">
      <p className="type-caption">The 3D globe isn’t available on this device, so your places are listed instead.</p>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">Nothing yet for the presets shown.</p>
      ) : (
        <ul className="mt-2 divide-y border-y border-border">
          {rows.map((wp) => (
            <li key={wp.place.id}>
              <button type="button" className="flex min-h-12 w-full items-center gap-3 py-2 text-left active-press" onClick={() => onOpen(wp)} data-testid="fallback-row">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{wp.place.label}</span>
                  <span className="block text-xs text-muted-foreground">{partsLine(wp)}</span>
                </span>
                {wp.completed.length > 0 && <Check className="h-4 w-4 shrink-0 text-primary" aria-label="Completed" />}
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
