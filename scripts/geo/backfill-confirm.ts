// CP26.1: keeps only the classifications the owner confirmed. Reads review.md (the owner ticks "- [x]" on the
// lines they confirm) and proposals.json from the same dry run, and writes proposals.confirmed.json with
// only those proposals, marked as confirmed. Only a confirmed plan can become an apply file
// (backfill-apply-sql.ts refuses anything else), so only owner-confirmed values can ever be backfilled - and
// so contribute to related Passport achievements. Changes nothing anywhere else; no network, no AI.
//
//   npx tsx scripts/geo/backfill-confirm.ts <review.md> <proposals.json> <proposals.confirmed.json> --by "<owner>"
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { ProposalFile } from './backfill-dry-run';

/** "kind:id:field" for each ticked line of review.md. A line edited beyond the tick is not trusted. */
export function tickedKeys(review: string): Set<string> {
  const keys = new Set<string>();
  for (const line of review.split('\n')) {
    const m = /^- \[[xX]\] .*<!-- ((?:list_item|restaurant):[0-9a-f-]{36}:c_[a-z_]+) -->\s*$/.exec(line);
    if (m) keys.add(m[1]);
  }
  return keys;
}

export function confirmPlan(plan: ProposalFile, review: string, by: string, now = new Date()): ProposalFile {
  if (!plan || plan.format !== 2 || !Array.isArray(plan.proposals)) throw new Error('not a CP26.1 proposals file (format 2)');
  if (plan.confirmed) throw new Error('this plan is already confirmed');
  if (!by.trim()) throw new Error('say who confirmed it (--by)');
  const ticked = tickedKeys(review);
  const known = new Set(plan.proposals.map((p) => `${p.kind}:${p.id}:${p.field}`));
  for (const k of ticked) if (!known.has(k)) throw new Error('review.md has a ticked line that is not in this plan - use the review.md from the same dry run');
  const proposals = plan.proposals.filter((p) => ticked.has(`${p.kind}:${p.id}:${p.field}`));
  return { ...plan, confirmed: { by: by.trim(), at: now.toISOString(), count: proposals.length, of: plan.proposals.length }, proposals };
}

const direct = !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (direct) {
  const [review, input, out, ...rest] = process.argv.slice(2);
  const by = rest.includes('--by') ? rest[rest.indexOf('--by') + 1] ?? '' : '';
  if (!review || !input || !out) throw new Error('usage: backfill-confirm.ts <review.md> <proposals.json> <out.json> --by <owner>');
  const plan = confirmPlan(JSON.parse(readFileSync(input, 'utf8')) as ProposalFile, readFileSync(review, 'utf8'), by);
  writeFileSync(out, JSON.stringify(plan, null, 1), { mode: 0o600 });
  console.log(`${plan.confirmed!.count} of ${plan.confirmed!.of} proposals confirmed. Nothing has been applied.`);
}
