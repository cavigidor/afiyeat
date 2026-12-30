// CP23 motion preview switch (demo builds only): `?motion` turns it on for this browser; `?reset` alone
// turns it off. Applies the simulated Reduce Motion, slow playback and appearance before React starts.
import './preview.css';

export const K = {
  on: 'afiyeat-demo-motion-preview',
  reduce: 'afiyeat-demo-motion-reduce',
  slow: 'afiyeat-demo-motion-slow',
  dark: 'afiyeat-demo-motion-dark',
};
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };

export function installMotionPreview() {
  try {
    const q = new URLSearchParams(location.search);
    if (q.has('motion')) localStorage.setItem(K.on, '1');
    else if (q.has('reset')) [...Object.values(K), 'afiyeat-demo-motion-mode'].forEach((k) => localStorage.removeItem(k));
  } catch { /* no storage: no preview */ }
  if (get(K.on) !== '1') return;
  const html = document.documentElement;
  if (get(K.reduce) === '1') html.dataset.reduceMotion = '1';
  html.style.setProperty('--m-speed', get(K.slow) === '1' ? '5' : '1');
  if (get(K.dark) === '1') html.classList.add('dark');
}

export const motionPreviewOn = () => get(K.on) === '1';
