import { useListSelection } from '@/hooks/useListSelection';
import { useScreenVisible } from '@/lib/screenQuery';
import { BulkListActions, SelectableListItems, SelectListButton } from '@/components/lists/BulkListActions';
import { LocationFilter } from '@/components/lists/LocationFilter';
import { matchesListLocation, normalizeLocation } from '@/lib/listLocation';
import { confirmSelectedRows } from '@/lib/copySelectedItems';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PERMISSION_GATE } from '@/lib/queryClient';
import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@/lib/screenQuery';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, Map as MapIcon, MoreHorizontal, Search, SlidersHorizontal, Trash2, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ListDetailSkeleton, LoadFailure, RowsSkeleton } from '@/components/loading/LoadStates';
import { CardGridSkeleton } from '@/components/shared/CardGridSkeleton';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { AnimalAvatar } from '@/components/shared/AnimalAvatar';
import { SharedItemExtras, type MemberProfile } from '@/components/shared/SharedItemExtras';
import { AddCustomListItemDialog } from '@/components/lists/AddCustomListItemDialog';
import { ListGlyph } from '@/components/lists/v2/ListGlyph';
import { CategoryChips, SortChip, StatusSegments, ViewMenu, type SortKey } from '@/components/lists/v2/ListControls';
import { ItemCard, ItemRow } from '@/components/lists/v2/ListItems';
import { QuickAddBar, QuickAddSheet } from '@/components/lists/v2/QuickAdd';
import { ItemSheet } from '@/components/lists/v2/ItemSheet';
import { CustomizeSheet } from '@/components/lists/v2/CustomizeSheet';
import { ListMap } from '@/components/lists/v2/ListMap';
import { NearMeButton } from '@/components/shared/NearMeButton';
import { LocationDeniedDialog } from '@/components/shared/LocationDeniedDialog';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { useDeviceSetting } from '@/hooks/useDeviceSetting';
import { hapticWarning } from '@/lib/haptics';
import { getPriceSortValue, getRatingSortValue } from '@/lib/customListValues';
import { categoriesOf, groupByCategory } from '@/lib/listItemDisplay';
import { nounOf, viewsFor, type ListView } from '@/lib/listPresets';
import { fetchSharedItems, fetchSharedList, moveSharedItem, runSharedPhotoCleanup, SharedItemConflict, type SharedItem } from '@/lib/sharedLists';
import { cn } from '@/lib/utils';

const isView = (v: string): v is ListView => v === 'list' || v === 'cards' || v === 'grouped' || v === 'map';
const isSort = (v: string): v is SortKey => ['recent', 'name', 'rating', 'price_asc', 'price_desc'].includes(v);
const NO_CATEGORY = '__none__';

interface SharedListDetailProps {
  listId: string;
  onBack: () => void;
  /** Called after the list has been deleted, so the page can leave it. */
  onDeleted: () => void;
}

/**
 * CP15.1: one shared (two-person) list, on the same Lists V2 screen as personal lists - status tabs with
 * counts, categories, search, sort, List/Cards/Map, quick add, the item sheet and Customize. What's only
 * here: the partner header, who added each item, visit dates and comments. The configuration is the
 * list's, so both members see the same statuses, categories and fields; view and sort stay per device.
 * Rendered by pages/SharedListDetail.tsx at /my-lists/shared/:listId.
 */
