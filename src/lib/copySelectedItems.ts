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

export async function copySelectedItems(input: {
  viewer: string; source: BulkSource; ids: string[]; revisions: Record<string, string | null>; requestId: string;
  destination: string | null; partner: string; name: string | null;
}): Promise<CopySelectionResult> {
  const client = supabase as unknown as { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{
    data: CopySelectionResult | null; error: { code?: string } | null;
  }> };
  const { data, error } = await client.rpc('copy_selected_shared_items', {
    p_viewer: input.viewer, p_kind: input.source.kind, p_source: input.source.id, p_items: input.ids,
    p_request: input.requestId, p_revisions: input.revisions, p_target: input.destination, p_partner: input.partner, p_name: input.name,
  });
  if (error?.code === 'PGRST202' || error?.code === '42883') {
    throw new Error('Copying selected items needs the shared-list update.');
  }
  if (error?.code === '42501') throw new Error('A list or collaborator is no longer available.');
  if (error?.code === '23514') throw new Error('The selection changed. Review it and try again.');
  if (error || !data?.listId || data.added + data.alreadyPresent + data.unavailable !== input.ids.length) {
    throw new Error('Couldn’t confirm the copy. Retry to check the same request.');
  }
  return data;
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
