import { ms, reducedMotion } from '@/lib/motion/mode';
import { toast } from 'sonner';
import { SlidingIndicator } from '@/components/motion/SlidingIndicator';
import { useCompletionFeedback } from '@/lib/motion/feedback';
import { statusCountsAsDone } from '@/lib/statusMeaning';
import { useAuth } from '@/contexts/AuthContext';
import { useLayoutEffect, useEffect, useRef, useState } from 'react';
import { FadeImg } from '@/components/shared/FadeImg';
import { MapPin, Pencil, Trash2, StickyNote } from 'lucide-react';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useSignedImageUrls } from '@/hooks/useSignedImageUrl';
import type { CustomList } from '@/components/lists/CreateListDialog';
import type { CustomListItem } from '@/components/lists/AddCustomListItemDialog';
import type { ManagedListType } from '@/hooks/useListTypeManagement';
import type { ManagedListStatus } from '@/hooks/useListStatusManagement';
import { formatPriceOf, formatRatingOf } from '@/lib/customListValues';
import { CompactPlaceMap } from '@/components/maps/CompactPlaceMap';
import { GetDirectionsButton } from '@/components/shared/GetDirectionsButton';
import { ItemThumb, RatingBadge } from './ListItems';
import { categoriesOf } from '@/lib/listItemDisplay';
import { cn } from '@/lib/utils';
import type { FieldDef } from '@/lib/presetFields';
import { formatValue, type ItemValues } from '@/lib/itemDetails';

interface ItemSheetProps {
  item: CustomListItem | null;
  list: CustomList;
  types: ManagedListType[];
  statuses: ManagedListStatus[];
  onClose: () => void;
  onEdit: (item: CustomListItem) => void;
  onDelete: (item: CustomListItem) => void;
  onMove: (item: CustomListItem, statusId: string, owns: () => boolean) => Promise<boolean>;
  /** The list's preset fields and this item's values (owner-only). Only filled, shown fields appear. */
  fields?: FieldDef[] | null;
  values?: ItemValues;
  /** CP15.1: the photo bucket (shared lists keep photos in their own private bucket). */
  bucket?: 'custom-list-images' | 'shared-list-images';
  /** CP15.1: shown under the item's details (shared lists: added by, visit date, comments). */
  extra?: React.ReactNode;
  /**
   * CP23B: whether this item may still be shown - it still exists and the list is still readable by the
   * signed-in account. Consulted while the sheet animates away after a dismissal; when it says no, the
   * sheet and its content go at once.
   */
  isAvailable?: (itemId: string) => boolean;
}

interface ExitSnapshot { item: CustomListItem; values?: ItemValues; userId: string }

