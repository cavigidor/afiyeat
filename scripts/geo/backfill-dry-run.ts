// CP26: geographic backfill DRY RUN. Reads an export of eligible items, classifies each with the app's
// own rules (src/lib/geo/classify.ts, the same code as autofill) and writes a report. It changes nothing,
// calls no AI service and contacts no server.
//
//   npx tsx scripts/geo/backfill-dry-run.ts <export.json> <out-dir> [--label <name>] [--review]
//
// export.json: { snapshot_at, rows: [{ kind: 'list_item' | 'restaurant', id, account, preset, name, values }] }
// - produced by scripts/geo/export-eligible.sql (read-only). `account` is already a salted hash. Only names
// and the permitted details are needed: never notes, ratings, photos, addresses or coordinates.
//
// Writes report.json and report.md (counts only, no names), and proposals.json for review: item ids, field,
// place label, a fingerprint of the name it was classified from, the classifier version and the snapshot
// time - what an approved run would apply through afiyeat_geo.apply_change, which skips anything renamed or
// edited since. --review also writes review.md with names (for the owner's own items, kept locally).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import admin1 from '../../src/components/globe/assets/admin1.json';
import { buildCatalog, type Admin1Data } from '../../src/lib/geo/catalog';
import { CLASSIFIER_VERSION, GEO_KEY_BY_PRESET, resolvePlace, suggestDetail, GEO_FIELD_BY_KEY } from '../../src/lib/geo/classify';

export interface Row { kind: 'list_item' | 'restaurant'; id: string; account: string; preset: string; name: string; values: Record<string, unknown> }

/** Rough token sizes for one AI request (CP26.1 system prompt with examples ~1,900 characters, + item) and its answer (place, evidence, alternatives), and list prices (USD / 1M tokens). */
const AI = { inputTokens: 620, outputTokens: 60, models: [
  { model: 'google/gemini-2.5-flash', input: 0.30, output: 2.50 },
  { model: 'google/gemini-2.5-flash-lite', input: 0.10, output: 0.40 },
] };

export interface Proposal { kind: Row['kind']; id: string; field: string; value: string; reason: string; nameMd5: string }
export interface ProposalFile {
  format: 2;
  classifier: string;
  snapshotAt: string;
  generatedAt: string;
  /** How the places were classified: always the app's rules. No AI enrichment is part of a dry run. */
  method?: 'rules-only';
  /** Set by backfill-confirm.ts: only the owner-confirmed proposals remain. Required to generate an apply file. */
  confirmed?: { by: string; at: string; count: number; of: number };
  proposals: Proposal[];
}

/** md5 of the name exactly as Postgres's md5(text) computes it (UTF-8). */
export const md5 = (s: string) => createHash('md5').update(s, 'utf8').digest('hex');

export function dryRun(rows: Row[]) {
  const cat = buildCatalog(admin1 as unknown as Admin1Data);
  const byPreset: Record<string, { eligible: number; existing: number; existingMapped: number; proposed: number; ambiguous: number; unresolved: number }> = {};
  const proposals: Proposal[] = [];
  const accounts = { eligible: new Set<string>(), proposed: new Set<string>() };
  for (const r of rows) {
    const key = GEO_KEY_BY_PRESET[r.preset];
    if (!key) continue;
    const b = (byPreset[r.preset] ??= { eligible: 0, existing: 0, existingMapped: 0, proposed: 0, ambiguous: 0, unresolved: 0 });
    b.eligible += 1;
    accounts.eligible.add(r.account);
    const d = suggestDetail(cat, { preset: r.preset, name: r.name, values: r.values ?? {} });
    if (d.hasValue) {
      b.existing += 1;
      if (resolvePlace(cat, r.values[key], GEO_FIELD_BY_KEY[key])) b.existingMapped += 1;
      continue; // a value is never replaced
    }
    if (d.place) {
      b.proposed += 1;
      accounts.proposed.add(r.account);
      proposals.push({ kind: r.kind, id: r.id, field: key, value: d.place.label, reason: d.reason, nameMd5: md5(r.name) });
    } else if (d.found.length) b.ambiguous += 1;
    else b.unresolved += 1;
  }
  const totals = Object.values(byPreset).reduce((t, b) => {
    for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += b[k];
    return t;
  }, { eligible: 0, existing: 0, existingMapped: 0, proposed: 0, ambiguous: 0, unresolved: 0 });
  const aiItems = totals.ambiguous + totals.unresolved;
  const ai = AI.models.map((m) => ({
    model: m.model, requests: aiItems,
    inputTokens: aiItems * AI.inputTokens, outputTokens: aiItems * AI.outputTokens,
    usd: Math.round(((aiItems * AI.inputTokens * m.input) / 1e6 + (aiItems * AI.outputTokens * m.output) / 1e6) * 10000) / 10000,
  }));
  return {
    report: { totals, byPreset, accounts: { eligible: accounts.eligible.size, withProposals: accounts.proposed.size }, ai, classifier: CLASSIFIER_VERSION },
    proposals,
  };
}

