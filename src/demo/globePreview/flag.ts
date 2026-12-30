// CP22A globe preview switch (demo builds only): `?globe` turns it on for this browser; `?reset` clears it.
export const GLOBE_PREVIEW_KEY = 'afiyeat-demo-globe-preview';
export const GLOBE_REDUCE_KEY = 'afiyeat-demo-globe-reduce-motion';

const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };

export function installGlobePreview() {
  try {
    const q = new URLSearchParams(location.search);
    if (q.has('globe')) localStorage.setItem(GLOBE_PREVIEW_KEY, '1');
    else if (q.has('reset')) { localStorage.removeItem(GLOBE_PREVIEW_KEY); localStorage.removeItem(GLOBE_REDUCE_KEY); }
    if (q.has('reset')) localStorage.removeItem('afiyeat-demo-globe-no-webgl');
  } catch { /* no storage: no preview */ }
  if (get(GLOBE_PREVIEW_KEY) !== '1') return;
  // Reduce Motion, simulated for the globe as the app reads it (matchMedia), switchable live from the panel.
  const real = window.matchMedia.bind(window);
  window.matchMedia = ((query: string) => {
    if (/prefers-reduced-motion:\s*reduce/.test(query) && get(GLOBE_REDUCE_KEY) !== null) {
      const matches = get(GLOBE_REDUCE_KEY) === '1';
      return { matches, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false } as MediaQueryList;
    }
    return real(query);
  }) as typeof window.matchMedia;
}

export const globePreviewOn = () => get(GLOBE_PREVIEW_KEY) === '1';
