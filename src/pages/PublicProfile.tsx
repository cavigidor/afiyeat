import { useEffect, useMemo } from 'react';
import { PERMISSION_GATE } from '@/lib/queryClient';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@/lib/screenQuery';
import { Navbar } from '@/components/layout/Navbar';
import { AnimalAvatar } from '@/components/shared/AnimalAvatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RestaurantCard } from '@/components/restaurants/RestaurantCard';
import { RestaurantListRow } from '@/components/restaurants/RestaurantListRow';
import { RestaurantDetailDialog, type DetailRestaurant } from '@/components/restaurants/RestaurantDetailDialog';
import { RestaurantListToolbar } from '@/components/restaurants/RestaurantListToolbar';
import { UserSafetyMenu } from '@/components/moderation/UserSafetyMenu';
import { PassportBadge, usePassportFrame } from '@/components/passport/PassportBadge';
import { hapticSuccess } from '@/lib/haptics';
import { useRestaurantListControls } from '@/hooks/useRestaurantListControls';
import { useViewMode } from '@/hooks/useViewMode';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { withApplePlaceDetails } from '@/lib/appleMaps';
import type { SavedRestaurant } from '@/lib/restaurantTypes';
import { UserPlus, UserMinus, Lock, ArrowLeft, Check, Clock, ListChecks } from 'lucide-react';
import { toast } from 'sonner';
import { useState } from 'react';
import { LoadFailure, ProfileSkeleton, RowsSkeleton } from '@/components/loading/LoadStates';
import { CardGridSkeleton } from '@/components/shared/CardGridSkeleton';

interface PublicListSummary {
  id: string;
  name: string;
  icon: string | null;
  color: string;
  item_count: number;
}

interface PublicProfileData {
  id: string;
  user_id: string;
  username: string | null;
  display_name: string | null;
  avatar_emoji: string;
  avatar_color: string;
  is_private: boolean;
  bio?: string | null;
}

async function fetchPublicProfile(userId: string): Promise<PublicProfileData | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, user_id, username, display_name, avatar_emoji, avatar_color, is_private, bio')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function fetchFollowStatus(viewerId: string, targetId: string): Promise<'accepted' | 'pending' | null> {
  const { data, error } = await supabase
    .from('follows')
    .select('status')
    .eq('follower_id', viewerId)
    .eq('following_id', targetId)
    .maybeSingle();
  if (error) throw error;
  return (data?.status as 'accepted' | 'pending') ?? null;
}

async function fetchPublicRestaurants(userId: string): Promise<SavedRestaurant[]> {
  const { data, error } = await supabase
    .from('restaurants')
    .select(`
      *,
      images:restaurant_images(image_url)
    `)
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return withApplePlaceDetails(data || []);
}

async function fetchPublicFolders(userId: string): Promise<{ id: string; name: string; color: string; icon: string | null }[]> {
  const { data, error } = await supabase
    .from('folders')
    .select('id, name, color, icon')
    .eq('user_id', userId);
  if (error) throw error;
  return data || [];
}

// RLS on custom_lists/custom_list_items now allows this the same way it
// already allows restaurants (owner, or public profile, or accepted
// follower) - so a plain client-side query works here without a dedicated
// RPC, same as fetchPublicRestaurants above.
async function fetchPublicLists(userId: string): Promise<PublicListSummary[]> {
  const [{ data: lists, error: listsError }, { data: items, error: itemsError }] = await Promise.all([
    supabase
      .from('custom_lists')
      .select('id, name, icon, color')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
    supabase.from('custom_list_items').select('list_id').eq('user_id', userId),
  ]);
  if (listsError) throw listsError;
  if (itemsError) throw itemsError;
  const counts: Record<string, number> = {};
  (items || []).forEach((row) => {
    counts[row.list_id] = (counts[row.list_id] || 0) + 1;
  });
  return (lists || []).map((l) => ({ ...l, item_count: counts[l.id] || 0 }));
}

