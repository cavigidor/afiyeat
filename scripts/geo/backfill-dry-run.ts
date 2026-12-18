// CP26: geographic backfill DRY RUN. Reads an export of eligible items, classifies each with the app's
// own rules (src/lib/geo/classify.ts, the same code as autofill) and writes a report. It changes nothing,
// calls no AI service and contacts no server.
//
//   npx tsx scripts/geo/backfill-dry-run.ts <export.json> <out-dir> [--label <name>]
//
// export.json: [{ kind: 'list_item' | 'restaurant', id, account, preset, name, values }] - produced by the
// read-only query in docs/release/cp26/BACKFILL.md. `account` should already be a hash. Only names and the
// permitted details are needed: never notes, ratings, photos, addresses or coordinates.
//
// Writes report.json and report.md (counts only, no names), and proposals.json (item ids, field, place
// label) for review. proposals.json is what an approved run would apply through afiyeat_geo.apply_change.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import admin1 from '../../src/components/globe/assets/admin1.json';
import { buildCatalog, type Admin1Data } from '../../src/lib/geo/catalog';
import { GEO_KEY_BY_PRESET, resolvePlace, suggestDetail, GEO_FIELD_BY_KEY } from '../../src/lib/geo/classify';

interface Row { kind: 'list_item' | 'restaurant'; id: string; account: string; preset: string; name: string; values: Record<string, unknown> }

/** Rough token sizes for one AI request (system prompt + item) and its answer, and list prices (USD / 1M tokens). */
const AI = { inputTokens: 420, outputTokens: 40, models: [
  { model: 'google/gemini-2.5-flash', input: 0.30, output: 2.50 },
  { model: 'google/gemini-2.5-flash-lite', input: 0.10, output: 0.40 },
] };

export function dryRun(rows: Row[]) {
  const cat = buildCatalog(admin1 as unknown as Admin1Data);
  const byPreset: Record<string, { eligible: number; existing: number; existingMapped: number; proposed: number; ambiguous: number; unresolved: number }> = {};
  const proposals: { kind: Row['kind']; id: string; field: string; value: string; reason: string }[] = [];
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
      proposals.push({ kind: r.kind, id: r.id, field: key, value: d.place.label, reason: d.reason });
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
    report: { totals, byPreset, accounts: { eligible: accounts.eligible.size, withProposals: accounts.proposed.size }, ai, classifier: 'cp26-rules-1' },
    proposals,
  };
}

function markdown(label: string, r: ReturnType<typeof dryRun>['report']) {
  const rows = Object.entries(r.byPreset).map(([p, b]) => `| ${p} | ${b.eligible} | ${b.existing} (${b.existingMapped} mapped) | ${b.proposed} | ${b.ambiguous} | ${b.unresolved} |`);
  const t = r.totals;
  return [
    `# Geographic backfill dry run: ${label}`,
    '',
    'Counts only. Nothing was changed, no AI was called, and no names are in this report.',
    '',
    '| Preset | Eligible | Already set | High-confidence proposals | Ambiguous | Unresolved |',
    '|---|---|---|---|---|---|',
    ...rows,
    `| **Total** | **${t.eligible}** | **${t.existing} (${t.existingMapped} mapped)** | **${t.proposed}** | **${t.ambiguous}** | **${t.unresolved}** |`,
    '',
    `Accounts: ${r.accounts.eligible} with eligible items; ${r.accounts.withProposals} would receive proposals.`,
    '',
    'Estimated AI usage if the ambiguous and unresolved items were later sent for AI suggestions (list prices):',
    '',
    ...r.ai.map((a) => `- ${a.model}: ${a.requests} requests, ~${a.inputTokens.toLocaleString('en-US')} input + ${a.outputTokens.toLocaleString('en-US')} output tokens ≈ $${a.usd.toFixed(4)}`),
    '',
    `Classifier: ${r.classifier}.`,
  ].join('\n');
}

const direct = !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
const [input, outDir, ...rest] = process.argv.slice(2);
if (direct && input && outDir) {
  const label = rest[0] === '--label' ? rest[1] : input;
  const rows = JSON.parse(readFileSync(input, 'utf8')) as Row[];
  const { report, proposals } = dryRun(rows);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 1));
  writeFileSync(join(outDir, 'report.md'), markdown(label, report) + '\n');
  writeFileSync(join(outDir, 'proposals.json'), JSON.stringify(proposals, null, 1));
  console.log(markdown(label, report));
}
