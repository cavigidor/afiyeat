/**
 * CP26 backfill dry run (scripts/geo/backfill-dry-run.ts) on invented items: counts by preset, existing
 * values left alone, ambiguous and unresolved items kept apart, an AI cost estimate, and a report that
 * carries counts only - no names.
 */
import { describe, expect, it } from 'vitest';
import rows from './fixtures/geoBackfillSynthetic.json';
import { dryRun } from '../scripts/geo/backfill-dry-run';

const out = dryRun(rows as never);

describe('backfill dry run', () => {
  it('counts every eligible item once, in exactly one bucket', () => {
    const t = out.report.totals;
    expect(t.eligible).toBe(42); // the movie isn't eligible
    expect(t.existing + t.proposed + t.ambiguous + t.unresolved).toBe(t.eligible);
    expect(out.proposals).toHaveLength(t.proposed);
  });

  it('never proposes over a value, from a roaster or grape, or for a mixed or unknown item', () => {
    const name = (id: string) => (rows as { id: string; name: string }[]).find((r) => r.id === id)!.name;
    const proposed = new Set(out.proposals.map((p) => name(p.id)));
    for (const n of ['Trattoria Nonna', 'Morning Roast', 'Cabernet Sauvignon', 'Pinot Noir', 'Ethiopia & Kenya', 'Italian & Japanese Bistro', 'Paris Baguette', 'Decaf Swiss Water', 'Etna Rosso', 'Lisbon']) {
      expect(proposed.has(n), n).toBe(false);
    }
    expect(out.proposals.find((p) => name(p.id) === 'Sassicaia 2019')!.value).toBe('Tuscany, Italy');
  });

  it('estimates AI usage for what the rules left open, and keeps names out of the report', () => {
    const open = out.report.totals.ambiguous + out.report.totals.unresolved;
    expect(out.report.ai.every((a) => a.requests === open)).toBe(true);
    expect(out.report.ai[0].usd).toBeGreaterThan(0);
    const text = JSON.stringify(out.report);
    for (const r of rows as { name: string }[]) expect(text.includes(r.name), r.name).toBe(false);
  });
});
