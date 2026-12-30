// Shape Afiyeat weekly report (CP7): turns one week of feedback rows (from the admin-only
// feedback_for_week function) into a ranked, anonymised summary. No AI service: requests are grouped
// by a fixed list of themes and keywords, and anything that matches none of them is grouped by its own
// wording, so nothing is guessed or invented. Ranking counts distinct people - one person asking for the
// same thing five times counts once.
import { V2_PRESETS, MORE_PRESETS } from '@/lib/listPresets';

export interface FeedbackRow {
  id: string;
  /** Opaque, stable within one report only (see private_feedback.sql). */
  submitter_key: string;
  category: 'feature' | 'list_type' | 'bug';
  message: string;
  app_version: string | null;
  platform: string | null;
  created_at: string;
}

type Kind = 'preset' | 'feature' | 'bug';
interface Theme { key: string; label: string; kind: Kind; match: RegExp; urgent?: boolean; exists?: boolean }

const w = (s: string) => new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${s})(?=$|[^\\p{L}\\p{N}])`, 'iu');

// New list types people might ask for. Order matters only for labels; a message can match several.
const NEW_PRESETS: [string, string, string][] = [
  ['video_games', 'Video Games', 'video ?games?|videogames?|gaming|games? i(?:\'ve| have)? played|playstation|ps[45]|xbox|nintendo|switch games?|steam|pc games?'],
  ['board_games', 'Board Games', 'board ?games?|tabletop|card games?|dnd|d&d'],
  ['podcasts', 'Podcasts', 'podcasts?'],
  ['music', 'Music & Albums', 'albums?|songs?|music|vinyl|records? (?:i|to)'],
  ['anime', 'Anime & Manga', 'anime|manga'],
  ['hiking', 'Hikes & Trails', 'hik(?:e|es|ing)|trails?|national parks?'],
  ['museums', 'Museums & Galleries', 'museums?|galler(?:y|ies)|exhibitions?'],
  ['cocktails', 'Cocktails', 'cocktails?'],
  ['spirits', 'Whisky & Spirits', 'whisk(?:e)?y|bourbon|spirits|tequila|mezcal|gin|rum'],
  ['tea', 'Teas', 'teas?|matcha'],
  ['desserts', 'Desserts & Bakeries', 'desserts?|baker(?:y|ies)|pastr(?:y|ies)|ice cream|donuts?'],
  ['dishes', 'Dishes', 'dishes|favorite dish|menu items?'],
  ['hotels', 'Hotels & Stays', 'hotels?|airbnbs?|stays|resorts?'],
  ['plants', 'Plants & Gardening', 'plants?|garden(?:ing)?'],
  ['fragrances', 'Fragrances', 'perfumes?|fragrances?|colognes?'],
  ['gifts', 'Gift Ideas', 'gift ideas?|gifts?|wish ?list'],
  ['sports', 'Sports & Stadiums', 'stadiums?|ballparks?|sports? (?:games?|events?|teams?)|golf courses?'],
  ['cars', 'Cars', 'cars?'],
];

const FEATURES: [string, string, string, boolean?][] = [
  ['dark_mode', 'Dark mode', 'dark mode|dark theme|night mode'],
  ['android', 'Android app', 'android|google play'],
  ['collab', 'Shared / collaborative lists', 'collaborat\\w*|shared lists?|share (?:a |my )?lists? with|edit together|co-?own'],
  ['import', 'Import from other apps', 'import\\w*|google maps|yelp|letterboxd|goodreads|beli|untappd|vivino'],
  ['export', 'Export & backup', 'export\\w*|backup|back up|csv|download my'],
  ['offline', 'Offline use', 'offline|no (?:signal|internet)'],
  ['widgets', 'Home-screen widgets', 'widgets?'],
  ['reminders', 'Reminders & notifications', 'remind\\w*|notif\\w*|alerts?'],
  ['planning', 'Plans & calendar', 'calendar|itinerar(?:y|ies)|plan (?:a|my) (?:trip|day|night)|schedule'],
  ['map', 'Map improvements', 'map filters?|on the map|map view|pins?|directions'],
  ['search', 'Better search', 'search\\w*|find (?:places|things)'],
  ['social', 'Friends & social', 'friends?|follow\\w*|feed|activity|contacts'],
  ['photos', 'More photo options', 'photos?|pictures?|images?'],
  ['organise', 'Sorting, tags & custom fields', 'sort\\w*|tags?|custom fields?|categor(?:y|ies)|folders?|reorder|filter my'],
  ['ratings', 'Ratings & reviews', 'half stars?|ratings?|reviews?|score'],
  ['recommendations', 'Recommendations', 'recommend\\w*|suggest(?:ions)? for me|what should i'],
  ['ipad_watch', 'iPad & Apple Watch', 'ipad|apple watch|watch app'],
];

const BUGS: [string, string, string, boolean?][] = [
  ['crash', 'Crashes & freezes', 'crash\\w*|freez\\w*|froze|frozen|closes? (?:by )?itself|force (?:quit|close)|won\'?t open|doesn\'?t open|black screen|white screen', true],
  ['account', 'Sign-in & account', 'sign(?:ed)? ?in|log(?:ged)? ?in|login|log out|password|verification code|locked out|account', true],
  ['data_loss', 'Missing or lost data', 'lost|disappear\\w*|missing|deleted|gone|wiped|vanish\\w*', true],
  ['privacy', 'Privacy & safety', 'privacy|private|someone else\'?s|stranger|hack\\w*|security|can see my|harass\\w*', true],
  ['photos', 'Photos & uploads', 'photos?|pictures?|upload\\w*|images?'],
  ['map_search', 'Map & search', 'map|search|location|pins?|nearby'],
  ['notifications', 'Notifications', 'notif\\w*|push'],
  ['performance', 'Slow or laggy', 'slow|lag\\w*|takes forever|loading|spinner'],
  ['layout', 'Display & layout', 'cut off|overlap\\w*|layout|text (?:is )?(?:too )?(?:small|big)|button|keyboard|dark mode|display'],
];

const EXISTING = [...V2_PRESETS, ...MORE_PRESETS];
const PRESET_ALIASES: Record<string, string> = {
  restaurants: 'restaurants?', drinks: 'drinks', coffee_beans: 'coffee beans?|beans', movies: 'movies?|films?',
  stores: 'stores?|shops?|shopping', travel: 'travel|cities|countries|trips?', coffee_shops: 'coffee shops?|caf[eé]s?',
  shows: 'tv shows?|series|shows', books: 'books?|novels?', concerts: 'concerts?|gigs?|live music',
  wines: 'wines?', beers: 'beers?|breweries', bars_nightlife: 'bars?|nightlife|clubs?|pubs?', things_to_do: 'things to do|activities',
};

const THEMES: Theme[] = [
  ...NEW_PRESETS.map(([key, label, re]) => ({ key: `preset:${key}`, label: `${label} preset`, kind: 'preset' as const, match: w(re) })),
  ...EXISTING.filter((p) => PRESET_ALIASES[p.key]).map((p) => ({
    key: `preset:${p.key}`, label: `${p.label} preset`, kind: 'preset' as const, match: w(PRESET_ALIASES[p.key]), exists: true,
  })),
  ...FEATURES.map(([key, label, re]) => ({ key: `feature:${key}`, label, kind: 'feature' as const, match: w(re) })),
];
const BUG_THEMES: Theme[] = BUGS.map(([key, label, re, urgent]) => ({ key: `bug:${key}`, label, kind: 'bug' as const, match: w(re), urgent }));

const LIST_INTENT = w('lists?|track(?:ing)?|presets?|log|collection|category|like i do');

const fold = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();

/** Remove anything that could identify someone before a message is quoted in a report. */
export function anonymise(message: string, max = 160): string {
  let s = message
    .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu, '[email]')
    .replace(/\bhttps?:\/\/\S+|\bwww\.\S+/gi, '[link]')
    .replace(/(?:\+?\d[\d\s().-]{6,}\d)/g, '[number]')
    .replace(/(^|\s)@[\p{L}\p{N}_.]{2,}/gu, '$1[handle]')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length > max) s = `${s.slice(0, max - 1).trimEnd()}…`;
  return s;
}

const FILLER = /^(?:(?:please|pls|can you|could you|i(?:'d| would)? (?:love|like)|i want|it would be (?:great|nice|cool) (?:to have|if)|add(?:ing)?|a|an|the|new|option|feature|support|for|list|lists|type|preset|of|to|my|me|track)\b\s*)+/i;

/** Requests that match no theme are grouped by their own wording (lightly cleaned), never merged by guesswork. */
function ownKey(row: FeedbackRow): { key: string; label: string } {
  const core = fold(row.message).replace(/[^\p{L}\p{N}\s'&-]/gu, '').replace(FILLER, '').replace(/\s+(?:list|lists|preset|please)$/i, '').trim();
  const words = core.split(' ').filter(Boolean);
  if (row.category === 'list_type' && words.length > 0 && words.length <= 4) {
    const name = words.map((x) => x[0].toUpperCase() + x.slice(1)).join(' ');
    return { key: `preset:other:${core}`, label: `${name} preset` };
  }
  return { key: `other:${core}`, label: `“${anonymise(row.message, 60)}”` };
}

export function themesFor(row: FeedbackRow): { key: string; label: string; kind: Kind; urgent: boolean; exists: boolean }[] {
  const text = fold(row.message);
  if (row.category === 'bug') {
    // Each bug is filed once, under the most serious group it matches (the list is in order of severity).
    const t = BUG_THEMES.find((b) => b.match.test(text)) ?? { key: 'bug:other', label: 'Other bugs', urgent: false };
    return [{ key: t.key, label: t.label, kind: 'bug', urgent: !!t.urgent, exists: false }];
  }
  let hits = THEMES.filter((t) => t.match.test(text));
  // In a feature idea, a list-type word counts only when the person is asking for a list of it
  // ("track video games", "a gaming list"), and list types that already exist never count -
  // "collaborative restaurant lists" is about sharing, not a Restaurants request.
  if (row.category === 'feature') hits = hits.filter((t) => t.kind !== 'preset' || (!t.exists && LIST_INTENT.test(text)));
  // A request for a new list type that also mentions a general feature word ("a list for my photos") is about the list.
  if (row.category === 'list_type' && hits.some((t) => t.kind === 'preset')) hits = hits.filter((t) => t.kind === 'preset');
  // "video games" also contains "games"; a more specific new preset wins over an existing one it overlaps.
  if (hits.some((t) => t.kind === 'preset' && !t.exists)) hits = hits.filter((t) => !(t.kind === 'preset' && t.exists && !matchesAlone(t, text, hits)));
  if (hits.length) return hits.map((t) => ({ key: t.key, label: t.label, kind: t.kind, urgent: false, exists: !!t.exists }));
  const own = ownKey(row);
  return [{ ...own, kind: own.key.startsWith('preset:') ? 'preset' : 'feature', urgent: false, exists: false }];
}

/** An existing preset still counts when its word appears outside the words of the new preset that matched. */
function matchesAlone(t: Theme, text: string, hits: Theme[]): boolean {
  let rest = text;
  for (const h of hits) if (h.kind === 'preset' && !h.exists) rest = rest.replace(new RegExp(h.match.source, 'giu'), ' ');
  return t.match.test(rest);
}

export interface RankedTheme {
  key: string;
  label: string;
  kind: Kind;
  people: number;
  submissions: number;
  exists: boolean;
  examples: string[];
}

export interface WeeklyReport {
  weekStart: string; // YYYY-MM-DD, a Monday
  weekEnd: string; // YYYY-MM-DD, the Sunday
  totals: { submissions: number; people: number; byCategory: Record<FeedbackRow['category'], number>; byPlatform: Record<string, number> };
  topFeatures: RankedTheme[];
  /** Requests left out of the top five only because of a tie with the fifth. */
  tiedBeyondTop: number;
  presets: RankedTheme[];
  bugs: RankedTheme[];
  urgent: { label: string; example: string; when: string; platform: string | null; version: string | null }[];
}

function rank(rows: FeedbackRow[], pick: (k: Kind) => boolean): RankedTheme[] {
  const groups = new Map<string, RankedTheme & { who: Set<string> }>();
  for (const row of rows) {
    for (const t of themesFor(row)) {
      if (!pick(t.kind)) continue;
      const g = groups.get(t.key) ?? { key: t.key, label: t.label, kind: t.kind, people: 0, submissions: 0, exists: t.exists, examples: [], who: new Set<string>() };
      g.submissions += 1;
      // One example per person, so a single loud voice can't fill the examples.
      if (!g.who.has(row.submitter_key) && g.examples.length < 2) g.examples.push(anonymise(row.message));
      g.who.add(row.submitter_key);
      groups.set(t.key, g);
    }
  }
  return [...groups.values()]
    .map(({ who, ...g }) => ({ ...g, people: who.size }))
    // Ties: more submissions first, then named themes before one-off wordings, then alphabetical.
    .sort((a, b) => b.people - a.people || b.submissions - a.submissions
      || Number(a.key.includes('other:')) - Number(b.key.includes('other:')) || a.label.localeCompare(b.label));
}

/** Calendar Monday..Sunday for the week containing `day` (YYYY-MM-DD). Pure date arithmetic - no time zone. */
export function weekOf(day: string): { start: string; end: string } {
  const d = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new Error(`Not a date: ${day}`);
  const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400e3);
  const sunday = new Date(monday.getTime() + 6 * 86400e3);
  return { start: monday.toISOString().slice(0, 10), end: sunday.toISOString().slice(0, 10) };
}

/** The most recent full Monday-Sunday week in America/Chicago, relative to `now`. */
export function lastFullWeek(now = new Date()): { start: string; end: string } {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const lastWeek = new Date(new Date(`${today}T12:00:00Z`).getTime() - 7 * 86400e3).toISOString().slice(0, 10);
  return weekOf(lastWeek);
}

export function buildWeeklyReport(rows: FeedbackRow[], day: string): WeeklyReport {
  const { start, end } = weekOf(day);
  const byCategory = { feature: 0, list_type: 0, bug: 0 };
  const byPlatform: Record<string, number> = {};
  for (const r of rows) {
    byCategory[r.category] += 1;
    const p = r.platform ?? 'unknown';
    byPlatform[p] = (byPlatform[p] ?? 0) + 1;
  }
  const requests = rows.filter((r) => r.category !== 'bug');
  const bugRows = rows.filter((r) => r.category === 'bug');
  const urgent = bugRows.flatMap((r) => {
    const hit = themesFor(r).find((t) => t.urgent);
    return hit ? [{ label: hit.label, example: anonymise(r.message), when: r.created_at, platform: r.platform, version: r.app_version }] : [];
  });
  const allRequests = rank(requests, (k) => k !== 'bug');
  const fifth = allRequests[4];
  return {
    weekStart: start,
    weekEnd: end,
    totals: { submissions: rows.length, people: new Set(rows.map((r) => r.submitter_key)).size, byCategory, byPlatform },
    topFeatures: allRequests.slice(0, 5),
    tiedBeyondTop: fifth ? allRequests.slice(5).filter((t) => t.people === fifth.people).length : 0,
    presets: rank(requests, (k) => k === 'preset').slice(0, 5),
    bugs: rank(bugRows, (k) => k === 'bug'),
    urgent,
  };
}

const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
const subs = (n: number) => `${n} ${n === 1 ? 'submission' : 'submissions'}`;

function themeLines(list: RankedTheme[], numbered: boolean): string[] {
  return list.flatMap((t, i) => [
    `${numbered ? `${i + 1}.` : '-'} **${t.label}** - ${people(t.people)} (${subs(t.submissions)})${t.exists ? ' - _this list type already exists; people may not be finding it_' : ''}`,
    ...t.examples.map((e) => `   > ${e}`),
  ]);
}

export function reportMarkdown(r: WeeklyReport): string {
  const t = r.totals;
  const out: string[] = [
    `# Shape Afiyeat - weekly feedback`,
    ``,
    `Week: ${fmtDay(r.weekStart)} - ${fmtDay(r.weekEnd)} (Monday-Sunday, America/Chicago)`,
    ``,
    `## Totals`,
    ``,
    `- Submissions: ${t.submissions} (${t.byCategory.feature} feature ${t.byCategory.feature === 1 ? 'idea' : 'ideas'}, ${t.byCategory.list_type} list-type ${t.byCategory.list_type === 1 ? 'request' : 'requests'}, ${t.byCategory.bug} bug ${t.byCategory.bug === 1 ? 'report' : 'reports'})`,
    `- People: ${t.people}`,
    `- Platforms: ${Object.entries(t.byPlatform).sort((a, b) => b[1] - a[1]).map(([p, n]) => `${p} ${n}`).join(', ') || 'none'}`,
    ``,
  ];
  if (t.submissions === 0) {
    out.push('No feedback this week.', '');
    return out.join('\n');
  }
  out.push(`## Urgent issues (${r.urgent.length})`, '');
  if (r.urgent.length === 0) out.push('None flagged.');
  for (const u of r.urgent) out.push(`- **${u.label}** (${u.platform ?? 'unknown'} ${u.version ?? ''}, ${u.when.slice(0, 10)}): ${u.example}`);
  out.push('', '## Top requests, ranked by people', '');
  if (r.topFeatures.length === 0) out.push('No feature or list-type requests this week.');
  else {
    out.push(...themeLines(r.topFeatures, true));
    if (r.tiedBeyondTop > 0) out.push('', `${r.tiedBeyondTop} more ${r.tiedBeyondTop === 1 ? 'request' : 'requests'} also had ${people(r.topFeatures[4].people)}; ties are ordered by submissions, then named themes first.`);
    if (r.topFeatures.length < 5) out.push('', `Only ${r.topFeatures.length} distinct ${r.topFeatures.length === 1 ? 'request' : 'requests'} this week - nothing else to rank.`);
  }
  out.push('', '## Most requested list types', '');
  out.push(...(r.presets.length ? themeLines(r.presets, true) : ['No list-type requests this week.']));
  out.push('', '## Bugs, grouped', '');
  out.push(...(r.bugs.length ? themeLines(r.bugs, false) : ['No bug reports this week.']));
  out.push('', '_People are counted once per request however many times they sent it. Examples are trimmed and have emails, links, phone numbers and @handles removed. No names or account ids are included._', '');
  return out.join('\n');
}
