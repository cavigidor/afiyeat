import { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { MapPin, DollarSign, Star, StickyNote, ImageIcon } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { officialPrivacyMessage } from '@/lib/officialCollections';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { blockedByContentFilter } from '@/lib/contentFilter';
import { DEFAULT_LIST_VISIBILITY, type ListVisibility } from '@/lib/listVisibility';
import { useMyShareIdentity } from '@/hooks/useMyShareIdentity';
import { ListVisibilityControl } from './ListVisibilityControl';
import type { TablesUpdate } from '@/integrations/supabase/types';
import { Spinner } from '@/components/ui/spinner';

export type PriceMode = 'manual' | 'dollar';
export type RatingMode = 'scale_10' | 'stars_5' | 'manual';

export interface CustomList {
  id: string;
  name: string;
  icon: string;
  color: string;
  show_location: boolean;
  show_price: boolean;
  price_mode: PriceMode;
  show_rating: boolean;
  rating_mode: RatingMode;
  show_notes: boolean;
  show_photos: boolean;
  /** Who can see it (see lib/listVisibility.ts). Absent on rows fetched before CP2. */
  visibility?: ListVisibility;
  /** Opaque handle for the anonymous view; only meaningful while anonymous. */
  discovery_token?: string;
  // Kept only so old rows still typecheck - statuses are now managed
  // per-list via custom_list_statuses (see ListStatusesManager), not these
  // two fixed labels. New lists no longer set them to anything meaningful.
  status_todo_label: string;
  status_done_label: string;
}

interface CreateListDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  // The list whose settings are edited. Lists are only created from a preset
  // (NewListSheet, CP2), so with no list this dialog shows nothing.
  editList: CustomList | null;
}

/**
 * List Settings for an existing list (name, who can see it, which fields it
 * tracks). Works for every list, including older lists made before presets.
 * Creating a list is preset-only and happens in NewListSheet.
 */
