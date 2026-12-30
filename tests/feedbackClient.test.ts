import { describe, expect, it, vi } from 'vitest';
import { checkPublishableKey, fetchWeekRows, readWeekAsAdmin, type CreateClient, type ReportClient } from '../scripts/feedback/client';
import { buildExportDraft, finaliseExport, reviewFlags, reviewMarkdown, EXPORT_NOTICE } from '@/lib/feedbackExport';
import type { FeedbackRow } from '@/lib/feedbackReport';
import { SAMPLE_ROWS, SAMPLE_WEEK_DAY } from '../scripts/feedback/sample-week';

const jwt = (payload: object) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`;

/** Rows the fake server holds, and a PostgREST-like rpc with a response cap. */
function fakeServer(total: number, cap: number) {
  // Many rows share a timestamp, so only the id tie-break makes the order deterministic.
  const rows: FeedbackRow[] = Array.from({ length: total }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String((i * 7919) % 1_000_000).padStart(12, '0')}`,
    submitter_key: `k${i % 37}`,
    category: 'feature',
    message: `idea ${i}`,
    app_version: '1.0.0',
    platform: 'ios',
    created_at: new Date(Date.UTC(2026, 10, 30, 12, Math.floor(i / 50))).toISOString(),
  }));
  const calls: { from: number; to: number; order: string[] }[] = [];
  const client: ReportClient = {
    rpc: () => {
      const order: string[] = [];
      const q = {
        order: (col: string) => { order.push(col); return q; },
        range: async (from: number, to: number) => {
          calls.push({ from, to, order: [...order] });
          const sorted = [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
          return { data: sorted.slice(from, Math.min(to + 1, from + cap)), error: null };
        },
      };
      return q;
    },
  };
  return { rows, client, calls };
}

describe('weekly report pagination (CP7 fix A)', () => {
  it('reads every row past the 1,000-row response limit, in a fixed order, once each', async () => {
    const s = fakeServer(2345, 1000);
    const got = await fetchWeekRows(s.client, '2026-12-02');
    expect(got).toHaveLength(2345);
    expect(new Set(got.map((r) => r.id)).size).toBe(2345);
    expect(s.calls.map((c) => c.from)).toEqual([0, 1000, 2000, 2345]);
    expect(s.calls.every((c) => c.order.join(',') === 'created_at,id')).toBe(true);
  });

  it('copes with a server cap lower than the page size', async () => {
    const s = fakeServer(1201, 400);
    const got = await fetchWeekRows(s.client, '2026-12-02', 1000);
    expect(got).toHaveLength(1201);
    expect(s.calls.map((c) => c.from)).toEqual([0, 400, 800, 1200, 1201]);
  });

  it('exactly 1,000 rows and zero rows', async () => {
    expect(await fetchWeekRows(fakeServer(1000, 1000).client, 'd')).toHaveLength(1000);
    expect(await fetchWeekRows(fakeServer(0, 1000).client, 'd')).toHaveLength(0);
  });

  it('stops with an error rather than a partial report', async () => {
    const client: ReportClient = { rpc: () => { const q = { order: () => q, range: async () => ({ data: null, error: { message: 'boom' } }) }; return q; } };
    await expect(fetchWeekRows(client, 'd')).rejects.toThrow('Could not read feedback: boom');
  });

  it('the full report over 1,000+ submissions counts everyone', async () => {
    const { buildWeeklyReport } = await import('@/lib/feedbackReport');
    const s = fakeServer(1500, 1000);
    const rep = buildWeeklyReport(await fetchWeekRows(s.client, '2026-12-02'), '2026-12-02');
    expect(rep.totals.submissions).toBe(1500);
    expect(rep.totals.people).toBe(37);
  });
});

