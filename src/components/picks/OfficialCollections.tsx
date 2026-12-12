import { useNewDesign } from '@/design/design';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import logo from '@/assets/logo.png';
import { presetByKey } from '@/lib/quickSave';
import {
  coverOf,
  fetchOfficialCollections,
  OFFICIAL_BLURB,
  OFFICIAL_LABEL,
  OFFICIAL_NAME,
  officialKeys,
  presetsWithCollections,
  type OfficialCollectionSummary,
} from '@/lib/officialCollections';

export const picksPath = (preset?: string | null) => (preset ? `/picks?preset=${encodeURIComponent(preset)}` : '/picks');
export const collectionPath = (listId: string) => `/picks/${listId}`;

/** "Official Afiyeat": shown on every official collection, never on anything a member made. */
export function OfficialBadge({ className, onDark = false }: { className?: string; onDark?: boolean }) {
  const newDesign = useNewDesign();
  if (newDesign) {
    // CP16A proposed design: the same words and check mark, in sentence case, without a pill.
    return (
      <span className={cn('inline-flex items-center gap-1 text-[0.8125rem] font-medium', onDark ? 'text-white' : 'text-primary', className)} data-testid="official-badge">
        <BadgeCheck className="h-4 w-4" aria-hidden />
        {OFFICIAL_LABEL}
      </span>
    );
  }
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide',
        onDark ? 'bg-white/20 text-white' : 'bg-primary/10 text-primary',
        className,
      )}
      data-testid="official-badge"
    >
      <BadgeCheck className="h-3.5 w-3.5" aria-hidden />
      {OFFICIAL_LABEL}
    </span>
  );
}

/** A collection's cover tile: Afiyeat colours, the preset's glyph and the Afiyeat mark. */
// CP16A proposed design: one flat tone per cover (no gradients), from the forest/ink/paper palette.
const FLAT_COVERS: Record<string, string> = {
  classic: 'bg-[#194B38] text-white',
  sunrise: 'bg-[#8A5A1F] text-white',
  evening: 'bg-[#2F2A3A] text-white',
  garden: 'bg-[#3E6B52] text-white',
  ink: 'bg-[#191B18] text-white',
};

export function CollectionCover({ collection, className }: { collection: Pick<OfficialCollectionSummary, 'cover' | 'preset_key'>; className?: string }) {
  const preset = presetByKey(collection.preset_key);
  const newDesign = useNewDesign();
  if (newDesign) {
    return (
      <div className={cn('relative flex items-center justify-center overflow-hidden rounded-lg', FLAT_COVERS[collection.cover ?? ''] ?? FLAT_COVERS.classic, className)} aria-hidden>
        <span className="text-3xl">{preset?.icon ?? '✨'}</span>
        <img src={logo} alt="" className="absolute bottom-1.5 right-1.5 h-4 w-4 rounded-sm bg-white/90 p-0.5" />
      </div>
    );
  }
  return (
    <div className={cn('relative flex items-center justify-center overflow-hidden rounded-xl', coverOf(collection.cover).className, className)} aria-hidden>
      <span className="text-3xl drop-shadow-sm">{preset?.icon ?? '✨'}</span>
      <img src={logo} alt="" className="absolute bottom-1.5 right-1.5 h-4 w-4 rounded-sm bg-white/90 p-0.5" />
    </div>
  );
}

export function CollectionCard({ collection, compact = false }: { collection: OfficialCollectionSummary; compact?: boolean }) {
  const preset = presetByKey(collection.preset_key);
  const noun = collection.item_count === 1 ? preset?.itemNoun.one : preset?.itemNoun.many;
  return (
    <Link
      to={collectionPath(collection.list_id)}
      className={cn('flex items-center gap-3 rounded-2xl border bg-card p-3 shadow-sm active-press', compact ? 'w-64 shrink-0' : 'w-full')}
      aria-label={`${collection.title}, ${OFFICIAL_LABEL} collection`}
    >
      <CollectionCover collection={collection} className="h-16 w-16 shrink-0" />
      <div className="min-w-0 flex-1">
        <OfficialBadge />
        <p className="mt-1 line-clamp-2 text-sm font-semibold leading-snug">{collection.title}</p>
        <p className="truncate text-xs text-muted-foreground">
          {[preset?.label, `${collection.item_count} ${noun ?? 'items'}`, collection.status === 'draft' ? 'Draft (only admins see this)' : null]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
    </Link>
  );
}

/** Published collections, per viewer, refreshed whenever shown (an unpublished one must disappear). */
export function useOfficialCollections(preset: string | null = null) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...officialKeys.list(preset), user?.id],
    queryFn: () => fetchOfficialCollections(preset),
    enabled: !!user,
    staleTime: 0,
  });
}

