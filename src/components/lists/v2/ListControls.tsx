import { SlidingIndicator } from '@/components/motion/SlidingIndicator';
import { useSelectionMotion } from '@/lib/motion/selection';
import { Check, ChevronDown } from 'lucide-react';
import { VIEW_ICONS } from './viewIcons';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { ListView, ViewOption } from '@/lib/listPresets';
import { cn } from '@/lib/utils';

/** `count` is null while it isn't known (loading or failed): no number is shown rather than a 0 (CP20). */
export interface Segment { id: string; label: string; count: number | null }

/**
 * Statuses as a segmented control. Two or three fit side by side even at 320 pt; more scroll
 * sideways as pills, so long status sets never squash or wrap.
 */
export function StatusSegments({ segments, value, onChange }: { segments: Segment[]; value: string | null; onChange: (id: string) => void }) {
  const pills = useSelectionMotion<HTMLDivElement>();
  if (segments.length <= 3) {
    // CP16: one line per segment, the count beside the name (saves a line).
    return (
      <div role="tablist" aria-label="Status" data-motion-segments="" className="grid gap-1 rounded-lg bg-muted p-1" style={{ gridTemplateColumns: `repeat(${segments.length}, minmax(0, 1fr))` }}>
        {segments.map((s) => {
          const active = s.id === value;
          return (
            <button
              key={s.id} type="button" role="tab" aria-selected={active} aria-label={s.count === null ? s.label : `${s.label}, ${s.count}`} onClick={() => onChange(s.id)}
              className={cn("relative flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-md px-2 text-[0.9375rem] font-medium transition-colors duration-150 active-press after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-['']",
                active ? 'bg-card text-primary font-semibold shadow-[0_0_0_1px_hsl(var(--primary)/0.35)]' : 'text-muted-foreground')}
            >
              <span className="truncate">{s.label}</span>
              {s.count !== null && <span className="tabular-nums text-muted-foreground">{s.count}</span>}
            </button>
          );
        })}
        <SlidingIndicator />
      </div>
    );
  }
  return (
    <div>
      {/* Plain wrapper: the row's halo-room margins combine with the spacing around it instead of being overridden by it (no layout shift). */}
      <div ref={pills} role="tablist" aria-label="Status" data-motion-chips="" className="-mx-4 -mt-0.5 flex gap-2 scroll-x px-4 pb-1 pt-0.5">
        {segments.map((s) => (
          <Chip key={s.id} active={s.id === value} onClick={() => onChange(s.id)} role="tab" ariaLabel={s.count === null ? s.label : `${s.label}, ${s.count}`}>
            {s.label} {s.count !== null && <span className="ml-1 tabular-nums opacity-70">{s.count}</span>}
          </Chip>
        ))}
      </div>
    </div>
  );
}

export function Chip({ active, onClick, children, role, className, ariaLabel }: { active?: boolean; onClick: () => void; children: React.ReactNode; role?: string; className?: string; ariaLabel?: string }) {
  return (
    <button
      type="button" role={role} aria-label={ariaLabel} aria-selected={role === 'tab' ? !!active : undefined} aria-pressed={role ? undefined : !!active} onClick={onClick}
      className={cn(
        "relative inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-[0.9375rem] font-medium transition-colors duration-150 active-press after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-['']",
        (active ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground hover:bg-accent'),
        className,
      )}
    >
      {children}
    </button>
  );
}

export interface CategoryChip { id: string; label: string; icon?: string | null }

/** "All", each category, and "No category" when some items have none. Single choice; scrolls sideways. */
export function CategoryChips({ chips, value, onChange, trailing }: { chips: CategoryChip[]; value: string | null; onChange: (id: string | null) => void; trailing?: React.ReactNode }) {
  const pills = useSelectionMotion<HTMLDivElement>();
  return (
    <div>
      {/* Plain wrapper: the row's halo-room margins combine with the spacing around it instead of being overridden by it (no layout shift). */}
      <div ref={pills} data-motion-chips="" className="-mx-4 -mt-0.5 flex gap-2 scroll-x px-4 pb-1 pt-0.5" aria-label="Filter by category">
        <Chip active={value === null} onClick={() => onChange(null)}>All</Chip>
        {chips.map((c) => (
          <Chip key={c.id} active={value === c.id} onClick={() => onChange(value === c.id ? null : c.id)}>
            {c.icon && <span className="mr-1.5" aria-hidden>{c.icon}</span>}
            {c.label}
          </Chip>
        ))}
        {trailing}
      </div>
    </div>
  );
}


/** The view switcher: every view this kind of list has, with a reason when one isn't usable yet. */
export function ViewMenu({ options, value, onChange }: { options: ViewOption[]; value: ListView; onChange: (v: ListView) => void }) {
  const Icon = VIEW_ICONS[value];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={`View: ${options.find((o) => o.view === value)?.label ?? value}. Change view`} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border bg-card shadow-sm active-press">
          <Icon className="h-5 w-5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="w-64">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">View</DropdownMenuLabel>
        {options.map((o) => {
          const OIcon = VIEW_ICONS[o.view];
          return (
            <DropdownMenuItem key={o.view} disabled={!o.available} onClick={() => o.available && onChange(o.view)} className="items-start gap-3 py-2.5">
              <OIcon className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{o.label}</span>
                {!o.available && o.reason && <span className="block text-xs text-muted-foreground">{o.reason}</span>}
              </span>
              {o.view === value && <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export type SortKey = 'recent' | 'name' | 'rating' | 'price_asc' | 'price_desc';

export function SortChip({ value, onChange, options }: { value: SortKey; onChange: (s: SortKey) => void; options: { key: SortKey; label: string }[] }) {
  const current = options.find((o) => o.key === value) ?? options[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={`Sort: ${current.label}. Change sort`} className={"relative inline-flex h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-muted px-3.5 text-[0.9375rem] font-medium text-foreground active-press after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-['']"}>
          {current.label}
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Sort</DropdownMenuLabel>
        {options.map((o) => (
          <DropdownMenuItem key={o.key} onClick={() => onChange(o.key)} className="gap-2">
            <span className="flex-1">{o.label}</span>
            {o.key === value && <Check className="h-4 w-4 text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
