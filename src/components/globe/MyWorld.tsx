// My World (CP22): the person's experiences on a topographic globe, in My Passport. Three separate
// categories - Travel, Cuisines, Coffee origins - never added together. The globe itself loads on demand;
// the counts, the country list and every country's details work without it (and are the accessible way
// in, and the fallback when WebGL isn't available).
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronRight, Maximize2, Minimize2, Minus, Palette, Plus, RotateCcw, Search, X } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { categoryDef, highlightedA3, WORLD_CATEGORIES, type WorldCategoryId, type WorldCountry, type WorldData, type WorldEntry } from '@/lib/globe/world';
import { DEFAULT_HIGHLIGHT, HIGHLIGHT_SWATCHES, useHighlightColor } from '@/lib/globe/highlightColor';
import type { GlobeHandle, GlobeStatus } from './GlobeCanvas';
import type { GlobeQuality } from './GlobeRenderer';
import { QUALITY_GPU_MB, useGlobeQuality } from '@/lib/globe/quality';
import type { CountryMeta } from './geo';
import { NAME_BY_A3, PLACE_BY_A3, searchPlaces } from './places';

const GlobeCanvas = lazy(() => import('./GlobeCanvas'));

const reduceMotionQuery = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export interface MyWorldProps {
  world: WorldData;
  /** The signed-in account (the remembered camera belongs to it only). */
  account: string | null;
  /** Demo preview only: synthetic items have no list to open. */
  onOpenEntry?: (entry: WorldEntry) => void;
  /** Demo preview only: show the no-WebGL fallback. */
  forceFallback?: boolean;
  globeRef?: React.MutableRefObject<GlobeHandle | null>;
}

