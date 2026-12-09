import { BookmarkPlus } from 'lucide-react';
import type { CustomList } from '@/components/lists/CreateListDialog';
import type { CustomListItem } from '@/components/lists/AddCustomListItemDialog';
import { presetForIcon } from '@/lib/listPresets';
import type { QuickSaveItem } from '@/lib/quickSave';

/**
 * What may be copied from someone else's item: its name and, where their list shows locations, the place
 * itself (an Apple Place ID, or the address they made visible). Never their notes, rating, price, photos,
 * status or types. The list's preset (from its icon) is the item's; an icon-less older list asks.
 */
export function SaveItemButton({ item, list, onSave }: { item: CustomListItem; list: CustomList; onSave: (item: QuickSaveItem) => void }) {
  const located = list.show_location;
  const appleId = located ? item.apple_place_id ?? null : null;
  return (
    <button
      type="button"
      aria-label={`Save ${item.name}`}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-primary active-press"
      onClick={() =>
        onSave({
          name: item.name,
          appleId,
          address: located ? item.address : null,
          latitude: located ? item.latitude : null,
          longitude: located ? item.longitude : null,
          category: null,
          presetKey: presetForIcon(list.icon)?.key ?? null,
        })
      }
    >
      <BookmarkPlus className="h-5 w-5" />
    </button>
  );
}

