// CP20A loading preview - DEMO BUILD ONLY (imported from demoClient.ts, which vite.config.ts swaps in for
// the real Supabase client only in `--mode demo`). Nothing here can reach a production bundle.
//
// - Simulated network: Fast / Normal / Slow / Offline-or-error, applied to every demo request, photo
//   signing and photo upload.
// - A small control to switch the app between the current and the proposed loading behaviour, with
//   shortcuts to the representative screens.
//
// Opened with ?loading (npm run design:preview -- --loading); the choice is remembered on this device
// until Reset.
import { LOADING_STYLE_EVENT, LOADING_STYLE_KEY, type LoadingStyle } from '@/lib/loadingStyle';

export type DemoNetwork = 'fast' | 'normal' | 'slow' | 'offline';
const NETWORK_KEY = 'afiyeat-demo-network';
const PANEL_KEY = 'afiyeat-demo-loading-panel';

/** Per request, and per photo upload (an upload is a bigger request). */
const PROFILES: Record<DemoNetwork, { request: number; upload: number }> = {
  fast: { request: 40, upload: 150 },
  normal: { request: 450, upload: 900 },
  slow: { request: 1800, upload: 2600 },
  offline: { request: 600, upload: 600 },
};

const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* memory only */ } };

export function demoNetwork(): DemoNetwork | null {
  const v = get(NETWORK_KEY);
  return v === 'fast' || v === 'normal' || v === 'slow' || v === 'offline' ? v : null;
}
/** Without the preview the demo keeps its usual short delay. */
export const requestLatency = () => { const n = demoNetwork(); return n ? PROFILES[n].request : 120; };
export const uploadLatency = () => { const n = demoNetwork(); return n ? PROFILES[n].upload : 0; };
export const networkFails = () => demoNetwork() === 'offline';
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function style(): LoadingStyle { return get(LOADING_STYLE_KEY) === 'proposed' ? 'proposed' : 'current'; }
function setStyle(s: LoadingStyle) {
  set(LOADING_STYLE_KEY, s);
  window.dispatchEvent(new Event(LOADING_STYLE_EVENT));
}

/** The first demo list with photos (Wines), for the "open a list" and "photos" shortcuts. */
function photoListPath(): string {
  try {
    const db = JSON.parse(get('afiyeat-demo-db-v1') ?? '{}');
    const l = (db.custom_lists ?? []).find((x: { name: string }) => x.name === 'Wines') ?? db.custom_lists?.[0];
    return l ? `/my-lists/${l.id}` : '/my-lists';
  } catch { return '/my-lists'; }
}

const SHORTCUTS: { label: string; hint: string; path: () => string }[] = [
  { label: 'Explore', hint: 'then switch tabs', path: () => '/explore' },
  { label: 'Lists', hint: 'your lists', path: () => '/my-lists' },
  { label: 'A list', hint: 'items and photos', path: photoListPath },
  { label: 'Picks', hint: 'Afiyeat Picks', path: () => '/picks' },
];

function segmented<T extends string>(name: string, options: [T, string][], value: () => T, onPick: (v: T) => void) {
  const wrap = document.createElement('div');
  wrap.setAttribute('role', 'radiogroup');
  wrap.setAttribute('aria-label', name);
  wrap.style.cssText = 'display:flex;gap:2px;background:#ffffff1f;border-radius:10px;padding:2px;';
  const paint = () => wrap.querySelectorAll('button').forEach((b) => {
    const on = b.dataset.value === value();
    b.setAttribute('aria-checked', String(on));
    b.style.background = on ? '#fff' : 'transparent';
    b.style.color = on ? '#194B38' : '#fff';
  });
  for (const [v, label] of options) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.value = v;
    b.setAttribute('role', 'radio');
    b.textContent = label;
    b.style.cssText = 'flex:1;min-height:32px;border:0;border-radius:8px;font:600 12px/1 system-ui;padding:0 8px;cursor:pointer;';
    b.onclick = () => { onPick(v); paint(); };
    wrap.appendChild(b);
  }
  paint();
  return wrap;
}

