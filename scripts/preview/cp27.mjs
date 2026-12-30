// CP27 demo screenshots: Import from Google Maps (a synthetic Takeout archive) and Export to Google Maps
// (selection → Open in Google Maps). Synthetic data only; no request leaves localhost (checked).
//   npm run build:demo && node scripts/preview/cp27.mjs <out-dir>
import http from 'node:http';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import puppeteer from 'puppeteer-core';

const OUT = path.resolve(process.argv[2] ?? 'preview-shots/cp27');
const ROOT = path.resolve('dist-demo');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.bin': 'application/octet-stream' };
const server = http.createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(ROOT, p === '/' ? 'index.html' : p);
  try { res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(await readFile(file)); } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

// A synthetic Google Takeout "Saved" export (invented places; synthetic Place IDs in the documented alphabet).
const gid = (n) => `ChIJTEST${String(n).padStart(4, '0')}abcdefghij_-XYZ`;
const url = (name, n) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}${n ? `&query_place_id=${gid(n)}` : ''}`;
const csv = (rows) => `Saved places\n\nTitle,Note,URL,Tags,Comment\n${rows.map((r) => [...r, '', ''].map((c) => (/[",]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n')}\n`;
const dir = await mkdtempSafe();
const zipPath = path.join(dir, 'takeout-synthetic.zip');
await writeFile(zipPath, zipSync({
  'Takeout/Saved/Want to go.csv': strToU8(csv([
    ['Lantern Noodle House', 'Hand-pulled noodles, go early', url('Lantern Noodle House, Chicago', 1)],
    ['Harbor Taqueria', '', url('Harbor Taqueria, Chicago', 2)],
    ['Juniper & Rye', 'Brunch', 'https://www.google.com/maps/place/Juniper+%26+Rye/@41.89,-87.63,17z'],
    ['Café Mirabelle', 'Le croissant', url('Café Mirabelle, Paris', 3)],
    ['Sakura Kissa', '', url('Sakura Kissa, Kyoto', 4)],
  ])),
  'Takeout/Saved/Favorites.csv': strToU8(csv([
    ['Lantern Noodle House', '', url('Lantern Noodle House, Chicago', 1)],
    ['Blue Door Bakery', 'Cardamom buns', url('Blue Door Bakery', 5)],
  ])),
  'Takeout/Saved/Travel plans.csv': strToU8(csv([['Old Harbour Lighthouse', '', url('Old Harbour Lighthouse', 6)]])),
  'Takeout/Mail/All mail.mbox': strToU8('not read'),
}));
// A large synthetic export (five ~3.5 MB lists, ~17 MB decompressed) to check the screen stays responsive.
const bigPath = path.join(dir, 'takeout-large.zip');
{
  const files = {};
  for (let f = 0; f < 5; f++) {
    const rows = [];
    for (let i = 0; i < 28_000; i++) rows.push([`Big place ${f}-${i}`, 'note '.repeat(12), url(`Big place ${f}-${i}`)]);
    files[`Takeout/Saved/Big ${f}.csv`] = strToU8(csv(rows));
  }
  await writeFile(bigPath, zipSync(files, { level: 6 }));
}
async function mkdtempSafe() { const d = path.join(os.tmpdir(), `cp27-${process.pid}`); await mkdir(d, { recursive: true }); return d; }

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
await mkdir(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const page = await browser.newPage();
page.setDefaultTimeout(12000);
page.on('pageerror', (e) => errors.push(e.message));
const workers = [];
page.on('workercreated', (w) => workers.push(w.url()));
await page.setRequestInterception(true);
page.on('request', (r) => {
  const u = r.url();
  if (u.startsWith(origin) || /^(data|blob):/.test(u)) void r.continue();
  else { errors.push(`EXTERNAL ${u}`); void r.abort(); }
});
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const shot = async (name) => { await page.evaluate(() => document.fonts.ready.then(() => true)); await sleep(250); await page.screenshot({ path: path.join(OUT, `${name}.png`) }); };
const clickText = (text, sel = 'button,[role=radio],a,[role=menuitem]') => page.evaluate((t, s) => {
  const el = [...document.querySelectorAll(s)].find((b) => b.textContent?.trim() === t);
  el?.click();
  return !!el;
}, text, sel);
const waitText = (t) => page.waitForFunction((x) => document.body.innerText.includes(x), {}, t);
const scrollTo = (sel) => page.evaluate((s) => document.querySelector(s)?.scrollIntoView({ block: 'start', behavior: 'instant' }), sel);

try {
  // ---- Google Maps → Afiyeat
  await page.goto(`${origin}/index.html?reset#/my-lists?import=google`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-testid=google-import-input]');
  await shot('01-import-google-input');
  const input = await page.$('input[aria-label="Choose the Google Takeout file"]');
  await input.uploadFile(zipPath);
  await page.waitForSelector('[data-testid=import-google-lists]');
  assert.ok(workers.some((u) => /takeout\.worker/.test(u)), 'the archive is read in a worker');
  assert.ok(await page.evaluate(() => document.body.innerText.includes('other file in the archive wasn’t opened')));
  console.log('PASS: archive read in a Web Worker; the file outside Saved reported, not opened');
  await shot('02-import-choose-lists');
  assert.ok(await clickText('Review 8 places'));
  await page.waitForSelector('[data-testid=import-review]');
  assert.ok(await clickText('🍽️Restaurants') || await page.evaluate(() => { const r = [...document.querySelectorAll('[role=radio]')].find((b) => /Restaurants/.test(b.textContent)); r?.click(); return !!r; }));
  await waitText('Import into');
  await sleep(600);
  await shot('03-import-review-top');
  await scrollTo('[data-testid=import-google-options]');
  await shot('04-import-review-options');
  await page.type('input[aria-label="Search places"]', 'lantern');
  await sleep(200);
  await scrollTo('[data-testid=import-google-filter]');
  await shot('05-import-review-search');
  await page.evaluate(() => { const i = document.querySelector('input[aria-label="Search places"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, ''); i.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForFunction(() => /Import \d+ items/.test(document.body.innerText));
  const importLabel = await page.evaluate(() => document.body.innerText.match(/Import \d+ items/)[0]);
  assert.ok(await clickText(importLabel));
  await page.waitForSelector('[data-testid=import-result]');
  await waitText('imported');
  await shot('06-import-result');
  const db = await page.evaluate(() => JSON.parse(localStorage.getItem('afiyeat-demo-db-v1')));
  const list = db.custom_lists.find((l) => l.name === 'Restaurants to try' && db.custom_list_items.some((i) => i.list_id === l.id && i.name === 'Harbor Taqueria'));
  assert.ok(list, 'new list');
  const items = db.custom_list_items.filter((i) => i.list_id === list.id);
  assert.equal(items.length, 7); // 8 places, the second Lantern Noodle House skipped as a repeat
  const settings = db.custom_list_owner_settings.find((s) => s.list_id === list.id);
  assert.ok(settings.fields.some((f) => f.key === 'c_google_maps'));
  const links = db.custom_list_item_owner_values.filter((v) => v.list_id === list.id && v.values.c_google_maps);
  assert.equal(links.length, 7);
  assert.ok(items.every((i) => !i.notes), 'no notes unless chosen');
  console.log(`PASS: imported ${items.length} places with ${links.length} Google Maps links, no notes, wish status`);

  // ---- Afiyeat → Google Maps
  assert.ok(await clickText('Open the list'));
  await page.waitForFunction(() => location.hash.startsWith('#/my-lists/'));
  await sleep(800);
  await page.evaluate(() => document.querySelector('button[aria-label="List options"]')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' })));
  await sleep(300);
  await page.waitForFunction(() => [...document.querySelectorAll('[role=menuitem]')].some((m) => m.textContent.includes('Export to Google Maps')));
  await shot('07-list-menu-export');
  assert.ok(await page.evaluate(() => { const m = [...document.querySelectorAll('[role=menuitem]')].find((x) => x.textContent.includes('Export to Google Maps')); m?.click(); return !!m; }));
  await waitText('7 selected');
  await shot('08-export-selection');
  assert.ok(await clickText('Open in Google Maps'));
  await page.waitForSelector('[data-testid=google-export]');
  await waitText('Places Google can identify');
  await shot('09-export-dialog');
  const hrefs = await page.$$eval('[data-testid=google-export-link]', (as) => as.map((a) => a.href));
  assert.ok(hrefs.some((h) => h.includes('map_action=shortlist')));
  assert.ok(hrefs.every((h) => h.startsWith('https://www.google.com/maps/')));
  console.log(`PASS: export dialog with ${hrefs.length} Google links`);
  await page.evaluate(() => document.querySelector('[data-testid=google-export]')?.scrollTo(0, 9999));
  await sleep(200);
  await shot('10-export-dialog-bottom');

  // My Restaurants (places added in Afiyeat, no Google identifiers): every place is a search to check.
  await page.goto(`${origin}/index.html#/my-list`, { waitUntil: 'networkidle0' });
  await sleep(800);
  assert.ok(await clickText('Select'));
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => /^Select All \(\d+\)$/.test(b.textContent.trim())));
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /^Select All \(\d+\)$/.test(b.textContent.trim())).click());
  await sleep(300);
  assert.ok(await clickText('Open in Google Maps'));
  await page.waitForSelector('[data-testid=google-export]');
  await waitText('Check these in Google Maps');
  await shot('11-export-my-restaurants-to-check');
  const searches = await page.$$eval('[data-testid=google-export-link]', (as) => as.map((a) => a.href));
  assert.ok(searches.length > 0 && searches.every((h) => h.startsWith('https://www.google.com/maps/search/?api=1&query=')));
  console.log(`PASS: My Restaurants export: ${searches.length} search links, none dropped`);

  // Responsiveness: while the large archive is read (in the worker), frames keep coming.
  await page.goto(`${origin}/index.html?reset#/my-lists?import=google`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-testid=google-import-input]');
  await page.evaluate(() => { window.__gaps = []; let last = performance.now(); const tick = (t) => { window.__gaps.push(t - last); last = t; if (!window.__stopFrames) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  const started = Date.now();
  await (await page.$('input[aria-label="Choose the Google Takeout file"]')).uploadFile(bigPath);
  await page.waitForSelector('[data-testid=import-google-lists]', { timeout: 60000 });
  const took = Date.now() - started;
  const worst = await page.evaluate(() => { window.__stopFrames = true; return Math.max(...window.__gaps); });
  console.log(`PASS: large archive (5 lists, ~17 MB) read in ${took} ms; longest frame gap ${Math.round(worst)} ms`);
  assert.ok(worst < 250, `UI blocked for ${worst} ms`);
} finally {
  await browser.close();
  server.close();
  await rm(dir, { recursive: true, force: true });
}
const external = errors.filter((e) => e.startsWith('EXTERNAL'));
console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no page errors');
assert.equal(external.length, 0);
