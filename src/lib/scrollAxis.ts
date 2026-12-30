/**
 * Brings a chip into view inside its sideways row by scrolling that row sideways only.
 *
 * Element.scrollIntoView scrolls every scrollable ancestor on both axes - including the page, an open
 * sheet, and the row itself vertically (a row whose tap halos overflow by a pixel or two can be scrolled
 * vertically even with overflow-y hidden). That was the Explore filter row "jumping" down and clipping.
 * This touches only the row's scrollLeft.
 */
export function revealInRow(row: HTMLElement | null, el: HTMLElement | null, opts: { center?: boolean; smooth?: boolean } = {}) {
  if (!row || !el || !row.contains(el)) return;
  const max = row.scrollWidth - row.clientWidth;
  if (max <= 0) return;
  const r = row.getBoundingClientRect();
  const e = el.getBoundingClientRect();
  const start = e.left - r.left + row.scrollLeft; // the chip's left edge within the row's content
  const pad = parseFloat(getComputedStyle(row).scrollPaddingLeft) || 0;
  let left: number;
  if (opts.center ?? true) left = start - (row.clientWidth - e.width) / 2;
  else if (e.left < r.left + pad) left = start - pad;
  else if (e.right > r.right) left = start + e.width - row.clientWidth;
  else return;
  left = Math.max(0, Math.min(max, Math.round(left)));
  if (Math.abs(left - row.scrollLeft) < 1) return;
  if (typeof row.scrollTo === 'function') row.scrollTo({ left, behavior: opts.smooth ? 'smooth' : 'auto' });
  else row.scrollLeft = left;
}
