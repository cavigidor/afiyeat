// CP21A opening-animation preview - DEMO BUILD ONLY (imported from demoClient.ts, which vite.config.ts
// swaps in for the real Supabase client only in `--mode demo`). Nothing here reaches a production bundle.
//
// Opened with ?launch (npm run design:preview -- --launch). It:
// - shows a labelled, simulated native launch screen (Stage 1) until the app hands over, as the iPhone's
//   launch screen would;
// - labels the app-rendered reveal (Stage 2) while it's on screen;
// - simulates the session check (fast / normal / slow / failed / no answer), the appearance (light / dark) and
//   Reduce Motion, signed in or out;
// - replays a cold launch (a real page reload: the JavaScript starts again), and simulates returning
//   from the background (which must not replay anything).
import type { SupabaseClient } from '@supabase/supabase-js';

const K = {
  on: 'afiyeat-demo-launch-preview',
  session: 'afiyeat-demo-launch-session',
  appearance: 'afiyeat-demo-launch-appearance',
  reduce: 'afiyeat-demo-launch-reduce-motion',
  signedOut: 'afiyeat-demo-signed-out',
};
type Session = 'fast' | 'normal' | 'slow' | 'failed' | 'hang';
type Look = 'light' | 'dark';
const SESSION_MS: Record<Session, number> = { fast: 0, normal: 450, slow: 2500, failed: 900, hang: 0 };
const LIGHT = '#FCFAF5';
const DARK = '#121412';

const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* memory only */ } };

export const launchPreviewOn = () => get(K.on) === '1';
const session = (): Session => { const v = get(K.session); return v === 'fast' || v === 'slow' || v === 'failed' || v === 'hang' ? v : 'normal'; };
const look = (): Look => (get(K.appearance) === 'dark' ? 'dark' : 'light');
const reduceMotion = () => get(K.reduce) === '1';
const signedIn = () => get(K.signedOut) !== '1';
const t0 = performance.now();

