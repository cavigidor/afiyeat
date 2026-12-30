import { useListSelection } from '@/hooks/useListSelection';
import { useScreenVisible } from '@/lib/screenQuery';
import { BulkListActions, SelectableListItems, SelectListButton } from '@/components/lists/BulkListActions';
import { LocationFilter } from '@/components/lists/LocationFilter';
import { matchesListLocation, normalizeLocation } from '@/lib/listLocation';
import { confirmSelectedRows } from '@/lib/copySelectedItems';
import { fetchListPages } from '@/lib/listPages';
import { useListMotion } from '@/lib/motion/useListMotion';
import { OfficialCollectionAdminCard } from '@/components/picks/OfficialCollectionAdminCard';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@/lib/screenQuery';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import { Navbar } from '@/components/layout/Navbar';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/contexts/AuthContext';
import { movePersonalItem } from '@/lib/movePersonalItem';
import { supabase } from '@/integrations/supabase/client';
import { withApplePlaceDetails } from '@/lib/appleMaps';
import { ChevronLeft, Search, MoreHorizontal, Link2, Users, Lock, Globe, EyeOff, SlidersHorizontal, Trash2, X, Trophy, Dices, Map as MapIcon } from 'lucide-react';
import { SurpriseSheet } from '@/components/surprise/SurpriseSheet';
import { BADGES } from '@/lib/achievements/definitions';
import { sharedListPath } from '@/lib/navigation';
import { toast } from 'sonner';
import { ListMap as CustomListMapComponent } from '@/components/lists/v2/ListMap';
import { useFollowing } from '@/hooks/useFollowing';
import { CreateListDialog, type CustomList } from '@/components/lists/CreateListDialog';
import { AddCustomListItemDialog, type CustomListItem } from '@/components/lists/AddCustomListItemDialog';
import { ConvertToSharedListDialog } from '@/components/lists/ConvertToSharedListDialog';
import type { ManagedListType } from '@/hooks/useListTypeManagement';
import type { ManagedListStatus } from '@/hooks/useListStatusManagement';
import { getPriceSortValue, getRatingSortValue } from '@/lib/customListValues';
import { shareListLink } from '@/lib/shareList';
import { announceShareResult } from '@/lib/share';
import { useMyShareIdentity } from '@/hooks/useMyShareIdentity';
import { hapticWarning } from '@/lib/haptics';
import { LocationDeniedDialog } from '@/components/shared/LocationDeniedDialog';
import { NearMeButton } from '@/components/shared/NearMeButton';
import { ListDetailSkeleton, LoadFailure, RowsSkeleton, StaleNotice } from '@/components/loading/LoadStates';
import { CardGridSkeleton } from '@/components/shared/CardGridSkeleton';
import { useDeviceSetting } from '@/hooks/useDeviceSetting';
import { defaultViewOf, layoutOf, nounOf, presetForIcon, viewsFor, type ListView } from '@/lib/listPresets';
import { ListGlyph } from '@/components/lists/v2/ListGlyph';
import { CategoryChips, SortChip, StatusSegments, ViewMenu, type SortKey } from '@/components/lists/v2/ListControls';
import { ItemCard, ItemRow } from '@/components/lists/v2/ListItems';
import { categoriesOf, groupByCategory } from '@/lib/listItemDisplay';
import { QuickAddBar, QuickAddSheet } from '@/components/lists/v2/QuickAdd';
import { ItemSheet } from '@/components/lists/v2/ItemSheet';
import { CustomizeSheet } from '@/components/lists/v2/CustomizeSheet';
import { cn } from '@/lib/utils';
import { detailSummary, fetchListFields, fetchListValues } from '@/lib/itemDetails';



