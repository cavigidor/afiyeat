import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { PERMISSION_GATE } from '@/lib/queryClient';
import { useQuery } from '@/lib/screenQuery';
import { toast } from 'sonner';
import { Check, ChevronDown, ChevronRight, Pencil, Plus } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/contexts/AuthContext';
import { ListGlyph } from '@/components/lists/v2/ListGlyph';
import {
  destinationPath, fetchAddDestinations, fetchListStatuses, readRecentDestinations, rememberDestination, type AddDestination,
} from '@/lib/addDestinations';
import { EXPLORE_FILTERS } from '@/lib/exploreFilters';
import { presetForIcon } from '@/lib/listPresets';
import type { SavedEntry } from '@/lib/mySaved';
import { hapticSuccess } from '@/lib/haptics';
import { cn } from '@/lib/utils';
import { restaurantPreset } from '@/lib/achievements/compute';
import { loadGeoCatalog } from '@/lib/geo/catalog';
import { GEO_FIELD_BY_KEY, GEO_KEY_BY_PRESET, suggestPlace, type GeoField, type GeoSuggestion } from '@/lib/geo/classify';
import { applyGeo, geoTargetFor, GEO_CHOOSE_ONLY_KEY, type GeoTarget } from '@/lib/geo/applyGeo';
import { GeoPicker } from '@/components/geo/GeoSelect';
import {
  compatibleDestinations, createListAndSave, defaultStatusId, otherDestinations, presetByKey, presetForItem, quickSave, relatedDestinations, undoQuickSave,
  type QuickSaveItem,
} from '@/lib/quickSave';

