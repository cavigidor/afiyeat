import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@/lib/screenQuery';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { fetchCollectionGuestVisibility, setCollectionGuestVisibility } from '@/lib/guest';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/AuthContext';
import { presetForIcon } from '@/lib/listPresets';
import { presetByKey } from '@/lib/quickSave';
import { OfficialBadge } from './OfficialCollections';
import {
  COVERS,
  fetchOfficialCollections,
  isAfiyeatAdmin,
  OFFICIAL_NAME,
  officialKeys,
  removeOfficialCollection,
  saveOfficialCollection,
  setOfficialCollectionStatus,
  type CollectionCover,
} from '@/lib/officialCollections';

const PRESET_KEYS = [
  'restaurants', 'coffee_shops', 'bars_nightlife', 'things_to_do', 'stores', 'travel',
  'movies', 'shows', 'books', 'coffee_beans', 'wines', 'beers', 'drinks', 'concerts',
];

/**
 * For Afiyeat admins only, at the bottom of their own list: make it an official Afiyeat Picks
 * collection, edit its editorial details, publish or unpublish it. The server decides who is an admin
 * (public.user_roles) and refuses everyone else; for anyone else this renders nothing.
 */
export function OfficialCollectionAdminCard({ list }: { list: { id: string; name: string; icon: string } }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const admin = useQuery({ queryKey: ['is-afiyeat-admin', user?.id], queryFn: isAfiyeatAdmin, enabled: !!user, staleTime: 5 * 60_000 });
  const current = useQuery({
    queryKey: [...officialKeys.list(null), user?.id, 'admin'],
    queryFn: () => fetchOfficialCollections(null),
    enabled: admin.data === true,
    select: (all) => all.find((c) => c.list_id === list.id) ?? null,
  });

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [presetKey, setPresetKey] = useState(presetForIcon(list.icon)?.key ?? 'restaurants');
  const [city, setCity] = useState('');
  const [cover, setCover] = useState<CollectionCover>('classic');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const c = current.data;
    setTitle(c?.title ?? list.name);
    setDescription(c?.description ?? '');
    if (c) setPresetKey(c.preset_key);
    setCity(c?.city ?? '');
    setCover(c?.cover ?? 'classic');
  }, [current.data, list.name]);

  if (admin.data !== true) return null;

  const refresh = () => queryClient.invalidateQueries({ queryKey: officialKeys.all });
  const run = async (fn: () => Promise<string | null>, ok: string) => {
    setBusy(true);
    const error = await fn();
    setBusy(false);
    if (error) toast.error(error);
    else {
      toast.success(ok);
      await refresh();
      await queryClient.invalidateQueries({ queryKey: ['custom_lists'] });
      // CP15: designation decides whether this list counts in the curator's own statistics.
      await queryClient.invalidateQueries({ queryKey: ['achievements'] });
    }
  };
  const c = current.data;

  return (
    <section className="mt-8 space-y-3 rounded-2xl border border-primary/30 bg-primary/[0.04] p-4" aria-label={`${OFFICIAL_NAME} (admin)`} data-testid="official-admin">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">{OFFICIAL_NAME}</h2>
        <OfficialBadge />
        <span className="text-xs text-muted-foreground">{c ? (c.status === 'published' ? 'Published' : 'Draft') : 'Not official'} · admins only</span>
      </div>
      <p className="text-xs text-muted-foreground">
        Use only content you've verified and are allowed to publish. Item notes are shown as the editorial note; ratings,
        statuses and photos are never shown. Making this official sets the list to private, so it appears only as {OFFICIAL_NAME}.
      </p>
      <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="Title, e.g. Chicago - Coffee Shops to Explore" aria-label="Collection title" />
      <Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={400} rows={3} placeholder="Short editorial description" aria-label="Collection description" />
      <div className="grid grid-cols-2 gap-2">
        <select className="h-10 rounded-md border bg-background px-2 text-sm" value={presetKey} onChange={(e) => setPresetKey(e.target.value)} aria-label="Preset type">
          {PRESET_KEYS.map((k) => <option key={k} value={k}>{presetByKey(k)?.label ?? k}</option>)}
        </select>
        <select className="h-10 rounded-md border bg-background px-2 text-sm" value={cover} onChange={(e) => setCover(e.target.value as CollectionCover)} aria-label="Cover">
          {(Object.keys(COVERS) as CollectionCover[]).map((k) => <option key={k} value={k}>{COVERS[k].label} cover</option>)}
        </select>
      </div>
      <Input value={city} onChange={(e) => setCity(e.target.value)} maxLength={60} placeholder="City (optional)" aria-label="City" />
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={busy || !title.trim() || !description.trim()}
          onClick={() => run(() => saveOfficialCollection(list.id, { title, description, presetKey, city: city.trim() || null, cover, sortOrder: 0 }), c ? 'Saved' : 'Saved as a draft')}
        >
          {c ? 'Save details' : 'Make official (draft)'}
        </Button>
        {c && c.status === 'draft' && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => setOfficialCollectionStatus(list.id, 'published'), 'Published')}>Publish</Button>
        )}
        {c && c.status === 'published' && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => setOfficialCollectionStatus(list.id, 'draft'), 'Unpublished')}>Unpublish</Button>
        )}
        {c && (
          <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => run(() => removeOfficialCollection(list.id), 'No longer official')}>
            Remove official status
          </Button>
        )}
      </div>
      {c && <GuestApproval listId={list.id} published={c.status === 'published'} />}
    </section>
  );
}

/**
 * CP17: an admin approves a collection for people without an account. Off by default; guests see it only
 * while it is also published. Hidden until the server supports guest browsing.
 */
function GuestApproval({ listId, published }: { listId: string; published: boolean }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const key = ['official-guest-visibility', user?.id, listId];
  const state = useQuery({ queryKey: key, queryFn: () => fetchCollectionGuestVisibility(listId), enabled: !!user, staleTime: 0 });
  const [busy, setBusy] = useState(false);
  if (state.data == null) return null;
  const change = async (visible: boolean) => {
    setBusy(true);
    const error = await setCollectionGuestVisibility(listId, visible);
    setBusy(false);
    if (error) { toast.error(error); return; }
    queryClient.setQueryData(key, visible);
    toast.success(visible ? 'Approved for people without an account' : 'Hidden from people without an account');
  };
  return (
    <label className="flex items-start justify-between gap-3 border-t border-border/70 pt-3" data-testid="guest-approval">
      <span className="min-w-0">
        <span className="type-item-name block">Visible without an account</span>
        <span className="type-meta block">{published ? 'Anyone on the internet can browse it.' : 'Takes effect once published.'}</span>
      </span>
      <Switch checked={state.data} disabled={busy} onCheckedChange={(v) => void change(v)} aria-label="Visible without an account" />
    </label>
  );
}
