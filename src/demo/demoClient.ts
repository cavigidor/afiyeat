// Demo build only (vite --mode demo): vite.config.ts points "@/integrations/supabase/client" here.
// Same export as the real client, but every request is answered in the browser by demo/backend.ts
// from fixture data kept in this browser's storage. Nothing is sent to Supabase or any server.
import { demoCopySelection, demoReviewSelection, seedBulkLists } from './bulkLists';
import { demoOfficialCollection, demoOfficialCollections } from './officialCollections';
import { demoGuestRpc, demoGuestSettings } from './guest';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { createDemoFetch, demoUser, type DemoDb } from './backend';
import { demoFixtures, DEMO_BASE_URL, DEMO_USER } from './fixtures';
import { demoImage } from './images';
import { installFakeMapKit } from './fakeMapKit';
import { demoNetwork, installLoadingPreview, networkFails, requestLatency, uploadLatency, wait } from './loadingPreview';
import { installLaunchPreview, simulateLaunchSession } from './launchPreview';
import { installGlobePreview } from './globePreview/flag';
import { installMotionPreview } from './motionPreview/flag';

// CP21A: before anything renders - the simulated native launch screen and the launch settings.
installLaunchPreview();
installGlobePreview();
installMotionPreview();
import { demoApplePlaces, DEMO_COMMUNITY_LISTS, DEMO_COMMUNITY_PLACES } from './places';

const DB_KEY = 'afiyeat-demo-db-v1';
const UPLOADS_KEY = 'afiyeat-demo-uploads-v1';

function load<T>(key: string, fallback: () => T): T {
  try {
    if (new URLSearchParams(location.search).has('reset')) localStorage.removeItem(key);
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as T;
  } catch { /* storage unavailable: start fresh */ }
  return fallback();
}
function save(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* full or unavailable: keep in memory */ }
}

import { queryClient } from '@/lib/queryClient';
const db: DemoDb = load(DB_KEY, demoFixtures);
// CP17: guest switches (older saved demo data gets the starting ones too).
if (!db.guest_profile_settings) demoGuestSettings(db);
if (new URLSearchParams(location.search).has('cp24')) {
  seedBulkLists(db, DEMO_USER.id);
  Object.assign(window, {
    __qaCp24Rename: (oldName: string, newName: string) => {
      const item = db.restaurants.find((row) => row.name === oldName && String(row.id).startsWith('cp24-restaurant-'));
      if (!item) throw new Error('CP24 fixture item missing.');
      item.name = newName;
      item.updated_at = new Date().toISOString();
      save(DB_KEY, db);
    },
  });
}
save(DB_KEY, db); // so a fresh preview's data is readable (and survives reloads) before the first change
// Browser QA only. Change fixture visibility, then request the same revalidation as foreground.
const originalLists = db.shared_lists;
Object.assign(window, {
  __qaMembership: (allowed: boolean) => {
    db.shared_lists = allowed ? originalLists : [];
    return queryClient.refetchQueries({ queryKey: ['shared_list'], type: 'active' });
  },
});
const uploads: Record<string, string> = load(UPLOADS_KEY, () => ({}));

const demoFetch = createDemoFetch({
  baseUrl: DEMO_BASE_URL,
  user: DEMO_USER,
  db,
  latencyMs: requestLatency, // 120 ms, or the CP20A preview's simulated network
  offline: networkFails,
  onChange: (d) => save(DB_KEY, d),
  rpc: {
    get_shared_preview: () => null,
    review_selected_shared_items: (args, data) => demoReviewSelection(args, data, DEMO_USER.id),
    copy_selected_shared_items: async (args, data) => {
      const result = await demoCopySelection(args, data, DEMO_USER.id);
      save(DB_KEY, data);
      return result;
    },
    claim_device_token: () => null,
    get_passport_summary: () => ({ countries: 0, cities: 0, places: 0 }),
    // Explore (CP3): what other people on Afiyeat made visible - invented, like everything here.
    get_discovery_places: () => DEMO_COMMUNITY_PLACES,
    // Afiyeat Picks (CP11): invented sample collections, demo build only.
    get_official_collections: (args) => demoOfficialCollections(args),
    // The demo person curates no official collections (CP15 owner-specific lookup).
    my_official_list_ids: () => [],
    get_official_collection: (args) => demoOfficialCollection(args),
    has_role: () => false,
    // CP17 guest browsing (same rules as db/proposals/guest_browsing.sql).
    ...demoGuestRpc,
    get_explore_lists: (args) => {
      const q = String(args.p_query ?? '').trim().toLowerCase();
      return DEMO_COMMUNITY_LISTS.filter((l) => !q || l.list_name.toLowerCase().includes(q));
    },
  },
  functions: { 'apple-maps': demoApplePlaces },
});