function markdown(label: string, r: ReturnType<typeof dryRun>['report']) {
  const rows = Object.entries(r.byPreset).map(([p, b]) => `| ${p} | ${b.eligible} | ${b.existing} (${b.existingMapped} mapped) | ${b.proposed} | ${b.ambiguous} | ${b.unresolved} |`);
  const t = r.totals;
  return [
    `# Geographic backfill dry run: ${label}`,
    '',
    'Counts only. Rules-only classification: no AI enrichment was performed, nothing was changed, and no names are in this report.',
    '',
    '| Preset | Eligible | Already set | High-confidence proposals | Ambiguous | Unresolved |',
    '|---|---|---|---|---|---|',
    ...rows,
    `| **Total** | **${t.eligible}** | **${t.existing} (${t.existingMapped} mapped)** | **${t.proposed}** | **${t.ambiguous}** | **${t.unresolved}** |`,
    '',
    `Accounts: ${r.accounts.eligible} with eligible items; ${r.accounts.withProposals} would receive proposals.`,
    '',
    'Hypothetical - NOT performed: estimated AI usage if the ambiguous and unresolved items were ever sent for AI suggestions (needs separate approval; list prices):',
    '',
    ...r.ai.map((a) => `- ${a.model}: ${a.requests} requests, ~${a.inputTokens.toLocaleString('en-US')} input + ${a.outputTokens.toLocaleString('en-US')} output tokens ≈ $${a.usd.toFixed(4)}`),
    '',
    `Classifier: ${r.classifier}.`,
  ].join('\n');
}

/** The export: { snapshot_at, rows }. The snapshot is when the data was captured (see export-eligible.sql). */
export function readExport(text: string): { snapshotAt: string; rows: Row[] } {
  const data = JSON.parse(text) as { snapshot_at?: unknown; rows?: unknown };
  if (!data || Array.isArray(data) || typeof data.snapshot_at !== 'string' || !Array.isArray(data.rows)) {
    throw new Error('export must be { snapshot_at, rows } from scripts/geo/export-eligible.sql');
  }
  if (Number.isNaN(Date.parse(data.snapshot_at))) throw new Error('snapshot_at is not a time');
  return { snapshotAt: new Date(data.snapshot_at).toISOString(), rows: data.rows as Row[] };
}

export function proposalFile(snapshotAt: string, proposals: Proposal[], now = new Date()): ProposalFile {
  return { format: 2, classifier: CLASSIFIER_VERSION, snapshotAt, generatedAt: now.toISOString(), method: 'rules-only', proposals };
}

/**
 * For the owner's own review only: each proposal with the name it came from, as a checklist. Nothing is
 * confirmed until the owner ticks it (- [x]); scripts/geo/backfill-confirm.ts keeps only ticked lines.
 * Never part of the report.
 */
export function reviewMarkdown(rows: Row[], proposals: Proposal[]): string {
  const name = new Map(rows.map((r) => [r.id, r.name]));
  const cell = (t: string) => t.replace(/[|\n\r]/g, '/');
  return [
    '# Proposed places - owner review (private: keep in the protected folder)',
    '',
    'Rules-only classification of your own items. No AI was used and nothing has been written anywhere.',
    'Tick (- [x]) only the classifications you confirm are right. Unticked lines are dropped.',
    'Confirmed values may count toward related Passport achievements once a backfill is approved and applied.',
    '',
    ...proposals.map((p) => `- [ ] ${cell(name.get(p.id) ?? '?')} → ${p.field}: ${cell(p.value)} (${cell(p.reason)}) <!-- ${p.kind}:${p.id}:${p.field} -->`),
    '',
  ].join('\n');
}

const direct = !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
const [input, outDir, ...rest] = process.argv.slice(2);
if (direct && input && outDir) {
  const label = rest.includes('--label') ? rest[rest.indexOf('--label') + 1] : input;
  const { snapshotAt, rows } = readExport(readFileSync(input, 'utf8'));
  const { report, proposals } = dryRun(rows);
  mkdirSync(outDir, { recursive: true, mode: 0o700 });
  writeFileSync(join(outDir, 'report.json'), JSON.stringify({ ...report, snapshotAt }, null, 1), { mode: 0o600 });
  writeFileSync(join(outDir, 'report.md'), markdown(label, report) + `\nSnapshot: ${snapshotAt}.\n`, { mode: 0o600 });
  writeFileSync(join(outDir, 'proposals.json'), JSON.stringify(proposalFile(snapshotAt, proposals), null, 1), { mode: 0o600 });
  if (rest.includes('--review')) writeFileSync(join(outDir, 'review.md'), reviewMarkdown(rows, proposals), { mode: 0o600 });
  console.log(markdown(label, report));
}
