// CP26.1: when an AI answer may become a suggestion. The model is asked to cite the words of the item that
// identify the place and to list any other place it considered; the app then checks every part itself and
// abstains unless all of these hold:
//   1. the model says it is confident, and lists no alternative place;
//   2. the cited evidence really is in what was sent (the item's name, or a wine's producer, label or
//      vineyard), so the answer comes from the item and not from the model's imagination;
//   3. the evidence is more than a generic product word or a grape ("Pinot Noir", "espresso", "bistro");
//   4. the answer is exactly a place in Afiyeat's catalog (no fuzzy matching), of a kind that fits the field:
//      a multi-country region only for a cuisine; a wine region never for coffee or travel, and so on;
//   5. the field is still empty (checked by the caller when the answer arrives: a value chosen meanwhile
//      wins, and the suggestion is still only shown, never written, until the person taps Use).
// Shared with the proposed classify-geography function's own checks (supabase/functions/classify-geography).
import { fold, type GeoCatalog, type GeoPlace } from './catalog';
import { resolvePlace, type GeoField } from './classify';
import { countryFromName } from '@/lib/achievements/normalize';

export interface AiAnswer {
  place?: unknown;
  confidence?: unknown;
  evidence?: unknown;
  alternatives?: unknown;
}

export type AiVerdict =
  | { ok: true; place: GeoPlace; evidence: string }
  | { ok: false; reason: 'no-answer' | 'not-confident' | 'alternatives' | 'no-evidence' | 'evidence-not-in-item' | 'generic-evidence' | 'not-in-catalog' | 'wrong-kind' };

/** Words that never identify a place on their own: grapes, styles, product and venue types. */
const GENERIC = new RegExp(
  '\\b(' + [
    // grapes
    'pinot noir', 'pinot grigio', 'pinot gris', 'pinot blanc', 'pinot', 'chardonnay', 'cabernet sauvignon', 'cabernet franc', 'cabernet',
    'merlot', 'syrah', 'shiraz', 'malbec', 'riesling', 'sauvignon blanc', 'sauvignon', 'zinfandel', 'tempranillo', 'sangiovese',
    'nebbiolo', 'grenache', 'garnacha', 'gamay', 'viognier', 'chenin blanc', 'gewurztraminer', 'gruner veltliner', 'albarino',
    'carmenere', 'mourvedre', 'moscato', 'muscat', 'semillon', 'primitivo', 'touriga nacional',
    // wine and coffee styles
    'red', 'white', 'rose', 'sparkling', 'dry', 'sweet', 'reserve', 'reserva', 'riserva', 'gran reserva', 'brut', 'blanc', 'rouge',
    'espresso', 'decaf', 'decaffeinated', 'cold brew', 'filter', 'light roast', 'medium roast', 'dark roast', 'roast', 'blend',
    'natural', 'washed', 'honey', 'anaerobic', 'single origin', 'house', 'organic',
    // venues and trips
    'restaurant', 'bistro', 'cafe', 'coffee', 'grill', 'kitchen', 'bar', 'diner', 'eatery', 'tavern', 'pub', 'bakery', 'house',
    'trip', 'vacation', 'holiday', 'weekend', 'getaway', 'tour', 'visit', 'wine', 'beans', 'the', 'and', 'of',
  ].join('|') + ')\\b', 'g',
);

/** The text of the item that was sent (exactly the fields aiPayload sends). */
export function sentText(payload: { name: string; details?: Record<string, string> }): string {
  return fold([payload.name, ...Object.values(payload.details ?? {})].join(' · '));
}

function placeFromAnswer(cat: GeoCatalog, raw: string, field: GeoField): GeoPlace | null {
  const exact = cat.byLabel.get(fold(raw));
  if (exact) return exact;
  // "Napa Valley, USA": the same place written with a country's other name - still exact, never fuzzy.
  const i = raw.lastIndexOf(',');
  if (i < 0) return null;
  const head = fold(raw.slice(0, i));
  const country = countryFromName(raw.slice(i + 1));
  const p = resolvePlace(cat, raw, field);
  return p && country && p.country === country && p.terms.includes(head) ? p : null;
}

const KIND_FITS: Record<GeoField, (p: GeoPlace) => boolean> = {
  cuisine: (p) => p.kind !== 'wine' && p.kind !== 'coffee',
  coffee: (p) => p.kind !== 'wine' && p.kind !== 'group',
  wine: (p) => p.kind !== 'coffee' && p.kind !== 'group',
  travel: (p) => p.kind !== 'wine' && p.kind !== 'coffee' && p.kind !== 'group',
  product: (p) => p.kind !== 'wine' && p.kind !== 'coffee',
};

export function judgeAiAnswer(cat: GeoCatalog, field: GeoField, payload: { name: string; details?: Record<string, string> }, answer: AiAnswer | null | undefined): AiVerdict {
  if (!answer || typeof answer.place !== 'string' || !answer.place.trim()) return { ok: false, reason: 'no-answer' };
  if (answer.confidence !== 'high') return { ok: false, reason: 'not-confident' };
  if (Array.isArray(answer.alternatives) && answer.alternatives.some((a) => typeof a === 'string' && a.trim())) return { ok: false, reason: 'alternatives' };
  const evidence = typeof answer.evidence === 'string' ? fold(answer.evidence) : '';
  if (!evidence) return { ok: false, reason: 'no-evidence' };
  if (!` ${sentText(payload)} `.includes(` ${evidence} `)) return { ok: false, reason: 'evidence-not-in-item' };
  if (evidence.replace(GENERIC, ' ').replace(/[^a-z]+/g, '').length < 3) return { ok: false, reason: 'generic-evidence' };
  const place = placeFromAnswer(cat, answer.place, field);
  if (!place) return { ok: false, reason: 'not-in-catalog' };
  if (!KIND_FITS[field](place)) return { ok: false, reason: 'wrong-kind' };
  return { ok: true, place, evidence: typeof answer.evidence === 'string' ? answer.evidence.trim() : evidence };
}
