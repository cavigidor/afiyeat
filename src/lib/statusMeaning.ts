// What a list status name means, in one place (CP15). Achievements, My Passport, Surprise Me and the Apple
// Notes import all read statuses through these two functions, so a status counts as "done" (or as
// "still want to") in every feature or in none.
//
// Matched exactly, ignoring case, surrounding spaces and repeated spaces. A status the person named
// themselves ("Loved it", "Seen it", "Maybe someday") is ambiguous and is NEVER assumed to be done or a
// wish: it simply isn't counted or offered.

const norm = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

/** Each preset's completed status, the classic "Done", and plain past-tense words that can only mean done. */
export const DONE_STATUS_NAMES: readonly string[] = [
  'been', 'been there', 'visited', 'tried', 'watched', 'read', 'finished', 'done', 'completed', 'seen', 'went',
];

/** Each preset's "still want to" status, and the classic "To Do". */
export const WISH_STATUS_NAMES: readonly string[] = [
  'want to go', 'want to try', 'want to watch', 'want to visit', 'want to read', 'want to do', 'planned', 'to do',
];

const DONE = new Set(DONE_STATUS_NAMES);
const WISH = new Set(WISH_STATUS_NAMES);

export const isDoneStatus = (name: string | null | undefined) => !!name && DONE.has(norm(name));
export const isWishStatus = (name: string | null | undefined) => !!name && WISH.has(norm(name));

/**
 * CP23B: whether a list's status counts as done. A shared list's status carries its meaning separately
 * from its label (so renaming, reordering or customising it doesn't change what it means); a personal
 * list's status is read by name, exactly as everywhere above.
 */
export const statusCountsAsDone = (status: { name: string; meaning?: string | null } | null | undefined): boolean => {
  if (!status) return false;
  if (status.meaning) return status.meaning === 'done';
  return isDoneStatus(status.name);
};
