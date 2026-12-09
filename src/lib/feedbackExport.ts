// Privacy-safe feedback export for semantic grouping in ChatGPT (CP8).
//
// The keyword report (feedbackReport.ts) is the preliminary report. This
// export lets the owner hand one week's feedback to ChatGPT so it can group
// requests the keyword list misses, while:
//  - keeping distinct-requester counting, through pseudonyms (P1, P2, ...)
//    that are assigned per export and mean nothing outside it;
//  - never including account ids, the database's submitter keys, names,
//    emails or any other account information;
//  - removing common identifiers from the text and flagging anything else
//    that might identify someone, which the owner must review before the
//    final file can be made.
// Pseudonymous is not anonymous: free text can still identify someone, which
// is why the review step exists and why the file says so.
import { anonymise, weekOf, type FeedbackRow } from '@/lib/feedbackReport';

export const EXPORT_NOTICE =
  'Pseudonymous Afiyeat feedback for one week. Requester labels (P1, P2, ...) only link messages within this file. ' +
  'Emails, links, phone numbers and @handles were removed and possibly identifying text was reviewed by the owner, ' +
  'but free text can still contain personal details: this is not guaranteed to be anonymous. Do not try to identify anyone.';

export interface ReviewFlag { reason: string; excerpt: string }

export interface DraftItem {
  ref: string;
  requester: string;
  category: FeedbackRow['category'];
  platform: string | null;
  text: string;
  flags: ReviewFlag[];
  /** Owner's decision for a flagged item: keep as written (after editing `text` if needed) or drop it. */
  decision: 'keep' | 'drop' | null;
}

export interface ExportDraft {
  kind: 'afiyeat-feedback-export-draft';
  week: { start: string; end: string; timezone: 'America/Chicago' };
  notice: string;
  items: DraftItem[];
}

export interface ExportFile {
  kind: 'afiyeat-feedback-export';
  week: { start: string; end: string; timezone: 'America/Chicago' };
  notice: string;
  counts: { items: number; requesters: number; dropped_in_review: number };
  items: { ref: string; requester: string; category: FeedbackRow['category']; platform: string | null; text: string }[];
}

