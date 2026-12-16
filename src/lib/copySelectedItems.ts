import { supabase } from '@/integrations/supabase/client';
import { fetchListPages } from '@/lib/listPages';

export type BulkSource = {
  kind: 'restaurants' | 'personal' | 'shared';
  id: string | null;
  name: string;
  icon: string;
  showNotes: boolean;
  showRating: boolean;
  showLocation: boolean;
};

export interface BulkDestination { id: string; name: string; partnerId: string; partnerName: string }
export interface CopySelectionResult {
  listId: string;
  added: number;
  alreadyPresent: number;
  unavailable: number;
  reused?: boolean;
}

export async function fetchBulkDestinations(user: string, source: BulkSource): Promise<BulkDestination[]> {
  const lists = await fetchListPages((first, last) => supabase.from('shared_lists')
    .select('id, name, user_a, user_b')
    .or(`user_a.eq.${user},user_b.eq.${user}`).filter('icon', 'eq', source.icon)
    .order('name').order('id').range(first, last));
  const compatible = lists.filter((list) => list.id !== source.id);
  const people = [...new Set(compatible.map((list) => list.user_a === user ? list.user_b : list.user_a))];
  const names = new Map<string, string>();
  for (let offset = 0; offset < people.length; offset += 100) {
    const { data, error } = await supabase.from('profiles').select('user_id, username, display_name').in('user_id', people.slice(offset, offset + 100));
    if (error) throw error;
    for (const person of data ?? []) names.set(person.user_id, person.display_name || person.username || 'Collaborator');
  }
  return compatible.flatMap((list) => {
    const partnerId = list.user_a === user ? list.user_b : list.user_a;
    const partnerName = names.get(partnerId);
    return partnerName ? [{ id: list.id, name: list.name, partnerId, partnerName }] : [];
  });
}

export type CopySelection = {
  viewer: string;
  source: Pick<BulkSource, 'kind' | 'id'>;
  ids: string[];
  destination: string | null;
  partner: string;
  name: string | null;
};

export interface CopyReviewItem {
  id: string;
  name: string;
  revision: string | null;
  meaning: 'wish' | 'done' | 'other';
  label: string;
  target_label: string | null;
  category_map: { name: string; targetName: string | null }[];
}

export interface CopyReview {
  version: string;
  sourceName: string;
  icon: string;
  destinationName: string;
  items: CopyReviewItem[];
}

export class CopyReviewChanged extends Error {}
export class CopyAccessLost extends Error {}

function copyArgs(input: CopySelection) {
  return {
    p_viewer: input.viewer, p_kind: input.source.kind, p_source: input.source.id,
    p_items: input.ids, p_target: input.destination, p_partner: input.partner, p_name: input.name,
  };
}

function callCopyRpc<T>(fn: string, args: Record<string, unknown>) {
  const client = supabase as unknown as { rpc(name: string, args: Record<string, unknown>): PromiseLike<{
    data: T | null; error: { code?: string } | null;
  }> };
  return client.rpc(fn, args);
}

function throwCopyError(error: { code?: string } | null) {
  if (error?.code === 'PGRST202' || error?.code === '42883') throw new Error('Copying selected items needs the shared-list update.');
  if (error?.code === '42501') throw new CopyAccessLost('A list or collaborator is no longer available.');
  if (error?.code === '23514') throw new CopyReviewChanged('The selection or list settings changed. Review the items again.');
}

export async function reviewSelectedItems(input: CopySelection): Promise<CopyReview> {
  const { data, error } = await callCopyRpc<CopyReview>('review_selected_shared_items', copyArgs(input));
  throwCopyError(error);
  if (error || !data?.version || !Array.isArray(data.items)) throw new Error('Couldn’t load the review. Try again.');
  const byId = new Map(data.items.map((item) => [item.id, item]));
  return { ...data, items: input.ids.flatMap((id) => byId.get(id) ?? []) };
}

export async function copySelectedItems(input: CopySelection & { requestId: string; version: string }): Promise<CopySelectionResult> {
  const { data, error } = await callCopyRpc<CopySelectionResult>('copy_selected_shared_items', {
    ...copyArgs(input), p_request: input.requestId, p_review: input.version,
  });
  throwCopyError(error);
  if (error || !data?.listId || data.added + data.alreadyPresent + data.unavailable !== input.ids.length) {
    throw new Error('Couldn’t confirm the copy. Retry to check the same request.');
  }
  return data;
}

// The server's review is authoritative. This stamp also spots changes in
// the visible selection while the dialog is open, before a confirm request.
export function visibleCopyStamp(source: BulkSource, items: readonly { id: string; name: string; updated_at?: string | null }[]) {
  return JSON.stringify([source, items.map(({ id, name, updated_at }) => [id, name, updated_at ?? null])]);
}

// Keep the preview order even though the database uses a stable fetch order.
export function confirmSelectedRows<T extends { id: string }>(rows: T[], ids: string[]) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => {
    const row = byId.get(id);
    if (!row) throw new Error('A selected item is no longer available. Close the preview and review the list.');
    return row;
  });
}
