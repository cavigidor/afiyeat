import { useEffect, useState } from 'react';
import { watchPositionIfGranted, type Coords } from '@/lib/native';

/**
 * The device's location for a "you are here" dot (CP25). It follows the device only while `active`
 * (the screen is showing and the app is in the foreground) and only when location is already allowed;
 * it never shows a permission prompt. Bump `restartKey` after the person allows location (e.g. by
 * tapping the recenter button) so watching can start. Coordinates stay in memory only.
 */
export function useLiveLocation(active: boolean, restartKey = 0): Coords | null {
  const [coords, setCoords] = useState<Coords | null>(null);
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');

  useEffect(() => {
    const onVisibility = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    if (!active || !visible) return;
    let stop: (() => void) | null = null;
    let cancelled = false;
    void watchPositionIfGranted((c) => { if (!cancelled) setCoords(c); }).then((s) => {
      if (cancelled) s?.();
      else stop = s;
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [active, visible, restartKey]);

  return coords;
}
