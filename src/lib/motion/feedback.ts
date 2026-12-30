// CP23: truthful completion feedback. A completion is acknowledged (a brief check on the chosen status,
// and the success haptic on iPhone) only by the action that caused it, once that action is confirmed:
//   - never while the save is pending, never after it fails;
//   - never because data refreshed in the background or someone else changed the item;
//   - once per action (one haptic), whatever re-renders follow;
//   - and its timer is cancelled when the item shown changes (another item, Undo, dismissal) or the
//     component goes away (account change, screen left).
// What "done" means comes from the list itself (statusCountsAsDone), not from a status's position.
import { useCallback, useEffect, useRef, useState } from 'react';
import { hapticSuccess } from '@/lib/haptics';
import { ms } from './mode';

export interface CompletionFeedback {
  /** The status id being acknowledged for the item shown, or null. */
  acknowledged: string | null;
  cancel: () => void;
  /** Call after a confirmed local action moved `itemId` into a done status. Returns whether it fired. */
  acknowledge: (itemId: string, statusId: string) => boolean;
}

export function useCompletionFeedback(itemId: string | null): CompletionFeedback {
  const [ack, setAck] = useState<{ itemId: string; statusId: string } | null>(null);
  const shown = useRef(itemId);
  shown.current = itemId;
  const timer = useRef<number | null>(null);
  const clear = () => { if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; } };

  // Another item (or none): drop any acknowledgement and its timer.
  useEffect(() => { clear(); setAck(null); }, [itemId]);
  useEffect(() => clear, []);

  const acknowledge = useCallback((forItem: string, statusId: string) => {
    // The action finished after the person moved on to another item: say nothing.
    if (shown.current !== forItem) return false;
    clear();
    setAck({ itemId: forItem, statusId });
    void hapticSuccess();
    timer.current = window.setTimeout(() => { timer.current = null; setAck(null); }, ms('confirm') + 60);
    return true;
  }, []);

  const cancel = useCallback(() => { clear(); setAck(null); }, []);
  return { cancel, acknowledged: ack && ack.itemId === itemId ? ack.statusId : null, acknowledge };
}
