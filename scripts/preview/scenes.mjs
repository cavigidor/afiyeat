// The screens shot by shoot.mjs. Each scene opens a route of the demo preview and may interact
// with it first. Selectors use visible text or aria labels, as a person would.
const clickText = (text) => async (page) => {
  // Find by visible text or aria-label, then click with the real mouse (Radix menus open on pointer events).
  const handle = await page.evaluateHandle((t) => [...document.querySelectorAll('button, a, [role="tab"], [role="menuitem"], [role="option"], [role="radio"]')]
    .find((e) => (e.textContent?.trim() === t || e.getAttribute('aria-label') === t) && e.getClientRects().length), text);
  const el = handle.asElement();
  if (!el) throw new Error(`nothing to tap labelled "${text}"`);
  await el.click();
  await new Promise((r) => setTimeout(r, 500));
};
export const tap = clickText;

/** Open a list from the Lists page by its tile name. */
const openList = (name) => async (page) => {
  const ok = await page.evaluate((n) => {
    const el = [...document.querySelectorAll('main button')].find((b) => b.querySelector('span span')?.textContent?.trim() === n);
    if (!el) return false;
    el.click();
    return true;
  }, name);
  if (!ok) throw new Error(`no list tile named "${name}"`);
  await new Promise((r) => setTimeout(r, 900));
};

