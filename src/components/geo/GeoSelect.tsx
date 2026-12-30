// CP26: one geographic selector for every place an experience can be filed under - a country, a state or
// province, a region (Tuscany), a wine or coffee region (Bordeaux, Yirgacheffe) or a multi-country region
// (Middle East). Type to search any of them directly, or scroll; clear it; or leave it empty. Used by item
// forms, My Restaurants, Quick Save and imports, so a place is always chosen the same way.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Globe2, Search, Sparkles, X } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { GeoCatalog, GeoPlace } from '@/lib/geo/catalog';
import { useGeoCatalog, useGeoSuggestion } from '@/hooks/useGeoCatalog';
import { AI_GEO_ENABLED, aiSuggest } from '@/lib/geo/aiSuggest';
import { resolvePlace, searchPlaces, startingPlaces, type GeoField, type GeoSuggestion, type SuggestInput } from '@/lib/geo/classify';
import { browseCountry, browseTop, childrenByCountry, type BrowseRow } from '@/lib/geo/browse';
import { WindowedList } from './WindowedList';

const FIELD_HINT: Record<GeoField, string> = {
  cuisine: 'Where the food is from - not where the restaurant is.',
  coffee: 'Where the beans were grown - not where they were roasted.',
  wine: 'Where the wine was made.',
  travel: 'The country, state, province or region you went to.',
  product: 'Where it was made or brewed - not where you bought or drank it.',
};

export interface GeoSelectProps {
  id?: string;
  label: string;
  field: GeoField;
  /** The saved text: a label chosen here ("Tuscany, Italy"), or something typed before CP26. */
  value: string;
  onChange: (value: string) => void;
  /** Autofill for this item (shown while the value is empty; never applied without a tap). */
  suggestFor?: SuggestInput | null;
  maxLength?: number;
  /** Extra line under the field. */
  help?: string;
  className?: string;
}

