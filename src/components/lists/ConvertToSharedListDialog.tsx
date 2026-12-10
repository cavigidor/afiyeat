import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { AnimalAvatar } from '@/components/shared/AnimalAvatar';

import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import type { FollowingProfile } from '@/hooks/useFollowing';
import type { CustomList } from './CreateListDialog';
import type { CustomListItem } from './AddCustomListItemDialog';
import type { ManagedListStatus } from '@/hooks/useListStatusManagement';
import { getPriceSortValue, getRatingSortValue } from '@/lib/customListValues';
import { Spinner } from '@/components/ui/spinner';
import { Checkbox } from '@/components/ui/checkbox';
import { errorMessage } from '@/lib/utils';
import type { ManagedListType } from '@/hooks/useListTypeManagement';
import { fetchSharedList, type StatusMeaning } from '@/lib/sharedLists';
import { uploadSharedListPhotos } from '@/lib/photoUpload';
import { extractStoragePath } from '@/lib/storage';

// The CP15.1 tables aren't in the generated types until they exist.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabase as unknown as { from: (t: string) => any };

interface ConvertToSharedListDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  list: CustomList;
  items: CustomListItem[];
  // Used only to map each item onto shared_list_items' fixed to_go/went_to
  // status - the last status by sort_order is treated as the "done"
  // equivalent, since shared lists weren't part of the custom-statuses
  // redesign and still use a fixed two-status model.
  statuses: ManagedListStatus[];
  /** CP15.1: the list's categories, copied to the shared list. */
  types?: ManagedListType[];
  following: FollowingProfile[];
  onSuccess: (newListId: string) => void;
}

