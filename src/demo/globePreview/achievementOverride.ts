// CP22B demo preview (`?globe`): the signed-in demo user's achievement records come from SYNTHETIC data
// sets instead of the demo backend, so My Passport's totals, My World and the badges all show the same
// invented records. The preview panel can change them live, the way real edits would. Demo builds only:
// every other build resolves this module to achievementOverride.stub.ts (vite.config.ts).
import type { AchievementData } from '@/lib/achievements/compute';
import { syntheticWorldData, type WorldDistribution } from './syntheticWorld';
import { GLOBE_PREVIEW_KEY } from './flag';

export const DIST_KEY = 'afiyeat-demo-globe-distribution';
export const NO_WEBGL_KEY = 'afiyeat-demo-globe-no-webgl';
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };

export type PreviewEdit =
  | { kind: 'complete'; name: string }
  | { kind: 'uncomplete'; name: string }
  | { kind: 'setValue'; name: string; value: string }
  | { kind: 'delete'; name: string; which?: 'first' | 'all' }
  | { kind: 'add'; list: 'syn-travel' | 'syn-food' | 'syn-coffee'; name: string; value: string; done: boolean };

let edits: PreviewEdit[] = [];

/** Preview "No WebGL": the country list instead of the globe. */
export const previewForcesFallback = () => get(GLOBE_PREVIEW_KEY) === '1' && get(NO_WEBGL_KEY) === '1';

/** Synthetic items have no list to open: say where a real one would go. */
export function previewOpenEntry(): ((e: { name: string; path: string }) => void) | undefined {
  if (get(GLOBE_PREVIEW_KEY) !== '1') return undefined;
  return (e) => window.dispatchEvent(new CustomEvent('afiyeat-globe-preview-open', { detail: e }));
}

export const previewEdits = () => edits;
export function addPreviewEdit(e: PreviewEdit) { edits = [...edits, e]; }
export function resetPreviewEdits() { edits = []; }

export function previewDistribution(): WorldDistribution {
  const d = get(DIST_KEY);
  return d === 'empty' || d === 'limited' || d === 'incomplete' || d === 'regional' ? d : 'substantial';
}

const FIELD: Record<string, string> = { 'syn-travel': 'c_country', 'syn-food': 'c_cuisine', 'syn-food-2': 'c_cuisine', 'syn-coffee': 'c_origin' };

/** The synthetic records with the preview's live edits applied, or null when the preview is off. */
export function globePreviewData(): AchievementData | null {
  if (get(GLOBE_PREVIEW_KEY) !== '1') return null;
  const d = structuredClone(syntheticWorldData(previewDistribution()));
  const done = (listId: string) => d.statuses.filter((s) => s.list_id === listId).at(-1)!.id;
  const saved = (listId: string) => d.statuses.filter((s) => s.list_id === listId)[0].id;
  let n = 0;
  for (const e of edits) {
    if (e.kind === 'add') {
      n += 1;
      const id = `syn-new-${n}`;
      d.items.push({ id, list_id: e.list, name: e.name, address: null, latitude: null, longitude: null, apple_place_id: null, status_id: e.done ? done(e.list) : saved(e.list) });
      d.values![id] = { [FIELD[e.list]]: e.value };
      continue;
    }
    const matches = d.items.filter((i) => i.name === e.name);
    if (e.kind === 'delete') {
      const gone = new Set((e.which === 'first' ? matches.slice(0, 1) : matches).map((i) => i.id));
      d.items = d.items.filter((i) => !gone.has(i.id));
      continue;
    }
    for (const i of matches) {
      if (e.kind === 'complete') i.status_id = done(i.list_id);
      if (e.kind === 'uncomplete') i.status_id = saved(i.list_id);
      if (e.kind === 'setValue') d.values![i.id] = { ...d.values![i.id], [FIELD[i.list_id]]: e.value };
    }
  }
  return d;
}