const typeInto = (selector, text) => async (page) => {
  await page.click(selector, { clickCount: 3 });
  await page.keyboard.type(text);
  await new Promise((r) => setTimeout(r, 200));
};
// CP12 import scenes: set the textarea like a paste (React-controlled), choose things by role/label.
/** CP14: open Surprise Me from the Lists hub entry. */
const openSurprise = async (page) => {
  await page.evaluate(() => [...document.querySelectorAll('main button')].find((b) => (b.textContent?.includes('We’ll pick') || b.textContent?.includes('Pick something from your lists')))?.click());
  await new Promise((r) => setTimeout(r, 500));
};
const wait = (ms) => async () => new Promise((r) => setTimeout(r, ms));
/** CP15.1: open the demo's shared list. */
const openShared = async (page) => {
  await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('afiyeat-demo-db-v1')); location.hash = `/my-lists/shared/${d.shared_lists[0].id}`; });
  await new Promise((r) => setTimeout(r, 1200));
};
const IMPORT_NOTE = 'Movies to watch\n\n- [x] Interstellar\n- [ ] Dune\n- [ ] Arrival\n- Amélie 🎬\n- Spirited Away (千と千尋の神隠し)\n    - with subtitles\n- dune';
const IMPORT_NOTE_LONG = 'Movies to watch\n\n' + Array.from({ length: 120 }, (_, i) => `- Film number ${i + 1}`).join('\n');
const setNote = (text) => async (page) => {
  await page.evaluate((t) => {
    const el = document.querySelector('textarea[aria-label="Your list"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(el, t);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, text);
  await new Promise((r) => setTimeout(r, 200));
};
const clickRadio = (label) => async (page) => { await page.evaluate((l) => [...document.querySelectorAll('[role="radio"]')].find((b) => b.textContent?.includes(l))?.click(), label); };
const clickLabel = (label) => async (page) => { await page.evaluate((l) => document.querySelector(`[aria-label="${l}"]`)?.click(), label); };
const clickImport = async (page) => { await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /^Import \d+ items?$/.test(b.textContent?.trim() ?? ''))?.click()); };
/** Sign the demo out (it re-creates its session on load unless told not to), then reload. */
const signedOut = async (page) => {
  await page.evaluate(() => {
    localStorage.setItem('afiyeat-demo-signed-out', '1');
    for (const k of Object.keys(localStorage)) if (k.startsWith('sb-')) localStorage.removeItem(k);
  });
  await page.reload({ waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 800));
};
const scrollToText = (text) => async (page) => {
  await new Promise((r) => setTimeout(r, 1200));
  const ok = await page.evaluate((t) => {
    const el = [...document.querySelectorAll('h1, h2, h3, div')].find((e) => e.childElementCount === 0 && e.textContent?.trim() === t);
    if (!el) return false;
    el.scrollIntoView({ block: 'start' });
    window.scrollBy(0, -16);
    return true;
  }, text);
  if (!ok) throw new Error(`no "${text}" on the page`);
  await new Promise((r) => setTimeout(r, 400));
};
const all = (...steps) => async (page) => { for (const s of steps) await s(page); };


/**
 * CP6: fills the demo account with enough finished things to show every badge tier, then reloads. `seen`
 * decides which unlocks were already shown on this device (all of them, unless a scene wants one).
 */
const seedAchievements = (seen = 'all') => async (page) => {
  await page.evaluate((seenMode) => {
    const KEY = 'afiyeat-demo-db-v1';
    const db = JSON.parse(localStorage.getItem(KEY));
    const uid = db.custom_lists[0].user_id;
    const now = new Date().toISOString();
    let n = 0;
    const id = (p) => `${p}-seed-${++n}`;
    const list = (name, icon, statuses, items) => {
      const lid = id('list');
      db.custom_lists.push({ id: lid, user_id: uid, name, icon, color: '#555', show_location: false, show_price: false, price_mode: 'dollar', show_rating: true, rating_mode: 'stars_5', show_notes: true, show_photos: false, visibility: 'profile', status_todo_label: '', status_done_label: '', created_at: now, updated_at: now });
      const sids = statuses.map((name, i) => { const sid = id('st'); db.custom_list_statuses.push({ id: sid, list_id: lid, user_id: uid, name, sort_order: i, created_at: now }); return sid; });
      for (const it of items) {
        const iid = id('it');
        db.custom_list_items.push({ id: iid, list_id: lid, user_id: uid, name: it.name, status_id: sids[it.done ? statuses.length - 1 : 0], status: 'to_do', type_ids: [], address: null, latitude: null, longitude: null, apple_place_id: null, notes: null, rating: null, rating_manual: null, price_level: null, price_manual: null, completed_at: null, type_id: null, created_at: now, updated_at: now });
        if (it.values) (db.custom_list_item_owner_values ??= []).push({ item_id: iid, list_id: lid, user_id: uid, values: it.values, updated_at: now });
      }
    };
    const range = (k, f) => Array.from({ length: k }, (_, i) => f(i));
    list('All the movies', '🎬', ['Want to Watch', 'Watched'], range(520, (i) => ({ name: `Film no. ${i + 1}`, done: true })));
    list('Reading', '📚', ['Want to Read', 'Reading', 'Read'], range(60, (i) => ({ name: `Book no. ${i + 1}`, done: true })));
    list('Series', '📺', ['Want to Watch', 'Watching', 'Finished'], range(16, (i) => ({ name: `Show no. ${i + 1}`, done: true })));
    list('Weekend plans', '🎟️', ['Want to Do', 'Done'], range(6, (i) => ({ name: `Activity ${i + 1}`, done: true })));
    const cuisines = ['Italian', 'Turkish', 'Japanese', 'Mexican', 'Thai', 'Ethiopian', 'Asian', ''];
    list('Chicago restaurants', '🍽️', ['Want to Go', 'Been'], range(14, (i) => ({ name: `Restaurant ${i + 1}`, done: i < 12, values: cuisines[i % cuisines.length] ? { c_cuisine: cuisines[i % cuisines.length] } : undefined })));
    // The existing Travel list: give two visited places their country.
    const travel = db.custom_lists.find((l) => l.name === 'Travel');
    const visited = db.custom_list_items.filter((i) => i.list_id === travel.id).slice(0, 2);
    visited.forEach((i, k) => (db.custom_list_item_owner_values ??= []).push({ item_id: i.id, list_id: travel.id, user_id: uid, values: { c_country: ['Japan', 'Portugal'][k] }, updated_at: now }));
    localStorage.setItem(KEY, JSON.stringify(db));
    const ids = ['explorer', 'collector', 'renaissance', 'foodie', 'around_the_world', 'cafe_hopper', 'bean_explorer', 'globetrotter', 'cinephile', 'series_master', 'bookworm', 'adventurer'];
    const tiers = Object.fromEntries(ids.map((b) => [b, 4]));
    if (seenMode === 'unlock') tiers.bookworm = 2;
    localStorage.setItem(`afiyeat:achievements:seen:v1:${uid}`, JSON.stringify({ tiers, earnedAt: seenMode === 'unlock' ? {} : { cinephile: Date.now() - 1000, bookworm: Date.now() - 2000, series_master: Date.now() - 3000 } }));
  }, seen);
  await page.reload({ waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1500));
};

export const SCENES = [
  { name: 'new-list', path: '/my-lists', steps: tap('New list') },
  { name: 'new-list-more', path: '/my-lists', steps: all(tap('New list'), tap('More presets')), fullPage: false },
  { name: 'new-list-drinks', path: '/my-lists', steps: all(tap('New list'), tap('Drinks')) },
  { name: 'new-list-travel', path: '/my-lists', steps: all(tap('New list'), tap('Travel')) },
  { name: 'new-list-coffee', path: '/my-lists', steps: all(tap('New list'), tap('Coffee Beans')) },
  { name: 'new-list-coffee-toggled', path: '/my-lists', steps: all(tap('New list'), tap('Coffee Beans'), tap('Roast'), tap('Best for'), tap('Photos')) },
  { name: 'created-drinks', path: '/my-lists', steps: all(tap('New list'), tap('Drinks'), tap('Create list')), settle: 1500 },
  // CP3: Explore is the landing screen (/ and /home open it).
  { name: 'home', path: '/', settle: 1500 },
  // CP10: sign-in screens (the demo shows both provider buttons; production hides them until ready).
  { name: 'auth-signin', path: '/auth', settle: 1200, fullPage: true, steps: signedOut },
  { name: 'auth-signup', path: '/auth', settle: 1200, fullPage: true, steps: all(signedOut, tap('Sign Up')) },
  { name: 'profile-sign-in-methods', path: '/profile', settle: 1500, steps: scrollToText('Sign-in methods') },
  { name: 'explore', path: '/explore', settle: 1500 },
  // CP12: Import a list.
  { name: 'import-input', path: '/my-lists?import=1', settle: 900, steps: all(wait(900), setNote(IMPORT_NOTE)) },
  { name: 'import-review', path: '/my-lists?import=1', settle: 900, steps: all(wait(900), setNote(IMPORT_NOTE), tap('Review'), wait(300), clickRadio('Movies'), wait(900), clickLabel('Mark ticked items as done'), wait(300)) },
  { name: 'import-review-rows', path: '/my-lists?import=1', settle: 600, steps: all(wait(900), setNote(IMPORT_NOTE), tap('Review'), wait(300), clickRadio('Movies'), wait(900), async (page) => { await page.evaluate(() => { const el = document.querySelector('[data-testid="import-review"] .overflow-y-auto'); if (el) el.scrollTop = el.scrollHeight; }); }) },
  { name: 'import-progress', path: '/my-lists?import=1', settle: 10, steps: all(wait(900), setNote(IMPORT_NOTE_LONG), tap('Review'), wait(300), clickRadio('Movies'), wait(900), clickImport) },
  { name: 'import-result', path: '/my-lists?import=1', settle: 1500, steps: all(wait(900), setNote(IMPORT_NOTE), tap('Review'), wait(300), clickRadio('Movies'), wait(900), clickImport) },
  // CP11: Afiyeat Picks.
  { name: 'picks-discover', path: '/my-lists?tab=discover', settle: 1500 },
  { name: 'picks-all', path: '/picks', settle: 1200, fullPage: true },
  { name: 'picks-collection', path: '/picks/demo-pick-coffee', settle: 1200, fullPage: true, steps: all(async () => new Promise((r) => setTimeout(r, 800)), async (page) => { await page.evaluate(() => [...document.querySelectorAll('button[aria-expanded]')].find((b) => b.textContent?.includes('Sip Coffee Lab'))?.click()); }, async () => new Promise((r) => setTimeout(r, 1500))) },
  { name: 'picks-movies', path: '/picks/demo-pick-movies', settle: 1200 },
  { name: 'picks-explore-pill', path: '/explore?f=things_to_do', settle: 1500 },
  { name: 'picks-explore-books', path: '/explore?f=books', settle: 1500 },
  { name: 'explore-restaurants', path: '/explore?f=restaurants', settle: 1500 },
  { name: 'explore-coffee', path: '/explore?f=coffee_shops', settle: 1500 },
  { name: 'explore-travel', path: '/explore?f=travel', settle: 1500 },
  { name: 'explore-preview', path: '/explore?f=restaurants', settle: 900, steps: async (page) => {
    await new Promise((r) => setTimeout(r, 1500));
    const ok = await page.evaluate(() => {
      const pin = [...document.querySelectorAll('div')].find((d) => d.style.width === '32px' && d.style.borderRadius === '9999px' && d.style.background.includes('183'));
      (pin ?? [...document.querySelectorAll('div')].find((d) => d.style.width === '32px' && d.style.borderRadius === '9999px'))?.click();
      return !!pin;
    });
    void ok;
  } },
  { name: 'explore-saved', path: '/explore', settle: 1200, steps: all(async () => new Promise((r) => setTimeout(r, 1200)), tap('Saved')) },
  { name: 'explore-results-list', path: '/explore?f=restaurants', settle: 900, steps: all(async () => new Promise((r) => setTimeout(r, 1500)), async (page) => { await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /\d+ results?$/.test(b.textContent?.trim() ?? ''))?.click()); }) },
  { name: 'explore-search-area', path: '/explore?f=restaurants', settle: 1200, steps: all(async () => new Promise((r) => setTimeout(r, 1200)), typeInto('input[type=search]', 'chicago'), async (page) => { await page.keyboard.press('Enter'); }) },
  { name: 'explore-wines', path: '/explore?f=wines', settle: 1200 },
  { name: 'explore-books', path: '/explore?f=books', settle: 1200 },
  { name: 'explore-concerts', path: '/explore?f=concerts', settle: 1200 },
  { name: 'activity', path: '/activity', settle: 1200 },
  // CP6: achievements.
  { name: 'ach-profile', path: '/profile', steps: all(seedAchievements(), async (page) => { await page.evaluate(() => document.querySelector('[aria-label="Achievements"]')?.scrollIntoView({ block: 'center' })); await new Promise((r) => setTimeout(r, 400)); }) },
  { name: 'ach-screen', path: '/achievements', steps: seedAchievements(), fullPage: true },
  { name: 'ach-detail-master', path: '/achievements?badge=cinephile', steps: seedAchievements() },
  { name: 'ach-detail-world', path: '/achievements?badge=around_the_world', steps: seedAchievements() },
  { name: 'ach-detail-locked', path: '/achievements?badge=globetrotter', steps: seedAchievements() },
  { name: 'ach-unlock', path: '/achievements', steps: seedAchievements('unlock'), settle: 1200 },
  { name: 'ach-empty', path: '/achievements', settle: 1500 },
  // CP7: Shape Afiyeat.
  { name: 'shape-profile-entry', path: '/profile', steps: async (page) => { await new Promise((r) => setTimeout(r, 800)); await page.evaluate(() => [...document.querySelectorAll('p')].find((p) => p.textContent === 'Shape Afiyeat')?.scrollIntoView({ block: 'center' })); await new Promise((r) => setTimeout(r, 400)); } },
  { name: 'shape-form', path: '/shape-afiyeat' },
  { name: 'shape-list-type', path: '/shape-afiyeat', steps: all(tap('Request a new list type'), typeInto('textarea', 'Video games - I want to track what I’ve played and what’s next')) },
  { name: 'shape-bug', path: '/shape-afiyeat', steps: tap('Report a bug') },
  // CP8: Profile > Notifications.
  ...['granted', 'denied', 'not-asked'].map((perm) => ({ name: `notif-${perm}`, path: '/profile', steps: async (page) => {
    await page.evaluate((p) => localStorage.setItem('afiyeat-demo-push-permission', p), perm);
    await page.reload({ waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, 900));
    await page.evaluate(() => [...document.querySelectorAll('h3, div')].find((e) => e.textContent?.trim() === 'Notifications')?.scrollIntoView({ block: 'start' }));
    await new Promise((r) => setTimeout(r, 400));
  } })),
  { name: 'notif-opted-in', path: '/profile', steps: async (page) => {
    await page.evaluate(() => localStorage.setItem('afiyeat-demo-push-permission', 'granted'));
    await page.reload({ waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, 900));
    await page.evaluate(() => document.querySelector('#daily-push-opt-in')?.click());
    await new Promise((r) => setTimeout(r, 600));
    await page.evaluate(() => document.querySelector('#daily-push-opt-in')?.scrollIntoView({ block: 'start' }));
    await page.evaluate(() => window.scrollBy(0, -150));
    await new Promise((r) => setTimeout(r, 400));
  } },
  { name: 'ach-profile-card', path: '/profile', steps: all(seedAchievements(), async (page) => { await page.evaluate(() => document.querySelector('[aria-label="Achievements"]')?.scrollIntoView({ block: 'center' })); await new Promise((r) => setTimeout(r, 400)); }) },
  { name: 'shape-thanks', path: '/shape-afiyeat', steps: all(typeInto('textarea', 'Dark mode please'), tap('Submit')), settle: 1200 },
  // CP5: two new presets.
  { name: 'new-list-bars', path: '/my-lists', steps: all(tap('New list'), tap('More presets'), tap('Bars & Nightlife')) },
  { name: 'new-list-things', path: '/my-lists', steps: all(tap('New list'), tap('More presets'), tap('Things to Do')) },
  { name: 'explore-bars', path: '/explore?f=bars_nightlife', settle: 1500 },
  { name: 'explore-things', path: '/explore?f=things_to_do', settle: 1500 },
  { name: 'save-things-all', path: '/explore', settle: 900, steps: all(async () => new Promise((r) => setTimeout(r, 1500)), async (page) => {
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /\d+ results?$/.test(b.textContent?.trim() ?? ''))?.click());
    await new Promise((r) => setTimeout(r, 500));
  }, tap('Save Lucky Strike Lanes')) },
  // CP4: quick save.
  { name: 'save-one-list', path: '/explore?f=restaurants', settle: 900, steps: all(async () => new Promise((r) => setTimeout(r, 1500)), async (page) => {
    await page.evaluate(() => [...document.querySelectorAll('div')].find((d) => d.style.width === '32px' && d.style.borderRadius === '9999px')?.click());
    await new Promise((r) => setTimeout(r, 600));
  }, tap('Save to a list')) },
  { name: 'save-other-lists', path: '/explore?f=restaurants', settle: 900, steps: all(async () => new Promise((r) => setTimeout(r, 1500)), async (page) => {
    await page.evaluate(() => [...document.querySelectorAll('div')].find((d) => d.style.width === '32px' && d.style.borderRadius === '9999px')?.click());
    await new Promise((r) => setTimeout(r, 600));
  }, tap('Save to a list'), tap('Another list')) },
  { name: 'save-confirmed', path: '/explore?f=restaurants', settle: 700, steps: all(async () => new Promise((r) => setTimeout(r, 1500)), async (page) => {
    await page.evaluate(() => [...document.querySelectorAll('div')].find((d) => d.style.width === '32px' && d.style.borderRadius === '9999px')?.click());
    await new Promise((r) => setTimeout(r, 600));
  }, tap('Save to a list'), async (page) => { await new Promise((r) => setTimeout(r, 900)); await page.evaluate(() => document.querySelector('[aria-label="Save to My Restaurants"]')?.click()); }) },
  { name: 'save-create', path: '/explore?f=concerts', settle: 900, steps: all(async () => new Promise((r) => setTimeout(r, 1200)), typeInto('input[type=search]', 'Phoebe Bridgers'), async () => new Promise((r) => setTimeout(r, 700)), async (page) => {
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Add “'))?.click());
  }) },
  { name: 'lists', path: '/my-lists' },
  { name: 'lists-full', path: '/my-lists', fullPage: true },
  { name: 'my-restaurants', path: '/my-list' },
  { name: 'list-wines', path: '/my-lists', steps: openList('Wines') },
  { name: 'list-drinks', path: '/my-lists', steps: openList('Drinks') },
  { name: 'list-drinks-tried', path: '/my-lists', steps: all(openList('Drinks'), tap('Tried, 5')) },
  // CP14 Surprise Me: the Lists hub entry, the choice, a result, and from inside a list.
  { name: 'surprise-myrestaurants-header', path: '/my-list', steps: wait(900) },
  // CP15.1 shared lists V2.
  { name: 'shared-list', path: '/my-lists', steps: all(wait(600), openShared) },
  { name: 'shared-list-been', path: '/my-lists', steps: all(wait(600), openShared, async (page) => { await page.evaluate(() => [...document.querySelectorAll('button, [role="tab"]')].find((b) => /^Been There/.test(b.textContent?.trim() ?? ''))?.click()); await new Promise((r) => setTimeout(r, 500)); }) },
  { name: 'surprise-hub', path: '/my-lists', steps: wait(700) },
  { name: 'surprise-choose', path: '/my-lists', steps: all(wait(600), openSurprise, wait(900)) },
  { name: 'surprise-result', path: '/my-lists', steps: all(wait(600), openSurprise, wait(900), tap('Surprise me'), wait(1100)) },
  { name: 'surprise-type', path: '/my-lists', steps: all(wait(600), openSurprise, wait(900), tap('📚Books'), tap('Surprise me'), wait(1100)) },
  { name: 'surprise-view', path: '/my-lists', steps: all(wait(600), openSurprise, wait(900), tap('📚Books'), tap('Surprise me'), wait(900), tap('View item'), wait(1500)) },
  { name: 'surprise-view-restaurant', path: '/my-list', steps: all(wait(900), tap('Surprise me from My Restaurants'), wait(900), tap('Surprise me'), wait(1200), tap('View item'), wait(1500)) },
  { name: 'surprise-list', path: '/my-lists', steps: all(openList('Books'), tap('List options'), tap('Surprise me'), wait(900), tap('Surprise me'), wait(1100)) },
  // CP13 My Passport: the Profile entry (scrolled into view) and the page, full length.
  { name: 'profile-my-passport', path: '/profile', steps: all(wait(900), async (page) => { await page.evaluate(() => document.querySelector('[aria-label="My Passport"]')?.scrollIntoView({ block: 'center' })); await new Promise((r) => setTimeout(r, 400)); }) },
  { name: 'my-passport', path: '/my-passport', steps: wait(900) },
  { name: 'my-passport-full', path: '/my-passport', steps: wait(900), fullPage: true },
  { name: 'list-beans-cards', path: '/my-lists', steps: all(openList('Coffee Beans'), tap('Tried, 3')) },
  { name: 'list-shops', path: '/my-lists', steps: openList('Shops I love') },
  { name: 'list-travel', path: '/my-lists', steps: all(openList('Travel'), tap('Visited, 4')) },
  { name: 'list-coffee-shops', path: '/my-lists', steps: openList('Coffee Shops') },
  { name: 'list-books', path: '/my-lists', steps: openList('Books') },
  { name: 'view-menu', path: '/my-lists', steps: all(openList('Shops I love'), async (page) => { await page.click('[aria-label^="View:"]'); await new Promise((r) => setTimeout(r, 400)); }) },
  { name: 'quick-add-drink', path: '/my-lists', steps: all(openList('Drinks'), tap('Add a drink'), typeInto('input[aria-label="Add a drink"]', 'Negroni')) },
  { name: 'quick-add-place', path: '/my-lists', steps: all(openList('Coffee Shops'), tap('Search a café'), typeInto('input[aria-label="Search a café"]', 'cafe')), settle: 1500 },
  { name: 'item-sheet', path: '/my-lists', steps: all(openList('Drinks'), tap('Tried, 5'), async (page) => { await page.evaluate(() => [...document.querySelectorAll('main button')].find((b) => b.textContent?.includes('Barolo Ravera'))?.click()); await new Promise((r) => setTimeout(r, 700)); }) },
  // Seeds recent destinations the way two earlier adds would, then opens the universal Add item.
  { name: 'add-item-recent', path: '/my-lists', steps: all(async (page) => { await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('afiyeat-demo-db-v1')); const id = d.custom_lists.find((l) => l.name === 'Drinks').id; localStorage.setItem('afiyeat:add-item:recent-destinations', JSON.stringify([`custom:${id}`, 'restaurants'])); localStorage.setItem('afiyeat:add-item:last-destination', `custom:${id}`); }); }, tap('Add item')), settle: 900 },
  { name: 'customize', path: '/my-lists', steps: all(openList('Drinks'), tap('List options'), tap('Customize list')) },
  { name: 'customize-fields', path: '/my-lists', steps: all(openList('Drinks'), tap('List options'), tap('Customize list'), async (page) => { await page.evaluate(() => [...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent?.startsWith('Fields'))?.click()); await new Promise((r) => setTimeout(r, 400)); }) },
];
