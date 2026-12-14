import { useSyncExternalStore } from 'react';

/**
 * CP20A loading preview. 'current' is how the app loads today; 'proposed' is the PM-selected approach
 * (layout skeletons, photo placeholders that fade in, localized save/upload progress, clear failures).
 *
 * Only the click-through demo can switch to 'proposed', from its demo-only control panel. VITE_DEMO is
 * replaced at build time, so in every other build useLoadingStyle() compiles to the constant 'current'
 * and the preview store below is dropped from the bundle: production behaviour is unchanged.
 */
export type LoadingStyle = 'current' | 'proposed';

export const LOADING_STYLE_KEY = 'afiyeat-demo-loading-style';
export const LOADING_STYLE_EVENT = 'afiyeat-demo-loading-style-change';

function readDemoStyle(): LoadingStyle {
  try { return localStorage.getItem(LOADING_STYLE_KEY) === 'proposed' ? 'proposed' : 'current'; } catch { return 'current'; }
}
function subscribeDemoStyle(onChange: () => void) {
  window.addEventListener(LOADING_STYLE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(LOADING_STYLE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}
function useDemoLoadingStyle(): LoadingStyle {
  return useSyncExternalStore(subscribeDemoStyle, readDemoStyle, () => 'current');
}

export function useLoadingStyle(): LoadingStyle {
  // Build-time constant: the condition never changes while the app runs, so the hook order is stable.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return import.meta.env.VITE_DEMO === '1' ? useDemoLoadingStyle() : 'current';
}

export const useProposedLoading = () => useLoadingStyle() === 'proposed';