function button(label: string, title: string, onClick: () => void) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.title = title;
  b.style.cssText = 'min-height:32px;border:1px solid #ffffff40;border-radius:8px;background:transparent;color:#fff;font:600 12px/1 system-ui;padding:0 10px;cursor:pointer;';
  b.onclick = onClick;
  return b;
}

/** The control itself: bottom-left, above the tab bar, collapsible. */
function panel() {
  const root = document.createElement('div');
  root.id = 'cp20-loading-preview';
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Loading preview (demo only)');
  root.style.cssText = 'position:fixed;left:8px;bottom:calc(env(safe-area-inset-bottom,0px) + 64px);z-index:2147483646;width:min(300px,calc(100vw - 16px));background:#191B18f2;color:#fff;border-radius:14px;padding:10px;box-shadow:0 8px 24px #0005;font:12px/1.35 system-ui;display:flex;flex-direction:column;gap:8px;';

  const head = document.createElement('div');
  head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';
  const title = document.createElement('strong');
  title.textContent = 'Loading preview · demo';
  const body = document.createElement('div');
  body.style.cssText = 'display:flex;flex-direction:column;gap:8px;';
  const toggle = button('Hide', 'Collapse this panel', () => {
    const hidden = body.style.display !== 'none';
    body.style.display = hidden ? 'none' : 'flex';
    toggle.textContent = hidden ? 'Show' : 'Hide';
  });
  head.append(title, toggle);

  body.appendChild(segmented<LoadingStyle>('Loading behaviour', [['current', 'Current'], ['proposed', 'Proposed']], style, setStyle));
  body.appendChild(segmented<DemoNetwork>('Network', [['fast', 'Fast'], ['normal', 'Normal'], ['slow', 'Slow'], ['offline', 'Offline']],
    () => demoNetwork() ?? 'normal', (v) => set(NETWORK_KEY, v)));

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;';
  // A reload forgets everything loaded in memory, so screens load "for the first time" again.
  actions.append(
    button('Reload', 'Start over: every screen loads for the first time', () => location.reload()),
    // TanStack Query refetches what's on screen when the page becomes visible: an ordinary background refresh.
    button('Refresh in background', 'Refetch what is on screen, as when returning to the app', () => document.dispatchEvent(new Event('visibilitychange'))),
  );
  body.appendChild(actions);

  const links = document.createElement('div');
  links.style.cssText = 'display:grid;grid-template-columns:repeat(4,1fr);gap:4px;';
  for (const s of SHORTCUTS) {
    const a = document.createElement('a');
    a.textContent = s.label;
    a.title = s.hint;
    a.style.cssText = 'display:flex;align-items:center;justify-content:center;min-height:32px;border-radius:8px;background:#ffffff14;color:#fff;text-decoration:none;font-weight:600;';
    a.onclick = (e) => { e.preventDefault(); location.hash = s.path(); };
    a.href = '#';
    links.appendChild(a);
  }
  body.appendChild(links);

  const note = document.createElement('p');
  note.style.cssText = 'margin:0;color:#ffffffa6;font-size:11px;';
  note.textContent = 'Simulated in this browser only. Reload to see first-time loading again. To try saving, open a list, tap Add, add a few photos and save.';
  body.appendChild(note);

  root.append(head, body);
  document.body.appendChild(root);
}

export function installLoadingPreview() {
  try {
    const q = new URLSearchParams(location.search);
    if (q.has('loading')) {
      set(PANEL_KEY, '1');
      if (!demoNetwork()) set(NETWORK_KEY, 'normal');
      const s = q.get('loading');
      if (s === 'proposed' || s === 'current') setStyle(s);
    }
  } catch { /* no storage: no panel */ }
  if (get(PANEL_KEY) !== '1') return;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', panel); else panel();
}
