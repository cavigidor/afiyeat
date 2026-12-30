import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { usePhotoPicker } from '@/hooks/usePhotoPicker';
import { usePlaceAutocomplete } from '@/hooks/usePlaceAutocomplete';
import { useAuth } from '@/contexts/AuthContext';
import { MAX_IMAGES_PER_RESTAURANT } from '@/lib/imageValidation';
import { photoUploadWarning, saveRestaurant } from '@/lib/listItemSave';
import { blockedByContentFilter } from '@/lib/contentFilter';
import { errorMessage } from '@/lib/utils';
import type { PickedPlace } from '@/lib/appleMaps';
import { EditorAlert, EditorShell, PriceSegments, Stepper, useSaveProgress } from '@/components/editor/CompactEditor';
import { LocationPage, NotesPage, PhotosPage } from '@/components/editor/EditorParts';
import { EditorFields } from '@/components/editor/EditorFields';
import { PRICE_LABELS, notesSummary, photoSummary, snapshot } from '@/components/editor/editorPages';

interface AddRestaurantDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  folders: { id: string; name: string; color: string; icon?: string | null }[];
  onSuccess: () => void;
  onCreateType?: () => void;
  /** Status to start with - the tab the user is looking at. */
  defaultStatus?: 'to_go' | 'went_to';
  /** Types to start with - the type filter the user has selected. */
  defaultFolderIds?: string[];
}

const EMPTY_PICK: PickedPlace & { category: string | null } = { applePlaceId: null, appleAddress: null, category: null };
const STATUSES = [{ id: 'to_go', name: 'To Go' }, { id: 'went_to', name: 'Been There' }];

/**
 * Add a place to My Restaurants (CP15.1 compact editor): name doubles as Apple Maps search, then
 * location, To Go / Been There, types, price and rating side by side, notes and photos as subpages.
 * Saving goes through saveRestaurant, like every other way of adding a restaurant.
 */
