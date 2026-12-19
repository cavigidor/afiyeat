import { ImportListSheet } from '@/components/lists/ImportListSheet';
import { PERMISSION_GATE } from '@/lib/queryClient';
import { SurpriseSheet } from '@/components/surprise/SurpriseSheet';
import { AfiyeatPicksSection } from '@/components/picks/OfficialCollections';
import { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@/lib/screenQuery';
import { useLocation, useNavigate } from 'react-router-dom';
import { Navbar } from '@/components/layout/Navbar';
import { CardGridSkeleton } from '@/components/shared/CardGridSkeleton';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { Plus, Settings, Trash2, Users, AlertTriangle, MoreHorizontal, ChevronRight, Dices, LayoutGrid, List as ListIcon } from 'lucide-react';
import { readHubView, writeHubView, type HubView } from '@/lib/hubView';
import { toast } from 'sonner';
import { CreateListDialog, type CustomList } from '@/components/lists/CreateListDialog';
import { AddItemDialog } from '@/components/lists/AddItemDialog';
import { CreateSharedListDialog } from '@/components/shared/CreateSharedListDialog';
import { AnimalAvatar } from '@/components/shared/AnimalAvatar';
import { useFollowing } from '@/hooks/useFollowing';
import { Spinner } from '@/components/ui/spinner';
import { loadPhase, LoadFailure, RowsSkeleton, StaleNotice } from '@/components/loading/LoadStates';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CommunityListsBrowser } from '@/components/discovery/CommunityListsBrowser';
import { RECIPES_PATH, sharedListPath } from '@/lib/navigation';
import { NewListSheet } from '@/components/lists/v2/NewListSheet';
import { ListGlyph, MY_RESTAURANTS_GLYPH } from '@/components/lists/v2/ListGlyph';
import { nounOf } from '@/lib/listPresets';
import { useMyShareIdentity } from '@/hooks/useMyShareIdentity';
import type { ListVisibility } from '@/lib/listVisibility';
import { cn } from '@/lib/utils';

async function fetchMyLists(userId: string): Promise<CustomList[]> {
  const { data, error } = await supabase
    .from('custom_lists')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []) as unknown as CustomList[];
}

// My Restaurants predates custom_lists (it's the app's original, flagship
// feature) and still lives in its own table/page rather than being a
// custom_lists row - this just gets its count so the pinned card below can
// show one alongside the real custom lists.
async function fetchRestaurantCount(userId: string): Promise<number> {
  const { count, error } = await supabase
    .from('restaurants')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId);
  if (error) throw error;
  return count || 0;
}

// One lightweight query for every item's list_id (rather than one COUNT
// query per list) - fine at personal-list scale, and keeps this to a single
// round trip no matter how many lists someone creates.
async function fetchItemCounts(userId: string): Promise<Record<string, number>> {
  const { data, error } = await supabase
    .from('custom_list_items')
    .select('list_id')
    .eq('user_id', userId);
  if (error) throw error;
  const counts: Record<string, number> = {};
  (data || []).forEach((row) => {
    counts[row.list_id] = (counts[row.list_id] || 0) + 1;
  });
  return counts;
}

interface SharedListPreview {
  id: string;
  name: string;
  partner: {
    display_name: string | null;
    username: string | null;
    avatar_emoji: string;
    avatar_color: string;
  } | null;
}

// Just enough to show a card per shared list (name + partner). Each card
// opens the list at /my-lists/shared/:id (SharedListDetail).
async function fetchSharedLists(userId: string): Promise<SharedListPreview[]> {
  const { data, error } = await supabase
    .from('shared_lists')
    .select('id, name, user_a, user_b')
    .order('created_at', { ascending: false });
  if (error) throw error;
  const rows = data || [];
  if (rows.length === 0) return [];

  const partnerIds = Array.from(new Set(rows.map((r) => (r.user_a === userId ? r.user_b : r.user_a))));
  const { data: profs } = await supabase
    .from('profiles')
    .select('user_id, display_name, username, avatar_emoji, avatar_color')
    .in('user_id', partnerIds);
  const byId: Record<string, SharedListPreview['partner']> = {};
  (profs || []).forEach((p) => {
    byId[p.user_id] = p;
  });

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    partner: byId[r.user_a === userId ? r.user_b : r.user_a] || null,
  }));
}

