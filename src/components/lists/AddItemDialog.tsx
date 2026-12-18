import { useEffect, useMemo, useRef, useState } from 'react';
import { NAME_LABELS } from '@/lib/presetFields';
import { presetForIcon } from '@/lib/listPresets';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { PERMISSION_GATE } from '@/lib/queryClient';
import { useQuery } from '@/lib/screenQuery';
import { toast } from 'sonner';
import { ChevronDown, Users } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { EditorAlert, EditorShell, FieldLabel, PriceSegments, Stepper, SummaryRow, useSaveProgress } from '@/components/editor/CompactEditor';
import { LocationPage, NotesPage, NumberField, PhotosPage } from '@/components/editor/EditorParts';
import { EditorFields } from '@/components/editor/EditorFields';
import { PRICE_LABELS, notesSummary, photoSummary, snapshot, useEditorPages } from '@/components/editor/editorPages';
import { fetchSharedList, type SharedStatus } from '@/lib/sharedLists';
import { useAuth } from '@/contexts/AuthContext';
import { usePlaceAutocomplete } from '@/hooks/usePlaceAutocomplete';
import { blockedByContentFilter } from '@/lib/contentFilter';
import { MAX_IMAGES_PER_ITEM } from '@/lib/imageValidation';
import { usePhotoPicker } from '@/hooks/usePhotoPicker';
import { hapticSuccess } from '@/lib/haptics';
import { errorMessage } from '@/lib/utils';
import type { PickedPlace } from '@/lib/appleMaps';
import {
  RESTAURANTS_DESTINATION,
  destinationHasLocation,
  destinationPath,
  fetchAddDestinations,
  fetchFolders,
  fetchListStatuses,
  fetchListTypes,
  readLastDestination,
  readRecentDestinations,
  shortcutDestinations,
  rememberDestination,
  type AddDestination,
} from '@/lib/addDestinations';
import { CuisineField } from '@/components/restaurants/CuisineField';
import { cuisineAvailable, CUISINE_QUERY } from '@/lib/restaurantDetails';
import { photoUploadWarning, saveCustomListItem, saveRestaurant, saveSharedListItem, type SaveResult } from '@/lib/listItemSave';


/** A place the dialog starts with (from Home, Explore or Search). */
export interface StartingPlace {
  name: string;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  category?: string | null;
  apple_place_id?: string | null;
  /** Explore's grouping key: an Apple ID, an older place id, or "nm:<hash>". */
  place_id?: string | null;
}

type RatingScale = 'ten' | 'five' | 'manual' | null;

interface AddItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Destination key to start on when there's no remembered one, or to
   * prefer when the caller knows better (e.g. opened from Lists -> Shared).
   */
  preferredDestination?: 'restaurants' | 'shared' | null;
  /**
   * Start with this place filled in (Home, Explore, Search). The form is
   * still the chosen list's own form; the place only fills what it knows.
   */
  initialPlace?: StartingPlace | null;
}

const sortByOrder = <T extends { name: string; sort_order?: number | null }>(rows: T[]) =>
  [...rows].sort((a, b) => {
    const ao = a.sort_order ?? Number.MAX_SAFE_INTEGER;
    const bo = b.sort_order ?? Number.MAX_SAFE_INTEGER;
    return ao !== bo ? ao - bo : a.name.localeCompare(b.name);
  });

/**
 * Add Item, from the Lists screen: one form for adding something to any
 * list you can add to - My Restaurants, your own lists, or a shared list -
 * without opening that list first.
 *
 * The form shows only what the chosen list uses (its statuses, types,
 * price, rating, location, notes and photos, per its settings), and
 * switching lists keeps everything that still applies. Saving goes through
 * the same code as each list's own Add button (lib/listItemSave.ts), so
 * duplicate checks and stored fields are identical either way.
 */
