import { SlidingIndicator } from '@/components/motion/SlidingIndicator';
import { Button } from '@/components/ui/button';
import { LayoutGrid, List as ListIcon } from 'lucide-react';
import type { ViewMode } from '@/hooks/useViewMode';

interface ListViewToggleProps {
  value: ViewMode;
  onChange: (mode: ViewMode) => void;
}

export function ListViewToggle({ value, onChange }: ListViewToggleProps) {
  return (
    <div className="inline-flex items-center rounded-lg bg-muted shrink-0" role="group" aria-label="View" data-motion-segments="">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={value === 'grid' ? 'bg-card text-primary shadow-[0_0_0_1px_hsl(var(--primary)/0.35)] hover:bg-card hover:text-primary' : 'text-muted-foreground'}
        aria-label="Grid view"
        aria-pressed={value === 'grid'}
        onClick={() => onChange('grid')}
      >
        <LayoutGrid className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={value === 'list' ? 'bg-card text-primary shadow-[0_0_0_1px_hsl(var(--primary)/0.35)] hover:bg-card hover:text-primary' : 'text-muted-foreground'}
        aria-label="List view"
        aria-pressed={value === 'list'}
        onClick={() => onChange('list')}
      >
        <ListIcon className="h-4 w-4" />
      </Button>
      <SlidingIndicator />
    </div>
  );
}
