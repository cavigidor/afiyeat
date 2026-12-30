import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@/lib/screenQuery';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { visitedAtForEdit } from '@/lib/visitDate';
import { blockedByContentFilter } from '@/lib/contentFilter';
import { placeColumnsForEdit, type AppleFilled } from '@/lib/appleMaps';
import { errorMessage } from '@/lib/utils';
import { CUISINE_QUERY, fetchRestaurantCuisine, saveRestaurantCuisine } from '@/lib/restaurantDetails';
import { EditorAlert, EditorShell, PriceSegments, Stepper, SummaryRow } from '@/components/editor/CompactEditor';
import { LocationPage, NotesPage } from '@/components/editor/EditorParts';
import { EditorFields } from '@/components/editor/EditorFields';
import { PRICE_LABELS, notesSummary, photoSummary, snapshot, useEditorPages } from '@/components/editor/editorPages';
import { ImageUploadSection } from './ImageUploadSection';
import { CuisineField } from './CuisineField';
import { ChevronDown } from 'lucide-react';

interface Restaurant {
  id: string;
  name: string;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  rating?: number | null;
  price_level?: number | null;
  status: string;
  notes?: string | null;
  folder_ids?: string[] | null;
  images?: { image_url: string; id: string }[];
  apple_place_id?: string | null;
  appleFilled?: AppleFilled;
}

interface EditRestaurantDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  restaurant: Restaurant | null;
  folders: { id: string; name: string; color: string; icon?: string | null }[];
  onSuccess: () => void;
}

const STATUSES = [{ id: 'to_go', name: 'To Go' }, { id: 'went_to', name: 'Been There' }];

/**
 * Edit a My Restaurants place (CP15.1 compact editor). Photos are added and removed right away in their
 * subpage, as before. A rating is kept when a place goes back to To Go (it's only hidden), and the visit
 * date is kept unless the place newly becomes Been There.
 */