export default function PublicProfile() {
  const { userId } = useParams<{ userId: string }>();
  // Ambassador and above get a ring around their avatar (the Passport
  // "profile frame" perk). Declared up here with the other hooks, ahead of
  // this component's early returns.
  const hasPassportFrame = usePassportFrame(userId);
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<'went_to' | 'to_go'>('went_to');
  const [contentTab, setContentTab] = useState<'restaurants' | 'lists'>('restaurants');

  useEffect(() => {
    if (!authLoading && !user) {
      navigate('/auth');
    }
  }, [user, authLoading, navigate]);

  const { data: profile, isLoading: profileLoading, isError: profileFailed, refetch: refetchProfile } = useQuery({
    ...PERMISSION_GATE, // CP20.1: re-checked on every visit, never kept after
    queryKey: ['public-profile', userId, user?.id],
    queryFn: () => fetchPublicProfile(userId!),
    enabled: !!userId,
  });

  const { data: followStatus } = useQuery({
    ...PERMISSION_GATE,
    queryKey: ['follow-status', user?.id, userId],
    queryFn: () => fetchFollowStatus(user!.id, userId!),
    enabled: !!user && !!userId && user.id !== userId,
  });

  const isOwnProfile = user?.id === userId;
  const canViewRestaurants = !!profile && (isOwnProfile || !profile.is_private || followStatus === 'accepted');

  const { data: restaurants = [], isLoading: restaurantsLoading, isError: restaurantsFailed, refetch: refetchRestaurants } = useQuery({
    ...PERMISSION_GATE, // CP20.1: re-checked on every visit, never kept after
    queryKey: ['public-restaurants', userId, user?.id],
    queryFn: () => fetchPublicRestaurants(userId!),
    enabled: !!userId && canViewRestaurants,
  });

  const { data: profileFolders = [] } = useQuery({
    ...PERMISSION_GATE,
    queryKey: ['public-folders', userId, user?.id],
    queryFn: () => fetchPublicFolders(userId!),
    enabled: !!userId && canViewRestaurants,
  });

  const restaurantsWithFolders = useMemo(
    () =>
      restaurants.map((r) => ({
        ...r,
        folders: profileFolders.filter((f) => (r.folder_ids || []).includes(f.id)),
      })),
    [restaurants, profileFolders],
  );

  // Same privacy math as restaurants (owner/public/accepted-follower), now
  // mirrored in the custom_lists RLS policies too - reusing canViewRestaurants
  // here since the underlying rule is identical, not restaurant-specific.
  const canViewLists = canViewRestaurants;

  const { data: publicLists = [], isLoading: listsLoading, isError: listsFailed, refetch: refetchLists } = useQuery({
    ...PERMISSION_GATE, // CP20.1: re-checked on every visit, never kept after
    queryKey: ['public-lists', userId, user?.id],
    queryFn: () => fetchPublicLists(userId!),
    enabled: !!userId && canViewLists && contentTab === 'lists',
  });

  const invalidateFollow = () => {
    queryClient.invalidateQueries({ queryKey: ['follow-status', user?.id, userId] });
    queryClient.invalidateQueries({ queryKey: ['following', user?.id] });
  };

  const handleFollow = async () => {
    if (!user || !userId) return;
    const { error } = await supabase.from('follows').insert({
      follower_id: user.id,
      following_id: userId,
    });
    if (error) {
      toast.error('Failed to follow user');
    } else {
      toast.success(profile?.is_private ? 'Follow request sent' : 'Now following!');
      void hapticSuccess();
      invalidateFollow();
    }
  };

  const handleUnfollow = async () => {
    if (!user || !userId) return;
    const { error } = await supabase
      .from('follows')
      .delete()
      .eq('follower_id', user.id)
      .eq('following_id', userId);
    if (error) {
      toast.error('Failed to unfollow user');
    } else {
      toast.success('Unfollowed');
      invalidateFollow();
    }
  };

  const statusFilteredRestaurants = restaurantsWithFolders.filter((r) => r.status === statusFilter);
  const { typeFilter, setTypeFilter, sortBy, setSortBy, availableTypes, filteredSorted: filteredRestaurants } =
    useRestaurantListControls(statusFilteredRestaurants);
  const [viewMode, setViewMode] = useViewMode('public-profile');
  const [detailRestaurant, setDetailRestaurant] = useState<DetailRestaurant | null>(null);

  // CP20: someone else's profile depends on their privacy and blocks, so any failed read (including a
  // background refresh) shows the failure instead of what was loaded before - never "User not found".
  if (authLoading || profileLoading || profileFailed) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <main className="container py-4 sm:py-8 px-4 sm:px-6 lg:px-8 max-w-3xl">
          {profileFailed ? <LoadFailure what="this profile" onRetry={() => void refetchProfile()} /> : <ProfileSkeleton />}
        </main>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <main className="container py-8 px-4 text-center">
          <h1 className="type-section mb-2">User not found</h1>
          <Button variant="outline" onClick={() => navigate(-1)}>
            <ArrowLeft className="h-4 w-4 mr-2" /> Go back
          </Button>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main className="container py-4 sm:py-8 px-4 sm:px-6 lg:px-8 max-w-3xl">
        <Link
          to="/explore"
          className="inline-flex min-h-11 items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors mb-2"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Explore
        </Link>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-4">
            <AnimalAvatar
              emoji={profile.avatar_emoji}
              color={profile.avatar_color}
              className={`h-16 w-16 ${
                hasPassportFrame ? 'ring-2 ring-primary ring-offset-2 ring-offset-background' : ''
              }`}
              emojiClassName="text-3xl"
            />
            <div>
              <h1 className="type-title">
                {profile.display_name || profile.username}
              </h1>
              {profile.username && (
                <p className="text-sm text-muted-foreground">@{profile.username}</p>
              )}
              {userId && <PassportBadge userId={userId} className="mt-1.5" />}
              {profile.bio && <p className="text-sm mt-1 max-w-md">{profile.bio}</p>}
            </div>
          </div>

          {!isOwnProfile && (
            <div className="flex items-center gap-1">
              {followStatus === 'accepted' ? (
                <Button variant="outline" onClick={handleUnfollow}>
                  <UserMinus className="h-4 w-4 mr-2" /> Unfollow
                </Button>
              ) : followStatus === 'pending' ? (
                <Button variant="outline" disabled>
                  <Clock className="h-4 w-4 mr-2" /> Requested
                </Button>
              ) : (
                <Button onClick={handleFollow}>
                  <UserPlus className="h-4 w-4 mr-2" /> Follow
                </Button>
              )}
              {/* Report/block sits directly on the profile it applies to.
                  After a block the viewer is sent home, since the block
                  immediately hides everything this page renders. */}
              <UserSafetyMenu
                userId={userId!}
                displayName={profile.display_name || profile.username}
                contentType="user"
                onBlocked={() => navigate('/explore', { replace: true })}
              />
            </div>
          )}
        </div>

        {!canViewRestaurants ? (
          <div className="text-center py-16 bg-card rounded-xl">
            <Lock className="h-10 w-10 mx-auto text-muted-foreground/50 mb-3" />
            <h3 className="text-lg font-medium mb-1">This account is private</h3>
            <p className="text-muted-foreground text-sm">
              Follow {profile.display_name || profile.username} to see their lists.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <Tabs value={contentTab} onValueChange={(v) => setContentTab(v as 'restaurants' | 'lists')}>
              <TabsList>
                <TabsTrigger value="restaurants">Restaurants</TabsTrigger>
                <TabsTrigger value="lists">Lists</TabsTrigger>
              </TabsList>
            </Tabs>

            {contentTab === 'restaurants' ? (
              restaurantsLoading ? (
                viewMode === 'list' ? <RowsSkeleton rows={4} /> : <CardGridSkeleton count={4} />
              ) : restaurantsFailed ? (
                <LoadFailure what="their places" onRetry={() => void refetchRestaurants()} />
              ) : restaurants.length === 0 ? (
                <div className="text-center py-16 bg-card rounded-xl">
                  <p className="text-muted-foreground">No restaurants added yet.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Tabs value={statusFilter} onValueChange={(v) => setStatusFilter(v as 'went_to' | 'to_go')}>
                      <TabsList>
                        <TabsTrigger value="went_to" className="gap-1.5">
                          <Check className="h-3.5 w-3.5" /> Been There
                        </TabsTrigger>
                        <TabsTrigger value="to_go" className="gap-1.5">
                          <Clock className="h-3.5 w-3.5" /> To Go
                        </TabsTrigger>
                      </TabsList>
                    </Tabs>

                    <RestaurantListToolbar
                      availableTypes={availableTypes}
                      typeFilter={typeFilter}
                      onTypeFilterChange={setTypeFilter}
                      sortBy={sortBy}
                      onSortByChange={setSortBy}
                      viewMode={viewMode}
                      onViewModeChange={setViewMode}
                    />
                  </div>

                  {filteredRestaurants.length === 0 ? (
                    <div className="text-center py-12 bg-card rounded-xl">
                      <p className="text-muted-foreground">
                        {statusFilteredRestaurants.length === 0
                          ? statusFilter === 'went_to'
                            ? 'No places marked as Been There yet'
                            : 'No places on their To Go list'
                          : 'No restaurants match your filters'}
                      </p>
                    </div>
                  ) : viewMode === 'list' ? (
                    <div className="border-t border-border/70">
                      {filteredRestaurants.map((restaurant) => (
                        <RestaurantListRow
                          key={restaurant.id}
                          restaurant={restaurant}
                          onOpenDetail={() => setDetailRestaurant(restaurant)}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {filteredRestaurants.map((restaurant) => (
                        <RestaurantCard key={restaurant.id} restaurant={restaurant} />
                      ))}
                    </div>
                  )}
                </div>
              )
            ) : listsLoading ? (
              <RowsSkeleton rows={4} />
            ) : listsFailed ? (
              <LoadFailure what="their lists" onRetry={() => void refetchLists()} />
            ) : publicLists.length === 0 ? (
              <div className="text-center py-16 bg-card rounded-xl">
                <p className="text-muted-foreground">No lists yet.</p>
              </div>
            ) : (
              <div className="grid gap-3 sm:gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                {publicLists.map((list) => (
                  <Card
                    key={list.id}
                    interactive
                    className="overflow-hidden"
                    onClick={() => navigate(`/u/${userId}/lists/${list.id}`)}
                  >
                    <div className="h-1.5" style={{ backgroundColor: list.color }} />
                    <CardContent className="p-4 flex items-center gap-3">
                      <div
                        className="w-11 h-11 rounded-lg flex items-center justify-center text-xl shrink-0"
                        style={{ backgroundColor: `${list.color}22` }}
                      >
                        {list.icon || <ListChecks className="h-5 w-5 text-muted-foreground" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium truncate">{list.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {list.item_count} item{list.item_count === 1 ? '' : 's'}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      <RestaurantDetailDialog
        restaurant={detailRestaurant}
        onOpenChange={(open) => !open && setDetailRestaurant(null)}
      />
    </div>
  );
}
