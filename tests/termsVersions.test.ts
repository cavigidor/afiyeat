// @vitest-environment node
//
// Release blocker 1: the Terms/Privacy versions accepted at Apple/Google account setup must be the
// documents' own "Last updated" dates, in the app, on the pages and in the backend proposal alike.
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PRIVACY_VERSION, TERMS_VERSION } from '@/lib/socialAuth/config';
import { replayMigrations } from './fixtures/replayMigrations';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const proposal = (f: string) => read(`db/proposals/social_sign_in/${f}`);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const iso = (label: string) => {
  const m = label.match(/^(\w+) (\d{1,2}), (\d{4})$/);
  if (!m) throw new Error(`unexpected date ${label}`);
  return `${m[3]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
};
const updated = (page: string) => iso(read(`src/pages/${page}`).match(/updated="([^"]+)"/)![1]);

describe('document versions are in step', () => {
  it('the app sends the pages\' own "Last updated" dates', () => {
    expect(TERMS_VERSION).toBe(updated('Terms.tsx'));
    expect(PRIVACY_VERSION).toBe(updated('Privacy.tsx'));
  });

  it('the backend proposal requires exactly the same versions', () => {
    const sql = proposal('terms_privacy_versions_2026_12.sql');
    expect(sql).toContain(`c_terms_version   constant text := '${TERMS_VERSION}';`);
    expect(sql).toContain(`c_privacy_version constant text := '${PRIVACY_VERSION}';`);
  });

  it('the Privacy Policy describes Afiyeat as a general lifestyle app', () => {
    const privacy = read('src/pages/Privacy.tsx');
    expect(privacy).toMatch(/discovering new favorites, keeping track of the\s+places, books, movies, shows, travel/);
    expect(privacy).not.toMatch(/for saving the restaurants, recipes and places/);
  });
});

describe('terms_privacy_versions_2026_12.sql on the replayed schema (7a + 7c applied)', () => {
  let db: PGlite;
  const U = '79000000-0000-4000-8000-000000000001';
  const SID = '79000000-0000-4000-8000-0000000000a1';
  const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
  const setup = async (terms: string, privacy: string) => {
    const claims = JSON.stringify({ sub: U, role: 'authenticated', session_id: SID });
    await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${U}', false); SELECT set_config('request.jwt.claims', '${claims}', false);`);
    try {
      await q(`SELECT complete_account_setup('newname', '', $1, $2)`, [terms, privacy]);
      return null;
    } catch (e) {
      return (e as Error).message;
    } finally {
      await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false); SELECT set_config('request.jwt.claims', '', false);`);
    }
  };

  beforeAll(async () => {
    db = await replayMigrations();
    await db.exec(`CREATE TABLE IF NOT EXISTS auth.sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, created_at timestamptz DEFAULT now(), not_after timestamptz);`);
    await q(`INSERT INTO auth.users (id, email) VALUES ($1, 'v@example.test')`, [U]);
    await q(`INSERT INTO auth.sessions (id, user_id) VALUES ($1, $2)`, [SID, U]);
    await db.exec(proposal('social_sign_in_account_safety.sql'));
    await db.exec(proposal('session_liveness.sql'));
  }, 180_000);
  afterAll(async () => { await db?.close(); });

  it('before: only the old versions are accepted', async () => {
    expect(await setup(TERMS_VERSION, PRIVACY_VERSION)).toMatch(/terms_version_mismatch/);
  });

  it('applies once, refuses a second run, and then accepts exactly the new versions', async () => {
    await db.exec(proposal('terms_privacy_versions_2026_12.sql'));
    let second: string | null = null;
    try { await db.exec(proposal('terms_privacy_versions_2026_12.sql')); } catch (e) { second = (e as Error).message; }
    await db.exec('ROLLBACK'); // the refused run leaves its transaction open, as it would in the SQL editor
    expect(second).toMatch(/not the expected version/);
    expect(await setup('2026-10-07', '2026-10-07')).toMatch(/terms_version_mismatch/);
    expect(await setup(TERMS_VERSION, PRIVACY_VERSION)).toBeNull();
    expect(await q(`SELECT terms_version, privacy_version FROM terms_acceptances WHERE user_id = $1`, [U]))
      .toEqual([{ terms_version: TERMS_VERSION, privacy_version: PRIVACY_VERSION }]);
  });

  it('app users still cannot call the unchecked function directly', async () => {
    const rows = await q<{ ok: boolean }>(`SELECT has_function_privilege('authenticated', 'public.complete_account_setup_unchecked(text,text,text,text)', 'execute') AS ok`);
    expect(rows[0].ok).toBe(false);
  });

  it('the rollback restores the previous versions', async () => {
    await db.exec(proposal('terms_privacy_versions_2026_12_rollback.sql'));
    const rows = await q<{ src: string }>(`SELECT prosrc AS src FROM pg_proc WHERE oid = 'public.complete_account_setup_unchecked(text,text,text,text)'::regprocedure`);
    expect(rows[0].src).toContain(`'2026-10-07'`);
  });
});
