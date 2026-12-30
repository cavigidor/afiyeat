/**
 * Data whose changes can move a badge: adding, completing, editing details, deleting, Undo - and a list's
 * status definitions, since renaming "Want to Watch" to "Watched" changes what counts as done. Every
 * screen already refreshes these after a change, so listening here recalculates achievements after all
 * of them without touching each save path.
 */
export const ACHIEVEMENT_SOURCES = new Set([
  'custom_list_items', 'custom_list_values', 'custom_lists', 'custom_list_item_counts', 'restaurants', 'restaurant_count', 'explore-my-saved',
  'custom_list_statuses', 'restaurant-cuisine',
]);
