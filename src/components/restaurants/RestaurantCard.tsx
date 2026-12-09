import { cardAddress, type AppleFilled } from '@/lib/appleMaps';
import { memo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { MapPin, Star, DollarSign, MoreHorizontal, Check, Clock, X } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSignedImageUrl } from '@/hooks/useSignedImageUrl';
import { getFolderIcon } from '@/lib/folderIcons';
import { AddedByBadge, type AddedByInfo } from '@/components/shared/AddedByBadge';
import { Spinner } from '@/components/ui/spinner';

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

  return (
    <Card interactive className="group overflow-hidden hover:shadow-lg transition-shadow">
      <div className="relative aspect-video bg-muted overflow-hidden">
        {imageLoading ? (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary/10 to-accent/10">
            <Spinner className="h-8 w-8 animate-spin text-muted-foreground/50" />
          </div>
        ) : !showFallback ? (
          <img
            src={firstImage}
            alt={restaurant.name}
            onError={() => setImgFailed(true)}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover transition-transform group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary/10 via-secondary/20 to-accent/10">
            <FallbackIcon className="h-28 w-28 text-primary/70" strokeWidth={1.5} />
          </div>
        )}
        {restaurant.folders && restaurant.folders.length > 0 && (
          <div className="absolute top-3 left-3 flex flex-wrap gap-1 max-w-[80%]">
            {restaurant.folders.map((f) => (
              <Badge key={f.name} style={{ backgroundColor: f.color }}>
                {f.name}
              </Badge>
            ))}
          </div>
        )}
        <div className="absolute top-3 right-3">
          {quickDelete ? (
            onDelete && (
              <Button
                variant="destructive"
                size="icon"
                aria-label="Delete restaurant"
                className="h-8 w-8"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete();
                }}
              >
                <X className="h-4 w-4" />
              </Button>
            )
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label="Restaurant options"
                  className="h-8 w-8 reveal-on-hover"
                >
                  <MoreHorizontal className="h-4 w-4" />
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
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <h3 className="font-semibold text-lg truncate">{restaurant.name}</h3>
            {cardAddress(restaurant) && (
              <p className="text-sm text-muted-foreground truncate flex items-center gap-1 mt-1">
                <MapPin className="h-3 w-3 flex-shrink-0" />
                {cardAddress(restaurant)}
              </p>
            )}
          </div>
        <Badge variant={restaurant.status === 'went_to' ? 'default' : 'secondary'}>
            {restaurant.status === 'went_to' ? (
              <><Check className="h-3 w-3 mr-1" /> Been There</>
            ) : (
              <><Clock className="h-3 w-3 mr-1" /> To Go</>
            )}
          </Badge>
        </div>
        <div className="flex items-center gap-4 mt-3">
          {restaurant.rating != null && restaurant.rating > 0 && (
            <div className="flex items-center gap-1">
              {Array.from({ length: 5 }).map((_, i) => {
                const starValue = restaurant.rating! / 2;
                const filled = i < Math.floor(starValue);
                const half = !filled && i < starValue;
                return (
                  <div key={i} className="relative h-4 w-4">
                    <Star className="h-4 w-4 text-muted absolute inset-0" />
                    {filled && <Star className="h-4 w-4 text-yellow-500 fill-yellow-500 absolute inset-0" />}
                    {half && (
                      <div className="absolute inset-0 overflow-hidden" style={{ width: '50%' }}>
                        <Star className="h-4 w-4 text-yellow-500 fill-yellow-500" />
                      </div>
                    )}
                  </div>
                );
              })}
              <span className="text-xs text-muted-foreground ml-1">{restaurant.rating}/10</span>
            </div>
          )}
          {restaurant.price_level && (
            <div className="flex items-center">
              {Array.from({ length: 4 }).map((_, i) => (
                <DollarSign
                  key={i}
                  className={`h-4 w-4 -ml-1 first:ml-0 ${
                    i < restaurant.price_level! ? 'text-primary' : 'text-muted'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
        {restaurant.notes && (
          <p className="text-sm text-muted-foreground mt-3 line-clamp-2">{restaurant.notes}</p>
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