export function MyWorld({ world, account, onOpenEntry, forceFallback, globeRef }: MyWorldProps) {
  const [category, setCategory] = useState<WorldCategoryId>('travel');
  const [color, setColor] = useHighlightColor();
  const [selected, setSelected] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState<GlobeStatus>('loading');
  const [quality, qualityChosen, setQuality] = useGlobeQuality();
  // After a start or recovery had to fall back to standard, stay there for this visit unless the person
  // picks high again.
  const [loaded, setLoaded] = useState<GlobeQuality | null>(null);
  const [fallback, setFallback] = useState<GlobeQuality | null>(null);
  const effectiveQuality = fallback ?? quality;
  const onQuality = useCallback((q: GlobeQuality) => {
    setLoaded(q);
    setFallback(q === quality ? null : q);
  }, [quality]);
  const chooseQuality = useCallback((q: GlobeQuality | null) => { setFallback(null); setQuality(q); }, [setQuality]);
  const ownRef = useRef<GlobeHandle | null>(null);
  const handle = globeRef ?? ownRef;
  // Demo builds only: the acceptance checks and the preview panel read the globe through this handle.
  if (import.meta.env.VITE_DEMO === '1') (window as unknown as { __afiyeatGlobe?: unknown }).__afiyeatGlobe = handle;

  const cat = world[category];
  const def = categoryDef(category);
  const highlights = useMemo(() => highlightedA3(cat), [cat]);
  const reduceMotion = useCallback(() => reduceMotionQuery(), []);

  const stage = useRef<HTMLDivElement>(null);
  const open = useCallback((a3: string, fly = true) => {
    setSelected(a3);
    setDetailOpen(true);
    // Opened from search or the list (not a tap on the globe itself, which mustn't move under the finger):
    // bring the globe to the top of the page so the half-height details sheet doesn't cover it.
    if (fly && !expanded && stage.current && typeof stage.current.scrollIntoView === 'function') {
      stage.current.scrollIntoView({ block: 'start', behavior: reduceMotionQuery() ? 'auto' : 'smooth' });
    }
    if (fly) handle.current?.flyTo(a3);
  }, [handle, expanded]);

  const onSelect = useCallback((c: CountryMeta | null) => {
    if (!c) { setSelected(null); setDetailOpen(false); return; }
    open(c.a3, false);
  }, [open]);

  useEffect(() => {
    if (!expanded) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !detailOpen && !listOpen && !colorOpen) setExpanded(false); };
    window.addEventListener('keydown', esc);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', esc); };
  }, [expanded, detailOpen, listOpen, colorOpen]);

  const failed = status === 'failed' || forceFallback;
  const count = cat.completedCountries.length;
  const hints = cat.available ? [
    cat.missing ? `${cat.missing} without ${/^[AEIOU]/.test(def.fieldLabel) ? 'an' : 'a'} ${def.fieldLabel} yet - add one to count it.` : '',
    cat.unclear ? `${cat.unclear} ${def.fieldLabel.toLowerCase()} ${cat.unclear === 1 ? 'value' : 'values'} didn’t name one country.` : '',
    cat.unsupported ? `${cat.unsupported} in My Restaurants can’t hold a ${def.fieldLabel} on this version.` : '',
  ].filter(Boolean) : [];

  return (
    <section aria-labelledby="my-world" className="space-y-3" data-testid="my-world">
      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 id="my-world" className="type-section">My World</h2>
        </div>
        <div className="flex shrink-0 items-center">
          <IconButton label="Globe appearance" onClick={() => setColorOpen(true)}>
            <span className="h-5 w-5 rounded-full border border-border" style={{ backgroundColor: color }} aria-hidden />
          </IconButton>
          <IconButton label="Find a country" onClick={() => setListOpen(true)}><Search className="h-5 w-5" /></IconButton>
        </div>
      </div>

      <Tabs value={category} onValueChange={(v) => setCategory(v as WorldCategoryId)}>
        <TabsList className="grid w-full grid-cols-3">
          {WORLD_CATEGORIES.map((c) => <TabsTrigger key={c.id} value={c.id} data-testid={`world-tab-${c.id}`}>{c.label}</TabsTrigger>)}
        </TabsList>
      </Tabs>

      <div aria-live="polite">
        <p className="type-number" data-testid="world-count">{cat.available ? count : '–'}</p>
        <p className="type-meta">{cat.available ? def.total(count).replace(/^\d+ /, '') : `${def.fieldLabel} details aren’t available on this version yet.`}</p>
        {cat.available && count === 0 && <p className="type-caption mt-0.5">{def.empty}</p>}
        {hints.map((h) => <p key={h} className="type-caption mt-0.5">{h}</p>)}
        <p className="type-caption mt-0.5">Each is counted on its own: a Japanese restaurant adds a cuisine, not a country visited.</p>
      </div>

      {failed ? (
        <CountryFallback world={world} category={category} onOpen={(a3) => open(a3, false)} />
      ) : (
        <div
          className={cn(
            expanded ? 'fixed inset-0 z-50 flex flex-col bg-background pt-safe pb-safe' : 'relative -mx-4 scroll-mt-16 sm:mx-0',
          )}
          ref={stage}
          data-testid="globe-stage"
          data-expanded={expanded || undefined}
        >
          {expanded && (
            <div className="flex items-center justify-between px-2 py-1">
              <IconButton label="Close globe" onClick={() => setExpanded(false)}><Minimize2 className="h-5 w-5" /></IconButton>
              <p className="type-meta">{def.label} · {def.total(count)}</p>
              <IconButton label="Find a country" onClick={() => setListOpen(true)}><Search className="h-5 w-5" /></IconButton>
            </div>
          )}
          <div className={cn('relative w-full', expanded ? 'min-h-0 flex-1' : 'aspect-square max-h-[min(78vw,460px)] sm:max-h-[460px]')}>
            {/* A soft contact shadow under the globe: it reads as an object on the page. */}
            <div aria-hidden className="pointer-events-none absolute inset-x-[18%] bottom-[3%] h-[9%] rounded-[50%] bg-[radial-gradient(closest-side,hsl(var(--foreground)/0.18),transparent)] blur-md" />
            {status !== 'ready' && status !== 'lost' && (
              <div className="absolute inset-0 flex items-center justify-center" data-testid="globe-loading">
                <div className="aspect-square w-[64%] max-w-[300px] animate-pulse rounded-full bg-[radial-gradient(circle_at_35%_30%,#e9ddc2,#9fb0a3_55%,#2c5a55)] opacity-40" />
                <span className="sr-only">Loading globe</span>
              </div>
            )}
            <Suspense fallback={null}>
              <div
                className="absolute inset-0"
                role="img"
                aria-label={`Globe: ${def.total(count)}. Use Find a country for the full list.`}
              >
                <GlobeCanvas
                  ref={handle}
                  account={account}
                  quality={effectiveQuality}
                  onQuality={onQuality}
                  highlights={highlights}
                  color={color}
                  selected={selected}
                  inline={!expanded}
                  onSelect={onSelect}
                  onStatus={setStatus}
                  reduceMotion={reduceMotion}
                />
              </div>
            </Suspense>
            {status === 'lost' && <p className="absolute inset-x-0 top-2 text-center type-caption" role="status">Restoring the globe…</p>}
            <div className="absolute bottom-2 right-2 flex flex-col gap-1.5 sm:right-0">
              {expanded && (
                <>
                  <FloatButton label="Zoom in" onClick={() => handle.current?.zoomBy(0.75)}><Plus className="h-4 w-4" /></FloatButton>
                  <FloatButton label="Zoom out" onClick={() => handle.current?.zoomBy(1.33)}><Minus className="h-4 w-4" /></FloatButton>
                </>
              )}
              <FloatButton label="Reset view" onClick={() => { setSelected(null); handle.current?.reset(); }}><RotateCcw className="h-4 w-4" /></FloatButton>
              {!expanded && <FloatButton label="Expand globe" onClick={() => setExpanded(true)}><Maximize2 className="h-4 w-4" /></FloatButton>}
            </div>
          </div>
          {!expanded && (
            <p className="px-4 type-caption sm:px-0">Drag sideways to turn the globe, pinch to zoom, tap a country. <button type="button" className="underline underline-offset-2" onClick={() => setListOpen(true)}>All countries</button></p>
          )}
        </div>
      )}

      <CountrySheet
        open={detailOpen}
        onOpenChange={(o) => { setDetailOpen(o); if (!o) setSelected(null); }}
        a3={selected}
        country={selected ? cat.countries.get(PLACE_BY_A3.get(selected)?.name ?? '') : undefined}
        category={category}
        available={cat.available}
        onOpenEntry={onOpenEntry}
      />
      <CountryListSheet open={listOpen} onOpenChange={setListOpen} world={world} category={category} onPick={(a3) => { setListOpen(false); open(a3); }} />
      <AppearanceSheet
        open={colorOpen} onOpenChange={setColorOpen} color={color} onChange={setColor}
        quality={loaded ?? effectiveQuality} qualityChosen={qualityChosen} onQuality={chooseQuality} globeAvailable={!failed}
      />
    </section>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-foreground active-press">
      {children}
    </button>
  );
}

function FloatButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button" aria-label={label} title={label} onClick={onClick}
      className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card/90 text-foreground shadow-sm backdrop-blur active-press"
    >
      {children}
    </button>
  );
}

/** A country's numbers for one category (counts only; nothing invented). */
function countsFor(c: WorldCountry | undefined) {
  return { done: c?.completed.length ?? 0, saved: c?.saved.length ?? 0 };
}

function EntryList({ title, entries, onOpenEntry }: { title: string; entries: WorldEntry[]; onOpenEntry?: (e: WorldEntry) => void }) {
  if (!entries.length) return null;
  return (
    <div className="mt-4">
      <h3 className="type-meta">{title}</h3>
      <ul className="mt-1 divide-y border-y border-border">
        {entries.map((e) => {
          const body = (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{e.name}</span>
                {e.status && <span className="block text-xs text-muted-foreground">{e.status}{e.copies > 1 ? ` · saved in ${e.copies} lists` : ''}</span>}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </>
          );
          return (
            <li key={e.key}>
              {onOpenEntry ? (
                <button type="button" className="flex min-h-11 w-full items-center gap-2 py-2 text-left active-press" onClick={() => onOpenEntry(e)} data-testid="world-entry">{body}</button>
              ) : (
                <Link to={e.path} className="flex min-h-11 items-center gap-2 py-2 active-press" data-testid="world-entry">{body}</Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function CountrySheet({ open, onOpenChange, a3, country, category, available, onOpenEntry }: {
  open: boolean; onOpenChange: (o: boolean) => void; a3: string | null; country: WorldCountry | undefined;
  category: WorldCategoryId; available: boolean; onOpenEntry?: (e: WorldEntry) => void;
}) {
  const def = categoryDef(category);
  const place = a3 ? PLACE_BY_A3.get(a3) : undefined;
  const { done, saved } = countsFor(country);
  const tracked = !!(a3 && NAME_BY_A3.has(a3));
  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      <SheetContent
        side="bottom"
        className="flex max-h-[48dvh] flex-col rounded-t-3xl px-4 pt-3 sm:mx-auto sm:max-w-lg"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        data-testid="country-sheet"
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetTitle className="text-xl">{place?.name ?? 'Country'}</SheetTitle>
          <SheetDescription className="mt-1">{def.label}</SheetDescription>
          {!available ? (
            <p className="mt-4 text-sm text-muted-foreground">{def.fieldLabel} details aren’t available on this version yet.</p>
          ) : (
            <>
              <div className="mt-3 space-y-0.5">
                <p className="text-sm font-semibold" data-testid="country-done">{def.done(done)}</p>
                {saved > 0 && <p className="text-sm text-muted-foreground" data-testid="country-saved">{def.saved(saved)}</p>}
              </div>
              {done === 0 && saved === 0 && (
                <p className="mt-3 text-sm text-muted-foreground">
                  {tracked ? `Nothing here yet for ${def.label}.` : `${place?.name ?? 'This place'} isn’t one of the countries Afiyeat counts.`}
                </p>
              )}
              {done === 0 && saved > 0 && <p className="mt-2 type-caption">Saved isn’t completed, so this country isn’t highlighted yet.</p>}
              <EntryList title="Completed" entries={country?.completed ?? []} onOpenEntry={onOpenEntry} />
              <EntryList title="Saved for later" entries={country?.saved ?? []} onOpenEntry={onOpenEntry} />
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** The accessible way into every country - including ones too small to tap - and search. */
function CountryListSheet({ open, onOpenChange, world, category, onPick }: {
  open: boolean; onOpenChange: (o: boolean) => void; world: WorldData; category: WorldCategoryId; onPick: (a3: string) => void;
}) {
  const [q, setQ] = useState('');
  const cat = world[category];
  const def = categoryDef(category);
  const results = useMemo(() => {
    const rows = searchPlaces(q);
    if (q.trim()) return rows;
    // Without a search: the person's countries first, then everything else.
    const withAny = rows.filter((r) => cat.countries.has(r.name));
    return [...withAny, ...rows.filter((r) => !cat.countries.has(r.name))];
  }, [q, cat]);
  useEffect(() => { if (!open) setQ(''); }, [open]);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="flex h-[85dvh] flex-col rounded-t-3xl px-4 pt-3 sm:mx-auto sm:max-w-lg" data-testid="country-list-sheet">
        <SheetTitle className="text-xl">Countries</SheetTitle>
        <SheetDescription className="mt-1">{def.label} · {def.total(cat.completedCountries.length)}</SheetDescription>
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search countries" aria-label="Search countries" className="h-11 pl-9" data-testid="country-search" />
          {q && <button type="button" aria-label="Clear search" onClick={() => setQ('')} className="absolute right-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center"><X className="h-4 w-4" /></button>}
        </div>
        <ul className="mt-2 min-h-0 flex-1 divide-y overflow-y-auto pb-[max(1rem,env(safe-area-inset-bottom))]" data-testid="country-results">
          {results.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">No country matches “{q}”.</li>}
          {results.map((r) => {
            const c = cat.countries.get(r.name);
            const { done, saved } = countsFor(c);
            return (
              <li key={r.a3}>
                <button type="button" className="flex min-h-12 w-full items-center gap-3 py-2 text-left active-press" onClick={() => onPick(r.a3)} data-testid="country-row" data-a3={r.a3}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{r.name}</span>
                    {(done > 0 || saved > 0) && (
                      <span className="block text-xs text-muted-foreground">{[done ? def.done(done) : '', saved ? def.saved(saved) : ''].filter(Boolean).join(' · ')}</span>
                    )}
                  </span>
                  {done > 0 && <Check className="h-4 w-4 shrink-0 text-primary" aria-label="Completed" />}
                </button>
              </li>
            );
          })}
        </ul>
      </SheetContent>
    </Sheet>
  );
}

/** Without WebGL: the same numbers and details, as a list. Never a flat map, never fewer facts. */
function CountryFallback({ world, category, onOpen }: { world: WorldData; category: WorldCategoryId; onOpen: (a3: string) => void }) {
  const cat = world[category];
  const def = categoryDef(category);
  const rows = [...cat.countries.values()].sort((a, b) => b.completed.length - a.completed.length || a.name.localeCompare(b.name));
  return (
    <div data-testid="globe-fallback">
      <p className="type-caption">The 3D globe isn’t available on this device, so your countries are listed instead.</p>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{def.empty}</p>
      ) : (
        <ul className="mt-2 divide-y border-y border-border">
          {rows.map((c) => (
            <li key={c.a3}>
              <button type="button" className="flex min-h-12 w-full items-center gap-3 py-2 text-left active-press" onClick={() => onOpen(c.a3)} data-testid="fallback-row">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{c.name}</span>
                  <span className="block text-xs text-muted-foreground">{[c.completed.length ? def.done(c.completed.length) : '', c.saved.length ? def.saved(c.saved.length) : ''].filter(Boolean).join(' · ')}</span>
                </span>
                {c.completed.length > 0 && <Check className="h-4 w-4 shrink-0 text-primary" aria-label="Completed" />}
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AppearanceSheet({ open, onOpenChange, color, onChange, quality, qualityChosen, onQuality, globeAvailable }: {
  open: boolean; onOpenChange: (o: boolean) => void; color: string; onChange: (hex: string | null) => void;
  quality: GlobeQuality; qualityChosen: boolean; onQuality: (q: GlobeQuality | null) => void; globeAvailable: boolean;
}) {
  const preset = HIGHLIGHT_SWATCHES.find((s) => s.hex.toUpperCase() === color.toUpperCase());
  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      <SheetContent side="bottom" className="rounded-t-3xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:mx-auto sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()} data-testid="color-sheet">
        <SheetTitle className="text-xl">Globe appearance</SheetTitle>
        <SheetDescription className="mt-1">How completed countries look. Only changes the look - never your counts.</SheetDescription>
        <h3 className="type-meta mt-4">Highlight colour</h3>
        <div role="radiogroup" aria-label="Highlight colour" className="mt-2 grid grid-cols-4 gap-3">
          {HIGHLIGHT_SWATCHES.map((s) => {
            const on = preset?.id === s.id;
            return (
              <button
                key={s.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(s.hex)} data-testid={`swatch-${s.id}`}
                className="flex flex-col items-center gap-1.5 rounded-xl py-1 active-press"
              >
                <span className={cn('relative flex h-11 w-11 items-center justify-center rounded-full border border-black/10', on && 'ring-2 ring-foreground ring-offset-2 ring-offset-background')} style={{ backgroundColor: s.hex }}>
                  {on && <Check className="h-5 w-5 text-white drop-shadow" aria-hidden />}
                </span>
                <span className="text-xs">{s.label}</span>
              </button>
            );
          })}
          <label className="flex cursor-pointer flex-col items-center gap-1.5 rounded-xl py-1" data-testid="swatch-custom">
            <span className={cn('relative flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border border-black/10 bg-[conic-gradient(#c77549,#c9962e,#3f7a55,#4f78a6,#8a79b8,#c46a7e,#c77549)]', !preset && 'ring-2 ring-foreground ring-offset-2 ring-offset-background')}>
              {!preset && <span className="h-6 w-6 rounded-full border-2 border-white" style={{ backgroundColor: color }} aria-hidden />}
              <input type="color" value={color.toLowerCase()} onChange={(e) => onChange(e.target.value)} aria-label="Custom colour" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
            </span>
            <span className="text-xs">Custom</span>
          </label>
        </div>
        <div className="mt-4 flex items-center justify-between">
          <Palette className="h-4 w-4 text-muted-foreground" aria-hidden />
          <Button variant="ghost" className="min-h-11" onClick={() => onChange(null)} disabled={color.toUpperCase() === DEFAULT_HIGHLIGHT} data-testid="color-reset">
            Reset to Terracotta
          </Button>
        </div>
        {globeAvailable && (
          <>
            <h3 className="type-meta mt-2">Terrain detail</h3>
            <div role="radiogroup" aria-label="Terrain detail" className="mt-2 grid grid-cols-2 gap-2">
              {(['standard', 'high'] as const).map((q) => (
                <button
                  key={q} type="button" role="radio" aria-checked={quality === q} onClick={() => onQuality(q)} data-testid={`quality-${q}`}
                  className={cn('min-h-12 rounded-xl border px-3 py-2 text-left active-press', quality === q ? 'border-foreground' : 'border-border')}
                >
                  <span className="block text-sm font-medium">{q === 'standard' ? 'Standard' : 'High'}</span>
                  <span className="block text-xs text-muted-foreground">{q === 'standard' ? 'Lighter on memory' : 'Sharper close up'} · ~{QUALITY_GPU_MB[q]} MB</span>
                </button>
              ))}
            </div>
            {qualityChosen && (
              <Button variant="ghost" className="mt-1 min-h-11 px-0" onClick={() => onQuality(null)} data-testid="quality-auto">Use the default for this device</Button>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

export default MyWorld;
