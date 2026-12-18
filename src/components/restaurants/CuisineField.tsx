import { useId } from 'react';
import { Label } from '@/components/ui/label';
import { GeoSelect } from '@/components/geo/GeoSelect';
import { CUISINE_MAX } from '@/lib/restaurantDetails';

/**
 * Optional Cuisine for a My Restaurants place (CP9), chosen with the geographic selector (CP26): a country,
 * a region (Sichuan, Tuscany) or a multi-country region (Middle East). Only the owner sees it. A suggestion
 * from the restaurant's name is offered, never applied by itself; its address is never used.
 */
export function CuisineField({ value, onChange, restaurantName }: { value: string; onChange: (v: string) => void; restaurantName?: string }) {
  const id = useId();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>
        Cuisine <span className="font-normal text-muted-foreground">(optional)</span>
      </Label>
      <GeoSelect
        id={id}
        label="Cuisine"
        field="cuisine"
        value={value}
        onChange={onChange}
        maxLength={CUISINE_MAX}
        suggestFor={restaurantName !== undefined ? { preset: 'restaurants', name: restaurantName, values: { c_cuisine: value } } : null}
        help="Only you see this. A country’s cuisine counts toward Around the World."
      />
    </div>
  );
}
