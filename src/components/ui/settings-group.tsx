import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * CP16: iOS-style grouped rows (Profile, settings). A quiet heading, then one surface with hairline
 * dividers between rows - instead of a separate card for every entry.
 */
export function SettingsGroup({ title, children, className }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('space-y-1.5', className)} aria-label={title}>
      {title && <h2 className="type-label px-1">{title}</h2>}
      <div className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/80 bg-card">{children}</div>
    </section>
  );
}

interface SettingsRowProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: React.ReactNode;
  label: React.ReactNode;
  detail?: React.ReactNode;
  trailing?: React.ReactNode;
  /** Shows a chevron: the row opens another screen. */
  chevron?: boolean;
  tone?: 'default' | 'destructive';
}

/** One tappable row: 56 pt or taller, icon in the brand green, label, optional detail line and chevron. */
export const SettingsRow = React.forwardRef<HTMLButtonElement, SettingsRowProps>(
  ({ icon, label, detail, trailing, chevron = true, tone = 'default', className, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      className={cn('flex min-h-[56px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/50 active:bg-muted active-press', className)}
      {...props}
    >
      {icon && <span className={cn('inline-flex h-5 w-5 shrink-0 items-center justify-center [&_svg]:h-5 [&_svg]:w-5', tone === 'destructive' ? 'text-destructive' : 'text-primary')} aria-hidden>{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className={cn('type-item-name block', tone === 'destructive' && 'text-destructive')}>{label}</span>
        {detail && <span className="type-meta block">{detail}</span>}
      </span>
      {trailing}
      {chevron && <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />}
    </button>
  ),
);
SettingsRow.displayName = 'SettingsRow';
