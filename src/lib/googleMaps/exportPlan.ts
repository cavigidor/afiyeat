// CP27: what "Export to Google Maps" can do for a set of Afiyeat places, honestly.
//
//  - Places with a genuine Google Place ID (only from a documented Google Maps link the person saved on the
//    item) go into numbered shortlists of at most 20 - Google's documented shortlist, which lets the person
//    save them in Google Maps themselves.
//  - Places with only their own Google Maps link (for example from a Google Takeout import) open that link.
//  - Every other place gets a documented Google Maps search link ("name, address"). Google decides the match;
//    the person checks it. These are counted as unresolved - never silently dropped.
// Opening a link is all Afiyeat does: it never claims anything was saved in Google Maps.
import { isGooglePlaceId, placeIdFromMapsUrl, safeGoogleMapsLink, searchLink, shortlistBatches } from './links';

export interface ExportablePlace {
  id: string;
  name: string;
  address?: string | null;
  /** The item's own Google Maps link (its "Google Maps" detail), if any. */
  googleLink?: string | null;
}

export interface ExportPlan {
  /** Numbered shortlists, in the order of the places. */
  batches: { number: number; url: string; places: ExportablePlace[] }[];
  /** Places opened by their own Google Maps link (no Place ID to put in a shortlist). */
  linked: { place: ExportablePlace; url: string }[];
  /** Places with no Google identifier: a search link each. */
  unresolved: { place: ExportablePlace; url: string }[];
  /** The same Google Place ID twice: shown once in a shortlist, the repeats listed here. */
  repeated: ExportablePlace[];
  total: number;
}

export function planGoogleExport(places: ExportablePlace[]): ExportPlan {
  const withId: { place: ExportablePlace; id: string }[] = [];
  const linked: ExportPlan['linked'] = [];
  const unresolved: ExportPlan['unresolved'] = [];
  const repeated: ExportablePlace[] = [];
  const seen = new Set<string>();
  for (const place of places) {
    const id = placeIdFromMapsUrl(place.googleLink);
    if (id && isGooglePlaceId(id)) {
      if (seen.has(id)) { repeated.push(place); continue; }
      seen.add(id);
      withId.push({ place, id });
      continue;
    }
    const own = safeGoogleMapsLink(place.googleLink);
    if (own) linked.push({ place, url: own });
    else unresolved.push({ place, url: searchLink(place.name, place.address ?? null) });
  }
  const byId = new Map(withId.map((w) => [w.id, w.place]));
  const batches = shortlistBatches(withId.map((w) => w.id)).map((b, i) => ({
    number: i + 1, url: b.url, places: b.placeIds.map((id) => byId.get(id)!),
  }));
  return { batches, linked, unresolved, repeated, total: places.length };
}

/** Presets whose items are places on a map (what can go to Google Maps). */
export function isPlacePreset(list: { show_location?: boolean | null } | null | undefined): boolean {
  return !!list?.show_location;
}

/**
 * The address that may go into a Google search: only one the person entered themselves.
 *  - Shown with Apple's details filled in (appleFilled.address): Apple's, never sent.
 *  - Any place linked to Apple Maps (apple_place_id): its stored address can't be told apart from an older
 *    copy of Apple's, so - conservatively - none is sent; the place is searched by its name.
 *  - Otherwise the stored address is the person's own (typed, or imported from their notes or Google).
 * Coordinates, Apple Place IDs and other provider data are never part of an export.
 */
export function exportAddress(item: { address?: string | null; apple_place_id?: string | null; appleFilled?: { address?: boolean } }): string | null {
  if (item.appleFilled?.address || item.apple_place_id) return null;
  return item.address?.trim() || null;
}

/** A kept Google Maps link may be used only when the list's "Google Maps" detail exists and isn't hidden. */
export function exportableLink(value: unknown, fieldVisible: boolean): string | null {
  return fieldVisible && typeof value === 'string' && value ? value : null;
}
