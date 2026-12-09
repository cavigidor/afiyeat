// Shape Afiyeat weekly report - owner/admin only. Run on your own computer:
//
//   npx tsx scripts/feedback/weekly-report.ts --sample                  # synthetic data, no network
//   npx tsx scripts/feedback/weekly-report.ts [--week YYYY-MM-DD] [--out report.md]
//
// The live mode signs in as an admin account (a row in public.user_roles with role 'admin', granted in
// the database by the owner) using the app's public URL and publishable key, then calls the admin-only
// feedback_for_week function. It never uses a service-role key. Settings come from the environment:
//
//   AFIYEAT_SUPABASE_URL, AFIYEAT_SUPABASE_PUBLISHABLE_KEY   (the same public values the app ships with)
//   AFIYEAT_ADMIN_EMAIL                                      (the admin account)
//   AFIYEAT_ADMIN_PASSWORD                                   (optional; asked for without echo if unset)
//
// --week takes any day of the week wanted; the default is the last full Monday-Sunday week in
// America/Chicago. Nothing is written to the database.
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createClient } from '@supabase/supabase-js';
import { buildWeeklyReport, lastFullWeek, reportMarkdown, type FeedbackRow } from '../../src/lib/feedbackReport';
import { SAMPLE_ROWS, SAMPLE_WEEK_DAY } from './sample-week';

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

function askHidden(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    out._writeToOutput = (s: string) => { if (s.includes(prompt)) out.output.write(s); };
    rl.question(prompt, (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

async function live(day: string): Promise<FeedbackRow[]> {
  const url = process.env.AFIYEAT_SUPABASE_URL;
  const key = process.env.AFIYEAT_SUPABASE_PUBLISHABLE_KEY;
  const email = process.env.AFIYEAT_ADMIN_EMAIL;
  if (!url || !key || !email) throw new Error('Set AFIYEAT_SUPABASE_URL, AFIYEAT_SUPABASE_PUBLISHABLE_KEY and AFIYEAT_ADMIN_EMAIL.');
  if (/service_role|sb_secret_/.test(key)) throw new Error('That is a service-role/secret key. Use the publishable key - access comes from the admin sign-in.');
  const password = process.env.AFIYEAT_ADMIN_PASSWORD || await askHidden('Admin password: ');
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) throw new Error(`Sign-in failed: ${signInError.message}`);
  try {
    const { data, error } = await client.rpc('feedback_for_week' as never, { p_day: day } as never);
    if (error) throw new Error(`Could not read feedback: ${error.message}`);
    return (data ?? []) as FeedbackRow[];
  } finally {
    await client.auth.signOut();
  }
}

async function main() {
  const sample = args.includes('--sample');
  const day = flag('--week') ?? (sample ? SAMPLE_WEEK_DAY : lastFullWeek().start);
  const rows = sample ? SAMPLE_ROWS : await live(day);
  const md = reportMarkdown(buildWeeklyReport(rows, day));
  const out = flag('--out');
  if (out) writeFileSync(out, md);
  else process.stdout.write(md);
}

main().catch((e) => { console.error((e as Error).message); process.exit(1); });