describe('admin report authentication (CP7 fix C)', () => {
  it('refuses secret and service-role keys, accepts publishable ones', () => {
    expect(() => checkPublishableKey('sb_secret_abc123')).toThrow(/secret key/);
    expect(() => checkPublishableKey(jwt({ role: 'service_role', iss: 'supabase' }))).toThrow(/service-role/);
    expect(() => checkPublishableKey(jwt({ role: 'authenticated' }))).toThrow(/not the publishable/);
    expect(() => checkPublishableKey('not-a-key')).toThrow(/not a publishable/);
    expect(() => checkPublishableKey('a.b.c')).toThrow(/not a valid/);
    expect(() => checkPublishableKey(jwt({ role: 'anon', iss: 'supabase' }))).not.toThrow();
    expect(() => checkPublishableKey('sb_publishable_abc123')).not.toThrow();
  });

  it('never echoes the key in an error', () => {
    const key = jwt({ role: 'service_role' });
    try { checkPublishableKey(key); } catch (e) { expect(String(e)).not.toContain(key); }
  });

  function fakeCreate() {
    const signOut = vi.fn(async () => ({}));
    const s = fakeServer(3, 1000);
    const created: { options?: Record<string, unknown> } = {};
    const create: CreateClient = (_u, _k, options) => {
      created.options = options;
      return { ...s.client, auth: { signInWithPassword: async () => ({ error: null }), signOut } };
    };
    return { create, signOut, created };
  }
  const env = { AFIYEAT_SUPABASE_URL: 'https://x.supabase.co', AFIYEAT_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x', AFIYEAT_ADMIN_EMAIL: 'owner@example.test', AFIYEAT_ADMIN_PASSWORD: 'pw' };

  it('signs out only its own session, keeps it in memory, and signs out even when reading fails', async () => {
    const f = fakeCreate();
    expect(await readWeekAsAdmin(f.create, env, async () => 'unused', '2026-12-02')).toHaveLength(3);
    expect(f.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(f.created.options).toMatchObject({ auth: { persistSession: false, autoRefreshToken: false } });

    const signOut = vi.fn(async () => ({}));
    const failing: CreateClient = () => ({
      rpc: () => { const q = { order: () => q, range: async () => ({ data: null, error: { message: 'denied' } }) }; return q; },
      auth: { signInWithPassword: async () => ({ error: null }), signOut },
    });
    await expect(readWeekAsAdmin(failing, env, async () => 'x', 'd')).rejects.toThrow('denied');
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('refuses a service-role key before asking for a password or signing in', async () => {
    const f = fakeCreate();
    const ask = vi.fn(async () => 'pw');
    await expect(readWeekAsAdmin(f.create, { ...env, AFIYEAT_SUPABASE_PUBLISHABLE_KEY: jwt({ role: 'service_role' }), AFIYEAT_ADMIN_PASSWORD: '' }, ask, 'd')).rejects.toThrow(/service-role/);
    expect(ask).not.toHaveBeenCalled();
    expect(f.created.options).toBeUndefined();
  });
});

describe('privacy-safe export (CP7 fix B)', () => {
  const draft = buildExportDraft(SAMPLE_ROWS, SAMPLE_WEEK_DAY);

  it('keeps distinct-requester counting with per-export pseudonyms, never account ids or keys', () => {
    expect(new Set(draft.items.map((i) => i.requester)).size).toBe(18);
    expect(draft.items.every((i) => /^P\d+$/.test(i.requester))).toBe(true);
    const json = JSON.stringify(draft);
    for (const r of SAMPLE_ROWS) expect(json).not.toContain(`"${r.submitter_key}"`);
    expect(json).not.toMatch(/submitter|user_id|app_version|created_at|"id"/);
    // The same person keeps one label within the export.
    const p1 = draft.items.filter((i) => i.requester === draft.items[0].requester).length;
    expect(p1).toBeGreaterThan(1);
  });

  it('removes common identifiers and flags the rest for review', () => {
    const text = JSON.stringify(draft.items.map((i) => i.text));
    expect(text).not.toMatch(/example\.com|312-555|goo\.gl/);
    expect(draft.items.filter((i) => i.flags.length).map((i) => i.ref)).toEqual(['F006', 'F009', 'F014']);
    expect(reviewFlags('My name is Dana and I live at 12 Oak Street')).toEqual(expect.arrayContaining([
      expect.objectContaining({ reason: 'names someone' }), expect.objectContaining({ reason: 'street address' }),
    ]));
    expect(reviewFlags('Ask Maria Lopez about it').map((f) => f.reason)).toContain('looks like a full name');
    expect(reviewFlags('Add a Board Games preset please')).toEqual([]);
    expect(reviewFlags('I have a nut allergy')[0].reason).toMatch(/sensitive/);
    expect(reviewMarkdown(draft)).toContain('3 flagged for review');
  });

  it('will not produce the final file until every flagged item is reviewed', () => {
    expect(() => finaliseExport(draft)).toThrow(/F006, F009, F014 have no decision/);
    const reviewed = structuredClone(draft);
    for (const i of reviewed.items) if (i.flags.length) i.decision = i.ref === 'F014' ? 'drop' : 'keep';
    reviewed.items.find((i) => i.ref === 'F009')!.text = 'Let me share a list with my partner so we both can edit it';
    const final = finaliseExport(reviewed);
    expect(final.counts).toEqual({ items: 21, requesters: 17, dropped_in_review: 1 });
    expect(final.notice).toBe(EXPORT_NOTICE);
    expect(final.notice).toMatch(/not guaranteed to be anonymous/);
    expect(final.items.some((i) => i.ref === 'F014')).toBe(false);
    expect(Object.keys(final.items[0]).sort()).toEqual(['category', 'platform', 'ref', 'requester', 'text']);
  });

  it('re-applies redaction to edited text and rejects tampered requester labels', () => {
    const d = structuredClone(draft);
    for (const i of d.items) if (i.flags.length) i.decision = 'keep';
    d.items[0].text = 'reach me at someone@example.org';
    expect(finaliseExport(d).items[0].text).toBe('reach me at [email]');
    d.items[1].requester = 'k01';
    expect(() => finaliseExport(d)).toThrow(/P-number/);
  });
});