export function EditRestaurantDialog({ open, onOpenChange, restaurant, folders, onSuccess }: EditRestaurantDialogProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [status, setStatus] = useState<'to_go' | 'went_to'>('to_go');
  const [folderIds, setFolderIds] = useState<string[]>([]);
  const [priceLevel, setPriceLevel] = useState<number | null>(null);
  const [rating, setRating] = useState<number | null>(null);
  const [notes, setNotes] = useState('');
  const [photoCount, setPhotoCount] = useState(0);
  const [initial, setInitial] = useState('');

  // Cuisine (CP9): owner-only, separate from the restaurant row; absent where its table doesn't exist.
  const cuisineQuery = useQuery({
    queryKey: [CUISINE_QUERY, restaurant?.id],
    queryFn: () => fetchRestaurantCuisine(restaurant!.id),
    enabled: open && !!restaurant,
  });
  const cuisineOk = !!cuisineQuery.data?.available;
  const savedCuisine = cuisineQuery.data?.available ? cuisineQuery.data.cuisine : '';
  const [cuisine, setCuisine] = useState('');
  useEffect(() => { if (open) setCuisine(savedCuisine); }, [open, savedCuisine]);

  useEffect(() => {
    if (!open || !restaurant) return;
    const init = {
      name: restaurant.name,
      address: restaurant.address || '',
      status: (restaurant.status === 'went_to' ? 'went_to' : 'to_go') as 'to_go' | 'went_to',
      folderIds: restaurant.folder_ids || [],
      priceLevel: restaurant.price_level ?? null,
      rating: restaurant.rating ?? null,
      notes: restaurant.notes || '',
    };
    setName(init.name); setAddress(init.address); setStatus(init.status); setFolderIds(init.folderIds);
    setPriceLevel(init.priceLevel); setRating(init.rating); setNotes(init.notes);
    setPhotoCount(restaurant.images?.length ?? 0);
    setProblem(null); setNameError(null);
    setInitial(snapshot(init));
  }, [restaurant, open]);

  const save = async () => {
    if (!user || !restaurant || saving) return;
    if (!name.trim()) { setNameError('Restaurant name is required'); return; }
    if (blockedByContentFilter(name, notes)) return;
    setSaving(true);
    setProblem(null);
    try {
      const { error } = await supabase
        .from('restaurants')
        .update({
          name: name.trim(),
          // Apple's details shown in the form aren't written back unless the user changed them.
          ...placeColumnsForEdit(restaurant, { address, latitude: restaurant.latitude, longitude: restaurant.longitude }),
          notes: notes.trim() || null,
          status,
          folder_ids: folderIds,
          // Only written for Been There: going back to To Go hides the rating, it doesn't erase it.
          ...(status === 'went_to' ? { rating } : {}),
          price_level: priceLevel,
          // Keeps the original visit date unless the place just became Been There.
          ...visitedAtForEdit(restaurant.status, status),
        })
        .eq('id', restaurant.id);
      if (error) throw error;

      // Only touched when it changed, and only where it exists. The restaurant is saved either way.
      let cuisineFailed = false;
      if (cuisineOk && cuisine.trim() !== savedCuisine.trim()) {
        cuisineFailed = !(await saveRestaurantCuisine(user.id, restaurant.id, cuisine));
        void queryClient.invalidateQueries({ queryKey: [CUISINE_QUERY] });
      }
      if (cuisineFailed) toast.warning("Restaurant updated, but the cuisine couldn't be saved. Try again.");
      else toast.success('Saved');
      onOpenChange(false);
      onSuccess();
    } catch (error) {
      setProblem(`Couldn’t save your changes: ${errorMessage(error, 'something went wrong')}. Try again.`);
    } finally {
      setSaving(false);
    }
  };

  const dirty = open && !!initial && (snapshot({ name, address, status, folderIds, priceLevel, rating, notes }) !== initial || cuisine.trim() !== savedCuisine.trim());

  return (
    <EditorShell
      open={open && !!restaurant}
      onClose={() => onOpenChange(false)}
      title="Edit place"
      onSave={() => void save()}
      saving={saving}
      dirty={dirty}
      description={restaurant ? `Edit ${restaurant.name}` : undefined}
      testId="edit-restaurant-editor"
      banner={problem ? <EditorAlert action={{ label: 'Try again', onClick: () => void save() }}>{problem}</EditorAlert> : null}
      pages={[
        { id: 'location', title: 'Location', content: (
          <LocationPage address={address} onAddress={setAddress} latitude={restaurant?.latitude ?? null} longitude={restaurant?.longitude ?? null}
            name={name} linked={false} onUnlink={() => {}} />
        ) },
        { id: 'notes', title: 'Notes', content: <NotesPage value={notes} onChange={setNotes} placeholder="What to order, who recommended it…" /> },
        { id: 'photos', title: 'Photos', content: restaurant ? (
          <>
            <p className="mb-3 text-sm text-muted-foreground">Photos are saved as soon as you add or remove them.</p>
            <ImageUploadSection restaurantId={restaurant.id} existingImages={restaurant.images || []}
              onImagesChange={() => { onSuccess(); }} onCount={setPhotoCount} />
          </>
        ) : null },
        { id: 'cuisine', title: 'Cuisine', content: <CuisineField value={cuisine} onChange={setCuisine} restaurantName={name} /> },
      ]}
    >
      <EditorFields
        nameLabel="Restaurant"
        name={name}
        onName={(v) => { setName(v); setNameError(null); setProblem(null); }}
        nameError={nameError}
        places={null}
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
        photos={photoSummary(photoCount) ?? ''}
        details={null}
        extraRows={cuisineOk ? <CuisineRow value={cuisine} /> : undefined}
      />
    </EditorShell>
  );
}

function CuisineRow({ value }: { value: string }) {
  const pages = useEditorPages();
  return <SummaryRow icon={<ChevronDown className="h-4 w-4 -rotate-90" />} label="Cuisine" summary={value.trim() || undefined} empty="Add cuisine" onClick={() => pages.open('cuisine')} testId="row-cuisine" />;
}
