// CP25 correction: whether the app is in the foreground. In the iPhone app, Capacitor's appStateChange is
// the reliable signal (a WKWebView doesn't always report page visibility when the app goes to the
// background); on the website, page visibility. Starts from the current state, never from a guess.
import { useEffect, useState } from 'react';
import { isNative } from '@/lib/native';

const pageVisible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';

export function useAppForeground(): boolean {
  const [foreground, setForeground] = useState(pageVisible);

  useEffect(() => {
    let stopped = false;
    const set = (v: boolean) => { if (!stopped) setForeground(v); };
    const onVisibility = () => set(pageVisible());
    document.addEventListener('visibilitychange', onVisibility);
    let removeNative: (() => void) | undefined;
    if (isNative()) {
      void import('@capacitor/app')
        .then(async ({ App }) => {
          const handle = await App.addListener('appStateChange', ({ isActive }) => set(isActive));
          if (stopped) { void handle.remove(); return; }
          removeNative = () => void handle.remove();
          const state = await App.getState?.().catch(() => null);
          if (state) set(state.isActive);
        })
        .catch(() => undefined);
    }
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisibility);
      removeNative?.();
    };
  }, []);

  return foreground;
}