/**
 * Lists -> Discover: Afiyeat Picks above the community lists, clearly set apart, with the presets that
 * have collections as filters. Renders nothing when there are none (or before the backend has them).
 */
export function AfiyeatPicksSection() {
  const { data = [] } = useOfficialCollections();
  const [preset, setPreset] = useState<string | null>(null);
  const presets = useMemo(() => presetsWithCollections(data), [data]);
  const newDesign = useNewDesign();
  const shown = preset ? data.filter((c) => c.preset_key === preset) : data;
  if (data.length === 0) return null;
  return (
    <section aria-labelledby="afiyeat-picks-heading" className="space-y-3 rounded-2xl border border-primary/20 bg-primary/[0.04] p-3 sm:p-4" data-testid="afiyeat-picks">
      <div className="flex items-start gap-2.5">
        <img src={logo} alt="" className="mt-0.5 h-8 w-8 shrink-0 rounded-lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 id="afiyeat-picks-heading" className="text-lg font-bold leading-tight">{OFFICIAL_NAME}</h2>
            <OfficialBadge />
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">{OFFICIAL_BLURB}</p>
        </div>
      </div>
      {presets.length > 1 && (
        <div role="tablist" aria-label="Afiyeat Picks by type" className="rail gap-1.5 -mx-3 px-3 sm:mx-0 sm:px-0">
          {[null, ...presets].map((key) => {
            const p = key ? presetByKey(key) : null;
            const active = preset === key;
            return (
              <button
                key={key ?? 'all'}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setPreset(key)}
                className={newDesign
                  ? cn("relative flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[0.9375rem] font-medium active-press after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-['']",
                    active ? 'bg-foreground text-background' : 'bg-muted text-foreground')
                  : cn(
                  'flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium active-press',
                  active ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-foreground/80',
                )}
              >
                {p && <span aria-hidden>{p.icon}</span>}
                {p?.label ?? 'All'}
              </button>
            );
          })}
        </div>
      )}
      <div className="rail gap-2.5 -mx-3 px-3 pb-1 sm:mx-0 sm:px-0">
        {shown.map((c) => (
          <CollectionCard key={c.list_id} collection={c} compact />
        ))}
      </div>
      <Link to={picksPath(preset)} className="inline-flex items-center gap-0.5 text-sm font-medium text-primary">
        See all {OFFICIAL_NAME}
        <ChevronRight className="h-4 w-4" />
      </Link>
    </section>
  );
}

/** Explore's compact entry: a small pill, only when there are collections (for this chip, if any). */
export function AfiyeatPicksPill({ preset }: { preset: string | null }) {
  const newDesign = useNewDesign();
  const navigate = useNavigate();
  const { data = [] } = useOfficialCollections();
  const forPreset = preset ? data.filter((c) => c.preset_key === preset) : [];
  if (data.length === 0) return null;
  const target = forPreset.length > 0 ? preset : null;
  return (
    <button
      type="button"
      onClick={() => navigate(picksPath(target))}
      className={newDesign
        // CP16A proposed design: a quiet text button (44 pt tall), not a second outlined pill.
        ? 'flex h-11 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[0.875rem] font-medium text-primary active-press'
        : 'flex shrink-0 items-center gap-1.5 rounded-full border border-primary/30 bg-card px-3 py-1.5 text-xs font-semibold text-primary shadow-sm active-press'}
      aria-label={`${OFFICIAL_NAME}${target ? ` for ${presetByKey(target)?.label}` : ''}`}
      data-testid="afiyeat-picks-pill"
    >
      <img src={logo} alt="" className="h-4 w-4 rounded-sm" />
      {OFFICIAL_NAME}
      {forPreset.length > 0 && <span className="rounded-full bg-primary/10 px-1.5 text-[10px]">{forPreset.length}</span>}
    </button>
  );
}

/** Explore -> a list preset (Movies, Books...): that preset's collections, above "Yours" and the community. */
export function AfiyeatPicksForPreset({ preset }: { preset: string }) {
  const { data = [] } = useOfficialCollections(preset);
  if (data.length === 0) return null;
  return (
    <section aria-label={`${OFFICIAL_NAME} for ${presetByKey(preset)?.label ?? preset}`} className="space-y-2" data-testid="afiyeat-picks-preset">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-semibold">{OFFICIAL_NAME}</h2>
        <OfficialBadge />
      </div>
      <div className="rail gap-2.5 -mx-4 px-4 pb-1 sm:mx-0 sm:px-0">
        {data.map((c) => (
          <CollectionCard key={c.list_id} collection={c} compact />
        ))}
      </div>
    </section>
  );
}
