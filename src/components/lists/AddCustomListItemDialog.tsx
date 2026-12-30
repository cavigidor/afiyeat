import { useState, useEffect, useMemo, useRef } from 'react';
import { usePhotoPicker } from '@/hooks/usePhotoPicker';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { MAX_IMAGES_PER_ITEM } from '@/lib/imageValidation';
import {
  customListItemPayload, photoUploadWarning, saveCustomListItem, saveSharedListItem, sharedListItemPayload, uploadCustomListPhotos,
  type PhotoUploadResult,
} from '@/lib/listItemSave';
import { uploadSharedListPhotos } from '@/lib/photoUpload';
import { usePlaceAutocomplete } from '@/hooks/usePlaceAutocomplete';
import { locationColumns, resolveApplePlaces, type AppleFilled, type PickedPlace } from '@/lib/appleMaps';
import type { CustomList } from './CreateListDialog';
import type { ManagedListType } from '@/hooks/useListTypeManagement';
import type { ManagedListStatus } from '@/hooks/useListStatusManagement';
import { blockedByContentFilter } from '@/lib/contentFilter';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { DetailsFields } from '@/components/lists/v2/DetailsFields';
import { NAME_LABELS, visibleFields, type FieldDef } from '@/lib/presetFields';
import { clearDetailsDraft, readDetailsDraft, saveDetailsDraft, saveItemValues, validateValues, type FieldValue, type ItemValues } from '@/lib/itemDetails';
import { presetForIcon } from '@/lib/listPresets';
import { isSharedList, removeSharedPhotoRecords, saveSharedItemChanges, SharedItemConflict, type SharedItem, type SharedStatus } from '@/lib/sharedLists';
import { EditorAlert, EditorShell, PriceSegments, Stepper, useSaveProgress } from '@/components/editor/CompactEditor';
import { LocationPage, NotesPage, NumberField, PhotosPage } from '@/components/editor/EditorParts';
import { EditorFields } from '@/components/editor/EditorFields';
import { PRICE_LABELS, notesSummary, photoSummary, snapshot } from '@/components/editor/editorPages';

export interface CustomListItem {
  id: string;
  list_id: string;
  user_id?: string;
  countryCode?: string | null;
  name: string;
  updated_at?: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Apple place ID when the place was picked from search. */
  apple_place_id?: string | null;
  /** Set when the address/pin shown came from Apple (see withApplePlaceDetails). */
  appleFilled?: AppleFilled;
  price_level: number | null;
  price_manual: number | null;
  rating: number | null;
  rating_manual: number | null;
  notes: string | null;
  status_id: string | null;
  status?: { id: string; name: string; sort_order: number | null } | null;
  type_id: string | null;
  type_ids: string[];
  type?: { name: string; color: string; icon: string | null } | null;
  images?: { id: string; image_url: string }[];
  created_at?: string;
}

interface AddCustomListItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  list: CustomList;
  // Types available to assign this item to - empty when the list has none
  // set up yet (see ListTypesManager, managed from the list page's Modify
  // mode).
  types?: ManagedListType[];
  // Every list always has at least one status (seeded at creation - see
  // CreateListDialog) - this is never empty in practice.
  statuses: ManagedListStatus[];
  onSuccess: () => void;
  // Presence of this triggers edit mode (same fields, pre-filled).
  editItem?: CustomListItem | null;
  draftStore?: Map<string, { name?: string; notes?: string; comment?: string }>;
  /** The list's preset fields (owner-only); null or absent when it has none or they aren't available. */
  fields?: FieldDef[] | null;
  /** The edited item's saved field values, when it has a row (undefined when it has none). */
  itemValues?: ItemValues;
}

/**
 * Add or edit an item on a personal list or (CP15.1) a shared list - one compact editor for both, shown
 * with the list's own fields, statuses and categories. Name (which also searches Apple Maps), location,
 * status, categories, price and rating are on the main screen; notes, photos and preset details open as
 * subpages in the same screen, so nothing typed is lost. Only fields the list shows are written; hidden
 * values are kept. Shared lists never get the owner-only preset details.
 */
