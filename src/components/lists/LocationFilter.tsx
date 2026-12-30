import { useId, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function LocationFilter({ value, onChange, count, usesApple }: {
  value: string;
  onChange: (value: string) => void;
  count: number | null;
  usesApple?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const inputId = useId();
  const expanded = open || !!value;
  return (
    <div>
      <Button variant={value ? 'secondary' : 'outline'} size="sm" className="min-h-11 gap-2 rounded-xl"
        aria-expanded={expanded} aria-controls={expanded ? inputId : undefined}
        onClick={() => { if (value) onChange(''); setOpen(!expanded); }}>
        <MapPin className="h-4 w-4" aria-hidden /> Location
        {!!value && <X className="h-4 w-4" aria-hidden />}
      </Button>
      {expanded && <div id={inputId} className="mt-2 space-y-1">
        <div className="flex gap-2">
          <Input autoFocus={!value} aria-label="Filter by location" placeholder="Neighborhood, city, country or address"
            value={value} onChange={(event) => onChange(event.target.value)} className="h-11 min-w-0" />
          {!!value && <Button variant="ghost" size="icon" aria-label="Clear location filter" onClick={() => onChange('')}>
            <X className="h-4 w-4" />
          </Button>}
        </div>
        {!!value.trim() && count !== null && <p className="type-meta" role="status">
          {count} {count === 1 ? 'match' : 'matches'} across statuses{usesApple ? ' · Includes Apple Maps results' : ''}
        </p>}
      </div>}
    </div>
  );
}
