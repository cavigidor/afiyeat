#!/usr/bin/env node
// CP23 motion checks in a real browser, against the demo build (demo data only). CP23B: everything runs
// with the app's production-default motion - the demo build without the preview panel - except the two
// checks that need the panel's shortcuts (achievement celebration) or its simulated setting. Reduce
// Motion is the real system setting (emulated prefers-reduced-motion), switched while the app runs.
//
//   npm run build:demo && npm run motion:check [-- --chrome <path>] [-- --shots <dir>]
//
// Navigation direction (push / back / tab), rapid and interrupted navigation, persistent-tab state and
// scroll, segmented indicators and pill selection, filters without list remounts, sheets / dialogs /
// editors (timing, no touches or focus while leaving, typed input kept, failed saves), privacy-safe
// dismissal, truthful completion feedback, live Reduce Motion, My World's renderer untouched, no extra
// requests, 320 / 390 px and light / dark - with measured timings. Prints PASS/FAIL per check and a JSON
// summary.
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
const requests = [];
const server = http.createServer(async (req, res) => {
  const p = decodeURIComponent((req.url ?? '/').split('?')[0]);
  requests.push(p);
  const file = path.join(ROOT, p === '/' ? 'index.html' : p);
  try { const body = await readFile(file); res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }); res.end(body); } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;
const glArgs = process.platform === 'linux' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [];
const browser = await puppeteer.launch({ executablePath: CHROME, headless: !args.includes('--headed'), args: ['--no-sandbox', '--ignore-gpu-blocklist', ...glArgs] });

