// Achievements (CP6): which tiers this person has already been shown, on this device, so an unlock is
// celebrated once - not on every launch - and history isn't replayed as dozens of animations. Purely a
// display memory: progress itself is always recalculated from records.
import type { Tier } from './definitions';
import type { BadgeProgress } from './compute';

const key = (userId: string) => `afiyeat:achievements:seen:v1:${userId}`;

interface Seen {
  /** Highest tier shown per badge. Never lowered, so deleting and re-adding doesn't re-celebrate. */
  tiers: Record<string, Tier>;
  /** When a tier was first earned in front of the person (not set for tiers found on the first count). */
  earnedAt: Record<string, number>;
}

export function readSeen(userId: string): Seen | null {
  try {
    const raw = localStorage.getItem(key(userId));
    return raw ? (JSON.parse(raw) as Seen) : null;
  } catch {
    return null;
  }
}

function write(userId: string, seen: Seen) {
  try {
    localStorage.setItem(key(userId), JSON.stringify(seen));
  } catch {
    /* storage unavailable: unlocks may show again next time, nothing else depends on it */
  }
}

export interface Unlock {
  badgeId: string;
  tier: Tier;
}

/**
 * Compare the current tiers with what was already shown. The very first count only records a baseline -
 * historical progress unlocks quietly. After that, each newly reached tier is returned once.
 */
export function reconcileUnlocks(userId: string, badges: BadgeProgress[], now = Date.now()): Unlock[] {
  const seen = readSeen(userId);
  if (!seen) {
    write(userId, { tiers: Object.fromEntries(badges.map((b) => [b.badge.id, b.tier])), earnedAt: {} });
    return [];
  }
  const unlocks: Unlock[] = [];
  for (const b of badges) {
    const before = seen.tiers[b.badge.id] ?? 0;
    if (b.available && b.tier > before) {
      unlocks.push({ badgeId: b.badge.id, tier: b.tier });
      seen.tiers[b.badge.id] = b.tier;
      seen.earnedAt[b.badge.id] = now;
    }
  }
  if (unlocks.length) write(userId, seen);
  return unlocks;
}

/** Recently earned (in front of the person), newest first. */
export function recentlyEarned(userId: string): { badgeId: string; at: number }[] {
  const seen = readSeen(userId);
  if (!seen) return [];
  return Object.entries(seen.earnedAt).map(([badgeId, at]) => ({ badgeId, at })).sort((a, b) => b.at - a.at);
}
