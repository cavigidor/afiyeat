import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@/lib/screenQuery';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bookmark, BookmarkPlus, List as ListIcon, LocateFixed, Map as MapIcon, MapPin, RotateCw, Search, X } from 'lucide-react';
import { Navbar } from '@/components/layout/Navbar';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/contexts/AuthContext';
import { PlaceMap, type MapController, type MapPoint, type MapViewport } from '@/components/maps/PlaceMap';
import { FilterChips } from '@/components/explore/FilterChips';
import { PlacePreview } from '@/components/explore/PlacePreview';
import { QuickSaveSheet } from '@/components/explore/QuickSaveSheet';
import { savedKeysFor, type QuickSaveItem } from '@/lib/quickSave';
import { categoryWords, type ExploreMapItem } from '@/lib/exploreItems';
import { ListDiscovery } from '@/components/explore/ListDiscovery';
import { AfiyeatPicksPill } from '@/components/picks/OfficialCollections';
import { PlaceDetailSheet } from '@/components/explore/PlaceDetailSheet';
import { AddExplorePlaceDialog } from '@/components/explore/AddExplorePlaceDialog';
import type { ExplorePlace } from '@/components/explore/ExplorePlaceCard';
import { LocationDeniedDialog } from '@/components/shared/LocationDeniedDialog';
import { grantedLocationKey, useGrantedLocation } from '@/hooks/useGrantedLocation';
import { useLocationPermission } from '@/hooks/useLocationPermission';
import { exploreKeys, fetchDiscoveryPlaces, type DiscoveryPlace } from '@/lib/discovery';
import { ALL_PLACES, explorePath, filterById, filterFromSearch, matchesFilter, type ExploreFilter, type ExploreFilterId } from '@/lib/exploreFilters';
import { areaName, inRegion, movedEnough, regionKey, resolveMapFeature, searchMap, searchPoisInRegion, type MapFeature, type MapPlace, type MapRegion } from '@/lib/mapSearch';
import { useMapFeatureSelection } from '@/hooks/useMapFeatureSelection';
import { featureSaveNote } from '@/lib/mapFeatures';
import { useLiveLocation } from '@/hooks/useLiveLocation';
import { fetchMySaved, savedForFilter, type SavedEntry } from '@/lib/mySaved';
import { cn } from '@/lib/utils';
import { ExploreSkeleton } from '@/components/loading/LoadStates';

const PIN = 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z';
const STAR = 'M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z';
const BOOKMARK = 'M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2z';

/** Too far out to search usefully (Apple returns a thin, arbitrary sample). */
const MAX_SEARCH_SPAN = 1.5;
/** A neighbourhood-sized first view. */
const NEAR_SPAN = 0.04;
/** The whole continental US, when there is nowhere better to start. */
const NOWHERE: MapRegion = { lat: 39.5, lng: -98.35, latDelta: 28, lngDelta: 50 };

/** Which community (Afiyeat) places belong under a map chip; food, coffee and bars can be told apart today. */
function communityMatches(filter: ExploreFilter, p: DiscoveryPlace): boolean {
  if (filter.id === 'all') return true;
  if (filter.id === 'restaurants') return p.classification.categories.includes('food');
  if (filter.id === 'coffee_shops') return p.classification.categories.includes('coffee');
  if (filter.id === 'bars_nightlife') return p.classification.categories.includes('drinks');
  return false;
}

const norm = (s: string) => s.trim().toLowerCase();
const near = (a: { latitude: number | null; longitude: number | null }, lat: number, lng: number) =>
  a.latitude != null && a.longitude != null && Math.abs(a.latitude - lat) < 0.0015 && Math.abs(a.longitude - lng) < 0.0015;

/** The region that frames a set of pins. */
function boundsOf(items: { latitude: number; longitude: number }[]): MapRegion | null {
  if (!items.length) return null;
  const lats = items.map((i) => i.latitude);
  const lngs = items.map((i) => i.longitude);
  const pad = 1.4;
  return {
    lat: (Math.min(...lats) + Math.max(...lats)) / 2,
    lng: (Math.min(...lngs) + Math.max(...lngs)) / 2,
    latDelta: Math.max(0.01, (Math.max(...lats) - Math.min(...lats)) * pad),
    lngDelta: Math.max(0.01, (Math.max(...lngs) - Math.min(...lngs)) * pad),
  };
}

