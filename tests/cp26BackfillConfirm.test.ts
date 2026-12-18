/**
 * CP26.1: only classifications the owner ticked in review.md can be backfilled; the dry run is labelled as
 * rules-only (never as AI enrichment).
 */
import { describe, expect, it } from 'vitest';
import { dryRun, md5, proposalFile, reviewMarkdown, type Row } from '../scripts/geo/backfill-dry-run';
import { confirmPlan, tickedKeys } from '../scripts/geo/backfill-confirm';
import { applySql } from '../scripts/geo/backfill-apply-sql';

const id = (n: number) => `7f000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rows: Row[] = [
  { kind: 'list_item', id: id(1), account: 'a', preset: 'wines', name: 'Sassicaia', values: {} },
  { kind: 'list_item', id: id(2), account: 'a', preset: 'wines', name: 'Château Margaux', values: {} },
  { kind: 'restaurant', id: id(3), account: 'a', preset: 'restaurants', name: 'Anatolia Turkish Grill', values: {} },
  { kind: 'list_item', id: id(4), account: 'a', preset: 'wines', name: 'Pinot Noir', values: {} },
];

describe('owner confirmation', () => {
  const { proposals, report } = dryRun(rows);
  const plan = proposalFile(new Date().toISOString(), proposals);
  const review = reviewMarkdown(rows, proposals);

  it('the dry run is rules only and says so; nothing is ticked by default', () => {
    expect(plan.method).toBe('rules-only');
    expect(report.classifier).toMatch(/rules/);
    expect(review).toMatch(/No AI was used/);
    expect(tickedKeys(review).size).toBe(0);
    expect(proposals.map((p) => p.value).sort()).toEqual(['Bordeaux, France', 'Tuscany, Italy', 'Türkiye']);
    expect(proposals.every((p) => p.nameMd5 === md5(rows.find((r) => r.id === p.id)!.name))).toBe(true);
  });

  it('keeps exactly the ticked lines, and only a confirmed plan becomes an apply file', () => {
    const ticked = review.split('\n').map((l) => (/Sassicaia|Anatolia/.test(l) ? l.replace('- [ ]', '- [x]') : l)).join('\n');
    const confirmed = confirmPlan(plan, ticked, 'Owner');
    expect(confirmed.proposals.map((p) => p.value).sort()).toEqual(['Tuscany, Italy', 'Türkiye']);
    expect(confirmed.confirmed).toMatchObject({ by: 'Owner', count: 2, of: 3 });
    const run = { id: id(99), scope: 'owner only', approvedBy: 'PM, owner' };
    expect(() => applySql(plan, run)).toThrow(/not confirmed/);
    const sql = applySql(confirmed, run);
    expect(sql).toContain('owner-confirmed, rules-only');
    expect(sql).not.toContain('Bordeaux');
    // A confirmed plan with a proposal slipped in afterwards is refused.
    expect(() => applySql({ ...confirmed, proposals: plan.proposals }, run)).toThrow(/not confirmed/);
  });

  it('refuses a review from another dry run, an edited line, a second confirmation or no name', () => {
    const foreign = `- [x] Something → c_region: Tuscany, Italy (x) <!-- list_item:${id(50)}:c_region -->`;
    expect(() => confirmPlan(plan, foreign, 'Owner')).toThrow(/not in this plan/);
    const edited = review.replace('- [ ]', '- [x]').replace(/<!-- [^>]+ -->/, '');
    expect(confirmPlan(plan, edited, 'Owner').proposals).toHaveLength(0);
    const once = confirmPlan(plan, review, 'Owner');
    expect(() => confirmPlan(once, review, 'Owner')).toThrow(/already confirmed/);
    expect(() => confirmPlan(plan, review, ' ')).toThrow(/--by/);
  });
});
