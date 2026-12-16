// Browser-only CP24 walkthrough. All names and addresses below are fixtures.
import { uuid, type DemoDb } from './backend';

const names = [
  'Alder & Ash', 'Amber Kitchen', 'Barrow Supper Club', 'Basil House', 'Birch Noodle Bar',
  'Cedar Table', 'Copper Spoon', 'Cypress Bistro', 'Elm Street Diner', 'Fern & Fig',
  'Foxglove Cafe', 'Ginkgo Grill', 'Harbor Kitchen', 'Hazel Room', 'Juniper Lunch Counter',
  'Linden Market', 'Maple & Olive', 'Marigold Cafe', 'Mulberry Table', 'Oak & Honey',
  'Oyster Leaf', 'Paper Lantern Kitchen', 'Pine Street Pantry', 'Saffron Room', 'Willow Table',
];

export function seedBulkLists(db: DemoDb, viewer: string) {
  if (db.restaurants.some((row) => row.id === 'cp24-restaurant-1')) return;
  const category = 'cp24-manhattan-cuisine';
  db.folders.push({ id: category, user_id: viewer, name: 'Dinner', color: '#D2452B', icon: '🍽️', sort_order: 0 });
  names.forEach((name, index) => db.restaurants.push({
    id: `cp24-restaurant-${index + 1}`, name, user_id: viewer, status: 'to_go',
    address: `${20 + index} Sample Street, ${index % 2 === 0 ? 'Chelsea' : 'Upper East Side'}, Manhattan, New York, NY 10001, USA`,
    notes: 'Private demo reservation note', folder_ids: [category], rating: null,
    created_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-01T12:00:00Z',
  }));
  db.restaurants.push({ id: 'cp24-brooklyn', name: 'Brooklyn Fixture', user_id: viewer, status: 'to_go',
    address: '1 Sample Street, Brooklyn, NY 11201', folder_ids: [category],
    created_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-01T12:00:00Z' });
}

export function demoCopySelection(args: Record<string, unknown>, db: DemoDb, viewer: string) {
  const member = (id: unknown) => db.shared_lists.find((row) => row.id === id && [row.user_a, row.user_b].includes(viewer));
  const target = args.p_target ? member(args.p_target) : undefined;
  const source = args.p_kind === 'shared' ? member(args.p_source) :
    args.p_kind === 'personal' ? db.custom_lists.find((row) => row.id === args.p_source && row.user_id === viewer) : null;
  const icon = source?.icon ?? '🍽️';
  const partner = args.p_partner;
  const ids = args.p_items as string[];
  if (args.p_viewer !== viewer || !Array.isArray(ids) || !ids.length || !partner || partner === viewer
      || ((args.p_kind !== 'restaurants') && !source)
      || (args.p_target && (!target || target.icon !== icon || ![target.user_a, target.user_b].includes(partner)))) {
    throw new Error('This share request is unavailable.');
  }

  const requests = db.cp24_receipts ??= [];
  const signature = JSON.stringify([args.p_kind, args.p_source, args.p_target, partner, args.p_name, [...ids].sort()]);
  const previous = requests.find((entry) => entry.request === args.p_request || (!target && entry.signature === signature));
  if (previous && previous.signature === signature && member(previous.listId)) {
    return { listId: previous.listId, added: previous.added, alreadyPresent: previous.alreadyPresent, unavailable: previous.unavailable, reused: true };
  }
  const rows = (args.p_kind === 'restaurants' ? db.restaurants.filter((row) => row.user_id === viewer)
    : args.p_kind === 'personal' ? db.custom_list_items.filter((row) => row.list_id === source?.id && row.user_id === viewer)
    : db.shared_list_items.filter((row) => row.list_id === source?.id)).filter((row) => ids.includes(String(row.id)));
  if (!target && rows.length !== ids.length) throw new Error('Some selected items are unavailable.');
  const listId = target?.id ?? uuid();
  const now = new Date().toISOString();
  if (!target) {
    db.shared_lists.push({ id: listId, name: args.p_name, user_a: viewer, user_b: partner,
      icon, color: source?.color ?? '#D2452B', show_location: source?.show_location ?? true,
      show_rating: true, show_price: true, show_notes: true, show_photos: false, created_at: now, updated_at: now });
    db.shared_list_statuses.push(
      { id: uuid(), list_id: listId, name: 'To Go', meaning: 'wish', sort_order: 0, user_id: viewer },
      { id: uuid(), list_id: listId, name: 'Been There', meaning: 'done', sort_order: 1, user_id: viewer },
    );
  }
  let added = 0;
  let alreadyPresent = 0;
  for (const row of rows) {
    const existing = target && db.shared_list_items.some((item) => item.list_id === listId &&
      (item.demo_source_id === row.id || (row.apple_place_id && item.apple_place_id === row.apple_place_id)));
    if (existing) { alreadyPresent++; continue; }
    const done = row.status === 'done' || row.status === 'went_to';
    const status = db.shared_list_statuses.find((entry) => entry.list_id === listId && entry.meaning === (done ? 'done' : 'wish'));
    db.shared_list_items.push({ id: uuid(), list_id: listId, added_by: viewer, name: row.name, apple_place_id: row.apple_place_id,
      status_id: status?.id, status: done ? 'went_to' : 'to_go', demo_source_id: row.id, type_ids: [], created_at: now, updated_at: now });
    added++;
  }
  const result = { listId, added, alreadyPresent, unavailable: ids.length - rows.length };
  requests.push({ ...result, signature, request: args.p_request });
  return result;
}
