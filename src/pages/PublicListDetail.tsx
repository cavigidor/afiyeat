import { useState, useEffect, useMemo, useRef } from 'react';
import { PERMISSION_GATE } from '@/lib/queryClient';
import { useQuery } from '@/lib/screenQuery';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { Navbar } from '@/components/layout/Navbar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { withApplePlaceDetails } from '@/lib/appleMaps';
import { Search, ArrowLeft, Lock } from 'lucide-react';
import { QuickSaveSheet } from '@/components/explore/QuickSaveSheet';
import type { QuickSaveItem } from '@/lib/quickSave';
import { SaveItemButton } from '@/components/lists/SaveItemButton';
import { useViewMode } from '@/hooks/useViewMode';
import { useMapCenter } from '@/hooks/useMapCenter';
import { PlaceMap, type MapPoint } from '@/components/maps/PlaceMap';
import { ListViewToggle } from '@/components/shared/ListViewToggle';
import type { CustomList } from '@/components/lists/CreateListDialog';
import type { CustomListItem } from '@/components/lists/AddCustomListItemDialog';
import { CustomListItemRow } from '@/components/lists/CustomListItemRow';
import { CustomListItemCard } from '@/components/lists/CustomListItemCard';
import { ListTypesManager } from '@/components/lists/ListTypesManager';
import type { ManagedListType } from '@/hooks/useListTypeManagement';
import type { ManagedListStatus } from '@/hooks/useListStatusManagement';
import { getPriceSortValue, getRatingSortValue } from '@/lib/customListValues';
import { UserSafetyMenu } from '@/components/moderation/UserSafetyMenu';
import { SharedListPreview } from '@/components/sharing/SharedListPreview';
import { ListDetailSkeleton, LoadFailure, RowsSkeleton } from '@/components/loading/LoadStates';
import { CardGridSkeleton } from '@/components/shared/CardGridSkeleton';

type SortBy = 'name' | 'price_asc' | 'price_desc' | 'rating_desc';

interface OwnerProfile {
  user_id: string;
  username: string | null;
  display_name: string | null;
  is_private: boolean;
}


async function fetchOwnerProfile(userId: string): Promise<OwnerProfile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('user_id, username, display_name, is_private')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function fetchFollowStatus(viewerId: string, targetId: string): Promise<'accepted' | 'pending' | null> {
  const { data, error } = await supabase
    .from('follows')
    .select('status')
    .eq('follower_id', viewerId)
    .eq('following_id', targetId)
    .maybeSingle();
  if (error) throw error;
  return (data?.status as 'accepted' | 'pending') ?? null;
}

// Scoped to both listId and the owner's userId - RLS already restricts this
// to lists the viewer is actually allowed to see, but pinning it to the
// :userId route param too means a stale/guessed listId can never render
// under the wrong owner's name.
async function fetchList(listId: string, ownerUserId: string): Promise<CustomList | null> {
  const { data, error } = await supabase
    .from('custom_lists')
    .select('*')
    .eq('id', listId)
    .eq('user_id', ownerUserId)
    .maybeSingle();
  if (error) throw error;
  return data as unknown as CustomList | null;
}

