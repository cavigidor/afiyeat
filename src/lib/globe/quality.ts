// My World (CP22B): terrain detail - an appearance preference saved on this device.
//
//   standard  2048 relief maps   ~39 MB of GPU textures (with mipmaps)
//   high      4096 relief maps   ~72 MB
//
// Coastlines and country boundaries are the same full-detail 4096 masks in both: only the fine relief,
// visible when zoomed in close, differs. The default is standard on phones and tablets - the iPhone app
// and any touch-first browser - where GPU memory is shared with everything else the device is doing and
// a WebView that runs short can lose its context; high on computers. Anyone can change it.
import { useCallback, useSyncExternalStore } from 'react';
import { isNative } from '@/lib/native';
import type { GlobeQuality } from '@/components/globe/GlobeRenderer';

export const QUALITY_KEY = 'afiyeat-globe-quality';
export const QUALITY_GPU_MB: Record<GlobeQuality, number> = { standard: 39, high: 72 };

/** The default when the person hasn't chosen: standard on touch-first devices, high on computers. */
export function defaultQuality(): GlobeQuality {
  if (isNative()) return 'standard';
  try {
    const touchFirst = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const small = Math.min(window.screen?.width ?? 0, window.screen?.height ?? 0) < 768;
    return touchFirst || small ? 'standard' : 'high';
  } catch {
    return 'standard';
  }
}

const listeners = new Set<() => void>();
let memory: GlobeQuality | null = null; // when storage isn't available
function read(): GlobeQuality | null {
  try {
    const v = localStorage.getItem(QUALITY_KEY);
    return v === 'standard' || v === 'high' ? v : null;
  } catch {
    return memory;
  }
}

export function setGlobeQuality(q: GlobeQuality | null) {
  memory = q;
  try {
    if (q === null) localStorage.removeItem(QUALITY_KEY);
    else localStorage.setItem(QUALITY_KEY, q);
  } catch { /* kept in memory for this session */ }
  listeners.forEach((l) => l());
}

/** [chosen or default quality, whether the person chose it, setter] */
export function useGlobeQuality(): [GlobeQuality, boolean, (q: GlobeQuality | null) => void] {
  const chosen = useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    read,
    () => null,
  );
  return [chosen ?? defaultQuality(), chosen !== null, useCallback((q: GlobeQuality | null) => setGlobeQuality(q), [])];
}
