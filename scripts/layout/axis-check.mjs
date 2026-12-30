// Scroll-axis acceptance in real Chrome on a phone-sized touch screen (the demo build, synthetic data).
//
//   npm run build:demo && node scripts/layout/axis-check.mjs [--chrome <path>] [--shots <dir>]
//
// Every sideways row (chip and card rails) must move sideways only: it can't scroll, bounce or be pushed
// vertically, a vertical swipe on it goes to the page or sheet behind it, and choosing a chip never
// scrolls anything vertically or shifts the layout. Every vertical scroller keeps its scroll to itself
// (no chaining into the page behind). Maps keep their own gestures. This checks the browser engine's
// behaviour; WebKit's rubber-band bounce still needs the physical-iPhone rows in IPHONE_ACCEPTANCE.md.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const val = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const CHROME = val('--chrome', process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome');
const SHOTS = val('--shots', null);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../dist-demo');
if (!existsSync(path.join(ROOT, 'index.html'))) { console.error('Build the demo first: npm run build:demo'); process.exit(1); }
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json', '.bin': 'application/octet-stream' };
const server = http.createServer(async (req, res) => {
  const p = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const file = path.join(ROOT, p === '/' ? 'index.html' : p);
  try { const body = await readFile(file); res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }); res.end(body); } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;
const glArgs = process.platform === 'linux' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [];
const browser = await puppeteer.launch({ executablePath: CHROME, headless: !args.includes('--headed'), args: ['--no-sandbox', '--ignore-gpu-blocklist', ...glArgs] });

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openPage(hash, { width = 390, height = 844 } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.goto(`${BASE}?reset${hash}`, { waitUntil: 'networkidle0' });
  await page.goto(`${BASE}${hash}`, { waitUntil: 'networkidle0' });
  await sleep(900);
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (b.textContent === 'Hide') b.click(); });
  return page;
}

/** A one-finger drag with real touch events (the browser decides what scrolls). */
async function drag(page, from, to, steps = 12) {
  const cdp = await page.createCDPSession();
  const pt = (x, y) => [{ x: Math.round(x), y: Math.round(y), id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps) });
    await sleep(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(400);
  await cdp.detach();
}

// Every sideways row on the screen: anything that scrolls on x and is laid out as a row (a flex row that
// doesn't wrap, or marked .rail / .scroll-x / overflow-x-auto). A vertical scroller also computes
// overflow-x auto, so it is told apart by its layout and checked separately below.
const IS_ROW = `(el) => {
  const s = getComputedStyle(el);
  if (el.closest('[data-map], .mk-map-view, canvas')) return false;
  if (!(s.overflowX === 'auto' || s.overflowX === 'scroll') || s.display === 'none' || el.getBoundingClientRect().width === 0) return false;
  const cls = el.className.toString();
  if (/(^|\\s)(rail|scroll-x|overflow-x-auto|overflow-x-scroll)(\\s|$)/.test(cls)) return true;
  if (s.overflowY === 'hidden') return true;
  return s.display.includes('flex') && s.flexDirection.startsWith('row') && s.flexWrap === 'nowrap' && !/overflow-y-|overflow-auto/.test(cls);
}`;
const NAME = `(el) => el.getAttribute('aria-label') || el.getAttribute('data-testid') || el.getAttribute('role') ||
  (el.hasAttribute('data-radix-scroll-area-viewport') ? 'scroll-area viewport' : '') ||
  (el.tagName.toLowerCase() + '.' + el.className.toString().trim().split(/\\s+/).slice(0, 6).join('.'))`;
const ROWS = `Array.from(document.querySelectorAll('*')).filter(${IS_ROW})`;
const VERTICAL = `Array.from(document.querySelectorAll('*')).filter((el) => {
  const s = getComputedStyle(el);
  return (s.overflowY === 'auto' || s.overflowY === 'scroll') && !(${IS_ROW})(el) && el !== document.documentElement && el !== document.body && el.getBoundingClientRect().height > 0;
})`;