export function AddRestaurantDialog({ open, onOpenChange, folders, onSuccess, onCreateType, defaultStatus = 'to_go', defaultFolderIds }: AddRestaurantDialogProps) {
  const { user } = useAuth();
  const [saving, setSaving] = useState(false);
  const { photoProgress, savingStatus, resetProgress } = useSaveProgress(); // CP20: real photo progress
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [address, setAddress] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [picked, setPicked] = useState(EMPTY_PICK);
  const [status, setStatus] = useState<'to_go' | 'went_to'>(defaultStatus);
  const [folderIds, setFolderIds] = useState<string[]>([]);
  const [priceLevel, setPriceLevel] = useState<number | null>(null);
  const [rating, setRating] = useState<number | null>(null);
  const [notes, setNotes] = useState('');
  const [images, setImages] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [initial, setInitial] = useState('');

  const places = usePlaceAutocomplete({
    enabled: open,
    onSelect: (place) => {
      setName(place.name);
      setNameError(null);
      setAddress(place.address);
      setLatitude(place.latitude);
      setLongitude(place.longitude);
      setPicked({ applePlaceId: place.applePlaceId, appleAddress: place.address, category: place.category });
    },
  });

  const state = () => ({ name, address, latitude, longitude, status, folderIds, priceLevel, rating, notes, images: images.length });

  // Start from what the user is looking at: adding from Been There makes a Been There place, and a
  // selected type filter is pre-ticked. A fresh form every time it opens.
  useEffect(() => {
    if (!open) return;
    const folderStart = defaultFolderIds ?? [];
    setName(''); setNameError(null); setProblem(null); setAddress(''); setLatitude(null); setLongitude(null);
    setPicked(EMPTY_PICK); setStatus(defaultStatus); setFolderIds(folderStart); setPriceLevel(null); setRating(null);
    setNotes(''); setImages([]); setPreviews([]);
    places.resetSearch();
    setInitial(snapshot({ name: '', address: '', latitude: null, longitude: null, status: defaultStatus, folderIds: folderStart, priceLevel: null, rating: null, notes: '', images: 0 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const photoPicker = usePhotoPicker({
    max: MAX_IMAGES_PER_RESTAURANT,
    count: images.length,
    onReady: (compressed) => {
      setImages((prev) => [...prev, ...compressed]);
      compressed.forEach((file) => {
        const reader = new FileReader();
        reader.onload = (e) => setPreviews((prev) => [...prev, e.target?.result as string]);
        reader.readAsDataURL(file);
      });
    },
  });
  const removeImage = (i: number) => {
    setImages((prev) => prev.filter((_, x) => x !== i));
    setPreviews((prev) => prev.filter((_, x) => x !== i));
  };

  const save = async () => {
    if (!user || saving) return;
    if (!name.trim()) { setNameError('Restaurant name is required'); return; }
    if (blockedByContentFilter(name, notes)) return;
    setSaving(true);
    resetProgress();
    setProblem(null);
    try {
      const result = await saveRestaurant(user.id, { name, address, latitude, longitude, picked }, {
        status,
        folderIds,
        // Ratings are for places you've been to.
        rating: status === 'went_to' ? rating : null,
        priceLevel,
        notes,
        category: picked.category,
        photos: images,
      }, photoProgress);
      if (result.status === 'duplicate') { setProblem("You've already added this place to your list."); return; }
      if (result.status === 'error') throw result.error;
      const warning = photoUploadWarning(result.photos);
      if (warning) toast.warning(warning); else toast.success('Restaurant added');
      onOpenChange(false);
      onSuccess();
    } catch (error) {
      setProblem(`Couldn’t add it: ${errorMessage(error, 'something went wrong')}. Try again.`);
    } finally {
      setSaving(false);
      resetProgress();
    }
  };

  const dirty = open && !!initial && snapshot(state()) !== initial;

  return (
    <EditorShell
      open={open}
      onClose={() => onOpenChange(false)}
      title="Add place"
      saveLabel="Add"
      saveAriaLabel="Add place"
      onSave={() => void save()}
      saving={saving}
      savingStatus={savingStatus}
      dirty={dirty}
      description="Add a place to My Restaurants"
      testId="add-restaurant-editor"
      banner={problem ? <EditorAlert action={{ label: 'Try again', onClick: () => void save() }}>{problem}</EditorAlert> : null}
      pages={[
        { id: 'location', title: 'Location', content: (
          <LocationPage address={address} onAddress={setAddress} latitude={latitude} longitude={longitude} name={name}
            linked={!!picked.applePlaceId} onUnlink={() => setPicked(EMPTY_PICK)} />
        ) },
        { id: 'notes', title: 'Notes', content: <NotesPage value={notes} onChange={setNotes} placeholder="What to order, who recommended it…" /> },
        { id: 'photos', title: 'Photos', content: (
          <PhotosPage existing={[]} previews={previews} bucket="restaurant-images" max={MAX_IMAGES_PER_RESTAURANT} picker={photoPicker}
            onRemoveExisting={() => {}} onRemoveNew={removeImage} />
        ) },
      ]}
    >
      <EditorFields
        nameLabel="Restaurant"
        name={name}
        onName={(v) => { setName(v); setNameError(null); setProblem(null); }}
        nameError={nameError}
        places={places}
        location={address.trim() || undefined}
        statuses={STATUSES}
        statusId={status}
        onStatus={(v) => setStatus(v as 'to_go' | 'went_to')}
        types={folders}
        typeIds={folderIds}
        onTypes={setFolderIds}
        price={<PriceSegments value={priceLevel} onChange={setPriceLevel} labels={PRICE_LABELS} />}
        rating={status === 'went_to' ? <Stepper label="Rating" value={rating} onChange={setRating} min={0} max={10} start={7} format={(v) => `${v}/10`} field="Rating /10" /> : null}
        notes={notesSummary(notes) ?? ''}
        photos={photoSummary(images.length) ?? ''}
        details={null}
        extraRows={onCreateType ? (
          <button type="button" onClick={() => { onOpenChange(false); onCreateType(); }} className="flex min-h-[48px] w-full items-center text-left text-sm font-medium text-primary">
            + Create a type
          </button>
        ) : undefined}
      />
    </EditorShell>
  );
}
