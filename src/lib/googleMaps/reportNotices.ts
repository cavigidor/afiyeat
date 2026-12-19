// CP27: what an import left out, in plain words for the person. Shown only to them; never logged.
import { LIMITS, type TakeoutReport } from './takeout';

const names = (list: string[]) => (list.length > 3 ? `${list.slice(0, 3).join(', ')} and ${list.length - 3} more` : list.join(', '));
const count = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** Everything left out of an import, in plain words, for the person (never logged). */
export function reportNotices(report: TakeoutReport): string[] {
  const out: string[] = [];
  if (report.otherFiles) out.push(`${count(report.otherFiles, 'other file in the archive wasn’t', 'other files in the archive weren’t')} opened: only the Saved folder is read.`);
  if (report.notSaved.length) out.push(`Not a saved list, skipped: ${names(report.notSaved)}.`);
  if (report.unreadable.length) out.push(`Couldn’t be read (damaged or protected), skipped: ${names(report.unreadable)}.`);
  if (report.tooLarge.length) out.push(`Too large to read here (over ${LIMITS.csvBytes / 1024 / 1024} MB), skipped: ${names(report.tooLarge)}. Export it on its own and choose its .csv.`);
  if (report.overTotal.length) out.push(`Not read, because the lists before ${report.overTotal.length === 1 ? 'it' : 'them'} reached the ${LIMITS.totalBytes / 1024 / 1024} MB total: ${names(report.overTotal)}. Import ${report.overTotal.length === 1 ? 'it' : 'them'} separately.`);
  if (report.omittedLists) out.push(`Only the first ${LIMITS.lists} lists are read; ${count(report.omittedLists, 'more wasn’t', 'more weren’t')}.`);
  if (report.overflow) out.push(`Only the first ${LIMITS.places.toLocaleString()} places are shown (${report.overflow.toLocaleString()} more not included). Import the rest separately.`);
  return out;
}