async function fetchItems(listId: string): Promise<CustomListItem[]> {
  const { data, error } = await supabase
    .from('custom_list_items')
    .select(
      '*, images:custom_list_item_images(id, image_url), status:custom_list_statuses(id, name, sort_order)',
    )
    .eq('list_id', listId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return withApplePlaceDetails((data || []) as CustomListItem[]);
}

async function fetchTypes(listId: string): Promise<ManagedListType[]> {
  const { data, error } = await supabase
    .from('custom_list_types')
    .select('*')
    .eq('list_id', listId)
    .order('sort_order', { ascending: true, nullsFirst: false })
    .order('name', { ascending: true });
  if (error) throw error;
  return data || [];
}

async function fetchStatuses(listId: string): Promise<ManagedListStatus[]> {
  const { data, error } = await supabase
    .from('custom_list_statuses')
    .select('*')
    .eq('list_id', listId)
    .order('sort_order', { ascending: true, nullsFirst: false })
    .order('name', { ascending: true });
  if (error) throw error;
  return data || [];
}

// Read-only mirror of CustomListDetail.tsx for viewing another account's
// list. No add/edit/delete/status-toggle/settings anywhere - the item row
// and card components already go menu-less when those handlers are
// omitted, and ListTypesManager already renders as plain filter chips
// (or nothing, if the list has no types) when modifyMode is false.
export default function PublicListDetail() {
  const { userId, listId } = useParams<{ userId: string; listId: string }>();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [activeStatusId, setActiveStatusId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortBy>('name');
  const [selectedTypeId, setSelectedTypeId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useViewMode(`public-list-${listId}`);
  const [focusedItemId, setFocusedItemId] = useState<string | null>(null);
  const mapFlyToRef = useRef<((lat: number, lng: number, itemId: string) => void) | null>(null);

  // Signed-out visitors used to be redirected to the login screen here, so
  // someone who was sent a list never saw a single place on it. They now
  // get SharedListPreview instead (see the early return below), and these
  // queries only run for signed-in viewers, where RLS governs access.
  const isOwnList = user?.id === userId;
  // CP4: save one of someone else's items to your own lists.
  const [saving, setSaving] = useState<QuickSaveItem | null>(null);

  const { data: ownerProfile, isLoading: loadingProfile, isError: profileFailed, refetch: refetchProfile } = useQuery({
    ...PERMISSION_GATE, // CP20.1: re-checked on every visit, never kept after
    queryKey: ['public-list-owner', user?.id, userId],
    queryFn: () => fetchOwnerProfile(userId!),
    enabled: !!userId && !!user,
  });

  const { data: followStatus } = useQuery({
    ...PERMISSION_GATE,
    queryKey: ['follow-status', user?.id, userId],
    queryFn: () => fetchFollowStatus(user!.id, userId!),
    enabled: !!user && !!userId && !isOwnList,
  });

  const canView = !!ownerProfile && (isOwnList || !ownerProfile.is_private || followStatus === 'accepted');

  const { data: list, isLoading: loadingList, isError: listFailed, refetch: refetchList } = useQuery({
    ...PERMISSION_GATE, // CP20.1: re-checked on every visit, never kept after
    // Per viewer, and re-checked on every visit: what may be seen depends on who asks (row-level
    // security), and the owner can make the list private at any time.
    queryKey: ['public-list', user?.id, listId, userId],
    queryFn: () => fetchList(listId!, userId!),
    enabled: !!listId && !!userId && !!user && canView,
  });

  const { data: items = [], isLoading: loadingItems, isError: itemsFailed, refetch: refetchItems } = useQuery({
    ...PERMISSION_GATE,
    queryKey: ['public-list-items', user?.id, listId],
    queryFn: () => fetchItems(listId!),
    enabled: !!listId && !!list,
  });

  const { data: types = [] } = useQuery({
    ...PERMISSION_GATE,
    queryKey: ['public-list-types', user?.id, listId],
    queryFn: () => fetchTypes(listId!),
    enabled: !!listId && !!list,
  });

  const { data: statuses = [] } = useQuery({
    ...PERMISSION_GATE,
    queryKey: ['public-list-statuses', user?.id, listId],
    queryFn: () => fetchStatuses(listId!),
    enabled: !!listId && !!list,
  });

  useEffect(() => {
    if (!list || !canView || loadingItems || itemsFailed) {
      setFocusedItemId(null);
      setSaving(null);
    }
  }, [list, canView, loadingItems, itemsFailed]);

  const sortedStatuses = useMemo(
    () =>
      [...statuses].sort((a, b) => {
        const ao = a.sort_order ?? Number.MAX_SAFE_INTEGER;
        const bo = b.sort_order ?? Number.MAX_SAFE_INTEGER;
        if (ao !== bo) return ao - bo;
        return a.name.localeCompare(b.name);
      }),
    [statuses],
  );

  useEffect(() => {
    if (sortedStatuses.length === 0) return;
    if (!activeStatusId || !sortedStatuses.some((s) => s.id === activeStatusId)) {
      setActiveStatusId(sortedStatuses[0].id);
    }
  }, [sortedStatuses, activeStatusId]);


  const filteredItems = useMemo(
    () =>
      items
        .filter((i) => !selectedTypeId || (i.type_ids || []).includes(selectedTypeId))
        .filter((i) => {
          if (!searchQuery.trim()) return true;
          const q = searchQuery.toLowerCase();
          return i.name.toLowerCase().includes(q) || i.address?.toLowerCase().includes(q);
        })
        .sort((a, b) => {
          if (!list) return 0;
          switch (sortBy) {
            case 'price_asc':
              return (getPriceSortValue(a, list) ?? 99) - (getPriceSortValue(b, list) ?? 99);
            case 'price_desc':
              return (getPriceSortValue(b, list) ?? -1) - (getPriceSortValue(a, list) ?? -1);
            case 'rating_desc':
              return (getRatingSortValue(b, list) ?? -1) - (getRatingSortValue(a, list) ?? -1);
            default:
              return a.name.localeCompare(b.name);
          }
        }),
    [items, searchQuery, sortBy, selectedTypeId, list],
  );
  const currentItems = useMemo(
    () => filteredItems.filter((i) => i.status_id === activeStatusId),
    [filteredItems, activeStatusId],
  );

  if (!authLoading && !user && listId) {
    return <SharedListPreview listId={listId} />;
  }

  // CP20: the list's shape while it loads. Someone else's list depends on their privacy, follows and
  // blocks, so any failed read (including a background refresh) replaces what was shown with the failure.
  if (authLoading || loadingProfile || (canView && loadingList) || profileFailed || (canView && listFailed)) {
    const failed = profileFailed || listFailed;
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <main className="container px-4 pt-4 sm:px-6 lg:px-8">
          {failed
            ? <LoadFailure what="this list" onRetry={() => void (profileFailed ? refetchProfile() : refetchList())} />
            : <ListDetailSkeleton />}
        </main>
      </div>
    );
  }

  if (!ownerProfile) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <main className="container py-8 px-4 text-center">
          <p className="text-muted-foreground mb-4">User not found.</p>
          <Button asChild>
            <Link to="/explore">Back to Explore</Link>
          </Button>
        </main>
      </div>
    );
  }

  const ownerLabel = ownerProfile.display_name || ownerProfile.username || 'this account';

  if (!canView) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <main className="container py-8 px-4 max-w-3xl">
          <Button variant="ghost" size="sm" className="-ml-2 mb-4" onClick={() => navigate(-1)}>
            <ArrowLeft className="h-4 w-4 mr-1.5" />
            Back
          </Button>
          <div className="text-center py-16 bg-card rounded-xl">
            <Lock className="h-10 w-10 mx-auto text-muted-foreground/50 mb-3" />
            <h3 className="text-lg font-medium mb-1">This account is private</h3>
            <p className="text-muted-foreground text-sm">Follow {ownerLabel} to see their lists.</p>
          </div>
        </main>
      </div>
    );
  }

  if (!list) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <main className="container py-8 px-4 text-center">
          <p className="text-muted-foreground mb-4">List not found.</p>
          <Button asChild>
            <Link to={`/u/${userId}`}>Back to {ownerLabel}'s profile</Link>
          </Button>
        </main>
      </div>
    );
  }

  const hasValueSort = list.show_price || list.show_rating;

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main className="container py-4 sm:py-8 px-4 sm:px-6 lg:px-8 space-y-4 sm:space-y-6">
        <Button variant="ghost" size="sm" className="-ml-2" onClick={() => navigate(`/u/${userId}`)}>
          <ArrowLeft className="h-4 w-4 mr-1.5" />
          {ownerLabel}'s profile
        </Button>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-11 h-11 rounded-lg flex items-center justify-center text-xl shrink-0"
              style={{ backgroundColor: `${list.color}22` }}
            >
              {list.icon}
            </div>
            <div className="min-w-0">
              <h1 className="type-title truncate">{list.name}</h1>
              <p className="text-xs text-muted-foreground">
                {loadingItems || itemsFailed ? '' : `${items.length} item${items.length === 1 ? '' : 's'} · `}by {ownerLabel}
              </p>
            </div>
          </div>
          {!isOwnList && userId && (
            <UserSafetyMenu
              userId={userId}
              displayName={ownerLabel}
              contentType="custom_list"
              contentId={listId}
              onBlocked={() => navigate('/explore', { replace: true })}
            />
          )}
        </div>

        <Card>
          <CardContent className="p-4">
            <div className="relative mb-4">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                type="text"
                placeholder={`Search ${list.name.toLowerCase()}...`}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>

            {types.length > 0 && (
              <div className="mb-4">
                <ListTypesManager
                  listId={listId!}
                  types={types}
                  onTypesChange={() => {}}
                  modifyMode={false}
                  selectedTypeId={selectedTypeId}
                  onSelectType={setSelectedTypeId}
                />
              </div>
            )}

            <Tabs value={activeStatusId ?? undefined} onValueChange={(v) => setActiveStatusId(v)}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <TabsList>
                  {sortedStatuses.map((s) => (
                    <TabsTrigger key={s.id} value={s.id} className="flex items-center gap-2">
                      {s.name} ({filteredItems.filter((i) => i.status_id === s.id).length})
                    </TabsTrigger>
                  ))}
                </TabsList>

                <div className="flex items-center gap-2">
                  {hasValueSort && (
                    <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortBy)}>
                      <SelectTrigger className="h-11 w-auto min-w-[140px] gap-1.5 rounded-full border-0 bg-muted px-3.5 font-medium">
                        <SelectValue placeholder="Sort" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="name">Name (A-Z)</SelectItem>
                        {list.show_price && (
                          <>
                            <SelectItem value="price_asc">Price: Low to High</SelectItem>
                            <SelectItem value="price_desc">Price: High to Low</SelectItem>
                          </>
                        )}
                        {list.show_rating && (
                          <SelectItem value="rating_desc">Rating: High to Low</SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                  )}
                  <ListViewToggle value={viewMode} onChange={setViewMode} />
                </div>
              </div>

              <TabsContent value={activeStatusId ?? ''}>
                {loadingItems ? (
                  viewMode === 'list' ? <RowsSkeleton /> : <CardGridSkeleton count={4} />
                ) : itemsFailed ? (
                  <LoadFailure what="the items" onRetry={() => void refetchItems()} />
                ) : currentItems.length === 0 ? (
                  <div className="text-center py-12 text-muted-foreground">
                    <span className="text-3xl mb-2 block opacity-50">{list.icon}</span>
                    <p>
                      Nothing {sortedStatuses.find((s) => s.id === activeStatusId)?.name.toLowerCase() ?? ''} yet
                    </p>
                  </div>
                ) : viewMode === 'list' ? (
                  <div className="space-y-2">
                    {currentItems.map((item) => (
                      <div key={item.id} className="flex items-center gap-1">
                        <div className="min-w-0 flex-1">
                          <CustomListItemRow item={item} list={list} statuses={sortedStatuses} types={types} onOpenDetail={() => {}} />
                        </div>
                        {!isOwnList && <SaveItemButton item={item} list={list} onSave={setSaving} />}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid gap-3 sm:gap-4 grid-cols-1 lg:grid-cols-2 xl:grid-cols-3">
                    {currentItems.map((item) => (
                      <div key={item.id} className="relative">
                        <CustomListItemCard item={item} list={list} statuses={sortedStatuses} types={types} />
                        {!isOwnList && (
                          <div className="absolute right-2 top-2 rounded-full bg-card/90 shadow-sm">
                            <SaveItemButton item={item} list={list} onSave={setSaving} />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>

        {list.show_location && (
          <Card className="overflow-hidden">
            <CardContent className="p-0">
              <div className="h-[250px] sm:h-[400px] relative">
                <PublicListMapComponent
                    items={currentItems}
                    types={types}
                    focusedItemId={focusedItemId}
                    onFocusItem={setFocusedItemId}
                    flyToRef={mapFlyToRef}
                  />
              </div>
            </CardContent>
          </Card>
        )}
      </main>
      {!loadingItems && !itemsFailed && <QuickSaveSheet item={saving} onClose={() => setSaving(null)} />}
    </div>
  );
}

interface PublicListMapComponentProps {
  items: CustomListItem[];
  types: ManagedListType[];
  focusedItemId: string | null;
  onFocusItem: (id: string | null) => void;
  flyToRef: React.MutableRefObject<((lat: number, lng: number, itemId: string) => void) | null>;
}

// Pins are coloured and emoji-tagged by the item's first assigned type, so a
// list with several types is easy to scan. An item can carry more than one
// type, but a pin shows one: the first (by sort_order) wins.
function PublicListMapComponent({ items, types, focusedItemId, onFocusItem, flyToRef }: PublicListMapComponentProps) {
  const { center } = useMapCenter(items);
  const points = useMemo<MapPoint[]>(
    () =>
      items.map((item) => {
        const firstType = types.find((t) => (item.type_ids || []).includes(t.id));
        return {
          id: item.id,
          name: item.name,
          address: item.address,
          latitude: item.latitude,
          longitude: item.longitude,
          color: firstType?.color,
          icon: firstType?.icon,
        };
      }),
    [items, types],
  );
  return (
    <PlaceMap
      points={points}
      center={center}
      focusedId={focusedItemId}
      onSelect={onFocusItem}
      flyToRef={flyToRef}
    />
  );
}
