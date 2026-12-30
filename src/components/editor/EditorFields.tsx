import type { ReactNode, Ref } from 'react';
import { FileText, Images, ListPlus, MapPin } from 'lucide-react';
import type { usePlaceAutocomplete } from '@/hooks/usePlaceAutocomplete';
import { ChipPicker, EditorSection, FieldLabel, Segmented, SummaryGroup, SummaryRow } from './CompactEditor';
import { NameSearchField } from './EditorParts';
import { useEditorPages } from './editorPages';

/**
 * The main screen of every list editor, in the same order everywhere: name/search, location, status,
 * categories, price and rating side by side, then notes / photos / details as rows that open subpages.
 * A section passed as null isn't shown (the list doesn't use it).
 */
export function EditorFields({ nameLabel, name, onName, nameError, nameRef, places, location, statuses, statusId, onStatus, types, typeIds, onTypes, price, rating, notes, photos, details, extraRows }: {
  nameLabel: string;
  name: string;
  onName: (v: string) => void;
  nameError: string | null;
  nameRef?: Ref<HTMLInputElement>;
  places: ReturnType<typeof usePlaceAutocomplete> | null;
  /** Address summary; null when the list has no location. */
  location: string | undefined | null;
  statuses: { id: string; name: string }[];
  statusId: string | null;
  onStatus: (id: string) => void;
  types: { id: string; name: string; icon?: string | null }[];
  typeIds: string[];
  onTypes: (ids: string[]) => void;
  price: ReactNode | null;
  rating: ReactNode | null;
  notes: string | null;
  photos: string | null;
  details: string | null;
  extraRows?: ReactNode;
}) {
  return (
    <>
      <NameSearchField id="editor-name" label={nameLabel} value={name} onChange={onName} places={places} error={nameError} inputRef={nameRef} />
      <EditorPagesRows location={location} notes={notes} photos={photos} details={details} extraRows={extraRows}>
        {statuses.length > 1 && (
          <EditorSection field="Status">
            <FieldLabel id="editor-status-label">Status</FieldLabel>
            <Segmented label="Status" options={statuses.map((s) => ({ value: s.id, label: s.name }))} value={statusId} onChange={onStatus} />
          </EditorSection>
        )}
        {types.length > 0 && (
          <EditorSection field="Types">
            <FieldLabel>Categories</FieldLabel>
            <ChipPicker label="Categories" options={types} value={typeIds} onChange={onTypes} />
          </EditorSection>
        )}
        {(price || rating) && (
          // Side by side where both fit at full touch size (price needs 4 × 44 pt, the rating stepper about
          // 8.5 rem); otherwise - narrow phones, larger text - they wrap onto two rows.
          <EditorSection className="flex flex-wrap gap-3">
            {price && <div className="min-w-0 flex-[1_1_188px]"><FieldLabel>Price</FieldLabel>{price}</div>}
            {rating && <div className="min-w-0 flex-[1_1_8.5rem]"><FieldLabel>Rating</FieldLabel>{rating}</div>}
          </EditorSection>
        )}
      </EditorPagesRows>
    </>
  );
}

function EditorPagesRows({ location, notes, photos, details, extraRows, children }: {
  location: string | undefined | null; notes: string | null; photos: string | null; details: string | null; extraRows?: ReactNode; children: ReactNode;
}) {
  const pages = useEditorPages();
  const rows = notes !== null || photos !== null || details !== null || !!extraRows;
  return (
    <>
      {location !== null && (
        <SummaryGroup>
          <SummaryRow icon={<MapPin className="h-4 w-4" />} label="Location" summary={location} empty="Add address" onClick={() => pages.open('location')} testId="row-location" field="Address" />
        </SummaryGroup>
      )}
      {children}
      {rows && (
        <SummaryGroup>
          {notes !== null && <SummaryRow icon={<FileText className="h-4 w-4" />} label="Notes" summary={notes || undefined} empty="Add notes" onClick={() => pages.open('notes')} testId="row-notes" field="Notes" />}
          {photos !== null && <SummaryRow icon={<Images className="h-4 w-4" />} label="Photos" summary={photos || undefined} empty="Add photos" onClick={() => pages.open('photos')} testId="row-photos" field="Photos" />}
          {details !== null && <SummaryRow icon={<ListPlus className="h-4 w-4" />} label="Details" summary={details || undefined} empty="Add details" onClick={() => pages.open('details')} testId="row-details" field="Details" />}
          {extraRows}
        </SummaryGroup>
      )}
    </>
  );
}
