// CP22B: what the globe keeps between visits to My Passport, and its quality tiers.
import type { GlobeQuality, GlobeView, TerrainAssets } from './GlobeRenderer';
import normal4096 from './assets/normal-4096.jpg?url';
import elevation2048 from './assets/elevation-2048.jpg?url';
import normal2048 from './assets/normal-2048.jpg?url';
import elevation1024 from './assets/elevation-1024.jpg?url';

/** Only one tier is ever loaded; both share the full-detail coastlines and country boundaries. */
export const TERRAIN: Record<GlobeQuality, TerrainAssets> = {
  high: { quality: 'high', normal: normal4096, elevation: elevation2048 },
  standard: { quality: 'standard', normal: normal2048, elevation: elevation1024 },
};

/** Rebuilds after a lost context, per visit, before the country list takes over. */
export const MAX_CONTEXT_RECOVERIES = 2;

// The camera survives leaving My Passport and coming back - for the same account only. Another account
// never receives it: asking for a different account forgets it.
let remembered: { account: string | null; view: GlobeView } | null = null;
export const session = { contextRestores: 0 };

export function rememberedView(account: string | null): GlobeView | undefined {
  if (remembered && remembered.account !== account) remembered = null;
  return remembered?.view;
}
export function rememberView(account: string | null, view: GlobeView) { remembered = { account, view }; }
export function forgetGlobeView() { remembered = null; session.contextRestores = 0; }
export function countContextRestore() { session.contextRestores += 1; }
