import { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@/lib/screenQuery';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Navbar } from '@/components/layout/Navbar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { AnimalAvatar } from '@/components/shared/AnimalAvatar';
import { ANIMAL_AVATARS, type AnimalAvatarPreset } from '@/lib/animalAvatars';
import { Card, CardContent } from '@/components/ui/card';
import { SettingsGroup, SettingsRow } from '@/components/ui/settings-group';
import { GuestProfileSetting } from '@/components/guest/GuestVisibilitySettings';
import { Switch } from '@/components/ui/switch';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormDescription,
} from '@/components/ui/form';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { Pencil, Save, LogOut, Lock, Check, X, UserPlus, Trash2, Stamp, LifeBuoy, Sparkles } from 'lucide-react';
import { buildLabel } from '@/lib/buildInfo';
import { NotificationSettingsCard } from '@/components/shared/NotificationSettingsCard';
import { SignInMethodsCard } from '@/components/auth/SignInMethodsCard';
import { useAccountDeletion } from '@/components/auth/useAccountDeletion';
import { LoadFailure, ProfileSkeleton, StaleNotice, StatValue, RowsSkeleton } from '@/components/loading/LoadStates';
import { BlockedAccountsCard } from '@/components/moderation/BlockedAccountsCard';
import { PassportBadge } from '@/components/passport/PassportBadge';
import { ProfileAchievements } from '@/components/achievements/ProfileAchievements';
import { ProfilePassport } from '@/components/achievements/ProfilePassport';
import { toast } from 'sonner';
import { blockedByContentFilter } from '@/lib/contentFilter';
import { Spinner } from '@/components/ui/spinner';
import { usePendingRequests } from '@/lib/followRequests';

const profileSchema = z.object({
  username: z.string().min(3, 'Username must be at least 3 characters').max(20),
  display_name: z.string().max(50).optional(),
  bio: z.string().max(160).optional(),
  is_private: z.boolean(),
});

type ProfileValues = z.infer<typeof profileSchema>;

interface ProfileData {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_emoji: string;
  avatar_color: string;
  bio: string | null;
  is_private: boolean;
}

interface FollowUser {
  id: string;
  user_id: string;
  username: string | null;
  display_name: string | null;
  avatar_emoji: string;
  avatar_color: string;
}

async function fetchProfileFor(userId: string): Promise<ProfileData> {
  const { data, error } = await supabase.from('profiles').select('*').eq('user_id', userId).single();
  if (error) throw error;
  return data;
}

async function fetchStatsFor(userId: string) {
  const [restaurantsRes, followingRes, followersRes, pendingRes] = await Promise.all([
    supabase.from('restaurants').select('id', { count: 'exact', head: true }).eq('user_id', userId),
    supabase.from('follows').select('id', { count: 'exact', head: true }).eq('follower_id', userId).eq('status', 'accepted'),
    supabase.from('follows').select('id', { count: 'exact', head: true }).eq('following_id', userId).eq('status', 'accepted'),
    supabase.from('follows').select('id', { count: 'exact', head: true }).eq('following_id', userId).eq('status', 'pending'),
  ]);

  // CP20: a failed count is a failure, never a 0.
  const failed = [restaurantsRes, followingRes, followersRes, pendingRes].find((r) => r.error);
  if (failed?.error) throw failed.error;
  return {
    restaurants: restaurantsRes.count || 0,
    following: followingRes.count || 0,
    followers: followersRes.count || 0,
    pending: pendingRes.count || 0,
  };
}

async function fetchFollowersFor(userId: string): Promise<FollowUser[]> {
  const { data: followsData, error } = await supabase
    .from('follows')
    .select('follower_id')
    .eq('following_id', userId)
    .eq('status', 'accepted');

  if (error) throw error;
  if (!followsData || followsData.length === 0) return [];

  const followerIds = followsData.map((f) => f.follower_id);
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, user_id, username, display_name, avatar_emoji, avatar_color')
    .in('user_id', followerIds);

  return profiles || [];
}

async function fetchFollowingListFor(userId: string): Promise<FollowUser[]> {
  const { data: followsData, error } = await supabase
    .from('follows')
    .select('following_id')
    .eq('follower_id', userId)
    .eq('status', 'accepted');

  if (error) throw error;
  if (!followsData || followsData.length === 0) return [];

  const followingIds = followsData.map((f) => f.following_id);
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, user_id, username, display_name, avatar_emoji, avatar_color')
    .in('user_id', followingIds);

  return profiles || [];
}

