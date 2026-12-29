import { useRef, useState } from 'react';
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
import { Spinner } from '@/components/ui/spinner';
import { Checkbox } from '@/components/ui/checkbox';
import { errorMessage } from '@/lib/utils';
import type { StatusMeaning } from '@/lib/sharedLists';
import { uploadSharedListPhotos } from '@/lib/photoUpload';
import { parseStorageRef } from '@/lib/storage';

interface ConversionReceipt {
  listId: string;
  items: Record<string, string>;
  reused: boolean;
}

interface ConvertToSharedListDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  list: CustomList;
  items: CustomListItem[];
  statuses: ManagedListStatus[];
  following: FollowingProfile[];
  onSuccess: (newListId: string) => void;
}

const wishLabels = new Set(['to do', 'to go', 'wishlist', 'planned', 'want to do', 'want to go',
  'want to try', 'want to watch', 'want to read', 'want to visit']);
const doneLabels = new Set(['done', 'been', 'been there', 'tried', 'watched', 'read', 'visited', 'finished', 'completed']);
const otherLabels = new Set(['watching', 'reading', 'in progress']);

function conversionMeaning(status: ManagedListStatus, list: CustomList): StatusMeaning | undefined {
  if (status.meaning) return status.meaning;
  const normalize = (value: string) => value.trim().toLowerCase();
  const label = normalize(status.name);
  const wish = wishLabels.has(label) || label === normalize(list.status_todo_label);
  const done = doneLabels.has(label) || label === normalize(list.status_done_label);
  if (wish && done) return undefined;
  if (wish) return 'wish';
  if (done) return 'done';
  if (otherLabels.has(label)) return 'other';
}

