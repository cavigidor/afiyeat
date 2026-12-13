// CP16B: how the Lists hub (Lists -> Mine) is laid out - the familiar grid of tiles, or one list per row.
// Remembered on this device only (like each list's own view and sort); nothing is stored in the database.

export type HubView = 'grid' | 'list';

export const HUB_VIEW_KEY = 'afiyeat-lists-hub-view-v1';
/** The grid stays the default, so nobody is moved to a new layout without choosing it. */
export const DEFAULT_HUB_VIEW: HubView = 'grid';

export function readHubView(): HubView {
  try {
    const v = localStorage.getItem(HUB_VIEW_KEY);
    return v === 'list' || v === 'grid' ? v : DEFAULT_HUB_VIEW;
  } catch {
    return DEFAULT_HUB_VIEW;
  }
}

export function writeHubView(view: HubView): void {
  try {
    localStorage.setItem(HUB_VIEW_KEY, view);
  } catch {
    // Private mode / storage full: the choice just isn't remembered.
  }
}
