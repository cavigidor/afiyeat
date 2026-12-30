import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, Layers, ListChecks, Lock, SlidersHorizontal, LayoutGrid, Settings2, Users } from 'lucide-react';
import { isSharedList, updateSharedList } from '@/lib/sharedLists';
import { MORE_PRESETS, V2_PRESETS } from '@/lib/listPresets';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { supabase } from '@/integrations/supabase/client';
import { officialPrivacyMessage } from '@/lib/officialCollections';
import type { TablesUpdate } from '@/integrations/supabase/types';
import type { CustomList, PriceMode, RatingMode } from '@/components/lists/CreateListDialog';
import type { ManagedListType } from '@/hooks/useListTypeManagement';
import type { ManagedListStatus } from '@/hooks/useListStatusManagement';
import { ListTypesManager } from '@/components/lists/ListTypesManager';
import { ListStatusesManager } from '@/components/lists/ListStatusesManager';
import { ListVisibilityControl } from '@/components/lists/ListVisibilityControl';
import { useMyShareIdentity } from '@/hooks/useMyShareIdentity';
import { blockedByContentFilter } from '@/lib/contentFilter';
import { DEFAULT_LIST_VISIBILITY, visibilityChip, type ListVisibility } from '@/lib/listVisibility';
import { layoutOf, presetForIcon, type ListView, type ViewOption } from '@/lib/listPresets';
import { useAuth } from '@/contexts/AuthContext';
import { mergePresetFields, PRESET_FIELDS, type FieldDef } from '@/lib/presetFields';
import { saveListFields, type ListFieldsState } from '@/lib/itemDetails';
import { VIEW_ICONS } from './viewIcons';
import { ListGlyph } from './ListGlyph';
import { cn } from '@/lib/utils';
import { GuestListSetting } from '@/components/guest/GuestVisibilitySettings';

type Page = 'main' | 'fields' | 'categories' | 'statuses' | 'visibility' | 'views' | 'icon';

interface CustomizeSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  list: CustomList;
  types: ManagedListType[];
  statuses: ManagedListStatus[];
  view: ListView;
  viewOptions: ViewOption[];
  onViewChange: (v: ListView) => void;
  onListChanged: () => void;
  onTypesChanged: () => void;
  onStatusesChanged: () => void;
  onOpenAllSettings: () => void;
  /** The list's preset fields; undefined while loading, `available: false` when the feature isn't live. */
  fieldsState?: ListFieldsState;
  onFieldsChanged?: () => void;
  /** CP15.1: items per status, so deleting a status can say what moves where. */
  statusCounts?: Record<string, number>;
}

type FieldKey = 'show_location' | 'show_price' | 'show_rating' | 'show_notes' | 'show_photos';
const FIELDS: { key: FieldKey; label: string; hint: string }[] = [
  { key: 'show_location', label: 'Location', hint: 'Address, map and directions' },
  { key: 'show_price', label: 'Price', hint: '$–$$$$ or an amount' },
  { key: 'show_rating', label: 'Rating', hint: '1–10, 5 stars or custom' },
  { key: 'show_notes', label: 'Notes', hint: 'Free text' },
  { key: 'show_photos', label: 'Photos', hint: 'Up to a few per item' },
];

/**
 * Everything about a list in one place. Each switch saves at once and only hides or shows a field:
 * values already saved are never removed (see customListItemPayload). Categories and statuses use the
 * existing managers (add, rename, reorder, delete). The view is remembered on this device.
 */
