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
const all = (...steps) => async (page) => { for (const s of steps) await s(page); };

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
  { name: 'explore', path: '/explore', settle: 1500 },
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