async function auditRows(page, label) {
  const rows = await page.evaluate(`${ROWS}.map((el, i) => { el.dataset.axisRow = String(i); const s = getComputedStyle(el); const r = el.getBoundingClientRect();
    return { i, name: (${NAME})(el), pt: parseFloat(s.paddingTop), mt: parseFloat(s.marginTop), overflowY: s.overflowY, osx: s.overscrollBehaviorX,
      sh: el.scrollHeight, ch: el.clientHeight, sw: el.scrollWidth, cw: el.clientWidth, x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, visible: r.bottom > 0 && r.top < innerHeight && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) }; })`);
  console.log(`      ${label}: ${rows.length} sideways row(s)`);
  for (const r of rows) {
    const id = `${label} › ${r.name}`;
    check(`${id}: sideways only (overflow-y hidden)`, r.overflowY === 'hidden', r.overflowY);
    check(`${id}: nothing to scroll vertically`, r.sh <= r.ch, `${r.sh} > ${r.ch}`);
    check(`${id}: a hard swipe at the end stays in the row`, r.osx === 'contain', r.osx);
    // Room added inside the row for tap halos is taken back outside it, so nothing around it moves.
    if (r.pt > 0) check(`${id}: no layout shift from its halo room`, Math.abs(r.mt + r.pt) < 0.5, `padding-top ${r.pt}, margin-top ${r.mt}`);
    if (!r.visible) continue; // off screen, or under a sheet: nothing to swipe
    // A vertical swipe that starts on the row: the row doesn't move on y.
    const before = await page.evaluate((i) => { const el = document.querySelector(`[data-axis-row="${i}"]`); return { st: el.scrollTop, top: el.getBoundingClientRect().top, kid: el.firstElementChild?.getBoundingClientRect().top ?? 0 }; }, r.i);
    await drag(page, { x: r.x, y: r.y }, { x: r.x + 4, y: r.y + 90 });
    await drag(page, { x: r.x, y: r.y }, { x: r.x - 4, y: r.y - 90 });
    const after = await page.evaluate((i) => { const el = document.querySelector(`[data-axis-row="${i}"]`); return { st: el.scrollTop, top: el.getBoundingClientRect().top, kid: el.firstElementChild?.getBoundingClientRect().top ?? 0 }; }, r.i);
    check(`${id}: a vertical swipe on it never moves its contents vertically`, after.st === 0 && Math.abs((after.kid - after.top) - (before.kid - before.top)) < 0.5, JSON.stringify({ before, after }));
    // A sideways swipe scrolls it sideways (when there is more to see).
    if (r.sw > r.cw + 8) {
      await drag(page, { x: r.x + 120, y: r.y }, { x: r.x - 120, y: r.y + 2 });
      const moved = await page.evaluate((i) => { const el = document.querySelector(`[data-axis-row="${i}"]`); return { sl: el.scrollLeft, st: el.scrollTop }; }, r.i);
      check(`${id}: a sideways swipe scrolls it sideways only`, moved.sl > 0 && moved.st === 0, JSON.stringify(moved));
      await page.evaluate((i) => { document.querySelector(`[data-axis-row="${i}"]`).scrollLeft = 0; }, r.i);
    }
  }
}

async function auditVertical(page, label) {
  const v = await page.evaluate(`${VERTICAL}.map((el) => ({ name: (${NAME})(el), osy: getComputedStyle(el).overscrollBehaviorY, sw: el.scrollWidth, cw: el.clientWidth }))`);
  for (const s of v) {
    check(`${label} › ${s.name}: vertical scroll kept to itself`, s.osy === 'contain' || s.osy === 'none', s.osy);
    check(`${label} › ${s.name}: never drifts sideways`, s.sw <= s.cw + 1, `${s.sw} > ${s.cw}`);
  }
}

// The Explore header's height at 390x844 before the fix (search field + chip row + padding).
const EXPLORE_HEADER_H = 175.890625;

