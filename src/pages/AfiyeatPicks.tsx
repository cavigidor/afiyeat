import { useSelectionMotion } from '@/lib/motion/selection';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PERMISSION_GATE } from '@/lib/queryClient';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@/lib/screenQuery';
import { toast } from 'sonner';
import { ArrowLeft, BookmarkPlus, ChevronDown, EyeOff, MapPin } from 'lucide-react';
import { Navbar } from '@/components/layout/Navbar';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { useGoBack } from '@/hooks/useGoBack';
import { cn } from '@/lib/utils';
import logo from '@/assets/logo.png';
import { QuickSaveSheet } from '@/components/explore/QuickSaveSheet';
import { CompactPlaceMap } from '@/components/maps/CompactPlaceMap';
import { CollectionCard, CollectionCover, OfficialBadge, useOfficialCollections } from '@/components/picks/OfficialCollections';
import { resolveApplePlaces } from '@/lib/appleMaps';
import { presetByKey, type QuickSaveItem } from '@/lib/quickSave';
import { MORE_PRESETS, V2_PRESETS } from '@/lib/listPresets';
import { CollectionCardsSkeleton, RowsSkeleton } from '@/components/loading/LoadStates';
import { GuestBrowseBar, GuestFooter, GuestUnavailable } from '@/components/guest/GuestChrome';
import { useGuestAuthPrompt } from '@/components/guest/GuestAuthPrompt';
import {
  clearGuestIntent,
  fetchGuestCollection,
  fetchGuestCollections,
  fetchGuestCollectionPresets,
  GUEST_PAGE_SIZE,
  GuestUnavailableError,
  guestKeys,
  readGuestIntent,
} from '@/lib/guest';
import {
  fetchOfficialCollection,
  OFFICIAL_BLURB,
  OFFICIAL_NAME,
  officialKeys,
  presetsWithCollections,
  quickSaveItemFrom,
  type CollectionStatus,
  type OfficialCollectionItem,
} from '@/lib/officialCollections';

// The fourteen presets in their usual order (the guest chips follow it).
const PRESET_ORDER = [...V2_PRESETS, ...MORE_PRESETS].map((p) => p.key);

