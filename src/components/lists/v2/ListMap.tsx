import { useMemo } from 'react';
import { useMapCenter } from '@/hooks/useMapCenter';
import { PlaceMap, type MapPoint } from '@/components/maps/PlaceMap';
import type { CustomListItem } from '@/components/lists/AddCustomListItemDialog';
import type { ManagedListType } from '@/hooks/useListTypeManagement';

interface CustomListMapComponentProps {
  items: CustomListItem[];
  types: ManagedListType[];
  focusedItemId: string | null;
  onFocusItem: (id: string | null) => void;
  flyToRef: React.MutableRefObject<((lat: number, lng: number, itemId: string) => void) | null>;
  flyToMeRef: React.MutableRefObject<(() => void) | null>;
  onLocationDenied: () => void;
}

// Pins are coloured and emoji-tagged by the item's first assigned type, so a
// list with several types is easy to scan. An item can carry more than one
// type, but a pin shows one: the first (by sort_order) wins.
export function ListMap({ items, types, focusedItemId, onFocusItem, flyToRef, flyToMeRef, onLocationDenied }: CustomListMapComponentProps) {
  const { center } = useMapCenter(items);
  const points = useMemo<MapPoint[]>(
    () =>
      items.map((item) => {
        const firstType = types.find((t) => (item.type_ids || []).includes(t.id));
        return {
          id: item.id,
          name: item.name,
          address: item.address,
          latitude: item.latitude,
          longitude: item.longitude,
          color: firstType?.color,
          icon: firstType?.icon,
        };
      }),
    [items, types],
  );
  return (
    <PlaceMap
      points={points}
      center={center}
      focusedId={focusedItemId}
      onSelect={onFocusItem}
      flyToRef={flyToRef}
      flyToMeRef={flyToMeRef}
      onLocationDenied={onLocationDenied}
    />
  );
}
