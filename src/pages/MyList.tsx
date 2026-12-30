import { useListSelection } from '@/hooks/useListSelection';
import { useScreenVisible } from '@/lib/screenQuery';
import { BulkListActions, SelectableListItems, SelectListButton } from '@/components/lists/BulkListActions';
import { LocationFilter } from '@/components/lists/LocationFilter';
import { matchesListLocation, normalizeLocation } from '@/lib/listLocation';
import { confirmSelectedRows } from '@/lib/copySelectedItems';
import { fetchListPages } from '@/lib/listPages';
import { useState, useEffect, useRef, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@/lib/screenQuery';
import { useMapCenter } from '@/hooks/useMapCenter';
import { PlaceMap, type MapPoint } from '@/components/maps/PlaceMap';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Navbar } from '@/components/layout/Navbar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { withApplePlaceDetails, type AppleFilled } from '@/lib/appleMaps';
import { Plus, Check, Clock, Search, FileDown, Pencil, ChevronLeft, Dices } from 'lucide-react';
import { ListGlyph, MY_RESTAURANTS_GLYPH } from '@/components/lists/v2/ListGlyph';
import { SurpriseSheet } from '@/components/surprise/SurpriseSheet';
import { MY_RESTAURANTS } from '@/lib/surprise';
import { exportListAsPdf } from '@/lib/exportPdf';
import { Slider } from '@/components/ui/slider';
import { Input } from '@/components/ui/input';
import { RestaurantCard } from '@/components/restaurants/RestaurantCard';
import { CardGridSkeleton } from '@/components/shared/CardGridSkeleton';
import { loadPhase, LoadFailure, RowsSkeleton, StaleNotice, StatValue } from '@/components/loading/LoadStates';
import { hapticSuccess, hapticWarning } from '@/lib/haptics';
import { RestaurantListRow } from '@/components/restaurants/RestaurantListRow';
import { RestaurantDetailDialog, type DetailRestaurant } from '@/components/restaurants/RestaurantDetailDialog';
import { RestaurantListToolbar } from '@/components/restaurants/RestaurantListToolbar';
import { AddRestaurantDialog } from '@/components/restaurants/AddRestaurantDialog';
import { EditRestaurantDialog } from '@/components/restaurants/EditRestaurantDialog';
import { FolderList } from '@/components/folders/FolderList';
import { ManageTypesSheet } from '@/components/folders/ManageTypesSheet';
import { useViewMode } from '@/hooks/useViewMode';
import type { RestaurantSortBy } from '@/hooks/useRestaurantListControls';
import { toast } from 'sonner';
import { LocationDeniedDialog } from '@/components/shared/LocationDeniedDialog';
import { NearMeButton } from '@/components/shared/NearMeButton';

interface Restaurant {
  id: string;
  name: string;
  updated_at?: string | null;
  address: string | null;
  appleFilled?: AppleFilled;
  countryCode?: string | null;
  latitude: number | null;
  longitude: number | null;
  rating: number | null;
  price_level: number | null;
  status: string;
  notes: string | null;
  user_id: string;
  folder_ids: string[];
  folders?: { id: string; name: string; color: string; icon?: string | null }[];
  images?: { image_url: string; id: string }[];
}

interface Folder {
  id: string;
  name: string;
  color: string;
  icon: string;
  sort_order: number | null;
}

