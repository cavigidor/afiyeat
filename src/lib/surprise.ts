// Surprise Me (CP14): pick one thing the person has saved and still wants to do, from their own records.
// Pure functions over the same data and identity rules as Achievements and My Passport (CP6/CP13) - no
// extra reads, nothing stored, nothing changed.
import { experiencesOf, NOT_FOR_COMPLETION_BADGES, type AchievementData, type Experience } from '@/lib/achievements/compute';
import { MORE_PRESETS, V2_PRESETS } from '@/lib/listPresets';

const LIST_PRESETS = [...V2_PRESETS, ...MORE_PRESETS];
import { fieldsForPreset } from '@/lib/presetFields';
import { detailSummary } from '@/lib/itemDetails';

/**
 * The "still want to" status of each preset (its first status) and of classic lists ("To Do"), matched
 * exactly, ignoring case. Anything else - in progress ("Watching", "Reading"), done, renamed ("Maybe",
 * "Loved it") or no status at all - is not assumed to be a wish, so it's never picked.
 */
const WISH = new Set(['want to go', 'want to try', 'want to watch', 'want to visit', 'want to read', 'want to do', 'planned', 'to do']);
export const isWishStatus = (name: string | null | undefined) => !!name && WISH.has(name.trim().toLowerCase().replace(/\s+/g, ' '));

/** My Restaurants isn't a custom_lists row; it's addressed by this id in a list scope. */
export const MY_RESTAURANTS = 'my-restaurants';

export type SurpriseScope = { kind: 'any' } | { kind: 'preset'; preset: string } | { kind: 'list'; listId: string };
export const ANYTHING: SurpriseScope = { kind: 'any' };
export const sameScope = (a: SurpriseScope, b: SurpriseScope) => JSON.stringify(a) === JSON.stringify(b);

export interface SurpriseCandidate {
  /** One per real thing (the Achievements identity), so a thing saved in two lists is one choice. */
  key: string;
  itemId: string;
  /** custom_lists id, or MY_RESTAURANTS. */
  listId: string;
  listName: string;
  name: string;
  preset: string | null;
  icon: string;
  status: string;
  /** Existing details, e.g. "Denis Villeneuve · 2016", else the saved address. Never fetched from outside. */
  info: string;
  /** Where "View item" goes: the saved item, opened in its own list. */
  path: string;
}

const LEGACY_ICON = '📋';
const listKey = (x: Experience) => (x.source === 'restaurants' ? MY_RESTAURANTS : x.ref.listId!);

/**
 * Everything that can be picked: saved items with a wish status in their own list. A thing that's done
 * anywhere (Been in one list, Want to Go in another) is done, so it isn't offered. Each real thing
 * appears once, kept in the first list it's found in (My Restaurants, then lists by id).
 */
export function surpriseCandidates(data: AchievementData): SurpriseCandidate[] {
  const all = experiencesOf(data);
  const doneKeys = new Set(all.filter((x) => x.completed).map((x) => x.key));
  const lists = new Map(data.lists.map((l) => [l.id, l]));
  const byKey = new Map<string, SurpriseCandidate[]>();
  for (const x of all) {
    if (doneKeys.has(x.key) || !isWishStatus(x.ref.status)) continue;
    const listId = listKey(x);
    const list = x.source === 'list' ? lists.get(listId) : null;
    const icon = x.source === 'restaurants' ? presetIcon(x.preset) : (list?.icon || presetIcon(x.preset));
    const info = detailSummary(fieldsForPreset(x.preset), x.values) || (x.ref.address ?? '');
    const c: SurpriseCandidate = {
      key: x.key, itemId: x.ref.id, listId, listName: x.source === 'restaurants' ? 'My Restaurants' : (list?.name || 'Untitled list'),
      name: x.ref.name, preset: x.preset, icon, status: x.ref.status!, info,
      path: x.source === 'restaurants' ? `/my-list?item=${encodeURIComponent(x.ref.id)}` : `/my-lists/${listId}?item=${encodeURIComponent(x.ref.id)}`,
    };
    byKey.set(x.key, [...(byKey.get(x.key) ?? []), c]);
  }
  return [...byKey.values()].map((copies) => copies[0]);
}

