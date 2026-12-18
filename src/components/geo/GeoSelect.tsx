// CP26: one geographic selector for every place an experience can be filed under - a country, a state or
// province, a region (Tuscany), a wine or coffee region (Bordeaux, Yirgacheffe) or a multi-country region
// (Middle East). Type to search any of them directly, or scroll; clear it; or leave it empty. Used by item
// forms, My Restaurants, Quick Save and imports, so a place is always chosen the same way.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronRight, Globe2, Search, Sparkles, X } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { GeoCatalog, GeoPlace } from '@/lib/geo/catalog';
import { useGeoCatalog, useGeoSuggestion } from '@/hooks/useGeoCatalog';
import { AI_GEO_ENABLED, aiSuggest } from '@/lib/geo/aiSuggest';
import { resolvePlace, searchPlaces, startingPlaces, type GeoField, type GeoSuggestion, type SuggestInput } from '@/lib/geo/classify';

const FIELD_HINT: Record<GeoField, string> = {
  cuisine: 'Where the food is from - not where the restaurant is.',
  coffee: 'Where the beans were grown - not where they were roasted.',
  wine: 'Where the wine was made.',
  travel: 'The country, state, province or region you went to.',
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

const KIND_ORDER: GeoPlace['kind'][] = ['country', 'region', 'subdivision', 'wine', 'coffee', 'group'];

function secondary(p: GeoPlace): string {
  if (p.kind === 'country') return 'Country';
  if (p.kind === 'group') return `${p.typeLabel} · ${p.members?.length ?? 0} countries`;
  return [p.typeLabel, p.country].filter(Boolean).join(' · ');
}

function GeoPickerSheet({ open, onOpenChange, title, field, cat, value, suggestion, maxLength, onPick }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; field: GeoField; cat: GeoCatalog | null; value: string;
  suggestion: GeoSuggestion | null; maxLength: number; onPick: (v: string) => void;
}) {
  const [q, setQ] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!open) setQ(''); }, [open]);
  const results = useMemo(() => (cat ? (q.trim() ? searchPlaces(cat, q, field) : startingPlaces(cat, field)) : []), [cat, q, field]);
  const typed = q.trim().slice(0, maxLength);
  const exact = results.some((p) => p.label.toLowerCase() === typed.toLowerCase());
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="flex h-[85dvh] flex-col rounded-t-3xl px-4 pt-3 sm:mx-auto sm:max-w-lg"
        onOpenAutoFocus={(e) => { e.preventDefault(); input.current?.focus(); }}
        data-testid="geo-picker"
      >
        <SheetTitle className="text-xl">{title}</SheetTitle>
        <SheetDescription className="mt-1">{FIELD_HINT[field]} Countries, states, provinces, regions and multi-country regions.</SheetDescription>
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
        <ul role="listbox" aria-label={`${title} results`} className="mt-2 min-h-0 flex-1 divide-y overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]" data-testid="geo-results">
          {!cat && <li className="py-6 text-center text-sm text-muted-foreground">Loading places…</li>}
          {cat && !q.trim() && suggestion && (
            <Row place={suggestion.place} hint={`Suggested · ${suggestion.reason}`} selected={false} onPick={onPick} />
          )}
          {cat && !q.trim() && <li className="pt-3 pb-1 text-xs font-medium text-muted-foreground">Popular - or type to search everything</li>}
          {results
            .slice()
            .sort((a, b) => (q.trim() ? 0 : KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)))
            .map((p) => <Row key={p.id} place={p} selected={p.label === value} onPick={onPick} />)}
          {cat && q.trim() && results.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">No place matches “{q.trim()}”.</li>}
          {cat && typed && !exact && (
            <li>
              <button type="button" className="flex min-h-12 w-full items-center gap-3 py-2 text-left text-sm active-press" onClick={() => onPick(typed)} data-testid="geo-use-typed">
                <span className="min-w-0 flex-1">Use “{typed}” as written<span className="block text-xs text-muted-foreground">Saved as text; it won’t appear on My World.</span></span>
              </button>
            </li>
          )}
        </ul>
      </SheetContent>
    </Sheet>
  );
}

function Row({ place, hint, selected, onPick }: { place: GeoPlace; hint?: string; selected: boolean; onPick: (v: string) => void }) {
  return (
    <li role="option" aria-selected={selected}>
      <button type="button" className="flex min-h-12 w-full items-center gap-3 py-2 text-left active-press" onClick={() => onPick(place.label)} data-testid="geo-option" data-id={place.id}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{place.kind === 'country' || place.kind === 'group' ? place.name : place.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{hint ?? secondary(place)}{place.noBoundary ? ' · not shaded on the globe' : ''}</span>
        </span>
        {selected && <Check className="h-4 w-4 shrink-0 text-primary" aria-label="Selected" />}
      </button>
    </li>
  );
}
