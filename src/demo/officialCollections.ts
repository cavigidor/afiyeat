// Demo build only (never bundled into the production app): sample Afiyeat Picks for click-through
// testing. Every place and title here is invented, and each collection says it is a demo. Real
// collections are curated, verified and approved by the owner, then published from an admin account.
const item = (id: string, name: string, note: string | null, appleId: string | null = null) => ({
  id: `demo-pick-item-${id}`, name, note, apple_place_id: appleId, address: null, latitude: null, longitude: null,
});
const DEMO_NOTE = 'Demo collection with invented sample content, for testing only.';

const COLLECTIONS = [
  {
    list_id: 'demo-pick-coffee', title: 'Chicago - Coffee Shops to Explore', preset_key: 'coffee_shops', city: 'Chicago', cover: 'sunrise',
    description: `Calm corners, good pour-overs and places to linger. ${DEMO_NOTE}`,
    items: [
      item('c1', 'Sip Coffee Lab', 'Bright, quiet mornings; ask what is on pour-over.', 'demo-16'),
      item('c2', 'Golden Hour Café', 'Big windows and a long counter for working.', 'demo-2'),
      item('c3', 'Ritual Roasters', 'Roasts in house; the seasonal espresso changes weekly.', 'demo-8'),
    ],
  },
  {
    list_id: 'demo-pick-todo', title: 'Chicago - Things to Do', preset_key: 'things_to_do', city: 'Chicago', cover: 'garden',
    description: `A mix of indoors and out for a free afternoon. ${DEMO_NOTE}`,
    items: [
      item('t1', 'Lakefront Art Museum', 'Go late on weekdays when it is quiet.', 'demo-11'),
      item('t2', 'North Pond Park', 'A loop walk that works in any season.', 'demo-13'),
      item('t3', 'Lakeshore Comedy Theater', 'Book the early show.', 'demo-21'),
    ],
  },
  {
    list_id: 'demo-pick-date', title: 'Chicago - Date Night Restaurants', preset_key: 'restaurants', city: 'Chicago', cover: 'evening',
    description: `Warm rooms and menus worth sharing. ${DEMO_NOTE}`,
    items: [
      item('d1', 'Osteria Lumen', 'Share a few small plates and the pasta of the day.', 'demo-1'),
      item('d2', 'Shoyu Ramen Bar', 'Counter seats, quick and cosy.', 'demo-10'),
    ],
  },
  {
    list_id: 'demo-pick-movies', title: 'Essential Movies', preset_key: 'movies', city: null, cover: 'ink',
    description: `Films to start with. ${DEMO_NOTE}`,
    items: [item('m1', 'The Lantern Keeper (demo title)', 'A slow, beautiful mystery.'), item('m2', 'Northbound (demo title)', 'A road movie with heart.')],
  },
  {
    list_id: 'demo-pick-books', title: 'Books Worth Reading', preset_key: 'books', city: null, cover: 'classic',
    description: `Short, memorable reads. ${DEMO_NOTE}`,
    items: [item('b1', 'Salt and Saffron (demo title)', 'Essays about cooking at home.'), item('b2', 'The Quiet Orchard (demo title)', null)],
  },
  {
    list_id: 'demo-pick-weekend', title: 'Weekend Activities', preset_key: 'things_to_do', city: 'Chicago', cover: 'classic',
    description: `Easy plans for a Saturday. ${DEMO_NOTE}`,
    items: [item('w1', 'Oak Street Beach', 'Early morning swim or a sunset walk.', 'demo-14'), item('w2', 'Lucky Strike Lanes', 'Good with a group.', 'demo-20')],
  },
];

export function demoOfficialCollections(args: Record<string, unknown>) {
  const preset = (args.p_preset as string | null) ?? null;
  return COLLECTIONS.filter((c) => !preset || c.preset_key === preset).map(({ items, ...c }, i) => ({
    ...c, item_count: items.length, status: 'published', sort_order: i,
  }));
}

export function demoOfficialCollection(args: Record<string, unknown>) {
  const c = COLLECTIONS.find((x) => x.list_id === args.p_list_id);
  return c ? { ...c, status: 'published' } : null;
}