export function AddItemDialog({ open, onOpenChange, preferredDestination = null, initialPlace = null }: AddItemDialogProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // -- Destinations -------------------------------------------------------
  const { data: destinations, isLoading: loadingDestinations, isError: destinationsFailed } = useQuery({
    queryKey: ['add-item-destinations', user?.id],
    queryFn: () => fetchAddDestinations(user!.id),
    enabled: !!user && open,
    ...PERMISSION_GATE,
  });

  const allDestinations = useMemo<AddDestination[]>(
    () => [RESTAURANTS_DESTINATION, ...(destinations?.custom ?? []), ...(destinations?.shared ?? [])],
    [destinations],
  );
  const [destKey, setDestKey] = useState<string>('restaurants');
  const dest = allDestinations.find((d) => d.key === destKey) ?? RESTAURANTS_DESTINATION;
  // Read once per opening, so the row doesn't reshuffle while you use it.
  const [recentKeys, setRecentKeys] = useState<string[]>([]);
  useEffect(() => {
    if (open) setRecentKeys(readRecentDestinations());
  }, [open]);
  const shortcuts = useMemo(
    () => (destinations ? shortcutDestinations(allDestinations, recentKeys) : []),
    [destinations, allDestinations, recentKeys],
  );

  // Pick the starting destination each time the dialog opens: the one
  // asked for, else the last one used (if it still exists), else My
  // Restaurants.
  const chosenForOpen = useRef(false);
  useEffect(() => {
    if (!open) {
      chosenForOpen.current = false;
      return;
    }
    if (chosenForOpen.current || !destinations) return;
    chosenForOpen.current = true;
    const last = readLastDestination();
    const exists = (key: string | null) => !!key && allDestinations.some((d) => d.key === key);
    if (preferredDestination === 'shared' && destinations.shared.length > 0) {
      setDestKey(last?.startsWith('shared:') && exists(last) ? last : destinations.shared[0].key);
    } else if (preferredDestination === 'restaurants') {
      setDestKey('restaurants');
    } else {
      setDestKey(exists(last) ? last! : 'restaurants');
    }
  }, [open, destinations, allDestinations, preferredDestination]);

  const customListId = dest.kind === 'custom' ? dest.list.id : null;
  const sharedListId = dest.kind === 'shared' ? dest.listId : null;
  const statusesQuery = useQuery({
    queryKey: ['add-item-statuses', customListId],
    queryFn: () => fetchListStatuses(customListId!),
    enabled: open && !!customListId,
    retry: false,
  });
  const { data: customTypes = [] } = useQuery({
    queryKey: ['add-item-types', customListId],
    queryFn: () => fetchListTypes(customListId!),
    enabled: open && !!customListId,
  });
  // CP15.1: a shared list's own settings (statuses, categories, fields), so it gets the same form as from inside it.
  const sharedQuery = useQuery({
    ...PERMISSION_GATE,
    queryKey: ['add-item-shared', sharedListId, user?.id],
    queryFn: () => fetchSharedList(sharedListId!),
    enabled: open && !!sharedListId && !!user,
    retry: false,
  });
  const { data: folders = [] } = useQuery({
    queryKey: ['add-item-folders', user?.id],
    queryFn: () => fetchFolders(user!.id),
    enabled: open && !!user && dest.kind === 'restaurants',
  });
  const shared = dest.kind === 'shared' ? sharedQuery.data ?? null : null;
  const sortedStatuses = useMemo(
    () => (dest.kind === 'shared' ? shared?.statuses ?? [] : sortByOrder(statusesQuery.data ?? [])),
    [dest.kind, shared, statusesQuery.data],
  );
  const types = dest.kind === 'shared' ? shared?.types ?? [] : customTypes;
  // An empty *successful* response is different from statuses that haven't
  // arrived. Background refetch failures also block saving stale settings.
  const activeQuery = dest.kind === 'shared' ? sharedQuery : statusesQuery;
  const statusesMissing = dest.kind === 'shared'
    ? sharedQuery.isSuccess && !sharedQuery.isFetching && !shared
    : statusesQuery.isSuccess && !statusesQuery.isFetching && sortedStatuses.length === 0;
  const missingDestination = destKey !== dest.key;
  const statusesReady = !missingDestination && (dest.kind === 'restaurants' || (activeQuery.isSuccess && !activeQuery.isFetching && sortedStatuses.length > 0));

  // -- What the destination uses -------------------------------------------
  const list = dest.kind === 'custom' ? dest.list : shared?.list ?? null;
  const hasLocation = dest.kind === 'restaurants' ? true : list ? list.show_location : destinationHasLocation(dest);
  const priceMode: 'dollar' | 'manual' | null =
    dest.kind === 'restaurants' ? 'dollar' : list?.show_price ? list.price_mode : null;
  const ratingScale: RatingScale =
    dest.kind === 'restaurants'
      ? 'ten'
      : list?.show_rating
        ? list.rating_mode === 'scale_10'
          ? 'ten'
          : list.rating_mode === 'stars_5'
            ? 'five'
            : 'manual'
        : null;
  const hasNotes = dest.kind === 'restaurants' || !!list?.show_notes;
  const hasPhotos = dest.kind === 'restaurants' || !!list?.show_photos;

  // -- Form state -----------------------------------------------------------
  // The item itself: kept when the destination changes.
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [picked, setPicked] = useState<(PickedPlace & { category: string | null }) | null>(null);
  // Category and older place id of a starting place without an Apple ID.
  const [startCategory, setStartCategory] = useState<string | null>(null);
  const [legacyPlaceId, setLegacyPlaceId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [cuisine, setCuisine] = useState('');
  // My Restaurants Cuisine (CP9): shown only where its owner-only table exists.
  const { data: cuisineOk = false } = useQuery({
    queryKey: [CUISINE_QUERY, 'available'],
    queryFn: cuisineAvailable,
    enabled: open && !!user && dest.kind === 'restaurants',
    staleTime: 10 * 60 * 1000,
  });
  const [priceLevel, setPriceLevel] = useState<number | null>(null);
  const [priceManual, setPriceManual] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [ratingManual, setRatingManual] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const [photoPreviews, setPhotoPreviews] = useState<string[]>([]);
  // Belongs to one list: reset when the destination changes.
  const [placeStatus, setPlaceStatus] = useState<'to_go' | 'went_to'>('to_go');
  const [customStatusId, setCustomStatusId] = useState<string | null>(null);
  const selectedCustomStatusId = sortedStatuses.find((s) => s.id === customStatusId)?.id ?? sortedStatuses[0]?.id ?? '';
  const [typeIds, setTypeIds] = useState<string[]>([]);
  const [folderIds, setFolderIds] = useState<string[]>([]);

  const [saving, setSaving] = useState(false);
  const { photoProgress, savingStatus, resetProgress } = useSaveProgress(); // CP20: real photo progress
  const [nameError, setNameError] = useState<string | null>(null);
  const [initial, setInitial] = useState('');
  // Why the last save didn't go through, shown above the Add button (a
  // toast would sit on top of the button on a phone).
  const [problem, setProblem] = useState<string | null>(null);

  const places = usePlaceAutocomplete({
    enabled: open && hasLocation,
    // Restaurants and shared lists are places to eat and drink; a custom
    // list can be anything with an address (a museum, a park).
    kind: dest.kind === 'custom' ? 'any' : 'food',
    onSelect: (place) => {
      setName(place.name);
      setAddress(place.address);
      setLatitude(place.latitude);
      setLongitude(place.longitude);
      setPicked({ applePlaceId: place.applePlaceId, appleAddress: place.address, category: place.category });
      setStartCategory(null);
      setLegacyPlaceId(null);
      setProblem(null);
      setNameError(null);
    },
  });

  type FormState = {
    name: string; address: string; notes: string; cuisine: string; priceLevel: number | null; priceManual: string;
    rating: number | null; ratingManual: string; photos: number; placeStatus: 'to_go' | 'went_to';
    customStatusId: string | null; typeIds: string[]; folderIds: string[];
  };
  const formState = (f: FormState) => f;

  // Fresh form each time the dialog opens. Any "Added to …" toast from
  // the previous add is cleared too: on a phone it sits over the Add button.
  useEffect(() => {
    if (!open) return;
    toast.dismiss();
    // Everything already known about a starting place is filled in, so
    // nobody retypes it; the rest of the form is the destination's own.
    const start = initialPlace;
    setName(start?.name ?? '');
    setAddress(start?.address ?? '');
    setLatitude(start?.latitude ?? null);
    setLongitude(start?.longitude ?? null);
    setPicked(
      start?.apple_place_id
        ? { applePlaceId: start.apple_place_id, appleAddress: start.address ?? null, category: start.category ?? null }
        : null,
    );
    setStartCategory(start && !start.apple_place_id ? start.category ?? null : null);
    setLegacyPlaceId(
      start && !start.apple_place_id && start.place_id && !start.place_id.startsWith('nm:') ? start.place_id : null,
    );
    setNotes('');
    setCuisine('');
    setPriceLevel(null);
    setPriceManual('');
    setRating(null);
    setRatingManual('');
    setPhotos([]);
    setPhotoPreviews([]);
    setPlaceStatus('to_go');
    setCustomStatusId(null);
    setTypeIds([]);
    setFolderIds([]);
    setProblem(null);
    setNameError(null);
    places.resetSearch();
    setInitial(snapshot(formState({
      name: start?.name ?? '', address: start?.address ?? '', notes: '', cuisine: '', priceLevel: null, priceManual: '',
      rating: null, ratingManual: '', photos: 0, placeStatus: 'to_go', customStatusId: null, typeIds: [], folderIds: [],
    })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Switching lists: drop what belonged to the old list (its statuses and
  // types), keep what still applies. To Go / Been There carries over
  // between My Restaurants and shared lists, which both use it. A rating
  // is kept only if the new list rates on the same scale.
  const previousScale = useRef<RatingScale>(ratingScale);
  useEffect(() => {
    setTypeIds([]);
    setFolderIds([]);
    setCustomStatusId(null);
    setProblem(null);
    if (previousScale.current !== ratingScale) {
      setRating(null);
      setRatingManual('');
    }
    previousScale.current = ratingScale;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destKey]);

  // -- Photos -----------------------------------------------------------------
  const photoPicker = usePhotoPicker({
    max: MAX_IMAGES_PER_ITEM,
    count: photos.length,
    onReady: (compressed) => {
      setPhotos((prev) => [...prev, ...compressed]);
      compressed.forEach((file) => {
        const reader = new FileReader();
        reader.onload = (e) => setPhotoPreviews((prev) => [...prev, e.target?.result as string]);
        reader.readAsDataURL(file);
      });
    },
  });
  const removePhoto = (i: number) => {
    setPhotos((prev) => prev.filter((_, idx) => idx !== i));
    setPhotoPreviews((prev) => prev.filter((_, idx) => idx !== i));
  };

  // -- Save -------------------------------------------------------------------
  const invalidateDestination = (d: AddDestination) => {
    const uid = user?.id;
    if (d.kind === 'restaurants') {
      void queryClient.invalidateQueries({ queryKey: ['restaurants', uid] });
      void queryClient.invalidateQueries({ queryKey: ['restaurant_count', uid] });
      void queryClient.invalidateQueries({ queryKey: ['home-own-saved', uid] });
    } else if (d.kind === 'custom') {
      void queryClient.invalidateQueries({ queryKey: ['custom_list_items', d.list.id] });
      void queryClient.invalidateQueries({ queryKey: ['custom_list_item_counts', uid] });
    } else {
      void queryClient.invalidateQueries({ queryKey: ['shared_lists_preview', uid] });
      void queryClient.invalidateQueries({ queryKey: ['shared_list_items', d.listId] });
    }
  };

  const handleSave = async () => {
    if (!user || saving || !statusesReady || loadingDestinations) return;
    if (!name.trim()) {
      setNameError('Add a name');
      return;
    }
    if (blockedByContentFilter(name, hasNotes ? notes : null)) return;

    const target = dest;
    const item = {
      name,
      address: hasLocation ? address : null,
      latitude: hasLocation ? latitude : null,
      longitude: hasLocation ? longitude : null,
      picked: hasLocation ? picked : null,
      placeId: hasLocation ? legacyPlaceId : null,
    };

    setSaving(true);
    resetProgress();
    setProblem(null);
    let result: SaveResult;
    if (target.kind === 'restaurants') {
      result = await saveRestaurant(user.id, item, {
        status: placeStatus,
        folderIds,
        rating,
        priceLevel,
        notes,
        category: picked?.category ?? startCategory,
        photos,
        cuisine: cuisineOk ? cuisine : null,
      }, photoProgress);
    } else if (target.kind === 'custom') {
      result = await saveCustomListItem(user.id, target.list, item, {
        statusId: selectedCustomStatusId,
        typeIds,
        priceLevel,
        priceManual,
        rating,
        ratingManual,
        notes,
        photos,
      }, photoProgress);
    } else if (shared) {
      // CP15.1: the shared list's own statuses, categories and shown fields.
      result = await saveSharedListItem(user.id, shared.list, item, {
        statusId: selectedCustomStatusId,
        typeIds,
        priceLevel,
        rating,
        notes,
        photos,
      }, shared.statuses as SharedStatus[], photoProgress);
    } else {
      setSaving(false);
      return;
    }
    setSaving(false);
    resetProgress();

    // On either failure everything entered is kept, so the fix is one tap.
    if (result.status === 'duplicate') {
      setProblem(
        `This is already on ${target.label}. Pick another list, or change the name or address if it's a different place.`,
      );
      return;
    }
    if (result.status === 'error') {
      setProblem(`Couldn't add to ${target.label}: ${errorMessage(result.error, 'something went wrong')}. Try again.`);
      return;
    }

    void hapticSuccess();
    rememberDestination(target.key);
    invalidateDestination(target);
    if (target.kind === 'restaurants') void queryClient.invalidateQueries({ queryKey: [CUISINE_QUERY] });
    const warning = photoUploadWarning(result.photos) ?? (result.detailsFailed ? `Added to ${target.label}, but the cuisine couldn't be saved. Add it from Edit.` : null);
    const notify = warning ? toast.warning : toast.success;
    notify(warning ?? `Added to ${target.label}`, {
      action: { label: 'View', onClick: () => navigate(destinationPath(target)) },
    });
    onOpenChange(false);
  };

  // -- Render -------------------------------------------------------------------
  const destinationSummary =
    dest.kind === 'shared' ? `Shared with ${dest.partnerName}` : dest.kind === 'custom' ? 'Your list' : 'Places to eat & drink';
  const dirty = open && !!initial && snapshot(formState({
    name, address, notes, cuisine, priceLevel, priceManual, rating, ratingManual, photos: photos.length,
    placeStatus, customStatusId, typeIds, folderIds,
  })) !== initial;
  const isRestaurants = dest.kind === 'restaurants';
  const statusOptions = isRestaurants ? [{ id: 'to_go', name: 'To Go' }, { id: 'went_to', name: 'Been There' }] : sortedStatuses;
  const statusValue = isRestaurants ? placeStatus : selectedCustomStatusId || null;
  const onStatus = (id: string) => (isRestaurants ? setPlaceStatus(id as 'to_go' | 'went_to') : setCustomStatusId(id));
  const showRating = !!ratingScale && !(isRestaurants && placeStatus === 'to_go');
  const nameLabel = (list && NAME_LABELS[presetForIcon(list.icon)?.key ?? '']) || 'Name';
  const loadingSettings = dest.kind !== 'restaurants' && !statusesReady && activeQuery.isFetching;

  const pages = [
    { id: 'location', title: 'Location', content: (
      <LocationPage address={address} onAddress={setAddress} latitude={latitude} longitude={longitude} name={name}
        linked={!!picked?.applePlaceId} onUnlink={() => setPicked(null)} />
    ) },
    { id: 'notes', title: 'Notes', content: <NotesPage value={notes} onChange={setNotes} placeholder={isRestaurants || dest.kind === 'shared' ? 'What to order, who recommended it…' : undefined} /> },
    { id: 'photos', title: 'Photos', content: (
      <PhotosPage existing={[]} previews={photoPreviews} bucket={dest.kind === 'shared' ? 'shared-list-images' : isRestaurants ? 'restaurant-images' : 'custom-list-images'}
        max={MAX_IMAGES_PER_ITEM} picker={photoPicker} onRemoveExisting={() => {}} onRemoveNew={removePhoto} />
    ) },
    { id: 'cuisine', title: 'Cuisine', content: <CuisineField value={cuisine} onChange={setCuisine} restaurantName={name} /> },
  ];

  const settingsProblem = dest.kind !== 'restaurants' && !statusesReady && !activeQuery.isFetching && (activeQuery.isError || statusesMissing)
    ? (statusesMissing
      ? dest.kind === 'shared' ? 'This shared list isn’t available any more.' : 'This list has no statuses. Open the list and add a status before adding items.'
      : dest.kind === 'shared' ? 'Couldn’t load this shared list’s settings. Try again before adding an item.' : "Couldn't load this list's statuses. Try again before adding an item.")
    : null;

  return (
    <EditorShell
      open={open}
      onClose={() => onOpenChange(false)}
      title={initialPlace ? 'Add to a list' : 'Add item'}
      saveLabel="Add"
      saveAriaLabel={`Add to ${dest.label}`}
      onSave={() => void handleSave()}
      saving={saving}
      savingStatus={savingStatus}
      saveDisabled={!name.trim() || !statusesReady || loadingDestinations}
      dirty={dirty}
      pages={pages}
      description={initialPlace ? `Add ${initialPlace.name} to one of your lists.` : 'Add something to one of your lists.'}
      testId="add-item-editor"
      banner={<>
        {settingsProblem && (
          <EditorAlert action={statusesMissing && dest.kind === 'custom' ? undefined : { label: dest.kind === 'shared' ? 'Try again' : 'Try loading statuses again', onClick: () => void activeQuery.refetch() }}>
            {settingsProblem}
          </EditorAlert>
        )}
        {loadingSettings && <EditorAlert tone="info">{dest.kind === 'shared' ? 'Loading list settings…' : 'Loading list statuses…'}</EditorAlert>}
        {problem && <EditorAlert action={{ label: 'Try again', onClick: () => void handleSave() }}>{problem}</EditorAlert>}
      </>}
    >
      {/* Where it goes - first, because it decides the rest of the form. */}
      <div className="mb-3">
        <FieldLabel htmlFor="add-item-destination">Add to</FieldLabel>
        <Select value={destKey} onValueChange={setDestKey} disabled={loadingDestinations || saving}>
          <SelectTrigger id="add-item-destination" className="h-11" aria-describedby="add-item-destination-hint">
            <SelectValue>
              <span className="flex min-w-0 items-center gap-2">
                <span aria-hidden>{dest.icon}</span>
                <span className="truncate">{dest.label}</span>
                {dest.kind === 'shared' && <Users className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Shared" />}
              </span>
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="restaurants">🍽️ My Restaurants</SelectItem>
            {(destinations?.custom.length ?? 0) > 0 && (
              <>
                <SelectSeparator />
                <SelectGroup>
                  <SelectLabel>My lists</SelectLabel>
                  {destinations!.custom.map((d) => <SelectItem key={d.key} value={d.key}>{d.icon} {d.label}</SelectItem>)}
                </SelectGroup>
              </>
            )}
            {(destinations?.shared.length ?? 0) > 0 && (
              <>
                <SelectSeparator />
                <SelectGroup>
                  <SelectLabel>Shared</SelectLabel>
                  {destinations!.shared.map((d) => (
                    <SelectItem key={d.key} value={d.key}>{d.icon} {d.label} · with {d.kind === 'shared' ? d.partnerName : ''}</SelectItem>
                  ))}
                </SelectGroup>
              </>
            )}
          </SelectContent>
        </Select>
        <p id="add-item-destination-hint" className="sr-only">
          {destinationsFailed ? "Couldn't load your lists - you can still add to My Restaurants." : destinationSummary}
        </p>
        {destinationsFailed && <p className="mt-1 text-xs text-muted-foreground">Couldn’t load your lists - you can still add to My Restaurants.</p>}
        {shortcuts.length > 1 && (
          <div role="group" aria-label="Recent lists" className="no-scrollbar -mx-4 mt-2 flex gap-1.5 overflow-x-auto px-4">
            {shortcuts.map((d) => (
              <button key={d.key} type="button" aria-pressed={d.key === dest.key} disabled={saving} onClick={() => setDestKey(d.key)}
                className={`flex h-11 max-w-[11rem] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors ${
                  d.key === dest.key ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted'}`}>
                <span aria-hidden>{d.icon}</span><span className="truncate">{d.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {initialPlace && !hasLocation && (
        <p className="mb-2 text-xs text-muted-foreground">{dest.label} doesn't keep locations, so only the name is saved.</p>
      )}

      <EditorFields
        nameLabel={nameLabel}
        name={name}
        onName={(v) => { setName(v); setProblem(null); setNameError(null); }}
        nameError={nameError}
        // Searching is for finding the place; a starting place is already found.
        places={hasLocation && !initialPlace ? places : null}
        location={hasLocation ? (address.trim() || undefined) : null}
        statuses={statusOptions}
        statusId={statusValue}
        onStatus={onStatus}
        types={isRestaurants ? folders : types}
        typeIds={isRestaurants ? folderIds : typeIds}
        onTypes={isRestaurants ? setFolderIds : setTypeIds}
        price={priceMode === 'manual'
          ? <NumberField id="add-item-price" label="Price" value={priceManual} onChange={setPriceManual} placeholder="e.g. 12.50" />
          : priceMode === 'dollar' ? <PriceSegments value={priceLevel} onChange={setPriceLevel} labels={PRICE_LABELS} /> : null}
        rating={!showRating ? null : ratingScale === 'manual'
          ? <NumberField id="add-item-rating" label="Rating" value={ratingManual} onChange={setRatingManual} placeholder="e.g. 8.5" />
          : ratingScale === 'five'
            ? <Stepper label="Rating" value={rating} onChange={setRating} min={1} max={5} start={4} format={(v) => `${v} ★`} field="Rating /5" />
            : <Stepper label="Rating" value={rating} onChange={setRating} min={0} max={10} start={7} format={(v) => `${v}/10`} field="Rating /10" />}
        notes={hasNotes ? notesSummary(notes) ?? '' : null}
        photos={hasPhotos ? photoSummary(photos.length) ?? '' : null}
        details={null}
        extraRows={isRestaurants && cuisineOk ? <CuisineRow value={cuisine} /> : undefined}
      />
    </EditorShell>
  );
}

function CuisineRow({ value }: { value: string }) {
  const pages = useEditorPages();
  return <SummaryRow icon={<ChevronDown className="h-4 w-4 -rotate-90" />} label="Cuisine" summary={value.trim() || undefined} empty="Add cuisine" onClick={() => pages.open('cuisine')} testId="row-cuisine" />;
}
