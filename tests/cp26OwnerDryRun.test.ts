// @vitest-environment node
//
// CP26.1: the owner's own dry run from a protected backup (scripts/geo/owner-dry-run.ts). It refuses hosted
// databases and output folders inside the repository or readable by others, reads the owner id from a file,
// and - end to end on a REAL throwaway Postgres when CP26_PG_URL is set (supabase/tests/geo-backfill/run.sh) -
// exports only the owner's items in a read-only session, writes counts-only reports with private file modes,
// and prints neither names nor the account id.
import { mkdtempSync, readFileSync, statSync, writeFileSync, chmodSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readOwnerId, refuseOutDir, refuseTarget, runOwnerDryRun } from '../scripts/geo/owner-dry-run';

const repo = resolve(__dirname, '..');

describe('guards', () => {
  it('only a database on this machine', () => {
    expect(refuseTarget('postgres://postgres@127.0.0.1:5432/restore')).toBeNull();
    expect(refuseTarget('postgresql://me@localhost/afiyeat_backup')).toBeNull();
    expect(refuseTarget('postgres://me@/restore?host=/tmp')).toBeNull();
    expect(refuseTarget('postgres://postgres@db.dmlkjpjubneqhbqoxlct.supabase.co:5432/postgres')).toMatch(/hosted/);
    expect(refuseTarget('postgres://u@aws-0-us-east-1.pooler.supabase.com:6543/postgres')).toMatch(/hosted/);
    expect(refuseTarget('postgres://u@10.0.0.5/postgres')).toMatch(/not this machine/);
    expect(refuseTarget('postgres://u@localhost/x?host=evil.example.com')).toMatch(/socket/);
    expect(refuseTarget('mysql://localhost/x')).toMatch(/postgres URL/);
  });

  it('only a private folder outside the repository', () => {
    expect(refuseOutDir(join(repo, 'docs'), repo)).toMatch(/inside the repository/);
    const open = mkdtempSync(join(tmpdir(), 'geo-open-'));
    chmodSync(open, 0o755);
    expect(refuseOutDir(open, repo)).toMatch(/other accounts/);
    const closed = mkdtempSync(join(tmpdir(), 'geo-closed-'));
    chmodSync(closed, 0o700);
    expect(refuseOutDir(closed, repo)).toBeNull();
    expect(refuseOutDir(join(closed, 'new'), repo)).toBeNull();
  });

  it('the owner id comes from a file and must be one uuid', () => {
    const dir = mkdtempSync(join(tmpdir(), 'geo-owner-'));
    writeFileSync(join(dir, 'ok'), '7e000000-0000-4000-8000-0000000000f1\n');
    writeFileSync(join(dir, 'bad'), 'owner@example.test');
    expect(readOwnerId(join(dir, 'ok'))).toBe('7e000000-0000-4000-8000-0000000000f1');
    expect(() => readOwnerId(join(dir, 'bad'))).toThrow(/uuid/);
  });

  it('refuses before touching anything', () => {
    expect(() => runOwnerDryRun({ db: 'postgres://u@db.x.supabase.co/postgres', ownerFile: '/nonexistent', out: '/tmp/x', repoRoot: repo })).toThrow(/refused: looks like a hosted/);
  });
});

const URL_ = process.env.CP26_PG_URL;
describe.skipIf(!URL_)('end to end on a throwaway Postgres (after tests/cp26GeoBackfill.pg.test.ts seeded it)', () => {
  it('exports only the owner’s items, read-only, and writes private files with counts only', async () => {
    const { default: postgres } = await import('postgres');
    const sql = postgres(URL_!, { max: 1, onnotice: () => undefined });
    const OTHER = '7e000000-0000-4000-8000-0000000000f2';
    await sql`INSERT INTO auth.users (id, email) VALUES (${OTHER}, 'other@example.test') ON CONFLICT DO NOTHING`;
    await sql`INSERT INTO public.custom_lists (id, user_id, name, icon) VALUES ('7e000000-0000-4000-8000-000000000013', ${OTHER}, 'Their wines', '🍷') ON CONFLICT DO NOTHING`;
    await sql.unsafe(`INSERT INTO public.custom_list_owner_settings (list_id, user_id, fields) VALUES ('7e000000-0000-4000-8000-000000000013', '${OTHER}', '[{"key":"c_region","label":"Region","type":"text"}]') ON CONFLICT DO NOTHING`);
    await sql`INSERT INTO public.custom_list_items (id, list_id, user_id, name) VALUES ('7e000000-0000-4000-8000-000000000030', '7e000000-0000-4000-8000-000000000013', ${OTHER}, 'Their Sassicaia') ON CONFLICT DO NOTHING`;
    const before = await sql`SELECT count(*)::int n FROM public.custom_list_item_owner_values`;

    const protectedDir = mkdtempSync(join(tmpdir(), 'geo-protected-'));
    chmodSync(protectedDir, 0o700);
    const ownerFile = join(protectedDir, 'owner-id');
    writeFileSync(ownerFile, '7e000000-0000-4000-8000-0000000000f1', { mode: 0o600 });
    const out = join(protectedDir, 'dry-run');
    const r = runOwnerDryRun({ db: URL_!, ownerFile, out, repoRoot: repo, psql: process.env.PSQL ?? 'psql' });

    expect(r.summary).toMatch(/Owner-only dry run .* \d+ eligible/);
    expect(r.summary).not.toMatch(/7e000000|Wine \d+|Sassicaia/);
    expect(readdirSync(out).sort()).toEqual(['export.json', 'proposals.json', 'report.json', 'report.md', 'review.md']);
    for (const f of readdirSync(out)) expect(statSync(join(out, f)).mode & 0o077, f).toBe(0);
    const exported = JSON.parse(readFileSync(join(out, 'export.json'), 'utf8'));
    expect(exported.rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(exported)).not.toMatch(/Their Sassicaia|other@example|0000000000f2/);
    expect(readFileSync(join(out, 'report.md'), 'utf8')).not.toMatch(/Wine \d+/);
    const plan = JSON.parse(readFileSync(join(out, 'proposals.json'), 'utf8'));
    expect(plan).toMatchObject({ format: 2, classifier: expect.any(String), snapshotAt: expect.any(String) });
    // Nothing was written to the database.
    expect((await sql`SELECT count(*)::int n FROM public.custom_list_item_owner_values`)[0].n).toBe(before[0].n);
    await sql.end();
  });
});