export function AddCustomListItemDialog({
  open,
  onOpenChange,
  list,
  types = [],
  statuses,
  onSuccess,
  editItem,
  fields = null,
  itemValues,
  draftStore,
}: AddCustomListItemDialogProps) {
  const { user } = useAuth();
  const shared = isSharedList(list) ? list : null;
  // Preset details belong to personal lists only.
  const detailFields = shared ? null : fields;
  const bucket = shared ? 'shared-list-images' : 'custom-list-images';
  const [loading, setLoading] = useState(false);
  // CP20: real photo progress for the editor's own status line.
  const { photoProgress, savingStatus, resetProgress } = useSaveProgress();
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [address, setAddress] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  // Set when a place is picked from search in this session.
  const [picked, setPicked] = useState<PickedPlace | null>(null);
  const [unlinked, setUnlinked] = useState(false);
  const [statusId, setStatusId] = useState<string | null>(null);
  const [typeIds, setTypeIds] = useState<string[]>([]);
  const nameRef = useRef<HTMLInputElement>(null);

  const sortedStatuses = useMemo(() => [...statuses].sort((a, b) => {
    const ao = a.sort_order ?? Number.MAX_SAFE_INTEGER;
    const bo = b.sort_order ?? Number.MAX_SAFE_INTEGER;
    if (ao !== bo) return ao - bo;
    return a.name.localeCompare(b.name);
  }), [statuses]);
  const [priceLevel, setPriceLevel] = useState<number | null>(null);
  const [priceManual, setPriceManual] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [ratingManual, setRatingManual] = useState('');
  const [notes, setNotes] = useState('');
  const [images, setImages] = useState<File[]>([]);
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const [existingImages, setExistingImages] = useState<{ id: string; image_url: string }[]>([]);
  const [removedImageIds, setRemovedImageIds] = useState<string[]>([]);
  // Every saved value, hidden fields included, so saving never drops one the form doesn't show.
  const [details, setDetails] = useState<ItemValues>({});
  const [detailErrors, setDetailErrors] = useState<Record<string, string>>({});
  // The item saved but its details didn't: only the details are retried, so the item is never made twice.
  const [detailsRetry, setDetailsRetry] = useState<{ itemId: string; itemName: string; hadRow: boolean } | null>(null);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [initial, setInitial] = useState('');
  const [page, setPage] = useState<string | null>(null);
  const presetKey = presetForIcon(list.icon)?.key ?? null;
  const categoryNames = types.filter((t) => typeIds.includes(t.id)).map((t) => t.name);
  const shownFields = detailFields ? visibleFields(detailFields, presetKey, categoryNames) : [];
  const setDetail = (key: string, value: FieldValue | undefined) => {
    setDetails((prev) => {
      const next = { ...prev };
      if (value === undefined) delete next[key]; else next[key] = value;
      return next;
    });
    setDetailErrors((prev) => { if (!prev[key]) return prev; const next = { ...prev }; delete next[key]; return next; });
  };

  const isEditing = !!editItem;

  const places = usePlaceAutocomplete({
    enabled: open && list.show_location,
    kind: 'any',
    onSelect: (place) => {
      setName(place.name);
      setNameError(null);
      setAddress(place.address);
      setLatitude(place.latitude);
      setLongitude(place.longitude);
      setPicked({ applePlaceId: place.applePlaceId, appleAddress: place.address });
      setUnlinked(false);
    },
  });

  const state = () => ({ name, address, latitude, longitude, picked, unlinked, statusId, typeIds, priceLevel, priceManual, rating, ratingManual, notes, images: images.length, removedImageIds, details });

  useEffect(() => {
    if (!open) return;
    const firstStatus = sortedStatuses[0]?.id ?? null;
    const init = editItem
      ? {
        name: editItem.name, address: editItem.address || '', latitude: editItem.latitude, longitude: editItem.longitude,
        statusId: editItem.status_id ?? firstStatus, typeIds: editItem.type_ids || [], priceLevel: editItem.price_level,
        priceManual: editItem.price_manual != null ? String(editItem.price_manual) : '', rating: editItem.rating,
        ratingManual: editItem.rating_manual != null ? String(editItem.rating_manual) : '', notes: editItem.notes || '',
      }
      : { name: '', address: '', latitude: null, longitude: null, statusId: firstStatus, typeIds: [], priceLevel: null, priceManual: '', rating: null, ratingManual: '', notes: '' };
    const typed = editItem && draftStore?.get(editItem.id);
    setName(typed?.name ?? init.name); setAddress(init.address); setLatitude(init.latitude); setLongitude(init.longitude);
    setStatusId(init.statusId); setTypeIds(init.typeIds); setPriceLevel(init.priceLevel); setPriceManual(init.priceManual);
    setRating(init.rating); setRatingManual(init.ratingManual); setNotes(typed?.notes ?? init.notes);
    setExistingImages(editItem?.images || []);
    setImages([]);
    setImagePreviews([]);
    setRemovedImageIds([]);
    setPicked(null);
    setUnlinked(false);
    setNameError(null);
    setSaveError(null);
    const draft = editItem && detailFields ? readDetailsDraft(editItem.id) : null;
    const startDetails = editItem && itemValues ? { ...itemValues } : {};
    setDetails(draft ?? startDetails);
    setRestoredDraft(!!draft);
    setDetailErrors({});
    setDetailsRetry(null);
    places.resetSearch();
    setInitial(snapshot({ ...init, picked: null, unlinked: false, images: 0, removedImageIds: [], details: startDetails }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editItem]);

  const dirty = open && !!initial && snapshot(state()) !== initial;

  const photoPicker = usePhotoPicker({
    max: MAX_IMAGES_PER_ITEM,
    count: existingImages.length + images.length,
    onReady: (compressed) => {
      setImages((prev) => [...prev, ...compressed]);
      compressed.forEach((file) => {
        const reader = new FileReader();
        reader.onload = (e) => setImagePreviews((prev) => [...prev, e.target?.result as string]);
        reader.readAsDataURL(file);
      });
    },
  });
  const removeNewImage = (index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index));
    setImagePreviews((prev) => prev.filter((_, i) => i !== index));
  };
  const removeExistingImage = (id: string) => {
    setExistingImages((prev) => prev.filter((img) => img.id !== id));
    setRemovedImageIds((prev) => [...prev, id]);
  };

  const totalPhotoCount = existingImages.length + imagePreviews.length;
  useEffect(() => {
    if (!draftStore || !open || !editItem || !initial) return;
    draftStore.set(editItem.id, {
      ...draftStore.get(editItem.id),
      name: name !== editItem.name ? name : undefined,
      notes: notes !== (editItem.notes ?? '') ? notes : undefined,
    });
  }, [draftStore, open, editItem, initial, name, notes]);

  const close = () => {
    if (editItem && draftStore) draftStore.set(editItem.id, { comment: draftStore.get(editItem.id)?.comment });
    onOpenChange(false);
  };

  /** Save just the details of an item that is already saved. */
  const retryDetails = async () => {
    if (!user || !detailsRetry || !detailFields) return;
    const errors = validateValues(detailFields, details);
    if (Object.keys(errors).length) { setDetailErrors(errors); return; }
    setLoading(true);
    const res = await saveItemValues(user.id, list.id, detailsRetry.itemId, details, detailsRetry.hadRow);
    setLoading(false);
    if (!res.ok) {
      saveDetailsDraft(detailsRetry.itemId, details);
      toast.error('Details still didn’t save. Check your connection and try again.');
      return;
    }
    clearDetailsDraft(detailsRetry.itemId);
    toast.success(`Details saved for ${detailsRetry.itemName}`);
    setDetailsRetry(null);
    close();
    onSuccess();
  };

  const handleSubmit = async () => {
    if (!user || loading) return;
    if (detailsRetry) { await retryDetails(); return; }
    if (!name.trim()) {
      setNameError('Add a name');
      nameRef.current?.focus();
      return;
    }
    if (blockedByContentFilter(name, notes)) return;
    if (detailFields) {
      const errors = validateValues(detailFields, details);
      // Show the details page with the mistakes marked, rather than saving.
      if (Object.keys(errors).length) { setDetailErrors(errors); setPage('details'); return; }
      const texts = Object.values(details).flatMap((v) => (Array.isArray(v) ? v : typeof v === 'string' ? [v] : []));
      if (texts.length && blockedByContentFilter(...texts)) return;
    }
    setLoading(true);
    resetProgress();
    setSaveError(null);
    try {
      let photos: PhotoUploadResult = { uploaded: 0, failed: 0 };
      let savedId: string;
      let photoCleanupPending = false;
      const values = { statusId, typeIds, priceLevel, priceManual, rating, ratingManual, notes, photos: images };
      // "Use only the address": keep what's typed, drop the Apple link.
      const placeFor = unlinked ? null : picked;
      const current = unlinked && editItem ? { ...editItem, apple_place_id: null } : editItem;

      if (!isEditing) {
        const basics = { name, address, latitude: unlinked ? null : latitude, longitude: unlinked ? null : longitude, picked: placeFor };
        const result = shared
          ? await saveSharedListItem(user.id, shared, basics, { statusId, typeIds, priceLevel, rating, notes, photos: images }, statuses as SharedStatus[], photoProgress)
          : await saveCustomListItem(user.id, list, basics, values, photoProgress);
        if (result.status === 'duplicate') {
          setSaveError(`${name.trim()} is already on ${list.name}. Change the name if it’s a different place.`);
          return;
        }
        if (result.status === 'error') throw result.error;
        photos = result.photos;
        savedId = result.id;
      } else {
        // Only the Apple place ID is stored for a place picked from search;
        // Apple's address and pin are shown from the short-lived cache.
        const location = locationColumns(placeFor, current, { address, latitude, longitude });
        const itemId = editItem!.id;
        savedId = itemId;
        if (shared) {
          const item = editItem as SharedItem;
          const baseLocation = locationColumns(null, item, {
            address: item.address ?? '', latitude: item.latitude, longitude: item.longitude,
          });
          const initialStatus = item.status_id ?? sortedStatuses[0]?.id ?? null;
          const original = sharedListItemPayload(shared, statuses as SharedStatus[], baseLocation, item.name, {
            statusId: initialStatus, typeIds: item.type_ids, priceLevel: item.price_level, rating: item.rating, notes: item.notes,
          }, item);
          const payload = sharedListItemPayload(shared, statuses as SharedStatus[], location, name, {
            ...(statusId !== initialStatus ? { statusId } : {}), typeIds, priceLevel, rating, notes,
          }, item);
          await saveSharedItemChanges(item, payload, original);
          if (location.apple_place_id) void resolveApplePlaces([location.apple_place_id]);
          if (removedImageIds.length > 0 && shared.show_photos) {
            try {
              photoCleanupPending = !await removeSharedPhotoRecords(itemId, removedImageIds);
              setRemovedImageIds([]);
            } catch {
              setSaveError('Your item is saved. The selected photos couldn’t be removed. Tap Save to retry.');
              onSuccess();
              return;
            }
          }
          if (images.length > 0 && shared.v2 && shared.show_photos) photos = await uploadSharedListPhotos(user.id, shared.id, itemId, images, photoProgress);
        } else {
          const payload = customListItemPayload(list, location, name, values);
          const { error } = await supabase.from('custom_list_items').update(payload).eq('id', itemId);
          if (error) throw error;
          // Warm Apple's details for the saved place so it shows on the map now.
          if (payload.apple_place_id) void resolveApplePlaces([payload.apple_place_id]);
          if (removedImageIds.length > 0) {
            await supabase.from('custom_list_item_images').delete().in('id', removedImageIds);
          }
          if (images.length > 0) photos = await uploadCustomListPhotos(user.id, itemId, images, photoProgress);
        }
      }

      // The item is saved; its details are saved separately and can't undo that.
      const warning = photoUploadWarning(photos);
      if (detailFields) {
        const hadRow = isEditing && itemValues !== undefined;
        const res = await saveItemValues(user.id, list.id, savedId, details, hadRow);
        if (!res.ok) {
          // Keep what was typed (here and on this device), say exactly what saved, and offer a retry of
          // the details alone. The list refreshes so the saved item shows.
          saveDetailsDraft(savedId, details);
          setDetailsRetry({ itemId: savedId, itemName: name.trim(), hadRow });
          toast.warning(`${name.trim()} is saved, but its details didn’t save yet.${warning ? ` ${warning}` : ''}`);
          onSuccess();
          return;
        }
        clearDetailsDraft(savedId);
      }
      if (photoCleanupPending) toast.warning('Saved. Removed photos are queued for storage cleanup.');
      if (warning) toast.warning(warning);
      else if (!photoCleanupPending) toast.success(isEditing ? 'Saved' : `Added to ${list.name}`);
      close();
      onSuccess();
    } catch (error) {
      if (error instanceof SharedItemConflict) { setSaveError(error.message); return; }
      // Nothing typed is lost: the editor stays open with everything in it.
      setSaveError(isEditing ? 'Couldn’t save your changes. Check your connection and try again.' : 'Couldn’t add it. Check your connection and try again.');
    } finally {
      setLoading(false);
      resetProgress();
    }
  };

  const nameLabel = (presetKey && NAME_LABELS[presetKey]) || 'Name';
  const showPrice = list.show_price;
  const showRating = list.show_rating;
  const filledDetails = shownFields.filter((f) => {
    const v = details[f.key];
    return v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);
  }).length;
  const linked = !unlinked && !!(picked?.applePlaceId || editItem?.apple_place_id);

  const pages = [
    { id: 'location', title: 'Location', content: (
      <LocationPage address={address} onAddress={setAddress} latitude={latitude} longitude={longitude} name={name}
        linked={linked} onUnlink={() => { setUnlinked(true); setPicked(null); }} />
    ) },
    { id: 'notes', title: 'Notes', content: <NotesPage value={notes} onChange={setNotes} /> },
    { id: 'photos', title: 'Photos', content: (
      <PhotosPage existing={existingImages} previews={imagePreviews} bucket={bucket} max={MAX_IMAGES_PER_ITEM} picker={photoPicker}
        onRemoveExisting={removeExistingImage} onRemoveNew={removeNewImage} />
    ) },
    { id: 'details', title: 'Details', content: <DetailsFields fields={shownFields} values={details} onChange={setDetail} errors={detailErrors} geoContext={{ preset: presetKey, name }} /> },
  ];

  const takeover = detailsRetry ? (
    <div className="space-y-4">
      <EditorAlert tone="warning">
        <p className="font-medium">{detailsRetry.itemName} is saved. Its details aren’t saved yet.</p>
        <p className="mt-1 text-muted-foreground">Everything you typed is still here. Try again now, or close and come back: it’s kept on this device until it saves.</p>
      </EditorAlert>
      <DetailsFields fields={shownFields} values={details} onChange={setDetail} errors={detailErrors} geoContext={{ preset: presetKey, name }} />
      <Button className="h-11 w-full" onClick={() => void retryDetails()} disabled={loading}>
        {loading && <Spinner className="mr-2 h-4 w-4 animate-spin" />}Try saving details again
      </Button>
      <Button variant="ghost" className="h-11 w-full" onClick={close} disabled={loading}>Close and keep for later</Button>
    </div>
  ) : undefined;

  return (
    <EditorShell
      open={open}
      onClose={close}
      title={isEditing ? `Edit ${list.name}` : `Add to ${list.name}`}
      saveLabel={isEditing ? 'Save' : 'Add'}
      onSave={() => void handleSubmit()}
      saving={loading}
      savingStatus={savingStatus}
      dirty={dirty && !detailsRetry}
      pages={pages}
      pageId={page}
      onPageChange={setPage}
      takeover={takeover}
      description={isEditing ? `Edit an item on ${list.name}` : `Add an item to ${list.name}`}
      banner={<>
        {restoredDraft && <EditorAlert tone="info">Restored details that didn’t save last time. Save to keep them.</EditorAlert>}
        {saveError && <EditorAlert action={{ label: 'Try again', onClick: () => void handleSubmit() }}>{saveError}</EditorAlert>}
      </>}
    >
      <EditorFields
        nameLabel={nameLabel} name={name} onName={(v) => { setName(v); if (nameError) setNameError(null); if (saveError) setSaveError(null); }}
        nameError={nameError} nameRef={nameRef} places={list.show_location ? places : null}
        location={list.show_location ? (address.trim() || undefined) : null}
        statuses={sortedStatuses} statusId={statusId} onStatus={setStatusId}
        types={types} typeIds={typeIds} onTypes={setTypeIds}
        price={showPrice ? (list.price_mode === 'manual'
          ? <NumberField id="editor-price" label="Price" value={priceManual} onChange={setPriceManual} placeholder="e.g. 12.50" />
          : <PriceSegments value={priceLevel} onChange={setPriceLevel} labels={PRICE_LABELS} />) : null}
        rating={showRating ? (list.rating_mode === 'manual'
          ? <NumberField id="editor-rating" label="Rating" value={ratingManual} onChange={setRatingManual} placeholder="e.g. 8.5" />
          : list.rating_mode === 'stars_5'
            ? <Stepper label="Rating" value={rating} onChange={setRating} min={1} max={5} start={4} format={(v) => `${v} ★`} field="Rating /5" />
            : <Stepper label="Rating" value={rating} onChange={setRating} min={0} max={10} start={7} format={(v) => `${v}/10`} field="Rating /10" />) : null}
        notes={list.show_notes ? notesSummary(notes) ?? '' : null}
        photos={list.show_photos ? photoSummary(totalPhotoCount) ?? '' : null}
        details={shownFields.length ? (filledDetails ? `${filledDetails} of ${shownFields.length} filled` : '') : null}
      />
    </EditorShell>
  );
}
