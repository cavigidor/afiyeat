import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { clearGuestIntent, readGuestIntent } from '@/lib/guest';

/**
 * CP17: a guest's pending action (src/lib/guest.ts) is only for the person who was browsing, right
 * after they sign in. Expired ones are dropped whenever read. Once signed in and back on the page:
 * Follow / Create list / Sign in are done (nothing is ever done automatically), so they're cleared;
 * a pending Save is left for the collection page, which reopens Quick Save and clears it.
 */
export function GuestIntentJanitor() {
  const { user, loading } = useAuth();
  const location = useLocation();
  // Signing out ends whatever a guest was in the middle of before signing in.
  const previous = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (loading) return;
    const id = user?.id ?? null;
    if (previous.current && previous.current !== id) clearGuestIntent();
    previous.current = id;
  }, [user?.id, loading]);
  useEffect(() => {
    if (loading) return;
    const intent = readGuestIntent(); // drops it if stale or malformed
    if (!intent || !user) return;
    const here = `${location.pathname}${location.search}`;
    if (intent.kind !== 'save' && (here === intent.returnTo || location.pathname === intent.returnTo.split('?')[0])) clearGuestIntent();
  }, [user, loading, location.pathname, location.search]);
  return null;
}
