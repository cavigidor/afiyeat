import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Plus, X, Check, Trash2, Pencil, ChevronUp, ChevronDown } from 'lucide-react';
import { useListStatusManagement, type ManagedListStatus } from '@/hooks/useListStatusManagement';
import { cn } from '@/lib/utils';

type Meaning = NonNullable<ManagedListStatus['meaning']>;
const MEANINGS: { value: Meaning; label: string }[] = [
  { value: 'wish', label: 'Want to' },
  { value: 'done', label: 'Done' },
  { value: 'other', label: 'Neither' },
];

interface ListStatusesManagerProps {
  listId: string;
  statuses: ManagedListStatus[];
  onStatusesChange: () => void;
  /** CP15.1: a two-person shared list - each status also says what it means (shown as "Counts as"). */
  shared?: boolean;
  /** How many items are in each status, so deleting can say what moves where. */
  itemCounts?: Record<string, number>;
}

// The stages items move through on a list ("To Watch" / "Watched", or as many as wanted): add, rename,
// reorder and delete. Shared lists also record each status's meaning separately from its name, so a
// rename never changes whether an item counts as done. Deleting asks first and says where items go.
export function ListStatusesManager({ listId, statuses, onStatusesChange, shared = false, itemCounts }: ListStatusesManagerProps) {
  const {
    sortedStatuses, isAdding, setIsAdding, newStatusName, setNewStatusName, newMeaning, setNewMeaning,
    editingStatusId, editName, setEditName, handleAddStatus, startEditing, cancelEditing, handleSaveEdit,
    handleDeleteStatus, moveStatus, fallbackFor, lastOfMeaning, setMeaning,
  } = useListStatusManagement(listId, statuses, onStatusesChange, shared);
  const [confirmDelete, setConfirmDelete] = useState<ManagedListStatus | null>(null);
  const moving = confirmDelete ? itemCounts?.[confirmDelete.id] ?? 0 : 0;
  const target = confirmDelete ? fallbackFor(confirmDelete.id) : null;

  return (
    <div className="space-y-2">
      <p className="px-1 text-xs text-muted-foreground">
        {shared
          ? 'The stages places move through, for both of you. “Counts as” decides what’s done - renaming never changes it.'
          : 'The stages items move through on this list - add as many as you want, or just keep one.'}
      </p>

      <div className="divide-y overflow-hidden rounded-2xl border bg-card">
        {sortedStatuses.map((status, index) => {
          if (editingStatusId === status.id) {
            return (
              <div key={status.id} className="space-y-2 p-3">
                <Input value={editName} onChange={(e) => setEditName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSaveEdit()}
                  aria-label="Status name" maxLength={40} autoFocus className="h-11" />
                <div className="flex gap-2">
                  <Button onClick={handleSaveEdit} className="h-11 flex-1"><Check className="mr-1 h-4 w-4" /> Save name</Button>
                  <Button variant="outline" className="h-11 w-11 p-0" onClick={cancelEditing} aria-label="Cancel"><X className="h-4 w-4" /></Button>
                </div>
              </div>
            );
          }
          return (
            <div key={status.id} className="px-2 py-1.5">
              <div className="flex items-center gap-0.5">
                <span className="min-w-0 flex-1 truncate pl-2 text-sm font-medium">{status.name}</span>
                {itemCounts && <span className="px-1 text-xs tabular-nums text-muted-foreground">{itemCounts[status.id] ?? 0}</span>}
                <Button variant="ghost" size="icon" className="h-11 w-11" onClick={() => moveStatus(status.id, 'up')} disabled={index === 0} aria-label={`Move ${status.name} up`}>
                  <ChevronUp className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" className="h-11 w-11" onClick={() => moveStatus(status.id, 'down')} disabled={index === sortedStatuses.length - 1} aria-label={`Move ${status.name} down`}>
                  <ChevronDown className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" className="h-11 w-11" onClick={() => startEditing(status)} aria-label={`Rename ${status.name}`}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" className="h-11 w-11 text-destructive hover:text-destructive" onClick={() => setConfirmDelete(status)}
                  disabled={sortedStatuses.length <= 1 || !!lastOfMeaning(status.id)} aria-label={`Delete ${status.name}`}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
              {shared && status.meaning && (
                <MeaningChoice value={status.meaning} label={`${status.name} counts as`} onChange={(m) => void setMeaning(status.id, m)} lockedReason={lastOfMeaning(status.id)} />
              )}
            </div>
          );
        })}
      </div>

      {isAdding ? (
        <div className="space-y-2 rounded-2xl border bg-card p-3">
          <Input placeholder="Status name" aria-label="New status name" value={newStatusName} maxLength={40} className="h-11"
            onChange={(e) => setNewStatusName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleAddStatus()} autoFocus />
          {shared && <MeaningChoice value={newMeaning} label="New status counts as" onChange={setNewMeaning} />}
          <div className="flex gap-2">
            <Button onClick={handleAddStatus} className="h-11 flex-1"><Check className="mr-1 h-4 w-4" /> Add</Button>
            <Button variant="outline" className="h-11 w-11 p-0" aria-label="Cancel" onClick={() => { setIsAdding(false); setNewStatusName(''); }}><X className="h-4 w-4" /></Button>
          </div>
        </div>
      ) : (
        <Button variant="outline" className="h-11 w-full rounded-xl" onClick={() => setIsAdding(true)}>
          <Plus className="mr-2 h-4 w-4" /> Add status
        </Button>
      )}

      <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{confirmDelete?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {moving > 0 && target
                ? `${moving} ${moving === 1 ? 'item moves' : 'items move'} to “${target.name}”. Nothing else changes.`
                : 'No items are in it. Nothing else changes.'}
              {shared ? ' Both of you will see the change.' : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { if (confirmDelete) void handleDeleteStatus(confirmDelete.id); setConfirmDelete(null); }}>
              Delete status
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function MeaningChoice({ value, label, onChange, lockedReason }: { value: Meaning; label: string; onChange: (m: Meaning) => void; lockedReason?: string | null }) {
  return (
    <div className="flex items-center gap-2 pb-1 pl-2">
      <span className="shrink-0 text-xs text-muted-foreground">Counts as</span>
      <div role="radiogroup" aria-label={label} className="grid flex-1 grid-cols-3 gap-1 rounded-xl bg-muted p-1">
        {MEANINGS.map((m) => (
          <button key={m.value} type="button" role="radio" aria-checked={m.value === value}
            disabled={!!lockedReason && m.value !== value} title={lockedReason ?? undefined}
            onClick={() => m.value !== value && onChange(m.value)}
            className={cn('min-h-11 rounded-md px-1 text-xs font-medium transition-all active-press disabled:opacity-50', m.value === value ? 'bg-card text-primary font-semibold shadow-[0_0_0_1px_hsl(var(--primary)/0.35)]' : 'text-muted-foreground')}>
            {m.label}
          </button>
        ))}
      </div>
    </div>
  );
}