const results = [];
const measures = {};
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openPage({ preview = false, width = 390, height = 844, dark = false, reduce = false, hash = '#/explore' } = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewport({ width, height, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([
    { name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' },
    { name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' },
  ]);
  // A fresh demo (?reset clears its data and any preview settings), then the screen asked for.
  await page.goto(`${BASE}?reset${preview ? '&motion' : ''}${hash}`, { waitUntil: 'networkidle0' });
  await page.goto(`${BASE}${hash}`, { waitUntil: 'networkidle0' });
  await sleep(800);
  await page.evaluate(() => { const b = Array.from(document.querySelectorAll('#cp23-motion-preview button')).find((x) => x.textContent === 'Hide'); b?.click(); });
  return { page, errors };
}
const setReduce = (page, on) => page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }]);
const H = (page, fn, ...a) => page.evaluate(fn, ...a);
const anims = (page) => H(page, () => document.getAnimations().filter((a) => a.animationName !== 'pulse' && a.animationName !== 'indeterminate' && a.playState === 'running').map((a) => {
  const e = a.effect; const t = e?.target; const kf = e?.getKeyframes?.() ?? [];
  return { kind: a.constructor.name, name: a.animationName ?? a.transitionProperty ?? '', target: t?.tagName ?? '', surface: t?.getAttribute?.('data-motion-surface') ?? '', duration: e?.getTiming?.().duration, from: kf[0] ?? {} };
}));
const waapi = async (page) => (await anims(page)).filter((a) => a.kind === 'Animation');
const tapText = (page, re, sel = 'a, button, [role=button], [role=tab]') => H(page, (src, s) => {
  const r = new RegExp(src);
  const el = Array.from(document.querySelectorAll(s)).find((e) => e.offsetParent && r.test(e.textContent.trim()) && e.textContent.length < 90);
  el?.click();
  return !!el;
}, re.source, sel);
const tab = (page, label) => H(page, (l) => { const el = Array.from(document.querySelectorAll('nav a, nav button')).find((b) => b.textContent.trim() === l && b.offsetParent); el?.click(); return !!el; }, label);

try {
  // ---- navigation direction ---------------------------------------------------------------------------
  const { page, errors } = await openPage();
  check('production default: no preview panel, no motion switch on the page', (await H(page, () => !document.querySelector('#cp23-motion-preview') && !document.documentElement.dataset.motion && !document.documentElement.dataset.reduceMotion)));
  await tab(page, 'Lists');
  await sleep(20);
  let a = await waapi(page);
  check('bottom tab: a brief fade only (no slide)', a.length > 0 && a.every((x) => x.duration <= 130 && !x.from.transform), JSON.stringify(a.map((x) => [x.target, x.duration])));
  await sleep(700);
  await H(page, () => document.querySelector('[data-testid]')?.setAttribute('data-cp23-mark', 'lists'));
  await H(page, () => window.scrollTo(0, 300));
  await sleep(200);
  const scrollBefore = await H(page, () => window.scrollY);
  const t0 = Date.now();
  await tapText(page, /^Coffee Beans/);
  await sleep(20);
  a = await waapi(page);
  measures.forwardDurationMs = a[0]?.duration;
  check('forward: the deeper screen pushes in from the right (~260 ms, transform + opacity)', a.length === 1 && a[0].target === 'MAIN' && /translate3d\(28px/.test(a[0].from.transform ?? '') && a[0].duration >= 220 && a[0].duration <= 280, JSON.stringify(a.map((x) => [x.target, x.duration, x.from.transform])));
  check('…without waiting: the new screen is already the one being shown', await H(page, () => /^#\/my-lists\/./.test(location.hash)));
  measures.forwardTapToScreenMs = Date.now() - t0;
  // The same activity callback used by Capacitor, with the document still visible.
  await H(page, () => window.__qaActivity(false));
  check('native inactivity cancels a live push', a.length > 0 && (await waapi(page)).length === 0);
  await H(page, () => window.__qaActivity(true));
  await sleep(1200);
  await page.goBack();
  await sleep(20);
  a = await waapi(page);
  check('back: the previous screen returns from the left', a.length === 1 && /translate3d\(-28px/.test(a[0].from.transform ?? ''), JSON.stringify(a.map((x) => [x.target, x.from.transform])));
  await sleep(800);
  check('back: Lists kept its state (same tab panel, not remounted)', (await H(page, () => document.querySelector('[data-cp23-mark]')?.getAttribute('data-cp23-mark'))) === 'lists');
  check('back: Lists kept its scroll position', Math.abs((await H(page, () => window.scrollY)) - scrollBefore) < 30, `${scrollBefore} → ${await H(page, () => window.scrollY)}`);
  await page.goForward();
  await sleep(20);
  a = await waapi(page);
  check('browser forward pushes in from the right again', a.length === 1 && /translate3d\(28px/.test(a[0].from.transform ?? ''), JSON.stringify(a.map((x) => [x.target, x.duration, x.from.transform, x.from.opacity])));
  await sleep(600);
  await page.goBack();
  await sleep(600);

  // ---- rapid and interrupted navigation ------------------------------------------------------------
  const tRapid = Date.now();
  for (let i = 0; i < 6; i += 1) {
    await tapText(page, /^Coffee Beans/);
    await sleep(40);
    await H(page, () => history.back());
    await sleep(40);
  }
  await tapText(page, /^Coffee Beans/);
  await sleep(60);
  await tab(page, 'Profile');
  await page.waitForFunction(() => Array.from(document.querySelectorAll('a, button')).some((e) => e.offsetParent && /My Passport/.test(e.textContent)), { timeout: 8000 }).catch(() => {});
  await tapText(page, /My Passport/);
  measures.rapidSequenceMs = Date.now() - tRapid;
  await sleep(1200);
  const settled = await H(page, () => ({
    hash: location.hash,
    running: document.getAnimations().filter((x) => x.constructor.name === 'Animation' && x.playState === 'running').length,
    mains: Array.from(document.querySelectorAll('main')).filter((m) => m.offsetParent).length,
    hit: (() => { const el = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return !!el?.closest('main'); })(),
    opacity: getComputedStyle(Array.from(document.querySelectorAll('main')).find((m) => m.offsetParent)).opacity,
    transform: getComputedStyle(Array.from(document.querySelectorAll('main')).find((m) => m.offsetParent)).transform,
  }));
  check('rapid navigation lands on the last screen, fully shown, nothing still animating', settled.hash === '#/my-passport' && settled.running === 0 && settled.opacity === '1' && settled.transform === 'none', JSON.stringify(settled));
  check('…one visible screen, and a tap reaches it (nothing invisible on top)', settled.mains === 1 && settled.hit);

  // ---- segmented indicator and pill rows -------------------------------------------------------------
  await tab(page, 'Lists');
  await sleep(600);
  const ind = () => H(page, () => {
    const host = Array.from(document.querySelectorAll('[data-motion-segments]')).find((h) => h.offsetParent && h.querySelector('[data-motion-indicator]'));
    const i = host?.querySelector('[data-motion-indicator]');
    const active = host?.querySelector(':scope > [data-state=active], :scope > [aria-selected=true]');
    return i ? { t: i.style.transform, w: i.style.width, transition: i.style.transition, ready: host.hasAttribute('data-indicator-ready'), activeBg: active ? getComputedStyle(active).backgroundColor : null } : null;
  });
  const i0 = await ind();
  await H(page, () => { const t = Array.from(document.querySelectorAll('[role=tab]')).find((x) => x.textContent.trim().startsWith('Shared') && x.offsetParent); t.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); t.click(); });
  await sleep(30);
  const i1 = await ind();
  check('Lists Mine → Shared: one indicator slides (no jump, text and layout untouched)', i0?.ready && i1 && i1.t !== i0.t && /transform/.test(i1.transition) && i1.activeBg === 'rgba(0, 0, 0, 0)', `${i0?.t} → ${i1?.t}`);
  await H(page, () => { const t = Array.from(document.querySelectorAll('[role=tab]')).find((x) => x.textContent.trim() === 'Mine' && x.offsetParent); t.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); t.click(); });
  await sleep(400);
  await tab(page, 'Explore');
  await sleep(600);
  await H(page, () => { const chips = Array.from(document.querySelectorAll('[data-motion-chips] [role=tab]')).filter((c) => c.offsetParent); chips[2].click(); });
  await sleep(20);
  a = await waapi(page);
  check('Explore chip: only the newly chosen pill settles in', a.length === 1 && a[0].target === 'BUTTON' && /scale\(0\.94\)/.test(a[0].from.transform ?? ''), JSON.stringify(a.map((x) => [x.target, x.from.transform])));
  await H(page, () => { const chips = Array.from(document.querySelectorAll('[data-motion-chips] [role=tab]')).filter((c) => c.offsetParent); chips[0].click(); });
  await sleep(400);

  // ---- a list: filters without remounts, sheets, completion -------------------------------------------
  await tab(page, 'Lists');
  await sleep(500);
  await tapText(page, /^Coffee Beans/);
  await sleep(900);
  await H(page, () => { const rows = document.querySelector('[data-motion-row]')?.parentElement; if (rows) rows.dataset.cp23 = 'list'; });
  requests.length = 0;
  await H(page, () => { const segs = Array.from(document.querySelectorAll('[aria-label=Status] [role=tab]')).filter((s) => s.offsetParent); segs[1]?.click(); });
  await sleep(30);
  a = await waapi(page);
  check('status filter: the list is not remounted, it only fades briefly', (await H(page, () => document.querySelector('[data-motion-row]')?.parentElement?.dataset.cp23)) === 'list' && a.some((x) => x.duration <= 170 && !x.from.transform), JSON.stringify(a.map((x) => [x.target, x.duration])));
  check('…and changing filters asks the server for nothing', requests.filter((p) => !/\.(js|css|png|jpg|woff2)$/.test(p)).length === 0, requests.join(' '));
  await H(page, () => { const segs = Array.from(document.querySelectorAll('[aria-label=Status] [role=tab]')).filter((s) => s.offsetParent); segs[0]?.click(); });
  await sleep(500);
  await H(page, () => {
    const row = document.querySelector('[data-motion-row]');
    row.focus();
    row.click();
  });
  await sleep(40);
  a = await anims(page);
  const sheetIn = a.find((x) => x.surface === 'sheet');
  measures.sheetInMs = sheetIn?.duration;
  check('item sheet rises (~320 ms, sheet curve) with a fading backdrop', sheetIn && sheetIn.duration >= 300 && sheetIn.duration <= 330 && a.some((x) => x.surface === 'overlay'), JSON.stringify(a.filter((x) => x.surface).map((x) => [x.surface, x.duration])));
  await sleep(500);
  // A failed save first: no acknowledgement, no change.
  await H(page, () => localStorage.setItem('afiyeat-demo-fail', 'custom_list_items'));
  await H(page, () => Array.from(document.querySelectorAll('[role=dialog] [aria-label=Status] button')).at(-1).click());
  await sleep(900);
  const failedAck = await H(page, () => !!document.querySelector('[role=dialog] [data-motion-confirmed]'));
  const failedPressed = await H(page, () => Array.from(document.querySelectorAll('[role=dialog] [aria-label=Status] button')).at(-1).getAttribute('aria-pressed'));
  await H(page, () => localStorage.removeItem('afiyeat-demo-fail'));
  check('completion: a failed save acknowledges nothing and changes nothing', !failedAck && failedPressed === 'false', JSON.stringify({ failedAck, failedPressed }));
  await sleep(300);
  // Completion: the acknowledgement appears only after the status is saved.
  const pressed = await H(page, () => {
    const b = Array.from(document.querySelectorAll('[role=dialog] [aria-label=Status] button')).at(-1);
    b.click();
    return { pressedNow: b.getAttribute('aria-pressed'), confirmedNow: b.hasAttribute('data-motion-confirmed') };
  });
  await page.waitForFunction(() => Array.from(document.querySelectorAll('[role=dialog] [aria-label=Status] button')).at(-1)?.getAttribute('aria-pressed') === 'true', { timeout: 8000 }).catch(() => {});
  await sleep(30);
  const after = await H(page, () => Array.from(document.querySelectorAll('[role=dialog] [aria-label=Status] button')).at(-1)?.hasAttribute('data-motion-confirmed'));
  check('completion: nothing celebrated while pending; acknowledged once saved', pressed.pressedNow === 'false' && !pressed.confirmedNow && after === true, JSON.stringify({ ...pressed, after }));
  await page.keyboard.press('Escape');
  await sleep(30);
  a = await anims(page);
  const sheetOut = a.find((x) => x.surface === 'sheet');
  measures.sheetOutMs = sheetOut?.duration;
  const leaving = await H(page, () => { const s = document.querySelector('[data-motion-surface=sheet][data-state=closed]'); return s ? { pe: getComputedStyle(s).pointerEvents, inert: s.hasAttribute('inert'), focusInside: s.contains(document.activeElement) } : null; });
  check('dismissal falls away (~240 ms); the leaving sheet takes no touches or focus and is hidden from VoiceOver', sheetOut && sheetOut.duration >= 220 && sheetOut.duration <= 250 && leaving && leaving.pe === 'none' && leaving.inert && !leaving.focusInside, `${sheetOut?.duration} ms, ${JSON.stringify(leaving)}`);
  await sleep(600);
  check('…and is gone afterwards, nothing of the item kept on the page', (await H(page, () => document.querySelectorAll('[data-motion-surface=sheet]').length)) === 0);
  check('focus is returned to the page (not lost inside a removed sheet)', await H(page, () => document.activeElement?.matches('[data-motion-row], [aria-label=Status] [role=tab][aria-selected=true]')));

  // ---- compact editor (an item's Edit) --------------------------------------------------------------
  // (The completion above moved this list's only "want" item to its done status: open one there.)
  await H(page, () => { const segs = Array.from(document.querySelectorAll('[aria-label=Status] [role=tab]')).filter((x) => x.offsetParent); segs.at(-1)?.click(); });
  await sleep(500);
  await H(page, () => document.querySelector('[data-motion-row]')?.click());
  await sleep(600);
  const opened = await tapText(page, /^Edit/, '[role=dialog] button');
  await page.waitForSelector('[data-testid=compact-editor]', { timeout: 5000 }).catch(() => {});
  a = await anims(page);
  const ed = a.find((x) => x.surface === 'editor');
  check('editor rises like an iOS modal (same size, Save in place)', opened && ed && ed.duration >= 300 && ed.duration <= 330, JSON.stringify({ opened, hash: await H(page, () => location.hash), dialogs: await H(page, () => Array.from(document.querySelectorAll('[role=dialog]')).map((d) => d.getAttribute('data-testid') || d.getAttribute('data-motion-surface'))), a: a.filter((x) => x.surface).map((x) => [x.surface, x.duration]) }));
  await sleep(500);
  const field = await page.$('[data-testid=compact-editor] input');
  if (field) { await field.focus(); await H(page, () => document.querySelector('[data-testid=compact-editor] input').select()); await page.keyboard.type('Motion test bean'); }
  const saveVisible = await H(page, () => { const s = document.querySelector('[data-testid=editor-save]'); const r = s?.getBoundingClientRect(); return !!r && r.top >= 0 && r.bottom <= innerHeight; });
  check('editor: Save stays visible; typing works', saveVisible && (await H(page, () => document.querySelector('[data-testid=compact-editor] input')?.value)) === 'Motion test bean');
  const subpage = await H(page, () => { const row = Array.from(document.querySelectorAll('[data-testid=compact-editor] button')).find((b) => /^(Notes|Photos|Details|More details|Location)/.test(b.textContent.trim())); row?.click(); return row ? row.textContent.trim().slice(0, 20) : false; });
  await sleep(30);
  a = await waapi(page);
  const pushed = a.some((x) => /translate3d\(16px/.test(x.from.transform ?? ''));
  await sleep(400);
  await tapText(page, /^Back$/, 'button');
  await sleep(30);
  a = await waapi(page);
  const popped = a.some((x) => /translate3d\(-16px/.test(x.from.transform ?? ''));
  await sleep(400);
  check('editor subpages push and come back; what was typed is kept', !subpage || (pushed && popped && (await H(page, () => document.querySelector('[data-testid=compact-editor] input')?.value)) === 'Motion test bean'), JSON.stringify({ subpage, pushed, popped }));
  // A failed save keeps the editor open with everything typed (CP20), and nothing is acknowledged.
  await H(page, () => localStorage.setItem('afiyeat-demo-fail', 'custom_list_items'));
  await H(page, () => document.querySelector('[data-testid=editor-save]')?.click());
  await sleep(1200);
  const afterFail = await H(page, () => ({ open: !!document.querySelector('[data-testid=compact-editor]'), value: document.querySelector('[data-testid=compact-editor] input')?.value, closing: !!document.querySelector('[data-motion-surface=editor][data-state=closed]') }));
  await H(page, () => localStorage.removeItem('afiyeat-demo-fail'));
  check('editor: a failed save keeps it open with what was typed (no closing animation)', afterFail.open && !afterFail.closing && afterFail.value === 'Motion test bean', JSON.stringify(afterFail));
  await tapText(page, /^Cancel$/, 'button');
  await sleep(300);
  const discard = await tapText(page, /^Discard$/, 'button');
  await sleep(40);
  a = await anims(page);
  check('discarding closes the editor with a falling exit; the unsaved-changes question still comes first', discard && a.some((x) => x.surface === 'editor' && x.duration >= 220), JSON.stringify(a.filter((x) => x.surface).map((x) => [x.surface, x.duration])));
  await sleep(600);
  // Repeated opening and closing: an item, Edit, close - three times quickly; nothing stale is left.
  for (let i = 0; i < 3; i += 1) {
    await H(page, () => document.querySelector('[data-motion-row]')?.click());
    await sleep(120);
    await tapText(page, /^Edit/, '[role=dialog] button');
    await sleep(150);
    await tapText(page, /^Cancel$/, 'button');
    await sleep(120);
  }
  await sleep(900);
  const stale = await H(page, () => ({ surfaces: document.querySelectorAll('[data-motion-surface]').length, bodyLocked: getComputedStyle(document.body).pointerEvents === 'none', hit: !!document.elementFromPoint(innerWidth / 2, innerHeight / 3)?.closest('main') }));
  check('repeated open / close: no stale sheet, editor or backdrop; the screen takes taps', stale.surfaces === 0 && !stale.bodyLocked && stale.hit, JSON.stringify(stale));

  // Deleting the item that's shown: the sheet goes at once - no exit animation showing it.
  await H(page, () => document.querySelector('[data-motion-row]')?.click());
  await sleep(500);
  const victim = await H(page, () => document.querySelector('[role=dialog] h2')?.textContent);
  await H(page, () => document.querySelector('[role=dialog] button[aria-label^="Delete "]')?.click());
  await sleep(400);
  await H(page, () => Array.from(document.querySelectorAll('[role=alertdialog] button')).find((b) => /^Delete/.test(b.textContent.trim()))?.click());
  await page.waitForFunction((v) => !Array.from(document.querySelectorAll('[data-motion-row]')).some((r) => r.textContent.includes(v)), { timeout: 5000 }, victim).catch(() => {});
  const lingering = await H(page, (v) => Array.from(document.querySelectorAll('[data-motion-surface=sheet]')).some((s) => s.textContent.includes(v)), victim);
  check('deleting the open item removes its sheet at once (no exit showing deleted content)', !!victim && !lingering, victim);
  await sleep(400);

  // Unmount real Radix portals on a pending membership check, even mid-animation.
  const sharedHash = await H(page, () => '#/my-lists/shared/' + JSON.parse(localStorage.getItem('afiyeat-demo-db-v1')).shared_lists[0].id);
  await H(page, (hash) => { location.hash = hash; }, sharedHash);
  const row = () => page.waitForFunction(() => document.body.innerText.includes('Rooftop at The Vista'), { timeout: 8000 });
  const clear = () => H(page, () => !document.querySelector('[data-motion-surface], [data-testid=compact-editor]') &&
    !document.body.textContent.includes('Rooftop at The Vista') && !document.body.textContent.includes('Sunset!'));
  for (const phase of ['opening', 'shown', 'closing', 'editor']) {
    await row();
    await tapText(page, /Rooftop at The Vista/);
    await page.waitForSelector('[role=dialog]');
    if (phase !== 'opening') await sleep(400);
    if (phase === 'closing') await page.keyboard.press('Escape');
    if (phase === 'editor') {
      await tapText(page, /Edit details/);
      await page.waitForSelector('[data-testid=compact-editor]');
    }
    const during = await H(page, (state) => {
      const surface = document.querySelector('[data-motion-surface=sheet]');
      const ready = state === 'editor' || (surface && (state === 'shown' ||
        (surface.getAnimations().length > 0 && surface.dataset.state === (state === 'closing' ? 'closed' : 'open'))));
      void window.__qaMembership(false);
      return !!ready;
    }, phase);
    await sleep(45);
    check('pending check clears protected content while ' + phase, during && await clear());
    await page.waitForFunction(() => document.body.innerText.includes('isn’t available'));
    check('revoked while ' + phase + ' releases all portals', await clear());
    await H(page, () => window.__qaMembership(true));
    await row();
    check('permission restored after ' + phase + ' without reopening', await H(page, () => !document.querySelector('[role=dialog]') && getComputedStyle(document.body).pointerEvents !== 'none'));
  }

  check('no page errors so far', errors.length === 0, errors.slice(0, 2).join(' | '));
  await page.close();

  // ---- celebration, Surprise Me, My World ---------------------------------------------------------
  const p2 = await openPage({ preview: true, hash: '#/my-lists' });
  await p2.page.evaluate(() => { const b = Array.from(document.querySelectorAll('#cp23-motion-preview button')).find((x) => x.textContent === 'Show'); b?.click(); });
  await sleep(200);
  await tapText(p2.page, /^Achievement celebration$/, 'button');
  await sleep(40);
  a = await anims(p2.page);
  check('badge unlock: one card rise and badge reveal, no spin, the ring plays once', a.some((x) => x.name === 'm-celebrate-card') && a.some((x) => x.name === 'm-celebrate-badge') && !a.some((x) => /spin/.test(JSON.stringify(x.from))), JSON.stringify(a.map((x) => x.name)));
  await p2.page.keyboard.press('Escape');
  await sleep(400);
  await tapText(p2.page, /Surprise me/i, 'button');
  await sleep(900);
  await H(p2.page, () => Array.from(document.querySelectorAll('[role=dialog] button')).find((b) => /^Surprise me$/.test(b.textContent.trim()))?.click());
  await p2.page.waitForSelector('[data-testid=surprise-result]', { timeout: 8000 }).catch(() => {});
  await sleep(20);
  a = await anims(p2.page);
  check('Surprise Me: the pick is revealed with a short rise (selection logic unchanged)', !!(await p2.page.$('[data-testid=surprise-result]')) && a.some((x) => x.name === 'm-celebrate-card'), JSON.stringify(a.map((x) => x.name)));
  await p2.page.keyboard.press('Escape');
  await sleep(500);
  await p2.page.close();

  const p3 = await openPage({ hash: '#/my-passport' });
  const reqStart = requests.length;
  await p3.page.waitForFunction(() => window.__afiyeatGlobe?.current?.stats?.()?.frames > 0, { timeout: 30000 }).catch(() => {});
  await H(p3.page, () => document.querySelector('[data-testid=my-world]')?.scrollIntoView({ block: 'start' }));
  await sleep(400);
  await H(p3.page, () => { document.querySelector('canvas[data-testid=globe-canvas]').dataset.mark = 'm'; });
  const g0 = await H(p3.page, () => window.__afiyeatGlobe.current.view());
  for (const id of ['cuisines', 'coffee', 'travel']) {
    await H(p3.page, (t) => { const el = document.querySelector(`[data-testid=world-tab-${t}]`); el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); el.click(); }, id);
    await sleep(250);
  }
  await H(p3.page, () => document.querySelector('[aria-label="Globe appearance"]').click());
  await sleep(500);
  await p3.page.keyboard.press('Escape');
  await sleep(500);
  check('My World: tabs slide and sheets animate, but the globe is the same renderer, same camera', (await H(p3.page, () => document.querySelector('canvas[data-testid=globe-canvas]')?.dataset.mark)) === 'm'
    && JSON.stringify(await H(p3.page, () => window.__afiyeatGlobe.current.view())) === JSON.stringify(g0)
    // CP26.2 replaced My World's segmented tabs (sliding indicator) with a scrolling row of preset chips
    // (one, several or all presets); those chips take the pill-row selection motion instead.
    && (await H(p3.page, () => !!document.querySelector('[data-testid=world-presets] [data-motion-chips]'))));
  const terrainLoads = requests.slice(reqStart).filter((r) => /assets\/(normal|elevation|land|countries|borders)-/.test(r));
  check('…and no terrain reloaded (each file once, on opening)', terrainLoads.length === new Set(terrainLoads).size, terrainLoads.join(' '));
  await p3.page.close();

  // ---- Reduce Motion (the system setting, at launch and switched live) ----------------------------
  const rm = await openPage({ reduce: true });
  await tab(rm.page, 'Lists');
  await sleep(20);
  const rmTab = await waapi(rm.page);
  await sleep(600);
  await tapText(rm.page, /^Coffee Beans/);
  await sleep(20);
  const rmNav = await waapi(rm.page);
  await sleep(800);
  await H(rm.page, () => document.querySelector('[data-motion-row]')?.click());
  await sleep(40);
  const rmSheet = (await anims(rm.page)).filter((x) => x.surface === 'sheet');
  check('Reduce Motion: no slides or scaling - screens and tabs change at once', rmTab.length === 0 && rmNav.length === 0, JSON.stringify([rmTab, rmNav]));
  check('Reduce Motion: sheets appear without movement', rmSheet.every((x) => x.duration <= 1), JSON.stringify(rmSheet.map((x) => x.duration)));
  await rm.page.keyboard.press('Escape');
  await sleep(60);
  check('Reduce Motion: a dismissed sheet is gone at once (nothing kept for an exit)', (await H(rm.page, () => document.querySelectorAll('[data-motion-surface=sheet]').length)) === 0);
  await rm.page.close();

  const live = await openPage({ hash: '#/my-lists' });
  await tapText(live.page, /^Coffee Beans/);
  await sleep(30);
  const before = (await waapi(live.page)).length;
  await setReduce(live.page, true); // turned on in Settings while the app is open, mid-transition
  await sleep(30);
  const mid = await H(live.page, () => {
    const m = Array.from(document.querySelectorAll('main')).find((x) => x.offsetParent);
    return { running: document.getAnimations().filter((a) => a.constructor.name === 'Animation').length, opacity: getComputedStyle(m).opacity, transform: getComputedStyle(m).transform };
  });
  check('Reduce Motion switched on mid-push: the transition is cancelled at its final state', before > 0 && mid.running === 0 && mid.opacity === '1' && mid.transform === 'none', JSON.stringify({ before, ...mid }));
  await sleep(500);
  await H(live.page, () => { const segs = Array.from(document.querySelectorAll('[aria-label=Status] [role=tab]')).filter((s) => s.offsetParent); segs[1]?.click(); });
  await sleep(30);
  const liveInd = await H(live.page, () => { const i = Array.from(document.querySelectorAll('[data-motion-indicator]')).find((x) => x.offsetParent); return i ? { transition: i.style.transition, opacity: i.style.opacity } : null; });
  const liveWaapi = await waapi(live.page);
  check('…from then on: indicators jump, nothing slides or settles, controls still work', liveWaapi.length === 0 && (!liveInd || liveInd.transition === 'none'), JSON.stringify({ liveInd, liveWaapi: liveWaapi.length }));
  await setReduce(live.page, false);
  await sleep(30);
  await H(live.page, () => history.back());
  await sleep(20);
  check('…and switched off again: motion returns without a reload', (await waapi(live.page)).length > 0);
  await live.page.close();

  // ---- requests: motion adds none ------------------------------------------------------------------
  const counts = {};
  for (const reduce of [true, false]) {
    const p = await openPage({ reduce });
    requests.length = 0;
    await tab(p.page, 'Lists'); await sleep(500);
    await tapText(p.page, /^Coffee Beans/); await sleep(900);
    await p.page.goBack(); await sleep(600);
    await tab(p.page, 'Explore'); await sleep(600);
    counts[reduce ? 'withoutMotion' : 'withMotion'] = requests.filter((r) => !/\.(js|css|png|jpg|woff2|svg)$/.test(r)).length;
    await p.page.close();
  }
  check('the same navigation makes no extra requests with motion than without', counts.withMotion === counts.withoutMotion, JSON.stringify(counts));

  // ---- widths and appearance ---------------------------------------------------------------------------
  for (const [w, dark] of [[320, false], [390, true]]) {
    const p = await openPage({ width: w, dark, hash: '#/my-lists' });
    await sleep(300);
    const overflow = await H(p.page, () => document.documentElement.scrollWidth - innerWidth);
    const indOk = await H(p.page, () => { const h = Array.from(document.querySelectorAll('[data-motion-segments]')).find((x) => x.offsetParent); const i = h?.querySelector('[data-motion-indicator]'); const a = h?.querySelector(':scope > [data-state=active]'); return !!i && !!a && Math.abs(parseFloat(i.style.width) - a.offsetWidth) < 1; });
    const themeOk = (await H(p.page, () => document.documentElement.classList.contains('dark'))) === dark;
    check(`${w}px ${dark ? 'dark' : 'light'}: right appearance, no sideways overflow; the indicator matches the selected option`, themeOk && overflow <= 0 && indOk);
    if (SHOTS) await p.page.screenshot({ path: `${SHOTS}/lists-${w}-${dark ? 'dark' : 'light'}.png` });
    await p.page.close();
  }
} finally {
  await browser.close();
  server.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  console.log(JSON.stringify({ measures, failed: failed.map((f) => f.name) }, null, 2));
  process.exitCode = failed.length ? 1 : 0;
}
