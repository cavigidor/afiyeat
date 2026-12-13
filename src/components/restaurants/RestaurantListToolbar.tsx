import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Pencil } from 'lucide-react';
import { ListViewToggle } from '@/components/shared/ListViewToggle';
import type { ViewMode } from '@/hooks/useViewMode';
import type { RestaurantSortBy } from '@/hooks/useRestaurantListControls';

interface RestaurantListToolbarProps {
  availableTypes: string[];
  typeFilter: string | null;
  onTypeFilterChange: (v: string | null) => void;
  sortBy: RestaurantSortBy;
  onSortByChange: (v: RestaurantSortBy) => void;
  viewMode: ViewMode;
  onViewModeChange: (v: ViewMode) => void;
  showTypeFilter?: boolean;
  // When true (only used on My List while "Modify" is active), the type
  // filter dropdown is replaced by a button that opens the type management
  // sheet instead - filtering isn't useful mid-edit, and this is the only
  // entry point into type management on mobile (the sidebar is desktop-only).
  manageMode?: boolean;
  onOpenManageTypes?: () => void;
}

export function RestaurantListToolbar({
  availableTypes,
  typeFilter,
  onTypeFilterChange,
  sortBy,
  onSortByChange,
  viewMode,
  onViewModeChange,
  showTypeFilter = true,
  manageMode = false,
  onOpenManageTypes,
}: RestaurantListToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {showTypeFilter && manageMode ? (
        <Button variant="secondary" size="sm" className="rounded-full" onClick={onOpenManageTypes}>
          <Pencil className="h-3.5 w-3.5 mr-2" />
          Edit Types
        </Button>
      ) : (
        showTypeFilter && availableTypes.length > 0 && (
          <Select
            value={typeFilter ?? 'all'}
            onValueChange={(v) => onTypeFilterChange(v === 'all' ? null : v)}
          >
            <SelectTrigger className="h-11 w-auto min-w-[120px] gap-1.5 rounded-full border-0 bg-muted px-3.5 font-medium">
              <SelectValue placeholder="Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Types</SelectItem>
              {availableTypes.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )
      )}

      <Select value={sortBy} onValueChange={(v) => onSortByChange(v as RestaurantSortBy)}>
        <SelectTrigger className="h-11 w-auto min-w-[150px] gap-1.5 rounded-full border-0 bg-muted px-3.5 font-medium">
          <SelectValue placeholder="Sort" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="name">Name (A-Z)</SelectItem>
          <SelectItem value="price_asc">Price: Low to High</SelectItem>
          <SelectItem value="price_desc">Price: High to Low</SelectItem>
          <SelectItem value="rating_desc">Rating: High to Low</SelectItem>
        </SelectContent>
      </Select>

      <ListViewToggle value={viewMode} onChange={onViewModeChange} />
    </div>
  );
}