export function CreateListDialog({ open, onOpenChange, onSuccess, editList }: CreateListDialogProps) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [name, setName] = useState('');
  const [showLocation, setShowLocation] = useState(true);
  const [showPrice, setShowPrice] = useState(true);
  const [priceMode, setPriceMode] = useState<PriceMode>('dollar');
  const [showRating, setShowRating] = useState(false);
  const [ratingMode, setRatingMode] = useState<RatingMode>('scale_10');
  const [showNotes, setShowNotes] = useState(true);
  const [showPhotos, setShowPhotos] = useState(true);
  // Who can see the list.
  const [visibility, setVisibility] = useState<ListVisibility>(DEFAULT_LIST_VISIBILITY);
  const [anonymousConsent, setAnonymousConsent] = useState(false);
  const { isPrivate: isPrivateAccount } = useMyShareIdentity();
  const queryClient = useQueryClient();
  // Discovery caches - a visibility change should show up there at once.
  const refreshDiscovery = () => {
    void queryClient.invalidateQueries({ queryKey: ['community-lists'] });
    void queryClient.invalidateQueries({ queryKey: ['explore-lists'] });
    void queryClient.invalidateQueries({ queryKey: ['list-discovery-preview'] });
  };

  useEffect(() => {
    if (!open || !editList) return;
    setName(editList.name);
    setShowLocation(editList.show_location);
    setShowPrice(editList.show_price);
    setPriceMode(editList.price_mode);
    setShowRating(editList.show_rating);
    setRatingMode(editList.rating_mode);
    setShowNotes(editList.show_notes);
    setShowPhotos(editList.show_photos);
    setVisibility(editList.visibility ?? DEFAULT_LIST_VISIBILITY);
    setAnonymousConsent(false);
  }, [open, editList]);

  // Turning anonymous discovery on needs an explicit OK each time; a list
  // that is already anonymous doesn't ask again.
  const needsAnonymousConsent = visibility === 'anonymous' && editList?.visibility !== 'anonymous';

  const handleSubmit = async () => {
    if (!user || !editList) return;
    if (!name.trim()) {
      toast.error('Give your list a name');
      return;
    }
    if (blockedByContentFilter(name)) return;
    if (needsAnonymousConsent && !anonymousConsent) {
      toast.error('Tick the box to confirm anonymous sharing, or pick another option.');
      return;
    }
    setLoading(true);

    const payload = {
      name: name.trim(),
      show_location: showLocation,
      show_price: showPrice,
      price_mode: priceMode,
      show_rating: showRating,
      rating_mode: ratingMode,
      show_notes: showNotes,
      show_photos: showPhotos,
      // Only written when it differs from what the list already has. Saving
      // other settings never rewrites who can see a list, and lists keep
      // saving if the column isn't there yet.
      ...(visibility !== (editList.visibility ?? DEFAULT_LIST_VISIBILITY)
        ? { visibility }
        : {}),
    };

    // visibility is newer than the generated table types.
    const { error } = await supabase
      .from('custom_lists')
      .update(payload as TablesUpdate<'custom_lists'>)
      .eq('id', editList.id);
    setLoading(false);
    if (error) {
      toast.error(officialPrivacyMessage(error) ?? 'Failed to update list');
      console.error(error);
      return;
    }
    toast.success('List updated!');
    refreshDiscovery();
    onOpenChange(false);
    onSuccess();
  };

  if (!editList) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>List Settings</DialogTitle>
        </DialogHeader>

        <div className="space-y-5">
          <div className="space-y-2">
            <Label>List name</Label>
            <Input
              placeholder="e.g. Movies, Beers, Books to Read..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </div>

          <ListVisibilityControl
            value={visibility}
            onChange={setVisibility}
            isPrivateAccount={isPrivateAccount}
            listId={editList.id}
            listName={name}
            needsConsent={needsAnonymousConsent}
            consent={anonymousConsent}
            onConsentChange={setAnonymousConsent}
          />

          <div className="space-y-3 rounded-lg border p-3">
            <p className="text-sm font-medium">What to include when adding items</p>
            <p className="text-xs text-muted-foreground -mt-2">
              Turn off what doesn't apply - a beer list probably doesn't need an address, a book
              list probably doesn't need a price.
            </p>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="h-4 w-4 text-muted-foreground shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm">Address &amp; map</p>
                </div>
              </div>
              <Switch checked={showLocation} onCheckedChange={setShowLocation} />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <DollarSign className="h-4 w-4 text-muted-foreground shrink-0" />
                  <p className="text-sm">Price</p>
                </div>
                <Switch checked={showPrice} onCheckedChange={setShowPrice} />
              </div>
              {showPrice && (
                <Select value={priceMode} onValueChange={(v) => setPriceMode(v as PriceMode)}>
                  <SelectTrigger className="ml-6 w-[calc(100%-1.5rem)]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="dollar">Dollar signs ($ - $$$$)</SelectItem>
                    <SelectItem value="manual">Manual entry</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Star className="h-4 w-4 text-muted-foreground shrink-0" />
                  <p className="text-sm">Rating</p>
                </div>
                <Switch checked={showRating} onCheckedChange={setShowRating} />
              </div>
              {showRating && (
                <Select value={ratingMode} onValueChange={(v) => setRatingMode(v as RatingMode)}>
                  <SelectTrigger className="ml-6 w-[calc(100%-1.5rem)]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="scale_10">Scale of 1-10</SelectItem>
                    <SelectItem value="stars_5">5 stars</SelectItem>
                    <SelectItem value="manual">Manual entry</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <StickyNote className="h-4 w-4 text-muted-foreground shrink-0" />
                <p className="text-sm">Notes</p>
              </div>
              <Switch checked={showNotes} onCheckedChange={setShowNotes} />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <ImageIcon className="h-4 w-4 text-muted-foreground shrink-0" />
                <p className="text-sm">Photos</p>
              </div>
              <Switch checked={showPhotos} onCheckedChange={setShowPhotos} />
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            Manage this list's types (color-coded categories with map pin emoji) and statuses
            (the stages items move through) from the list page itself - tap Modify.
          </p>

          <Button className="w-full" onClick={handleSubmit} disabled={loading}>
            {loading && <Spinner className="mr-2 h-4 w-4 animate-spin" />}
            Save Changes
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
