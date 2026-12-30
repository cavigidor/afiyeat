// CP26.1: the owner's own geographic backfill DRY RUN, from an authorized protected backup.
//
//   npx tsx scripts/geo/owner-dry-run.ts --db <local connection URL of the restored backup> \
//     --owner-file <file holding the owner's account id> --out <folder inside the protected backup folder>
//
// What it does, in order, and what it refuses:
//   1. Refuses any database that isn't on this machine (localhost, 127.0.0.1, ::1 or a local socket), and
//      any host name that looks like a hosted service. Production is never a target.
//   2. Refuses an output folder inside the repository, or one other accounts can read; writes with 0600.
//   3. Reads the owner's account id from a file (never from the command line or the chat) and never prints it.
//   4. Runs scripts/geo/export-owner-eligible.sql in a READ ONLY transaction with the owner's id: only that
//      account's items, only names and the geographic details - no other account's data leaves the database.
//   5. Runs the dry run (scripts/geo/backfill-dry-run.ts) on the export: rules only, no AI, no network.
//   6. Writes export.json, report.md/json (counts only), proposals.json and review.md (the owner's own item
//      names beside each proposal, for the owner to read) into the protected folder, and prints counts only.
// Nothing is written to any database; nothing is sent anywhere. Applying needs separate approval (BACKFILL.md).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, isAbsolute, dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dryRun, proposalFile, readExport, reviewMarkdown } from './backfill-dry-run';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '']);
const HOSTED = /supabase|lovable|amazonaws|azure|gcp|googleapis|neon\.tech|render\.com|heroku|pooler/i;

/** Only a database on this machine: a restored backup, never a hosted project. Returns the reason if refused. */
export function refuseTarget(url: string): string | null {
  let u: URL;
  // postgres://me@/db?host=/tmp is a local socket: no host before the path.
  try { u = new URL(url.replace(/^(postgres(?:ql)?:\/\/[^/@]*@)\//, '$1localhost/')); } catch { return 'not a connection URL'; }
  if (u.protocol !== 'postgres:' && u.protocol !== 'postgresql:') return 'not a postgres URL';
  if (HOSTED.test(url)) return 'looks like a hosted database';
  const socket = u.searchParams.get('host');
  if (socket && !socket.startsWith('/')) return 'host parameter must be a local socket path';
  if (!LOCAL_HOSTS.has(u.hostname)) return `host ${u.hostname} is not this machine`;
  return null;
}

/** The output must be outside the repository and private to this account. */
export function refuseOutDir(out: string, repoRoot: string): string | null {
  const abs = resolve(out);
  const rel = relative(resolve(repoRoot), abs);
  if (!rel || (!rel.startsWith('..') && !isAbsolute(rel))) return 'output folder is inside the repository';
  try {
    const mode = statSync(abs).mode & 0o077;
    if (mode) return 'output folder can be read by other accounts (chmod 700 it)';
  } catch { /* created below with 0700 */ }
  return null;
}

export function readOwnerId(file: string): string {
  const id = readFileSync(file, 'utf8').trim();
  if (!UUID.test(id)) throw new Error('owner file must hold one account id (a uuid)');
  return id;
}

export function runOwnerDryRun(opts: { db: string; ownerFile: string; out: string; repoRoot: string; psql?: string; now?: Date }) {
  const why = refuseTarget(opts.db) ?? refuseOutDir(opts.out, opts.repoRoot);
  if (why) throw new Error(`refused: ${why}`);
  const owner = readOwnerId(opts.ownerFile);
  const sqlFile = join(opts.repoRoot, 'scripts/geo/export-owner-eligible.sql');
  const raw = execFileSync(opts.psql ?? 'psql', [
    '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-v', `owner=${owner}`, '-v', `salt=${randomBytes(16).toString('hex')}`,
    '-f', sqlFile, opts.db,
  ], { encoding: 'utf8', env: { ...process.env, PGOPTIONS: '-c default_transaction_read_only=on', PGAPPNAME: 'afiyeat-geo-owner-dry-run' }, stdio: ['ignore', 'pipe', 'pipe'] });
  const json = raw.split('\n').map((l) => l.trim()).find((l) => l.startsWith('{'));
  if (!json) throw new Error('the export returned nothing');
  const { snapshotAt, rows } = readExport(json);
  const { report, proposals } = dryRun(rows);
  mkdirSync(opts.out, { recursive: true, mode: 0o700 });
  const write = (name: string, text: string) => writeFileSync(join(opts.out, name), text, { mode: 0o600 });
  write('export.json', json + '\n');
  write('report.json', JSON.stringify({ ...report, snapshotAt, scope: 'owner only' }, null, 1));
  write('proposals.json', JSON.stringify(proposalFile(snapshotAt, proposals, opts.now), null, 1));
  write('review.md', reviewMarkdown(rows, proposals));
  const t = report.totals;
  const summary = `Owner-only dry run (rules-only classification - no AI enrichment; nothing written to any database). Snapshot ${snapshotAt}. `
    + `${t.eligible} eligible: ${t.existing} already set, ${t.proposed} high-confidence proposals, ${t.ambiguous} ambiguous, ${t.unresolved} unresolved.`;
  write('report.md', `# Owner-only geographic dry run\n\n${summary}\n\nAmbiguous and unresolved items were left as they are: they were not sent to any AI service. Next: tick the classifications you confirm in review.md, then run scripts/geo/backfill-confirm.ts.\n\n| Preset | Eligible | Already set | Proposed | Ambiguous | Unresolved |\n|---|---|---|---|---|---|\n`
    + Object.entries(report.byPreset).map(([p, b]) => `| ${p} | ${b.eligible} | ${b.existing} | ${b.proposed} | ${b.ambiguous} | ${b.unresolved} |`).join('\n') + '\n');
  return { summary, report, proposals: proposals.length };
}

const direct = !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (direct) {
  const args = process.argv.slice(2);
  const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] ?? '' : ''; };
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  if (!opt('--db') || !opt('--owner-file') || !opt('--out')) {
    console.error('usage: owner-dry-run.ts --db <local URL> --owner-file <file> --out <protected folder>');
    process.exit(2);
  }
  try {
    console.log(runOwnerDryRun({ db: opt('--db'), ownerFile: opt('--owner-file'), out: opt('--out'), repoRoot, psql: process.env.PSQL }).summary);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