export function GeoSelect({ id, label, field, value, onChange, suggestFor, maxLength = 200, help, className }: GeoSelectProps) {
  const cat = useGeoCatalog();
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const ruleSuggestion = useGeoSuggestion(cat, value.trim() ? null : suggestFor ?? null);
  // Optional AI fallback (off unless VITE_GEO_AI=1): only when the rules found nothing, and only on request.
  const [aiState, setAiState] = useState<{ for: string; suggestion: GeoSuggestion | null; busy: boolean } | null>(null);
  const aiKey = suggestFor ? `${suggestFor.preset}|${suggestFor.name}` : '';
  const aiSuggestion = aiState && aiState.for === aiKey ? aiState.suggestion : null;
  const suggestion = ruleSuggestion ?? aiSuggestion;
  const canAskAi = AI_GEO_ENABLED && !!cat && !!suggestFor?.name.trim() && !value.trim() && !ruleSuggestion && !(aiState && aiState.for === aiKey);
  const askAi = async () => {
    if (!cat || !suggestFor) return;
    setAiState({ for: aiKey, suggestion: null, busy: true });
    const s = await aiSuggest(cat, suggestFor).catch(() => null);
    setAiState({ for: aiKey, suggestion: s, busy: false });
  };
  const showSuggestion = !!suggestion && dismissed !== suggestion.place.id && !value.trim();
  const resolved = cat && value.trim() ? resolvePlace(cat, value, field) : null;
  const unmapped = !!cat && !!value.trim() && !resolved;

  return (
    <div className={cn('space-y-1.5', className)} data-testid={`geo-${field}`}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          id={id}
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-label={value.trim() ? `${label}: ${value}. Change` : `Choose ${label.toLowerCase()}`}
          className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-md border border-input bg-background px-3 text-left text-base active-press sm:text-sm"
        >
          <Globe2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className={cn('min-w-0 flex-1 truncate', !value.trim() && 'text-muted-foreground')}>{value.trim() || 'Choose or search a place'}</span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
        {value.trim() && (
          <button type="button" aria-label={`Clear ${label.toLowerCase()}`} className="rounded-full p-2 text-muted-foreground active-press" onClick={() => onChange('')}>
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      {resolved && resolved.label !== value.trim() && (
        <p className="text-xs text-muted-foreground" data-testid="geo-reads-as">Counts as {resolved.label}{resolved.kind === 'group' ? ' (region)' : ''}.</p>
      )}
      {unmapped && <p className="text-xs text-muted-foreground" data-testid="geo-unmapped">Not a place Afiyeat can map - choose one to see it on My World.</p>}
      {showSuggestion && suggestion && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-primary/50 bg-primary/5 px-3 py-2" data-testid="geo-suggestion">
          <Sparkles className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <span className="min-w-0 flex-1 text-sm">
            <span className="font-medium">Suggested: {suggestion.place.label}</span>
            <span className="block text-xs text-muted-foreground">{suggestion.reason} · not saved until you use it</span>
          </span>
          <Button type="button" size="sm" variant="secondary" className="h-9 rounded-full" onClick={() => onChange(suggestion.place.label)}>Use</Button>
          <button type="button" aria-label="Dismiss suggestion" className="rounded-full p-1.5 text-muted-foreground active-press" onClick={() => setDismissed(suggestion.place.id)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {canAskAi && (
        <button type="button" className="flex items-center gap-1.5 text-xs font-medium text-primary active-press" onClick={() => void askAi()} data-testid="geo-ask-ai">
          <Sparkles className="h-3.5 w-3.5" aria-hidden /> Suggest a place from the name
        </button>
      )}
      {aiState?.for === aiKey && !aiState.busy && !aiState.suggestion && !ruleSuggestion && !value.trim() && (
        <p className="text-xs text-muted-foreground">No confident suggestion - choose one yourself, or leave it empty.</p>
      )}
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
      <GeoPickerSheet
        open={open}
        onOpenChange={setOpen}
        title={label}
        field={field}
        cat={cat}
        value={value}
        suggestion={showSuggestion ? suggestion : null}
        maxLength={maxLength}
        onPick={(v) => { onChange(v); setOpen(false); }}
      />
    </div>
  );
}


/**
 * CP26.2: the place picker on its own, without the field (Quick Save opens it straight after a save).
 * Same search, browsing and countries/states/provinces/regions as the field.
 */
export function GeoPicker({ open, onOpenChange, label, field, suggestion = null, onPick }: {
  open: boolean; onOpenChange: (o: boolean) => void; label: string; field: GeoField; suggestion?: GeoSuggestion | null; onPick: (value: string) => void;
}) {
  const cat = useGeoCatalog();
  return <GeoPickerSheet open={open} onOpenChange={onOpenChange} title={label} field={field} cat={cat} value="" suggestion={suggestion} maxLength={200} onPick={onPick} />;
}

function secondary(p: GeoPlace): string {
  if (p.kind === 'country') return 'Country';
  if (p.kind === 'group') return `${p.typeLabel} · ${p.members?.length ?? 0} countries`;
  return [p.typeLabel, p.country].filter(Boolean).join(' · ');
}

const ROW_H = 56;
const HEADER_H = 36;
type PickerRow = BrowseRow & { section?: string };
const rowHeight = (r: PickerRow) => (r.type === 'header' ? HEADER_H : ROW_H);
const rowKey = (r: PickerRow) => `${r.section ?? ''}${r.key}`;

function GeoPickerSheet({ open, onOpenChange, title, field, cat, value, suggestion, maxLength, onPick }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; field: GeoField; cat: GeoCatalog | null; value: string;
  suggestion: GeoSuggestion | null; maxLength: number; onPick: (v: string) => void;
}) {
  const [q, setQ] = useState('');
  // Browsing inside one country (its regions, provinces...), or null for the top level.
  const [country, setCountry] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!open) { setQ(''); setCountry(null); } }, [open]);
  const query = q.trim();
  const rows = useMemo<PickerRow[]>(() => {
    if (!cat) return [];
    if (query) {
      return searchPlaces(cat, query, field, 250).map((p) => ({ type: 'place', key: p.id, place: p, children: 0 }));
    }
    if (country) return browseCountry(cat, country);
    const out: PickerRow[] = [];
    if (suggestion) {
      out.push({ type: 'header', key: 'h-sugg', text: 'Suggested' });
      out.push({ type: 'place', key: suggestion.place.id, section: 's:', place: suggestion.place, children: 0, hint: `Suggested · ${suggestion.reason}` });
    }
    const kids = childrenByCountry(cat);
    out.push({ type: 'header', key: 'h-popular', text: 'Popular' });
    for (const p of startingPlaces(cat, field)) out.push({ type: 'place', key: p.id, section: 'p:', place: p, children: p.kind === 'country' ? kids.get(p.name)?.length ?? 0 : 0 });
    return [...out, ...browseTop(cat, field)];
  }, [cat, query, country, field, suggestion]);
  const typed = query.slice(0, maxLength);
  const exact = rows.some((r) => r.type === 'place' && r.place.label.toLowerCase() === typed.toLowerCase());
  const placesShown = rows.filter((r) => r.type === 'place').length;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="flex h-[85dvh] flex-col rounded-t-3xl px-4 pt-3 sm:mx-auto sm:max-w-lg"
        onOpenAutoFocus={(e) => { e.preventDefault(); input.current?.focus(); }}
        data-testid="geo-picker"
      >
        <SheetTitle className="text-xl">{title}</SheetTitle>
        <SheetDescription className="mt-1">{FIELD_HINT[field]} Type to search, or scroll and open a country to see its regions and provinces.</SheetDescription>
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search, e.g. Tuscany, Bordeaux, Middle East"
            aria-label={`Search ${title.toLowerCase()}`}
            className="h-11 pl-9"
            autoComplete="off"
            enterKeyHint="search"
            data-testid="geo-search"
          />
          {q && <button type="button" aria-label="Clear search" onClick={() => setQ('')} className="absolute right-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center"><X className="h-4 w-4" /></button>}
        </div>
        {!query && country && (
          <div className="mt-2 flex items-center gap-1">
            <button type="button" onClick={() => setCountry(null)} className="inline-flex min-h-11 items-center gap-1 pr-2 text-sm text-primary active-press" data-testid="geo-browse-back">
              <ChevronLeft className="h-4 w-4" aria-hidden /> All countries
            </button>
            <span className="min-w-0 truncate text-sm font-medium" aria-live="polite">{country}</span>
          </div>
        )}
        <p className="sr-only" aria-live="polite">{cat ? (query ? `${placesShown} matches` : `${placesShown} places`) : ''}</p>
        {!cat ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Loading places…</p>
        ) : (
          <WindowedList
            items={rows}
            heightOf={rowHeight}
            keyOf={rowKey}
            resetKey={`${query}|${country ?? ''}`}
            aria-label={`${title} ${query ? 'results' : 'places'}`}
            data-testid="geo-results"
            className="mt-2 min-h-0 flex-1 pb-[max(1rem,env(safe-area-inset-bottom))]"
            render={(r) =>
              r.type === 'header' ? (
                <div className="flex h-full items-end pb-1 text-xs font-medium text-muted-foreground" role="presentation">{r.text}</div>
              ) : (
                <Row place={r.place} hint={r.hint} selected={r.place.label === value} onPick={onPick} inside={r.children} onOpen={() => { setCountry(r.place.name); }} />
              )
            }
            footer={
              <>
                {query && rows.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No place matches “{query}”.</p>}
                {typed && !exact && (
                  <button type="button" className="flex min-h-12 w-full items-center gap-3 border-t py-2 text-left text-sm active-press" onClick={() => onPick(typed)} data-testid="geo-use-typed">
                    <span className="min-w-0 flex-1">Use “{typed}” as written<span className="block text-xs text-muted-foreground">Saved as text; it won’t appear on My World.</span></span>
                  </button>
                )}
              </>
            }
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function Row({ place, hint, selected, onPick, inside = 0, onOpen }: {
  place: GeoPlace; hint?: string; selected: boolean; onPick: (v: string) => void; inside?: number; onOpen?: () => void;
}) {
  return (
    <div role="option" aria-selected={selected} className="flex h-full items-center border-b">
      <button type="button" className="flex h-full min-w-0 flex-1 items-center gap-3 text-left active-press" onClick={() => onPick(place.label)} data-testid="geo-option" data-id={place.id}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{place.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{hint ?? secondary(place)}{place.noBoundary ? ' · not shaded on the globe' : place.note ? ' · approximate area on the globe' : ''}</span>
        </span>
        {selected && <Check className="h-4 w-4 shrink-0 text-primary" aria-label="Selected" />}
      </button>
      {inside > 0 && onOpen && (
        <button
          type="button"
          onClick={onOpen}
          className="ml-1 inline-flex h-11 shrink-0 items-center gap-0.5 rounded-full px-2 text-xs text-muted-foreground active-press"
          aria-label={`Show ${inside} places in ${place.name}`}
          data-testid="geo-browse-open"
          data-country={place.name}
        >
          {inside}<ChevronRight className="h-4 w-4" aria-hidden />
        </button>
      )}
    </div>
  );
}
