import { useId } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CUISINE_MAX, CUISINE_SUGGESTIONS } from '@/lib/restaurantDetails';

/**
 * Optional Cuisine for a My Restaurants place (CP9). Free text with suggestions; only the owner sees it.
 * One country's cuisine ("Thai") counts toward Around the World; "Asian" or "Fusion" can't.
 */
export function CuisineField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>
        Cuisine <span className="font-normal text-muted-foreground">(optional)</span>
      </Label>
      <Input
        id={id}
        list={`${id}-suggestions`}
        value={value}
        maxLength={CUISINE_MAX}
        placeholder="e.g. Thai, Italian, Mexican"
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
      />
      <datalist id={`${id}-suggestions`}>
        {CUISINE_SUGGESTIONS.map((c) => <option key={c} value={c} />)}
      </datalist>
      <p className="text-xs text-muted-foreground">Only you see this. A country’s cuisine counts toward Around the World.</p>
    </div>
  );
}
