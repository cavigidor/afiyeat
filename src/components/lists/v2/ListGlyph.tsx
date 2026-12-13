import type * as React from 'react';
import type { LucideIcon } from 'lucide-react';
import { Utensils, Wine, Coffee, CupSoda, ShoppingBag, Globe } from 'lucide-react';
import { cn } from '@/lib/utils';

// Lists V2 presets are drawn as line icons on a tinted tile in their own colour, so lists stay easy to tell
// apart at a glance (CP16 keeps these colours on purpose). Every other list keeps showing the emoji stored
// in custom_lists.icon, on a tint of the list's own colour. Each preset has a lighter shade for dark mode.
const LINE_ICONS: Record<string, { Icon: LucideIcon; fg: string; bg: string; fgDark: string; bgDark: string }> = {
  '🍽️': { Icon: Utensils, fg: '#C2412A', bg: '#FBE6E1', fgDark: '#F2A08F', bgDark: '#3A231E' },
  '🍸': { Icon: Wine, fg: '#7B4FA0', bg: '#EEE6F4', fgDark: '#C9A8E6', bgDark: '#2D2436' },
  '🫘': { Icon: Coffee, fg: '#7A4E2D', bg: '#F1E6DC', fgDark: '#DDB48F', bgDark: '#33281F' },
  '☕': { Icon: CupSoda, fg: '#7A4E2D', bg: '#F1E6DC', fgDark: '#DDB48F', bgDark: '#33281F' },
  '🛍️': { Icon: ShoppingBag, fg: '#1F6F75', bg: '#E1EFF0', fgDark: '#8CCDD2', bgDark: '#1C3133' },
  '🌍': { Icon: Globe, fg: '#2A5C9A', bg: '#E3ECF8', fgDark: '#9DBEEA', bgDark: '#1E2A3A' },
};

export const MY_RESTAURANTS_GLYPH = '🍽️';

interface ListGlyphProps {
  icon: string | null | undefined;
  /** The list's own colour, used to tint emoji tiles. */
  color?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZES = { sm: 'h-9 w-9 rounded-md text-base', md: 'h-10 w-10 rounded-lg text-lg', lg: 'h-12 w-12 rounded-lg text-2xl' };
const ICON_SIZES = { sm: 'h-4 w-4', md: 'h-5 w-5', lg: 'h-6 w-6' };

export function ListGlyph({ icon, color, size = 'md', className }: ListGlyphProps) {
  const line = icon ? LINE_ICONS[icon] : undefined;
  if (line) {
    const { Icon, fg, bg, fgDark, bgDark } = line;
    return (
      <span
        aria-hidden
        className={cn('inline-flex shrink-0 items-center justify-center bg-[color:var(--glyph-bg)] text-[color:var(--glyph-fg)] dark:bg-[color:var(--glyph-bg-dark)] dark:text-[color:var(--glyph-fg-dark)]', SIZES[size], className)}
        style={{ '--glyph-fg': fg, '--glyph-bg': bg, '--glyph-fg-dark': fgDark, '--glyph-bg-dark': bgDark } as React.CSSProperties}
      >
        <Icon className={ICON_SIZES[size]} strokeWidth={1.75} />
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className={cn('inline-flex shrink-0 items-center justify-center', SIZES[size], className)}
      style={{ backgroundColor: color ? `${color}26` : 'hsl(var(--muted))' }}
    >
      {icon || '📋'}
    </span>
  );
}