// ------------------------------------------------------------------------------- Explore (the reported case)
{
  const page = await openPage('#/explore');
  await page.waitForSelector('[aria-label="What to explore"]', { timeout: 30000 });
  const layout = async () => page.evaluate(() => {
    const row = document.querySelector('[aria-label="What to explore"]');
    const header = row.closest('header');
    return { scrollY: window.scrollY, rowTop: row.getBoundingClientRect().top, rowST: row.scrollTop, rowSL: row.scrollLeft,
      headerH: header.getBoundingClientRect().height, firstChipTop: row.firstElementChild.getBoundingClientRect().top, rowH: row.clientHeight, rowSH: row.scrollHeight };
  });
  const start = await layout();
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'explore-before.png') });
  check('Explore chips: the row has no vertical overflow (tap halos fit inside it)', start.rowSH <= start.rowH, JSON.stringify(start));
  check('Explore chips: the header keeps its height (no layout shift from the fix)', Math.abs(start.headerH - EXPLORE_HEADER_H) < 0.5, `${start.headerH} vs ${EXPLORE_HEADER_H}`);
  // The reported gesture: drag down and up on the chips, then sideways.
  const row = await page.$('[aria-label="What to explore"]');
  const box = await row.boundingBox();
  await drag(page, { x: box.x + 60, y: box.y + box.height / 2 }, { x: box.x + 70, y: box.y + box.height / 2 + 140 });
  const pulled = await layout();
  check('Explore chips: pulling down on them moves nothing vertically', pulled.rowST === 0 && pulled.firstChipTop === start.firstChipTop && pulled.rowTop === start.rowTop && pulled.scrollY === 0, JSON.stringify(pulled));
  await drag(page, { x: box.x + 60, y: box.y + box.height / 2 }, { x: box.x + 50, y: box.y + box.height / 2 - 140 });
  const pushed = await layout();
  check('Explore chips: pushing up on them moves nothing vertically', pushed.rowST === 0 && pushed.firstChipTop === start.firstChipTop && pushed.rowTop === start.rowTop && pushed.scrollY === 0, JSON.stringify(pushed));
  await drag(page, { x: box.x + box.width - 40, y: box.y + box.height / 2 }, { x: box.x + 40, y: box.y + box.height / 2 + 30 });
  const swiped = await layout();
  check('Explore chips: a diagonal sideways swipe scrolls them sideways only', swiped.rowSL > 0 && swiped.rowST === 0 && swiped.firstChipTop === start.firstChipTop, JSON.stringify(swiped));
  // Choosing the last chip brings it into view sideways, without any vertical scroll or layout shift.
  const last = await page.$('[aria-label="What to explore"] > :last-child');
  await last.click();
  await sleep(600);
  const chosen = await layout();
  const lastBox = await page.evaluate(() => { const r = document.querySelector('[aria-label="What to explore"] > :last-child').getBoundingClientRect(); return { left: r.left, right: r.right }; });
  check('Explore chips: choosing the last chip scrolls it into view sideways only', chosen.rowST === 0 && chosen.scrollY === 0 && chosen.rowTop === start.rowTop && chosen.headerH === start.headerH && lastBox.right <= 390 + 1, JSON.stringify({ chosen, lastBox }));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'explore-after.png') });
  await auditRows(page, 'Explore');
  await auditVertical(page, 'Explore');
  // The map keeps its own gestures (touch-action none on its surface).
  const mapTA = await page.evaluate(() => { const m = document.querySelector('[data-testid=place-map], [data-map], .mk-map-view'); return m ? getComputedStyle(m).touchAction : 'no-map'; });
  check('Explore map: keeps its own pan and pinch (touch-action none)', mapTA === 'none' || mapTA === 'no-map', mapTA);
  await page.close();
}

// ------------------------------------------------------------------------------- the other screens with rows
for (const [label, hash] of [['Home', '#/'], ['My Lists', '#/my-lists'], ['Afiyeat Picks', '#/picks'], ['My Passport', '#/my-passport']]) {
  const page = await openPage(hash);
  await auditRows(page, label);
  await auditVertical(page, label);
  await page.close();
}

// A list with status and category chips.
{
  const page = await openPage('#/my-lists');
  const listHash = await page.evaluate(() => { const db = JSON.parse(localStorage.getItem('afiyeat-demo-db-v1') || '{}'); const l = (db.custom_lists || [])[0]; return l ? `#/my-lists/${l.id}` : null; });
  if (listHash) {
    await page.goto(`${BASE}${listHash}`, { waitUntil: 'networkidle0' });
    await sleep(800);
    await auditRows(page, 'List detail');
    await auditVertical(page, 'List detail');
    // The quick-add sheet: its category row scrolls sideways, the sheet itself vertically, and neither
    // pulls the list behind it.
    const opened = await page.evaluate(() => { const b = document.querySelector('.fixed.inset-x-0.z-40 button'); b?.click(); return !!b; });
    if (opened) {
      await page.waitForSelector('[role="dialog"]', { timeout: 10000 });
      await sleep(700);
      const behind = await page.evaluate(() => window.scrollY);
      await auditRows(page, 'Quick add sheet');
      await auditVertical(page, 'Quick add sheet');
      check('Quick add sheet: swipes inside it never scroll the list behind it', (await page.evaluate(() => window.scrollY)) === behind);
    } else check('Quick add sheet: opens', false, 'no quick-add bar');
  } else check('List detail: a list to open', false, 'none in the demo data');
  await page.close();
}

await browser.close();
server.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
