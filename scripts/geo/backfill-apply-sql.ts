// CP26: turns an APPROVED proposals.json (from backfill-dry-run.ts) into one SQL file for review. Generating
// the file changes nothing; it is applied only by an operator, only after the PM and the owner approve the
// dry-run report and its account scope, and only once db/proposals/cp26_geo_backfill.sql is installed.
//
//   npx tsx scripts/geo/backfill-apply-sql.ts <proposals.json> <out.sql> --run <uuid> --scope "<approved scope>" \
//     --approved-by "<names>" [--max-age-days 7]
//
// CP26.1: refuses a plan the owner hasn't confirmed (backfill-confirm.ts), one not made by the rules alone,
// and a plan that is stale - made by another classifier version than the app's current rules,
// or from a snapshot older than --max-age-days (default 7) - so it is re-planned instead of applied blind.
// Each call carries the fingerprint of the name the item was classified from; the database skips any item
// renamed or edited since the snapshot ('stale'), and never fills a field someone has filled.
// The file records the run, then calls afiyeat_geo.apply_change once per proposal inside one transaction,
// and ends with a summary of outcomes. Re-running it is harmless: each item's field is processed once,
// ever, so a repeat returns 'already_processed'. To undo: SELECT * FROM afiyeat_geo.revert_run('<uuid>');
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { CLASSIFIER_VERSION } from '../../src/lib/geo/classify';
import type { Proposal, ProposalFile } from './backfill-dry-run';

export type { Proposal };
export interface RunInfo { id: string; scope: string; approvedBy: string; maxAgeDays?: number; now?: Date }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MD5 = /^[0-9a-f]{32}$/;
const KEYS = new Set(['c_cuisine', 'c_origin', 'c_region', 'c_country']);
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

export function applySql(plan: ProposalFile, run: RunInfo): string {
  if (!UUID.test(run.id)) throw new Error('run id must be a uuid');
  if (!run.scope.trim() || !run.approvedBy.trim()) throw new Error('approved scope and approver are required');
  if (!plan || plan.format !== 2 || !Array.isArray(plan.proposals)) throw new Error('not a CP26.1 proposals file (format 2)');
  if (plan.method !== 'rules-only') throw new Error('only a rules-only plan can be applied (AI suggestions need their own approval)');
  if (!plan.confirmed || plan.confirmed.count !== plan.proposals.length) {
    throw new Error('not confirmed: tick the classifications in review.md and run backfill-confirm.ts first');
  }
  if (plan.classifier !== CLASSIFIER_VERSION) {
    throw new Error(`stale plan: made by classifier ${plan.classifier}, the app now uses ${CLASSIFIER_VERSION} - run the dry run again`);
  }
  const snap = Date.parse(plan.snapshotAt);
  const now = (run.now ?? new Date()).getTime();
  if (Number.isNaN(snap) || snap > now) throw new Error('snapshot time missing or in the future');
  const maxAge = run.maxAgeDays ?? 7;
  if (now - snap > maxAge * 86_400_000) throw new Error(`stale plan: the snapshot is older than ${maxAge} days - export and dry-run again`);
  const seen = new Set<string>();
  const calls = plan.proposals.map((p) => {
    if (!UUID.test(p.id) || (p.kind !== 'list_item' && p.kind !== 'restaurant') || !KEYS.has(p.field) || !p.value.trim() || !MD5.test(p.nameMd5 ?? '')) {
      throw new Error(`malformed proposal for ${p.id}`);
    }
    const k = `${p.kind}:${p.id}:${p.field}`;
    if (seen.has(k)) throw new Error(`duplicate proposal for ${k}`);
    seen.add(k);
    return `SELECT afiyeat_geo.apply_change(${lit(run.id)}, ${lit(p.kind)}, ${lit(p.id)}, ${lit(p.field)}, ${lit(p.value)}, ${lit(p.nameMd5)});`;
  });
  return [
    `-- CP26 geographic backfill, run ${run.id}: ${plan.proposals.length} owner-confirmed, rules-only proposals (classifier ${plan.classifier}, snapshot ${plan.snapshotAt}; confirmed by ${plan.confirmed.by.replace(/\n/g, ' ')}).`,
    `-- Scope: ${run.scope.replace(/\n/g, ' ')}`,
    'BEGIN;',
    `INSERT INTO afiyeat_geo.backfill_runs (id, classifier, approved_scope, approved_by, snapshot_at) VALUES (${lit(run.id)}, ${lit(plan.classifier)}, ${lit(run.scope)}, ${lit(run.approvedBy)}, ${lit(plan.snapshotAt)}) ON CONFLICT (id) DO NOTHING;`,
    ...calls,
    'COMMIT;',
    `SELECT outcome, count(*) FROM afiyeat_geo.backfill_changes WHERE run_id = ${lit(run.id)} GROUP BY outcome ORDER BY outcome;`,
    '',
  ].join('\n');
}

const direct = !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (direct) {
  const [input, out, ...rest] = process.argv.slice(2);
  const opt = (name: string) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] ?? '' : ''; };
  if (!input || !out) throw new Error('usage: backfill-apply-sql.ts <proposals.json> <out.sql> --run <uuid> --scope <text> --approved-by <text> [--max-age-days N]');
  const sql = applySql(JSON.parse(readFileSync(input, 'utf8')) as ProposalFile, {
    id: opt('--run'), scope: opt('--scope'), approvedBy: opt('--approved-by'), maxAgeDays: opt('--max-age-days') ? Number(opt('--max-age-days')) : undefined,
  });
  writeFileSync(out, sql, { mode: 0o600 });
  console.log(`Wrote ${out}. Review it; nothing has been applied.`);
}