async function copySelectedPhotos(userId: string, receipt: ConversionReceipt, items: CustomListItem[]) {
  let failed = 0;
  for (const item of items) {
    const target = receipt.items[item.id];
    if (!target) continue;
    for (const photo of (item.images ?? []).slice(0, 5)) {
      try {
        const ref = parseStorageRef(photo.image_url, 'custom-list-images');
        if (ref?.bucket !== 'custom-list-images' || !ref.path.startsWith(`${userId}/`)) {
          failed++;
          continue;
        }
        const { data } = await supabase.storage.from(ref.bucket).download(ref.path);
        if (!data) {
          failed++;
          continue;
        }
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${target}/${photo.id}`));
        const hex = Array.from(new Uint8Array(hash).slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('');
        const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
        const file = new File([data], ref.path.split('/').pop() || 'photo.jpg', { type: data.type });
        failed += (await uploadSharedListPhotos(userId, receipt.listId, target, [file], { photoIds: [id] })).failed;
      } catch {
        failed++;
      }
    }
  }
  return failed;
}

export function ConvertToSharedListDialog({
  open, onOpenChange, list, items, statuses, following, onSuccess,
}: ConvertToSharedListDialogProps) {
  const { user } = useAuth();
  const [name, setName] = useState(list.name);
  const [friendId, setFriendId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const working = useRef(false);
  const [copyNotes, setCopyNotes] = useState(false);
  const [copyPhotos, setCopyPhotos] = useState(false);
  const [mappings, setMappings] = useState<Record<string, StatusMeaning>>({});
  const [receipt, setReceipt] = useState<ConversionReceipt | null>(null);
  const [photoFailures, setPhotoFailures] = useState(0);
  const withNotes = list.show_notes ? items.filter((i) => i.notes?.trim()).length : 0;
  const photoCount = list.show_photos ? items.reduce((n, i) => n + Math.min(5, i.images?.length ?? 0), 0) : 0;
  const ambiguous = statuses.filter((status) => conversionMeaning(status, list) === undefined);

  const reset = () => {
    setName(list.name);
    setFriendId(null);
    setCopyNotes(false);
    setCopyPhotos(false);
    setMappings({});
    setReceipt(null);
    setPhotoFailures(0);
  };

  const openList = (id: string) => {
    reset();
    onOpenChange(false);
    onSuccess(id);
  };

  const handleSubmit = async () => {
    if (!user || working.current) return;
    if (!name.trim()) { toast.error('Give the shared list a name'); return; }
    if (!friendId) { toast.error('Pick a friend to share with'); return; }
    if (ambiguous.some((status) => !mappings[status.id])) {
      toast.error('Choose how each custom status should be shared');
      return;
    }

    working.current = true;
    setLoading(true);
    try {
      let result = receipt;
      if (!result) {
        const { data, error } = await supabase.rpc('convert_personal_to_shared_list' as never, {
          p_source: list.id, p_recipient: friendId, p_name: name.trim(),
          p_meanings: Object.fromEntries(statuses.map((status) => [status.id, mappings[status.id] ?? conversionMeaning(status, list)])),
          p_copy_notes: copyNotes,
        } as never);
        if (error) throw error;
        result = data as unknown as ConversionReceipt;
        setReceipt(result);
      }

      const failed = copyPhotos ? await copySelectedPhotos(user.id, result, items) : 0;
      setPhotoFailures(failed);
      if (failed > 0) return;
      toast.success(result.reused ? 'Opened your existing shared copy.' : 'Shared list created.');
      openList(result.listId);
    } catch (error) {
      toast.error(errorMessage(error, 'Couldn’t confirm the shared list. Try again to recover it.'));
    } finally {
      working.current = false;
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (working.current) return;
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto overscroll-contain sm:max-w-[450px]">
        <DialogHeader>
          <DialogTitle>Make a Shared List</DialogTitle>
          <DialogDescription>
            Copies items, statuses and categories from "{list.name}". You can both edit the shared copy.
            Your original list stays as it is.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>List name</Label>
            <Input disabled={loading || !!receipt} value={name} onChange={(e) => setName(e.target.value)} />
          </div>

          <div className="space-y-2">
            <Label>Share with</Label>
            {following.length === 0 ? (
              <p className="text-sm text-muted-foreground py-2">
                Follow someone first to share a list with them.
              </p>
            ) : (
              <div className="max-h-[260px] overflow-y-auto overscroll-contain space-y-1 rounded-md border p-1">
                {following.map((profile) => (
                  <button
                    key={profile.id}
                    type="button"
                    disabled={loading || !!receipt}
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

          {ambiguous.map((status) => (
            <label key={status.id} className="block space-y-1 text-sm">
              <span>Share “{status.name}” as</span>
              <select className="block h-11 w-full rounded-md border bg-background px-2"
                disabled={loading || !!receipt} value={mappings[status.id] ?? ''}
                onChange={(event) => setMappings((current) => ({ ...current, [status.id]: event.target.value as StatusMeaning }))}>
                <option value="" disabled>Choose a status</option>
                <option value="wish">Wishlist</option>
                <option value="done">Completed</option>
                <option value="other">Other</option>
              </select>
            </label>
          ))}

          {(withNotes > 0 || photoCount > 0) && (
            <div className="space-y-2 rounded-xl border p-3">
              <p className="text-sm font-medium">Also share</p>
              {withNotes > 0 && (
                <label className="flex min-h-[44px] items-center gap-3 text-sm">
                  <Checkbox disabled={loading || !!receipt} checked={copyNotes} onCheckedChange={(v) => setCopyNotes(v === true)} aria-label="Copy notes" />
                  <span>Notes on {withNotes} item{withNotes === 1 ? '' : 's'} <span className="text-muted-foreground">(your friend will see them)</span></span>
                </label>
              )}
              {photoCount > 0 && (
                <label className="flex min-h-[44px] items-center gap-3 text-sm">
                  <Checkbox disabled={loading || !!receipt} checked={copyPhotos} onCheckedChange={(v) => setCopyPhotos(v === true)} aria-label="Copy photos" />
                  <span>Copy up to five photos per item. Photos upload separately and may need a retry.</span>
                </label>
              )}
            </div>
          )}

          <p className="text-xs text-muted-foreground">Prices, ratings, personal addresses and private item details stay on your personal list.</p>
          {receipt && photoFailures > 0 && (
            <p role="status" className="text-sm">Your shared list is ready. {photoFailures} photo{photoFailures === 1 ? ' needs' : 's need'} a retry.</p>
          )}
          <Button className="w-full" onClick={handleSubmit} disabled={loading}>
            {loading && <Spinner className="mr-2 h-4 w-4 animate-spin" />}
            {receipt ? 'Retry photos' : 'Create Shared List'}
          </Button>
          {receipt && (
            <Button variant="outline" className="w-full" disabled={loading} onClick={() => openList(receipt.listId)}>Open shared list</Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