const quickItemFrom = (i: ExploreMapItem): QuickSaveItem => ({
  name: i.name,
  appleId: i.appleId,
  address: i.address,
  latitude: i.latitude,
  longitude: i.longitude,
  category: i.category,
  presetKey: i.saved.length && !i.fromApple && !i.community ? i.saved[0].presetKey : null,
});

const detailsPlace = (q: QuickSaveItem): ExplorePlace => ({
  place_id: q.appleId ?? `${q.name}:${q.latitude},${q.longitude}`,
  apple_place_id: q.appleId,
  name: q.name,
  address: q.address,
  latitude: q.latitude,
  longitude: q.longitude,
  category: q.category,
  price_level: null,
  avg_rating: null,
  rating_count: 0,
  contributor_count: 0,
});

const toExplorePlace = (i: ExploreMapItem): ExplorePlace =>
  i.community ?? {
    place_id: i.appleId ?? i.id,
    apple_place_id: i.appleId,
    name: i.name,
    address: i.address,
    latitude: i.latitude,
    longitude: i.longitude,
    category: i.category,
    price_level: null,
    avg_rating: null,
    rating_count: 0,
    contributor_count: 0,
  };

/**
 * Explore (CP3): the app's main screen. A large Apple Map for places you go to (All Places, Restaurants,
 * Coffee Shops, Stores, Travel) and a searchable list for everything else (Movies, Books, Wines...), one
 * chip per list preset. The map is created once and kept while chips change; results come from one
 * Apple search per area and chip, made when the area is first shown, when the person taps Search this
 * area, or when they search - never on every pan. It works without location: the person can search a
 * city or neighbourhood instead.
 */