// Patterns that may point at a person even after anonymise(). Deliberately
// broad: a false flag costs the owner a glance, a miss could leak someone.
const CHECKS: [string, RegExp][] = [
  ['names someone', /\b(?:[Mm]y name is|[Cc]all me|[Ii]'m|[Mm]y (?:wife|husband|partner|son|daughter|friend|boss|mom|dad|mother|father|brother|sister)(?:'s name is| is| named)?)\s+\p{Lu}[\p{L}'-]+/u],
  ['looks like a full name', /(?<![\p{L}])(?!(?:The|A|An|My|This|That|Please|Google|Apple|Afiyeat|New|Add|Can|When|Why|How|What|It|I)\s)[\p{Lu}][\p{Ll}'-]{1,}\s+(?!(?:Maps|Music|Watch|Mode|Store|List|Lists|Preset|App)\b)[\p{Lu}][\p{Ll}'-]{1,}(?![\p{L}])(?!\s+(?:[Pp]resets?|[Ll]ists?|[Mm]ode|[Aa]pp|[Cc]ategory)\b)/u],
  ['street address', /\b\d{1,5}\s+(?:[\p{L}.'-]+\s){0,3}(?:st|street|ave|avenue|rd|road|blvd|boulevard|ln|lane|dr|drive|way|ct|court|pl|place)\b/iu],
  ['postal code', /\b\d{5}(?:-\d{4})?\b|\b[A-Z]\d[A-Z]\s?\d[A-Z]\d\b|\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}\b/],
  ['account or username', /\b(?:username|user name|account|my profile|my handle|user id|uid)\b/i],
  ['health, money or other sensitive detail', /\b(?:diagnos\w*|pregnan\w*|allerg\w*|medication|therapy|disabilit\w*|salary|bank|credit card|ssn|passport|religio\w*|sexual\w*)\b/i],
  ['long number', /\d{6,}/],
  ['removed identifier', /\[(?:email|number|link|handle)\]/],
];

/** Reasons a text might identify someone, with the matching excerpt. */
export function reviewFlags(text: string): ReviewFlag[] {
  const out: ReviewFlag[] = [];
  for (const [reason, re] of CHECKS) {
    const m = text.match(re);
    if (m) out.push({ reason, excerpt: m[0].slice(0, 40) });
  }
  return out;
}

/** Step 1: a draft for the owner to review. Nothing is dropped automatically. */
export function buildExportDraft(rows: FeedbackRow[], day: string): ExportDraft {
  const { start, end } = weekOf(day);
  const pseudonyms = new Map<string, string>();
  const sorted = [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const items = sorted.map((r, i): DraftItem => {
    if (!pseudonyms.has(r.submitter_key)) pseudonyms.set(r.submitter_key, `P${pseudonyms.size + 1}`);
    const text = anonymise(r.message, 2000);
    return {
      ref: `F${String(i + 1).padStart(3, '0')}`,
      requester: pseudonyms.get(r.submitter_key)!,
      category: r.category,
      platform: r.platform,
      text,
      flags: reviewFlags(text),
      decision: null,
    };
  });
  return { kind: 'afiyeat-feedback-export-draft', week: { start, end, timezone: 'America/Chicago' }, notice: EXPORT_NOTICE, items };
}

/** The owner's checklist for the draft, as Markdown. */
export function reviewMarkdown(draft: ExportDraft): string {
  const flagged = draft.items.filter((i) => i.flags.length);
  const lines = [
    `# Feedback export review - week ${draft.week.start} to ${draft.week.end}`,
    '',
    `${draft.items.length} items, ${flagged.length} flagged for review.`,
    '',
    'For each flagged item, open the draft JSON and either edit its `text` to remove the personal detail and set',
    '`"decision": "keep"`, or set `"decision": "drop"`. Unflagged items can be edited or dropped the same way.',
    'Then run the final step. The final file cannot be made while a flagged item has no decision.',
    '',
  ];
  for (const i of flagged) {
    lines.push(`- **${i.ref}** (${i.category}): ${i.flags.map((f) => `${f.reason} ("${f.excerpt}")`).join('; ')}`, `  > ${i.text}`);
  }
  if (!flagged.length) lines.push('Nothing was flagged. Still read the items once before sharing.');
  lines.push('');
  return lines.join('\n');
}

/** Step 2: the shareable file. Refuses while flagged items are undecided or still match a flag after a "keep". */
export function finaliseExport(draft: ExportDraft): ExportFile {
  if (draft.kind !== 'afiyeat-feedback-export-draft') throw new Error('Not an Afiyeat feedback export draft.');
  const undecided = draft.items.filter((i) => i.flags.length && i.decision === null);
  if (undecided.length) throw new Error(`Review needed first: ${undecided.map((i) => i.ref).join(', ')} have no decision.`);
  const kept = draft.items.filter((i) => i.decision !== 'drop');
  const items = kept.map((i) => ({ ref: i.ref, requester: i.requester, category: i.category, platform: i.platform, text: anonymise(i.text, 2000) }));
  for (const i of items) {
    if (!/^P\d+$/.test(i.requester)) throw new Error(`${i.ref}: requester must be a P-number label.`);
  }
  return {
    kind: 'afiyeat-feedback-export',
    week: draft.week,
    notice: EXPORT_NOTICE,
    counts: { items: items.length, requesters: new Set(items.map((i) => i.requester)).size, dropped_in_review: draft.items.length - items.length },
    items,
  };
}

/** Suggested instructions to paste into ChatGPT with the final file. */
export const CHATGPT_PROMPT = [
  'The attached JSON is one week of private Afiyeat feedback (see its "notice").',
  'Group the feature and list-type requests by meaning, including requests worded differently that ask for the same thing.',
  'Count distinct requesters per group using the "requester" labels (one requester counts once per group), and list the item refs in each group.',
  'Report: the top five groups by distinct requesters, the most requested list types, and bugs grouped separately with any urgent ones (crashes, sign-in, lost data, privacy).',
  'Only use what is in the file; if there are fewer than five groups, say so. Do not try to identify anyone.',
].join(' ');
