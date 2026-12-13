import { cardAddress, type AppleFilled } from '@/lib/appleMaps';
import { memo } from 'react';
import { Button } from '@/components/ui/button';
import { Star, MoreHorizontal, Check, Navigation, X } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { AddedByBadge, type AddedByInfo } from '@/components/shared/AddedByBadge';

export interface RestaurantRowData {
  id: string;
  name: string;
  address?: string | null;
  rating?: number | null;
  price_level?: number | null;
  status: string;
  folders?: { name: string; color: string }[];
  appleFilled?: AppleFilled;
}

interface RestaurantListRowProps {
  restaurant: RestaurantRowData;
  onOpenDetail: () => void;
  onFlyTo?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onMarkVisited?: () => void;
  // "Modify" mode on My List - shows a plain X button instead of the
  // normal menu, for quick one-tap mass deletion.
  quickDelete?: boolean;
  // Shared Lists only - who added this item.
  addedBy?: AddedByInfo;
}

function RestaurantListRowImpl({
  restaurant,
  onOpenDetail,
  onFlyTo,
  onEdit,
  onDelete,
  onMarkVisited,
  quickDelete,
  addedBy,
}: RestaurantListRowProps) {
  const hasMenu = !!(onEdit || onDelete || onMarkVisited);

  // CP16: a divided row like Lists V2 (no card per row); the type colour stays as a thin bar; rating and
  // price as text; 44 pt action buttons.
  return (
    <div
      className="flex min-h-[60px] cursor-pointer items-center gap-3 border-b border-border/70 py-2 pl-1 transition-colors hover:bg-muted/40 active-press"
      onClick={quickDelete ? undefined : onOpenDetail}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (!quickDelete && (e.key === 'Enter' || e.key === ' ')) onOpenDetail();
      }}
    >
      <div
        className="w-1 self-stretch rounded-full shrink-0"
        style={{ backgroundColor: restaurant.folders?.[0]?.color || 'transparent' }}
      />

      <div className="flex-1 min-w-0">
        <h3 className="type-item-name line-clamp-2 [overflow-wrap:anywhere]">{restaurant.name}</h3>
        <p className="type-meta mt-0.5 truncate">
          {[
            restaurant.status === 'went_to' ? 'Been There' : 'To Go',
            ...(restaurant.folders?.map((f) => f.name) ?? []),
            restaurant.price_level ? '$'.repeat(restaurant.price_level) : null,
            cardAddress(restaurant),
          ].filter(Boolean).join(' · ')}
        </p>
        {addedBy && (
          <div className="mt-0.5">
            <AddedByBadge addedBy={addedBy} />
          </div>
        )}
      </div>

      <div className="flex items-center shrink-0">
        {restaurant.rating != null && restaurant.rating > 0 && (
          <span className="mr-1 inline-flex items-center gap-1 tabular-nums font-medium">
            <Star className="h-4 w-4 fill-[hsl(var(--star))] text-[hsl(var(--star))]" aria-hidden />
            <span><span className="sr-only">Rated </span>{restaurant.rating}/10</span>
          </span>
        )}

        {onFlyTo && (
          <Button
            variant="ghost"
            size="icon"
            className="text-muted-foreground"
            aria-label="Show on map"
            onClick={(e) => {
              e.stopPropagation();
              onFlyTo();
            }}
          >
            <Navigation className="h-4 w-4" />
          </Button>
        )}

        {quickDelete ? (
          onDelete && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Delete restaurant"
              className="hover:bg-transparent"
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-destructive text-destructive-foreground"><X className="h-4 w-4" /></span>
            </Button>
          )
        ) : (
          hasMenu && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Restaurant options"
                  className="text-muted-foreground"
                  onClick={(e) => e.stopPropagation()}
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                {restaurant.status === 'to_go' && onMarkVisited && (
                  <DropdownMenuItem onClick={onMarkVisited}>
                    <Check className="mr-2 h-4 w-4" />
                    Mark as Been There
                  </DropdownMenuItem>
                )}
                {onEdit && <DropdownMenuItem onClick={onEdit}>Edit</DropdownMenuItem>}
                {onDelete && (
                  <DropdownMenuItem onClick={onDelete} className="text-destructive">
                    Delete
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )
        )}
      </div>
    </div>
  );
}

export const RestaurantListRow = memo(RestaurantListRowImpl);
