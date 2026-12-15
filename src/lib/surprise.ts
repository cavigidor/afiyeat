// Surprise Me (CP14): pick one thing the person has saved and still wants to do, from their own records.
// Pure functions over the same data and identity rules as Achievements and My Passport (CP6/CP13) - no
// extra reads, nothing stored, nothing changed.
import { experiencesOf, NOT_FOR_COMPLETION_BADGES, type AchievementData, type Experience } from '@/lib/achievements/compute';
import { MORE_PRESETS, V2_PRESETS } from '@/lib/listPresets';

const LIST_PRESETS = [...V2_PRESETS, ...MORE_PRESETS];
import { fieldsForPreset } from '@/lib/presetFields';
import { detailSummary } from '@/lib/itemDetails';

/**
 * "Still want to" comes from the shared status vocabulary (CP15, src/lib/statusMeaning.ts): each preset's
 * first status and classic lists' "To Do". In progress ("Watching", "Reading"), done, renamed ("Maybe",
 * "Loved it") or no status at all is never assumed to be a wish, so it's never picked.
 */
import { isWishStatus } from '@/lib/statusMeaning';
export { isWishStatus };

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
  /** Details the person entered, e.g. "Denis Villeneuve · 2016". Never an Apple-derived address. */
  info: string;
  /** Where "View item" goes: the saved item, opened in its own list. */
  path: string;
}

const LEGACY_ICON = '📋';
const listKey = (x: Experience) => (x.source === 'restaurants' ? MY_RESTAURANTS : x.ref.listId!);
/** Where a saved thing opens (its list, on that item). Also used by My World (CP22). */
export const linkFor = (x: Pick<Experience, 'source' | 'ref'>) =>
  x.source === 'restaurants' ? `/my-list?item=${encodeURIComponent(x.ref.id)}` : `/my-lists/${x.ref.listId}?item=${encodeURIComponent(x.ref.id)}`;

/**
 * Every saved copy that could be picked, before any choice of scope (CP15 order):
 *   1. find what's done anywhere in the person's own records,
 *   2. drop those things everywhere,
 *   3. keep copies whose own list says it's still a wish.
 * Scope (step 4) and de-duplication within it (step 5) come after - so a valid choice is never lost
 * because another copy of the same thing sits in a list of another type.
 */
export function eligibleCopies(data: AchievementData): SurpriseCandidate[] {
  const all = experiencesOf(data);
  const doneKeys = new Set(all.filter((x) => x.completed).map((x) => x.key));
  const lists = new Map(data.lists.map((l) => [l.id, l]));
  return all
    .filter((x) => !doneKeys.has(x.key) && isWishStatus(x.ref.status))
    .map((x) => {
      const listId = listKey(x);
      const list = x.source === 'list' ? lists.get(listId) : null;
      return {
        key: x.key, itemId: x.ref.id, listId, listName: x.source === 'restaurants' ? 'My Restaurants' : (list?.name || 'Untitled list'),
        name: x.ref.name, preset: x.preset,
        icon: x.source === 'restaurants' ? presetIcon(x.preset) : (list?.icon || presetIcon(x.preset)),
        status: x.ref.status!,
        // Only details the person entered. No address: for places it usually came from Apple Maps, and
        // Apple-derived place information is shown only with its map (on the item's own screen).
        info: detailSummary(fieldsForPreset(x.preset), x.values),
        path: linkFor(x),
      };
    });
}

/** Step 4: the chosen scope. Anything leaves out drinks, wines, beers and bars (choosing their type includes them). */
function inScope(c: SurpriseCandidate, scope: SurpriseScope) {
  switch (scope.kind) {
    case 'any': return !c.preset || !NOT_FOR_COMPLETION_BADGES.has(c.preset);
    case 'preset': return c.preset === scope.preset;
    case 'list': return c.listId === scope.listId;
  }
}

/** Step 5: one choice per real thing within the scope (first copy: My Restaurants, then lists in order). */
function distinct(copies: SurpriseCandidate[]) {
  const seen = new Set<string>();
  return copies.filter((c) => (seen.has(c.key) ? false : (seen.add(c.key), true)));
}

/** The choices for a scope, in the order above. */
export function scopeCandidates(data: AchievementData, scope: SurpriseScope, copies = eligibleCopies(data)): SurpriseCandidate[] {
  return distinct(copies.filter((c) => inScope(c, scope)));
}

/** Everything under Anything (kept for callers that want "is there anything at all?"). */
export function surpriseCandidates(data: AchievementData): SurpriseCandidate[] {
  return distinct(eligibleCopies(data));
}

export interface ScopeChoice { scope: SurpriseScope; label: string; icon: string; count: number }

/** The types to choose from: every type with an eligible item, counted within that type, in the app's order. */
export function presetChoices(copies: SurpriseCandidate[]): ScopeChoice[] {
  return LIST_PRESETS
    .map((p) => {
      const scope: SurpriseScope = { kind: 'preset', preset: p.key };
      return { scope, label: p.label, icon: p.icon, count: distinct(copies.filter((c) => inScope(c, scope))).length };
    })
    .filter((c) => c.count > 0);
}

/** The lists to choose from: only those with something to pick (My Restaurants first, then by name). */
export function listChoices(data: AchievementData, copies = eligibleCopies(data)): ScopeChoice[] {
  const ids = [MY_RESTAURANTS, ...[...data.lists].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')).map((l) => l.id)];
  return ids
    .map((id) => {
      const scope: SurpriseScope = { kind: 'list', listId: id };
      const list = data.lists.find((l) => l.id === id);
      return {
        scope, label: id === MY_RESTAURANTS ? 'My Restaurants' : (list?.name || 'Untitled list'),
        icon: id === MY_RESTAURANTS ? '🍽️' : (list?.icon || LEGACY_ICON), count: distinct(copies.filter((c) => inScope(c, scope))).length,
      };
    })
    .filter((c) => c.count > 0);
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
