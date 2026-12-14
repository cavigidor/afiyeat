import { cardAddress, type AppleFilled } from '@/lib/appleMaps';
import { FadeImg } from '@/components/shared/FadeImg';
import { memo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { MapPin, Star, MoreHorizontal, Check, Clock, X } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSignedImageUrl } from '@/hooks/useSignedImageUrl';
import { getFolderIcon } from '@/lib/folderIcons';
import { AddedByBadge, type AddedByInfo } from '@/components/shared/AddedByBadge';

interface RestaurantCardProps {
  restaurant: {
    id: string;
    name: string;
    address?: string | null;
    rating?: number | null;
    price_level?: number | null;
    status: string;
    notes?: string | null;
    folders?: { name: string; color: string }[];
    images?: { image_url: string }[];
    appleFilled?: AppleFilled;
  };
  onEdit?: () => void;
  onDelete?: () => void;
  onMarkVisited?: () => void;
  // "Modify" mode on My List - shows a plain X badge instead of the normal
  // menu, for quick one-tap mass deletion.
  quickDelete?: boolean;
  // Shared Lists only - who added this item.
  addedBy?: AddedByInfo;
}

function RestaurantCardImpl({ restaurant, onEdit, onDelete, onMarkVisited, quickDelete, addedBy }: RestaurantCardProps) {
  const firstImageUrl = restaurant.images?.[0]?.image_url;
  const { signedUrl: firstImage, loading: imageLoading } = useSignedImageUrl(firstImageUrl);
  const [imgFailed, setImgFailed] = useState(false);
  const FallbackIcon = getFolderIcon(restaurant.folders?.[0]?.name);
  const showFallback = !firstImage || imgFailed;

  // CP16: a photo card on a hairline, no hover shadow; the placeholder is a short, quiet band rather than a
  // large gradient; status and price are plain text, ratings use the palette's star colour.
  return (
    <Card interactive className="group overflow-hidden rounded-xl border-border/80 shadow-none">
      <div className="relative aspect-[2/1] bg-secondary overflow-hidden">
        {/* CP20: the band's own neutral colour while the photo loads, then a short fade. */}
        {imageLoading ? (
          <div className="w-full h-full" aria-hidden data-testid="photo-placeholder" />
        ) : !showFallback ? (
          <FadeImg
            src={firstImage}
            alt={restaurant.name}
            onError={() => setImgFailed(true)}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <FallbackIcon className="h-12 w-12 text-muted-foreground/70" strokeWidth={1.5} />
          </div>
        )}
        {restaurant.folders && restaurant.folders.length > 0 && (
          <div className="absolute bottom-2 left-2 flex flex-wrap gap-1 max-w-[80%]">
            {restaurant.folders.map((f) => (
              <Badge key={f.name} style={{ backgroundColor: f.color }}>
                {f.name}
              </Badge>
            ))}
          </div>
        )}
        <div className="absolute right-0.5 top-0.5">
          {quickDelete ? (
            onDelete && (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Delete restaurant"
                className="group/del hover:bg-transparent"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete();
                }}
              >
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-destructive text-destructive-foreground"><X className="h-4 w-4" /></span>
              </Button>
            )
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Restaurant options"
                  className="reveal-on-hover hover:bg-transparent"
                >
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-background/90 text-foreground"><MoreHorizontal className="h-4 w-4" /></span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {restaurant.status === 'to_go' && onMarkVisited && (
                  <DropdownMenuItem onClick={onMarkVisited}>
                    <Check className="mr-2 h-4 w-4" />
                    Mark as Been There
                  </DropdownMenuItem>
                )}
                {onEdit && (
                  <DropdownMenuItem onClick={onEdit}>
                    Edit
                  </DropdownMenuItem>
                )}
                {onDelete && (
                  <DropdownMenuItem onClick={onDelete} className="text-destructive">
                    Delete
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      <CardContent className="p-3.5">
        <h3 className="type-item-name line-clamp-2 [overflow-wrap:anywhere]">{restaurant.name}</h3>
        {cardAddress(restaurant) && (
          <p className="type-meta mt-0.5 flex items-center gap-1 truncate">
            <MapPin className="h-3.5 w-3.5 flex-shrink-0" aria-hidden />
            <span className="truncate">{cardAddress(restaurant)}</span>
          </p>
        )}
        <p className="type-meta mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="inline-flex items-center gap-1">
            {restaurant.status === 'went_to'
              ? <><Check className="h-3.5 w-3.5 text-primary" aria-hidden /> Been There</>
              : <><Clock className="h-3.5 w-3.5" aria-hidden /> To Go</>}
          </span>
          {restaurant.rating != null && restaurant.rating > 0 && (
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <Star className="h-3.5 w-3.5 fill-[hsl(var(--star))] text-[hsl(var(--star))]" aria-hidden />
              {restaurant.rating}/10
            </span>
          )}
          {restaurant.price_level ? (
            <span className="text-foreground" aria-label={`Price level ${restaurant.price_level} of 4`}>
              {'$'.repeat(restaurant.price_level)}<span className="text-muted-foreground/50" aria-hidden>{'$'.repeat(Math.max(0, 4 - restaurant.price_level))}</span>
            </span>
          ) : null}
        </p>
        {restaurant.notes && (
          <p className="type-body mt-2 line-clamp-2 text-muted-foreground">{restaurant.notes}</p>
        )}
        {addedBy && (
          <div className="mt-3 pt-3 border-t">
            <AddedByBadge addedBy={addedBy} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// Memoized: these render in potentially long lists (My List, Friends,
// PublicProfile), and the parent screens re-render on unrelated state
// changes (search/filter typing, other rows updating) - memoizing means a
// given card only re-renders when its own props actually change, instead of
// the whole visible list re-rendering (and re-running the image/fallback
// logic) on every keystroke elsewhere on the page.
export const RestaurantCard = memo(RestaurantCardImpl);
