// Owner/admin access for the feedback report: key checks, sign-in, paginated
// retrieval. Imported by weekly-report.ts and by tests (with a mock client).
import type { FeedbackRow } from '../../src/lib/feedbackReport';

/**
 * The report must sign in as an admin with the app's publishable (anon) key.
 * Refuses anything that would grant more: modern secret keys (sb_secret_...)
 * and legacy JWT keys whose role claim is service_role. Never echoes the key.
 */
export function checkPublishableKey(key: string): void {
  const k = key.trim();
  if (!k) throw new Error('AFIYEAT_SUPABASE_PUBLISHABLE_KEY is empty.');
  if (/^sb_secret_/i.test(k)) throw new Error('That is a secret key. Use the publishable key - access comes from the admin sign-in.');
  const parts = k.split('.');
  if (parts.length === 3) {
    let role: unknown;
    try {
      const json = Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
      role = (JSON.parse(json) as { role?: unknown }).role;
    } catch {
      throw new Error('That key is not a valid publishable key.');
    }
    if (role === 'service_role') throw new Error('That is a service-role key. Use the publishable (anon) key - access comes from the admin sign-in.');
    if (role !== 'anon') throw new Error('That key is not the publishable (anon) key.');
  } else if (!/^sb_publishable_/i.test(k)) {
    throw new Error('That key is not a publishable key.');
  }
}

/** The bits of a Supabase client the report needs (lets tests pass a fake). */
export interface ReportClient {
  rpc: (fn: string, args: Record<string, unknown>) => {
    order: (col: string, opts?: { ascending?: boolean }) => ReportQuery;
  };
}
export interface ReportQuery {
  order: (col: string, opts?: { ascending?: boolean }) => ReportQuery;
  range: (from: number, to: number) => PromiseLike<{ data: FeedbackRow[] | null; error: { message: string } | null }>;
}

/**
 * Every row for the week, however many. PostgREST caps each response (1,000
 * rows by default, possibly less if the project is configured lower), so rows
 * are read page by page in a fixed order - created_at, then id - and the next
 * page starts after however many rows actually came back, until an empty page.
 * A fixed order means a row can't be skipped or read twice between pages.
 */
export async function fetchWeekRows(client: ReportClient, day: string, pageSize = 1000): Promise<FeedbackRow[]> {
  const rows: FeedbackRow[] = [];
  for (let from = 0; ; ) {
    const { data, error } = await client
      .rpc('feedback_for_week', { p_day: day })
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new Error(`Could not read feedback: ${error.message}`);
    const page = data ?? [];
    if (page.length === 0) break;
    rows.push(...page);
    from += page.length;
    if (from > 1_000_000) throw new Error('Unexpectedly many rows; stopping.');
  }
  const ids = new Set(rows.map((r) => r.id));
  if (ids.size !== rows.length) throw new Error('Feedback changed while it was being read; run the report again.');
  return rows;
}

interface AuthClient {
  auth: {
    signInWithPassword: (c: { email: string; password: string }) => PromiseLike<{ error: { message: string } | null }>;
    signOut: (o: { scope: 'local' | 'global' | 'others' }) => PromiseLike<unknown>;
  };
}
export type CreateClient = (url: string, key: string, options: Record<string, unknown>) => AuthClient & ReportClient;

/**
 * Signs in as the admin, reads the week, and signs out ONLY this reporting
 * session (scope 'local'; the default 'global' would also end the owner's
 * sessions on their phone and browser). The session lives in memory only.
 * The password is never logged or written anywhere.
 */
export async function readWeekAsAdmin(
  createClient: CreateClient,
  env: Record<string, string | undefined>,
  askPassword: () => Promise<string>,
  day: string,
): Promise<FeedbackRow[]> {
  const url = env.AFIYEAT_SUPABASE_URL;
  const key = env.AFIYEAT_SUPABASE_PUBLISHABLE_KEY;
  const email = env.AFIYEAT_ADMIN_EMAIL;
  if (!url || !key || !email) throw new Error('Set AFIYEAT_SUPABASE_URL, AFIYEAT_SUPABASE_PUBLISHABLE_KEY and AFIYEAT_ADMIN_EMAIL.');
  checkPublishableKey(key);
  const password = env.AFIYEAT_ADMIN_PASSWORD || (await askPassword());
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Sign-in failed: ${error.message}`);
  try {
    return await fetchWeekRows(client, day);
  } finally {
    await client.auth.signOut({ scope: 'local' });
  }
}
