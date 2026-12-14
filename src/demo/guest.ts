// Demo build only (never bundled into the production app): the CP17 guest_* functions, answered in the
// browser from the demo data with the same rules as db/proposals/guest_browsing.sql - a profile shows to
// guests only if its owner switched it on and it isn't private; a list only if its owner switched it on,
// it is a preset list shown on the profile, and its profile qualifies; collections only if published and
// approved. Only the allowlisted fields are returned.
import type { DemoDb } from './backend';
import { DEMO_USER } from './fixtures';
import { demoOfficialCollection, demoOfficialCollections } from './officialCollections';

type Row = Record<string, unknown>;
const PRESET_ICONS: Record<string, string> = {
  '🍽️': 'restaurants', '🍸': 'drinks', '🫘': 'coffee_beans', '🎬': 'movies', '🛍️': 'stores', '🌍': 'travel',
  '☕': 'coffee_shops', '📺': 'shows', '📚': 'books', '🎵': 'concerts', '🍷': 'wines', '🍺': 'beers',
  '🍹': 'bars_nightlife', '🎟️': 'things_to_do',
};
/** Demo: collections an admin approved for guests (the rest stay for signed-in people only). */
export const DEMO_GUEST_APPROVED = new Set(['demo-pick-coffee', 'demo-pick-todo', 'demo-pick-date', 'demo-pick-movies']);

const limitOf = (v: unknown) => Math.min(Math.max(Number(v ?? 20) || 20, 1), 50);
const offsetOf = (v: unknown) => Math.min(Math.max(Number(v ?? 0) || 0, 0), 10000);
const rows = (db: DemoDb, t: string) => (db[t] ?? []) as Row[];
const setting = (db: DemoDb, t: string, key: string, v: unknown) => rows(db, t).find((r) => r[key] === v);

function profileEligible(db: DemoDb, userId: unknown) {
  const p = rows(db, 'profiles').find((r) => r.user_id === userId);
  return !!p && !p.is_private && !!p.username && setting(db, 'guest_profile_settings', 'user_id', userId)?.allow_guests === true;
}
function listEligible(db: DemoDb, userId: unknown, listId: unknown) {
  const l = rows(db, 'custom_lists').find((r) => r.id === listId);
  return !!l && l.user_id === userId && profileEligible(db, userId) && l.visibility === 'profile' &&
    !!PRESET_ICONS[String(l.icon)] && setting(db, 'guest_list_settings', 'list_id', listId)?.allow_guests === true;
}
const person = (p: Row) => ({ user_id: p.user_id, username: p.username, display_name: p.display_name, avatar_emoji: p.avatar_emoji, avatar_color: p.avatar_color });
const itemsOf = (db: DemoDb, l: Row) => rows(db, 'custom_list_items')
  .filter((i) => i.list_id === l.id && i.user_id === l.user_id)
  .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));

