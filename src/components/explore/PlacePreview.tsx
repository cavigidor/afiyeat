import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { X, Star, Bookmark, Plus, ChevronRight, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { GetDirectionsButton } from '@/components/shared/GetDirectionsButton';
import { categoryWords, savedPath, type ExploreMapItem } from '@/lib/exploreItems';
import { toNumber } from './ExplorePlaceCard';

interface PlacePreviewProps {
  item: ExploreMapItem;
  onClose: () => void;
  onSave: () => void;
  /** Opens the community sheet (who's been, their notes) for an Afiyeat place. */
  onMore: () => void;
  /** CP25: shown instead of Add to list when this place can't be saved from the map (and why). */
  saveNote?: string | null;
  /** CP25: the place's details are still loading (an Apple point of interest that was just tapped). */
  detailsLoading?: boolean;
  /** CP25: Apple is still identifying the place - Add to list waits (no save before the Place ID). */
  savePending?: boolean;
  /** CP25: identifying the place failed; offer to try again. */
  onRetry?: () => void;
}

/**
 * The compact card over the map when a pin is tapped: what it is, where, any rating with its source,
 * and Save. Saving goes through the existing Add to a list form (CP4 makes it one tap).
 */
export function PlacePreview({ item, onClose, onSave, onMore, saveNote = null, detailsLoading = false, savePending = false, onRetry }: PlacePreviewProps) {
  const rating = item.community ? toNumber(item.community.avg_rating) : null;
  const ratingCount = item.community ? toNumber(item.community.rating_count) ?? 0 : 0;
  const mine = item.saved[0] ?? null;
  const category = categoryWords(item.category);

  return (
    <section
      aria-label={`${item.name} preview`}
      className="pointer-events-auto rounded-2xl border bg-card p-3.5 shadow-lg animate-in fade-in-0 slide-in-from-bottom-2 duration-200"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold leading-tight">{item.name}</h2>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {[category, item.address ?? (detailsLoading ? 'Loading address…' : null)].filter(Boolean).join(' · ')}
          </p>
        </div>
        <button type="button" aria-label="Close preview" onClick={onClose} className="-m-2.5 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground active-press">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-2 space-y-1 text-xs">
        {rating != null && ratingCount > 0 && (
          <p className="flex items-center gap-1.5">
            <Star className="h-3.5 w-3.5 fill-accent text-accent" />
            <span className="font-medium">{rating.toFixed(1)}/10</span>
            <span className="text-muted-foreground">
              · {ratingCount} rating{ratingCount === 1 ? '' : 's'} on Afiyeat
            </span>
          </p>
        )}
        {mine && (
          <Link to={savedPath(mine)} className="flex items-center gap-1.5 text-primary">
            <Bookmark className="h-3.5 w-3.5 fill-primary/20" />
            <span className="truncate">
              Saved in {mine.listName}
              {mine.status ? ` · ${mine.status}` : ''}
              {mine.rating ? ` · your rating ${mine.rating.value}/${mine.rating.outOf}` : ''}
            </span>
          </Link>
        )}
        {item.fromApple && <p className="text-muted-foreground">Place details from Apple Maps</p>}
      </div>

      {saveNote && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground" data-testid="save-note">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{saveNote}</span>
        </p>
      )}

      <div className="mt-3 flex items-center gap-2">
        {/* CP25: Add to list is the main action, full width and first. */}
        {savePending && (
          <Button size="sm" className="h-11 min-w-0 flex-1 rounded-full font-semibold" disabled aria-label="Add to list (finding the place)" data-testid="save-pending">
            <Spinner className="mr-1 h-4 w-4 shrink-0 animate-spin" />
            <span className="truncate">Finding place…</span>
          </Button>
        )}
        {onRetry && !savePending && (
          <Button size="sm" variant="secondary" className="h-11 min-w-0 flex-1 rounded-full font-semibold" onClick={onRetry} data-testid="feature-retry">
            Try again
          </Button>
        )}
        {!saveNote && !savePending && (
          <Button size="sm" className={cn("h-11", "min-w-0 flex-1 rounded-full font-semibold")} onClick={onSave} aria-label={mine ? 'Add to another list' : 'Add to a list'}>
            <Plus className="mr-1 h-4 w-4 shrink-0" />
            <span className="truncate">{mine ? 'Add to another list' : 'Add to list'}</span>
          </Button>
        )}
        <GetDirectionsButton
          latitude={item.latitude}
          longitude={item.longitude}
          address={item.address}
          name={item.name}
          variant="outline"
          iconOnly
          className={"h-11 w-11 shrink-0 rounded-full"}
        />
        {item.community && (
          <Button size="sm" variant="outline" className={cn("h-11", "shrink-0 rounded-full px-3")} onClick={onMore} aria-label="Who's been here">
            Details
            <ChevronRight className="ml-0.5 h-4 w-4" />
          </Button>
        )}
      </div>
    </section>
  );
}
