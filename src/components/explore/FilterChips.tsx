import { useSelectionMotion } from '@/lib/motion/selection';
import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { hapticTap } from '@/lib/haptics';
import { EXPLORE_FILTERS, type ExploreFilterId } from '@/lib/exploreFilters';
import { revealInRow } from '@/lib/scrollAxis';

/** Explore's preset chips: one horizontal row, All Places first, the selected one filled. */
export function FilterChips({ value, onChange }: { value: ExploreFilterId; onChange: (id: ExploreFilterId) => void }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const pills = useSelectionMotion<HTMLDivElement>(rowRef);

  // Keep the selected chip in view (e.g. after a deep link to Concerts, at the far end) - by scrolling the
  // row sideways only: never the page, the header or the row vertically.
  useEffect(() => {
    revealInRow(rowRef.current, rowRef.current?.querySelector<HTMLElement>('[aria-selected="true"]') ?? null);
  }, [value]);

  // The row has 2px of room above and below for the chips' tap halos (so it never overflows, and can never
  // be scrolled or bounced vertically), taken back by negative margins. The plain wrapper lets those
  // margins combine with the header's spacing instead of being overridden by it: no layout shift.
  return (
    <div>
      <div
        ref={pills}
        role="tablist"
        data-motion-chips=""
        aria-label="What to explore"
        className="rail gap-2 -mx-4 -my-0.5 px-4 py-0.5 scroll-px-4 sm:mx-0 sm:px-0 sm:scroll-px-0"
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
                "relative active-press flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[0.9375rem] font-medium transition-colors duration-150 after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-['']",
                (active ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground hover:bg-accent'),
              )}
            >
              <span aria-hidden>{f.icon}</span>
              {f.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
