import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@/lib/screenQuery';
import { Globe } from 'lucide-react';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/contexts/AuthContext';
import { presetForIcon } from '@/lib/listPresets';
import {
  fetchMyGuestVisibility,
  GUEST_PRIVACY_NOTE,
  GUEST_PROFILE_SETTING,
  setGuestListVisibility,
  setGuestProfileVisibility,
  type MyGuestVisibility,
} from '@/lib/guest';

const KEY = (uid: string | undefined) => ['my-guest-visibility', uid] as const;

/** The owner's own guest switches; null when the server doesn't offer guest browsing yet. */
export function useMyGuestVisibility() {
  const { user } = useAuth();
  return useQuery({ queryKey: KEY(user?.id), queryFn: fetchMyGuestVisibility, enabled: !!user, staleTime: 30_000 });
}

function useUpdate() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return (next: (v: MyGuestVisibility) => MyGuestVisibility) =>
    queryClient.setQueryData<MyGuestVisibility | null>(KEY(user?.id), (v) => (v ? next(v) : v));
}

/**
 * Profile → "Allow people without an account to view my public profile" (CP17). Off by default, saved at
 * once (not with the profile form). Hidden until the server supports it; disabled for a private profile.
 */
export function GuestProfileSetting({ isPrivate }: { isPrivate: boolean }) {
  const { data } = useMyGuestVisibility();
  const update = useUpdate();
  const [busy, setBusy] = useState(false);
  const id = useId();
  if (!data) return null;
  const on = data.profile && !isPrivate;
  const change = async (allow: boolean) => {
    setBusy(true);
    const error = await setGuestProfileVisibility(allow);
    setBusy(false);
    if (error) { toast.error(error); return; }
    update((v) => ({ ...v, profile: allow }));
    toast.success(allow ? 'People without an account can now see your public profile' : 'Only signed-in people can see your profile now');
  };
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg bg-muted/60 px-4 py-3" data-testid="guest-profile-setting">
      <div className="min-w-0 space-y-1">
        <label htmlFor={id} className="type-item-name flex items-center gap-2">
          <Globe className="h-4 w-4 shrink-0" aria-hidden />
          {GUEST_PROFILE_SETTING}
        </label>
        <p className="type-meta">
          {isPrivate ? 'Not available while your profile is private.' : GUEST_PRIVACY_NOTE}
          {!isPrivate && ' Choose which lists in each list’s Customize → Who can see it.'}
        </p>
      </div>
      <Switch id={id} checked={on} disabled={busy || isPrivate} onCheckedChange={(v) => void change(v)} />
    </div>
  );
}

/**
 * A list's Customize → Who can see it → "Show to people without an account" (CP17). Only for a preset
 * list shown on the profile, never a shared list; needs the profile switch too. Saved at once.
 */
export function GuestListSetting({ list }: { list: { id: string; icon: string | null; visibility?: string | null } }) {
  const { data } = useMyGuestVisibility();
  const update = useUpdate();
  const [busy, setBusy] = useState(false);
  const id = useId();
  if (!data) return null;
  const eligible = (list.visibility ?? 'profile') === 'profile' && !!presetForIcon(list.icon);
  const on = data.lists.includes(list.id);
  if (!eligible && !on) {
    return <p className="type-meta px-1" data-testid="guest-list-setting">People without an account can see a list only when it’s shown on your profile.</p>;
  }
  const change = async (allow: boolean) => {
    setBusy(true);
    const error = await setGuestListVisibility(list.id, allow);
    setBusy(false);
    if (error) { toast.error(error); return; }
    update((v) => ({ ...v, lists: allow ? [...new Set([...v.lists, list.id])] : v.lists.filter((x) => x !== list.id) }));
    toast.success(allow ? 'Visible to people without an account' : 'Hidden from people without an account');
  };
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-border/80 bg-card px-4 py-3" data-testid="guest-list-setting">
      <div className="min-w-0 space-y-1">
        <label htmlFor={id} className="type-item-name flex items-center gap-2">
          <Globe className="h-4 w-4 shrink-0" aria-hidden />
          Show to people without an account
        </label>
        <p className="type-meta">
          Anyone on the internet can see this list’s name and item names - never your notes, ratings, prices, dates, places or photos.
          {!data.profile && ' Also turn on “Allow people without an account…” in Profile.'}
        </p>
      </div>
      <Switch id={id} checked={on} disabled={busy || (!eligible && !on)} onCheckedChange={(v) => void change(v)} />
    </div>
  );
}
