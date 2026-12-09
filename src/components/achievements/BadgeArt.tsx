import { useId } from 'react';
import {
  Bean, BookOpen, Bookmark, Coffee, Compass, Film, Globe2, Mountain, Palette, Plane, Tv, UtensilsCrossed, type LucideIcon,
} from 'lucide-react';
import type { Emblem, Tier } from '@/lib/achievements/definitions';
import { cn } from '@/lib/utils';

const EMBLEMS: Record<Emblem, LucideIcon> = {
  compass: Compass, bookmark: Bookmark, palette: Palette, utensils: UtensilsCrossed, globe: Globe2, coffee: Coffee,
  bean: Bean, plane: Plane, film: Film, tv: Tv, book: BookOpen, mountain: Mountain,
};

/** Metal per tier: light, mid, dark. Locked is a quiet grey. */
const METAL: Record<Tier, [string, string, string]> = {
  0: ['#E5E7EB', '#C4C8CF', '#9CA3AF'],
  1: ['#F0B987', '#C27C3E', '#7E4A1F'],
  2: ['#FAFBFC', '#C3CAD4', '#7E8896'],
  3: ['#FFE9A3', '#E7B53C', '#A06F12'],
  4: ['#FFF1B8', '#F0B429', '#8A5A00'],
};

// Original Afiyeat artwork (CP6). Each tier is a different object, not a recolour:
//   Bronze - a round medallion.
//   Silver - an eight-sided shield with a double rim and rivets.
//   Gold   - a crest shield framed by laurel branches, with a ribbon.
//   Master - the gold crest on a sunburst, crowned, with gems and a glowing field.
const OCTAGON = '60,14 92,27 105,60 92,93 60,106 28,93 15,60 28,27';
const CREST = 'M60 16 C76 22 88 24 96 24 L96 58 C96 82 80 98 60 106 C40 98 24 82 24 58 L24 24 C32 24 44 22 60 16 Z';
const CREST_INNER = 'M60 25 C73 30 82 31 88 31 L88 58 C88 77 76 90 60 97 C44 90 32 77 32 58 L32 31 C38 31 47 30 60 25 Z';
const SUNBURST = Array.from({ length: 24 }, (_, i) => {
  const a = (i * Math.PI) / 12;
  const r = i % 2 === 0 ? 58 : 44;
  return `${(60 + r * Math.sin(a)).toFixed(1)},${(62 - r * Math.cos(a)).toFixed(1)}`;
}).join(' ');

function Laurel({ side, fill }: { side: 'left' | 'right'; fill: string }) {
  const leaves = Array.from({ length: 6 }, (_, i) => {
    const t = i / 5;
    const angle = 200 + t * 120; // sweep up the side
    const rad = (angle * Math.PI) / 180;
    const cx = 60 + 46 * Math.cos(rad);
    const cy = 64 + 40 * Math.sin(rad);
    return <ellipse key={i} cx={cx} cy={cy} rx={7} ry={3.2} fill={fill} transform={`rotate(${angle + 70} ${cx} ${cy})`} />;
  });
  return <g transform={side === 'right' ? 'translate(120 0) scale(-1 1)' : undefined}>{leaves}</g>;
}

interface BadgeArtProps {
  emblem: Emblem;
  /** The emblem field's colour. */
  hue: string;
  /** 0 = locked (subdued, still recognisable). */
  tier: Tier;
  size?: number;
  className?: string;
  /** Show the tier's form even though it isn't earned yet (tier ladder in details). */
  preview?: boolean;
}

export function BadgeArt({ emblem, hue, tier, size = 72, className, preview = false }: BadgeArtProps) {
  const id = useId().replace(/:/g, '');
  const locked = tier === 0;
  const form: Tier = locked ? 1 : tier;
  const [light, mid, dark] = METAL[locked || preview ? 0 : tier];
  const field = locked || preview ? '#D1D5DB' : hue;
  const Icon = EMBLEMS[emblem];
  const metal = `url(#m${id})`;

  return (
    <span
      className={cn('relative inline-flex shrink-0 items-center justify-center', (locked || preview) && 'opacity-60', className)}
      style={{ width: size, height: size }}
      aria-hidden
    >
      <svg viewBox="0 0 120 120" width={size} height={size} className="absolute inset-0">
        <defs>
          <linearGradient id={`m${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={light} />
            <stop offset="0.55" stopColor={mid} />
            <stop offset="1" stopColor={dark} />
          </linearGradient>
          <radialGradient id={`f${id}`} cx="0.5" cy="0.38" r="0.7">
            <stop offset="0" stopColor="#fff" stopOpacity={locked || preview ? 0.4 : 0.35} />
            <stop offset="0.45" stopColor={field} />
            <stop offset="1" stopColor={field} stopOpacity={0.85} />
          </radialGradient>
        </defs>

        {form === 4 && <polygon points={SUNBURST} fill={metal} opacity={0.9} />}
        {form >= 3 && <Laurel side="left" fill={form === 4 ? dark : mid} />}
        {form >= 3 && <Laurel side="right" fill={form === 4 ? dark : mid} />}

        {form === 1 && (
          <>
            <circle cx="60" cy="60" r="44" fill={metal} />
            <circle cx="60" cy="60" r="35" fill={`url(#f${id})`} stroke={dark} strokeOpacity={0.35} strokeWidth="1.5" />
          </>
        )}
        {form === 2 && (
          <>
            <polygon points={OCTAGON} fill={metal} />
            <polygon points={OCTAGON} fill="none" stroke={light} strokeWidth="2" transform="translate(60 60) scale(0.88) translate(-60 -60)" />
            <circle cx="60" cy="60" r="33" fill={`url(#f${id})`} stroke={dark} strokeOpacity={0.4} strokeWidth="1.5" />
            {[[60, 20], [100, 60], [60, 100], [20, 60]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="2.6" fill={dark} />)}
          </>
        )}
        {form >= 3 && (
          <>
            <path d={CREST} fill={metal} stroke={dark} strokeWidth="1.5" />
            <path d={CREST_INNER} fill={`url(#f${id})`} />
            {/* Ribbon */}
            <path d="M30 92 L90 92 L96 102 L84 100 L60 104 L36 100 L24 102 Z" fill={form === 4 ? '#7C3AED' : dark} opacity={0.95} />
          </>
        )}
        {form === 4 && (
          <>
            {/* Crown */}
            <path d="M42 20 L48 6 L54 16 L60 2 L66 16 L72 6 L78 20 Z" fill={metal} stroke={dark} strokeWidth="1.2" />
            <circle cx="60" cy="10" r="2.6" fill="#7C3AED" />
            {/* Gems on the crest */}
            <circle cx="32" cy="40" r="3" fill="#7C3AED" stroke={light} strokeWidth="1" />
            <circle cx="88" cy="40" r="3" fill="#7C3AED" stroke={light} strokeWidth="1" />
          </>
        )}
      </svg>
      <Icon
        className="relative"
        style={{ width: size * 0.3, height: size * 0.3, marginTop: form >= 3 ? -size * 0.04 : 0 }}
        color={locked || preview ? '#6B7280' : '#ffffff'}
        strokeWidth={2.2}
      />
    </span>
  );
}
