/**
 * CP15: one status vocabulary. Whatever the Apple Notes import treats as a completion is counted by
 * Achievements and My Passport and is never offered by Surprise Me; ambiguous custom names count nowhere.
 */
import { describe, expect, it } from 'vitest';
import { DONE_STATUS_NAMES, isDoneStatus, isWishStatus, WISH_STATUS_NAMES } from '@/lib/statusMeaning';
import { computeAchievements, type AchievementData } from '@/lib/achievements/compute';
import { computePassport } from '@/lib/achievements/passport';
import { scopeCandidates } from '@/lib/surprise';
import { suggestMapping } from '@/lib/notesImport/importPlan';
import { presetByKey } from '@/lib/quickSave';
import { MORE_PRESETS, V2_PRESETS } from '@/lib/listPresets';

const movies = presetByKey('movies')!;
function oneList(statusName: string): AchievementData {
  return {
    restaurants: [], lists: [{ id: 'L', icon: '🎬', name: 'Films' }],
    statuses: [{ id: 's', list_id: 'L', name: statusName }],
    items: [{ id: 'i', list_id: 'L', name: 'Heat', address: null, latitude: null, longitude: null, apple_place_id: null, status_id: 's' }],
    values: {}, restaurantValues: {},
  };
}
const explorer = (d: AchievementData) => computeAchievements(d).badges.find((b) => b.badge.id === 'explorer')!.count;

describe('one status vocabulary', () => {
  it('every preset\'s own first status is a wish and its last is done', () => {
    for (const p of [...V2_PRESETS, ...MORE_PRESETS]) {
      expect(isWishStatus(p.statuses[0]), p.key).toBe(true);
      expect(isDoneStatus(p.statuses[p.statuses.length - 1]), p.key).toBe(true);
    }
  });

  it.each(['Seen', 'Went', 'Watched', ' been  THERE '])('"%s": suggested by the import, counted by Achievements and My Passport, never offered by Surprise Me', (name) => {
    expect(suggestMapping([{ id: 'w', name: 'Want to Watch' }, { id: 'd', name }], movies).doneSuggestionId).toBe('d');
    const d = oneList(name);
    expect(explorer(d)).toBe(1);
    expect(computePassport(d).experiencesCompleted).toBe(1);
    expect(scopeCandidates(d, { kind: 'any' })).toEqual([]);
  });

  it.each(['Seen it', 'Loved it', 'Went twice', 'Maybe someday', 'Watching'])('"%s" is ambiguous: not suggested, not counted, not offered', (name) => {
    expect(suggestMapping([{ id: 'w', name: 'Want to Watch' }, { id: 'd', name }], movies).doneSuggestionId).toBeNull();
    const d = oneList(name);
    expect(explorer(d)).toBe(0);
    expect(computePassport(d).experiencesCompleted).toBe(0);
    expect(scopeCandidates(d, { kind: 'any' })).toEqual([]);
  });

  it('the two vocabularies never overlap', () => {
    expect(DONE_STATUS_NAMES.filter((n) => WISH_STATUS_NAMES.includes(n))).toEqual([]);
  });
});
