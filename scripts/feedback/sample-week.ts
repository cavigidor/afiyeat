// Synthetic feedback for one week (Mon 2026-11-30 .. Sun 2026-12-06), for the sample report and tests.
// Every message and person here is made up. Submitter keys stand in for the opaque per-report keys
// feedback_for_week returns.
import type { FeedbackRow } from '../../src/lib/feedbackReport';

let n = 0;
const row = (who: string, category: FeedbackRow['category'], message: string, day: number, platform = 'ios'): FeedbackRow => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  submitter_key: `k${who}`,
  category,
  message,
  app_version: platform === 'ios' ? '1.0.0+12' : 'web+af427df',
  platform,
  created_at: new Date(Date.UTC(2026, 10, 30 + day, 15, n % 60)).toISOString(),
});

export const SAMPLE_WEEK_DAY = '2026-12-02';

export const SAMPLE_ROWS: FeedbackRow[] = [
  // Video games: four different people, one of whom asks three times (counts once).
  row('01', 'list_type', 'Video games!', 0),
  row('01', 'list_type', 'Please add a video games list', 1),
  row('01', 'feature', 'still waiting on a gaming list lol', 4),
  row('02', 'list_type', 'A list for games I’ve played on my PS5 and Switch', 0),
  row('03', 'feature', 'I’d love to track video games like I do movies', 2, 'web'),
  row('04', 'list_type', 'Videogames', 5),
  // Dark mode: three people.
  row('05', 'feature', 'Dark mode please, the app is so bright at night', 1),
  row('06', 'feature', 'Night mode for reading lists in bed', 3),
  row('07', 'feature', 'dark theme', 6, 'web'),
  // Shared lists: two people (one email removed from the example).
  row('08', 'feature', 'Let me share a list with my partner (jo.smith@example.com) so we both can edit it', 2),
  row('09', 'feature', 'Collaborative restaurant lists with friends', 4),
  // Board games: two people.
  row('02', 'list_type', 'Board games too', 0),
  row('10', 'list_type', 'tabletop / board game collection', 3),
  // Import: one person.
  row('11', 'feature', 'Import my saved places from Google Maps https://maps.app.goo.gl/abc123', 1),
  // An existing list type people can't find: one person.
  row('12', 'list_type', 'Can you add wine?', 5),
  // One-offs that match no theme are kept as their own requests, never merged by guesswork.
  row('13', 'list_type', 'Perfume samples', 2),
  row('14', 'feature', 'Show how far each place is from my hotel', 6),
  // Bugs.
  row('05', 'bug', 'App crashed when I opened a shared list from a link', 1),
  row('15', 'bug', 'Crashes every time I add a photo to a wine', 2),
  row('16', 'bug', 'Can’t log in - the verification code never arrives. Call me 312-555-0142', 3),
  row('17', 'bug', 'The Save button is cut off on my small phone', 4),
  row('18', 'bug', 'Map search is slow in the evening', 5, 'web'),
];
