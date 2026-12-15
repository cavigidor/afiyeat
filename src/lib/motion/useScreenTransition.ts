// CP23: the hook that moves a screen in when the location changes (routes and persistent tabs). Never on
// first render; every location change first settles whatever is still running anywhere (the previous
// screen's transition, a chip settling on a screen being left), so rapid navigation always lands on the
// latest screen, fully shown and interactive.
import { useCallback, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { PRIMARY_TABS } from '@/lib/navigation';
import { enterScreen, historyIndex, navKindFor } from './navigation';
import { settleAll } from './animate';

// Settled once per location (both containers run this effect for the same change).
let settledFor: string | null = null;

const TAB_ROOTS = new Set(PRIMARY_TABS.map((t) => t.to));
export const isTabRoot = (path: string) => TAB_ROOTS.has(path) || path === '/friends';

/**
 * `role`: 'route' for the non-tab screens container, 'tab' for the visible persistent tab.
 * `screenKey`: changes when a different screen is shown in that container.
 */
export function useScreenTransition(role: 'route' | 'tab', screenKey: string | null) {
  const location = useLocation();
  const type = useNavigationType();
  const el = useRef<HTMLElement | null>(null);
  const ref = useCallback((node: HTMLElement | null) => { el.current = node; }, []);
  const lastKey = useRef(screenKey);

  useLayoutEffect(() => {
    // Every location is classified once (shared by both callers), even when this container isn't involved.
    const kind = navKindFor({ key: location.key, path: location.pathname, idx: historyIndex() }, type, isTabRoot);
    if (settledFor !== location.key) { settledFor = location.key; settleAll(); }
    const changed = lastKey.current !== screenKey;
    lastKey.current = screenKey;
    if (!changed || !screenKey) return;
    enterScreen(el.current, kind);
  }, [location.key, location.pathname, type, role, screenKey]);

  return ref;
}