export function CustomizeSheet(props: CustomizeSheetProps) {
  const { open, onOpenChange, list, types, statuses, view, viewOptions, onViewChange, onListChanged, onTypesChanged, onStatusesChanged, onOpenAllSettings, fieldsState, onFieldsChanged, statusCounts } = props;
  // CP15.1: a two-person shared list uses the same sheet: its settings are the list's (both members see
  // them); there's no audience to choose and no owner-only details. Older backend: only the name.
  const shared = isSharedList(list);
  const canCustomize = !shared || list.v2;
  const [page, setPage] = useState<Page>('main');
  const [name, setName] = useState(list.name);
  const [pending, setPending] = useState<string | null>(null);
  const identity = useMyShareIdentity();
  const queryClient = useQueryClient();

  useEffect(() => { if (open) { setPage('main'); setName(list.name); } }, [open, list.name]);

  const update = async (key: string, patch: Record<string, unknown>, done?: string) => {
    setPending(key);
    const { error } = shared
      ? await updateSharedList(list.id, patch)
      : await supabase.from('custom_lists').update(patch as TablesUpdate<'custom_lists'>).eq('id', list.id);
    setPending(null);
    if (error) { toast.error('Couldn’t save that change. Check your connection and try again.'); return false; }
    if (done) toast.success(done);
    onListChanged();
    return true;
  };

  const saveName = async () => {
    const next = name.trim();
    if (!next || next === list.name) { setName(list.name); return; }
    if (blockedByContentFilter(next)) { setName(list.name); return; }
    if (!(await update('name', { name: next }))) setName(list.name);
  };

  const shown = FIELDS.filter((f) => list[f.key]).length;
  const audience = visibilityChip(list.visibility, identity.isPrivate).label;
  const title: Record<Page, string> = { main: shared ? 'Customize shared list' : 'Customize list', fields: 'Fields', categories: layoutOf(list) === 'travel' ? 'Destinations' : 'Categories', statuses: 'Statuses', visibility: 'Who can see it', views: 'Views', icon: 'Icon' };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" showCloseButton={false} onOpenAutoFocus={(e) => e.preventDefault()} className="h-[92dvh] rounded-t-3xl px-0 pt-3 sm:mx-auto sm:max-w-lg">
        <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-muted" aria-hidden />
        <div className="flex items-center justify-between px-3">
          <div className="w-16">
            {page !== 'main' && (
              <button type="button" onClick={() => setPage('main')} aria-label="Back" className="-ml-2 inline-flex h-11 w-11 items-center justify-center rounded-full active-press"><ChevronLeft className="h-5 w-5" /></button>
            )}
          </div>
          <SheetTitle className="text-base font-semibold">{title[page]}</SheetTitle>
          <button type="button" onClick={() => onOpenChange(false)} className="-mr-2 min-h-11 w-16 px-2 text-right font-semibold text-primary active-press">Done</button>
        </div>
        <SheetDescription className="sr-only">Change how {list.name} looks and what it records.</SheetDescription>

        <div key={page} className="mt-2 px-4 animate-in fade-in-0 duration-150">
          {page === 'main' && (
            <>
              <div className="flex items-center gap-3">
                {shared && canCustomize ? (
                  <button type="button" onClick={() => setPage('icon')} aria-label="Change icon" className="rounded-2xl active-press">
                    <ListGlyph icon={list.icon} color={list.color} size="lg" />
                  </button>
                ) : (
                  <ListGlyph icon={list.icon} color={list.color} size="lg" />
                )}
                <label className="min-w-0 flex-1">
                  <span className="text-xs font-medium text-muted-foreground">Name</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void saveName()} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                    maxLength={60} className="mt-1 h-11 w-full rounded-xl border bg-card px-3 text-base outline-none focus:border-primary" />
                </label>
              </div>
              {!canCustomize && (
                <p role="status" className="mt-4 rounded-2xl bg-muted px-4 py-3 text-sm">
                  Statuses, categories, fields and photos for shared lists need an update on Afiyeat’s side that isn’t live yet. Your list works as before, and you can rename it.
                </p>
              )}
              <div className="mt-4 divide-y overflow-hidden rounded-2xl border bg-card">
                {canCustomize && <Row icon={SlidersHorizontal} label="Fields" detail={`${shown} shown · ${FIELDS.length - shown} hidden`} onClick={() => setPage('fields')} />}
                {canCustomize && <Row icon={Layers} label={title.categories} detail={types.length ? types.map((t) => t.name).join(', ') : 'None yet'} onClick={() => setPage('categories')} />}
                {canCustomize && <Row icon={ListChecks} label="Statuses" detail={statuses.map((s) => s.name).join(', ') || 'None yet'} onClick={() => setPage('statuses')} />}
                {shared ? (
                  <div className="flex items-center gap-3 px-4 py-3.5">
                    <Users className="h-5 w-5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">Who can see it</span>
                      <span className="block text-sm text-muted-foreground">Just the two of you</span>
                    </span>
                  </div>
                ) : (
                  <Row icon={Lock} label="Who can see it" detail={audience} onClick={() => setPage('visibility')} />
                )}
                <Row icon={LayoutGrid} label="Views" detail={viewOptions.find((o) => o.view === view)?.label ?? 'List'} onClick={() => setPage('views')} />
                {!shared && <Row icon={Settings2} label="All settings" detail="Every setting on one screen" onClick={onOpenAllSettings} />}
              </div>
              <p className="mt-3 px-1 text-sm text-muted-foreground">
                {shared
                  ? 'Changes here are for both of you. Nothing here deletes saved places. Hidden fields keep their values and come back when shown again.'
                  : 'Nothing here deletes saved items. Hidden fields keep their values and come back when shown again.'}
              </p>
            </>
          )}

          {page === 'fields' && (
            <>
              <div className="divide-y overflow-hidden rounded-2xl border bg-card">
                {FIELDS.map((f) => (
                  <div key={f.key}>
                    <label className="flex items-center gap-3 px-4 py-3">
                      <span className="min-w-0 flex-1">
                        <span className={cn('block font-medium', !list[f.key] && 'text-muted-foreground')}>{f.label}</span>
                        <span className="block text-xs text-muted-foreground">{f.hint}</span>
                      </span>
                      {pending === f.key && <Spinner className="h-4 w-4 animate-spin" />}
                      <Switch checked={list[f.key]} disabled={pending === f.key} onCheckedChange={(v) => void update(f.key, { [f.key]: v })} aria-label={`Show ${f.label}`} />
                    </label>
                    {f.key === 'show_price' && list.show_price && !shared && (
                      <Choice value={list.price_mode} pending={pending === 'price_mode'} onChange={(v) => void update('price_mode', { price_mode: v as PriceMode })}
                        options={[{ value: 'dollar', label: '$ – $$$$' }, { value: 'manual', label: 'Amount' }]} />
                    )}
                    {f.key === 'show_rating' && list.show_rating && !shared && (
                      <Choice value={list.rating_mode} pending={pending === 'rating_mode'} onChange={(v) => void update('rating_mode', { rating_mode: v as RatingMode })}
                        options={[{ value: 'scale_10', label: '1–10' }, { value: 'stars_5', label: '5 stars' }, { value: 'manual', label: 'Custom' }]} />
                    )}
                  </div>
                ))}
              </div>
              <p className="mt-3 px-1 text-sm text-muted-foreground">
                {shared
                  ? 'Turning a field off hides it for both of you. Values already saved are kept. Photos stay private to the two of you.'
                  : 'Turning a field off hides it. Values already saved are kept, and switching between styles keeps both.'}
              </p>
              {shared ? (
                <p className="mt-3 px-1 text-xs text-muted-foreground">Private item details from your own lists (like Roaster or Vintage) are never added to a shared list.</p>
              ) : (
                <DetailFieldsSection list={list} types={types} state={fieldsState} onChanged={onFieldsChanged} />
              )}
            </>
          )}

          {page === 'categories' && (
            <ListTypesManager listId={list.id} types={types} onTypesChange={onTypesChanged} modifyMode selectedTypeId={null} onSelectType={() => {}} shared={shared} />
          )}

          {page === 'statuses' && (
            <ListStatusesManager listId={list.id} statuses={statuses} onStatusesChange={onStatusesChanged} shared={shared} itemCounts={statusCounts} />
          )}

          {page === 'visibility' && (
            <VisibilityPage list={list} isPrivateAccount={identity.isPrivate} onSaved={() => {
              void queryClient.invalidateQueries({ queryKey: ['community-lists'] });
              void queryClient.invalidateQueries({ queryKey: ['explore-lists'] });
              void queryClient.invalidateQueries({ queryKey: ['list-discovery-preview'] });
              onListChanged();
              setPage('main');
            }} />
          )}

          {page === 'icon' && (
            <IconPage value={list.icon} pending={pending === 'icon'} onChange={(icon) => void update('icon', { icon }, 'Icon changed').then((ok) => ok && setPage('main'))} />
          )}

          {page === 'views' && (
            <>
              <div className="divide-y overflow-hidden rounded-2xl border bg-card">
                {viewOptions.map((o) => {
                  const Icon = VIEW_ICONS[o.view];
                  return (
                    <button key={o.view} type="button" disabled={!o.available} onClick={() => onViewChange(o.view)}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left disabled:opacity-60 active-press">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{o.label}</span>
                        {!o.available && o.reason && <span className="block text-xs text-muted-foreground">{o.reason}</span>}
                      </span>
                      {o.view === view && <Check className="h-4 w-4 text-primary" />}
                    </button>
                  );
                })}
              </div>
              <p className="mt-3 px-1 text-sm text-muted-foreground">Your choice is remembered on this device.</p>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Row({ icon: Icon, label, detail, onClick }: { icon: typeof Lock; label: string; detail: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 active-press">
      <Icon className="h-5 w-5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{label}</span>
        <span className="block truncate text-sm text-muted-foreground">{detail}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

function Choice({ value, options, onChange, pending }: { value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; pending: boolean }) {
  return (
    <div role="radiogroup" className="mx-4 mb-3 grid gap-1 rounded-xl bg-muted p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} disabled={pending} onClick={() => o.value !== value && onChange(o.value)}
          className={cn('min-h-11 rounded-md px-2 py-1.5 text-sm font-medium transition-all active-press', o.value === value ? 'bg-card text-primary font-semibold shadow-[0_0_0_1px_hsl(var(--primary)/0.35)]' : 'text-muted-foreground')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function VisibilityPage({ list, isPrivateAccount, onSaved }: { list: CustomList; isPrivateAccount: boolean; onSaved: () => void }) {
  const current = list.visibility ?? DEFAULT_LIST_VISIBILITY;
  const [value, setValue] = useState<ListVisibility>(current);
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const needsConsent = value === 'anonymous' && current !== 'anonymous';
  const save = async () => {
    if (needsConsent && !consent) { toast.error('Tick the box to confirm anonymous sharing, or pick another option.'); return; }
    setSaving(true);
    const { error } = await supabase.from('custom_lists').update({ visibility: value } as TablesUpdate<'custom_lists'>).eq('id', list.id);
    setSaving(false);
    if (error) { toast.error(officialPrivacyMessage(error) ?? 'Couldn’t change who can see it. Nothing was changed.'); return; }
    toast.success('Updated who can see this list');
    onSaved();
  };
  return (
    <div className="space-y-4">
      <ListVisibilityControl value={value} onChange={setValue} isPrivateAccount={isPrivateAccount} listId={list.id} listName={list.name}
        needsConsent={needsConsent} consent={consent} onConsentChange={setConsent} />
      <Button className="h-12 w-full rounded-xl" disabled={saving || value === current} onClick={() => void save()}>
        {saving ? <><Spinner className="mr-2 h-4 w-4 animate-spin" />Saving…</> : value === current ? 'No change' : 'Save'}
      </Button>
      {/* CP17: a separate, owner-only switch for people without an account (saved at once). */}
      {!isPrivateAccount && <GuestListSetting list={list} />}
    </div>
  );
}

/**
 * The preset's own item fields (Roaster, Vintage, Author...): add them to a list, and show or hide each one.
 * Hiding keeps every saved value; nothing here deletes a value.
 */
function DetailFieldsSection({ list, types, state, onChanged }: { list: CustomList; types: ManagedListType[]; state?: ListFieldsState; onChanged?: () => void }) {
  const { user } = useAuth();
  const [saving, setSaving] = useState<string | null>(null);
  const preset = presetForIcon(list.icon);
  if (!state) return null;
  if (!state.available) {
    return <p className="mt-2 px-1 text-xs text-muted-foreground">Item details such as Roaster or Vintage need a database change that isn’t live yet.</p>;
  }
  const fields = state.fields ?? [];
  const missing = preset ? (PRESET_FIELDS[preset.key] ?? []).filter((k) => !fields.some((f) => f.key === k)).length : 0;

  const save = async (key: string, next: FieldDef[], done?: string) => {
    if (!user) return;
    setSaving(key);
    const res = await saveListFields(user.id, list.id, next);
    setSaving(null);
    if (!res.ok) { toast.error('Couldn’t save that change. Nothing was changed.'); return; }
    if (done) toast.success(done);
    onChanged?.();
  };
  const addPresetFields = () => preset && void save('add', mergePresetFields(fields, preset.key, types.map((t) => t.name)), `${preset.label} details added`);

  return (
    <div className="mt-5">
      <h3 className="px-1 text-sm font-semibold">Item details</h3>
      <p className="px-1 text-xs text-muted-foreground">Only you see these, whoever can see the list.</p>
      {fields.length > 0 && (
        <div className="mt-2 divide-y overflow-hidden rounded-2xl border bg-card">
          {fields.map((f) => (
            <label key={f.key} className="flex items-center gap-3 px-4 py-3">
              <span className={cn('min-w-0 flex-1 font-medium', f.hidden && 'text-muted-foreground')}>{f.label}</span>
              {saving === f.key && <Spinner className="h-4 w-4 animate-spin" />}
              <Switch checked={!f.hidden} disabled={!!saving} aria-label={`Show ${f.label}`}
                onCheckedChange={(on) => void save(f.key, fields.map((x) => (x.key === f.key ? { ...x, hidden: !on } : x)))} />
            </label>
          ))}
        </div>
      )}
      {missing > 0 && (
        <Button variant="outline" className="mt-2 h-11 w-full rounded-xl" disabled={!!saving} onClick={addPresetFields}>
          {saving === 'add' && <Spinner className="mr-2 h-4 w-4 animate-spin" />}
          {fields.length ? `Add ${missing} more ${preset!.label} field${missing === 1 ? '' : 's'}` : `Add ${preset!.label} details`}
        </Button>
      )}
      {fields.length === 0 && missing === 0 && (
        <p className="mt-2 px-1 text-sm text-muted-foreground">This list has no extra item details.</p>
      )}
    </div>
  );
}

/** CP15.1: a shared list's icon - the same preset icons new lists use (the icon also picks its preset). */
function IconPage({ value, pending, onChange }: { value: string; pending: boolean; onChange: (icon: string) => void }) {
  const presets = [...V2_PRESETS, ...MORE_PRESETS];
  return (
    <>
      <div role="radiogroup" aria-label="Icon" className="grid grid-cols-3 gap-2">
        {presets.map((p) => (
          <button key={p.key} type="button" role="radio" aria-checked={p.icon === value} disabled={pending} onClick={() => p.icon !== value && onChange(p.icon)}
            className={cn('flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-2xl border bg-card px-1 text-xs font-medium active-press', p.icon === value && 'border-primary bg-primary/5')}>
            <ListGlyph icon={p.icon} size="sm" />
            <span className="truncate">{p.label}</span>
          </button>
        ))}
      </div>
      <p className="mt-3 px-1 text-sm text-muted-foreground">The icon also sets how places show and what Quick Save suggests. Saved places don’t change.</p>
    </>
  );
}
