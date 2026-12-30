import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { isNative } from '@/lib/native';
import { recipientTag, routeForPush } from '@/lib/pushRoutes';

/**
 * Opens the right screen when a notification is tapped (CP8).
 *
 *  - Daily pushes and anything unknown open Explore (the old Home screen is
 *    gone); social pushes open the person, list or Activity.
 *  - Every push carries a tag for the account it was sent to. If a
 *    different account (or nobody) is signed in now, the push came from a
 *    registration that has since moved on: nothing from it is opened, the
 *    app just shows Explore.
 *  - A tap that launched the app is held until sign-in state is known.
 *
 * This is the only 'pushNotificationActionPerformed' listener, attached once
 * and never touched by registration syncs (lib/pushPermission.ts removes
 * only its own listeners), so deep links survive every re-registration.
 */
export function NotificationTapRouter() {
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const pending = useRef<Record<string, unknown> | null>(null);
  const state = useRef({ userId: user?.id ?? null, loading });
  state.current = { userId: user?.id ?? null, loading };

  const generation = useRef(0);
  const open = useRef(async (data: Record<string, unknown>) => {
    const id = ++generation.current;
    const { userId } = state.current;
    const meant = typeof data.rcpt === 'string' ? data.rcpt : null;
    const mine = userId && meant ? meant === (await recipientTag(userId)) : false;
    if (generation.current !== id || userId !== state.current.userId || state.current.loading) return;
    navigate(mine ? routeForPush(data) : '/explore', { replace: false });
  });

  useEffect(() => {
    if (!isNative()) return;
    let cancelled = false;
    let handle: { remove: () => Promise<void> } | null = null;
    void (async () => {
      const { PushNotifications } = await import('@capacitor/push-notifications');
      const h = await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
        const data = (notification.data ?? {}) as Record<string, unknown>;
        if (state.current.loading) pending.current = data;
        else void open.current(data);
      });
      if (cancelled) void h.remove();
      else handle = h;
    })();
    return () => {
      ++generation.current;
      cancelled = true;
      void handle?.remove();
    };
  }, []);

  useEffect(() => {
    if (loading || !pending.current) return;
    const data = pending.current;
    pending.current = null;
    void open.current(data);
  }, [loading, user?.id]);

  return null;
}