async function fetchList(listId: string, userId: string): Promise<CustomList | null> {
  const { data, error } = await supabase
    .from('custom_lists')
    .select('*')
    .eq('id', listId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data as unknown as CustomList | null;
}

async function fetchItems(listId: string): Promise<CustomListItem[]> {
  const rows = await fetchListPages((first, last) => supabase
    .from('custom_list_items')
    .select('*, images:custom_list_item_images(id, image_url), status:custom_list_statuses(id, name, sort_order)')
    .eq('list_id', listId)
    .order('created_at', { ascending: false }).order('id').range(first, last));
  return withApplePlaceDetails(rows as CustomListItem[]);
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

const isView = (v: string): v is ListView => v === 'list' || v === 'cards' || v === 'grouped' || v === 'map';
const isSort = (v: string): v is SortKey => ['recent', 'name', 'rating', 'price_asc', 'price_desc'].includes(v);
const NO_CATEGORY = '__none__';

export default function CustomListDetail() {
  const { listId } = useParams<{ listId: string }>();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [editOpen, setEditOpen] = useState(false);
  const [editItem, setEditItem] = useState<CustomListItem | null>(null);
  const [pendingEditId, setPendingEditId] = useState<string | null>(null);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [sheetItemId, setSheetItemId] = useState<string | null>(null);
  const [surpriseOpen, setSurpriseOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  const [deleteItem, setDeleteItem] = useState<CustomListItem | null>(null);
  const [deleteListOpen, setDeleteListOpen] = useState(false);
  const [activeStatusId, setActiveStatusId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [locationQuery, setLocationQuery] = useState('');
  const screenVisible = useScreenVisible();
  const [focusedItemId, setFocusedItemId] = useState<string | null>(null);
  const mapFlyToRef = useRef<((lat: number, lng: number, itemId: string) => void) | null>(null);
  const mapFlyToMeRef = useRef<(() => void) | null>(null);
  const [locationDeniedOpen, setLocationDeniedOpen] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth');
  }, [user, authLoading, navigate]);

  const { data: list, isLoading: loadingList, isError: listFailed, refetch: refetchList } = useQuery({
    queryKey: ['custom_list', listId, user?.id],
    queryFn: () => fetchList(listId!, user!.id),
    enabled: !!user && !!listId,
  });

  const { data: items = [], isLoading: loadingItems, isError: itemsFailed, refetch: refetchItems, dataUpdatedAt: itemsAt } = useQuery({
    queryKey: ['custom_list_items', listId],
    queryFn: () => fetchItems(listId!),
    enabled: !!listId && !!list,
  });

  const { data: types = [] } = useQuery({
    queryKey: ['custom_list_types', listId],
    queryFn: () => fetchTypes(listId!),
    enabled: !!listId,
  });

  const { data: statuses = [] } = useQuery({
    queryKey: ['custom_list_statuses', listId],
    queryFn: () => fetchStatuses(listId!),
    enabled: !!listId,
  });

  useEffect(() => {
    if (loadingItems || itemsFailed) return;
    const exists = (id: string) => items.some((i) => i.id === id);
    if (sheetItemId && !exists(sheetItemId)) setSheetItemId(null);
    if (editItem && !exists(editItem.id)) { setEditOpen(false); setEditItem(null); }
    if (deleteItem && !exists(deleteItem.id)) setDeleteItem(null);
  }, [loadingItems, itemsFailed, items, sheetItemId, editItem, deleteItem]);

  // CP14: /my-lists/:id?item=<id> (Surprise Me's "View item") opens that saved item, on its own status.
  // An item that's gone simply isn't opened; the list shows as usual.
  const wantedItem = searchParams.get('item');
  useEffect(() => {
    if (!wantedItem || loadingItems || !list) return;
    const found = items.find((i) => i.id === wantedItem);
    if (found) {
      if (found.status_id) setActiveStatusId(found.status_id);
      setSheetItemId(found.id);
    }
    setSearchParams((p) => { p.delete('item'); return p; }, { replace: true });
  }, [wantedItem, loadingItems, list, items, setSearchParams]);

  // Preset fields (owner-only). When the tables aren't there, `available` is false and nothing changes.
  const { data: fieldsState } = useQuery({
    queryKey: ['custom_list_fields', listId],
    queryFn: () => fetchListFields(listId!),
    enabled: !!listId && !!list,
    staleTime: 60_000,
  });
  const listFields = fieldsState?.available ? fieldsState.fields : null;
  const valuesQuery = useQuery({
    queryKey: ['custom_list_values', listId],
    queryFn: () => fetchListValues(listId!),
    enabled: !!listId && !!listFields?.length,
  });
  const itemValues = valuesQuery.data ?? {};
  // The editor only offers details once the saved values are in, so saving can't overwrite ones it hasn't seen.
  const editorFields = listFields?.length && valuesQuery.isSuccess ? listFields : null;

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

  // A category that was deleted (or renamed away) shouldn't leave the list filtered to nothing.
  useEffect(() => {
    if (categoryId && categoryId !== NO_CATEGORY && !types.some((t) => t.id === categoryId)) setCategoryId(null);
  }, [types, categoryId]);

  // View and sort are remembered per list, on this device.
  const isV2Preset = !!list && !!presetForIcon(list.icon) && ['🍽️', '🍸', '🫘', '☕', '🛍️', '🌍'].includes(list.icon);
  const [storedView, setView] = useDeviceSetting<ListView>(`list-view-${listId}`, list ? defaultViewOf(list) : 'list', isView);
  const [sortBy, setSortBy] = useDeviceSetting<SortKey>(`list-sort-${listId}`, isV2Preset ? 'recent' : 'name', isSort);

  const { data: following = [] } = useFollowing(user?.id);
  const shareIdentity = useMyShareIdentity();

  const handleShareLink = async () => {
    if (!user || !list) return;
    const result = await shareListLink(user.id, list.id, list.name, shareIdentity.referralCode);
    announceShareResult(result, { privateProfile: shareIdentity.isPrivate });
  };

  const invalidateItems = () => {
    queryClient.invalidateQueries({ queryKey: ['custom_list_items', listId] });
    queryClient.invalidateQueries({ queryKey: ['custom_list_values', listId] });
    queryClient.invalidateQueries({ queryKey: ['custom_list_item_counts', user?.id] });
  };
  const invalidateList = () => {
    queryClient.invalidateQueries({ queryKey: ['custom_list', listId, user?.id] });
    queryClient.invalidateQueries({ queryKey: ['custom_lists', user?.id] });
  };
  const invalidateTypes = () => {
    queryClient.invalidateQueries({ queryKey: ['custom_list_types', listId] });
    invalidateItems();
  };
  const invalidateStatuses = () => {
    queryClient.invalidateQueries({ queryKey: ['custom_list_statuses', listId] });
    invalidateItems();
  };

  // "Save and add details": open the editor once the new item is in the refetched items.
  useEffect(() => {
    if (!pendingEditId) return;
    const found = items.find((i) => i.id === pendingEditId);
    if (found) { setEditItem(found); setEditOpen(true); setPendingEditId(null); }
  }, [items, pendingEditId]);

  // Search and category apply to every status; the status tabs show what's left in each.
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const result = items
      .filter((item) => !list?.show_location || matchesListLocation(item, locationQuery))
      .filter((i) => {
        if (!categoryId) return true;
        const cats = categoriesOf(i, types);
        return categoryId === NO_CATEGORY ? cats.length === 0 : cats.some((c) => c.id === categoryId);
      })
      .filter((i) => !q || i.name.toLowerCase().includes(q) || i.address?.toLowerCase().includes(q) || i.notes?.toLowerCase().includes(q));
    if (!list) return result;
    const byName = (a: CustomListItem, b: CustomListItem) => a.name.localeCompare(b.name);
    return [...result].sort((a, b) => {
      switch (sortBy) {
        case 'recent': return (b.created_at ?? '').localeCompare(a.created_at ?? '') || byName(a, b);
        // Unrated and unpriced items go last, not first, whichever way the list is sorted.
        case 'rating': return (getRatingSortValue(b, list) ?? -Infinity) - (getRatingSortValue(a, list) ?? -Infinity) || byName(a, b);
        case 'price_asc': return (getPriceSortValue(a, list) ?? Infinity) - (getPriceSortValue(b, list) ?? Infinity) || byName(a, b);
        case 'price_desc': return (getPriceSortValue(b, list) ?? -Infinity) - (getPriceSortValue(a, list) ?? -Infinity) || byName(a, b);
        default: return byName(a, b);
      }
    });
  }, [items, types, categoryId, searchQuery, sortBy, list, locationQuery]);

  const currentItems = useMemo(() => filteredItems.filter((i) => i.status_id === activeStatusId), [filteredItems, activeStatusId]);
  const selectionScope = JSON.stringify([user?.id, listId, activeStatusId, categoryId, searchQuery, normalizeLocation(locationQuery)]);
  const selection = useListSelection({ scope: selectionScope,
    available: !!user && !!list && !listFailed && !loadingItems && !itemsFailed && screenVisible,
    active: currentItems, all: filteredItems,
  });
  // CP23: a filter change doesn't remount the list; rows that newly appear rise in (useListMotion).
  // (Keyed by the stored layout: the hook must run before this screen's early returns.)
  const listMotion = useListMotion<HTMLDivElement>(currentItems.map((i) => i.id), `${storedView}|${activeStatusId}|${categoryId}`);

  const handleMove = async (item: CustomListItem, statusId: string, owns: () => boolean) => {
    const confirmed = await movePersonalItem(item, statusId);
    if (!owns()) { invalidateItems(); return false; }
    if (!confirmed) {
      toast.error('Couldn’t move it. Check your connection and try again.');
      return false;
    }
    const target = sortedStatuses.find((s) => s.id === statusId);
    toast.success(target ? `Moved to ${target.name}` : 'Updated');
    invalidateItems();
    return true;
  };

  const handleDeleteItem = async () => {
    if (!deleteItem) return;
    const { error } = await supabase.from('custom_list_items').delete().eq('id', deleteItem.id);
    if (error) {
      toast.error('Couldn’t delete it. Check your connection and try again.');
    } else {
      void hapticWarning();
      toast.success(`${deleteItem.name} deleted`);
      setSheetItemId(null);
      invalidateItems();
    }
    setDeleteItem(null);
  };

  const handleDeleteList = async () => {
    if (!list) return;
    const { error } = await supabase.from('custom_lists').delete().eq('id', list.id);
    if (error) {
      toast.error('Couldn’t delete the list. Check your connection and try again.');
      return;
    }
    toast.success(`${list.name} deleted`);
    queryClient.invalidateQueries({ queryKey: ['custom_lists', user?.id] });
    queryClient.invalidateQueries({ queryKey: ['custom_list_item_counts', user?.id] });
    navigate('/my-lists');
  };

  // CP20: keep the page's frame (navigation, back button) and show the list's shape while it loads; a
  // failed load is an error with a retry, not "List not found".
  if (authLoading || loadingList || (listFailed && !list)) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <main className="container px-4 pt-2 sm:px-6 lg:px-8">
          <Button variant="ghost" size="sm" className="-ml-2 gap-1 px-2 h-11" onClick={() => navigate('/my-lists')}>
            <ChevronLeft className="h-5 w-5" />
            Lists
          </Button>
          {listFailed && !list ? <LoadFailure what="this list" onRetry={() => void refetchList()} /> : <div className="mt-2"><ListDetailSkeleton /></div>}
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
            <Link to="/my-lists">Back to Lists</Link>
          </Button>
        </main>
      </div>
    );
  }

  const layout = layoutOf(list);
  const listBadge = BADGES.find((b) => b.presetKey && b.presetKey === presetForIcon(list.icon)?.key) ?? null;
  const noun = nounOf(list);
  const viewOptions = viewsFor(list, {
    categories: types.length,
    withPhotos: items.filter((i) => (i.images?.length ?? 0) > 0).length,
    withCoords: items.filter((i) => i.latitude != null && i.longitude != null).length,
  });
  // A remembered view that this list can't show right now (e.g. Map after Location was turned off) falls back to List.
  const view: ListView = viewOptions.find((o) => o.view === storedView)?.available ? storedView : 'list';
  const sheetItem = items.find((i) => i.id === sheetItemId) ?? null;

  const countsKnown = !loadingItems && !(itemsFailed && !itemsAt);
  const segments = sortedStatuses.map((s) => ({ id: s.id, label: s.name, count: countsKnown ? filteredItems.filter((i) => i.status_id === s.id).length : null }));
  const summary = loadingItems || (itemsFailed && !itemsAt)
    ? '' // CP20: don't claim "No … yet" before the items are known
    : items.length === 0
    ? `No ${noun.many} yet`
    : sortedStatuses.map((s) => `${items.filter((i) => i.status_id === s.id).length} ${s.name.toLowerCase()}`).join(' · ');
  const uncategorized = items.some((i) => categoriesOf(i, types).length === 0);
  const chips = [
    ...types.map((t) => ({ id: t.id, label: t.name, icon: t.icon })),
    ...(types.length > 0 && uncategorized ? [{ id: NO_CATEGORY, label: layout === 'travel' ? 'Not grouped yet' : 'No category' }] : []),
  ];
  const sortOptions: { key: SortKey; label: string }[] = [
    { key: 'recent', label: 'Recently added' },
    { key: 'name', label: 'Name A–Z' },
    ...(list.show_rating ? [{ key: 'rating' as const, label: 'Highest rated' }] : []),
    ...(list.show_price ? [{ key: 'price_asc' as const, label: 'Price: low to high' }, { key: 'price_desc' as const, label: 'Price: high to low' }] : []),
  ];
  const audience = list.visibility === 'private'
    ? { Icon: Lock, label: 'Only me' }
    : list.visibility === 'anonymous'
      ? { Icon: EyeOff, label: 'Anonymous' }
      : shareIdentity.isPrivate ? { Icon: Users, label: 'Followers' } : { Icon: Globe, label: 'Everyone' };
  const activeStatus = sortedStatuses.find((s) => s.id === activeStatusId);
  const openItem = (item: CustomListItem) => setSheetItemId(item.id);
  const emptyText = searchQuery.trim()
    ? `Nothing matches “${searchQuery.trim()}”`
    : categoryId
      ? `Nothing ${activeStatus ? activeStatus.name.toLowerCase() : ''} in this category`
      : items.length === 0
        ? `Add your first ${noun.one} below`
        : `Nothing ${activeStatus ? activeStatus.name.toLowerCase() : ''} yet`;

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main className="container px-4 pt-2 sm:px-6 lg:px-8 pb-[calc(56px+env(safe-area-inset-bottom,0px)+96px)] md:pb-28">
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="sm" className="-ml-2 gap-1 px-2 h-11" onClick={() => navigate('/my-lists')}>
            <ChevronLeft className="h-5 w-5" />
            Lists
          </Button>
          <div className="flex items-center">
            <SelectListButton active={selection.enabled} disabled={loadingItems || itemsFailed}
              onClick={() => { if (selection.enabled) selection.stop(); else { setSheetItemId(null); setFocusedItemId(null); selection.start(); } }} />
            <Button variant="ghost" size="icon" aria-label={searchOpen ? 'Close search' : `Search ${list.name}`} aria-pressed={searchOpen}
              onClick={() => { setSearchOpen((o) => !o); if (searchOpen) setSearchQuery(''); }}>
              {searchOpen ? <X className="h-5 w-5" /> : <Search className="h-5 w-5" />}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="List options">
                  <MoreHorizontal className="h-5 w-5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuItem onClick={() => setSurpriseOpen(true)}>
                  <Dices className="mr-2 h-4 w-4" />Surprise me
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setCustomizeOpen(true)}>
                  <SlidersHorizontal className="mr-2 h-4 w-4" />Customize list
                </DropdownMenuItem>
                {(list.visibility ?? 'profile') === 'profile' ? (
                  <DropdownMenuItem onClick={handleShareLink}>
                    <Link2 className="mr-2 h-4 w-4" />Share link
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem disabled className="whitespace-normal text-xs">Links are only for lists shown on your profile.</DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => setConvertOpen(true)}>
                  <Users className="mr-2 h-4 w-4" />Make a shared list with a friend
                </DropdownMenuItem>
                {/* CP27: selects the whole (filtered) list for review; "Open in Google Maps" is then in the selection bar. */}
                {list.show_location && (
                  <DropdownMenuItem disabled={loadingItems || itemsFailed || !filteredItems.length}
                    onClick={() => { setSheetItemId(null); setFocusedItemId(null); selection.startWithAll(); }}>
                    <MapIcon className="mr-2 h-4 w-4" />Export to Google Maps
                  </DropdownMenuItem>
                )}
                {/* CP6: this list type's badge progress, tucked away here rather than on the list. */}
                {listBadge && (
                  <DropdownMenuItem onClick={() => navigate(`/achievements?badge=${listBadge.id}`)}>
                    <Trophy className="mr-2 h-4 w-4" />{listBadge.name} badge progress
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setDeleteListOpen(true)} className="text-destructive focus:text-destructive">
                  <Trash2 className="mr-2 h-4 w-4" />Delete list
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div className="mt-1 flex items-center gap-3">
          <ListGlyph icon={list.icon} color={list.color} size="lg" />
          <div className="min-w-0 flex-1">
            <h1 className="line-clamp-2 [overflow-wrap:anywhere] type-title">{list.name}</h1>
            {/* CP16: who can see it is part of the summary line, not a small pill; it's changed from Customize (in the list menu). */}
            <p className="type-meta flex min-w-0 items-center gap-1.5">
              <span className="truncate">{summary}</span>
              <span aria-hidden>·</span>
              <audience.Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="shrink-0"><span className="sr-only">Visible to </span>{audience.label}</span>
            </p>
          </div>

        </div>
        {list.visibility === 'anonymous' && list.discovery_token && (
          <Link to={`/lists/discover/${list.discovery_token}`} className="mt-1 inline-block text-xs text-primary underline-offset-2 hover:underline">
            See what others see
          </Link>
        )}

        {searchOpen && (
          <div className="mt-3 flex h-11 items-center gap-2 rounded-xl border bg-card px-3 animate-in fade-in-0 slide-in-from-top-1 duration-150">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input autoFocus value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder={`Search ${list.name}`}
              aria-label={`Search ${list.name}`} className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground" />
          </div>
        )}

        <div className="mt-4 space-y-3">
          {list.show_location && <LocationFilter value={locationQuery} onChange={setLocationQuery}
            count={countsKnown ? filteredItems.length : null} usesApple={items.some((item) => item.appleFilled?.address)} />}
          {segments.length > 0 && <StatusSegments segments={segments} value={activeStatusId} onChange={setActiveStatusId} />}
          {chips.length > 0 ? (
            <CategoryChips chips={chips} value={categoryId} onChange={setCategoryId}
              trailing={sortOptions.length > 1 ? <SortChip value={sortBy} onChange={setSortBy} options={sortOptions} /> : undefined} />
          ) : sortOptions.length > 1 ? (
            <div className="flex justify-end"><SortChip value={sortBy} onChange={setSortBy} options={sortOptions} /></div>
          ) : null}
        </div>

        <div className="mt-3">
          {itemsFailed && itemsAt > 0 && <div className="mb-2"><StaleNotice onRetry={() => void refetchItems()} /></div>}
          {loadingItems ? (
            view === 'cards' ? <CardGridSkeleton count={4} /> : <RowsSkeleton />
          ) : itemsFailed && !itemsAt ? (
            <LoadFailure what="this list’s items" onRetry={() => void refetchItems()} />
          ) : selection.enabled ? (
            <SelectableListItems selection={selection} showLocation={list.show_location} grid={view === 'cards'} status={activeStatus?.name ?? 'Current status'} />
          ) : view === 'map' ? (
            <div className="space-y-3">
              <div className="relative h-[52vh] min-h-[280px] overflow-hidden rounded-2xl border">
                <CustomListMapComponent
                  items={currentItems}
                  types={types}
                  focusedItemId={focusedItemId}
                  onFocusItem={setFocusedItemId}
                  flyToRef={mapFlyToRef}
                  flyToMeRef={mapFlyToMeRef}
                  onLocationDenied={() => setLocationDeniedOpen(true)}
                />
                <NearMeButton onClick={() => mapFlyToMeRef.current?.()} />
              </div>
              <div className="divide-y">
                {currentItems.map((item) => (
                  <div key={item.id} className={cn(item.id === focusedItemId && 'bg-primary/5')}>
                    <ItemRow item={item} list={list} types={types} onOpen={() => openItem(item)} detail={detailSummary(listFields, itemValues[item.id])} />
                  </div>
                ))}
              </div>
            </div>
          ) : currentItems.length === 0 ? (
            <div className="flex flex-col items-center py-14 text-center text-muted-foreground animate-in fade-in-0 duration-300">
              <ListGlyph icon={list.icon} color={list.color} size="lg" className="mb-3 opacity-80" />
              <p>{locationQuery ? 'No items match this location' : emptyText}</p>
            </div>
          ) : view === 'cards' ? (
            <div key='cards' ref={listMotion} className='grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4'>
              {currentItems.map((item) => <ItemCard key={item.id} item={item} list={list} types={types} onOpen={() => openItem(item)} />)}
            </div>
          ) : view === 'grouped' ? (
            <div key='grouped' ref={listMotion} className='space-y-4'>
              {groupByCategory(currentItems, types, layout === 'travel' ? 'Not grouped yet' : 'No category').map((g) => (
                <section key={g.key} aria-label={g.title}>
                  <h2 className="sticky top-0 z-10 -mx-4 flex items-center justify-between bg-background px-4 py-2 type-label text-foreground">
                    <span className="truncate">{g.title}</span>
                    <span className="tabular-nums text-muted-foreground">{g.items.length}</span>
                  </h2>
                  <div className="divide-y">
                    {g.items.map((item) => <ItemRow key={item.id} item={item} list={list} types={types} onOpen={() => openItem(item)} detail={detailSummary(listFields, itemValues[item.id])} />)}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <div key='list' ref={listMotion} className='divide-y'>
              {currentItems.map((item) => <ItemRow key={item.id} item={item} list={list} types={types} onOpen={() => openItem(item)} detail={detailSummary(listFields, itemValues[item.id])} />)}
            </div>
          )}
        </div>
        {/* CP11: admins only (the server decides); renders nothing for everyone else. */}
        <OfficialCollectionAdminCard list={list} />
      </main>

      {user && <BulkListActions key={selectionScope} selection={selection} viewer={user.id}
        source={{ kind: 'personal', id: list.id, name: list.name, icon: list.icon, showNotes: list.show_notes,
          showRating: list.show_rating, showLocation: list.show_location }}
        recheck={async (ids) => {
          const fresh = await fetchList(list.id, user.id);
          if (!fresh || fresh.name !== list.name || fresh.show_location !== list.show_location ||
            fresh.show_notes !== list.show_notes || fresh.show_rating !== list.show_rating) throw new Error('The list changed. Reopen the preview.');
          return confirmSelectedRows(await fetchItems(list.id), ids);
        }} />}
      {!selection.enabled && <QuickAddBar list={list} onOpen={() => setQuickAddOpen(true)}>
        <ViewMenu options={viewOptions} value={view} onChange={setView} />
      </QuickAddBar>}

      <QuickAddSheet
        open={quickAddOpen}
        onOpenChange={setQuickAddOpen}
        list={list}
        types={types}
        statuses={sortedStatuses}
        statusId={activeStatusId}
        categoryId={categoryId && categoryId !== NO_CATEGORY ? categoryId : null}
        onSaved={() => invalidateItems()}
        onSavedOpenDetails={(id) => setPendingEditId(id)}
      />

      <ItemSheet
        item={sheetItem}
        list={list}
        types={types}
        statuses={sortedStatuses}
        onClose={() => setSheetItemId(null)}
        onEdit={(item) => { setSheetItemId(null); setEditItem(item); setEditOpen(true); }}
        onDelete={(item) => setDeleteItem(item)}
        onMove={handleMove}
        isAvailable={(id) => items.some((i) => i.id === id)}
        fields={listFields}
        values={sheetItem ? itemValues[sheetItem.id] : undefined}
      />

      <AddCustomListItemDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        list={list}
        types={types}
        statuses={sortedStatuses}
        onSuccess={invalidateItems}
        editItem={editItem}
        fields={editorFields}
        itemValues={editItem ? itemValues[editItem.id] : undefined}
      />

      <CustomizeSheet
        open={customizeOpen}
        onOpenChange={setCustomizeOpen}
        list={list}
        types={types}
        statuses={sortedStatuses}
        view={view}
        viewOptions={viewOptions}
        onViewChange={setView}
        onListChanged={invalidateList}
        onTypesChanged={invalidateTypes}
        onStatusesChanged={invalidateStatuses}
        onOpenAllSettings={() => { setCustomizeOpen(false); setSettingsOpen(true); }}
        fieldsState={fieldsState}
        onFieldsChanged={() => queryClient.invalidateQueries({ queryKey: ['custom_list_fields', listId] })}
      />

      <CreateListDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        onSuccess={invalidateList}
        editList={list}
      />

      <SurpriseSheet open={surpriseOpen} onOpenChange={setSurpriseOpen} listId={list.id} listName={list.name} />
      <ConvertToSharedListDialog
        open={convertOpen}
        onOpenChange={setConvertOpen}
        list={list}
        items={items}
        statuses={sortedStatuses}
        following={following}
        onSuccess={(newListId) => navigate(sharedListPath(newListId))}
      />

      <AlertDialog open={!!deleteItem} onOpenChange={(o) => !o && setDeleteItem(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteItem?.name}?</AlertDialogTitle>
            <AlertDialogDescription>This removes it and its photos from {list.name}. This can’t be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteItem} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteListOpen} onOpenChange={setDeleteListOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {list.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the list and its {items.length} {items.length === 1 ? noun.one : noun.many}, with their photos. This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteList} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete list</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <LocationDeniedDialog open={locationDeniedOpen} onOpenChange={setLocationDeniedOpen} />
    </div>
  );
}