export default function Profile() {
  const { user, loading: authLoading, signOut } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [followersDialogOpen, setFollowersDialogOpen] = useState(false);
  const [followingDialogOpen, setFollowingDialogOpen] = useState(false);
  const [requestsDialogOpen, setRequestsDialogOpen] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  const { data: profile, isLoading: profileLoading, isError: profileFailed, refetch: refetchProfile } = useQuery({
    queryKey: ['profile', user?.id],
    queryFn: () => fetchProfileFor(user!.id),
    enabled: !!user,
  });

  const form = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      username: '',
      display_name: '',
      bio: '',
      is_private: false,
    },
  });

  // Sync the form once the profile loads (or changes underneath us).
  useEffect(() => {
    if (profile) {
      form.reset({
        username: profile.username || '',
        display_name: profile.display_name || '',
        bio: profile.bio || '',
        is_private: profile.is_private || false,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate('/auth');
    }
  }, [user, authLoading, navigate]);

  const statsQuery = useQuery({
    queryKey: ['profile-stats', user?.id],
    queryFn: () => fetchStatsFor(user!.id),
    enabled: !!user,
  });
  const stats = statsQuery.data ?? { restaurants: 0, following: 0, followers: 0, pending: 0 };
  const statsKnown = !!statsQuery.data;

  const { data: pendingRequests = [] } = usePendingRequests(user?.id, stats.pending > 0);

  const { data: followers = [], isLoading: followersLoading } = useQuery({
    queryKey: ['followers', user?.id],
    queryFn: () => fetchFollowersFor(user!.id),
    enabled: !!user && followersDialogOpen,
  });

  const { data: following = [], isLoading: followingLoading } = useQuery({
    queryKey: ['following', user?.id],
    queryFn: () => fetchFollowingListFor(user!.id),
    enabled: !!user && followingDialogOpen,
  });

  const invalidate = (key: string) => queryClient.invalidateQueries({ queryKey: [key, user?.id] });

  const handleSelectAvatar = async (preset: AnimalAvatarPreset) => {
    if (!user || !profile) return;

    setSavingAvatar(true);
    const { error } = await supabase
      .from('profiles')
      .update({ avatar_emoji: preset.emoji, avatar_color: preset.color })
      .eq('id', profile.id);
    setSavingAvatar(false);

    if (error) {
      toast.error(error.message || 'Failed to update avatar');
      return;
    }

    queryClient.setQueryData<ProfileData>(['profile', user.id], (prev) =>
      prev ? { ...prev, avatar_emoji: preset.emoji, avatar_color: preset.color } : prev,
    );
    // Shared cache key with Navbar's own-avatar query, so the menu avatar
    // updates immediately instead of waiting on its own refetch.
    queryClient.setQueryData(['profile-avatar', user.id], {
      avatar_emoji: preset.emoji,
      avatar_color: preset.color,
    });
    setAvatarPickerOpen(false);
    toast.success('Avatar updated!');
  };

  const onSubmit = async (values: ProfileValues) => {
    if (!profile) return;
    // Name, username and bio are shown to everyone who finds this profile.
    if (blockedByContentFilter(values.username, values.display_name, values.bio)) return;

    setSaving(true);
    const { error } = await supabase
      .from('profiles')
      .update({
        username: values.username,
        display_name: values.display_name || null,
        bio: values.bio || null,
        is_private: values.is_private,
      })
      .eq('id', profile.id);

    if (error) {
      if (error.code === '23505') {
        toast.error('This username is already taken');
      } else {
        toast.error(error.message || 'Failed to update profile');
      }
    } else {
      queryClient.setQueryData<ProfileData>(['profile', user?.id], (prev) =>
        prev
          ? {
              ...prev,
              username: values.username,
              display_name: values.display_name || null,
              bio: values.bio || null,
              is_private: values.is_private,
            }
          : prev,
      );
      toast.success('Profile updated!');
    }
    setSaving(false);
  };

  const handleAcceptRequest = async (requestId: string) => {
    const { error } = await supabase
      .from('follows')
      .update({ status: 'accepted' })
      .eq('id', requestId);

    if (error) {
      toast.error('Failed to accept request');
    } else {
      toast.success('Request accepted!');
      invalidate('pending-requests');
      invalidate('profile-stats');
    }
  };

  const handleRejectRequest = async (requestId: string) => {
    const { error } = await supabase
      .from('follows')
      .delete()
      .eq('id', requestId);

    if (error) {
      toast.error('Failed to reject request');
    } else {
      toast.success('Request rejected');
      invalidate('pending-requests');
    }
  };

  const handleRemoveFollower = async (followerUserId: string) => {
    if (!user) return;

    const { error } = await supabase
      .from('follows')
      .delete()
      .eq('follower_id', followerUserId)
      .eq('following_id', user.id);

    if (error) {
      toast.error('Failed to remove follower');
    } else {
      toast.success('Follower removed');
      invalidate('followers');
      invalidate('profile-stats');
    }
  };

  const handleUnfollow = async (followingUserId: string) => {
    if (!user) return;

    const { error } = await supabase
      .from('follows')
      .delete()
      .eq('follower_id', user.id)
      .eq('following_id', followingUserId);

    if (error) {
      toast.error('Failed to unfollow');
    } else {
      toast.success('Unfollowed');
      invalidate('following');
      invalidate('profile-stats');
    }
  };

  // Accounts with Sign in with Apple are asked to confirm with Apple so
  // Afiyeat's Apple authorization is revoked too (see useAccountDeletion).
  const accountDeletion = useAccountDeletion(async () => {
    toast.success('Your account has been deleted.');
    await signOut();
    navigate('/');
  });

  const handleDeleteAccount = async () => {
    setDeletingAccount(true);
    const deleted = await accountDeletion.run('delete');
    if (!deleted) setDeletingAccount(false);
  };

  // CP20: the page's frame with its shape while loading. If the profile can't be loaded, an error -
  // never an empty, editable form that could overwrite the real one.
  if (authLoading || profileLoading || (profileFailed && !profile)) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <main className="container py-4 sm:py-8 px-4 sm:px-6 lg:px-8 max-w-2xl">
          <h1 className="type-page-title mb-4 sm:mb-6">Profile</h1>
          {profileFailed && !profile ? <LoadFailure what="your profile" onRetry={() => void refetchProfile()} /> : <ProfileSkeleton />}
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main className="container py-4 sm:py-8 px-4 sm:px-6 lg:px-8 max-w-2xl">
        <h1 className="type-page-title mb-4 sm:mb-6">Profile</h1>

        <div className="space-y-6">
        {/* Pending Requests Banner */}
        {pendingRequests.length > 0 && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-accent px-4 py-3">
            <div className="flex min-w-0 items-center gap-2 text-accent-foreground">
              <UserPlus className="h-5 w-5 shrink-0" aria-hidden />
              <span className="type-item-name">
                {pendingRequests.length} pending follow request{pendingRequests.length > 1 ? 's' : ''}
              </span>
            </div>
            <Button size="sm" onClick={() => setRequestsDialogOpen(true)}>
              Review
            </Button>
          </div>
        )}

        {statsQuery.isError && (
          <StaleNotice onRetry={() => void statsQuery.refetch()} message={statsKnown ? undefined : 'Couldn’t load your counts.'} />
        )}
        {/* CP16: who you are, open on the page - avatar, milestone and counts. */}
        <section aria-label="Your profile" className="flex flex-col items-center gap-4 sm:flex-row sm:gap-6">
          <div className="flex flex-col items-center gap-2 shrink-0">
            <div className="relative">
              <AnimalAvatar
                emoji={profile?.avatar_emoji}
                color={profile?.avatar_color}
                className="h-20 w-20 sm:h-24 sm:w-24"
                emojiClassName="text-4xl sm:text-5xl"
              />
              <button
                type="button"
                onClick={() => setAvatarPickerOpen(true)}
                className="group absolute -bottom-2 -right-2 inline-flex h-11 w-11 items-center justify-center rounded-full active-press"
                aria-label="Change avatar"
              >
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border-2 border-background bg-primary text-primary-foreground transition-colors group-hover:bg-primary/90">
                  <Pencil className="h-3.5 w-3.5" />
                </span>
              </button>
            </div>
            {/* Your own milestone, as others see it on your profile. */}
            {user && <PassportBadge userId={user.id} />}
          </div>
          <div className="flex gap-2 sm:gap-4">
            <div className="flex min-h-11 min-w-[4.5rem] flex-col items-center justify-center text-center">
              <div className="text-xl font-semibold tabular-nums"><StatValue known={statsKnown} value={stats.restaurants} /></div>
              <div className="type-meta">Restaurants</div>
            </div>
            <button
              type="button"
              className="flex min-h-11 min-w-[4.5rem] flex-col items-center justify-center rounded-lg text-center transition-colors hover:bg-muted/60 active-press"
              onClick={() => setFollowingDialogOpen(true)}
            >
              <div className="text-xl font-semibold tabular-nums"><StatValue known={statsKnown} value={stats.following} /></div>
              <div className="type-meta">Following</div>
            </button>
            <button
              type="button"
              className="flex min-h-11 min-w-[4.5rem] flex-col items-center justify-center rounded-lg text-center transition-colors hover:bg-muted/60 active-press"
              onClick={() => setFollowersDialogOpen(true)}
            >
              <div className="text-xl font-semibold tabular-nums"><StatValue known={statsKnown} value={stats.followers} /></div>
              <div className="type-meta">Followers</div>
            </button>
          </div>
        </section>

        <section aria-label="Profile details" className="space-y-1.5">
          <h2 className="type-label px-1">Profile details</h2>
          <Card>
            <CardContent className="pt-4 sm:pt-5">
                <Form {...form}>
                  <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                    <FormField
                      control={form.control}
                      name="username"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Username</FormLabel>
                          <FormControl>
                            <Input placeholder="foodlover123" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="display_name"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Display Name</FormLabel>
                          <FormControl>
                            <Input placeholder="Your Name" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="bio"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Bio</FormLabel>
                          <FormControl>
                            <Textarea
                              placeholder="Tell us about your food adventures..."
                              className="resize-none"
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="is_private"
                      render={({ field }) => (
                        <FormItem className="flex flex-row items-center justify-between gap-3 rounded-lg bg-muted/60 px-4 py-3">
                          <div className="space-y-0.5">
                            <FormLabel className="type-item-name flex items-center gap-2">
                              <Lock className="h-4 w-4" />
                              Private Profile
                            </FormLabel>
                            <FormDescription>
                              When enabled, people must request to follow you
                            </FormDescription>
                          </div>
                          <FormControl>
                            <Switch
                              checked={field.value}
                              onCheckedChange={field.onChange}
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                    {/* CP17: saved at once, separately from this form. */}
                    <GuestProfileSetting isPrivate={!!profile?.is_private} />
                    <div className="flex gap-3">
                      <Button type="submit" disabled={saving} className="w-full sm:w-auto">
                        {saving ? (
                          <Spinner className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        Save Changes
                      </Button>
                    </div>
                  </form>
                </Form>
            </CardContent>
          </Card>
        </section>

        {/* Yours: CP13 My Passport (your statistics) and CP6 Achievements - both private - and the
            separate referral programme (the "Afiyeat Passport" of invite stamps). */}
        <SettingsGroup title="You">
          <ProfilePassport />
          <ProfileAchievements />
          <SettingsRow
            icon={<Stamp />}
            label="Invite friends"
            detail="Afiyeat Passport: collect a stamp for each friend who joins."
            onClick={() => navigate('/passport')}
          />
        </SettingsGroup>

        <NotificationSettingsCard />

        <SignInMethodsCard />

        <BlockedAccountsCard />

        {/* CP7: private suggestions for the team; Help & Support is the visible contact route Apple asks
            apps with user content to publish. */}
        <SettingsGroup title="Afiyeat">
          <SettingsRow icon={<Sparkles />} label="Shape Afiyeat" detail="Help us decide what to build next." onClick={() => navigate('/shape-afiyeat')} />
          <SettingsRow icon={<LifeBuoy />} label="Help & Support" detail="Contact us, report a problem, privacy and terms" onClick={() => navigate('/support')} />
        </SettingsGroup>

        <SettingsGroup title="Account">
          <SettingsRow
            icon={<LogOut />}
            label="Log Out"
            chevron={false}
            onClick={async () => {
              await signOut();
              navigate('/');
            }}
          />
        </SettingsGroup>

        <section aria-label="Danger Zone" className="space-y-1.5">
          <h2 className="type-label px-1 text-destructive">Danger Zone</h2>
          <div className="rounded-xl border border-destructive/30 bg-card p-4">
            <p className="type-body text-muted-foreground mb-3">
              Permanently delete your account and all your data - restaurants, lists, recipes,
              photos, and shared lists. This can't be undone.
            </p>
            <Button
              type="button"
              variant="outline"
              className="border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setDeleteAccountOpen(true)}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Delete Account
            </Button>
          </div>
        </section>
        </div>

        {/* Which build this device is actually running (see lib/buildInfo).
            Deliberately visible rather than hidden behind a debug gesture:
            when a fix "isn't showing up", this line settles in one glance
            whether the app is running the build you just installed. */}
        <p className="mt-6 text-center text-xs text-muted-foreground pb-2">
          Build {buildLabel()}
        </p>
      </main>

      <AlertDialog
        open={deleteAccountOpen}
        onOpenChange={(open) => {
          setDeleteAccountOpen(open);
          if (!open) setDeleteConfirmText('');
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes your profile, restaurants, lists, recipes, photos, and any
              lists you share with friends. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <label htmlFor="delete-confirm" className="text-sm text-muted-foreground">
              Type <span className="font-semibold text-foreground">DELETE</span> to confirm
            </label>
            <Input
              id="delete-confirm"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="DELETE"
              autoComplete="off"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingAccount}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteAccount}
              disabled={deleteConfirmText !== 'DELETE' || deletingAccount}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletingAccount ? (
                <Spinner className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4 mr-2" />
              )}
              Delete Account
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {accountDeletion.dialog}

      {/* Followers Dialog */}
      <Dialog open={followersDialogOpen} onOpenChange={setFollowersDialogOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>Followers</DialogTitle>
          </DialogHeader>
          <div className="max-h-[400px] overflow-y-auto">
            {followersLoading ? (
              <RowsSkeleton rows={4} />
            ) : followers.length === 0 ? (
              <p className="text-center py-8 text-muted-foreground">No followers yet</p>
            ) : (
              <div className="space-y-3">
                {followers.map((follower) => (
                  <div key={follower.id} className="flex items-center justify-between p-2 rounded-lg hover:bg-muted/50">
                    <div className="flex items-center gap-3">
                      <AnimalAvatar emoji={follower.avatar_emoji} color={follower.avatar_color} className="h-10 w-10" />
                      <div>
                        <p className="font-medium">{follower.display_name || follower.username}</p>
                        {follower.username && <p className="text-sm text-muted-foreground">@{follower.username}</p>}
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleRemoveFollower(follower.user_id)}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Following Dialog */}
      <Dialog open={followingDialogOpen} onOpenChange={setFollowingDialogOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>Following</DialogTitle>
          </DialogHeader>
          <div className="max-h-[400px] overflow-y-auto">
            {followingLoading ? (
              <RowsSkeleton rows={4} />
            ) : following.length === 0 ? (
              <p className="text-center py-8 text-muted-foreground">Not following anyone yet</p>
            ) : (
              <div className="space-y-3">
                {following.map((followedUser) => (
                  <div key={followedUser.id} className="flex items-center justify-between p-2 rounded-lg hover:bg-muted/50">
                    <div className="flex items-center gap-3">
                      <AnimalAvatar emoji={followedUser.avatar_emoji} color={followedUser.avatar_color} className="h-10 w-10" />
                      <div>
                        <p className="font-medium">{followedUser.display_name || followedUser.username}</p>
                        {followedUser.username && <p className="text-sm text-muted-foreground">@{followedUser.username}</p>}
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleUnfollow(followedUser.user_id)}
                    >
                      Unfollow
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Pending Requests Dialog */}
      <Dialog open={requestsDialogOpen} onOpenChange={setRequestsDialogOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>Follow Requests</DialogTitle>
          </DialogHeader>
          <div className="max-h-[400px] overflow-y-auto">
            {pendingRequests.length === 0 ? (
              <p className="text-center py-8 text-muted-foreground">No pending requests</p>
            ) : (
              <div className="space-y-3">
                {pendingRequests.map((request) => (
                  <div key={request.id} className="flex items-center justify-between p-2 rounded-lg hover:bg-muted/50">
                    <div className="flex items-center gap-3">
                      <AnimalAvatar
                        emoji={request.profile.avatar_emoji}
                        color={request.profile.avatar_color}
                        className="h-10 w-10"
                      />
                      <div>
                        <p className="font-medium">{request.profile.display_name || request.profile.username}</p>
                        {request.profile.username && <p className="text-sm text-muted-foreground">@{request.profile.username}</p>}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="icon"
                        variant="outline"
                        
                        onClick={() => handleAcceptRequest(request.id)}
                      >
                        <Check className="h-4 w-4 text-green-600" />
                      </Button>
                      <Button
                        size="icon"
                        variant="outline"
                        
                        onClick={() => handleRejectRequest(request.id)}
                      >
                        <X className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Avatar Picker */}
      <Dialog open={avatarPickerOpen} onOpenChange={setAvatarPickerOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Choose an avatar</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-5 gap-3 py-2">
            {ANIMAL_AVATARS.map((preset) => {
              const selected = profile?.avatar_emoji === preset.emoji;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectAvatar(preset)}
                  disabled={savingAvatar}
                  aria-label={preset.label}
                  className={`rounded-full transition-transform hover:scale-105 ${
                    selected ? 'ring-2 ring-primary ring-offset-2 ring-offset-background' : ''
                  }`}
                >
                  <AnimalAvatar
                    emoji={preset.emoji}
                    color={preset.color}
                    className="h-14 w-14"
                    emojiClassName="text-2xl"
                  />
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
