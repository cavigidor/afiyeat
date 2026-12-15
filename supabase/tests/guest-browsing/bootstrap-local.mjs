// Run only after verifying the new stack's ID, containers and two loopback listeners.
// Requires Node 24 (native TS support). No reset, linking or hosted operations.
import postgres from 'postgres';
import { migrationScripts } from '../../../tests/fixtures/replayMigrations.ts';
import { localStack } from './local-stack.mjs';

const { db } = localStack();
const sql = postgres(db, { max: 1, onnotice: () => undefined });
try {
  const [state] = await sql`select exists(select from auth.users) or exists(select from storage.objects)
    or exists(select from pg_tables where schemaname='public') as occupied`;
  if (state.occupied) throw new Error('Expected empty disposable database');
  const [fixtures, ...scripts] = migrationScripts();
  const neutralize = (s) => s.replace(/\bcron\./gi, 'qa_cron.').replace(/\bnet\./gi, 'qa_net.')
    .replaceAll('https://dmlkjpjubneqhbqoxlct.supabase.co', 'http://127.0.0.1:58121');
  // Only scheduling and outbound HTTP get inert substitutes. Auth, Storage, roles,
  // privileges, functions, PostgREST and all row policies belong to the real stack.
  const inert = fixtures.sql.split('\n').filter((line) => /^CREATE (TABLE|FUNCTION) (cron|net)\./.test(line));
  await sql.begin(async (tx) => {
    await tx.unsafe('CREATE SCHEMA qa_cron; CREATE SCHEMA qa_net; ' + neutralize(inert.join('\n'))).simple();
    for (const { name, sql: body } of scripts) {
      const text = neutralize(body);
      if (/https?:\/\/(?!127\.0\.0\.1:58121)|\b(?:net|cron)\./i.test(text)) throw Error('Review ' + name);
      try { await tx.unsafe(text).simple(); }
      catch (e) { throw Error(name + ': ' + e.message); }
    }
    // Only for this fixture: model authenticated reads inherited on older projects.
    // Modern CLI defaults omit these; RLS still controls every row.
    await tx`GRANT SELECT ON public.follows, public.profiles, public.restaurants TO authenticated;`;
    await tx`create table qa_net.disposable (project text primary key)`;
    await tx`insert into qa_net.disposable values (${process.env.QA_PROJECT})`;
  });
  console.log('Local migrations applied:', scripts.length);
} finally { await sql.end(); }