/** Called first thing in the demo client (before React): settings from the URL, overrides, Stage 1. */
export function installLaunchPreview() {
  try {
    const q = new URLSearchParams(location.search);
    if (q.has('launch')) {
      set(K.on, '1');
      if (!get(K.session)) set(K.session, 'normal');
      if (!get(K.appearance)) set(K.appearance, 'light');
    }
  } catch { /* no storage: no preview */ }
  if (!launchPreviewOn()) return;

  // The simulated device appearance and Reduce Motion, as the app reads them (matchMedia). The app's
  // CSS media queries still follow this computer's real settings.
  const real = window.matchMedia.bind(window);
  window.matchMedia = ((query: string) => {
    const forced = /prefers-color-scheme:\s*dark/.test(query) ? look() === 'dark'
      : /prefers-color-scheme:\s*light/.test(query) ? look() === 'light'
      : /prefers-reduced-motion:\s*reduce/.test(query) ? reduceMotion() : null;
    if (forced === null) return real(query);
    return { matches: forced, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false } as MediaQueryList;
  }) as typeof window.matchMedia;
  document.documentElement.classList.toggle('dark', look() === 'dark');

  // Stage 1: the native launch screen, simulated. Plain background in the device appearance.
  const native = document.createElement('div');
  native.id = 'demo-native-launch';
  native.style.cssText = `position:fixed;inset:0;z-index:2147483640;background:${look() === 'dark' ? DARK : LIGHT};`;
  native.appendChild(tag('Simulated native launch screen (iOS)', 'bottom'));
  document.documentElement.appendChild(native);
  window.addEventListener('afiyeat-demo-splash-hide', () => { native.remove(); stamp('nativeEnd'); }, { once: true });

  // Stage 2 label, shown above the app's own reveal while it's on screen.
  const appTag = tag('App-rendered reveal', 'top');
  appTag.style.zIndex = '2147483641';
  window.addEventListener('afiyeat-launch-stage', (e) => {
    const { stage } = (e as CustomEvent<{ stage: string }>).detail;
    if (stage === 'blank' || stage === 'logo') { if (!appTag.isConnected) document.documentElement.appendChild(appTag); }
    if (stage === 'logo') stamp('logo');
    if (stage === 'app') { appTag.remove(); stamp('app'); }
    paintTimeline();
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', panel); else panel();
}

/**
 * The session check the app makes on launch, slowed, failed or hung as chosen. Supabase answers it two
 * ways - getSession() and auth events from restoring the stored session - so both are held back until
 * the simulated check finishes (or dropped while it is failing). Failed: the first check fails, as when
 * offline; Hang: the first check never answers. In both, Try again on the recovery screen asks again and
 * that succeeds (the connection is back). Anything after launch is untouched.
 */
export function simulateLaunchSession(client: SupabaseClient) {
  if (!launchPreviewOn()) return;
  const s = session();
  const delay = SESSION_MS[s];
  const troubled = s === 'failed' || s === 'hang';
  const auth = client.auth;
  const getSession = auth.getSession.bind(auth);
  const onChange = auth.onAuthStateChange.bind(auth);
  const settled = new Promise<void>((r) => setTimeout(r, delay));
  let launchDone = false;
  let calls = 0;
  if (!troubled) void settled.then(() => { launchDone = true; });
  auth.getSession = (async () => {
    calls += 1;
    if (launchDone) return getSession();
    if (troubled && calls > 1) { launchDone = true; stamp('retried'); return getSession(); } // Try again
    if (s === 'hang') { stamp('sessionHang'); return new Promise<never>(() => {}); }
    await settled;
    if (s === 'failed') { stamp('sessionFailed'); throw new Error('Session check failed (simulated by the demo)'); }
    return getSession();
  }) as typeof auth.getSession;
  auth.onAuthStateChange = ((cb: Parameters<typeof auth.onAuthStateChange>[0]) => onChange((event, sess) => {
    if (launchDone) return cb(event, sess);
    if (troubled) return undefined; // while the launch check is failing, nothing else answers either
    void settled.then(() => cb(event, sess));
    return undefined;
  })) as typeof auth.onAuthStateChange;
}

// ---- timeline -----------------------------------------------------------------------------------------
const marks: Record<string, number> = {};
function stamp(name: string) { marks[name] = Math.round(performance.now() - t0); paintTimeline(); }
let timelineEl: HTMLElement | null = null;
function paintTimeline() {
  if (!timelineEl) return;
  const lines = [
    `Native launch (simulated): 0–${marks.nativeEnd ?? '…'} ms`,
    marks.logo !== undefined ? `Logo shown at ${marks.logo} ms` : marks.app !== undefined ? 'Logo skipped (the app was ready at once)' : 'Logo: waiting…',
    marks.sessionFailed !== undefined ? `Session check failed at ${marks.sessionFailed} ms → recovery screen (nothing signed out)` : '',
    marks.sessionHang !== undefined ? 'Session check not answering → recovery screen after 4 s' : '',
    marks.retried !== undefined ? `Try again at ${marks.retried} ms → session restored` : '',
    marks.app !== undefined ? `In the app at ${marks.app} ms` : '',
    marks.returned !== undefined ? `Returned from background at ${marks.returned} ms: no replay` : '',
  ].filter(Boolean);
  timelineEl.textContent = lines.join('\n');
}

// ---- panel --------------------------------------------------------------------------------------------
function tag(text: string, where: 'top' | 'bottom') {
  const el = document.createElement('div');
  el.textContent = text;
  el.style.cssText = `position:fixed;left:50%;transform:translateX(-50%);${where}:calc(env(safe-area-inset-${where},0px) + 14px);`
    + 'padding:4px 10px;border:1px dashed #8888;border-radius:999px;font:600 11px/1.3 system-ui;color:#888;background:transparent;pointer-events:none;';
  return el;
}

function replay() {
  // The iPhone app always starts at "/", which sends people to Explore or Afiyeat Picks (Index.tsx).
  const url = new URL(location.href);
  url.searchParams.delete('reset');
  url.searchParams.set('launch', '');
  url.hash = '/';
  location.replace(url.toString());
  location.reload();
}

function segmented<T extends string>(name: string, options: [T, string][], value: () => T, onPick: (v: T) => void) {
  const wrap = document.createElement('div');
  wrap.setAttribute('role', 'radiogroup');
  wrap.setAttribute('aria-label', name);
  wrap.style.cssText = 'display:flex;gap:2px;background:#ffffff1f;border-radius:10px;padding:2px;';
  for (const [v, label] of options) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('role', 'radio');
    const on = v === value();
    b.setAttribute('aria-checked', String(on));
    b.style.cssText = `flex:1;min-height:32px;border:0;border-radius:8px;font:600 12px/1 system-ui;padding:0 6px;cursor:pointer;background:${on ? '#fff' : 'transparent'};color:${on ? '#194B38' : '#fff'};`;
    b.onclick = () => { onPick(v); replay(); };
    wrap.appendChild(b);
  }
  return wrap;
}

function button(label: string, onClick: () => void) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.style.cssText = 'flex:1;min-height:32px;border:1px solid #ffffff40;border-radius:8px;background:transparent;color:#fff;font:600 12px/1 system-ui;padding:0 10px;cursor:pointer;';
  b.onclick = onClick;
  return b;
}