// Creates a brand new shared list from a personal list; the original is never changed. CP15.1: when the
// database has shared-list customization, the new list also gets this list's icon, fields, statuses (the
// last one counts as done, as before) and categories, and every item keeps its status and categories.
// What's personal is never copied without saying so: notes and photos only when ticked below, and the
// owner-only item details (preset fields) never.
export function ConvertToSharedListDialog({
  open,
  onOpenChange,
  list,
  items,
  statuses,
  types = [],
  following,
  onSuccess,
}: ConvertToSharedListDialogProps) {
  const { user } = useAuth();
  const [name, setName] = useState(list.name);
  const sortedStatuses = [...statuses].sort((a, b) => {
    const ao = a.sort_order ?? Number.MAX_SAFE_INTEGER;
    const bo = b.sort_order ?? Number.MAX_SAFE_INTEGER;
    return ao - bo;
  });
  const lastStatusId = sortedStatuses[sortedStatuses.length - 1]?.id;
  const [friendId, setFriendId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copyNotes, setCopyNotes] = useState(false);
  const [copyPhotos, setCopyPhotos] = useState(false);
  const withNotes = items.filter((i) => i.notes?.trim()).length;
  const photoCount = items.reduce((n, i) => n + (i.images?.length ?? 0), 0);

  const reset = () => {
    setName(list.name);
    setFriendId(null);
    setCopyNotes(false);
    setCopyPhotos(false);
  };

  const handleSubmit = async () => {
    if (!user) return;
    if (!name.trim()) {
      toast.error('Give the shared list a name');
      return;
    }
    if (!friendId) {
      toast.error('Pick a friend to share with');
      return;
    }

    setLoading(true);
    try {
      const { data: sharedList, error: listError } = await supabase
        .from('shared_lists')
        .insert({ name: name.trim(), user_a: user.id, user_b: friendId })
        .select()
        .single();
      if (listError) throw listError;

      // CP15.1: carry the list's setup over when the database supports it (statuses were seeded for the new list).
      const created = await fetchSharedList(sharedList.id).catch(() => null);
      const v2 = !!created?.list.v2;
      const statusMap = new Map<string, string>();
      const typeMap = new Map<string, string>();
      if (v2 && created) {
        await db().from('shared_lists').update({
          icon: list.icon, color: list.color, show_location: list.show_location, show_price: list.show_price,
          show_rating: list.show_rating, show_notes: list.show_notes, show_photos: list.show_photos,
        }).eq('id', sharedList.id);
        const meaningOf = (id: string): StatusMeaning => (id === lastStatusId && sortedStatuses.length > 1 ? 'done' : 'wish');
        const rows = sortedStatuses.map((st, i) => ({ id: crypto.randomUUID(), list_id: sharedList.id, user_id: user.id, name: st.name, meaning: meaningOf(st.id), sort_order: i }));
        rows.forEach((r, i) => statusMap.set(sortedStatuses[i].id, r.id));
        if (rows.length) {
          const { error } = await db().from('shared_list_statuses').insert(rows);
          if (error) throw error;
          // The seeded To Go / Been There go, except one still needed for "done" when this list has none.
          const hasDone = rows.some((r) => r.meaning === 'done');
          const seeded = created.statuses.filter((st) => !hasDone ? st.meaning !== 'done' : true).map((st) => st.id);
          if (seeded.length) await db().from('shared_list_statuses').delete().in('id', seeded);
        }
        const typeRows = types.map((t, i) => ({ id: crypto.randomUUID(), list_id: sharedList.id, user_id: user.id, name: t.name, color: t.color, icon: t.icon ?? null, sort_order: t.sort_order ?? i }));
        typeRows.forEach((r, i) => typeMap.set(types[i].id, r.id));
        if (typeRows.length) {
          const { error } = await db().from('shared_list_types').insert(typeRows);
          if (error) throw error;
        }
      }

      const ids = new Map<string, string>();
      if (items.length > 0) {
        const rows = items.map((item) => {
          const id = crypto.randomUUID();
          ids.set(item.id, id);
          const done = !!lastStatusId && item.status_id === lastStatusId && sortedStatuses.length > 1;
          return {
            id,
            list_id: sharedList.id,
            added_by: user.id,
            name: item.name,
            address: item.address,
            latitude: item.latitude,
            longitude: item.longitude,
            apple_place_id: item.apple_place_id ?? null,
            status: done ? 'went_to' : 'to_go',
            ...(v2 && item.status_id && statusMap.has(item.status_id) ? { status_id: statusMap.get(item.status_id) } : {}),
            ...(v2 ? { type_ids: (item.type_ids ?? []).map((t) => typeMap.get(t)).filter(Boolean) } : {}),
            // Only the structured price/rating columns carry over - manual-entry values aren't guaranteed to
            // fall inside shared_list_items' 1-4 / 0-10 check constraints, so those are left blank.
            rating: list.rating_mode === 'manual' ? null : getRatingSortValue(item, list),
            price_level: list.price_mode === 'manual' ? null : getPriceSortValue(item, list),
            // Personal notes are shared only when the owner chose to.
            notes: copyNotes ? item.notes : null,
          };
        });
        const { error: itemsError } = await db().from('shared_list_items').insert(rows);
        if (itemsError) throw itemsError;
      }

      // Photos, only when chosen: copied into the shared list's private storage (the originals stay).
      let photosFailed = 0;
      if (copyPhotos && v2) {
        for (const item of items) {
          const newId = ids.get(item.id);
          const imgs = (item.images ?? []).slice(0, 5);
          if (!newId || imgs.length === 0) continue;
          const files: File[] = [];
          for (const img of imgs) {
            const ref = extractStoragePath(img.image_url);
            const got = ref ? await supabase.storage.from(ref.bucket).download(ref.path) : null;
            if (got?.data) files.push(new File([got.data], ref!.path.split('/').pop() || 'photo.jpg', { type: got.data.type || 'image/jpeg' }));
            else photosFailed++;
          }
          if (files.length) photosFailed += (await uploadSharedListPhotos(user.id, sharedList.id, newId, files)).failed;
        }
      }

      const notCopied = photoCount > 0 && (!copyPhotos || !v2);
      toast.success(
        photosFailed
          ? `Shared list created. ${photosFailed} photo${photosFailed === 1 ? '' : 's'} couldn’t be copied. Your original list is unchanged.`
          : notCopied
            ? 'Shared list created. Photos stayed on your list only. Your original list is unchanged.'
            : 'Shared list created! Your original list is unchanged.',
      );
      reset();
      onOpenChange(false);
      onSuccess(sharedList.id);
    } catch (error) {
      toast.error(errorMessage(error, 'Failed to create shared list'));
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-[450px]">
        <DialogHeader>
          <DialogTitle>Make a Shared List</DialogTitle>
          <DialogDescription>
            Creates a new shared list with a friend from "{list.name}": its items, statuses and categories.
            You'll both be able to add, edit and comment - your original list stays as it is.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>List name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>

          <div className="space-y-2">
            <Label>Share with</Label>
            {following.length === 0 ? (
              <p className="text-sm text-muted-foreground py-2">
                Follow someone first to share a list with them.
              </p>
            ) : (
              <div className="max-h-[260px] overflow-y-auto space-y-1 rounded-md border p-1">
                {following.map((profile) => (
                  <button
                    key={profile.id}
                    type="button"
                    onClick={() => setFriendId(profile.user_id)}
                    className={`w-full flex items-center gap-3 p-2 rounded-md transition-colors text-left ${
                      friendId === profile.user_id ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
                    }`}
                  >
                    <AnimalAvatar emoji={profile.avatar_emoji} color={profile.avatar_color} className="h-8 w-8" />
                    <span className="font-medium truncate">
                      {profile.display_name || profile.username}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {(withNotes > 0 || photoCount > 0) && (
            <div className="space-y-2 rounded-xl border p-3">
              <p className="text-sm font-medium">Also share</p>
              {withNotes > 0 && (
                <label className="flex min-h-[44px] items-center gap-3 text-sm">
                  <Checkbox checked={copyNotes} onCheckedChange={(v) => setCopyNotes(v === true)} aria-label="Copy notes" />
                  <span>Notes on {withNotes} item{withNotes === 1 ? '' : 's'} <span className="text-muted-foreground">(your friend will see them)</span></span>
                </label>
              )}
              {photoCount > 0 && (
                <label className="flex min-h-[44px] items-center gap-3 text-sm">
                  <Checkbox checked={copyPhotos} onCheckedChange={(v) => setCopyPhotos(v === true)} aria-label="Copy photos" />
                  <span>{photoCount} photo{photoCount === 1 ? '' : 's'} <span className="text-muted-foreground">(copied, private to the two of you)</span></span>
                </label>
              )}
              <p className="text-xs text-muted-foreground">Your private item details are never copied.</p>
            </div>
          )}

          <Button className="w-full" onClick={handleSubmit} disabled={loading}>
            {loading && <Spinner className="mr-2 h-4 w-4 animate-spin" />}
            Create Shared List
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
