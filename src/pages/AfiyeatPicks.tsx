import { useNewDesign } from '@/design/design';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BookmarkPlus, ChevronDown, EyeOff, MapPin } from 'lucide-react';
import { Navbar } from '@/components/layout/Navbar';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/contexts/AuthContext';
import { useGoBack } from '@/hooks/useGoBack';
import { cn } from '@/lib/utils';
import logo from '@/assets/logo.png';
import { QuickSaveSheet } from '@/components/explore/QuickSaveSheet';
import { CompactPlaceMap } from '@/components/maps/CompactPlaceMap';
import { CollectionCard, CollectionCover, OfficialBadge, useOfficialCollections } from '@/components/picks/OfficialCollections';
import { resolveApplePlaces } from '@/lib/appleMaps';
import { presetByKey, type QuickSaveItem } from '@/lib/quickSave';
import {
  fetchOfficialCollection,
  OFFICIAL_BLURB,
  OFFICIAL_NAME,
  officialKeys,
  presetsWithCollections,
  quickSaveItemFrom,
  type OfficialCollectionItem,
} from '@/lib/officialCollections';

function useSignedIn() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!loading && !user) navigate('/auth');
  }, [user, loading, navigate]);
  return { user, loading };
}

/** /picks: every published Afiyeat Picks collection, filterable by preset (?preset=coffee_shops). */
export function AfiyeatPicksPage() {
  const { loading } = useSignedIn();
  const location = useLocation();
  const navigate = useNavigate();
  const goBack = useGoBack('/my-lists?tab=discover');
  const preset = new URLSearchParams(location.search).get('preset');
  const { data = [], isLoading, isError, refetch } = useOfficialCollections();
  const presets = useMemo(() => presetsWithCollections(data), [data]);
  const shown = preset ? data.filter((c) => c.preset_key === preset) : data;
  const setPreset = (key: string | null) => navigate(key ? `/picks?preset=${key}` : '/picks', { replace: true });

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="container max-w-2xl space-y-4 px-4 pt-4 pb-24 sm:px-6 sm:py-8">
        <Button variant="ghost" size="sm" className="-ml-2" onClick={goBack}>
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          Back
        </Button>
        <header className="flex items-start gap-3">
          <img src={logo} alt="" className="h-11 w-11 shrink-0 rounded-xl" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="text-2xl font-bold leading-tight">{OFFICIAL_NAME}</h1>
              <OfficialBadge />
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{OFFICIAL_BLURB}</p>
          </div>
        </header>

        {presets.length > 1 && (
          <div role="tablist" aria-label="Afiyeat Picks by type" className="rail gap-2 -mx-4 px-4 sm:mx-0 sm:px-0">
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
                    'flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-sm font-medium active-press',
                    active ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-foreground/80',
                  )}
                >
                  {p && <span aria-hidden>{p.icon}</span>}
                  {p?.label ?? 'All'}
                </button>
              );
            })}
          </div>
        )}

        {loading || isLoading ? (
          <div className="flex justify-center py-16"><Spinner className="h-6 w-6 animate-spin text-muted-foreground" /></div>
        ) : isError ? (
          <div className="rounded-xl bg-card px-6 py-12 text-center">
            <p className="mb-3 text-muted-foreground">Couldn't load {OFFICIAL_NAME}.</p>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>Try again</Button>
          </div>
        ) : shown.length === 0 ? (
          <div className="rounded-xl bg-card px-6 py-16 text-center">
            <p className="text-muted-foreground">
              {preset ? `No ${OFFICIAL_NAME} for ${presetByKey(preset)?.label ?? 'this type'} yet.` : `No ${OFFICIAL_NAME} yet. Check back soon.`}
            </p>
          </div>
        ) : (
          <div className="grid gap-2.5">
            {shown.map((c) => <CollectionCard key={c.list_id} collection={c} />)}
          </div>
        )}
      </main>
    </div>
  );
}

