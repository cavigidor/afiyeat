#!/usr/bin/env node
// Run against a local demo-mode preview, using fixture data only.
// node scripts/preview/cp24.mjs http://127.0.0.1:4181 /path/to/screenshots
import assert from 'node:assert/strict';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:4181').origin;
assert.match(origin, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const output = path.resolve(process.argv[3] ?? 'screenshots/cp24');
const chrome = process.env.CHROME_PATH ?? (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome');
await mkdir(output, { recursive: true });
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
page.setDefaultTimeout(12000);
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await browser.defaultBrowserContext().overridePermissions(origin, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
await page.setRequestInterception(true);
page.on('request', (request) => {
  if (request.url().startsWith(origin) || /^(data|blob):/.test(request.url())) void request.continue();
  else void request.abort();
});
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: output });
const button = (label) => page.locator(`::-p-aria(${label}[role="button"])`);
const shot = async (name) => {
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.screenshot({ path: path.join(output, `${name}.png`) });
};
const dialogClosed = () => page.waitForSelector('[role="dialog"]', { hidden: true });
const settled = async (text) => page.waitForFunction((label) => document.body.innerText.includes(label), {}, text);
const selectScope = (value) => page.select('select[aria-label="Selection scope"], #bulk-status-scope', value);

try {
  await page.goto(`${origin}/?reset&cp24#/my-list`, { waitUntil: 'networkidle0' });
  await button('Location').click();
  await page.locator('input[aria-label="Filter by location"]').fill('Manhattan');
  await settled('25 matches across statuses');
  await shot('00-manhattan-filter');
  await button('Select').click();
  await selectScope('all');
  await button('Select All (25)').click();
  assert.equal(await page.$$eval('section[aria-label="Select list items"] input:checked', (rows) => rows.length), 25);
  const checks = await page.$$('section[aria-label="Select list items"] input[type="checkbox"]');
  await checks[0].evaluate((input) => input.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await checks[0].click();
  await checks[1].focus();
  await page.keyboard.press('Space');
  await checks[2].focus();
  await page.keyboard.press('Space');
  await settled('22 selected');
  console.log('PASS: Manhattan 25 → 22 with mouse and keyboard');
  const names = await page.$$eval('section[aria-label="Select list items"] input:checked', (rows) =>
    rows.map((row) => row.parentElement.querySelector('span').firstChild.textContent));
  assert.equal(names.length, 22);
  await page.$eval('section[aria-label="Select list items"]', (node) => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await shot('01-manhattan-selection');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);

  await button('Share').click();
  await page.waitForSelector('section[aria-label="Document preview"] li');
  assert.deepEqual(await page.$$eval('section[aria-label="Document preview"] li', (rows) => rows.map((row) => row.firstChild.textContent)), names);
  assert.doesNotMatch(await page.$eval('section[aria-label="Document preview"]', (node) => node.innerText), /Private demo reservation|Sample Street/);
  await shot('02-document-preview');
  await button('Copy as formatted text').click();
  await page.waitForFunction(() => document.body.innerText.includes('Formatted text copied') || !!document.querySelector('[role="dialog"] textarea'));
  const copied = await page.evaluate(async () => document.querySelector('[role="dialog"] textarea')?.value ?? await navigator.clipboard.readText());
  assert.equal(copied.split('\n').filter((line) => /^\d+\. /.test(line)).length, 22);
  await button('Download PDF').click();
  for (let i = 0; i < 60 && !(await readdir(output)).includes('My Restaurants.pdf'); i++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const pdf = await readFile(path.join(output, 'My Restaurants.pdf'));
  console.log('PASS: PDF downloaded and formatted text verified');
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  await button('Close').click();
  await dialogClosed();

  await button('Create shared list').click();
  await page.waitForSelector('[role="dialog"]');
  await page.locator('[role="dialog"] input[placeholder="NYC Food Trip"]').fill('NYC Food Trip');
  await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"] option')].some((option) => option.textContent === 'Alex'));
  const friend = await page.$eval('[role="dialog"] select option:nth-child(2)', (option) => option.value);
  await page.select('[role="dialog"] select', friend);
  await button('Review 22 items').click();
  await settled('NYC Food Trip · with Alex');
  await shot('03-create-review');
  await button('Confirm and create').click();
  await settled('22 added · 0 already present · 0 unavailable');
  console.log('PASS: created the shared list');
  await shot('04-created');
  await page.locator('[role="dialog"] ::-p-aria(Done[role="button"])').click();
  await dialogClosed();

  await button('Add to shared list').click();
  await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"] option')].some((option) => option.textContent.startsWith('Date nights')));
  const target = await page.$$eval('[role="dialog"] option', (options) => options.find((option) => option.textContent.startsWith('Date nights')).value);
  await page.select('[role="dialog"] select', target);
  await button('Review 22 items').click();
  await button('Confirm and add').click();
  await settled('22 added · 0 already present · 0 unavailable');
  await shot('05-add-existing');
  await page.locator('[role="dialog"] ::-p-aria(Done[role="button"])').click();
  await dialogClosed();

  const data = await page.evaluate(() => JSON.parse(localStorage.getItem('afiyeat-demo-db-v1')));
  const newList = data.shared_lists.find((entry) => entry.name === 'NYC Food Trip');
  assert.deepEqual(data.shared_list_items.filter((entry) => entry.list_id === newList.id).map((row) => row.name).sort(), [...names].sort());
  assert.equal(data.shared_list_items.filter((entry) => entry.list_id === target).length, 25);
  assert.equal(data.restaurants.filter((entry) => entry.id.startsWith('cp24-restaurant-')).length, 25);

  await button('Add to shared list').click();
  await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"] option')].some((option) => option.textContent.startsWith('Date nights')));
  await page.select('[role="dialog"] select', target);
  await button('Review 22 items').click();
  await button('Confirm and add').click();
  await settled('0 added · 22 already present · 0 unavailable');
  await page.locator('[role="dialog"] ::-p-aria(Done[role="button"])').click();
  await dialogClosed();
  await button('Create shared list').click();
  await page.locator('[role="dialog"] input[placeholder="NYC Food Trip"]').fill('Changed after review');
  await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"] option')].some((option) => option.textContent === 'Alex'));
  await page.select('[role="dialog"] select', friend);
  await button('Review 22 items').click();
  await settled('Changed after review · with Alex');
  await page.evaluate((name) => window.__qaCp24Rename(name, 'New unreviewed name'), names[0]);
  assert.equal(await page.$eval('[role="dialog"] ol li', (row) => row.firstChild.textContent), names[0]);
  await button('Confirm and create').click();
  await settled('The selection or list settings changed.');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('afiyeat-demo-db-v1')).shared_lists.some((list) => list.name === 'Changed after review')), false);
  await shot('07-review-required');
  await button('Review updated selection').click();
  await button('Review 22 items').click();
  await settled('New unreviewed name');
  await button('Close').click();
  await dialogClosed();
  console.log('PASS: changed items require an updated review before copying');

  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.setViewport({ width: 320, height: 750, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await shot('06-narrow-dark');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.locator('input[aria-label="Filter by location"]').fill('Brooklyn');
  await settled('1 match across statuses');
  assert.equal(await page.$$eval('section[aria-label="Select list items"] input:checked', (rows) => rows.length), 0);
  await page.goto(`${origin}/#/my-lists/shared/${newList.id}`, { waitUntil: 'networkidle0' });
  await button('Select').click();
  await button('Select All (22)').click();
  await button('Share').click();
  await page.waitForSelector('section[aria-label="Document preview"]');
  await page.evaluate(() => window.__qaMembership(false));
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]') && !document.body.innerText.includes('NYC Food Trip'));
  console.log('PASS: shared export closes on membership revocation');
  assert.deepEqual(errors, []);
  console.log('PASS: 25 Manhattan matches, keyboard deselection to 22, private preview, downloaded PDF and copied text, exact creation and add, duplicate reporting, source preserved, filter reset, mobile and dark mode.');
} catch (error) {
  console.error('Demo failed at', await page.url(), (await page.evaluate(() => document.body.innerText.slice(0, 850))));
  await shot('browser-failure').catch(() => undefined);
  console.error('Dialog:', await page.evaluate(() => document.querySelector('[role="dialog"]')?.innerText));
  throw error;
} finally {
  await browser.close();
}
