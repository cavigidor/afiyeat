// Browser-only CP24 walkthrough. All names and addresses below are fixtures.
import { uuid, type DemoDb } from './backend';
import { isDoneStatus, isWishStatus } from '@/lib/statusMeaning';
import type { CopyReview, CopyReviewItem } from '@/lib/copySelectedItems';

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

export class DemoCopyError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

function copyContext(args: Record<string, unknown>, db: DemoDb, viewer: string) {
  const member = (id: unknown) => db.shared_lists.find((row) => row.id === id && [row.user_a, row.user_b].includes(viewer));
  const target = args.p_target ? member(args.p_target) : undefined;
  const source = args.p_kind === 'shared' ? member(args.p_source) :
    args.p_kind === 'personal' ? db.custom_lists.find((row) => row.id === args.p_source && row.user_id === viewer) : null;
  const icon = String(source?.icon ?? '🍽️');
  const partner = args.p_partner;
  const ids = args.p_items as string[];
  if (args.p_viewer !== viewer || !Array.isArray(ids) || !ids.length || !partner || partner === viewer
      || ((args.p_kind !== 'restaurants') && !source)
      || (args.p_target && (!target || target.icon !== icon || ![target.user_a, target.user_b].includes(partner)))) {
    throw new DemoCopyError('42501', 'This share request is unavailable.');
  }
  return { member, target, source, icon, partner, ids };
}

function byOrder(a: Record<string, unknown>, b: Record<string, unknown>) {
  return Number(a.sort_order ?? Infinity) - Number(b.sort_order ?? Infinity) || String(a.id).localeCompare(String(b.id));
}

async function makeDemoPlan(args: Record<string, unknown>, db: DemoDb, viewer: string) {
  const context = copyContext(args, db, viewer);
  const { source, target, ids, icon } = context;
  const rows = (args.p_kind === 'restaurants' ? db.restaurants.filter((row) => row.user_id === viewer)
    : args.p_kind === 'personal' ? db.custom_list_items.filter((row) => row.list_id === source?.id && row.user_id === viewer)
    : db.shared_list_items.filter((row) => row.list_id === source?.id)).filter((row) => ids.includes(String(row.id)));
  const sourceStatuses = args.p_kind === 'personal' ? db.custom_list_statuses : db.shared_list_statuses;
  const categories = args.p_kind === 'restaurants' ? db.folders : args.p_kind === 'personal' ? db.custom_list_types : db.shared_list_types;
  const items = rows.map((row) => {
    const status = source?.id ? sourceStatuses.find((entry) => entry.list_id === source.id && entry.id === row.status_id) : undefined;
    const modernLabel = status ? String(status.name) : null;
    const legacyDone = row.status === 'done' || row.status === 'went_to';
    const meaning: CopyReviewItem['meaning'] = status
      ? (status.meaning as CopyReviewItem['meaning'] | undefined) ??
        (isDoneStatus(modernLabel) ? 'done' : isWishStatus(modernLabel) ? 'wish' : 'other')
      : legacyDone ? 'done' : 'wish';
    const label = modernLabel ?? (legacyDone ? 'Been There' : 'To Go');
    const matching = target ? db.shared_list_statuses.filter((entry) => entry.list_id === target.id && entry.meaning === meaning).sort(byOrder) : [];
    const targetStatus = matching.find((entry) => String(entry.name).toLowerCase() === label.toLowerCase()) ?? matching[0];
    const ownCategories = new Set([row.type_id, ...(Array.isArray(row.type_ids) ? row.type_ids : []), ...(Array.isArray(row.folder_ids) ? row.folder_ids : [])]);
    const category_map = categories.filter((category) => ownCategories.has(category.id)).map((category) => {
      const name = String(category.name);
      const mapped = target && db.shared_list_types.find((entry) => entry.list_id === target.id && entry.name === name);
      return { name, targetName: target ? mapped ? String(mapped.name) : null : name, targetId: mapped ? mapped.id : null };
    });
    return { id: String(row.id), name: String(row.name), revision: row.updated_at ?? null, meaning, label, target_label: target
      ? targetStatus ? String(targetStatus.name) : null : label, target_status: targetStatus?.id, category_map,
      source_status: row.status_id, source_order: status?.sort_order, target_order: targetStatus?.sort_order, place: row.apple_place_id };
  }).sort((a, b) => a.id.localeCompare(b.id));
  // The demo mirrors review invalidation without depending on PostgREST.
  const payload = JSON.stringify([args.p_kind, source, target, args.p_name, args.p_partner, [...ids].sort(), items]);
  const version = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))))
    .map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return { ...context, version, items, sourceName: String(source?.name ?? 'My Restaurants'), icon,
    destinationName: String(target?.name ?? args.p_name) };
}