export default function Explore() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [filterId, setFilterId] = useState<ExploreFilterId>('all');
  const filter = filterById(filterId) ?? ALL_PLACES;
  const filterIdRef = useRef(filterId);
  filterIdRef.current = filterId;
  const isMap = filter.view === 'map';

  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState<MapRegion | null>(null);
  const [areaLabel, setAreaLabel] = useState<string | null>(null);
  const [viewport, setViewport] = useState<MapRegion | null>(null);
  const [textResults, setTextResults] = useState<{ query: string; places: MapPlace[] } | null>(null);
  const [searchState, setSearchState] = useState<{ busy: boolean; message: string | null }>({ busy: false, message: null });
  const [savedOnly, setSavedOnly] = useState(false);
  const [resultsView, setResultsView] = useState<'map' | 'list'>('map');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addTarget, setAddTarget] = useState<ExplorePlace | null>(null);
  const [quickItem, setQuickItem] = useState<QuickSaveItem | null>(null);
  // The chip the save form starts from: the current chip, or All Places for a tapped point of interest
  // that isn't in the current chip's categories (its own category picks the list type).
  const [quickFilterId, setQuickFilterId] = useState<ExploreFilterId>('all');
  // CP25: an Apple point of interest tapped on the map itself (not one of our pins), identified through
  // PlaceLookup.getPlace(annotation). Memory only; stale answers are dropped (useMapFeatureSelection).
  const featureSel = useMapFeatureSelection(resolveMapFeature);
  const feature = featureSel.selection?.feature ?? null;
  const featureStatus = featureSel.selection?.status ?? null;
  const featurePlace = featureSel.selection?.place ?? null;
  const clearFeature = featureSel.clear;
  // CP25: the last position from the recenter button, and a key that (re)starts following the device
  // once the person has allowed location there.
  const [lastFix, setLastFix] = useState<{ latitude: number; longitude: number } | null>(null);
  const [watchKey, setWatchKey] = useState(0);
  // Every map search gets a number; a response for an older one (after a chip change, a clear or a newer
  // search) is dropped, so it can never overwrite what's on screen now.
  const searchSeq = useRef(0);
  const [communityTarget, setCommunityTarget] = useState<ExplorePlace | null>(null);
  const [locationDeniedOpen, setLocationDeniedOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const started = useRef(false);
  const mapRef = useRef<MapController | null>(null);
  // Nothing selected: neither one of our pins nor a tapped Apple point of interest.
  const deselect = useCallback(() => {
    setSelectedId(null);
    clearFeature();
    mapRef.current?.clearSelection?.();
  }, [clearFeature]);
  const { requestLocation } = useLocationPermission();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth');
  }, [user, authLoading, navigate]);

  // Follow the URL while Explore is showing (it stays mounted under other tabs).
  useEffect(() => {
    if (location.pathname !== '/explore') return;
    const params = new URLSearchParams(location.search);
    // Pre-CP3 links: community lists moved to Lists -> Discover, recipes to their own screen.
    if (params.get('c') === 'lists') {
      const q = params.get('q');
      navigate(`/my-lists?tab=discover${q ? `&q=${encodeURIComponent(q)}` : ''}`, { replace: true });
      return;
    }
    if (params.get('c') === 'food' && params.get('tab') === 'recipes') {
      navigate('/recipes', { replace: true });
      return;
    }
    const f = filterFromSearch(location.search);
    if (f) setFilterId(f);
  }, [location.pathname, location.search, navigate]);

  const chooseFilter = (id: ExploreFilterId) => {
    searchSeq.current += 1;
    deselect();
    setTextResults(null);
    setSearchState({ busy: false, message: null });
    setQuery('');
    setFilterId(id);
    navigate(explorePath(id), { replace: true });
  };

  // ---------------------------------------------------------------- data
  const { data: granted = null, isFetched: locationKnown } = useGrantedLocation(!!user, user?.id ?? null);
  const saved = useQuery({ queryKey: ['explore-my-saved', user?.id], queryFn: () => fetchMySaved(user!.id), enabled: !!user, staleTime: 60_000 });
  const savedEntries = useMemo(() => saved.data ?? [], [saved.data]);
  const community = useQuery({
    queryKey: exploreKeys.places('all', user?.id),
    queryFn: () => fetchDiscoveryPlaces('all'),
    enabled: !!user && isMap,
    staleTime: 5 * 60_000,
  });

  // CP25: the "you are here" dot follows the device only while the Explore map itself is on screen (not
  // the list view, another chip's list, another tab) and the app is in the foreground, and only once
  // location is allowed (never prompts; the recenter button is the only place that asks). Coming back
  // re-checks permission silently; if it was withdrawn, or the account changes, every position is dropped.
  const account = user?.id ?? null;
  const mapOnScreen = !!user && location.pathname === '/explore' && isMap && resultsView === 'map';
  const live = useLiveLocation(mapOnScreen, watchKey, account);
  useEffect(() => {
    if (live.allowed !== false) return;
    setLastFix(null);
    queryClient.setQueryData(grantedLocationKey(account), null);
  }, [live.allowed, account, queryClient]);
  // A different account starts with no position of the previous one.
  const fixAccount = useRef(account);
  useEffect(() => {
    if (fixAccount.current === account) return;
    fixAccount.current = account;
    setLastFix(null);
  }, [account]);
  const userLocation = live.allowed === false
    ? null
    : live.coords ?? (lastFix && fixAccount.current === account ? lastFix : null) ?? (granted ? { latitude: granted.lat, longitude: granted.lng } : null);


  const poi = useQuery({
    queryKey: ['explore-poi', filter.id, searched ? regionKey(searched) : null],
    queryFn: () => searchPoisInRegion(filter.poiCategories, searched!),
    enabled: !!user && isMap && !!searched && !textResults && !savedOnly && searched.latDelta <= MAX_SEARCH_SPAN,
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
    retry: 0,
  });

  const area = useQuery({
    queryKey: ['explore-area-name', searched ? regionKey(searched) : null],
    queryFn: () => areaName(searched!),
    enabled: !!searched && !areaLabel && searched.latDelta <= MAX_SEARCH_SPAN,
    staleTime: 30 * 60_000,
    retry: 0,
  });

  // ------------------------------------------------------------- start
  const goTo = useCallback((region: MapRegion, label: string | null) => {
    searchSeq.current += 1;
    mapRef.current?.setRegion(region, true);
    setSearched(region);
    setViewport(region);
    setAreaLabel(label);
    setTextResults(null);
    deselect();
  }, [deselect]);

  // Where the map first looks: the person's location if they've already allowed it (no prompt on
  // launch), else around what they've saved, else around places on Afiyeat, else the whole country with
  // a hint to search or locate.
  useEffect(() => {
    if (started.current || !mapReady || !locationKnown) return;
    if (granted) {
      started.current = true;
      goTo({ lat: granted.lat, lng: granted.lng, latDelta: NEAR_SPAN, lngDelta: NEAR_SPAN }, null);
      return;
    }
    if (!saved.isFetched || (isMap && !community.isFetched && !community.isError)) return;
    started.current = true;
    const located = savedEntries.filter((e): e is SavedEntry & { latitude: number; longitude: number } => e.latitude != null && e.longitude != null);
    const pool = located.length
      ? located
      : (community.data ?? []).filter((p): p is DiscoveryPlace & { latitude: number; longitude: number } => p.latitude != null && p.longitude != null);
    const around = boundsOf(pool);
    if (around && around.latDelta <= MAX_SEARCH_SPAN) goTo(around, null);
    else {
      mapRef.current?.setRegion(NOWHERE, false);
      setViewport(NOWHERE);
    }
  }, [mapReady, locationKnown, granted, saved.isFetched, savedEntries, community.isFetched, community.isError, community.data, isMap, goTo]);

  // ------------------------------------------------------------- items
  const savedLookup = useMemo(() => {
    const byApple = new Map<string, SavedEntry[]>();
    for (const e of savedEntries) if (e.appleId) byApple.set(e.appleId, [...(byApple.get(e.appleId) ?? []), e]);
    return (appleId: string | null, name: string, lat: number, lng: number) =>
      (appleId && byApple.get(appleId)) ||
      savedEntries.filter((e) => norm(e.name) === norm(name) && near(e, lat, lng));
  }, [savedEntries]);

  const items = useMemo<ExploreMapItem[]>(() => {
    if (!isMap) return [];
    if (savedOnly) {
      return savedForFilter(savedEntries, filter.id)
        .filter((e): e is SavedEntry & { latitude: number; longitude: number } => e.latitude != null && e.longitude != null)
        .map((e) => ({
          id: `saved:${e.key}`, name: e.name, category: null, address: e.address, latitude: e.latitude, longitude: e.longitude,
          appleId: e.appleId, fromApple: false, community: null, saved: [e],
        }));
    }
    const apple = textResults?.places ?? poi.data ?? [];
    const communityHere = searched
      ? (community.data ?? []).filter((p) => communityMatches(filter, p) && inRegion(searched, p.latitude, p.longitude))
      : [];
    const byApple = new Map(communityHere.filter((p) => p.apple_place_id).map((p) => [p.apple_place_id!, p]));
    const used = new Set<string>();
    const out: ExploreMapItem[] = apple.map((p) => {
      const c = (p.appleId && byApple.get(p.appleId)) || null;
      if (c) used.add(c.place_id);
      return { ...p, fromApple: true, community: c, saved: savedLookup(p.appleId, p.name, p.latitude, p.longitude) };
    });
    // Afiyeat places in this area that Apple's sample didn't include (text search shows only its matches).
    if (!textResults) {
      for (const c of communityHere) {
        if (used.has(c.place_id) || c.latitude == null || c.longitude == null) continue;
        out.push({
          id: `afiyeat:${c.place_id}`, name: c.name, category: c.category, address: c.address, latitude: c.latitude, longitude: c.longitude,
          appleId: c.apple_place_id ?? null, fromApple: false, community: c, saved: savedLookup(c.apple_place_id ?? null, c.name, c.latitude, c.longitude),
        });
      }
    }
    return out;
  }, [isMap, savedOnly, savedEntries, filter, textResults, poi.data, searched, community.data, savedLookup]);

  // CP25: a tapped Apple point of interest, shown like a pin: Apple's details, what you saved there, and
  // anything Afiyeat members shared about it.
  const featureItem = useMemo<ExploreMapItem | null>(() => {
    if (!feature) return null;
    const d = featurePlace;
    const c = feature.appleId ? (community.data ?? []).find((p) => p.apple_place_id === feature.appleId) ?? null : null;
    return {
      id: `feature:${feature.appleId ?? `${feature.latitude},${feature.longitude}`}`,
      name: feature.name,
      category: feature.category ?? d?.category ?? null,
      address: d?.address ?? null,
      latitude: feature.latitude,
      longitude: feature.longitude,
      appleId: feature.appleId,
      fromApple: true,
      community: c,
      saved: savedLookup(feature.appleId, feature.name, feature.latitude, feature.longitude),
    };
  }, [feature, featurePlace, community.data, savedLookup]);

  const selected = items.find((i) => i.id === selectedId) ?? featureItem;
  const saveNote = !selectedId && feature
    ? featureSaveNote({ appleId: feature.appleId, category: featureItem?.category ?? null, status: featureStatus ?? 'resolving' })
    : null;

  // A tapped point of interest is identified first (nothing can be saved meanwhile); a new tap replaces it.
  const selectFeature = (f: MapFeature, annotation: unknown) => {
    setSelectedId(null);
    featureSel.select(f, annotation);
  };
  // Once Apple has identified it: if that Place ID is already one of our pins (a search result, an Afiyeat
  // place or a saved marker), its existing preview opens instead - same place, one preview, no duplicate.
  useEffect(() => {
    if (featureStatus !== 'ready' || !feature?.appleId) return;
    const pin = items.find((i) => i.appleId === feature.appleId);
    if (pin) {
      clearFeature();
      setSelectedId(pin.id);
    }
  }, [featureStatus, feature?.appleId, items, clearFeature]);
  // Leaving Explore drops the tapped place and any answer still on its way.
  useEffect(() => {
    if (location.pathname !== '/explore') clearFeature();
  }, [location.pathname, clearFeature]);

  const openQuickSave = (item: ExploreMapItem) => {
    // A point of interest outside this chip's categories starts from its own category (All Places).
    // Our own pins were found under this chip, so they keep it.
    const tapped = item === featureItem;
    setQuickFilterId(tapped && filter.id !== 'all' && !matchesFilter(filter, item.category) ? 'all' : filter.id);
    setQuickItem(quickItemFrom(item));
  };

  const points = useMemo<MapPoint[]>(
    () =>
      items.map((i) => ({
        id: i.id,
        name: i.name,
        latitude: i.latitude,
        longitude: i.longitude,
        directions: false,
        dot: i.saved.length
          ? { background: 'hsl(var(--primary))', svgPath: BOOKMARK }
          : i.community
            // CP16: three kinds of pin, three colours and three glyphs - saved (brand green, bookmark),
            // community (gold, star) and everything else (slate blue, pin).
            ? { background: 'hsl(var(--star))', svgPath: STAR }
            : { background: '#3E5C76', svgPath: PIN },
      })),
    [items],
  );

  // Turning on Saved frames what's saved (it can be anywhere, not just this area).
  useEffect(() => {
    if (!savedOnly || !mapReady) return;
    const b = boundsOf(items);
    if (b) mapRef.current?.setRegion(b, true);
  }, [savedOnly, filter.id, mapReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // A hidden map can't measure itself; nudge it when the map comes back after a list chip.
  useEffect(() => {
    if (isMap && resultsView === 'map') requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }, [isMap, resultsView]);

  // ------------------------------------------------------------ actions
  const onViewportChange = (v: MapViewport) =>
    setViewport({ lat: v.center.lat, lng: v.center.lng, latDelta: (v.northEast.lat - v.center.lat) * 2, lngDelta: (v.northEast.lng - v.center.lng) * 2 });

  const searchThisArea = () => {
    const r = mapRef.current?.getRegion() ?? viewport;
    if (!r) return;
    searchSeq.current += 1;
    setSearched(r);
    setAreaLabel(null);
    setTextResults(null);
    deselect();
    setSearchState({ busy: false, message: null });
  };

  const locateMe = async () => {
    searchSeq.current += 1;
    setLocating(true);
    const asked = { account: fixAccount.current, seq: searchSeq.current };
    const { coords, wasDenied } = await requestLocation();
    setLocating(false);
    // An answer for another account, or after the person moved on (a new search or chip), is dropped.
    if (asked.account !== fixAccount.current || asked.seq !== searchSeq.current) return;
    if (coords) {
      setLastFix({ latitude: coords.latitude, longitude: coords.longitude });
      setWatchKey((k) => k + 1);
      goTo({ lat: coords.latitude, lng: coords.longitude, latDelta: NEAR_SPAN, lngDelta: NEAR_SPAN }, null);
    }
    else if (wasDenied) setLocationDeniedOpen(true);
    else setSearchState({ busy: false, message: "Couldn't find your location. Search for a place or area instead." });
  };

  const submitSearch = async (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!isMap || q.length < 2) return;
    setSavedOnly(false);
    deselect();
    setSearchState({ busy: true, message: null });
    const seq = ++searchSeq.current;
    const forFilter = filter.id;
    try {
      const around = mapRef.current?.getRegion() ?? viewport ?? NOWHERE;
      const result = await searchMap(q, filter.poiCategories, around);
      if (seq !== searchSeq.current || forFilter !== filterIdRef.current) return;
      if (result.kind === 'area') {
        goTo(result.region, result.label);
        setQuery('');
        setSearchState({ busy: false, message: null });
      } else if (result.kind === 'places') {
        const b = boundsOf(result.places)!;
        mapRef.current?.setRegion(b, true);
        setSearched(b);
        setViewport(b);
        setAreaLabel(`“${q}”`);
        setTextResults({ query: q, places: result.places });
        setResultsView('map');
        setSearchState({ busy: false, message: null });
      } else {
        setSearchState({ busy: false, message: `Nothing in ${filter.label} matches “${q}”.` });
      }
    } catch {
      if (seq !== searchSeq.current) return;
      setSearchState({ busy: false, message: "Couldn't search right now. Check your connection and try again." });
    }
  };

  const clearSearch = () => {
    searchSeq.current += 1;
    setQuery('');
    if (textResults) {
      setTextResults(null);
      setAreaLabel(null);
    }
    setSearchState({ busy: false, message: null });
  };

  // ------------------------------------------------------------- status
  const showSearchArea = isMap && !savedOnly && !!viewport && (!searched || movedEnough(searched, viewport));
  const tooFar = !!viewport && viewport.latDelta > MAX_SEARCH_SPAN;
  const place = filter.id === 'all' ? 'places' : filter.preset!.itemNoun.many;
  // CP20.1: your saved places couldn't be read (and nothing was loaded before) - not "none saved".
  const savedFailed = saved.isError && !saved.data;
  let status: { text: string; retry?: () => void } | null = null;
  if (isMap) {
    if (searchState.busy) status = { text: 'Searching…' };
    else if (searchState.message) status = { text: searchState.message };
    else if (savedOnly) {
      if (saved.isLoading) status = { text: 'Loading your saved places…' };
      else if (savedFailed) status = { text: "Couldn't load your saved places.", retry: () => void saved.refetch() };
      else if (items.length === 0) status = { text: `You haven't saved any ${place} with a location yet.` };
    } else if (!searched) status = { text: 'Search a city or neighborhood, or use your location.' };
    else if (searched.latDelta > MAX_SEARCH_SPAN) status = { text: 'Zoom in to see places.' };
    else if (poi.isLoading && !textResults) status = { text: 'Finding places…' };
    else if (poi.isError && !textResults) status = { text: "Couldn't load places here.", retry: () => void poi.refetch() };
    else if (items.length === 0) status = { text: `No ${place} found in this area. Try moving the map or searching.` };
  }

  const label = areaLabel ?? area.data ?? (searched && granted && !areaLabel ? 'Near you' : null);

  // CP20: the screen's own shape instead of a page spinner while the account is checked.
  if (authLoading) return <ExploreSkeleton />;

  return (
    <div className="bg-background">
      {/* Phones: no top bar on Explore - the map gets the room; the tab bar is the navigation. */}
      <div className="hidden md:block">
        <Navbar />
      </div>

      <div className="flex h-[calc(100dvh-56px-env(safe-area-inset-bottom,0px))] flex-col md:h-[calc(100dvh-4rem)]">
        <header className="container shrink-0 space-y-2.5 px-4 pb-2.5 pt-safe sm:px-6 lg:px-8">
          <div className="flex items-end justify-between gap-3 pt-3">
            <div className="min-w-0">
              <h1 className="type-page-title">Explore</h1>
              <p className="flex items-center gap-1 truncate text-sm text-muted-foreground" data-testid="explore-area">
                {isMap && <MapPin className="h-3.5 w-3.5 shrink-0" />}
                <span className="truncate">{isMap ? label ?? 'Search a place or area' : `${filter.label} saved and shared on Afiyeat`}</span>
              </p>
            </div>
            {/* CP11: a compact way into Afiyeat Picks; hidden when there are none. */}
            <AfiyeatPicksPill preset={filter.preset?.key ?? null} />
          </div>
          <form role="search" onSubmit={submitSearch} className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isMap ? (filter.id === 'all' ? 'Search places or areas' : `Search ${filter.label.toLowerCase()}`) : `Search ${filter.label.toLowerCase()}`}
              aria-label={isMap ? 'Search the map' : `Search ${filter.label}`}
              enterKeyHint="search"
              autoComplete="off"
              className="h-11 w-full rounded-full border bg-card pl-10 pr-10 text-base shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button type="button" aria-label="Clear search" onClick={clearSearch} className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground">
                <X className="h-4 w-4" />
              </button>
            )}
          </form>
          <FilterChips value={filter.id} onChange={chooseFilter} />
        </header>

        <div className="relative min-h-0 flex-1">
          {/* The map stays mounted (hidden, not removed) under list chips, so it keeps its place. */}
          <div className={cn('absolute inset-0', (!isMap || resultsView === 'list') && 'invisible')} aria-hidden={!isMap || resultsView === 'list'}>
            <PlaceMap
              points={isMap ? points : []}
              fit="none"
              showCallouts={false}
              controllerRef={mapRef}
              onReady={() => setMapReady(true)}
              onSelect={(id) => { clearFeature(); setSelectedId(id); }}
              onFeatureSelect={selectFeature}
              onFeatureDeselect={featureSel.deselect}
              rotatable
              userLocation={userLocation}
              onViewportChange={onViewportChange}
            >
              <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex flex-col items-center gap-2 px-3">
                {showSearchArea && (
                  <Button
                    size="sm"
                    className="pointer-events-auto h-9 rounded-full px-4 shadow-md"
                    disabled={tooFar}
                    onClick={searchThisArea}
                  >
                    <RotateCw className="mr-1.5 h-3.5 w-3.5" />
                    {tooFar ? 'Zoom in to search' : 'Search this area'}
                  </Button>
                )}
                {status && (
                  <div role="status" className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full bg-card/95 px-3.5 py-1.5 text-xs shadow-md">
                    {(searchState.busy || (poi.isLoading && !savedOnly)) && <Spinner className="h-3.5 w-3.5 animate-spin text-primary" />}
                    <span className="min-w-0">{status.text}</span>
                    {status.retry && (
                      <button type="button" className="min-h-11 font-semibold text-primary" onClick={status.retry}>Try again</button>
                    )}
                  </div>
                )}
              </div>

              <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 space-y-2 px-3">
                <div className="flex items-end justify-between gap-2">
                  <div className="pointer-events-auto flex gap-2">
                    <Button
                      size="sm"
                      variant={savedOnly ? 'default' : 'secondary'}
                      aria-pressed={savedOnly}
                      className="h-11 rounded-full shadow-lg"
                      onClick={() => { setSavedOnly((v) => !v); deselect(); }}
                    >
                      <Bookmark className={cn('mr-1.5 h-3.5 w-3.5', savedOnly && 'fill-current')} />
                      Saved
                    </Button>
                    {items.length > 0 && (
                      <Button size="sm" variant="secondary" className="h-11 rounded-full shadow-lg" onClick={() => setResultsView('list')}>
                        <ListIcon className="mr-1.5 h-3.5 w-3.5" />
                        {items.length} {items.length === 1 ? 'result' : 'results'}
                      </Button>
                    )}
                  </div>
                  <Button
                    size="icon"
                    variant="secondary"
                    aria-label="Go to my location"
                    title="Recenter on my location"
                    className="pointer-events-auto h-11 w-11 rounded-full shadow-lg"
                    onClick={() => void locateMe()}
                    disabled={locating}
                  >
                    {locating ? <Spinner className="h-4 w-4 animate-spin" /> : <LocateFixed className="h-4 w-4" />}
                  </Button>
                </div>
                {selected && (
                  <PlacePreview
                    item={selected}
                    onClose={() => deselect()}
                    onSave={() => openQuickSave(selected)}
                    onMore={() => selected.community && setCommunityTarget(selected.community)}
                    saveNote={saveNote}
                    detailsLoading={!selectedId && featureStatus === 'resolving'}
                    savePending={!selectedId && featureStatus === 'resolving'}
                    onRetry={!selectedId && featureStatus === 'failed' ? featureSel.retry : undefined}
                  />
                )}
              </div>
            </PlaceMap>
          </div>

          {isMap && resultsView === 'list' && (
            <div className="absolute inset-0 overflow-y-auto overscroll-contain">
              <div className="container space-y-2 px-4 pb-6 sm:px-6 lg:px-8">
                <div className="sticky top-0 z-10 flex items-center justify-between bg-background py-2">
                  <p className="text-sm text-muted-foreground">
                    {items.length} {items.length === 1 ? 'result' : 'results'}{label ? ` · ${label}` : ''}
                  </p>
                  <Button size="sm" variant="secondary" className="h-8 rounded-full" onClick={() => setResultsView('map')}>
                    <MapIcon className="mr-1.5 h-3.5 w-3.5" />
                    Map
                  </Button>
                </div>
                <ul className="divide-y rounded-2xl border bg-card">
                  {items.map((i) => (
                    <li key={i.id} className="flex items-center">
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-3 px-3.5 py-3 text-left active-press"
                        onClick={() => { setSelectedId(i.id); setResultsView('map'); }}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{i.name}</span>
                          {/* No address here: results come from Apple Maps, and their details are shown with
                              the map (tap a row to see it on the map). */}
                          {categoryWords(i.category) && (
                            <span className="block truncate text-xs text-muted-foreground">{categoryWords(i.category)}</span>
                          )}
                        </span>
                        {i.saved.length > 0 && <Bookmark className="h-4 w-4 shrink-0 fill-primary/20 text-primary" aria-label="Saved by you" />}
                      </button>
                      <button
                        type="button"
                        aria-label={`Save ${i.name}`}
                        className="mr-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-primary active-press"
                        onClick={() => openQuickSave(i)}
                      >
                        <BookmarkPlus className="h-5 w-5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {!isMap && (
            <div className="absolute inset-0 overflow-y-auto overscroll-contain">
              <div className="container px-4 pt-1 sm:px-6 lg:px-8">
                <ListDiscovery filter={filter} query={query} saved={savedEntries} savedLoading={saved.isLoading}
                  savedFailed={savedFailed} onRetrySaved={() => void saved.refetch()} onQuickSave={(q) => { setQuickFilterId(filter.id); setQuickItem(q); }} />
              </div>
            </div>
          )}
        </div>
      </div>

      <PlaceDetailSheet
        place={communityTarget}
        mode="all"
        onOpenChange={(open) => !open && setCommunityTarget(null)}
        onAddToList={(p) => {
          setCommunityTarget(null);
          setAddTarget(p);
        }}
      />
      <AddExplorePlaceDialog
        open={!!addTarget}
        onOpenChange={(open) => {
          if (open) return;
          setAddTarget(null);
          // A save shows straight away as a Saved pin / under Yours.
          void queryClient.invalidateQueries({ queryKey: ['explore-my-saved'] });
        }}
        place={addTarget}
      />
      <QuickSaveSheet
        item={quickItem}
        filterId={quickFilterId}
        savedKeys={quickItem ? savedKeysFor(savedEntries, quickItem) : []}
        onClose={() => setQuickItem(null)}
        onDetails={(q) => setAddTarget(detailsPlace(q))}
      />
      <LocationDeniedDialog open={locationDeniedOpen} onOpenChange={setLocationDeniedOpen} />
    </div>
  );
}
