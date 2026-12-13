import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { AnimalAvatar } from '@/components/shared/AnimalAvatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { MapPin, Star, DollarSign, Plus } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { formatCategory, toNumber, type ExplorePlace } from './ExplorePlaceCard';
import { CompactPlaceMap } from '@/components/maps/CompactPlaceMap';
import { GetDirectionsButton } from '@/components/shared/GetDirectionsButton';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/contexts/AuthContext';

interface PlaceComment {
  // Null for anonymous rows: the RPC withholds a private contributor's
  // user id from anyone who isn't them or an accepted follower.
  user_id: string | null;
  username: string | null;
  display_name: string | null;
  avatar_emoji: string | null;
  avatar_color: string | null;
  rating: number | null;
  notes: string | null;
  created_at: string;
  is_anonymous: boolean;
}

async function fetchPlaceComments(placeId: string, mode: 'friends' | 'all'): Promise<PlaceComment[]> {
  const { data, error } = await supabase.rpc('get_place_comments', {
    p_place_id: placeId,
    p_mode: mode,
  });
  if (error) throw error;
  return data || [];
}

interface PlaceDetailSheetProps {
  place: ExplorePlace | null;
  mode: 'friends' | 'all';
  onOpenChange: (open: boolean) => void;
  onAddToList: (place: ExplorePlace) => void;
}

export function PlaceDetailSheet({ place, mode, onOpenChange, onAddToList }: PlaceDetailSheetProps) {
  const { user } = useAuth();
  // Radix keeps SheetContent mounted during its closing animation, and the
  // parent nulls `place` the instant a close is requested. Without holding
  // onto the last non-null place, SheetTitle would unmount mid-animation
  // while SheetContent is still in the DOM, which trips Radix's "DialogContent
  // requires a DialogTitle" accessibility warning. Holding the last value
  // also avoids a content-flash-to-empty during the close animation.
  const [displayPlace, setDisplayPlace] = useState<ExplorePlace | null>(null);
  useEffect(() => {
    if (place) setDisplayPlace(place);
  }, [place]);

  const { data: comments = [], isLoading } = useQuery({
    // Per viewer: which notes and names are shown depends on who is asking.
    queryKey: ['place-comments', user?.id, displayPlace?.place_id, mode],
    queryFn: () => fetchPlaceComments(displayPlace!.place_id, mode),
    enabled: !!place,
  });

  const categoryLabel = displayPlace ? formatCategory(displayPlace.category) : null;
  const avgRating = displayPlace ? toNumber(displayPlace.avg_rating) : null;
  const ratingCount = displayPlace ? toNumber(displayPlace.rating_count) ?? 0 : 0;
  const notVisited = displayPlace ? (toNumber(displayPlace.contributor_count) ?? 0) === 0 : false;
  const savedCount = displayPlace ? toNumber(displayPlace.saved_count) ?? 0 : 0;

  return (
    <Sheet open={!!place} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-2xl">
        {displayPlace && (
          <>
            <SheetHeader className="text-left">
              <SheetTitle className="flex items-center gap-2 flex-wrap">
                {displayPlace.name}
                {categoryLabel && <Badge variant="secondary">{categoryLabel}</Badge>}
              </SheetTitle>
            </SheetHeader>

            {displayPlace.address && (
              <div className="flex items-center justify-between gap-2 flex-wrap mt-1">
                <p className="text-sm text-muted-foreground flex items-center gap-1 min-w-0">
                  <MapPin className="h-3 w-3 flex-shrink-0" />
                  <span className="truncate">{displayPlace.address}</span>
                </p>
                <GetDirectionsButton
                  latitude={displayPlace.latitude}
                  longitude={displayPlace.longitude}
                  address={displayPlace.address}
                  name={displayPlace.name}
                  size="sm"
                />
              </div>
            )}
            <CompactPlaceMap
              id={displayPlace.place_id}
              name={displayPlace.name}
              latitude={toNumber(displayPlace.latitude)}
              longitude={toNumber(displayPlace.longitude)}
              address={displayPlace.address}
            />

            <div className="flex items-center gap-4 mt-3">
              {notVisited && (
                <p className="text-sm text-muted-foreground">
                  Not visited yet
                  {savedCount > 0 && ` · ${savedCount} ${savedCount === 1 ? 'person wants' : 'people want'} to go`}
                </p>
              )}
              {avgRating != null && (
                <div className="flex items-center gap-1">
                  <Star className="h-4 w-4 text-[hsl(var(--star))] fill-[hsl(var(--star))]" />
                  <span className="text-sm font-medium">{avgRating.toFixed(1)}/10</span>
                  <span className="text-xs text-muted-foreground">
                    ({ratingCount} rating{ratingCount === 1 ? '' : 's'})
                  </span>
                </div>
              )}
              {displayPlace.price_level && (
                <div className="flex items-center">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <DollarSign
                      key={i}
                      className={`h-4 w-4 -ml-1 first:ml-0 ${
                        i < displayPlace.price_level! ? 'text-primary' : 'text-muted'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>

            <Button
              className="w-full mt-4"
              onClick={() => onAddToList(displayPlace)}
            >
              <Plus className="h-4 w-4 mr-2" />
              Add to a List
            </Button>

            <div className="mt-6 space-y-3">
              <h4 className="text-sm font-semibold text-muted-foreground">
                Comments {comments.length > 0 && `(${comments.length})`}
              </h4>

              {isLoading ? (
                <div className="flex justify-center py-6">
                  <Spinner className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              ) : comments.length === 0 ? (
                <p className="text-sm text-muted-foreground py-4">
                  No comments visible for this place yet.
                </p>
              ) : (
                comments.map((c, index) => {
                  // Private contributors (to anyone but themselves and their
                  // accepted followers) show up as an anonymous rating only:
                  // the RPC nulls their user id, name, avatar and notes.
                  const anonymous = c.is_anonymous || !c.user_id;
                  const nameLabel = anonymous
                    ? 'Anonymous'
                    : c.display_name || c.username || 'Someone';

                  const avatar = (
                    <AnimalAvatar emoji={c.avatar_emoji} color={c.avatar_color} className="h-9 w-9" />
                  );

                  return (
                    <div key={c.user_id ?? `anon-${index}`} className="flex gap-3 p-3 rounded-lg bg-muted/40">
                      {anonymous ? (
                        avatar
                      ) : (
                        <Link to={`/u/${c.user_id}`} onClick={() => onOpenChange(false)}>
                          {avatar}
                        </Link>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {anonymous ? (
                            <span className="font-medium text-sm text-muted-foreground">{nameLabel}</span>
                          ) : (
                            <Link
                              to={`/u/${c.user_id}`}
                              onClick={() => onOpenChange(false)}
                              className="font-medium text-sm hover:underline"
                            >
                              {nameLabel}
                            </Link>
                          )}
                          {c.rating != null && (
                            <span className="text-xs text-muted-foreground flex items-center gap-0.5">
                              <Star className="h-3 w-3 text-[hsl(var(--star))] fill-[hsl(var(--star))]" />
                              {c.rating}/10
                            </span>
                          )}
                        </div>
                        {c.notes && <p className="text-sm mt-1 whitespace-pre-wrap">{c.notes}</p>}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