export async function demoReviewSelection(args: Record<string, unknown>, db: DemoDb, viewer: string): Promise<CopyReview> {
  const { version, items, sourceName, icon, destinationName } = await makeDemoPlan(args, db, viewer);
  return { version, sourceName, icon, destinationName, items: items.map((item) => ({
    id: item.id, name: item.name, revision: typeof item.revision === 'string' ? item.revision : null,
    meaning: item.meaning, label: item.label, target_label: item.target_label, category_map: item.category_map,
  })) };
}

export async function demoCopySelection(args: Record<string, unknown>, db: DemoDb, viewer: string) {
  const { member, target, source, icon, partner, ids } = copyContext(args, db, viewer);
  const requests = db.cp24_receipts ??= [];
  const signature = JSON.stringify([args.p_kind, args.p_source, args.p_target, partner, args.p_name, [...ids].sort(), args.p_review]);
  const previous = requests.find((entry) => entry.request === args.p_request || (!target && entry.signature === signature));
  if (previous) {
    if (previous.signature !== signature || !member(previous.listId)) throw new DemoCopyError('42501', 'The previous share is unavailable.');
    return { listId: previous.listId, added: previous.added, alreadyPresent: previous.alreadyPresent, unavailable: previous.unavailable, reused: true };
  }
  const plan = await makeDemoPlan(args, db, viewer);
  if (args.p_review !== plan.version || (!target && plan.items.length !== ids.length)) {
    throw new DemoCopyError('23514', 'The reviewed selection or list settings changed.');
  }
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
    for (const item of plan.items) {
      if (!db.shared_list_statuses.some((entry) => entry.list_id === listId && entry.meaning === item.meaning && entry.name === item.label)) {
        db.shared_list_statuses.push({ id: uuid(), list_id: listId, name: item.label, meaning: item.meaning, sort_order: item.source_order ?? 2, user_id: viewer });
      }
      for (const category of item.category_map) {
        if (!db.shared_list_types.some((entry) => entry.list_id === listId && entry.name === category.name)) {
          db.shared_list_types.push({ id: uuid(), list_id: listId, name: category.name, user_id: viewer });
        }
      }
    }
  }
  let added = 0;
  let alreadyPresent = 0;
  let unavailable = ids.length - plan.items.length;
  for (const item of plan.items) {
    const existing = target && db.shared_list_items.some((row) => row.list_id === listId &&
      (row.demo_source_id === item.id || (item.place && row.apple_place_id === item.place)));
    if (existing) { alreadyPresent++; continue; }
    const status = target ? item.target_status : db.shared_list_statuses.find((entry) =>
      entry.list_id === listId && entry.meaning === item.meaning && entry.name === item.label)?.id;
    if (!status) { unavailable++; continue; }
    const typeIds = target ? item.category_map.flatMap((category) => category.targetId ?? []) :
      db.shared_list_types.filter((entry) => entry.list_id === listId && item.category_map.some((category) => category.name === entry.name)).map((entry) => entry.id);
    db.shared_list_items.push({ id: uuid(), list_id: listId, added_by: viewer, name: item.name,
      apple_place_id: source?.show_location !== false && target?.show_location !== false ? item.place : null,
      status_id: status, status: item.meaning === 'done' ? 'went_to' : 'to_go', demo_source_id: item.id,
      type_ids: typeIds, created_at: now, updated_at: now });
    added++;
  }
  const result = { listId, added, alreadyPresent, unavailable };
  requests.push({ ...result, signature, request: args.p_request });
  return result;
}
