// CP26: the optional AI fallback for autofill, through the proposed classify-geography Edge Function (not
// deployed; see docs/release/cp26/README.md). Off unless the build sets VITE_GEO_AI=1, so nothing here runs
// in production today. Only the fields below ever leave the device, and only after the person asks.
import { supabase } from '@/integrations/supabase/client';
import { GEO_FIELD_BY_KEY, GEO_KEY_BY_PRESET, type GeoSuggestion, type SuggestInput } from './classify';
import { judgeAiAnswer, type AiAnswer } from './aiValidate';
import type { GeoCatalog } from './catalog';

export const AI_GEO_ENABLED = import.meta.env.VITE_GEO_AI === '1';

/**
 * Exactly what is sent: the item's kind and name, and for wines the producer, label name and vineyard.
 * No notes, ratings, photos, addresses, coordinates, Apple Maps data, account ids, roasters or grapes.
 */
export function aiPayload(input: SuggestInput): { preset: string; name: string; details?: { producer: string; wineName: string; vineyard: string } } | null {
  if (!GEO_KEY_BY_PRESET[input.preset]) return null;
  const clip = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 120) : '');
  const name = clip(input.name);
  if (!name) return null;
  if (input.preset !== 'wines') return { preset: input.preset, name };
  return { preset: input.preset, name, details: { producer: clip(input.values.c_producer), wineName: clip(input.values.c_wine_name), vineyard: clip(input.values.c_vineyard) } };
}

/**
 * An AI suggestion, or null when the model isn't sure, cites nothing in the item, cites only a grape or a
 * product word, names something outside Afiyeat's catalog or of the wrong kind (see aiValidate.ts).
 */
export async function aiSuggest(cat: GeoCatalog, input: SuggestInput): Promise<GeoSuggestion | null> {
  const payload = aiPayload(input);
  if (!AI_GEO_ENABLED || !payload) return null;
  const { data, error } = await supabase.functions.invoke('classify-geography', { body: payload });
  if (error || !data) return null;
  const field = GEO_FIELD_BY_KEY[GEO_KEY_BY_PRESET[input.preset]];
  const verdict = judgeAiAnswer(cat, field, payload, data as AiAnswer);
  return verdict.ok ? { place: verdict.place, reason: `Suggested by AI from “${verdict.evidence}”` } : null;
}