function panel() {
  const root = document.createElement('div');
  root.id = 'cp21-launch-preview';
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Launch preview (demo only)');
  root.style.cssText = 'position:fixed;right:8px;bottom:calc(env(safe-area-inset-bottom,0px) + 64px);z-index:2147483646;width:min(300px,calc(100vw - 16px));background:#191B18f2;color:#fff;border-radius:14px;padding:10px;box-shadow:0 8px 24px #0005;font:12px/1.35 system-ui;display:flex;flex-direction:column;gap:7px;';
  const head = document.createElement('div');
  head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';
  const title = document.createElement('strong');
  title.textContent = 'Launch preview · demo';
  const body = document.createElement('div');
  body.style.cssText = 'display:flex;flex-direction:column;gap:7px;';
  let userHid = false;
  const show = (on: boolean) => { body.style.display = on ? 'flex' : 'none'; toggle.textContent = on ? 'Hide' : 'Show'; };
  const toggle = button('Hide', () => { const hidden = body.style.display !== 'none'; userHid = hidden; show(!hidden); });
  // While a launch plays the panel stays folded, so it doesn't cover the logo; it opens again after.
  if (marks.app === undefined) {
    show(false);
    window.addEventListener('afiyeat-launch-stage', (e) => {
      if ((e as CustomEvent<{ stage: string }>).detail.stage !== 'app' || userHid) return;
      // Not over the recovery screen either: it stays folded until Try again has worked.
      const open = () => { if (document.querySelector('[data-testid=session-recovery]')) setTimeout(open, 300); else show(true); };
      setTimeout(open, 50);
    });
  }
  toggle.style.flex = '0';
  head.append(title, toggle);

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:6px;';
  actions.append(
    button('Replay cold launch', replay),
    button('Back from background', () => {
      // What iOS does when the app returns: the page becomes hidden, then visible again. No reload.
      const vis = (v: 'hidden' | 'visible') => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
        document.dispatchEvent(new Event('visibilitychange'));
      };
      vis('hidden');
      setTimeout(() => { vis('visible'); stamp('returned'); }, 500);
    }),
  );
  body.append(
    actions,
    segmented<'in' | 'out'>('Account', [['in', 'Signed in'], ['out', 'Signed out']], () => (signedIn() ? 'in' : 'out'), (v) => {
      if (v === 'out') {
        set(K.signedOut, '1');
        for (const k of Object.keys(localStorage)) if (/^sb-.*-auth-token$/.test(k)) set(k, null);
      } else set(K.signedOut, null);
    }),
    segmented<Session>('Session check', [['fast', 'Fast'], ['normal', 'Normal'], ['slow', 'Slow'], ['failed', 'Failed'], ['hang', 'No answer']], session, (v) => set(K.session, v)),
    segmented<Look>('Appearance', [['light', 'Light'], ['dark', 'Dark']], look, (v) => set(K.appearance, v)),
    segmented<'off' | 'on'>('Reduce Motion', [['off', 'Motion'], ['on', 'Reduce Motion']], () => (reduceMotion() ? 'on' : 'off'), (v) => set(K.reduce, v === 'on' ? '1' : null)),
  );
  timelineEl = document.createElement('pre');
  timelineEl.setAttribute('aria-live', 'polite');
  timelineEl.style.cssText = 'margin:0;white-space:pre-wrap;font:11px/1.4 ui-monospace,monospace;color:#ffffffcc;background:#ffffff10;border-radius:8px;padding:6px 8px;';
  const note = document.createElement('p');
  note.style.cssText = 'margin:0;color:#ffffffa6;font-size:11px;';
  note.textContent = 'Changing a setting replays a cold launch. Appearance and Reduce Motion are simulated for the launch; the rest of the page follows this computer.';
  body.append(timelineEl, note);
  root.append(head, body);
  document.body.appendChild(root);
  paintTimeline();
}