/** /picks: every published Afiyeat Picks collection, filterable by preset (?preset=coffee_shops). */
export function AfiyeatPicksPage() {
  const typePills = useSelectionMotion<HTMLDivElement>();
  const { user, loading } = useAuth();
  // CP17: without an account this is where people start (iOS opens here signed out), reading only the
  // collections an admin approved for guests.
  const isGuest = !loading && !user;
  const location = useLocation();
  const navigate = useNavigate();
  const goBack = useGoBack('/my-lists?tab=discover');
  const preset = new URLSearchParams(location.search).get('preset');
  const member = useOfficialCollections();
  // CP17.1: guests page through the server, filtered by preset there; the chips come from their own
  // small reader, so every preset with an approved collection shows whatever has been loaded.
  const guestPresets = useQuery({
    ...PERMISSION_GATE, // CP20.1: re-checked on every visit, never kept after
    queryKey: guestKeys.collectionPresets,
    queryFn: fetchGuestCollectionPresets,
    enabled: isGuest,
    retry: (n, e) => !(e instanceof GuestUnavailableError) && n < 2,
  });
  const guest = useInfiniteQuery({
    ...PERMISSION_GATE, // CP20.1: re-checked on every visit, never kept after
    queryKey: guestKeys.collections(preset, GUEST_PAGE_SIZE),
    queryFn: ({ pageParam }) => fetchGuestCollections(preset, GUEST_PAGE_SIZE, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length === GUEST_PAGE_SIZE ? pages.length * GUEST_PAGE_SIZE : undefined),
    enabled: isGuest,
    retry: (n, e) => !(e instanceof GuestUnavailableError) && n < 2,
  });
  const { isLoading, isError, refetch } = isGuest ? guest : member;
  const data = useMemo(
    () => (isGuest
      ? (guest.data?.pages.flat() ?? []).map((c) => ({ ...c, status: 'published' as CollectionStatus, sort_order: 0 }))
      : member.data ?? []),
    [isGuest, guest.data, member.data],
  );
  const unavailable = isGuest && (guest.error instanceof GuestUnavailableError || guestPresets.error instanceof GuestUnavailableError);
  const presets = useMemo(
    () => (isGuest
      ? PRESET_ORDER.filter((k) => guestPresets.data?.some((p) => p.preset_key === k && p.collection_count > 0))
      : presetsWithCollections(data)),
    [isGuest, guestPresets.data, data],
  );
  const shown = preset && !isGuest ? data.filter((c) => c.preset_key === preset) : data;
  const setPreset = (key: string | null) => navigate(key ? `/picks?preset=${key}` : '/picks', { replace: true });

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="container max-w-2xl space-y-4 px-4 pt-4 pb-24 sm:px-6 sm:py-8">
        {!isGuest && (
          <Button variant="ghost" size="sm" className="-ml-2" onClick={goBack}>
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Back
          </Button>
        )}
        <header className="flex items-start gap-3">
          <img src={logo} alt="" className="h-11 w-11 shrink-0 rounded-xl" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="type-page-title">{OFFICIAL_NAME}</h1>
              <OfficialBadge />
            </div>
            <p className="type-meta mt-1">{OFFICIAL_BLURB}</p>
          </div>
        </header>
        {isGuest && <GuestBrowseBar />}

        {presets.length > 1 && (
          <div>
            {/* Plain wrapper: the row's halo-room margins combine with the spacing around it instead of being overridden by it (no layout shift). */}
            <div ref={typePills} role="tablist" aria-label="Afiyeat Picks by type" data-motion-chips="" className="rail gap-2 -mx-4 -my-0.5 px-4 py-0.5 sm:mx-0 sm:px-0">
              {[null, ...presets].map((key) => {
                const p = key ? presetByKey(key) : null;
                const active = (preset ?? null) === key;
                return (
                  <button
                    key={key ?? 'all'}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPreset(key)}
                    className={cn(
                      "relative flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[0.9375rem] font-medium active-press after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-['']",
                      active ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground hover:bg-accent',
                    )}
                  >
                    {p && <span aria-hidden>{p.icon}</span>}
                    {p?.label ?? 'All'}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {loading || isLoading ? (
          <CollectionCardsSkeleton />
        ) : unavailable ? (
          <GuestUnavailable />
        ) : isError ? (
          <div className="px-2 py-12 text-center">
            <p className="mb-3 text-muted-foreground">Couldn't load {OFFICIAL_NAME}.</p>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>Try again</Button>
          </div>
        ) : shown.length === 0 ? (
          <div className="px-2 py-16 text-center">
            <p className="text-muted-foreground">
              {preset ? `No ${OFFICIAL_NAME} for ${presetByKey(preset)?.label ?? 'this type'} yet.` : `No ${OFFICIAL_NAME} yet. Check back soon.`}
            </p>
          </div>
        ) : (
          <div className="grid gap-2.5">
            {shown.map((c) => <CollectionCard key={c.list_id} collection={c} />)}
          </div>
        )}
        {isGuest && guest.hasNextPage && (
          <Button variant="secondary" className="w-full" disabled={guest.isFetchingNextPage} onClick={() => void guest.fetchNextPage()}>
            {guest.isFetchingNextPage ? 'Loading…' : 'Show more'}
          </Button>
        )}
        {isGuest && <GuestFooter />}
      </main>
    </div>
  );
}

/** One item: its name and editorial note; for a place, its Apple details with an Apple map when opened. */
function CollectionItemRow({ item, isPlace, onSave }: { item: OfficialCollectionItem; isPlace: boolean; onSave: () => void }) {
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const canOpen = isPlace && (!!item.apple_place_id || item.latitude != null);
  const apple = useQuery({
    // On demand, only when opened; the short in-memory copy lives in resolveApplePlaces.
    // Per viewer (CP15): the server checks what each viewer may resolve.
    queryKey: ['official-item-place', user?.id ?? null, item.apple_place_id],
    queryFn: async () => (await resolveApplePlaces([item.apple_place_id]))[item.apple_place_id!] ?? null,
    enabled: open && !!item.apple_place_id && !!user,
    gcTime: 0,
  });
  const address = item.apple_place_id ? apple.data?.address ?? null : item.address;
  const lat = item.apple_place_id ? apple.data?.latitude ?? null : item.latitude;
  const lng = item.apple_place_id ? apple.data?.longitude ?? null : item.longitude;

  return (
    <li className="border-b border-border py-3" data-testid="official-item">
      <div className="flex items-start gap-2">
        <button
          type="button"
          className="min-w-0 flex-1 text-left disabled:cursor-default"
          onClick={() => setOpen((o) => !o)}
          disabled={!canOpen}
          aria-expanded={canOpen ? open : undefined}
        >
          <p className="flex items-center gap-1 font-medium leading-snug">
            {item.name}
            {canOpen && <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden />}
          </p>
          {item.note && <p className="mt-0.5 text-sm text-muted-foreground">{item.note}</p>}
        </button>
        <Button size="sm" variant={'secondary'} className="h-11 shrink-0 rounded-full px-4" onClick={onSave} aria-label={`Save ${item.name} to my lists`}>
          <BookmarkPlus className="mr-1 h-4 w-4" />
          Save
        </Button>
      </div>
      {open && (
        <div className="mt-2">
          {apple.isLoading ? (
            <p className="text-xs text-muted-foreground">Loading place details…</p>
          ) : item.apple_place_id && !apple.data ? (
            // CP15: offline, nothing can be looked up or saved - don't suggest saving will work.
            typeof navigator !== 'undefined' && navigator.onLine === false ? (
              <p className="text-xs text-muted-foreground" data-testid="place-details-offline">You’re offline. Place details and saving need a connection.</p>
            ) : (
              <p className="text-xs text-muted-foreground" data-testid="place-details-unavailable">Place details aren't available right now. You can still save it.</p>
            )
          ) : (
            <>
              {address && (
                <p className="flex items-start gap-1 text-xs text-muted-foreground">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{address}</span>
                </p>
              )}
              <CompactPlaceMap id={item.id} name={item.name} latitude={lat} longitude={lng} address={address} className="mt-2 h-36 w-full overflow-hidden rounded-xl border" />
            </>
          )}
        </div>
      )}
    </li>
  );
}

/** /picks/:listId: one published collection. Items save into the person's own lists (wishlist status). */
export function OfficialCollectionPage() {
  const { listId } = useParams<{ listId: string }>();
  const { user, loading } = useAuth();
  const isGuest = !loading && !user;
  const goBack = useGoBack('/picks');
  const [saving, setSaving] = useState<QuickSaveItem | null>(null);
  const { ask, prompt } = useGuestAuthPrompt();
  const member = useQuery({
    ...PERMISSION_GATE,
    queryKey: [...officialKeys.detail(listId ?? ''), user?.id],
    queryFn: () => fetchOfficialCollection(listId!),
    enabled: !!user && !!listId,
  });
  // CP17: a guest reads the approved collection in pages of 20 (names and editorial notes only).
  const guest = useInfiniteQuery({
    ...PERMISSION_GATE, // CP20.1: re-checked on every visit, never kept after
    queryKey: guestKeys.collection(listId ?? '', GUEST_PAGE_SIZE),
    queryFn: ({ pageParam }) => fetchGuestCollection(listId!, GUEST_PAGE_SIZE, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + (p?.items.length ?? 0), 0);
      return last && last.items.length === GUEST_PAGE_SIZE && loaded < last.item_count ? loaded : undefined;
    },
    enabled: isGuest && !!listId,
    retry: (n, e) => !(e instanceof GuestUnavailableError) && n < 2,
  });
  const guestData = useMemo(() => {
    const first = guest.data?.pages.every(Boolean) ? guest.data.pages[0] : null;
    if (!first) return null;
    return {
      ...first, status: 'published' as CollectionStatus,
      items: guest.data!.pages.flatMap((p) => p?.items ?? []).map((i) => ({ ...i, apple_place_id: null, address: null, latitude: null, longitude: null })),
    };
  }, [guest.data]);
  const { isLoading, isError, refetch } = isGuest ? guest : member;
  const data = isGuest ? guestData : member.data;
  useEffect(() => { if (!data) setSaving(null); }, [data]);
  const unavailable = isGuest && guest.error instanceof GuestUnavailableError;

  // CP17: back after signing in from "Save" - reopen Quick Save for that item once the collection has been
  // re-read with the account (so it is still published and the item still in it). Never saved automatically.
  const resumed = useRef(false);
  useEffect(() => {
    if (!user || !member.data || !listId || resumed.current) return;
    const intent = readGuestIntent();
    if (!intent || intent.kind !== 'save' || intent.collectionId !== listId) return;
    resumed.current = true;
    clearGuestIntent();
    const item = member.data.items.find((i) => i.id === intent.itemId);
    if (item) setSaving(quickSaveItemFrom(item, member.data.preset_key));
    else toast.message('That item isn’t in this collection any more.');
  }, [user, member.data, listId]);

  const onSave = (item: OfficialCollectionItem) => {
    if (!data) return;
    if (isGuest) {
      ask({ message: 'Create an account to save this to your lists.', intent: { kind: 'save', collectionId: data.list_id, itemId: item.id } });
      return;
    }
    setSaving(quickSaveItemFrom(item, data.preset_key));
  };
  const preset = data ? presetByKey(data.preset_key) : null;
  const isPlace = preset?.layout === 'places' || preset?.layout === 'travel';

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="container max-w-2xl space-y-4 px-4 pt-4 pb-24 sm:px-6 sm:py-8">
        <Button variant="ghost" size="sm" className="-ml-2" onClick={goBack}>
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          Back
        </Button>
        {loading || isLoading ? (
          <RowsSkeleton rows={4} />
        ) : unavailable ? (
          <GuestUnavailable />
        ) : isError ? (
          <div className="px-2 py-12 text-center">
            <p className="mb-3 text-muted-foreground">Couldn't load this collection.</p>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>Try again</Button>
          </div>
        ) : !data ? (
          <div className="px-2 py-16 text-center">
            <EyeOff className="mx-auto mb-4 h-8 w-8 text-muted-foreground" strokeWidth={1.5} />
            <h1 className="type-section mb-2">This collection isn't available</h1>
            <p className="text-muted-foreground">{isGuest ? 'It may need an account, or it was taken down for an update.' : 'It may have been taken down for an update.'}</p>
            {isGuest && <GuestBrowseBar className="mt-6 text-left" />}
          </div>
        ) : (
          <>
            {/* CP16: a small cover beside the title instead of a full-width banner. */}
            <header className="space-y-2">
              <div className="flex items-start gap-3">
                <CollectionCover collection={data} className="h-16 w-16 shrink-0" />
                <div className="min-w-0 flex-1">
                  <OfficialBadge />
                  <h1 className="type-title mt-0.5 [overflow-wrap:anywhere]">{data.title}</h1>
                  <p className="type-meta">
                    {[OFFICIAL_NAME, preset ? `${preset.icon} ${preset.label}` : null, data.city, data.status === 'draft' ? 'Draft - only admins see this' : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              </div>
              <p className="type-body">{data.description}</p>
              <p className="type-caption">Saving adds an item to your own list as something to try, not as done.</p>
            </header>
            {data.items.length === 0 ? (
              <p className="px-2 py-10 text-center text-muted-foreground">Nothing here yet.</p>
            ) : (
              <ul className="border-t border-border">
                {data.items.map((item) => (
                  // Guests get names and notes only: no Apple place lookups (CP17 is list-first).
                  <CollectionItemRow key={item.id} item={item} isPlace={isPlace && !isGuest} onSave={() => onSave(item)} />
                ))}
              </ul>
            )}
            {isGuest && guest.hasNextPage && (
              <Button variant="secondary" className="w-full" disabled={guest.isFetchingNextPage} onClick={() => void guest.fetchNextPage()}>
                {guest.isFetchingNextPage ? 'Loading…' : 'Show more'}
              </Button>
            )}
            {isGuest && <GuestBrowseBar className="pt-2" />}
            {isGuest && <GuestFooter />}
          </>
        )}
      </main>
      {!isGuest && data && <QuickSaveSheet item={saving} filterId={data?.preset_key ?? null} onClose={() => setSaving(null)} />}
      {prompt}
    </div>
  );
}
