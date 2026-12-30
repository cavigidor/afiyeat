import { useMemo, useState } from 'react';
import { ExternalLink, MapPin, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useQuery } from '@/lib/screenQuery';
import { fetchListFields, fetchListValues } from '@/lib/itemDetails';
import { fieldOpen, GOOGLE_MAPS_FIELD } from '@/lib/geo/applyGeo';
import { exportableLink, exportAddress, planGoogleExport, type ExportablePlace } from '@/lib/googleMaps/exportPlan';
import type { BulkSource } from '@/lib/copySelectedItems';
import type { DocumentItem } from '@/lib/selectedListDocument';
import { cn } from '@/lib/utils';

/**
 * CP27: "Open in Google Maps" for the selected places. Afiyeat only opens Google's own documented links;
 * saving happens in Google Maps, by the person. Nothing here ever says a place was saved there.
 *  - Places with a genuine Google Place ID: numbered shortlists of up to 20 (Google's "save to a list" view).
 *  - Places with their own Google Maps link (kept from a Google import): that link.
 *  - Everything else: a Google Maps search for the name and the address the person entered - counted and
 *    listed as "to check", never left out.
 * Only what the person saved is used: Apple's place details are never passed to Google.
 */
export function GoogleMapsExportDialog<T extends DocumentItem>({ source, items, viewer, onClose }: {
  source: BulkSource; items: T[]; viewer: string; onClose: () => void;
}) {
  // Links kept from a Google import live in the owner's own details (personal lists only), and are used only
  // while that detail is visible: a hidden "Google Maps" detail is neither shown nor exported (and its values
  // are left exactly as they are).
  const ownList = source.kind === 'personal' && !!source.id;
  const links = useQuery({
    queryKey: ['cp27_google_links', viewer, source.id],
    queryFn: async () => {
      const { fields } = await fetchListFields(source.id!);
      if (!fields || !fieldOpen(fields, GOOGLE_MAPS_FIELD.key)) return { visible: false, values: {} };
      return { visible: true, values: await fetchListValues(source.id!) };
    },
    enabled: ownList,
    retry: false,
  });
  const plan = useMemo(() => planGoogleExport(items.map((item): ExportablePlace => ({
    id: item.id,
    name: item.name,
    address: exportAddress(item as T & { apple_place_id?: string | null }),
    googleLink: exportableLink(links.data?.values[item.id]?.[GOOGLE_MAPS_FIELD.key], !!links.data?.visible),
  }))), [items, links.data]);
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const markOpened = (key: string) => setOpened((s) => new Set(s).add(key));
  const loading = ownList && links.isLoading;
  const matched = plan.batches.reduce((n, b) => n + b.places.length, 0) + plan.repeated.length;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[86dvh] w-[calc(100%-24px)] overflow-y-auto overscroll-contain rounded-2xl p-4 sm:p-6" data-testid="google-export">
        <DialogHeader>
          <DialogTitle>Open in Google Maps</DialogTitle>
          <DialogDescription>{items.length} selected from {source.name}</DialogDescription>
        </DialogHeader>
        {loading ? <p role="status" className="type-meta">Checking for Google Maps links…</p> : <>
          <ul className="grid grid-cols-3 gap-1.5 text-center" aria-label="Summary">
            <li className="rounded-xl bg-muted/50 px-2 py-2"><strong className="block text-lg">{matched}</strong><span className="type-meta">{matched === 1 ? 'Google place' : 'Google places'}</span></li>
            <li className="rounded-xl bg-muted/50 px-2 py-2"><strong className="block text-lg">{plan.linked.length}</strong><span className="type-meta">{plan.linked.length === 1 ? 'Google link' : 'Google links'}</span></li>
            <li className="rounded-xl bg-muted/50 px-2 py-2"><strong className="block text-lg">{plan.unresolved.length}</strong><span className="type-meta">to check</span></li>
          </ul>
          <p className="text-xs text-muted-foreground">
            Each link opens Google Maps (the app if you have it). Save places there with Google’s own Save button, to whichever list you like.
            Afiyeat can’t see or change your Google Maps lists, so nothing is saved until you save it there.
          </p>
          {links.isError && <p className="text-xs text-muted-foreground">Couldn’t read this list’s Google Maps links just now, so every place opens as a search.</p>}

          {plan.batches.length > 0 && (
            <section aria-label="Google places" className="space-y-2">
              <h3 className="text-sm font-medium">Places Google can identify</h3>
              {plan.batches.map((b) => (
                <ExportLink key={`b${b.number}`} href={b.url} opened={opened.has(`b${b.number}`)} onOpen={() => markOpened(`b${b.number}`)}
                  label={plan.batches.length > 1 ? `Batch ${b.number} of ${plan.batches.length} · ${b.places.length} places` : `${b.places.length} ${b.places.length === 1 ? 'place' : 'places'}`}
                  detail={b.places.map((p) => p.name).join(', ')} icon="list" />
              ))}
              {plan.repeated.length > 0 && <p className="type-meta">{plan.repeated.length} repeated {plan.repeated.length === 1 ? 'place is' : 'places are'} included once.</p>}
            </section>
          )}

          {plan.linked.length > 0 && (
            <section aria-label="Google Maps links" className="space-y-1.5">
              <h3 className="text-sm font-medium">Your Google Maps links</h3>
              <p className="type-meta">These came from Google Maps with no place ID to group them, so they open one at a time.</p>
              {plan.linked.map(({ place, url }) => (
                <ExportLink key={place.id} href={url} opened={opened.has(place.id)} onOpen={() => markOpened(place.id)} label={place.name} icon="pin" />
              ))}
            </section>
          )}

          {plan.unresolved.length > 0 && (
            <section aria-label="Places to check" className="space-y-1.5">
              <h3 className="text-sm font-medium">Check these in Google Maps</h3>
              <p className="type-meta">
                Afiyeat has no Google identifier for {plan.unresolved.length === 1 ? 'this place' : 'these places'}, so each opens a Google Maps search
                for the name{plan.unresolved.some((u) => u.place.address) ? ' (and the address you typed, where there is one)' : ''}. Make sure Google shows the right place before you save it.
                {plan.unresolved.some((u) => !u.place.address) && ' Places found through Apple Maps are searched by name only: Apple’s details aren’t shared with Google.'}
              </p>
              {plan.unresolved.map(({ place, url }) => (
                <ExportLink key={place.id} href={url} opened={opened.has(place.id)} onOpen={() => markOpened(place.id)} label={place.name} detail={place.address ?? undefined} icon="search" />
              ))}
            </section>
          )}
          <p role="status" className="type-meta">{opened.size} opened</p>
          <Button variant="outline" className="h-11 w-full rounded-xl" onClick={onClose}>Done</Button>
        </>}
      </DialogContent>
    </Dialog>
  );
}

function ExportLink({ href, label, detail, opened, onOpen, icon }: {
  href: string; label: string; detail?: string; opened: boolean; onOpen: () => void; icon: 'list' | 'pin' | 'search';
}) {
  const Icon = icon === 'search' ? Search : icon === 'pin' ? MapPin : ExternalLink;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      // A real link tapped by the person: google.com/maps is a universal link, so iOS opens the Google Maps
      // app when it's installed and Safari otherwise (the same hand-off the directions links rely on).
      onClick={onOpen}
      className={cn('flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2 text-sm active-press hover:bg-muted/60', opened && 'bg-muted/40')}
      data-testid="google-export-link"
    >
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block break-words font-medium">{label}</span>
        {detail && <span className="block truncate type-meta">{detail}</span>}
      </span>
      <span className="shrink-0 text-xs text-muted-foreground">{opened ? 'Opened' : 'Open'}</span>
    </a>
  );
}