type ListsTab = 'mine' | 'shared' | 'discover';
const isListsTab = (v: string | null): v is ListsTab => v === 'mine' || v === 'shared' || v === 'discover';

/**
 * Lists: "things I want to remember, organise or share."
 *   - Mine: My Restaurants (pinned) and every custom list you've made.
 *   - Shared: two-person lists with a friend. Each opens at
 *     /my-lists/shared/:id, still under Lists.
 *   - Discover: lists other people are building, identified or anonymous -
 *     the same browser as Explore -> Lists. /my-lists?tab=discover opens it.
 */
export default function MyLists() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [tab, setTab] = useState<ListsTab>('mine');
  const [addItemOpen, setAddItemOpen] = useState(false);
  const [newListOpen, setNewListOpen] = useState(false);
  // CP12: Import a list (from the New list sheet, or /my-lists?import=1).
  const [importOpen, setImportOpen] = useState(false);
  const [importSource, setImportSource] = useState<'notes' | 'google'>('notes');
  // CP16B: grid (default) or rows, remembered on this device.
  const [hubView, setHubView] = useState<HubView>(readHubView);
  const changeHubView = (v: HubView) => { setHubView(v); writeHubView(v); };
  const [surpriseOpen, setSurpriseOpen] = useState(false);
  // A preset to open the New list sheet on (Explore's "Add a wine" with no Wines list yet).
  const [newListPreset, setNewListPreset] = useState<string | null>(null);
  // Lists -> Discover can open on a search (old Explore -> Lists links, Search's "see all").
  const [discoverQuery, setDiscoverQuery] = useState('');

  // This tab stays mounted under other routes, so only follow ?tab= while
  // the URL is actually /my-lists.
  useEffect(() => {
    if (location.pathname !== '/my-lists') return;
    const params = new URLSearchParams(location.search);
    const t = params.get('tab');
    if (isListsTab(t)) setTab(t);
    if (t === 'discover') setDiscoverQuery(params.get('q') ?? '');
    // ?create=1 (and the old /my-lists/new link, which redirects here) opens
    // the preset picker. There is no blank list any more (CP2). ?create=<preset key>
    // opens straight on that preset.
    if (params.has('import')) {
      setTab('mine');
      setImportSource(params.get('import') === 'google' ? 'google' : 'notes');
      setImportOpen(true);
      navigate('/my-lists', { replace: true });
    }
    if (params.has('create')) {
      setTab('mine');
      const key = params.get('create');
      setNewListPreset(key && key !== '1' ? key : null);
      setNewListOpen(true);
      navigate('/my-lists', { replace: true });
    }
  }, [location.pathname, location.search, navigate]);

  const changeTab = (t: ListsTab) => {
    setTab(t);
    navigate(t === 'mine' ? '/my-lists' : `/my-lists?tab=${t}`, { replace: true });
  };
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const identity = useMyShareIdentity();
  const [createSharedOpen, setCreateSharedOpen] = useState(false);
  const [editList, setEditList] = useState<CustomList | null>(null);
  const [deleteListId, setDeleteListId] = useState<string | null>(null);
  const [deleteRestaurantsOpen, setDeleteRestaurantsOpen] = useState(false);
  const [deletingRestaurants, setDeletingRestaurants] = useState(false);

  const { data: following = [] } = useFollowing(user?.id);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate('/auth');
    }
  }, [user, authLoading, navigate]);

  const { data: lists = [], isLoading: loadingLists, isError: listsFailed, refetch: refetchLists, isFetched: listsFetched, dataUpdatedAt: listsAt } = useQuery({
    queryKey: ['custom_lists', user?.id],
    queryFn: () => fetchMyLists(user!.id),
    enabled: !!user,
  });

  // CP20.1: counts are shown only once they've actually loaded - a failed or pending count is left out,
  // never shown as 0.
  const { data: itemCounts } = useQuery({
    queryKey: ['custom_list_item_counts', user?.id],
    queryFn: () => fetchItemCounts(user!.id),
    enabled: !!user,
  });

  const { data: restaurantCount } = useQuery({
    queryKey: ['restaurant_count', user?.id],
    queryFn: () => fetchRestaurantCount(user!.id),
    enabled: !!user,
  });

  const sharedQuery = useQuery({
    ...PERMISSION_GATE, // CP20.1: re-checked on every visit, never kept after
    queryKey: ['shared_lists_preview', user?.id],
    queryFn: () => fetchSharedLists(user!.id),
    enabled: !!user,
  });
  // Shared lists depend on membership: after a failed read nothing earlier is shown (no count either).
  const sharedLists = sharedQuery.isError ? [] : sharedQuery.data ?? [];
  const sharedPhase = loadPhase(sharedQuery, authLoading).phase;


  const invalidateLists = () => {
    queryClient.invalidateQueries({ queryKey: ['custom_lists', user?.id] });
    queryClient.invalidateQueries({ queryKey: ['custom_list_item_counts', user?.id] });
  };

  const invalidateSharedLists = () =>
    queryClient.invalidateQueries({ queryKey: ['shared_lists_preview', user?.id] });

  const handleDeleteList = async () => {
    if (!deleteListId) return;
    const { error } = await supabase.from('custom_lists').delete().eq('id', deleteListId);
    if (error) {
      toast.error('Failed to delete list');
    } else {
      toast.success('List deleted');
      setDeleteListId(null);
      invalidateLists();
    }
  };

  // My Restaurants isn't a custom_lists row - it's the entire restaurants
  // table for this user - so "deleting the list" here means deleting every
  // restaurant in it, not un-pinning a wrapper. Restaurant photos in
  // Storage aren't cleaned up here, matching the existing single-restaurant
  // delete flow in MyList.tsx, which doesn't do that either.
  const handleDeleteRestaurants = async () => {
    if (!user) return;
    setDeletingRestaurants(true);
    const { error } = await supabase.from('restaurants').delete().eq('user_id', user.id);
    setDeletingRestaurants(false);
    if (error) {
      toast.error('Failed to delete My Restaurants');
    } else {
      toast.success('My Restaurants cleared');
      setDeleteRestaurantsOpen(false);
      queryClient.invalidateQueries({ queryKey: ['restaurant_count', user.id] });
      queryClient.invalidateQueries({ queryKey: ['restaurants', user.id] });
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      {/* pb-24 on phones keeps the last card clear of the Add item button. */}
      <main className="container pt-4 sm:pt-8 pb-24 md:pb-8 px-4 sm:px-6 lg:px-8 space-y-4 sm:space-y-6">
        <div className="flex items-center justify-between gap-2">
          <h1 className="type-page-title">Lists</h1>
          <div className="flex shrink-0 items-center gap-2">
            {/* Desktop: Add item sits next to New list. Phones get the
                floating button below instead, like My Restaurants. */}
            <Button className="hidden md:inline-flex" variant="outline" onClick={() => setAddItemOpen(true)}>
              <Plus className="h-4 w-4 mr-1.5" />
              Add item
            </Button>
            {tab === 'mine' && (
              <Button variant="ghost" size="icon" className="text-muted-foreground"
                aria-label={hubView === 'grid' ? 'Show lists as rows' : 'Show lists as a grid'}
                onClick={() => changeHubView(hubView === 'grid' ? 'list' : 'grid')}>
                {hubView === 'grid' ? <ListIcon className="h-5 w-5" /> : <LayoutGrid className="h-5 w-5" />}
              </Button>
            )}
            {/* One filled action per screen (Add item); New list is a quieter text action. */}
            <Button variant="ghost" className="h-11 gap-1.5 px-3 text-primary active-press" onClick={() => setNewListOpen(true)}>
              <Plus className="h-4 w-4" />New list
                            </Button>
          </div>
        </div>

        <Tabs value={tab} onValueChange={(v) => changeTab(v as ListsTab)}>
          <TabsList className="w-full sm:w-auto">
            <TabsTrigger value="mine" className="flex-1 sm:flex-initial">Mine</TabsTrigger>
            <TabsTrigger value="shared" className="flex-1 sm:flex-initial gap-1.5">
              Shared
              {sharedPhase === 'ready' && !sharedQuery.isError && sharedLists.length > 0 && (
                <span className="text-xs text-muted-foreground">{sharedLists.length}</span>
              )}
            </TabsTrigger>
            <TabsTrigger value="discover" className="flex-1 sm:flex-initial">Discover</TabsTrigger>
          </TabsList>
        </Tabs>

        {/* Mine: the familiar grid of tiles, or one list per row (remembered on this device). Surprise Me
            (CP14) comes first either way. */}
        {/* CP20: the shape of the chosen layout while the account or the lists load; a failed load is an
            error with a retry (never "no lists"); a failed refresh keeps what's shown and says so. */}
        {tab === 'mine' && listsFailed && listsAt > 0 && <StaleNotice onRetry={() => void refetchLists()} />}
        {tab === 'mine' && (authLoading || loadingLists ? (
          hubView === 'list' ? <RowsSkeleton rows={6} /> : <CardGridSkeleton />
        ) : listsFailed && !listsAt && listsFetched ? (
          <LoadFailure what="your lists" onRetry={() => void refetchLists()} />
        ) : (
          <div className={hubView === 'list' ? '-mx-4 sm:mx-0' : 'space-y-3'} data-testid={`lists-hub-${hubView}`}>
            <button type="button" onClick={() => setSurpriseOpen(true)}
              className={cn('flex min-h-[64px] w-full items-center gap-3 text-left active-press',
                hubView === 'list' ? 'border-b border-border/70 px-4 hover:bg-muted/60' : 'rounded-xl bg-secondary px-3 hover:bg-secondary/70')}>
              <span className={cn('inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-primary', hubView === 'list' ? 'bg-accent' : 'bg-background')} aria-hidden>
                <Dices className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="type-item-name block">Surprise me</span>
                <span className="type-meta block">Pick something from your lists</span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
            </button>
            {(() => {
              const Item = hubView === 'list' ? ListRow : ListTile;
              const items = (
                <>
                  {/* Pinned: My Restaurants is the flagship list and always comes first. It isn't a
                      custom_lists row (it predates that table); it can still be cleared from its menu. */}
                  <Item icon={MY_RESTAURANTS_GLYPH} name="My Restaurants"
                    meta={restaurantCount === undefined ? 'Pinned' : `${restaurantCount} place${restaurantCount === 1 ? '' : 's'} · Pinned`}
                    onOpen={() => navigate('/my-list')}
                    menu={(restaurantCount ?? 0) > 0 ? [{ label: 'Delete all places', destructive: true, onSelect: () => setDeleteRestaurantsOpen(true) }] : []} />
                  {/* Pinned: Recipes (CP3 moved them here from Explore -> Food). */}
                  <Item icon="📖" name="Recipes" meta="Saved and scanned · Pinned" onOpen={() => navigate(RECIPES_PATH)} menu={[]} />
                  {lists.map((list) => {
                    const count = itemCounts ? itemCounts[list.id] || 0 : null;
                    const noun = nounOf(list);
                    const audience = capitalize(audienceWord(list.visibility, identity.isPrivate));
                    return (
                      <Item key={list.id} icon={list.icon} color={list.color} name={list.name}
                        meta={count === null ? audience : `${count} ${count === 1 ? noun.one : noun.many} · ${audience}`}
                        onOpen={() => navigate(`/my-lists/${list.id}`)}
                        menu={[
                          { label: 'List settings', onSelect: () => { setEditList(list); setCreateOpen(true); } },
                          { label: 'Delete list', destructive: true, onSelect: () => setDeleteListId(list.id) },
                        ]} />
                    );
                  })}
                </>
              );
              return hubView === 'list' ? items : (
                <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3">
                  {items}
                  <button
                    type="button"
                    onClick={() => setNewListOpen(true)}
                    className="flex min-h-[120px] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-input/70 text-primary transition-colors hover:bg-accent active-press"
                  >
                    <Plus className="h-5 w-5" />
                    <span className="type-item-name">New list</span>
                  </button>
                </div>
              );
            })()}
          </div>
        ))}

        {tab === 'shared' && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground flex items-center gap-1.5">
              <Users className="h-4 w-4 shrink-0" />
              Lists you build together with a friend - you both add, tick off and comment.
            </p>
            {sharedPhase === 'loading' ? (
              <RowsSkeleton rows={2} />
            ) : sharedPhase === 'failed' || sharedQuery.isError ? (
              <LoadFailure what="your shared lists" onRetry={() => void sharedQuery.refetch()} />
            ) : sharedLists.length === 0 ? (
              <Card>
                <CardContent className="py-10 text-center">
                  <Users className="h-10 w-10 mx-auto text-muted-foreground/50 mb-3" />
                  <h3 className="text-base font-medium mb-1">No shared lists yet</h3>
                  <p className="text-sm text-muted-foreground mb-4">
                    {following.length > 0
                      ? 'Plan date nights, trips or a wine list with someone you follow.'
                      : 'Follow a friend first, then start a list together.'}
                  </p>
                  {following.length > 0 ? (
                    <Button size="sm" onClick={() => setCreateSharedOpen(true)}>
                      <Plus className="h-4 w-4 mr-2" />
                      Start a shared list
                    </Button>
                  ) : (
                    <Button size="sm" onClick={() => navigate('/friends')}>
                      Find people
                    </Button>
                  )}
                </CardContent>
              </Card>
            ) : (
            <div className="grid gap-3 sm:gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
              {sharedLists.map((sl) => (
                <Card
                  key={sl.id}
                  interactive
                  className="overflow-hidden"
                  onClick={() => navigate(sharedListPath(sl.id))}
                >
                  <CardContent className="p-4 flex items-center gap-3">
                    <AnimalAvatar
                      emoji={sl.partner?.avatar_emoji}
                      color={sl.partner?.avatar_color}
                      className="w-11 h-11 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium truncate">{sl.name}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        with {sl.partner?.display_name || sl.partner?.username || 'a friend'}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
            )}
          </div>
        )}

        {/* The same browser as Explore -> Lists: one source, one look. */}
        {tab === 'discover' && (
          <div className="space-y-5">
            {/* Official Afiyeat collections first, set apart from what members share. */}
            <AfiyeatPicksSection />
            <CommunityListsBrowser initialQuery={discoverQuery} excludeOwn />
          </div>
        )}
      </main>

      {/* Add to any list without opening it first. Same placement and look
          as My Restaurants' Add place button. */}
      <Button
        onClick={() => setAddItemOpen(true)}
        className="md:hidden fixed right-4 z-40 h-12 rounded-full px-5 shadow-lg active-press bottom-[calc(56px+env(safe-area-inset-bottom,0px)+16px)]"
      >
        <Plus className="h-5 w-5 mr-1.5" />
        Add item
      </Button>

      <AddItemDialog
        open={addItemOpen}
        onOpenChange={setAddItemOpen}
        preferredDestination={tab === 'shared' ? 'shared' : null}
      />

      <NewListSheet
        open={newListOpen}
        onOpenChange={(o) => { setNewListOpen(o); if (!o) setNewListPreset(null); }}
        initialPresetKey={newListPreset}
        existingNames={lists.map((l) => l.name)}
        onSharedList={() => setCreateSharedOpen(true)}
        onImport={(source = 'notes') => { setImportSource(source); setImportOpen(true); }}
      />

      <ImportListSheet open={importOpen} onOpenChange={setImportOpen} initialSource={importSource} />
      <SurpriseSheet open={surpriseOpen} onOpenChange={setSurpriseOpen} />

      <CreateListDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onSuccess={invalidateLists}
        editList={editList}
      />

      <CreateSharedListDialog
        open={createSharedOpen}
        onOpenChange={setCreateSharedOpen}
        following={following}
        onSuccess={invalidateSharedLists}
      />

      <AlertDialog open={!!deleteListId} onOpenChange={(o) => !o && setDeleteListId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this list?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the list and everything in it. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteList}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteRestaurantsOpen} onOpenChange={(o) => !o && setDeleteRestaurantsOpen(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              Delete all of My Restaurants?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes all {restaurantCount} restaurant{restaurantCount === 1 ? '' : 's'} you've
              added - to-go, been-there, ratings, notes, and photos included. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingRestaurants}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleDeleteRestaurants();
              }}
              disabled={deletingRestaurants}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletingRestaurants && <Spinner className="mr-2 h-4 w-4 animate-spin" />}
              Delete Everything
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** "followers" / "everyone" / "only me" / "anonymous", for a list tile's second line. */
function audienceWord(visibility: ListVisibility | undefined, privateAccount: boolean): string {
  if (visibility === 'private') return 'only me';
  if (visibility === 'anonymous') return 'anonymous';
  return privateAccount ? 'followers' : 'everyone';
}

interface TileMenuItem { label: string; onSelect: () => void; destructive?: boolean }

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** CP16: a list as an open row (no card), with a 44 pt options button. */
function ListRow({ icon, color, name, meta, onOpen, menu }: {
  icon: string; color?: string; name: string; meta: string; onOpen: () => void; menu: TileMenuItem[];
}) {
  return (
    <div className="relative flex items-center border-b border-border/70">
      <button type="button" onClick={onOpen} className="flex min-h-[64px] min-w-0 flex-1 items-center gap-3 py-2 pl-4 pr-1 text-left active-press hover:bg-muted/60">
        <ListGlyph icon={icon} color={color} />
        <span className="min-w-0 flex-1">
          <span className="type-item-name block line-clamp-2 [overflow-wrap:anywhere]">{name}</span>
          <span className="type-meta block truncate">{meta}</span>
        </span>
      </button>
      {menu.length > 0 ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={`${name} options`}
              className="mr-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted active-press">
              <MoreHorizontal className="h-5 w-5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {menu.map((m) => (
              <DropdownMenuItem key={m.label} onClick={m.onSelect} className={cn(m.destructive && 'text-destructive focus:text-destructive')}>
                {m.destructive ? <Trash2 className="mr-2 h-4 w-4" /> : <Settings className="mr-2 h-4 w-4" />}
                {m.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : <span className="mr-1 w-11 shrink-0" aria-hidden />}
    </div>
  );
}

function ListTile({ icon, color, name, meta, onOpen, menu }: {
  icon: string; color?: string; name: string; meta: string; onOpen: () => void; menu: TileMenuItem[];
}) {
  // CP16B: the familiar tile, on a quiet surface instead of a bordered, shadowed card.
  return (
    <div className="group relative min-w-0 rounded-xl bg-secondary transition-colors hover:bg-secondary/70">
      <button type="button" onClick={onOpen} className="flex h-full min-h-[120px] w-full flex-col items-start gap-3 rounded-xl p-3.5 text-left active-press">
        <ListGlyph icon={icon} color={color} />
        <span className="min-w-0 w-full">
          <span className="type-item-name block line-clamp-2 [overflow-wrap:anywhere]">{name}</span>
          <span className="type-meta mt-0.5 block truncate">{meta}</span>
        </span>
      </button>
      {menu.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`${name} options`}
              className="absolute right-0.5 top-0.5 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-background/60 active-press"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {menu.map((m) => (
              <DropdownMenuItem key={m.label} onClick={m.onSelect} className={cn(m.destructive && 'text-destructive focus:text-destructive')}>
                {m.destructive ? <Trash2 className="mr-2 h-4 w-4" /> : <Settings className="mr-2 h-4 w-4" />}
                {m.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
