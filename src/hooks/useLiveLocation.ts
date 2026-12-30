import { useEffect, useRef, useState } from 'react';
import { watchPositionIfGranted, type Coords } from '@/lib/native';
import { useAppForeground } from './useAppForeground';

export interface LiveLocation {
  /** The latest position while watching, or null. Memory only. */
  coords: Coords | null;
  /** Whether location was allowed at the last check: null until checked, false when not (or withdrawn). */
  allowed: boolean | null;
}

/**
 * The device's location for a "you are here" dot (CP25). It follows the device only while `active` (the
 * Explore map itself is on screen) and the app is in the foreground, and only when location is already
 * allowed: it never shows a permission prompt. Bump `restartKey` after the person allows location (the
 * recenter button, the only place that asks) so watching can start.
 *
 * CP25 correction:
 * - One watcher at a time: each start is a new generation; a watcher that resolves after it was no longer
 *   wanted is stopped at once, and callbacks from an old generation are ignored.
 * - Coming back to the foreground re-checks permission without asking (a new watch starts only if allowed).
 * - Permission not allowed, or withdrawn while watching: the position is cleared and `allowed` is false.
 * - Another account: the position and permission state are cleared.
 */
export function useLiveLocation(active: boolean, restartKey = 0, account: string | null = null): LiveLocation {
  const foreground = useAppForeground();
  const [state, setState] = useState<LiveLocation & { account: string | null }>({ coords: null, allowed: null, account });
  const generation = useRef(0);

  // Another account sees nothing of the previous one's position.
  const current = state.account === account ? state : { coords: null, allowed: null, account };
  if (current !== state) setState(current);

  useEffect(() => {
    if (!active || !foreground) return;
    const mine = ++generation.current;
    const live = () => mine === generation.current;
    let stop: (() => void) | null = null;
    void watchPositionIfGranted(
      (c) => { if (live()) setState((s) => (s.account === account ? { ...s, coords: c, allowed: true } : s)); },
      () => { if (live()) setState((s) => (s.account === account ? { ...s, coords: null, allowed: false } : s)); },
    ).then((s) => {
      if (!live()) { s?.(); return; } // no longer wanted: never leave a watcher running
      stop = s;
      setState((prev) => (prev.account !== account ? prev : s ? { ...prev, allowed: true } : { ...prev, coords: null, allowed: false }));
    });
    return () => {
      if (mine === generation.current) generation.current += 1;
      stop?.();
    };
  }, [active, foreground, restartKey, account]);

  return { coords: current.coords, allowed: current.allowed };
}