/** One item, read at a glance, with the two things people do most: move it to another status, and edit it. */
export function ItemSheet({ item: current, list, types, statuses, onClose, onEdit, onDelete, onMove, fields, values, bucket = 'custom-list-images', extra, isAvailable }: ItemSheetProps) {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  // CP23B, privacy-safe dismissal. Only a dismissal the person chose (swipe/tap away, Escape, Edit) keeps
  // a snapshot of the item, so the sheet can slide away showing what it showed. The snapshot is re-checked
  // on every render and dropped at once - removing the sheet and its content immediately - if the item
  // is deleted, the list stops being readable (access revoked, a permission re-check failing), or the
  // signed-in account changes or signs out. It is released as soon as the exit has finished or been
  // interrupted (reopened, or a fallback timer), so no item details or signed photo links linger. When
  // the item disappears for any other reason (deleted here or elsewhere, access lost) there is no
  // snapshot: the sheet goes at once.
  const [exit, setExit] = useState<ExitSnapshot | null>(null);
  const exitSafe = !!exit && !current && !!userId && exit.userId === userId && (isAvailable ? isAvailable(exit.item.id) : true);
  const item = current ?? (exitSafe ? exit!.item : null);
  const shownValues = current ? values : exitSafe ? exit!.values : undefined;
  useEffect(() => {
    if (!exit) return;
    if (current || !exitSafe) { setExit(null); return; }
    const t = window.setTimeout(() => setExit(null), ms('sheetOut') + 50);
    return () => window.clearTimeout(t);
  }, [exit, current, exitSafe]);
  const dismiss = (then: () => void) => {
    if (current && userId && !reducedMotion()) setExit({ item: current, values, userId });
    then();
  };

  const [moving, setMoving] = useState<string | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const operation = useRef(0);
  useLayoutEffect(() => {
    setMoving(null);
    return () => { ++operation.current; };
  }, [userId, current?.id, list.id]);
  // CP23B: a completion is acknowledged only by the move that caused it, once it's confirmed saved.
  const feedback = useCompletionFeedback(current?.id ?? null);
  const { cancel } = feedback;
  const lastStatus = useRef(current?.status_id);
  useLayoutEffect(() => {
    if (lastStatus.current !== current?.status_id) {
      if (moving && current?.status_id !== moving) { ++operation.current; setMoving(null); }
      if (current?.status_id !== feedback.acknowledged) cancel();
    }
    lastStatus.current = current?.status_id;
  }, [current?.status_id, feedback.acknowledged, cancel, moving]);
  useLayoutEffect(() => { cancel(); }, [userId, list.id, cancel]);
  const photos = list.show_photos ? item?.images ?? [] : [];
  const { signedUrls } = useSignedImageUrls(photos.map((p) => p.image_url), bucket);
  if (!item) return null;
  const cats = categoriesOf(item, types);
  const rating = formatRatingOf(item, list);
  const price = formatPriceOf(item, list);
  const details = (fields ?? []).filter((f) => !f.hidden)
    .map((f) => ({ key: f.key, label: f.label, text: formatValue(f, shownValues?.[f.key]) }))
    .filter((d): d is { key: string; label: string; text: string } => !!d.text);

  const move = async (statusId: string) => {
    if (!current || statusId === current.status_id || moving) return;
    const target = current;
    const from = statuses.find((st) => st.id === target.status_id);
    const to = statuses.find((st) => st.id === statusId);
    const id = ++operation.current;
    const owns = () => operation.current === id;
    cancel();
    setMoving(statusId);
    try {
      const ok = await onMove(target, statusId, owns);
      if (owns() && ok && statusCountsAsDone(to) && !statusCountsAsDone(from)) feedback.acknowledge(target.id, statusId);
    } catch {
      if (owns()) toast.error('Couldn’t move it. Check your connection and try again.');
    } finally {
      if (owns()) setMoving(null);
    }
  };

  return (
    <Sheet open={!!current} onOpenChange={(o) => { if (!o) dismiss(onClose); }}>
      <SheetContent side="bottom" showCloseButton={false} onOpenAutoFocus={(e) => {
          e.preventDefault();
          opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          (e.target as HTMLElement).focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(e) => {
          // A moved item can disappear from the current tab. An editor may already own focus.
          if (document.querySelector('[data-motion-surface][data-state=open][role=dialog]')) return;
          const target = opener.current;
          const fallback = Array.from(document.querySelectorAll<HTMLElement>('[aria-label=Status] [role=tab][aria-selected=true]'))
            .find((el) => el.getClientRects().length && !el.closest('[inert]'));
          const back = target?.matches('[data-motion-row]') && target.getClientRects().length && !target.closest('[inert]') ? target : fallback;
          if (back) { e.preventDefault(); back.focus({ preventScroll: true }); }
        }}
        onAnimationEnd={(e) => { if (e.target === e.currentTarget && !current) setExit(null); }} className="max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-3xl px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:mx-auto sm:max-w-lg">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-muted" aria-hidden />
        {photos.length > 0 && (
          <div className="-mx-4 mb-3 flex snap-x snap-mandatory gap-2 overflow-x-auto px-4 no-scrollbar">
            {photos.map((p, i) => (
              <span key={p.id} className={cn('block aspect-[4/3] shrink-0 snap-center overflow-hidden rounded-2xl bg-muted', photos.length > 1 ? 'w-[85%]' : 'w-full')}>
                {signedUrls[i] && <FadeImg src={signedUrls[i]!} alt="" className="h-full w-full object-cover" />}
              </span>
            ))}
          </div>
        )}
        <div className="flex items-start gap-3">
          {photos.length === 0 && <ItemThumb item={item} list={list} types={types} size={52} />}
          <div className="min-w-0 flex-1">
            <SheetTitle className="type-title leading-tight [overflow-wrap:anywhere]">{item.name}</SheetTitle>
            <SheetDescription className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              {rating && <RatingBadge value={rating} className="text-foreground" />}
              {price && <span>{price}</span>}
              {cats.map((c) => (
                <span key={c.id} className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: `${c.color}22`, color: c.color }}>
                  {c.icon && <span aria-hidden>{c.icon}</span>}{c.name}
                </span>
              ))}
            </SheetDescription>
          </div>
        </div>

        {statuses.length > 0 && (
          <div role="group" aria-label="Status" data-motion-segments="" className="mt-4 grid gap-1 bg-muted p-1 rounded-lg" style={{ gridTemplateColumns: `repeat(${Math.min(statuses.length, 3)}, minmax(0, 1fr))` }}>
            {statuses.map((s) => (
              <button key={s.id} type="button" aria-pressed={s.id === item.status_id} onClick={() => void move(s.id)} data-motion-confirmed={feedback.acknowledged === s.id ? '' : undefined}
                className={cn("relative flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-md px-2 text-[0.9375rem] font-medium transition-colors active-press after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-['']", s.id === item.status_id ? 'bg-card text-primary font-semibold shadow-[0_0_0_1px_hsl(var(--primary)/0.35)]' : 'text-muted-foreground')}>
                {moving === s.id && <Spinner className="h-3.5 w-3.5 animate-spin" />}
                <span className="truncate">{s.name}</span>
              </button>
            ))}
            <SlidingIndicator />
          </div>
        )}

        {details.length > 0 && (
          <dl className="mt-4 divide-y rounded-2xl border bg-card text-sm" aria-label="Details">
            {details.map((d) => (
              <div key={d.key} className="flex gap-3 px-3 py-2.5">
                <dt className="w-28 shrink-0 text-muted-foreground">{d.label}</dt>
                <dd className="min-w-0 flex-1 [overflow-wrap:anywhere]">{d.text}</dd>
              </div>
            ))}
          </dl>
        )}

        {list.show_location && item.address && (
          <div className="mt-4 flex items-center gap-3 rounded-2xl border bg-card p-3">
            <MapPin className="h-4 w-4 shrink-0 text-primary" />
            <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{item.address}</span>
            {item.latitude != null && item.longitude != null && (
              <GetDirectionsButton latitude={item.latitude} longitude={item.longitude} name={item.name} address={item.address} />
            )}
          </div>
        )}
        {list.show_location && (
          <CompactPlaceMap id={item.id} name={item.name} latitude={item.latitude} longitude={item.longitude} address={item.address} />
        )}
        {list.show_notes && item.notes && (
          <div className="mt-3 flex gap-3 rounded-2xl border bg-card p-3 text-sm">
            <StickyNote className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <p className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{item.notes}</p>
          </div>
        )}

        {extra}

        <div className="mt-4 grid grid-cols-[1fr_auto] gap-2">
          <Button className="h-12 rounded-xl text-base" onClick={() => { const it = item; dismiss(() => onEdit(it)); }}>
            <Pencil className="mr-2 h-4 w-4" />Edit details
          </Button>
          <Button variant="outline" className="h-12 w-12 rounded-xl p-0 text-destructive" aria-label={`Delete ${item.name}`} onClick={() => { ++operation.current; setMoving(null); cancel(); onDelete(item); }}>
            <Trash2 className="h-5 w-5" />
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