export function SharedListDetail({ listId, onBack, onDeleted }: SharedListDetailProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editItem, setEditItem] = useState<SharedItem | null>(null);
  const [pendingEditId, setPendingEditId] = useState<string | null>(null);
  const [sheetItemId, setSheetItemId] = useState<string | null>(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [deleteItem, setDeleteItem] = useState<SharedItem | null>(null);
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

  // Keys are per list and per signed-in account, so another account on this device never sees this cache.
  const listKey = ['shared_list', listId, user?.id];
  const itemsKey = ['shared_list_items', listId, user?.id];

  const { data, isLoading: loadingList, isError: listError, refetch: refetchList } = useQuery({
    ...PERMISSION_GATE, // CP20.1: re-checked on every visit, never kept after
    queryKey: listKey,
    queryFn: () => fetchSharedList(listId),
    enabled: !!user,
  });
  const list = data?.list ?? null;
  const statuses = useMemo(() => data?.statuses ?? [], [data]);
  const types = useMemo(() => data?.types ?? [], [data]);

  const { data: cachedItems, isLoading: loadingItems, isError: itemsError, refetch: refetchItems } = useQuery({
    ...PERMISSION_GATE,
    queryKey: itemsKey,
    queryFn: () => fetchSharedItems(list!),
    enabled: !!list,
  });
  // CP20.1: a shared list's items depend on membership. When they can't be re-read, nothing cached is
  // shown anywhere on the screen - list, counts, summaries or an open item sheet (it closes). An open
  // editor keeps what the person typed; saving re-checks access on the server.
  const items = useMemo(() => (itemsError ? [] : cachedItems ?? []), [itemsError, cachedItems]);

  const { data: profiles = {} } = useQuery({
    queryKey: ['shared_list_members', listId, list?.user_a, list?.user_b],
    queryFn: async () => {
      const { data: rows, error } = await supabase.from('profiles')
        .select('user_id, username, display_name, avatar_emoji, avatar_color')
        .in('user_id', [list!.user_a, list!.user_b]);
      if (error) throw error;
      return Object.fromEntries((rows || []).map((p) => [p.user_id, p])) as Record<string, MemberProfile>;
    },
    enabled: !!list,
    ...PERMISSION_GATE,
  });

  const [storedView, setView] = useDeviceSetting<ListView>(`shared-list-view-${listId}`, 'list', isView);
  const [sortBy, setSortBy] = useDeviceSetting<SortKey>(`shared-list-sort-${listId}`, 'recent', isSort);

  useEffect(() => {
    if (statuses.length === 0) return;
    if (!activeStatusId || !statuses.some((s) => s.id === activeStatusId)) setActiveStatusId(statuses[0].id);
  }, [statuses, activeStatusId]);
  useEffect(() => {
    if (categoryId && categoryId !== NO_CATEGORY && !types.some((t) => t.id === categoryId)) setCategoryId(null);
  }, [types, categoryId]);

  // /my-lists/shared/:id?item=<id> opens that item on its own status (as on personal lists).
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

  // Only restore user-entered text on an explicit reopen with fresh access.
  const drafts = useRef(new Map<string, { name?: string; notes?: string; comment?: string }>());
  const itemAccess = !!list && !!cachedItems && !loadingItems && !itemsError;
  const editing = editItem && itemAccess ? items.find((i) => i.id === editItem.id) : null;
  const deleting = deleteItem && itemAccess ? items.find((i) => i.id === deleteItem.id) : null;
  useEffect(() => {
    if (listError || (!loadingList && !list) || itemsError) {
      setPendingEditId(null);
      if (wantedItem) setSearchParams((p) => { p.delete('item'); return p; }, { replace: true });
    }
    if (!itemAccess) {
      setQuickAddOpen(false);
      setCustomizeOpen(false);
      setDeleteListOpen(false);
      setLocationDeniedOpen(false);
    }
    const available = (id: string | null) => itemAccess && items.some((i) => i.id === id);
    if (sheetItemId && !available(sheetItemId)) setSheetItemId(null);
    if (focusedItemId && !available(focusedItemId)) setFocusedItemId(null);
    if (editItem && !editing) { setEditItem(null); setEditOpen(false); }
    if (deleteItem && !deleting) setDeleteItem(null);
  }, [itemAccess, listError, loadingList, list, itemsError, items, sheetItemId, focusedItemId, editItem, editing, deleteItem, deleting, wantedItem, setSearchParams]);

  // Save and add details: open the editor once the new item is in the refetched items.
  useEffect(() => {
    if (!pendingEditId) return;
    const found = items.find((i) => i.id === pendingEditId);
    if (found) { setEditItem(found); setEditOpen(true); setPendingEditId(null); }
  }, [items, pendingEditId]);

  const invalidateItems = () => {
    void queryClient.invalidateQueries({ queryKey: ['shared_list_items', listId] });
    void queryClient.invalidateQueries({ queryKey: ['shared_lists_preview'] });
  };
  const invalidateList = () => {
    void queryClient.invalidateQueries({ queryKey: ['shared_list', listId] });
    void queryClient.invalidateQueries({ queryKey: ['shared_lists_preview'] });
  };
  const invalidateAll = () => { invalidateList(); invalidateItems(); };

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
    const byName = (a: SharedItem, b: SharedItem) => a.name.localeCompare(b.name);
    return [...result].sort((a, b) => {
      switch (sortBy) {
        case 'recent': return (b.created_at ?? '').localeCompare(a.created_at ?? '') || byName(a, b);
        case 'rating': return (getRatingSortValue(b, list) ?? -Infinity) - (getRatingSortValue(a, list) ?? -Infinity) || byName(a, b);
        case 'price_asc': return (getPriceSortValue(a, list) ?? Infinity) - (getPriceSortValue(b, list) ?? Infinity) || byName(a, b);
        case 'price_desc': return (getPriceSortValue(b, list) ?? -Infinity) - (getPriceSortValue(a, list) ?? -Infinity) || byName(a, b);
        default: return byName(a, b);
      }
    });
  }, [items, types, categoryId, searchQuery, sortBy, list, locationQuery]);

  const currentItems = useMemo(() => filteredItems.filter((i) => i.status_id === activeStatusId), [filteredItems, activeStatusId]);
  const selectionScope = JSON.stringify([user?.id, listId, activeStatusId, categoryId, searchQuery, normalizeLocation(locationQuery)]);
  const selection = useListSelection({ scope: selectionScope, available: !!user && itemAccess && screenVisible,
    active: currentItems, all: filteredItems,
  });
  const statusCounts = useMemo(
    () => Object.fromEntries(statuses.map((s) => [s.id, items.filter((i) => i.status_id === s.id).length])),
    [statuses, items],
  );

  const handleMove = async (item: SharedItem, statusId: string, owns: () => boolean) => {
    if (!list) return false;
    try {
      const updated = await moveSharedItem(list, statuses, item, statusId);
      if (!owns()) { invalidateItems(); return false; }
      // Use the authorized returning row. A new membership fetch would dismiss the
      // sheet before feedback can be seen. Foreground checks still take precedence.
      queryClient.setQueryData<SharedItem[]>(itemsKey, (rows) => rows?.map((r) => r.id === item.id ? updated : r));
      void queryClient.invalidateQueries({ queryKey: ['shared_lists_preview'] });
    } catch (error) {
      if (error instanceof SharedItemConflict) invalidateItems();
      if (!owns()) return false;
      toast.error(error instanceof SharedItemConflict ? 'This item changed. Try again after it refreshes.' : 'Couldn’t move it. Check your connection and try again.');
      return false;
    }
    const target = statuses.find((s) => s.id === statusId);
    toast.success(target ? `Moved to ${target.name}` : 'Updated');
    return true;
  };

  const handleDeleteItem = async () => {
    if (!deleteItem) return;
    const { data, error } = await supabase.from('shared_list_items').delete().eq('id', deleteItem.id).select('id').maybeSingle();
    if (error || !data) toast.error('Couldn’t delete it. Check your connection and try again.');
    else {
      void hapticWarning();
      toast.success(`${deleteItem.name} removed`);
      if (list?.v2 && !(await runSharedPhotoCleanup())) toast.warning('Photo storage cleanup is queued.');
      setSheetItemId(null);
      invalidateItems();
    }
    setDeleteItem(null);
  };

  const handleDeleteList = async () => {
    const { data, error } = await supabase.from('shared_lists').delete().eq('id', listId).select('id').maybeSingle();
    if (error || !data) { toast.error('Couldn’t delete the list. Check your connection and try again.'); return; }
    toast.success('Shared list deleted');
    if (list?.v2 && !(await runSharedPhotoCleanup())) toast.warning('Photo storage cleanup is queued.');
    setDeleteListOpen(false);
    void queryClient.invalidateQueries({ queryKey: ['shared_lists_preview'] });
    onDeleted();
  };

  const backButton = (
    <Button variant="ghost" size="sm" className="-ml-2 h-11 gap-1 px-2" onClick={onBack}>
      <ChevronLeft className="h-5 w-5" />Shared
    </Button>
  );

  // CP20: the list's shape while it loads. A shared list depends on membership, so when it can't be
  // re-verified (any failed read, including a background refresh) the failure replaces what was shown.
  if (loadingList) {
    return <div>{backButton}<div className="mt-2"><ListDetailSkeleton /></div></div>;
  }
  if (listError) {
    return <div>{backButton}<LoadFailure what="this list" onRetry={() => void refetchList()} /></div>;
  }
  if (!list || !user) {
    return (
      <div className="py-10 text-center">
        <p className="mb-4 text-muted-foreground">This shared list isn’t available. It may have been deleted.</p>
        <Button onClick={onBack}>Back to Shared lists</Button>
      </div>
    );
  }

  const partnerId = list.user_a === user.id ? list.user_b : list.user_a;
  const partner = profiles[partnerId];
  const partnerName = partner?.display_name || partner?.username || 'a friend';
  const noun = nounOf(list);
  const viewOptions = viewsFor(list, {
    categories: types.length,
    withPhotos: items.filter((i) => (i.images?.length ?? 0) > 0).length,
    withCoords: items.filter((i) => i.latitude != null && i.longitude != null).length,
  });
  const view: ListView = viewOptions.find((o) => o.view === storedView)?.available ? storedView : 'list';
  const sheetItem = items.find((i) => i.id === sheetItemId) ?? null;
  // CP20: no counts until the items are known.
  const segments = statuses.map((s) => ({ id: s.id, label: s.name, count: loadingItems || itemsError ? null : filteredItems.filter((i) => i.status_id === s.id).length }));
  const uncategorized = items.some((i) => categoriesOf(i, types).length === 0);
  const chips = [
    ...types.map((t) => ({ id: t.id, label: t.name, icon: t.icon })),
    ...(types.length > 0 && uncategorized ? [{ id: NO_CATEGORY, label: 'No category' }] : []),
  ];
  const sortOptions: { key: SortKey; label: string }[] = [
    { key: 'recent', label: 'Recently added' },
    { key: 'name', label: 'Name A–Z' },
    ...(list.show_rating ? [{ key: 'rating' as const, label: 'Highest rated' }] : []),
    ...(list.show_price ? [{ key: 'price_asc' as const, label: 'Price: low to high' }, { key: 'price_desc' as const, label: 'Price: high to low' }] : []),
  ];
  const activeStatus = statuses.find((s) => s.id === activeStatusId);
  const openItem = (item: SharedItem) => setSheetItemId(item.id);
  const emptyText = searchQuery.trim()
    ? `Nothing matches “${searchQuery.trim()}”`
    : categoryId
      ? `Nothing ${activeStatus ? activeStatus.name.toLowerCase() : ''} in this category`
      : items.length === 0 ? `Add your first ${noun.one} below` : `Nothing ${activeStatus ? activeStatus.name.toLowerCase() : ''} yet`;
  const row = (item: SharedItem) => <ItemRow key={item.id} item={item} list={list} types={types} onOpen={() => openItem(item)} />;
  const sheetStatus = sheetItem ? statuses.find((s) => s.id === sheetItem.status_id) : undefined;

  return (
    <div className="pb-[calc(56px+env(safe-area-inset-bottom,0px)+96px)] md:pb-28" data-testid="shared-list-detail">
      <div className="flex items-center justify-between">
        {backButton}
        <div className="flex items-center">
          <SelectListButton active={selection.enabled} disabled={!itemAccess}
            onClick={() => { if (selection.enabled) selection.stop(); else { setSheetItemId(null); setFocusedItemId(null); selection.start(); } }} />
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label={searchOpen ? 'Close search' : `Search ${list.name}`} aria-pressed={searchOpen}
            onClick={() => { setSearchOpen((o) => !o); if (searchOpen) setSearchQuery(''); }}>
            {searchOpen ? <X className="h-5 w-5" /> : <Search className="h-5 w-5" />}
          </Button>
          {itemAccess && <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="List options"><MoreHorizontal className="h-5 w-5" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem onClick={() => setCustomizeOpen(true)}>
                <SlidersHorizontal className="mr-2 h-4 w-4" />Customize list
              </DropdownMenuItem>
              {/* CP27: selects the whole (filtered) list for review; "Open in Google Maps" is then in the selection bar. */}
              {list.show_location && (
                <DropdownMenuItem disabled={!filteredItems.length} onClick={() => { setSheetItemId(null); setFocusedItemId(null); selection.startWithAll(); }}>
                  <MapIcon className="mr-2 h-4 w-4" />Export to Google Maps
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setDeleteListOpen(true)} className="text-destructive focus:text-destructive">
                <Trash2 className="mr-2 h-4 w-4" />Delete shared list
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>
      </div>

      <div className="mt-1 flex items-center gap-3">
        <ListGlyph icon={list.icon} color={list.color} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="line-clamp-2 [overflow-wrap:anywhere] type-title">{list.name}</h1>
          <p className="flex items-center gap-1.5 truncate type-meta">
            <AnimalAvatar emoji={partner?.avatar_emoji} color={partner?.avatar_color} className="h-5 w-5" emojiClassName="text-[10px]" />
            <span className="truncate">With {partnerName}</span>
            {/* CP16: privacy stated in words on the summary line, not as a pill. */}
            <span aria-hidden>·</span>
            <span role="note" aria-label="Only the two of you can see this list" className="inline-flex shrink-0 items-center gap-1">
              <Users className="h-3.5 w-3.5" aria-hidden /><span aria-hidden>Only you two</span>
            </span>
          </p>
        </div>

      </div>

      {searchOpen && (
        <div className="mt-3 flex h-11 items-center gap-2 rounded-xl border bg-card px-3 animate-in fade-in-0 slide-in-from-top-1 duration-150">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input autoFocus value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder={`Search ${list.name}`}
            aria-label={`Search ${list.name}`} className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground" />
        </div>
      )}

      <div className="mt-4 space-y-3">
        {list.show_location && <LocationFilter value={locationQuery} onChange={setLocationQuery}
          count={itemAccess ? filteredItems.length : null} usesApple={items.some((item) => item.appleFilled?.address)} />}
        <StatusSegments segments={segments} value={activeStatusId} onChange={setActiveStatusId} />
        {chips.length > 0 ? (
          <CategoryChips chips={chips} value={categoryId} onChange={setCategoryId}
            trailing={<SortChip value={sortBy} onChange={setSortBy} options={sortOptions} />} />
        ) : (
          <div className="flex justify-end"><SortChip value={sortBy} onChange={setSortBy} options={sortOptions} /></div>
        )}
      </div>

      <div className="mt-3">
        {loadingItems ? (
          view === 'cards' ? <CardGridSkeleton count={4} /> : <RowsSkeleton />
        ) : itemsError ? (
          <LoadFailure what="the items" onRetry={() => void refetchItems()} />
        ) : selection.enabled ? (
          <SelectableListItems selection={selection} showLocation={list.show_location} grid={view === 'cards'} status={activeStatus?.name ?? 'Current status'} />
        ) : view === 'map' ? (
          <div className="space-y-3">
            <div className="relative h-[52vh] min-h-[280px] overflow-hidden rounded-2xl border">
              <ListMap items={currentItems} types={types} focusedItemId={focusedItemId} onFocusItem={setFocusedItemId}
                flyToRef={mapFlyToRef} flyToMeRef={mapFlyToMeRef} onLocationDenied={() => setLocationDeniedOpen(true)} />
              <NearMeButton onClick={() => mapFlyToMeRef.current?.()} />
            </div>
            <div className="divide-y">
              {currentItems.map((item) => <div key={item.id} className={cn(item.id === focusedItemId && 'bg-primary/5')}>{row(item)}</div>)}
            </div>
          </div>
        ) : currentItems.length === 0 ? (
          <div className="flex flex-col items-center py-14 text-center text-muted-foreground animate-in fade-in-0 duration-300">
            <ListGlyph icon={list.icon} color={list.color} size="lg" className="mb-3 opacity-80" />
            <p>{locationQuery ? 'No items match this location' : emptyText}</p>
          </div>
        ) : view === 'cards' ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 animate-in fade-in-0 duration-200">
            {currentItems.map((item) => <ItemCard key={item.id} item={item} list={list} types={types} onOpen={() => openItem(item)} />)}
          </div>
        ) : view === 'grouped' ? (
          <div className="space-y-4 animate-in fade-in-0 duration-200">
            {groupByCategory(currentItems, types, 'No category').map((g) => (
              <section key={g.key} aria-label={g.title}>
                <h2 className="sticky top-0 z-10 -mx-4 flex items-center justify-between bg-background px-4 py-2 type-label text-foreground">
                  <span className="truncate">{g.title}</span><span className="tabular-nums text-muted-foreground">{g.items.length}</span>
                </h2>
                <div className="divide-y">{(g.items as SharedItem[]).map(row)}</div>
              </section>
            ))}
          </div>
        ) : (
          <div className="divide-y animate-in fade-in-0 duration-200">{currentItems.map(row)}</div>
        )}
      </div>

      {itemAccess && user && <BulkListActions key={selectionScope} selection={selection} viewer={user.id}
        source={{ kind: 'shared', id: listId, name: list.name, icon: list.icon, showNotes: list.show_notes,
          showRating: list.show_rating, showLocation: list.show_location }}
        recheck={async (ids) => {
          const fresh = (await fetchSharedList(listId))?.list;
          if (!fresh || fresh.name !== list.name || fresh.show_location !== list.show_location ||
            fresh.show_notes !== list.show_notes || fresh.show_rating !== list.show_rating) throw new Error('The list changed or is no longer available.');
          const verified = confirmSelectedRows(await fetchSharedItems(fresh), ids);
          const current = (await fetchSharedList(listId))?.list;
          if (!current || current.name !== fresh.name || current.show_location !== fresh.show_location ||
            current.show_notes !== fresh.show_notes || current.show_rating !== fresh.show_rating) throw new Error('The list changed or is no longer available.');
          return verified;
        }} />}
      {itemAccess && <>
      {!selection.enabled && <QuickAddBar list={list} onOpen={() => setQuickAddOpen(true)}>
        <ViewMenu options={viewOptions} value={view} onChange={setView} />
      </QuickAddBar>}

      <QuickAddSheet
        open={quickAddOpen}
        onOpenChange={setQuickAddOpen}
        list={list}
        types={types}
        statuses={statuses}
        statusId={activeStatusId}
        categoryId={categoryId && categoryId !== NO_CATEGORY ? categoryId : null}
        onSaved={() => invalidateItems()}
        onSavedOpenDetails={(id) => setPendingEditId(id)}
      />

      <ItemSheet
        item={sheetItem}
        list={list}
        types={types}
        statuses={statuses}
        bucket="shared-list-images"
        onClose={() => setSheetItemId(null)}
        onEdit={(item) => { setSheetItemId(null); setEditItem(item as SharedItem); setEditOpen(true); }}
        onDelete={(item) => setDeleteItem(item as SharedItem)}
        onMove={(item, statusId, owns) => handleMove(item as SharedItem, statusId, owns)}
        isAvailable={(id) => items.some((i) => i.id === id)}
        extra={sheetItem && (
          <SharedItemExtras
            key={sheetItem.id}
            draftStore={drafts.current}
            itemId={sheetItem.id}
            listId={list.id}
            addedBy={sheetItem.added_by}
            // A visit date is kept when an item goes back to a "want to" status, but only shown while it's done.
            visitedAt={sheetStatus?.meaning === 'done' ? sheetItem.visited_at : null}
            currentUserId={user.id}
            profiles={profiles}
          />
        )}
      />

      <AddCustomListItemDialog
        key={editing?.id}
        draftStore={drafts.current}
        open={editOpen && !!editing}
        onOpenChange={setEditOpen}
        list={list}
        types={types}
        statuses={statuses}
        onSuccess={invalidateItems}
        editItem={editing}
      />

      <CustomizeSheet
        open={customizeOpen}
        onOpenChange={setCustomizeOpen}
        list={list}
        types={types}
        statuses={statuses}
        view={view}
        viewOptions={viewOptions}
        onViewChange={setView}
        onListChanged={invalidateList}
        onTypesChanged={invalidateAll}
        onStatusesChanged={invalidateAll}
        onOpenAllSettings={() => setCustomizeOpen(false)}
        statusCounts={statusCounts}
      />

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleteItem(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>This removes it, its photos and comments from {list.name} for both of you. This can’t be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteItem} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteListOpen} onOpenChange={setDeleteListOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {list.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes the shared list and its {items.length} {items.length === 1 ? noun.one : noun.many} for both you and {partnerName}. This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteList} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete shared list</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      </>}

      <LocationDeniedDialog open={locationDeniedOpen} onOpenChange={setLocationDeniedOpen} />
    </div>
  );
}
