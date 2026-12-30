// CP15.1: subpages and fields used by every compact editor.
import { Camera, ImagePlus, MapPin, Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import { StorageImage } from '@/components/shared/StorageImage';
import { PhotoCapNote } from '@/components/shared/PhotoCapNote';
import { GetDirectionsButton } from '@/components/shared/GetDirectionsButton';
import { PlaceResultsDropdown } from '@/components/shared/PlaceResultsDropdown';
import { isNative } from '@/lib/native';
import type { usePhotoPicker } from '@/hooks/usePhotoPicker';
import type { usePlaceAutocomplete } from '@/hooks/usePlaceAutocomplete';
import type { ImageBucket } from '@/lib/storage';
import { FieldLabel } from './CompactEditor';
import { cn } from '@/lib/utils';

type Places = ReturnType<typeof usePlaceAutocomplete>;
type Picker = ReturnType<typeof usePhotoPicker>;

/**
 * The first field: the name, which also searches Apple Maps when the list has locations. Picking a
 * result fills the name and the place; typing without picking keeps a plain name.
 */
export function NameSearchField({ id, label, value, onChange, places, error, placeholder, inputRef }: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** Present when the name also searches places. */
  places?: Places | null;
  error?: string | null;
  placeholder?: string;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  return (
    <div className="relative mb-3" data-field="Name">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="relative" data-field={places ? 'Search' : undefined}>
        {places && <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />}
        <Input
          id={id}
          ref={inputRef}
          value={value}
          maxLength={120}
          autoComplete="off"
          enterKeyHint={places ? 'search' : 'done'}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          placeholder={placeholder ?? (places ? 'Search Apple Maps or type a name' : 'Name')}
          onChange={(e) => { onChange(e.target.value); if (places) { places.setSearchQuery(e.target.value); places.setShowResults(true); } }}
          onFocus={() => places && places.searchResults.length > 0 && places.setShowResults(true)}
          className={cn('h-11 text-base', places && 'pl-9 pr-9', error && 'border-destructive')}
        />
        {places?.searching && <Spinner className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
      </div>
      {error && <p id={`${id}-error`} className="mt-1 text-sm text-destructive">{error}</p>}
      {places?.dropdownVisible && (
        <>
          <PlaceResultsDropdown
            results={places.searchResults}
            searching={places.searching}
            noResults={places.noResults}
            onSelect={places.selectPlace}
            onClose={() => places.setShowResults(false)}
            className="absolute z-50 mt-1 max-h-[240px] w-full overflow-y-auto overscroll-contain rounded-md border bg-popover shadow-lg"
          />
        </>
      )}
      {places && places.searchResults.length > 0 && places.dropdownVisible && (
        <span className="sr-only" data-testid="apple-maps-attribution">Results from Apple Maps</span>
      )}
    </div>
  );
}

/** Location subpage: address, directions, and forgetting the Apple place. */
export function LocationPage({ address, onAddress, latitude, longitude, name, linked, onUnlink }: {
  address: string;
  onAddress: (v: string) => void;
  latitude: number | null;
  longitude: number | null;
  name: string;
  /** The item is tied to an Apple Maps place. */
  linked: boolean;
  onUnlink: () => void;
}) {
  return (
    <div className="space-y-4">
      <div>
        <FieldLabel htmlFor="editor-address" trailing={<GetDirectionsButton latitude={latitude} longitude={longitude} address={address} name={name} size="sm" />}>Address</FieldLabel>
        <Input id="editor-address" className="h-11 text-base" placeholder="123 Main St, City" value={address} onChange={(e) => onAddress(e.target.value)} />
      </div>
      {linked && (
        <div className="flex items-start gap-2 rounded-xl bg-muted px-3 py-2.5 text-sm">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div className="flex-1">
            <p>Pinned to an Apple Maps place.</p>
            <button type="button" onClick={onUnlink} className="mt-1 h-8 font-semibold text-primary">Use only the address above</button>
          </div>
        </div>
      )}
      <p className="text-xs text-muted-foreground">To pick a different place, search from the name field.</p>
    </div>
  );
}

/** Notes subpage: plenty of room for long notes. */
export function NotesPage({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div>
      <FieldLabel htmlFor="editor-notes">Notes</FieldLabel>
      <Textarea id="editor-notes" autoFocus value={value} onChange={(e) => onChange(e.target.value)} maxLength={4000}
        placeholder={placeholder ?? 'Any thoughts, links, reminders…'} className="min-h-[40dvh] resize-none text-base" />
      <p className="mt-1 text-right text-xs text-muted-foreground">{value.length}/4000</p>
    </div>
  );
}

/** Photos subpage: kept photos, new ones, add / take. Over the limit, older photos stay; only adding stops. */
export function PhotosPage({ existing, previews, bucket, max, picker, onRemoveExisting, onRemoveNew, failed }: {
  existing: { id: string; image_url: string }[];
  previews: string[];
  bucket: ImageBucket;
  max: number;
  picker: Picker;
  onRemoveExisting: (id: string) => void;
  onRemoveNew: (index: number) => void;
  /** Photos that didn't upload last time, to say so here. */
  failed?: number;
}) {
  const total = existing.length + previews.length;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{total} of {max} photos</p>
      <PhotoCapNote count={total} max={max} />
      {!!failed && <p role="alert" className="rounded-xl bg-[hsl(var(--warning-surface))] px-3 py-2 text-sm">{failed} photo{failed === 1 ? '' : 's'} didn’t upload. Add {failed === 1 ? 'it' : 'them'} again to retry.</p>}
      <div className="grid grid-cols-3 gap-2.5">
        {existing.map((img) => (
          <div key={img.id} className="relative aspect-square">
            <StorageImage value={img.image_url} bucket={bucket} alt="" compact className="rounded-lg" />
            <button type="button" onClick={() => onRemoveExisting(img.id)} aria-label="Remove photo"
              className="absolute -right-1.5 -top-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-destructive text-destructive-foreground shadow">
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
        {previews.map((src, i) => (
          <div key={i} className="relative aspect-square">
            <img src={src} alt="New photo" className="h-full w-full rounded-lg object-cover" />
            <button type="button" onClick={() => onRemoveNew(i)} aria-label="Remove new photo"
              className="absolute -right-1.5 -top-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-destructive text-destructive-foreground shadow">
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
        {total < max && (
          <button type="button" onClick={() => void picker.openPicker()} disabled={picker.preparing} aria-busy={picker.preparing} aria-label="Add photos"
            className="flex aspect-square items-center justify-center rounded-lg border-2 border-dashed transition-colors hover:border-primary disabled:opacity-60">
            {picker.preparing ? <Spinner className="h-5 w-5 animate-spin text-muted-foreground" /> : <ImagePlus className="h-6 w-6 text-muted-foreground" />}
          </button>
        )}
        {isNative() && total < max && (
          <button type="button" onClick={() => void picker.takePhoto()} disabled={picker.preparing} aria-label="Take photo"
            className="flex aspect-square items-center justify-center rounded-lg border-2 border-dashed transition-colors hover:border-primary">
            <Camera className="h-6 w-6 text-muted-foreground" />
          </button>
        )}
        <input ref={picker.inputRef} type="file" accept="image/*" multiple onChange={picker.onInputChange} className="hidden" />
      </div>
    </div>
  );
}

/** A plain number field (manual price or rating). */
export function NumberField({ id, value, onChange, placeholder, label }: { id: string; value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return <Input id={id} aria-label={label} data-field={`${label} typed`} type="number" inputMode="decimal" step="any" className="h-11 text-base" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />;
}
