import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { hapticTap } from '@/lib/haptics';
import { EXPLORE_FILTERS, type ExploreFilterId } from '@/lib/exploreFilters';

/** Explore's preset chips: one horizontal row, All Places first, the selected one filled. */
export function FilterChips({ value, onChange }: { value: ExploreFilterId; onChange: (id: ExploreFilterId) => void }) {
  const rowRef = useRef<HTMLDivElement>(null);

  // Keep the selected chip in view (e.g. after a deep link to Concerts, at the far end).
  useEffect(() => {
    const el = rowRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    el?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [value]);

  return (
    <div
      ref={rowRef}
      role="tablist"
      aria-label="What to explore"
      className="rail gap-2 -mx-4 px-4 scroll-px-4 sm:mx-0 sm:px-0 sm:scroll-px-0"
    >
      {EXPLORE_FILTERS.map((f) => {
        const active = f.id === value;
        return (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => {
              if (!active) void hapticTap();
              onChange(f.id);
            }}
            className={cn(
              'active-press flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-sm font-medium transition-[background-color,color,border-color,transform] duration-150 ease-out',
              active ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-foreground/80 active:bg-muted/60',
            )}
          >
            <span aria-hidden>{f.icon}</span>
            {f.label}
          </button>
        );
      })}
    </div>
  );
}
