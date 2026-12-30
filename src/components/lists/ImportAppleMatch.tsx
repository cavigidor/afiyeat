import { useEffect } from 'react';
import { Input } from '@/components/ui/input';
import { PlaceResultsDropdown } from '@/components/shared/PlaceResultsDropdown';
import { usePlaceAutocomplete } from '@/hooks/usePlaceAutocomplete';
import type { PickedPlace } from '@/lib/appleMaps';

/**
 * CP27: match one imported Google place to Apple Maps by hand. The person searches (the row's name to start)
 * and picks the place themselves - nothing is matched automatically, and only the picked place's Apple Place
 * ID is kept (by the usual save rules). Only the words in this field are searched, never the import.
 */
export function ImportAppleMatch({ name, onPick, onCancel }: {
  name: string;
  onPick: (picked: PickedPlace & { name: string }) => void;
  onCancel: () => void;
}) {
  const places = usePlaceAutocomplete({
    kind: 'any',
    onSelect: (place) => onPick({ applePlaceId: place.applePlaceId, appleAddress: place.address, name: place.name }),
  });
  const { setSearchQuery } = places;
  useEffect(() => { setSearchQuery(name); }, [name, setSearchQuery]);

  return (
    <div className="mt-1.5 space-y-1 pl-7" data-testid="import-apple-match">
      <div className="flex items-center gap-2">
        <Input value={places.searchQuery} onChange={(e) => places.setSearchQuery(e.target.value)} autoFocus
          aria-label={`Find ${name} on Apple Maps`} placeholder="Name and city" className="h-11 min-w-0 flex-1 rounded-lg text-sm" />
        <button type="button" className="-my-2 shrink-0 px-1 py-3 text-sm font-medium text-primary" onClick={onCancel}>Cancel</button>
      </div>
      {places.searchFailed && <p className="mt-1 type-caption">Couldn’t search Apple Maps just now. <button type="button" className="font-medium text-primary" onClick={places.retrySearch}>Try again</button></p>}
      {places.dropdownVisible && (
        <PlaceResultsDropdown results={places.searchResults} searching={places.searching} noResults={places.noResults}
          onSelect={places.selectPlace} onClose={() => places.setShowResults(false)} />
      )}
    </div>
  );
}