export const demoGuestRpc = {
  guest_collection_presets: () => {
    const counts = new Map<string, number>();
    for (const c of demoOfficialCollections({ p_preset: null }).filter((x) => DEMO_GUEST_APPROVED.has(x.list_id))) {
      counts.set(c.preset_key, (counts.get(c.preset_key) ?? 0) + 1);
    }
    return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([preset_key, collection_count]) => ({ preset_key, collection_count }));
  },
  guest_collections: (a: Row) => demoOfficialCollections({ p_preset: a.p_preset ?? null })
    .filter((c) => DEMO_GUEST_APPROVED.has(c.list_id))
    .slice(offsetOf(a.p_offset), offsetOf(a.p_offset) + limitOf(a.p_limit))
    .map(({ status: _s, sort_order: _o, ...c }) => c),
  guest_collection: (a: Row) => {
    if (!DEMO_GUEST_APPROVED.has(String(a.p_list_id))) return null;
    const c = demoOfficialCollection({ p_list_id: a.p_list_id });
    if (!c) return null;
    const { status: _s, items, ...rest } = c;
    const off = offsetOf(a.p_offset);
    return { ...rest, source_label: 'Afiyeat Picks', item_count: items.length,
      items: items.slice(off, off + limitOf(a.p_limit)).map((i) => ({ id: i.id, name: i.name, note: i.note })) };
  },
  guest_search_profiles: (a: Row, db: DemoDb) => {
    const q = String(a.p_query ?? '').trim().toLowerCase();
    if (q.length < 2 || q.length > 50) return [];
    const off = offsetOf(a.p_offset);
    return rows(db, 'profiles')
      .filter((p) => profileEligible(db, p.user_id) &&
        (String(p.username).toLowerCase().startsWith(q) || String(p.display_name ?? '').toLowerCase().includes(q)))
      .slice(off, off + limitOf(a.p_limit)).map(person);
  },
  guest_profile: (a: Row, db: DemoDb) => {
    if (!profileEligible(db, a.p_user_id)) return null;
    const p = rows(db, 'profiles').find((r) => r.user_id === a.p_user_id)!;
    const lists = rows(db, 'custom_lists').filter((l) => l.user_id === a.p_user_id && listEligible(db, a.p_user_id, l.id));
    const off = offsetOf(a.p_offset);
    return { ...person(p), list_count: lists.length,
      lists: lists.slice(off, off + limitOf(a.p_limit)).map((l) => ({
        list_id: l.id, name: l.name, preset_key: PRESET_ICONS[String(l.icon)], icon: l.icon, color: l.color, item_count: itemsOf(db, l).length,
      })) };
  },
  guest_list: (a: Row, db: DemoDb) => {
    if (!listEligible(db, a.p_user_id, a.p_list_id)) return null;
    const l = rows(db, 'custom_lists').find((r) => r.id === a.p_list_id)!;
    const p = rows(db, 'profiles').find((r) => r.user_id === l.user_id)!;
    const types = rows(db, 'custom_list_types').filter((t) => t.list_id === l.id);
    const all = itemsOf(db, l);
    const off = offsetOf(a.p_offset);
    return {
      list_id: l.id, user_id: l.user_id, name: l.name, preset_key: PRESET_ICONS[String(l.icon)], icon: l.icon, color: l.color,
      item_count: all.length, owner: person(p),
      items: all.slice(off, off + limitOf(a.p_limit)).map((i) => ({
        name: i.name,
        categories: types.filter((t) => t.id === i.type_id || ((i.type_ids as string[] | null) ?? []).includes(String(t.id))).map((t) => t.name).sort(),
      })),
    };
  },
  // The signed-in demo person's own switches.
  my_guest_visibility: (_a: Row, db: DemoDb) => ({
    profile: setting(db, 'guest_profile_settings', 'user_id', DEMO_USER.id)?.allow_guests === true,
    lists: rows(db, 'guest_list_settings').filter((s) => s.user_id === DEMO_USER.id && s.allow_guests).map((s) => s.list_id),
  }),
  set_my_guest_profile_visibility: (a: Row, db: DemoDb) => {
    db.guest_profile_settings = rows(db, 'guest_profile_settings').filter((s) => s.user_id !== DEMO_USER.id);
    db.guest_profile_settings.push({ user_id: DEMO_USER.id, allow_guests: a.p_allow === true });
    return a.p_allow === true;
  },
  set_my_guest_list_visibility: (a: Row, db: DemoDb) => {
    const l = rows(db, 'custom_lists').find((r) => r.id === a.p_list_id && r.user_id === DEMO_USER.id);
    if (!l) throw new Error('not_your_list');
    if (a.p_allow === true && !PRESET_ICONS[String(l.icon)]) throw new Error('not_a_preset_list');
    if (a.p_allow === true && l.visibility !== 'profile') throw new Error('list_not_on_profile');
    db.guest_list_settings = rows(db, 'guest_list_settings').filter((s) => s.list_id !== a.p_list_id);
    db.guest_list_settings.push({ list_id: a.p_list_id, user_id: DEMO_USER.id, allow_guests: a.p_allow === true });
    return a.p_allow === true;
  },
};

/** Demo starting point: Sam's profile, Wines and Coffee Shops are open to guests; everyone else's isn't. */
export function demoGuestSettings(db: DemoDb) {
  const byName = (name: string) => rows(db, 'custom_lists').find((l) => l.user_id === DEMO_USER.id && l.name === name)?.id;
  db.guest_profile_settings = [{ user_id: DEMO_USER.id, allow_guests: true }];
  db.guest_list_settings = ['Wines', 'Coffee Shops'].map(byName).filter(Boolean)
    .map((list_id) => ({ list_id, user_id: DEMO_USER.id, allow_guests: true }));
}
