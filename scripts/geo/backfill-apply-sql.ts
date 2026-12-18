// CP26: turns an APPROVED proposals.json (from backfill-dry-run.ts) into one SQL file for review. Generating
// the file changes nothing; it is applied only by an operator, only after the PM and the owner approve the
// dry-run report and its account scope, and only once db/proposals/cp26_geo_backfill.sql is installed.
//
//   npx tsx scripts/geo/backfill-apply-sql.ts <proposals.json> <out.sql> --run <uuid> --scope "<approved scope>" --approved-by "<names>"
//
// The file records the run, then calls afiyeat_geo.apply_change once per proposal inside one transaction,
// and ends with a summary of outcomes. Re-running it is harmless: each item's field is processed once,
// ever, so a repeat returns 'already_processed'. To undo: SELECT * FROM afiyeat_geo.revert_run('<uuid>');
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export interface Proposal { kind: 'list_item' | 'restaurant'; id: string; field: string; value: string }
export interface RunInfo { id: string; scope: string; approvedBy: string; classifier?: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEYS = new Set(['c_cuisine', 'c_origin', 'c_region', 'c_country']);
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

export function applySql(proposals: Proposal[], run: RunInfo): string {
  if (!UUID.test(run.id)) throw new Error('run id must be a uuid');
  if (!run.scope.trim() || !run.approvedBy.trim()) throw new Error('approved scope and approver are required');
  const seen = new Set<string>();
  const calls = proposals.map((p) => {
    if (!UUID.test(p.id) || (p.kind !== 'list_item' && p.kind !== 'restaurant') || !KEYS.has(p.field) || !p.value.trim()) {
      throw new Error(`malformed proposal for ${p.id}`);
    }
    const k = `${p.kind}:${p.id}:${p.field}`;
    if (seen.has(k)) throw new Error(`duplicate proposal for ${k}`);
    seen.add(k);
    return `SELECT afiyeat_geo.apply_change(${lit(run.id)}, ${lit(p.kind)}, ${lit(p.id)}, ${lit(p.field)}, ${lit(p.value)});`;
  });
  return [
    `-- CP26 geographic backfill, run ${run.id}: ${proposals.length} approved proposals.`,
    `-- Scope: ${run.scope.replace(/\n/g, ' ')}`,
    'BEGIN;',
    `INSERT INTO afiyeat_geo.backfill_runs (id, classifier, approved_scope, approved_by) VALUES (${lit(run.id)}, ${lit(run.classifier ?? 'cp26-rules-1')}, ${lit(run.scope)}, ${lit(run.approvedBy)}) ON CONFLICT (id) DO NOTHING;`,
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
  if (!input || !out) throw new Error('usage: backfill-apply-sql.ts <proposals.json> <out.sql> --run <uuid> --scope <text> --approved-by <text>');
  const sql = applySql(JSON.parse(readFileSync(input, 'utf8')) as Proposal[], { id: opt('--run'), scope: opt('--scope'), approvedBy: opt('--approved-by') });
  writeFileSync(out, sql);
  console.log(`Wrote ${out}. Review it; nothing has been applied.`);
}
