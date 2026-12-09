import { describe, expect, it } from 'vitest';
import { anonymise, buildWeeklyReport, lastFullWeek, reportMarkdown, themesFor, weekOf, type FeedbackRow } from '@/lib/feedbackReport';
import { SAMPLE_ROWS, SAMPLE_WEEK_DAY } from '../scripts/feedback/sample-week';

let n = 0;
const r = (who: string, category: FeedbackRow['category'], message: string): FeedbackRow => ({
  id: String(++n), submitter_key: who, category, message, app_version: '1.0.0', platform: 'ios', created_at: '2026-12-01T12:00:00Z',
});
const keys = (row: FeedbackRow) => themesFor(row).map((t) => t.key);

describe('grouping requests by meaning', () => {
  it('groups different wordings of the same list type', () => {
    for (const m of ['Video games', 'videogames please', 'my PS5 games', 'Gaming!', 'xbox and nintendo stuff']) {
      expect(keys(r('a', 'list_type', m))).toContain('preset:video_games');
    }
  });

  it('a feature idea counts as a list-type request only when it asks for a list', () => {
    expect(keys(r('a', 'feature', 'I want to track video games'))).toContain('preset:video_games');
    expect(keys(r('a', 'feature', 'Gaming nights with friends would be fun'))).not.toContain('preset:video_games');
    expect(keys(r('a', 'feature', 'Collaborative restaurant lists'))).toEqual(['feature:collab']);
  });

  it('flags requests for list types that already exist', () => {
    const t = themesFor(r('a', 'list_type', 'Wine'));
    expect(t).toEqual([expect.objectContaining({ key: 'preset:wines', exists: true })]);
  });

  it('keeps requests that match no theme as their own, never merged by guesswork', () => {
    const a = themesFor(r('a', 'list_type', 'Perfume samples'));
    expect(a[0].key).toBe('preset:fragrances');
    const b = themesFor(r('a', 'list_type', 'Knitting patterns'));
    const c = themesFor(r('b', 'list_type', 'A list for knitting patterns please'));
    expect(b[0]).toMatchObject({ key: 'preset:other:knitting patterns', label: 'Knitting Patterns preset' });
    expect(c[0].key).toBe(b[0].key);
    expect(themesFor(r('a', 'feature', 'Show distance to my hotel'))[0].key.startsWith('other:')).toBe(true);
  });

  it('files each bug once, under its most serious group', () => {
    expect(themesFor(r('a', 'bug', 'Crashes when I add a photo'))).toEqual([expect.objectContaining({ key: 'bug:crash', urgent: true })]);
    expect(themesFor(r('a', 'bug', 'I can’t log in'))[0]).toMatchObject({ key: 'bug:account', urgent: true });
    expect(themesFor(r('a', 'bug', 'Button text is cut off'))[0]).toMatchObject({ key: 'bug:layout', urgent: false });
    expect(themesFor(r('a', 'bug', 'Something odd happened'))[0]).toMatchObject({ key: 'bug:other', urgent: false });
  });
});

describe('ranking', () => {
  it('ranks by distinct people: one person asking five times counts once', () => {
    const rows = [
      ...Array.from({ length: 5 }, () => r('loud', 'list_type', 'Video games')),
      r('p1', 'feature', 'Dark mode'), r('p2', 'feature', 'dark theme please'),
    ];
    const rep = buildWeeklyReport(rows, '2026-12-02');
    expect(rep.topFeatures.map((t) => [t.label, t.people, t.submissions])).toEqual([
      ['Dark mode', 2, 2], ['Video Games preset', 1, 5],
    ]);
  });

  it('never invents requests: fewer than five themes gives fewer than five rows, and says so', () => {
    const rep = buildWeeklyReport([r('a', 'feature', 'Dark mode'), r('b', 'bug', 'Crashed')], '2026-12-02');
    expect(rep.topFeatures).toHaveLength(1);
    const md = reportMarkdown(rep);
    expect(md).toContain('Only 1 distinct request this week');
    expect(md).not.toMatch(/^2\. /m);
  });

  it('keeps bugs out of the request ranking and lists urgent ones', () => {
    const rep = buildWeeklyReport([r('a', 'bug', 'App crashes on launch'), r('b', 'bug', 'Typo on the map')], '2026-12-02');
    expect(rep.topFeatures).toEqual([]);
    expect(rep.bugs.map((b) => b.key)).toEqual(['bug:crash', 'bug:map_search']);
    expect(rep.urgent).toHaveLength(1);
  });

  it('says so when there is no feedback at all', () => {
    expect(reportMarkdown(buildWeeklyReport([], '2026-12-02'))).toContain('No feedback this week.');
  });
});

describe('the synthetic sample week', () => {
  const rep = buildWeeklyReport(SAMPLE_ROWS, SAMPLE_WEEK_DAY);
  it('has the expected totals and top five', () => {
    expect(rep.totals).toMatchObject({ submissions: 22, people: 18, byCategory: { feature: 9, list_type: 8, bug: 5 } });
    expect(rep.topFeatures.map((t) => `${t.label}:${t.people}`)).toEqual([
      'Video Games preset:4', 'Dark mode:3', 'Board Games preset:2', 'Shared / collaborative lists:2', 'Fragrances preset:1',
    ]);
    expect(rep.urgent.map((u) => u.label)).toEqual(['Crashes & freezes', 'Crashes & freezes', 'Sign-in & account']);
  });
  it('contains no personal details', () => {
    const md = reportMarkdown(rep);
    expect(md).not.toMatch(/example\.com|312-555|goo\.gl|k0\d|k1\d/);
    expect(md).toContain('[email]');
  });
});

describe('anonymised examples', () => {
  it('removes emails, links, phone numbers and handles, and trims long text', () => {
    expect(anonymise('mail me at ana.b@example.co.uk or +1 (312) 555-0142, see https://x.y/z and @ana_b'))
      .toBe('mail me at [email] or [number], see [link] and [handle]');
    expect(anonymise('a'.repeat(300))).toHaveLength(160);
    expect(anonymise('Café über 東京 ✓')).toBe('Café über 東京 ✓');
  });
});

describe('the reporting week', () => {
  it('runs Monday to Sunday', () => {
    expect(weekOf('2026-12-02')).toEqual({ start: '2026-11-30', end: '2026-12-06' });
    expect(weekOf('2026-11-30')).toEqual({ start: '2026-11-30', end: '2026-12-06' });
    expect(weekOf('2026-12-06')).toEqual({ start: '2026-11-30', end: '2026-12-06' });
  });
  it('defaults to the last full week in Chicago, even late Sunday night UTC', () => {
    // Mon 7 Dec 02:00 UTC is still Sunday 6 Dec in Chicago: the last full week is 23-29 Nov.
    expect(lastFullWeek(new Date('2026-12-07T02:00:00Z'))).toEqual({ start: '2026-11-23', end: '2026-11-29' });
    expect(lastFullWeek(new Date('2026-12-07T07:00:00Z'))).toEqual({ start: '2026-11-30', end: '2026-12-06' });
  });
});
