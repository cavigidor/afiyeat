import { supabase } from '@/integrations/supabase/client';

export async function movePersonalItem(item: { id: string; list_id: string }, statusId: string) {
  // A filtered-out update can be a successful HTTP response with no row.
  const { data, error } = await supabase.from('custom_list_items').update({ status_id: statusId })
    .eq('id', item.id).eq('list_id', item.list_id).select('id,status_id').maybeSingle();
  return !error && data?.id === item.id && data.status_id === statusId;
}
