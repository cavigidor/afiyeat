// Demo build only. Canned answers for the apple-maps Edge Function: place search over a small set of
// invented places, "resolve" for their ids, and no MapKit token (the demo map stands in for MapKit).
import type { ApplePlace } from '@/lib/appleMaps';

const P = (id: string, name: string, address: string, dx: number, dy: number, category: string, countryCode = 'US'): ApplePlace => ({
  id: `demo-${id}`, name, address, latitude: 41.8935 + dy * 0.004, longitude: -87.6345 + dx * 0.005, category, countryCode,
});

export const DEMO_PLACES: ApplePlace[] = [
  P('1', 'Osteria Lumen', '402 N Wells St, Chicago, IL', -2, 0, 'Restaurant'),
  P('2', 'Golden Hour Café', '75 E Walton St, Chicago, IL', 2, 4, 'Cafe'),
  P('3', 'Ferment & Co. Brewery', '1200 W Fulton Market, Chicago, IL', -6, -2, 'Brewery'),
  P('4', 'Northside Wine Bar', '845 N Clark St, Chicago, IL', -1, 3, 'Winery'),
  P('5', 'Paper Plane Books', '29 E Oak St, Chicago, IL', 1, 5, 'Store'),
  P('6', 'Cardamom Bakery', '160 W Superior St, Chicago, IL', -1, 1, 'Bakery'),
  P('7', 'Riverwalk Tacos', '33 W Wacker Dr, Chicago, IL', 0, -3, 'Restaurant'),
  P('8', 'Ritual Roasters', '510 N Halsted St, Chicago, IL', -4, 0, 'Cafe'),
  P('9', 'Market Hall Grocers', '700 N Dearborn St, Chicago, IL', 0, 2, 'Store'),
  P('10', 'Shoyu Ramen Bar', '230 W Huron St, Chicago, IL', -2, -1, 'Restaurant'),
  // Explore's map chips (CP3): a few shops and sights too.
  P('11', 'Lakefront Art Museum', '111 S Lake Shore Dr, Chicago, IL', 5, -4, 'Museum'),
  P('12', 'Old Water Tower', '806 N Michigan Ave, Chicago, IL', 3, 3, 'Landmark'),
  P('13', 'North Pond Park', '2610 N Cannon Dr, Chicago, IL', 1, 9, 'Park'),
  P('14', 'Oak Street Beach', '1000 N Lake Shore Dr, Chicago, IL', 6, 5, 'Beach'),
  P('15', 'Thread & Needle', '1015 N Rush St, Chicago, IL', 2, 6, 'Store'),
  P('16', 'Sip Coffee Lab', '440 N State St, Chicago, IL', 0, 0, 'Cafe'),
  P('17', 'Pilsen Taqueria', '1800 S Halsted St, Chicago, IL', -3, -7, 'Restaurant'),
  // CP5: Bars & Nightlife and Things to Do.
  P('18', 'The Velvet Room', '22 W Hubbard St, Chicago, IL', -1, -2, 'Nightlife'),
  P('19', 'Skyline Rooftop Lounge', '160 E Huron St, Chicago, IL', 3, 1, 'Nightlife'),
  P('20', 'Lucky Strike Lanes', '322 E Illinois St, Chicago, IL', 4, -1, 'Bowling'),
  P('21', 'Lakeshore Comedy Theater', '1608 N Wells St, Chicago, IL', -2, 7, 'Theater'),
  P('22', 'River North Music Hall', '520 N Kingsbury St, Chicago, IL', -5, 1, 'MusicVenue'),
];

const community = (appleId: string, rating: number | null, been: number, saved: number) => {
  const p = DEMO_PLACES.find((x) => x.id === `demo-${appleId}`)!;
  return {
    place_id: `community-${appleId}`, apple_place_id: p.id, name: p.name, address: p.address, latitude: p.latitude, longitude: p.longitude,
    category: p.category, price_level: 2, avg_rating: rating, rating_count: rating == null ? 0 : been, contributor_count: been, saved_count: saved, type_names: [],
  };
};
/** Places other demo people have been to (get_discovery_places). */
export const DEMO_COMMUNITY_PLACES = [community('1', 8.7, 4, 2), community('8', 9.1, 3, 1), community('7', null, 0, 3)];

const list = (name: string, icon: string, items: number, who: { id: string; username: string; display_name: string; avatar_emoji: string; avatar_color: string } | null) => ({
  list_id: who ? `community-list-${name}` : null, list_name: name, list_icon: icon, item_count: items,
  user_id: who?.id ?? null, username: who?.username ?? null, display_name: who?.display_name ?? null,
  avatar_emoji: who?.avatar_emoji ?? null, avatar_color: who?.avatar_color ?? null, is_anonymous: !who, discovery_token: who ? null : `token-${name}`,
});
const ALEX = { id: 'd0000000-0000-4000-8000-000000000002', username: 'alex_tastes', display_name: 'Alex', avatar_emoji: '🐼', avatar_color: '#26A69A' };
/** Lists other demo people share (get_explore_lists): identified and anonymous. */
export const DEMO_COMMUNITY_LISTS = [
  list('Natural wines worth finding', '🍷', 12, ALEX),
  list('Bottles under $25', '🍷', 8, null),
  list('Books that changed how I cook', '📚', 9, ALEX),
  list('Sci-fi to rewatch', '🎬', 15, null),
];

export function demoApplePlaces(body: Record<string, unknown>) {
  const action = String(body.action ?? '');
  if (action === 'search') {
    const q = String(body.query ?? '').trim().toLowerCase();
    if (!q) return { results: [] };
    const words = q.split(/\s+/);
    return { results: DEMO_PLACES.filter((p) => words.every((w) => `${p.name} ${p.category} ${p.address}`.toLowerCase().includes(w))).slice(0, 8) };
  }
  if (action === 'resolve') {
    const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
    return { places: Object.fromEntries(DEMO_PLACES.filter((p) => ids.includes(p.id)).map((p) => [p.id, p])) };
  }
  return { error: 'Not available in the demo.' };
}
