import { PlaceMap } from '@/components/maps/PlaceMap';

interface CompactPlaceMapProps {
  id: string;
  name: string;
  latitude: number | null | undefined;
  longitude: number | null | undefined;
  address?: string | null;
  className?: string;
}

/**
 * A small Apple map of one place, shown when a place is opened (CP10, Apple
 * Maps gate D). Apple-derived details (address, pin) are displayed next to
 * Apple's own map, with Apple's attribution, rather than on list cards.
 * Renders nothing without a pin.
 */
export function CompactPlaceMap({ id, name, latitude, longitude, address, className }: CompactPlaceMapProps) {
  if (latitude == null || longitude == null) return null;
  return (
    <div
      className={className ?? 'mt-3 h-36 w-full overflow-hidden rounded-2xl border'}
      data-testid="compact-place-map"
      role="img"
      aria-label={`Map showing ${name}`}
    >
      <PlaceMap
        points={[{ id, name, latitude, longitude, address, directions: false }]}
        showCallouts={false}
        className="h-full w-full"
      />
    </div>
  );
}