/** One item: its name and editorial note; for a place, its Apple details with an Apple map when opened. */
function CollectionItemRow({ item, isPlace, onSave }: { item: OfficialCollectionItem; isPlace: boolean; onSave: () => void }) {
  const newDesign = useNewDesign();
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const canOpen = isPlace && (!!item.apple_place_id || item.latitude != null);
  const apple = useQuery({
    // On demand, only when opened; the short in-memory copy lives in resolveApplePlaces.
    // Per viewer (CP15): the server checks what each viewer may resolve.
    queryKey: ['official-item-place', user?.id ?? null, item.apple_place_id],
    queryFn: async () => (await resolveApplePlaces([item.apple_place_id]))[item.apple_place_id!] ?? null,
    enabled: open && !!item.apple_place_id && !!user,
    staleTime: 0,
    gcTime: 0,
  });
  const address = item.apple_place_id ? apple.data?.address ?? null : item.address;
  const lat = item.apple_place_id ? apple.data?.latitude ?? null : item.latitude;
  const lng = item.apple_place_id ? apple.data?.longitude ?? null : item.longitude;

  return (
    <li className={newDesign ? 'border-b border-border py-3' : 'rounded-2xl border bg-card p-3'} data-testid="official-item">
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
        <Button size="sm" variant={newDesign ? 'secondary' : 'outline'} className={newDesign ? 'h-11 shrink-0 rounded-full px-4' : 'h-9 shrink-0 rounded-full'} onClick={onSave} aria-label={`Save ${item.name} to my lists`}>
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
  const newDesign = useNewDesign();
  const { listId } = useParams<{ listId: string }>();
  const { user, loading } = useSignedIn();
  const goBack = useGoBack('/picks');
  const [saving, setSaving] = useState<QuickSaveItem | null>(null);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: [...officialKeys.detail(listId ?? ''), user?.id],
    queryFn: () => fetchOfficialCollection(listId!),
    enabled: !!user && !!listId,
    staleTime: 0,
  });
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
          <div className="flex justify-center py-16"><Spinner className="h-6 w-6 animate-spin text-muted-foreground" /></div>
        ) : isError ? (
          <div className="rounded-xl bg-card px-6 py-12 text-center">
            <p className="mb-3 text-muted-foreground">Couldn't load this collection.</p>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>Try again</Button>
          </div>
        ) : !data ? (
          <div className="rounded-xl bg-card px-6 py-16 text-center">
            <EyeOff className="mx-auto mb-4 h-10 w-10 text-muted-foreground/50" />
            <h1 className="mb-2 text-lg font-medium">This collection isn't available</h1>
            <p className="text-muted-foreground">It may have been taken down for an update.</p>
          </div>
        ) : (
          <>
            {newDesign ? (
              // CP16A proposed design: a small cover beside the title instead of a full-width banner.
              <header className="space-y-2">
                <div className="flex items-start gap-3">
                  <CollectionCover collection={data} className="h-16 w-16 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <OfficialBadge />
                    <h1 className="type-title type-editorial mt-0.5 [overflow-wrap:anywhere]">{data.title}</h1>
                    <p className="type-meta">
                      {[preset ? `${preset.icon} ${preset.label}` : null, data.city, data.status === 'draft' ? 'Draft - only admins see this' : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                </div>
                <p className="type-body">{data.description}</p>
                <p className="type-caption">Saving adds an item to your own list as something to try, not as done.</p>
              </header>
            ) : (
            <header className="space-y-3">
              <CollectionCover collection={data} className="h-28 w-full" />
              <div className="flex flex-wrap items-center gap-2">
                <OfficialBadge />
                <span className="text-xs text-muted-foreground">
                  {[OFFICIAL_NAME, preset ? `${preset.icon} ${preset.label}` : null, data.city, data.status === 'draft' ? 'Draft - only admins see this' : null]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <h1 className="text-2xl font-bold leading-tight">{data.title}</h1>
              <p className="text-sm text-muted-foreground">{data.description}</p>
              <p className="text-xs text-muted-foreground">
                Curated by Afiyeat. Saving adds an item to your own list as something to try - not as done.
              </p>
            </header>
            )}
            {data.items.length === 0 ? (
              <p className="rounded-xl bg-card px-6 py-10 text-center text-muted-foreground">Nothing here yet.</p>
            ) : (
              <ul className={newDesign ? 'border-t border-border' : 'space-y-2'}>
                {data.items.map((item) => (
                  <CollectionItemRow key={item.id} item={item} isPlace={isPlace} onSave={() => setSaving(quickSaveItemFrom(item, data.preset_key))} />
                ))}
              </ul>
            )}
          </>
        )}
      </main>
      <QuickSaveSheet item={saving} filterId={data?.preset_key ?? null} onClose={() => setSaving(null)} />
    </div>
  );
}