// The session the app finds on launch: the demo user, never expiring.
const storageKey = `sb-${new URL(DEMO_BASE_URL).hostname.split('.')[0]}-auth-token`;
try {
  if (new URLSearchParams(location.search).has('reset')) localStorage.removeItem('afiyeat-demo-signed-out');
  // CP17: ?guest opens the demo signed out (browsing without an account); sign in from there as usual.
  if (new URLSearchParams(location.search).has('guest')) {
    localStorage.setItem('afiyeat-demo-signed-out', '1');
    localStorage.removeItem(storageKey);
  }
  // 'afiyeat-demo-signed-out' = '1' shows the sign-in screens instead (used by the screenshot scenes).
  if (!localStorage.getItem(storageKey) && localStorage.getItem('afiyeat-demo-signed-out') !== '1') {
    localStorage.setItem(storageKey, JSON.stringify({
      access_token: 'demo-access-token', token_type: 'bearer', expires_in: 315360000,
      expires_at: Math.floor(Date.now() / 1000) + 315360000, refresh_token: 'demo-refresh-token', user: demoUser(DEMO_USER),
    }));
  }
} catch { /* without storage the app shows the sign-in screen */ }

// Realtime would try to open a socket to the demo host; this one simply never connects.
class NoSocket {
  readyState = 0;
  onopen: unknown = null; onclose: unknown = null; onerror: unknown = null; onmessage: unknown = null;
  constructor(_url: string) {}
  send() {}
  close() {}
}

export const supabase = createClient<Database>(DEMO_BASE_URL, 'demo-anon-key', {
  auth: { storage: localStorage, persistSession: true, autoRefreshToken: false },
  global: { fetch: demoFetch as typeof fetch },
  realtime: { transport: NoSocket as unknown as typeof WebSocket },
});
simulateLaunchSession(supabase as never);

// Storage: images load through <img src>, which no fetch hook can answer, so signing returns a data
// URL - the uploaded picture itself, or a generated placeholder for fixture paths.
const toDataUrl = (file: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(r.error);
  r.readAsDataURL(file);
});
const objectUrl = (bucket: string, path: string) => `${DEMO_BASE_URL}/storage/v1/object/public/${bucket}/${path}`;
supabase.storage.from = ((bucket: string) => ({
  async upload(path: string, file: Blob) {
    await wait(uploadLatency());
    if (networkFails()) return { data: null, error: new Error('Upload failed (simulated by the demo)') };
    uploads[`${bucket}/${path}`] = await toDataUrl(file);
    save(UPLOADS_KEY, uploads);
    return { data: { id: path, path, fullPath: `${bucket}/${path}` }, error: null };
  },
  async createSignedUrl(path: string) {
    if (demoNetwork()) await wait(requestLatency());
    if (networkFails()) return { data: null, error: new Error('Signing failed (simulated by the demo)') };
    return { data: { signedUrl: uploads[`${bucket}/${path}`] ?? demoImage(path) }, error: null };
  },
  async createSignedUrls(paths: string[]) {
    if (demoNetwork()) await wait(requestLatency());
    if (networkFails()) return { data: null, error: new Error('Signing failed (simulated by the demo)') };
    return { data: paths.map((path) => ({ path, signedUrl: uploads[`${bucket}/${path}`] ?? demoImage(path), error: null })), error: null };
  },
  async remove(paths: string[]) {
    paths.forEach((p) => delete uploads[`${bucket}/${p}`]);
    save(UPLOADS_KEY, uploads);
    return { data: paths.map((name) => ({ name })), error: null };
  },
  getPublicUrl(path: string) { return { data: { publicUrl: objectUrl(bucket, path) } }; },
})) as unknown as typeof supabase.storage.from;

installFakeMapKit();
installLoadingPreview();

// A small, always-visible marker so nobody mistakes the preview for the real app.
function ribbon() {
  const el = document.createElement('div');
  el.setAttribute('role', 'note');
  el.style.cssText = 'position:fixed;top:calc(env(safe-area-inset-top,0px) + 2px);left:50%;transform:translateX(-50%);z-index:2147483647;display:flex;gap:6px;align-items:center;font:700 9px/1 system-ui;letter-spacing:.06em;color:#fff;background:#111b;border-radius:999px;padding:3px 3px 3px 8px;pointer-events:auto;';
  el.innerHTML = '<span>DEMO</span>';
  el.title = 'Demo data in this browser only. Nothing is saved online.';
  const reset = document.createElement('button');
  reset.textContent = 'Reset';
  reset.style.cssText = 'font:inherit;letter-spacing:0;color:#111;background:#fff;border:0;border-radius:999px;padding:2px 6px;';
  // The demo has its own origin, so Reset clears everything it kept (data, uploads, remembered views and lists).
  reset.onclick = () => { try { localStorage.clear(); } catch { /* ignore */ } location.reload(); };
  el.appendChild(reset);
  document.body.appendChild(el);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ribbon); else ribbon();