/** Anything leaves out drinks, wines, beers and bars; choosing one of those types includes them. */
function inPresetScope(candidates: SurpriseCandidate[], scope: Exclude<SurpriseScope, { kind: 'list' }>): SurpriseCandidate[] {
  return scope.kind === 'any'
    ? candidates.filter((c) => !c.preset || !NOT_FOR_COMPLETION_BADGES.has(c.preset))
    : candidates.filter((c) => c.preset === scope.preset);
}

/**
 * For a single list, each real thing once - using that list's own copy. (surpriseCandidates keeps one copy
 * per thing across lists; here the list's own copy matters, so it's opened in the list it was chosen from.)
 */
export function listCandidates(data: AchievementData, listId: string): SurpriseCandidate[] {
  const all = experiencesOf(data);
  const doneKeys = new Set(all.filter((x) => x.completed).map((x) => x.key));
  const one = data.lists.filter((l) => l.id === listId);
  const scoped: AchievementData = listId === MY_RESTAURANTS
    ? { ...data, lists: [], items: [] }
    : { ...data, restaurants: [], lists: one, items: data.items.filter((i) => i.list_id === listId) };
  return surpriseCandidates(scoped).filter((c) => !doneKeys.has(c.key));
}

export interface ScopeChoice { scope: SurpriseScope; label: string; icon: string; count: number }

/** The types to choose from: only those with something to pick, in the app's preset order. */
export function presetChoices(candidates: SurpriseCandidate[]): ScopeChoice[] {
  const count = (p: string | null) => candidates.filter((c) => c.preset === p).length;
  return LIST_PRESETS.filter((p) => count(p.key) > 0)
    .map((p) => ({ scope: { kind: 'preset', preset: p.key } as SurpriseScope, label: p.label, icon: p.icon, count: count(p.key) }));
}

/** The lists to choose from: only those with something to pick. */
export function listChoices(data: AchievementData): ScopeChoice[] {
  const ids = [MY_RESTAURANTS, ...[...data.lists].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')).map((l) => l.id)];
  return ids
    .map((id) => {
      const cs = listCandidates(data, id);
      const list = data.lists.find((l) => l.id === id);
      return { scope: { kind: 'list', listId: id } as SurpriseScope, label: id === MY_RESTAURANTS ? 'My Restaurants' : (list?.name || 'Untitled list'), icon: id === MY_RESTAURANTS ? '🍽️' : (list?.icon || LEGACY_ICON), count: cs.length };
    })
    .filter((c) => c.count > 0);
}

/** The choices for a scope (a list uses its own copies). */
export function scopeCandidates(data: AchievementData, scope: SurpriseScope): SurpriseCandidate[] {
  return scope.kind === 'list' ? listCandidates(data, scope.listId) : inPresetScope(surpriseCandidates(data), scope);
}

/**
 * A fair pick among the distinct choices - except the one just shown, when there's anything else.
 * `rng` returns [0, 1), like Math.random (tests pass their own).
 */
export function pickSurprise(choices: SurpriseCandidate[], previousKey: string | null, rng: () => number = Math.random): SurpriseCandidate | null {
  if (choices.length === 0) return null;
  const pool = choices.length > 1 && previousKey ? choices.filter((c) => c.key !== previousKey) : choices;
  const i = Math.min(pool.length - 1, Math.floor(rng() * pool.length));
  return pool[i];
}

function presetIcon(preset: string | null) {
  return LIST_PRESETS.find((p) => p.key === preset)?.icon ?? LEGACY_ICON;
}

/** True when the person asked their device for less motion: the pick then appears at once. */
export function prefersReducedMotion() {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}
