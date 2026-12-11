import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { errorMessage } from '@/lib/utils';

export interface ManagedListStatus {
  id: string;
  name: string;
  sort_order?: number | null;
  /** Shared lists (CP15.1): what the status means, separate from its name. Absent on personal lists. */
  meaning?: 'wish' | 'done' | 'other';
}

type Meaning = NonNullable<ManagedListStatus['meaning']>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const untyped = () => supabase as unknown as { from: (t: string) => any };

// Add/rename/delete/reorder for a list's own custom statuses - same shape
// as useListTypeManagement, minus color/icon (a status is just a label and
// a position), plus a guard useListTypeManagement doesn't need: a list
// must always keep at least one status, since every item has to belong to
// something.
export function useListStatusManagement(
  listId: string,
  statuses: ManagedListStatus[],
  onStatusesChange: () => void,
  /** CP15.1: a two-person shared list (its own tables; each status has a meaning). */
  shared = false,
) {
  const { user } = useAuth();
  const table = () => (shared ? untyped().from('shared_list_statuses') : supabase.from('custom_list_statuses'));
  const [newMeaning, setNewMeaning] = useState<Meaning>('wish');
  const [isAdding, setIsAdding] = useState(false);
  const [newStatusName, setNewStatusName] = useState('');
  const [editingStatusId, setEditingStatusId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const sortedStatuses = [...statuses].sort((a, b) => {
    const ao = a.sort_order ?? Number.MAX_SAFE_INTEGER;
    const bo = b.sort_order ?? Number.MAX_SAFE_INTEGER;
    if (ao !== bo) return ao - bo;
    return a.name.localeCompare(b.name);
  });

  const handleAddStatus = async () => {
    if (!user || !newStatusName.trim()) return;

    const nextOrder =
      1 + sortedStatuses.reduce((max, s) => Math.max(max, s.sort_order ?? -1), -1);

    try {
      const { error } = await table().insert({
        list_id: listId,
        user_id: user.id,
        name: newStatusName.trim(),
        sort_order: nextOrder,
        ...(shared ? { meaning: newMeaning } : {}),
      });

      if (error) throw error;

      toast.success('Status added!');
      setNewStatusName('');
      setNewMeaning('wish');
      setIsAdding(false);
      onStatusesChange();
    } catch (error) {
      toast.error(errorMessage(error, 'Failed to add status'));
    }
  };

  const startEditing = (status: ManagedListStatus) => {
    setEditingStatusId(status.id);
    setEditName(status.name);
    setIsAdding(false);
  };

  const cancelEditing = () => {
    setEditingStatusId(null);
    setEditName('');
  };

  const handleSaveEdit = async () => {
    if (!editingStatusId || !editName.trim()) return;

    try {
      // Renaming changes the label only; on a shared list the meaning (and every item's completion) stays.
      const { error } = await table().update({ name: editName.trim() }).eq('id', editingStatusId);

      if (error) throw error;

      toast.success('Status updated!');
      setEditingStatusId(null);
      setEditName('');
      onStatusesChange();
    } catch (error) {
      toast.error(errorMessage(error, 'Failed to update status'));
    }
  };

  // Every item currently on this status is moved to whatever status is
  // first in order (excluding the one being deleted) before the row is
  // actually removed - the DB's ON DELETE SET NULL would otherwise leave
  // those items with no status at all.
  /** Where a deleted status's items go: on a shared list, the first other status with the same meaning. */
  const fallbackFor = (id: string) => {
    const gone = sortedStatuses.find((s) => s.id === id);
    const others = sortedStatuses.filter((s) => s.id !== id);
    if (!shared || !gone) return others[0] ?? null;
    return others.find((status) => status.meaning === gone.meaning)
      ?? others.find((status) => status.meaning === 'wish')
      ?? null;
  };
  /** Why a status can't be deleted (or its meaning changed), or null. */
  const lastOfMeaning = (id: string) => {
    const s = sortedStatuses.find((x) => x.id === id);
    if (!shared || !s || s.meaning === 'other') return null;
    return sortedStatuses.some((x) => x.id !== id && x.meaning === s.meaning)
      ? null
      : `A shared list needs at least one ${s.meaning === 'wish' ? '“want to”' : '“done”'} status.`;
  };

  const handleDeleteStatus = async (id: string) => {
    if (sortedStatuses.length <= 1) {
      toast.error('A list needs at least one status');
      return;
    }
    const blocked = lastOfMeaning(id);
    if (blocked) { toast.error(blocked); return; }

    try {
      const fallback = fallbackFor(id);
      // Shared lists: the database moves the items itself (to the same meaning), in the same step.
      if (fallback && !shared) {
        const { error: reassignError } = await supabase
          .from('custom_list_items')
          .update({ status_id: fallback.id })
          .eq('status_id', id);
        if (reassignError) throw reassignError;
      }

      const { error } = await table().delete().eq('id', id);
      if (error) throw error;
      toast.success('Status deleted');
      onStatusesChange();
    } catch (error) {
      toast.error(errorMessage(error, 'Failed to delete status'));
    }
  };

  const moveStatus = async (id: string, direction: 'up' | 'down') => {
    const idx = sortedStatuses.findIndex((s) => s.id === id);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx === -1 || swapIdx < 0 || swapIdx >= sortedStatuses.length) return;

    const current = sortedStatuses[idx];
    const neighbor = sortedStatuses[swapIdx];
    const currentOrder = current.sort_order ?? idx;
    const neighborOrder = neighbor.sort_order ?? swapIdx;

    try {
      const [{ error: e1 }, { error: e2 }] = await Promise.all([
        table().update({ sort_order: neighborOrder }).eq('id', current.id),
        table().update({ sort_order: currentOrder }).eq('id', neighbor.id),
      ]);
      if (e1 || e2) throw e1 || e2;
      onStatusesChange();
    } catch (error) {
      toast.error(errorMessage(error, 'Failed to reorder statuses'));
    }
  };

  /** Shared lists: change what a status means, on purpose (its items' completion follows). */
  const setMeaning = async (id: string, meaning: Meaning) => {
    const current = sortedStatuses.find((s) => s.id === id);
    if (!shared || !current || current.meaning === meaning) return;
    const blocked = lastOfMeaning(id);
    if (blocked) { toast.error(blocked); return; }
    const { error } = await table().update({ meaning }).eq('id', id);
    if (error) { toast.error(errorMessage(error, 'Failed to update status')); return; }
    toast.success(meaning === 'done' ? `${current.name} now counts as done` : meaning === 'wish' ? `${current.name} now counts as “want to”` : `${current.name} now counts as neither`);
    onStatusesChange();
  };

  return {
    sortedStatuses,
    newMeaning,
    setNewMeaning,
    fallbackFor,
    lastOfMeaning,
    setMeaning,
    isAdding,
    setIsAdding,
    newStatusName,
    setNewStatusName,
    editingStatusId,
    editName,
    setEditName,
    handleAddStatus,
    startEditing,
    cancelEditing,
    handleSaveEdit,
    handleDeleteStatus,
    moveStatus,
  };
}
