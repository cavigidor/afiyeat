// Shape Afiyeat weekly report - owner/admin only. Run on your own computer:
//
//   npx tsx scripts/feedback/weekly-report.ts --sample                  # synthetic data, no network
//   npx tsx scripts/feedback/weekly-report.ts [--week YYYY-MM-DD] [--out report.md]
//
// Privacy-safe export for ChatGPT (CP8), in two steps with a review between:
//   npx tsx scripts/feedback/weekly-report.ts [--week ...] [--sample] --export-draft draft.json
//       writes draft.json and draft.review.md; review flagged items in the JSON
//   npx tsx scripts/feedback/weekly-report.ts --export-final draft.json --out export.json
//       refuses until every flagged item has a decision; prints the ChatGPT prompt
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
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createClient } from '@supabase/supabase-js';
import { buildWeeklyReport, lastFullWeek, reportMarkdown, type FeedbackRow } from '../../src/lib/feedbackReport';
import { buildExportDraft, CHATGPT_PROMPT, finaliseExport, reviewMarkdown, type ExportDraft } from '../../src/lib/feedbackExport';
import { readWeekAsAdmin, type CreateClient } from './client';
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
  return readWeekAsAdmin(createClient as unknown as CreateClient, process.env, () => askHidden('Admin password: '), day);
}

async function main() {
  const out = flag('--out');
  const finalFrom = flag('--export-final');
  if (finalFrom) {
    const file = finaliseExport(JSON.parse(readFileSync(finalFrom, 'utf8')) as ExportDraft);
    const json = `${JSON.stringify(file, null, 1)}\n`;
    if (out) writeFileSync(out, json);
    else process.stdout.write(json);
    console.error(`\n${file.counts.items} items from ${file.counts.requesters} requesters (${file.counts.dropped_in_review} dropped in review).`);
    console.error(`\nSuggested ChatGPT prompt:\n${CHATGPT_PROMPT}\n`);
    return;
  }

  const sample = args.includes('--sample');
  const day = flag('--week') ?? (sample ? SAMPLE_WEEK_DAY : lastFullWeek().start);
  const rows = sample ? SAMPLE_ROWS : await live(day);

  const draftTo = flag('--export-draft');
  if (draftTo) {
    const draft = buildExportDraft(rows, day);
    writeFileSync(draftTo, `${JSON.stringify(draft, null, 1)}\n`);
    const reviewTo = draftTo.replace(/\.json$/i, '') + '.review.md';
    writeFileSync(reviewTo, reviewMarkdown(draft));
    console.error(`Wrote ${draftTo} and ${reviewTo}: ${draft.items.filter((i) => i.flags.length).length} of ${draft.items.length} items need review.`);
    return;
  }

  const md = reportMarkdown(buildWeeklyReport(rows, day));
  if (out) writeFileSync(out, md);
  else process.stdout.write(md);
}

main().catch((e) => { console.error((e as Error).message); process.exit(1); });