const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(16)}-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}`;

function uniqueName(base: string, taken: string[]): string {
  const lower = new Set(taken.map((t) => t.trim().toLowerCase()));
  if (!lower.has(base.toLowerCase())) return base;
  for (let i = 2; i < 100; i++) if (!lower.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
  return base;
}

interface QuickSaveSheetProps {
  item: QuickSaveItem | null;
  /** The Explore chip it was found under, if any (a reliable hint for its preset). */
  filterId?: string | null;
  /** Destination keys ("restaurants", "custom:<id>") it is already saved in. */
  savedKeys?: string[];
  onClose: () => void;
  /** Opens the full Add to a list form instead (rating, notes, photos...). */
  onDetails?: (item: QuickSaveItem) => void;
}

type Message = { kind: 'error' | 'info'; text: string; retry?: () => void };

/**
 * Save anything from Explore in a tap (CP4). Shows the lists that fit the item's preset - recently used
 * first, or the one list as the default - and saves straight into its wishlist status. With no fitting
 * list it offers "Create <Preset> & Save": the preset's own defaults, one action, no New list sheet. The
 * person stays where they are; a toast confirms with View list and Undo.
 */
export function QuickSaveSheet({ item, filterId = null, savedKeys = [], onClose, onDetails }: QuickSaveSheetProps) {
  const { user } = useAuth();
  const uid = user?.id;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const open = !!item;

  const [presetKey, setPresetKey] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [statusPick, setStatusPick] = useState<{ dest: AddDestination; statuses: { id: string; name: string }[] } | null>(null);
  const [alreadyIn, setAlreadyIn] = useState<string[]>([]);
  const [showOthers, setShowOthers] = useState(false);
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState(false);
  const busy = useRef(false);
  // One id per "create a list" attempt, and the list once made: a retry never makes a second one.
  const attemptId = useRef(newId());
  const createdListId = useRef<string | null>(null);
  // Destinations where a save failed in a way that may have gone through (e.g. the answer was lost).
  // A "duplicate" there afterwards means our own earlier save landed - not someone else's item.
  const uncertain = useRef(new Set<string>());

  const destinations = useQuery({
    queryKey: ['add-item-destinations', uid],
    queryFn: () => fetchAddDestinations(uid!),
    enabled: !!uid && open,
    ...PERMISSION_GATE,
  });
  useEffect(() => {
    if (destinations.isLoading || destinations.isError) {
      setStatusPick(null);
      setMessage(null);
    }
  }, [destinations.isLoading, destinations.isError]);
  // Read once per opening so rows don't reshuffle while choosing.
  const recent = useMemo(() => (open ? readRecentDestinations() : []), [open, item]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!item) return;
    setPresetKey(presetForItem(item, filterId));
    setMessage(null);
    setStatusPick(null);
    setAlreadyIn([]);
    setShowOthers(false);
    setRenaming(false);
    attemptId.current = newId();
    createdListId.current = null;
    uncertain.current = new Set();
  }, [item, filterId]);

  const preset = presetByKey(presetKey);
  const compatible = useMemo(() => (preset ? compatibleDestinations(destinations.data, preset.key, recent) : []), [destinations.data, preset, recent]);
  // Travel lists for a thing to do, and the reverse: offered, never chosen for the person (CP5).
  const related = useMemo(() => (preset ? relatedDestinations(destinations.data, preset.key, recent) : []), [destinations.data, preset, recent]);
  const others = useMemo(() => otherDestinations(destinations.data, [...compatible, ...related], recent), [destinations.data, compatible, related, recent]);
  const ownNames = useMemo(() => (destinations.data?.custom ?? []).map((d) => d.label), [destinations.data]);
  useEffect(() => {
    if (preset) setNewName(uniqueName(preset.suggestedName, ownNames));
  }, [preset, ownNames]);

  const isIn = (key: string) => savedKeys.includes(key) || alreadyIn.includes(key);
  const isPlace = !!item && (item.appleId != null || item.latitude != null || filterId != null && EXPLORE_FILTERS.find((f) => f.id === filterId)?.view === 'map');
  const choices = EXPLORE_FILTERS.filter((f) => f.preset && (!isPlace || f.view === 'map'));

  // ------------------------------------------------------------------ after a save
  /**
   * CP26: after a save into a list with a geographic field (Cuisine, Origin, Region, Country), offer the
   * place the item's own name points to. Nothing is written unless the person taps Add.
   */
  // CP26.2: the place picker, opened from the toast after a save (Choose…): the same selector as the item form.
  const [geoPick, setGeoPick] = useState<{ target: GeoTarget; field: GeoField; label: string; name: string; suggestion: GeoSuggestion | null } | null>(null);
  const writeGeo = async (target: GeoTarget, label: string, value: string) => {
    if (!uid) return;
    const ok = await applyGeo(uid, target, value);
    if (ok) {
      toast.success(`${label} added`);
      for (const key of [['achievements', uid], ['restaurant-cuisine']]) void queryClient.invalidateQueries({ queryKey: key });
    } else toast.error(`Couldn't add the ${label.toLowerCase()}. You can choose it when you edit the item.`);
  };

  const offerGeo = async (dest: AddDestination, id: string) => {
    if (!uid || !item || dest.kind === 'shared') return;
    const preset = dest.kind === 'restaurants' ? restaurantPreset(item.category) : presetForIcon(dest.list.icon)?.key ?? null;
    if (!preset || !(GEO_KEY_BY_PRESET[preset] ?? GEO_CHOOSE_ONLY_KEY[preset])) return;
    const target = await geoTargetFor(dest.kind === 'restaurants' ? { kind: 'restaurants' } : { kind: 'custom', listId: dest.list.id, listIcon: dest.list.icon }, id, preset);
    if (!target) return;
    const cat = GEO_KEY_BY_PRESET[preset] ? await loadGeoCatalog().catch(() => null) : null;
    const suggestion = cat ? suggestPlace(cat, { preset, name: item.name, values: {} }) : null;
    const field = ({ restaurants: 'Cuisine', coffee_beans: 'Origin', wines: 'Region', travel: 'Country or region', beers: 'Origin' } as Record<string, string>)[preset] ?? 'Place';
    const geoField: GeoField = target.kind === 'restaurant' ? 'cuisine' : GEO_FIELD_BY_KEY[target.key] ?? 'travel';
    const name = item.name.trim();
    const choose = { label: 'Choose…', onClick: () => setGeoPick({ target, field: geoField, label: field, name, suggestion }) };
    if (suggestion) {
      toast(`${field}: ${suggestion.place.label}?`, {
        description: `${suggestion.reason}. Add it to “${name}”, or choose another.`,
        duration: 10000,
        action: { label: 'Add', onClick: () => void writeGeo(target, field, suggestion.place.label) },
        cancel: choose,
      });
    } else {
      toast(`Add ${/^[aeiou]/i.test(field) ? 'an' : 'a'} ${field.toLowerCase()}?`, {
        description: `Choose a country, state, province or region for “${name}” to see it on My World.`,
        duration: 10000,
        action: choose,
      });
    }
  };

  /** `id`: the row this save created. Null when the item turned out to be saved already (nothing to undo). */
  const finish = (dest: AddDestination, id: string | null) => {
    if (!uid || !item) return;
    rememberDestination(dest.key);
    void hapticSuccess();
    const savedKey = ['explore-my-saved', uid];
    const entryKey = dest.kind === 'restaurants' ? `r:${id}` : `i:${id}`;
    // Saved pins and "Yours" update at once, before the refetch confirms.
    if (dest.kind !== 'shared' && id) {
      const entry: SavedEntry = {
        key: entryKey,
        source: dest.kind === 'restaurants' ? 'restaurants' : 'list',
        listId: dest.kind === 'custom' ? dest.list.id : null,
        listName: dest.label,
        listIcon: dest.icon,
        presetKey: dest.kind === 'restaurants' ? 'restaurants' : presetForIcon(dest.list.icon)?.key ?? null,
        name: item.name.trim(),
        address: item.address,
        latitude: item.latitude,
        longitude: item.longitude,
        appleId: item.appleId,
        status: null,
        rating: null,
        placeKinds: dest.kind !== 'restaurants' ? [] : item.category === 'Cafe' ? ['coffee'] : ['Nightlife', 'Brewery', 'Winery', 'Distillery'].includes(item.category ?? '') ? ['drinks'] : ['food'],
      };
      queryClient.setQueryData<SavedEntry[]>(savedKey, (old) => (old ? [...old, entry] : old));
    }
    const refresh = () => {
      for (const key of [savedKey, ['add-item-destinations', uid], ['custom_lists', uid], ['custom_list_item_counts', uid], ['explore-own-lists', uid], ['restaurants', uid], ['restaurant_count', uid], ['shared_lists_preview', uid]]) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
      if (dest.kind === 'custom') void queryClient.invalidateQueries({ queryKey: ['custom_list_items', dest.list.id] });
    };
    refresh();
    if (!id) {
      // An earlier attempt's save went through; say where it is, and offer no Undo (this didn't create it).
      toast.success(`“${item.name.trim()}” is in ${dest.label}`, {
        duration: 6000,
        action: { label: 'View list', onClick: () => navigate(destinationPath(dest)) },
      });
      onClose();
      return;
    }
    toast.success(`Saved to ${dest.label}`, {
      duration: 6000,
      action: { label: 'View list', onClick: () => navigate(destinationPath(dest)) },
      cancel: {
        label: 'Undo',
        onClick: async () => {
          const ok = await undoQuickSave(uid, dest, id);
          if (!ok) {
            toast.error(`Couldn't undo. You can remove it from ${dest.label}.`);
            return;
          }
          queryClient.setQueryData<SavedEntry[]>(savedKey, (old) => old?.filter((e) => e.key !== entryKey));
          refresh();
          toast(`Removed from ${dest.label}`);
        },
      },
    });
    void offerGeo(dest, id);
    onClose();
  };

  // ------------------------------------------------------------------ actions
  const saveTo = async (dest: AddDestination, chosenStatusId?: string) => {
    if (!uid || !item || busy.current) return;
    busy.current = true;
    setWorking(dest.key);
    setMessage(null);
    try {
      let statusId: string | null = chosenStatusId ?? null;
      if (dest.kind === 'custom' && chosenStatusId === undefined) {
        const statuses = await fetchListStatuses(dest.list.id);
        statusId = defaultStatusId(statuses, presetForIcon(dest.list.icon));
        if (!statusId) {
          // No safe "want to" status left in this list: let the person pick rather than guess.
          setStatusPick({ dest, statuses });
          return;
        }
      }
      setStatusPick(null);
      const result = await quickSave(uid, dest, item, statusId);
      if (result.status === 'saved') finish(dest, result.id);
      else if (result.status === 'duplicate' && uncertain.current.has(dest.key)) {
        // The earlier "failed" save had actually landed: report it saved, without an Undo.
        uncertain.current.delete(dest.key);
        finish(dest, null);
      } else if (result.status === 'duplicate') {
        setAlreadyIn((k) => [...k, dest.key]);
        setMessage({ kind: 'info', text: `Already in ${dest.label}.` });
      } else {
        uncertain.current.add(dest.key);
        setMessage({ kind: 'error', text: `Couldn't save to ${dest.label}. Check your connection and try again.`, retry: () => void saveTo(dest, statusId ?? undefined) });
      }
    } catch {
      setMessage({ kind: 'error', text: `Couldn't reach ${dest.label}. Check your connection and try again.`, retry: () => void saveTo(dest, chosenStatusId) });
    } finally {
      busy.current = false;
      setWorking(null);
    }
  };

  const createAndSave = async () => {
    if (!uid || !item || !preset || busy.current) return;
    const name = newName.trim() || preset.suggestedName;
    busy.current = true;
    setWorking('create');
    setMessage(null);
    try {
      const result = await createListAndSave(uid, preset, name, item, attemptId.current, createdListId.current);
      if (result.status === 'saved') {
        createdListId.current = null;
        finish(result.dest, result.id);
      } else if (result.status === 'already-saved') {
        createdListId.current = null;
        finish(result.dest, null);
      } else if (result.status === 'list-failed') {
        setMessage({ kind: 'error', text: `Couldn't create ${name}. Check your connection and try again.`, retry: () => void createAndSave() });
      } else if (result.status === 'setup-incomplete') {
        // Finish the list's setup on retry (same id: createListFromPreset completes it), then save.
        createdListId.current = null;
        void queryClient.invalidateQueries({ queryKey: ['add-item-destinations', uid] });
        setMessage({ kind: 'error', text: `${name} isn't fully set up yet, so “${item.name}” wasn't saved. Try again to finish it.`, retry: () => void createAndSave() });
      } else {
        // The list exists now; keep it, and retry only the item.
        createdListId.current = result.listId;
        void queryClient.invalidateQueries({ queryKey: ['add-item-destinations', uid] });
        setMessage({ kind: 'error', text: `${name} was created, but “${item.name}” didn't save. Try again.`, retry: () => void createAndSave() });
      }
    } catch {
      setMessage({ kind: 'error', text: `Couldn't save “${item.name}”. Check your connection and try again.`, retry: () => void createAndSave() });
    } finally {
      busy.current = false;
      setWorking(null);
    }
  };

  // ------------------------------------------------------------------ view
  const row = (dest: AddDestination, highlight = false) => {
    const saved = isIn(dest.key);
    return (
      <button
        key={dest.key}
        type="button"
        disabled={saved || !!working}
        onClick={() => void saveTo(dest)}
        aria-label={saved ? `${dest.label}, already saved` : `Save to ${dest.label}`}
        className={cn(
          'flex w-full items-center gap-3 px-3.5 py-3 text-left active-press disabled:opacity-100',
          highlight && 'rounded-2xl border-2 border-primary/30 bg-primary/5',
        )}
      >
        <ListGlyph icon={dest.icon} color={dest.kind === 'custom' ? dest.list.color : null} size="sm" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{dest.label}</span>
          {dest.kind === 'shared' && <span className="block truncate text-xs text-muted-foreground">Shared with {dest.partnerName}</span>}
        </span>
        {working === dest.key ? (
          <Spinner className="h-4 w-4 animate-spin text-primary" />
        ) : saved ? (
          <span className="flex items-center gap-1 text-xs font-medium text-primary"><Check className="h-3.5 w-3.5" />Saved</span>
        ) : (
          <Plus className="h-4 w-4 text-muted-foreground" />
        )}
      </button>
    );
  };

  return (
    <>
    {geoPick && (
      <GeoPicker
        open
        onOpenChange={(o) => { if (!o) setGeoPick(null); }}
        label={`${geoPick.label} · ${geoPick.name}`}
        field={geoPick.field}
        suggestion={geoPick.suggestion}
        onPick={(v) => { const pick = geoPick; setGeoPick(null); void writeGeo(pick.target, pick.label, v); }}
      />
    )}
    <Sheet open={open} onOpenChange={(o) => !o && !working && onClose()}>
      <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-3xl px-4 pb-6 pt-3 sm:mx-auto sm:max-w-lg" showCloseButton={false} onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-muted" aria-hidden />
        {item && (
          <div className="space-y-4" data-testid="quick-save">
            <div>
              <SheetTitle className="type-title leading-tight break-words">Save “{item.name}”</SheetTitle>
              <SheetDescription className="mt-0.5 truncate">{item.address ?? (preset ? `To your ${preset.label.toLowerCase()}` : 'To one of your lists')}</SheetDescription>
            </div>

            {!preset ? (
              <section aria-label="Choose a list type" className="space-y-2">
                <p className="text-sm font-medium">What is it?</p>
                <div className="flex flex-wrap gap-2">
                  {choices.map((f) => (
                    <button key={f.id} type="button" onClick={() => setPresetKey(f.id)} className="active-press flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-sm">
                      <span aria-hidden>{f.icon}</span>{f.label}
                    </button>
                  ))}
                </div>
              </section>
            ) : statusPick && destinations.data ? (
              <section aria-label="Choose a status" className="space-y-2">
                <p className="text-sm font-medium">{statusPick.dest.label} has no “want to” status. Where should it go?</p>
                <div className="flex flex-wrap gap-2">
                  {statusPick.statuses.map((s) => (
                    <button key={s.id} type="button" disabled={!!working} onClick={() => void saveTo(statusPick.dest, s.id)} className="active-press rounded-full border bg-card px-3 py-1.5 text-sm">
                      {s.name}
                    </button>
                  ))}
                </div>
              </section>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-1.5 text-muted-foreground"><span aria-hidden>{preset.icon}</span>{preset.label}</span>
                  <button type="button" className="text-sm font-medium text-primary" onClick={() => setPresetKey(null)} disabled={!!working}>Change</button>
                </div>

                {destinations.isLoading ? (
                  <div className="flex justify-center py-4"><Spinner className="h-5 w-5 animate-spin text-primary" /></div>
                ) : destinations.isError ? (
                  <div className="flex items-center justify-between gap-3 rounded-xl border p-3 text-sm">
                    <span className="text-muted-foreground">Couldn't load your lists.</span>
                    <Button size="sm" variant="outline" onClick={() => void destinations.refetch()}>Try again</Button>
                  </div>
                ) : compatible.length === 1 ? (
                  <section aria-label="Save to a list">{row(compatible[0], true)}</section>
                ) : compatible.length > 1 ? (
                  <section aria-label="Save to a list" className="space-y-1">
                    <h3 className="text-sm font-semibold">Save to a list</h3>
                    <div className="divide-y rounded-2xl border bg-card">{compatible.map((d) => row(d))}</div>
                  </section>
                ) : (
                  <section aria-label={`Create ${preset.label}`} className="space-y-2 rounded-2xl border bg-card p-3.5">
                    <p className="text-sm text-muted-foreground">You don't have a {preset.label} list yet.</p>
                    {renaming ? (
                      <Input aria-label="List name" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} className="h-11 rounded-xl text-base" />
                    ) : (
                      <p className="flex items-center gap-2 text-sm">
                        <ListGlyph icon={preset.icon} color={preset.color} size="sm" />
                        <span className="min-w-0 flex-1 truncate font-medium">{newName}</span>
                        <button type="button" className="flex items-center gap-1 text-primary" onClick={() => setRenaming(true)}><Pencil className="h-3.5 w-3.5" />Rename</button>
                      </p>
                    )}
                    <Button className="h-11 w-full rounded-xl text-base font-semibold" disabled={!!working} onClick={() => void createAndSave()}>
                      {working === 'create' ? <Spinner className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}
                      Create {preset.label} &amp; Save
                    </Button>
                  </section>
                )}
              </>
            )}

            {message && !destinations.isLoading && !destinations.isError && (
              <div role={message.kind === 'error' ? 'alert' : 'status'} className={cn('flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm', message.kind === 'error' ? 'bg-destructive/10 text-destructive' : 'bg-muted text-foreground')}>
                <span>{message.text}</span>
                {message.retry && <Button size="sm" variant="outline" className="shrink-0" disabled={!!working} onClick={message.retry}>Try again</Button>}
              </div>
            )}

            {!statusPick && preset && related.length > 0 && (
              <section aria-label="Also fits" className="space-y-1">
                <h3 className="text-sm font-semibold">Also fits</h3>
                <div className="divide-y rounded-2xl border bg-card">{related.map((d) => row(d))}</div>
              </section>
            )}

            {!statusPick && others.length > 0 && (
              <div className="rounded-2xl border bg-card">
                <button type="button" className="flex w-full items-center justify-between px-3.5 py-3 text-sm font-medium" aria-expanded={showOthers} onClick={() => setShowOthers((s) => !s)}>
                  Another list
                  <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', showOthers && 'rotate-180')} />
                </button>
                {showOthers && <div className="divide-y border-t">{others.map((d) => row(d))}</div>}
              </div>
            )}

            {onDetails && (
              <button type="button" className="flex w-full items-center justify-center gap-1 text-sm text-muted-foreground" onClick={() => { onClose(); onDetails(item); }}>
                Add with rating, notes or photos
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
    </>
  );
}
