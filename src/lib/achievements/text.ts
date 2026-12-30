// Achievements (CP6): the words around progress, shared by the screen, details and Profile.
import { TIER_NAMES, type Tier } from './definitions';
import type { BadgeProgress } from './compute';

export function unitFor(p: BadgeProgress, k: number) {
  return k === 1 ? p.badge.unit.one : p.badge.unit.many;
}

/** "13 more restaurants for Gold", or the Master line. */
export function nextMilestoneText(p: BadgeProgress): string {
  if (!p.available) return 'Not trackable yet';
  if (p.next == null) return `Master reached · ${p.count} ${unitFor(p, p.count)}`;
  const left = p.next - p.count;
  return `${left} more ${unitFor(p, left)} for ${TIER_NAMES[(p.tier + 1) as Tier]}`;
}