async function fetchMyRestaurants(userId: string): Promise<Restaurant[]> {
  const rows = await fetchListPages((first, last) => supabase
    .from('restaurants')
    .select('*, images:restaurant_images(image_url, id)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false }).order('id').range(first, last));
  return withApplePlaceDetails(rows);
}

async function fetchMyFolders(userId: string): Promise<Folder[]> {
  const { data, error } = await supabase
    .from('folders')
    .select('*')
    .eq('user_id', userId)
    .order('sort_order', { ascending: true, nullsFirst: false })
    .order('name', { ascending: true });
  if (error) throw error;
  return data || [];
}


export default function MyList() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [selectedRestaurant, setSelectedRestaurant] = useState<Restaurant | null>(null);
  const [activeTab, setActiveTab] = useState<'to_go' | 'went_to'>('to_go');
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [selectedPriceLevel, setSelectedPriceLevel] = useState<number[]>([0]);
  const [searchQuery, setSearchQuery] = useState('');
  const [locationQuery, setLocationQuery] = useState('');
  const screenVisible = useScreenVisible();
  const [sortBy, setSortBy] = useState<RestaurantSortBy>('name');
  const [viewMode, setViewMode] = useViewMode('mylist');
  // The open detail sheet tracks the place by id and reads it from the live
  // query below, so photos (or anything else) saved while it's open show up
  // without closing and reopening it.
  const [detailRestaurantSnapshot, setDetailRestaurant] = useState<Restaurant | null>(null);
  const [focusedRestaurantId, setFocusedRestaurantId] = useState<string | null>(null);
  const [modifyMode, setModifyMode] = useState(false);
  const [manageTypesOpen, setManageTypesOpen] = useState(false);
  const mapFlyToRef = useRef<((lat: number, lng: number, restaurantId: string) => void) | null>(null);
  const mapFlyToMeRef = useRef<(() => void) | null>(null);
  const [locationDeniedOpen, setLocationDeniedOpen] = useState(false);
  const mapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate('/auth');
    }
  }, [user, authLoading, navigate]);

  const restaurantsQuery = useQuery({
    queryKey: ['restaurants', user?.id],
    queryFn: () => fetchMyRestaurants(user!.id),
    enabled: !!user,
  });
  const { data: restaurants = [] } = restaurantsQuery;
  // CP20: loading covers waiting for the account too; a failed first load is an error, never "no places".
  const { phase, refreshFailed } = loadPhase(restaurantsQuery, authLoading);
  const loading = phase === 'loading';
  const [surpriseOpen, setSurpriseOpen] = useState(false);
  // CP14: /my-list?item=<id> (Surprise Me's "View item") opens that place's details, on its own tab.
  const [searchParams, setSearchParams] = useSearchParams();
  const wantedItem = searchParams.get('item');
  useEffect(() => {
    if (!wantedItem || loading || !user) return;
    const found = restaurants.find((r) => r.id === wantedItem);
    if (found) {
      setActiveTab(found.status === 'went_to' ? 'went_to' : 'to_go');
      setDetailRestaurant(found);
    }
    setSearchParams((p) => { p.delete('item'); return p; }, { replace: true });
  }, [wantedItem, loading, user, restaurants, setSearchParams]);

  const { data: folders = [] } = useQuery({
    queryKey: ['folders', user?.id],
    queryFn: () => fetchMyFolders(user!.id),
    enabled: !!user,
  });


  const invalidateRestaurants = () =>
    queryClient.invalidateQueries({ queryKey: ['restaurants', user?.id] });
  // Restaurants embed their folder's name/color/icon via a join at fetch
  // time, so editing a folder (e.g. its emoji) needs to invalidate the
  // restaurants cache too - otherwise the sidebar picks up the change
  // (it re-fetches folders directly) but the map pins stay stale, since
  // they're built from the already-cached restaurants array.
  const invalidateFolders = () => {
    queryClient.invalidateQueries({ queryKey: ['folders', user?.id] });
    invalidateRestaurants();
  };

  const priceFilter = selectedPriceLevel[0];

  // Resolve each restaurant's folder_ids into full folder objects (name,
  // color, icon) by looking them up in the already-fetched folders list -
  // there's no DB join for an array column, so this is done client-side
  // once here rather than duplicated at every render call site.
  const restaurantsWithFolders = useMemo(
    () =>
      restaurants.map((r) => ({
        ...r,
        folders: folders.filter((f) => (r.folder_ids || []).includes(f.id)),
      })),
    [restaurants, folders],
  );

  const detailRestaurant = useMemo(
    () =>
      detailRestaurantSnapshot
        ? restaurantsWithFolders.find((r) => r.id === detailRestaurantSnapshot.id) ?? detailRestaurantSnapshot
        : null,
    [detailRestaurantSnapshot, restaurantsWithFolders],
  );

  // Memoized so the map below (which keys its GPS/marker effects off this
  // array's reference) doesn't rebuild on every unrelated re-render.
  const filteredRestaurants = useMemo(
    () =>
      restaurantsWithFolders
        .filter((r) => !selectedFolder || (r.folder_ids || []).includes(selectedFolder))
        .filter((r) => priceFilter === 0 || r.price_level === priceFilter)
        .filter((r) => matchesListLocation(r, locationQuery))
        .filter((r) => {
          if (!searchQuery.trim()) return true;
          const q = searchQuery.toLowerCase();
          return r.name.toLowerCase().includes(q) || r.address?.toLowerCase().includes(q);
        })
        .sort((a, b) => {
          switch (sortBy) {
            case 'price_asc':
              return (a.price_level ?? 99) - (b.price_level ?? 99);
            case 'price_desc':
              return (b.price_level ?? -1) - (a.price_level ?? -1);
            case 'rating_desc':
              return (b.rating ?? -1) - (a.rating ?? -1);
            default:
              return a.name.localeCompare(b.name);
          }
        }),
    [restaurantsWithFolders, selectedFolder, priceFilter, searchQuery, sortBy, locationQuery],
  );
  const toGoList = useMemo(
    () => filteredRestaurants.filter((r) => r.status === 'to_go'),
    [filteredRestaurants],
  );
  const wentToList = useMemo(
    () => filteredRestaurants.filter((r) => r.status === 'went_to'),
    [filteredRestaurants],
  );
  const currentList = activeTab === 'to_go' ? toGoList : wentToList;
  const selectionScope = JSON.stringify([user?.id, activeTab, selectedFolder, priceFilter, searchQuery, normalizeLocation(locationQuery)]);
  const selection = useListSelection({
    scope: selectionScope, available: !!user && phase === 'ready' && !refreshFailed && !modifyMode && screenVisible,
    active: currentList, all: filteredRestaurants,
  });

  const visit = useRef(0);
  useEffect(() => () => { ++visit.current; }, [user?.id]);
  const handleMarkVisited = async (restaurantId: string) => {
    const id = ++visit.current;
    try {
      const { data, error } = await supabase
        .from('restaurants')
        .update({ status: 'went_to', visited_at: new Date().toISOString() })
        .eq('id', restaurantId)
        .select(`
          *,
          images:restaurant_images(image_url, id)
        `)
        .single();

      if (id !== visit.current) return;
      if (error || data?.id !== restaurantId || data.status !== 'went_to') {
        toast.error('Failed to update restaurant');
      } else {
        void hapticSuccess();
        toast.success('Marked as been there! Add rating, comments & photos.');
        invalidateRestaurants();
        const [located] = await withApplePlaceDetails([data as Restaurant]);
        if (id !== visit.current) return;
        setSelectedRestaurant(located);
        setEditDialogOpen(true);
      }
    } catch {
      if (id === visit.current) toast.error('Couldn’t refresh this restaurant. Try again.');
    }
  };

  const handleDelete = async (restaurantId: string) => {
    ++visit.current;
    const { error } = await supabase
      .from('restaurants')
      .delete()
      .eq('id', restaurantId);

    if (error) {
      toast.error('Failed to delete restaurant');
    } else {
      void hapticWarning();
      toast.success('Restaurant deleted');
      invalidateRestaurants();
    }
  };

  const handleEdit = (restaurant: Restaurant) => {
    setSelectedRestaurant(restaurant);
    setEditDialogOpen(true);
  };

  const handleRestaurantClick = (restaurant: Restaurant | { id: string; name: string; latitude: number | null; longitude: number | null; folder_ids: string[] }) => {
    if (restaurant.latitude != null && restaurant.longitude != null) {
      setFocusedRestaurantId(restaurant.id);
      // Scroll to map
      mapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      // Small delay to ensure map is rendered before flying
      setTimeout(() => {
        mapFlyToRef.current?.(restaurant.latitude!, restaurant.longitude!, restaurant.id);
      }, 300);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main className={`container pt-4 sm:pt-8 px-4 sm:px-6 lg:px-8 space-y-4 sm:space-y-6 ${selection.enabled ? "pb-48 md:pb-28" : "pb-24 md:pb-8"}`}>
        {/* CP16: the same header as every other list - back to Lists, the list's glyph, its name and a
            summary line, with icon actions (44 pt) on the right. */}
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <Button variant="ghost" size="sm" className="-ml-2 gap-1 px-2" onClick={() => navigate('/my-lists')}>
              <ChevronLeft className="h-5 w-5" />
              Lists
            </Button>
            <div className="flex shrink-0 items-center">
              <SelectListButton active={selection.enabled} disabled={!selection.enabled && (phase !== "ready" || refreshFailed || modifyMode)}
                onClick={() => selection.enabled ? selection.stop() : selection.start()} />
              {!selection.enabled && <><Button variant="ghost" size="icon" aria-label="Surprise me from My Restaurants" onClick={() => setSurpriseOpen(true)}>
                <Dices className="h-5 w-5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={modifyMode ? 'Done' : 'Modify'}
                aria-pressed={modifyMode}
                className={modifyMode ? 'bg-accent text-primary hover:bg-accent' : undefined}
                onClick={() => setModifyMode((m) => !m)}
              >
                {modifyMode ? <Check className="h-5 w-5" /> : <Pencil className="h-5 w-5" />}
              </Button>
              <Button variant="ghost" size="icon" aria-label="Export PDF" onClick={() => void exportListAsPdf(restaurants, folders)}>
                <FileDown className="h-5 w-5" />
              </Button>
              {/* On phones the floating button below does this job, within thumb reach. */}
              <Button onClick={() => setAddDialogOpen(true)} className="ml-2 hidden md:inline-flex">
                <Plus className="h-4 w-4 mr-2" />
                Add place
              </Button></>}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <ListGlyph icon={MY_RESTAURANTS_GLYPH} size="lg" />
            <div className="min-w-0 flex-1">
              <h1 className="type-title">My Restaurants</h1>
              <p className="type-meta">{phase === 'ready' ? `${toGoList.length} to go · ${wentToList.length} been there` : '\u00a0'}</p>
            </div>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row gap-6">
          {/* Sidebar with folders - hidden on mobile, sticky */}
          <aside className="hidden lg:block w-64 shrink-0">
            <div className="sticky top-8">
              <Card>
                <CardContent className="p-4">
                  <FolderList
                    folders={folders}
                    selectedFolder={selectedFolder}
                    onSelectFolder={setSelectedFolder}
                    onFoldersChange={invalidateFolders}
                    restaurants={restaurants}
                    onRestaurantClick={handleRestaurantClick}
                  />
                </CardContent>
              </Card>
            </div>
          </aside>

          {/* Main content.
              min-w-0 is load-bearing, not tidying: a flex item defaults to
              min-width:auto, meaning it refuses to shrink below the
              intrinsic minimum width of its contents. This column holds the
              search field, the tab bar, the map canvas and the restaurant
              grid, so any one of them with a wide intrinsic minimum (a long
              unbroken address, the map canvas) would stretch this column
              past the viewport. html/body/#root set overflow-x:hidden,
              which hides the scrollbar but doesn't stop the layout from
              being too wide - so on a phone the content simply sat wider
              than the screen and could be dragged sideways. */}
          <div className="flex-1 min-w-0 flex flex-col gap-6">
            {/* Restaurant list (CP16: on the page, not inside a card) */}
            <div>
                {/* Search */}
                <div className="relative mb-3">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    type="text"
                    placeholder="Search your restaurants..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-10"
                  />
                </div>

                {/* Price slider */}
                <div className="flex min-h-11 items-center gap-3 mb-2">
                  <span className="type-label whitespace-nowrap">Price</span>
                  <Slider
                    value={selectedPriceLevel}
                    onValueChange={setSelectedPriceLevel}
                    min={0}
                    max={4}
                    step={1}
                    className="flex-1"
                  />
                  <span className="type-body font-medium w-12 text-right tabular-nums">
                    {priceFilter === 0 ? 'All' : '$'.repeat(priceFilter)}
                  </span>
                </div>

                {/* Type/sort/view controls */}
                <div className="mb-3">
                  <RestaurantListToolbar
                    availableTypes={folders.map((f) => f.name)}
                    typeFilter={folders.find((f) => f.id === selectedFolder)?.name ?? null}
                    onTypeFilterChange={(name) =>
                      setSelectedFolder(name ? folders.find((f) => f.name === name)?.id ?? null : null)
                    }
                    sortBy={sortBy}
                    onSortByChange={setSortBy}
                    viewMode={viewMode}
                    onViewModeChange={setViewMode}
                    manageMode={modifyMode}
                    onOpenManageTypes={() => setManageTypesOpen(true)}
                  />
                </div>

                <div className="mb-3"><LocationFilter value={locationQuery} onChange={setLocationQuery}
                  count={phase === 'ready' ? filteredRestaurants.length : null}
                  usesApple={restaurants.some((item) => item.appleFilled?.address)} /></div>
                {refreshFailed && <div className="mb-3"><StaleNotice onRetry={() => void restaurantsQuery.refetch()} /></div>}
                <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'to_go' | 'went_to')}>
                  <TabsList className="mb-3 grid w-full grid-cols-2">
                    <TabsTrigger value="to_go" className="gap-1.5" aria-label={phase === 'ready' ? `To Go, ${toGoList.length}` : 'To Go'}>
                      To Go <StatValue known={phase === 'ready'} value={toGoList.length} className="tabular-nums opacity-80" />
                    </TabsTrigger>
                    <TabsTrigger value="went_to" className="gap-1.5" aria-label={phase === 'ready' ? `Been There, ${wentToList.length}` : 'Been There'}>
                      Been There <StatValue known={phase === 'ready'} value={wentToList.length} className="tabular-nums opacity-80" />
                    </TabsTrigger>
                  </TabsList>

                  {selection.enabled ? <SelectableListItems selection={selection} showLocation grid={viewMode !== 'list'} status={activeTab === 'to_go' ? 'To Go' : 'Been There'} /> : <>
                  <TabsContent value="to_go">
                    {loading ? (
                      viewMode === 'list' ? <RowsSkeleton rows={4} /> : <CardGridSkeleton count={3} />
                    ) : phase === 'failed' ? (
                      <LoadFailure what="your places" onRetry={() => void restaurantsQuery.refetch()} />
                    ) : toGoList.length === 0 ? (
                      <div className="text-center py-10 text-muted-foreground">
                        <Clock className="h-7 w-7 mx-auto mb-2" strokeWidth={1.5} aria-hidden />
                        <p className="type-body">{locationQuery ? 'No restaurants match this location' : 'No restaurants on your to-go list yet'}</p>
                        <Button className="mt-4" onClick={() => setAddDialogOpen(true)}>
                          <Plus className="h-4 w-4 mr-2" />
                          Add a place to try
                        </Button>
                      </div>
                    ) : viewMode === 'list' ? (
                      <div className="border-t border-border/70">
                        {toGoList.map((restaurant) => (
                          <RestaurantListRow
                            key={restaurant.id}
                            restaurant={restaurant}
                            onOpenDetail={() => setDetailRestaurant(restaurant)}
                            onFlyTo={() => handleRestaurantClick(restaurant)}
                            onMarkVisited={() => handleMarkVisited(restaurant.id)}
                            onEdit={() => handleEdit(restaurant)}
                            onDelete={() => handleDelete(restaurant.id)}
                            quickDelete={modifyMode}
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
                        {toGoList.map((restaurant) => (
                          <div
                            key={restaurant.id}
                            onClick={modifyMode ? undefined : () => handleRestaurantClick(restaurant)}
                            // min-w-0 for the same reason as the column
                            // above: grid items also default to
                            // min-width:auto and will otherwise widen their
                            // track to fit a long unbroken name or address.
                            className={modifyMode ? 'min-w-0' : 'min-w-0 cursor-pointer'}
                          >
                            <RestaurantCard
                              restaurant={restaurant}
                              onMarkVisited={() => handleMarkVisited(restaurant.id)}
                              onEdit={() => handleEdit(restaurant)}
                              onDelete={() => handleDelete(restaurant.id)}
                              quickDelete={modifyMode}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </TabsContent>

                  <TabsContent value="went_to">
                    {loading ? (
                      viewMode === 'list' ? <RowsSkeleton rows={4} /> : <CardGridSkeleton count={3} />
                    ) : phase === 'failed' ? (
                      <LoadFailure what="your places" onRetry={() => void restaurantsQuery.refetch()} />
                    ) : wentToList.length === 0 ? (
                      <div className="text-center py-10 text-muted-foreground">
                        <Check className="h-7 w-7 mx-auto mb-2" strokeWidth={1.5} aria-hidden />
                        <p className="type-body">{locationQuery ? 'No restaurants match this location' : "You haven't been to any restaurants yet"}</p>
                        <Button className="mt-4" onClick={() => setAddDialogOpen(true)}>
                          <Plus className="h-4 w-4 mr-2" />
                          Add a place you've been
                        </Button>
                      </div>
                    ) : viewMode === 'list' ? (
                      <div className="border-t border-border/70">
                        {wentToList.map((restaurant) => (
                          <RestaurantListRow
                            key={restaurant.id}
                            restaurant={restaurant}
                            onOpenDetail={() => setDetailRestaurant(restaurant)}
                            onFlyTo={() => handleRestaurantClick(restaurant)}
                            onEdit={() => handleEdit(restaurant)}
                            onDelete={() => handleDelete(restaurant.id)}
                            quickDelete={modifyMode}
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
                        {wentToList.map((restaurant) => (
                          <div
                            key={restaurant.id}
                            onClick={modifyMode ? undefined : () => handleRestaurantClick(restaurant)}
                            className={modifyMode ? 'min-w-0' : 'min-w-0 cursor-pointer'}
                          >
                            <RestaurantCard
                              restaurant={restaurant}
                              onEdit={() => handleEdit(restaurant)}
                              onDelete={() => handleDelete(restaurant.id)}
                              quickDelete={modifyMode}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </TabsContent></>}
                </Tabs>
            </div>

            {/* Map - always visible */}
            <Card className="overflow-hidden rounded-xl shadow-none" ref={mapRef}>
              <CardContent className="p-0">
                <div className="h-[250px] sm:h-[400px] lg:h-[500px] relative">
                  <>
                      <MapComponent
                        restaurants={selection.enabled ? selection.visible : currentList}
                        focusedRestaurantId={focusedRestaurantId}
                        onFocusRestaurant={setFocusedRestaurantId}
                        flyToRef={mapFlyToRef}
                        flyToMeRef={mapFlyToMeRef}
                        onLocationDenied={() => setLocationDeniedOpen(true)}
                      />
                      <NearMeButton onClick={() => mapFlyToMeRef.current?.()} />
                    </>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </main>

      <ManageTypesSheet
        open={manageTypesOpen}
        onOpenChange={setManageTypesOpen}
        folders={folders}
        onFoldersChange={invalidateFolders}
      />

      {/* Phones: one obvious, thumb-reachable way to add a place, sitting
          just above the tab bar. */}
      {!selection.enabled && <Button
        onClick={() => setAddDialogOpen(true)}
        className="md:hidden fixed right-4 z-40 h-12 rounded-full px-5 shadow-lg active-press bottom-[calc(56px+env(safe-area-inset-bottom,0px)+16px)]"
        aria-label="Add place"
      >
        <Plus className="h-5 w-5 mr-1.5" />
        Add place
      </Button>}
      {user && <BulkListActions key={selectionScope} selection={selection} viewer={user.id}
        source={{ kind: 'restaurants', id: null, name: 'My Restaurants', icon: '🍽️', showNotes: true, showRating: true, showLocation: true }}
        recheck={async (ids) => confirmSelectedRows(await fetchMyRestaurants(user.id), ids)} />}

      <AddRestaurantDialog
        defaultStatus={activeTab}
        defaultFolderIds={selectedFolder ? [selectedFolder] : []}
        open={addDialogOpen}
        onOpenChange={setAddDialogOpen}
        folders={folders}
        onSuccess={invalidateRestaurants}
      />

      <EditRestaurantDialog
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
        restaurant={selectedRestaurant}
        folders={folders}
        onSuccess={invalidateRestaurants}
      />

      <SurpriseSheet open={surpriseOpen} onOpenChange={setSurpriseOpen} listId={MY_RESTAURANTS} listName="My Restaurants" />
      <RestaurantDetailDialog
        restaurant={detailRestaurant as DetailRestaurant | null}
        onOpenChange={(open) => !open && setDetailRestaurant(null)}
        onEdit={() => {
          if (detailRestaurant) handleEdit(detailRestaurant);
          setDetailRestaurant(null);
        }}
        onDelete={() => {
          if (detailRestaurant) handleDelete(detailRestaurant.id);
          setDetailRestaurant(null);
        }}
        onMarkVisited={
          detailRestaurant?.status === 'to_go'
            ? () => {
                handleMarkVisited(detailRestaurant.id);
                setDetailRestaurant(null);
              }
            : undefined
        }
      />

      <LocationDeniedDialog open={locationDeniedOpen} onOpenChange={setLocationDeniedOpen} />
    </div>
  );
}

interface MapComponentProps {
  restaurants: Restaurant[];
  focusedRestaurantId: string | null;
  onFocusRestaurant: (id: string | null) => void;
  flyToRef: React.MutableRefObject<((lat: number, lng: number, restaurantId: string) => void) | null>;
  flyToMeRef: React.MutableRefObject<(() => void) | null>;
  onLocationDenied: () => void;
}

// Pins take the colour and emoji of the place's first type (folder).
function MapComponent({ restaurants, focusedRestaurantId, onFocusRestaurant, flyToRef, flyToMeRef, onLocationDenied }: MapComponentProps) {
  const { center } = useMapCenter(restaurants);
  const points = useMemo<MapPoint[]>(
    () =>
      restaurants.map((r) => ({
        id: r.id,
        name: r.name,
        address: r.address,
        latitude: r.latitude,
        longitude: r.longitude,
        color: r.folders?.[0]?.color,
        icon: r.folders?.[0]?.icon,
      })),
    [restaurants],
  );
  return (
    <PlaceMap
      points={points}
      center={center}
      focusedId={focusedRestaurantId}
      onSelect={onFocusRestaurant}
      flyToRef={flyToRef}
      flyToMeRef={flyToMeRef}
      onLocationDenied={onLocationDenied}
    />
  );
}
