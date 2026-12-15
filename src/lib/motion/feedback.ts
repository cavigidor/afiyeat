// CP23: truthful feedback. A completion is acknowledged (a brief check of the chosen status, and the
// success haptic on iPhone) only when the item's saved status changes to its "done" status - that is,
// after the change is confirmed, never while it's pending. Undoing simply shows the restored state.
import { useEffect, useRef, useState } from 'react';
import { hapticSuccess } from '@/lib/haptics';
import { proposedMotion, ms } from './mode';

export function useConfirmedCompletion(itemId: string | null, statusId: string | null, doneStatusId: string | null): boolean {
  const prev = useRef<{ itemId: string | null; statusId: string | null }>({ itemId, statusId });
  const [on, setOn] = useState(false);
  useEffect(() => {
    const was = prev.current;
    prev.current = { itemId, statusId };
    // Same item, its saved status just became the done one.
    if (!proposedMotion() || !itemId || was.itemId !== itemId || was.statusId === statusId || statusId !== doneStatusId) return;
    setOn(true);
    void hapticSuccess();
    const t = window.setTimeout(() => setOn(false), ms('confirm') + 60);
    return () => window.clearTimeout(t);
  }, [itemId, statusId, doneStatusId]);
  return on;
}
