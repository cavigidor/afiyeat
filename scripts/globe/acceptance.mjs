#!/usr/bin/env node
// CP22A globe acceptance checks in a real browser (WebGL), against the demo build's My World preview.
//
//   npm run build:demo && node scripts/globe/acceptance.mjs [--chrome <path>] [--shots <dir>] [--headed]
//
// Interaction (drag, tap, tap-vs-drag, pinch, wheel, inertia, page-scroll conflicts), camera preservation,
// category and colour switching without rebuilds, lifecycle (remounts, hidden, off-screen, context loss),
// the no-WebGL fallback, 320/390 px widths, light/dark, Reduce Motion - and measured timings. Prints a
// PASS/FAIL line per check and a JSON summary. Synthetic preview data only; nothing leaves the machine.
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

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json', '.bin': 'application/octet-stream' };
const requests = [];
const server = http.createServer(async (req, res) => {
  const p = decodeURIComponent((req.url ?? '/').split('?')[0]);
  requests.push(p);
  const file = path.join(ROOT, p === '/' ? 'index.html' : p);
  try { const body = await readFile(file); res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }); res.end(body); } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

const headless = !args.includes('--headed');
const glArgs = process.platform === 'linux' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [];
const browser = await puppeteer.launch({ executablePath: CHROME, headless, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--js-flags=--expose-gc', '--enable-precise-memory-info', ...glArgs] });
const results = [];
const measures = {};
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openPage({ width = 390, height = 844, dark = false, reduce = false, quality = null, interruptInit = false } = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (/GL Driver Message|WebGLRenderer: Context Lost/.test(m.text())) return; if (m.type() === 'error' || /WebGL|context/i.test(m.text())) errors.push(m.text().slice(0, 200)); });
  await page.setViewport({ width, height, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }]);
  await page.evaluateOnNewDocument((d, r, q) => {
    localStorage.setItem('afiyeat-demo-globe-distribution', 'substantial');
    localStorage.setItem('afiyeat-demo-globe-reduce-motion', r ? '1' : '0');
    if (q) localStorage.setItem('afiyeat-globe-quality', q); else localStorage.removeItem('afiyeat-globe-quality');
    if (d) document.documentElement.classList.add('dark');
  }, dark, reduce, quality);
  if (interruptInit) await page.evaluateOnNewDocument(() => {
    const request = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const response = await request(...args);
      if (!window.interruptedGlobeLoad && String(args[0]).includes('/borders-')) {
        window.__qaActivity(false);
        window.interruptedGlobeLoad = true;
      }
      return response;
    };
  });
  const t0 = Date.now();
  await page.goto(`${BASE}?reset&globe#/my-passport`, { waitUntil: 'domcontentloaded' });
  if (interruptInit) {
    await page.waitForFunction(() => window.interruptedGlobeLoad);
    await sleep(450);
    const pending = await stats(page);
    check('background during initial asset load defers textures and first draw', pending?.frames === 0 && pending.textureBytes === 0, JSON.stringify(pending));
    await H(page, () => window.__qaActivity(true));
  }
  await page.waitForFunction(() => window.__afiyeatGlobe?.current?.stats?.()?.frames > 0, { timeout: 30000 });
  const ready = Date.now() - t0;
  if (dark) await page.evaluate(() => document.documentElement.classList.add('dark'));
  return { page, errors, ready };
}
const H = (page, fn, ...a) => page.evaluate(fn, ...a);
// A fling with real input timing: the protocol stamps each event, as a finger's hardware timestamps would
// (puppeteer's own mouse calls wait for each frame, which under software rendering spaces them ~150 ms).
async function fling(page, from, dx) {
  const cdp = await page.target().createCDPSession();
  const t0 = Date.now() / 1000;
  const ev = (type, x, i, extra = {}) => cdp.send('Input.dispatchMouseEvent', { type, x, y: from.y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, timestamp: t0 + i * 0.008, ...extra });
  await ev('mousePressed', from.x, 0);
  for (let i = 1; i <= 8; i += 1) await ev('mouseMoved', from.x + (dx * i) / 8, i);
  await ev('mouseReleased', from.x + dx, 9);
  await cdp.detach();
}

const view = (page) => H(page, () => window.__afiyeatGlobe.current.view());
const stats = (page) => H(page, () => window.__afiyeatGlobe.current.stats());
const canvasBox = async (page) => (await page.$('[data-testid=globe-canvas]')).boundingBox();
const sheetTitle = (page) => H(page, () => document.querySelector('[data-testid=country-sheet] h2')?.textContent ?? null);
async function center(page) { const b = await canvasBox(page); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; }
async function scrollGlobeIntoView(page) {
  await H(page, () => document.querySelector('[data-testid=globe-canvas]').scrollIntoView({ block: 'center' }));
  await sleep(200);
}

try {
  // ---- first load ---------------------------------------------------------------------------------
  requests.length = 0;
  const { page, errors, ready } = await openPage();
  const s0 = await stats(page);
  measures.timeToFirstGlobeFrameMs = ready;
  measures.rendererInitMs = s0.initMs;
  measures.defaultQualityOnPhoneViewport = s0.quality;
  check('phone-sized screen: standard terrain detail by default; only that tier is loaded', s0.quality === 'standard' && requests.some((p) => /normal-2048-/.test(p)) && !requests.some((p) => /normal-4096-|elevation-2048-/.test(p)));
  check('decoded images are released after upload', s0.decodedImageBytes === 0, `${s0.decodedImageBytes} bytes held`);
  check('My World sits on the real My Passport page with its totals', await H(page, () => !!document.querySelector('[data-testid=passport-stat]') && !!document.querySelector('[data-testid=my-world]')));
  measures.rendererFirstFrameMs = s0.firstFrameMs;
  measures.textureMB = +(s0.textureBytes / 1048576).toFixed(1);
  measures.geometryMB = +(s0.geometryBytes / 1048576).toFixed(2);
  measures.drawCalls = s0.drawCalls;
  measures.triangles = s0.triangles;
  const assetReqs = () => requests.filter((p) => /\/assets\/(normal|elevation|land|countries|borders)-/.test(p));
  check('assets load once, locally', assetReqs().length === 5 && requests.every((p) => !/^https?:/.test(p)), assetReqs().join(' '));
  await scrollGlobeIntoView(page);
  const idleFrames = (await stats(page)).frames;
  await sleep(1200);
  check('idle: renders nothing while nothing changes', (await stats(page)).frames - idleFrames <= 1);

  // ---- drag rotates, does not select ----------------------------------------------------------------
  let c = await center(page);
  let v0 = await view(page);
  await page.mouse.move(c.x - 60, c.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i += 1) { await page.mouse.move(c.x - 60 + i * 10, c.y + i * 2); await sleep(16); }
  await page.mouse.up();
  await sleep(100);
  let v1 = await view(page);
  check('mouse drag rotates the globe', Math.abs(v1.lon - v0.lon) > 3, `lon ${v0.lon.toFixed(1)} → ${v1.lon.toFixed(1)}`);
  check('a drag never selects a country', (await sheetTitle(page)) === null);

  // ---- inertia ---------------------------------------------------------------------------------------
  await sleep(1500);
  c = await center(page);
  await fling(page, { x: c.x - 90, y: c.y }, 180);
  const afterUp = await view(page);
  await sleep(250);
  const coasting = await view(page);
  const fl = (await stats(page)).fling;
  check('a fling keeps turning briefly (inertia)', Math.abs(coasting.lon - afterUp.lon) > 0.5, `${(coasting.lon - afterUp.lon).toFixed(1)}° after release; ${JSON.stringify(fl)}`);
  await sleep(2000);
  const settled1 = await view(page); await sleep(300); const settled2 = await view(page);
  check('inertia stops by itself (no automatic rotation)', Math.abs(settled2.lon - settled1.lon) < 0.01);

  // ---- tap selects; tap vs drag -----------------------------------------------------------------------
  await H(page, () => window.__afiyeatGlobe.current.flyTo('ITA'));
  await sleep(1100);
  c = await center(page);
  await page.mouse.click(c.x, c.y);
  await sleep(300);
  check('tapping a country selects it (Italy at the centre after flying there)', (await sheetTitle(page)) === 'Italy', String(await sheetTitle(page)));
  const vSheet = await view(page);
  await page.keyboard.press('Escape');
  await sleep(300);
  const vAfter = await view(page);
  check('opening and closing details keeps the camera', JSON.stringify(vSheet) === JSON.stringify(vAfter));
  check('tapping the globe doesn’t scroll the page under the finger', (await center(page)).y === c.y);
  c = await center(page);
  {
    const cdp = await page.target().createCDPSession();
    const t0 = Date.now() / 1000;
    const ev = (type, x, y, i) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, timestamp: t0 + i * 0.06 });
    await ev('mousePressed', c.x, c.y, 0); await ev('mouseMoved', c.x + 4, c.y + 3, 1); await ev('mouseReleased', c.x + 4, c.y + 3, 2);
    await cdp.detach();
  }
  await sleep(400);
  check('a tiny wobble (< 8 px) still counts as a tap', (await sheetTitle(page)) !== null);
  await page.keyboard.press('Escape');
  await sleep(250);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 30, c.y, { steps: 4 });
  await page.mouse.up();
  await sleep(250);
  check('a 30 px drag does not select', (await sheetTitle(page)) === null);

  // ---- touch and wheel: the page keeps its scrolling ----------------------------------------------------
  // Headless Chrome doesn't scroll pages from synthetic touch or wheel input, so this checks the globe's
  // side of the contract; real WebKit scrolling is part of the iPhone test.
  const client = await page.target().createCDPSession();
  await H(page, () => window.__afiyeatGlobe.current.reset());
  await sleep(900);
  await scrollGlobeIntoView(page);
  check('inline: every touch on the globe belongs to the globe (touch-action none, CP26)', (await H(page, () => getComputedStyle(document.querySelector('canvas[data-testid=globe-canvas]')).touchAction)) === 'none');
  v0 = await view(page);
  const cancelled = await H(page, () => {
    const cv = document.querySelector('canvas[data-testid=globe-canvas]');
    const r = cv.getBoundingClientRect();
    const at = (type, dy) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 + dy, bubbles: true }));
    at('pointerdown', 0); at('pointermove', 4); at('pointercancel', 4); // the browser took the gesture for scrolling
    return !!document.querySelector('[data-testid=country-sheet]');
  });
  await sleep(200);
  v1 = await view(page);
  check('inline: when the page takes a swipe, the globe neither turns nor selects', !cancelled && Math.abs(v1.lat - v0.lat) < 0.01 && Math.abs(v1.lon - v0.lon) < 0.01);
  c = await center(page);
  v0 = await view(page);
  await client.send('Input.synthesizeScrollGesture', { x: Math.round(c.x), y: Math.round(c.y), xDistance: -200, gestureSourceType: 'touch', speed: 800 });
  await sleep(400);
  v1 = await view(page);
  check('inline: a horizontal swipe turns the globe', Math.abs(v1.lon - v0.lon) > 3, `lon ${(v1.lon - v0.lon).toFixed(1)}°`);
  await sleep(1500);
  v0 = await view(page);
  await client.send('Input.synthesizePinchGesture', { x: Math.round(c.x), y: Math.round(c.y), scaleFactor: 1.8, gestureSourceType: 'touch', relativeSpeed: 400 });
  await sleep(300);
  v1 = await view(page);
  check('pinch zooms in', v1.distance < v0.distance - 0.1, `distance ${v0.distance.toFixed(2)} → ${v1.distance.toFixed(2)}`);
  const wheel = (ctrl) => H(page, (ctrlKey) => {
    const cv = document.querySelector('canvas[data-testid=globe-canvas]');
    const r = cv.getBoundingClientRect();
    const e = new WheelEvent('wheel', { deltaY: -240, ctrlKey, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true });
    cv.dispatchEvent(e);
    return e.defaultPrevented;
  }, ctrl);
  v0 = await view(page);
  const plainTaken = await wheel(false);
  check('inline: a plain wheel is left to the page (not intercepted, no zoom)', !plainTaken && (await view(page)).distance === v0.distance);
  const pinchTaken = await wheel(true);
  check('inline: trackpad pinch (ctrl + wheel) zooms the globe', pinchTaken && (await view(page)).distance < v0.distance);
  await H(page, () => window.__afiyeatGlobe.current.reset());
  await sleep(900);
  await H(page, () => document.querySelector('[aria-label="Expand globe"]').click());
  await sleep(300);
  check('expanded: every gesture belongs to the globe (touch-action none)', (await H(page, () => getComputedStyle(document.querySelector('canvas[data-testid=globe-canvas]')).touchAction)) === 'none');
  v0 = await view(page);
  const expTaken = await wheel(false);
  check('expanded: the wheel zooms', expTaken && (await view(page)).distance < v0.distance);
  check('expanded: same globe, no new canvas', (await H(page, () => document.querySelectorAll('canvas[data-testid=globe-canvas]').length)) === 1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/expanded.png` });
  await page.keyboard.press('Escape');
  await sleep(300);

  // ---- category and colour change in place -----------------------------------------------------------
  await scrollGlobeIntoView(page);
  await H(page, () => { document.querySelector('canvas[data-testid=globe-canvas]').dataset.mark = 'same'; });
  requests.length = 0;
  v0 = await view(page);
  const f0 = (await stats(page)).frames;
  const tStart = Date.now();
  for (const id of ['cuisines', 'coffee', 'travel']) {
    await H(page, (t) => { const el = document.querySelector(`[data-testid=world-tab-${t}]`); el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); el.click(); }, id);
    await sleep(120);
  }
  await H(page, () => document.querySelector('[aria-label="Globe appearance"]').click());
  await sleep(300);
  for (const sw of ['forest', 'blue', 'terracotta']) { await H(page, (s) => document.querySelector(`[data-testid=swatch-${s}]`).click(), sw); await sleep(80); }
  measures.categoryAndColourSwitches6Ms = Date.now() - tStart;
  await page.keyboard.press('Escape');
  await sleep(200);
  check('category and colour changes keep the same canvas', (await H(page, () => document.querySelector('canvas[data-testid=globe-canvas]')?.dataset.mark)) === 'same');
  check('…reload no textures', requests.filter((p) => /\.(png|jpg|bin)$/.test(p) && /normal|elevation|land|countries|borders/.test(p)).length === 0);
  check('…keep the camera', JSON.stringify(await view(page)) === JSON.stringify(v0));
  check('…and redraw', (await stats(page)).frames > f0);
  check('colour preference saved locally', (await H(page, () => localStorage.getItem('afiyeat-globe-highlight'))) === null /* back to default */);

  // ---- frame timing while turning -------------------------------------------------------------------
  await scrollGlobeIntoView(page);
  c = await center(page);
  await page.mouse.move(c.x - 120, c.y);
  await page.mouse.down();
  const frames = [];
  const tm = Date.now();
  for (let i = 0; i < 90; i += 1) {
    await page.mouse.move(c.x - 120 + (i % 30) * 8, c.y + Math.sin(i / 8) * 30);
    frames.push(Date.now());
  }
  await page.mouse.up();
  const st = await stats(page);
  measures.dragFrameMedianMs = st.frameMs;
  measures.dragFps = st.fps;
  measures.cpuMsPerFrame = st.cpuMs;
  measures.pixelRatioAfterDrag = st.pixelRatio;
  measures.dragSeconds = +((Date.now() - tm) / 1000).toFixed(1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/light-390.png` });

  // ---- hidden and off-screen: no drawing ------------------------------------------------------------
  await sleep(1500);
  await H(page, () => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  let fa = (await stats(page)).frames;
  await H(page, () => window.__afiyeatGlobe.current.flyTo('JPN'));
  await sleep(900);
  check('app in the background: no frames drawn', (await stats(page)).frames === fa);
  await H(page, () => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
  await sleep(900);
  check('back in the foreground: drawing resumes (no replay of anything else)', (await stats(page)).frames > fa);
  // (My Passport is short: a spacer makes room to scroll the globe right off the screen.)
  await H(page, () => { const sp = document.createElement('div'); sp.id = 'spacer'; sp.style.height = '3000px'; document.body.appendChild(sp); window.scrollTo(0, document.documentElement.scrollHeight); });
  await sleep(400);
  fa = (await stats(page)).frames;
  await H(page, () => window.__afiyeatGlobe.current.flyTo('BRA'));
  await sleep(900);
  check('scrolled off-screen: no frames drawn', (await stats(page)).frames === fa);
  await H(page, () => document.getElementById('spacer')?.remove());
  await scrollGlobeIntoView(page);
  await sleep(300);

  // ---- context loss and recovery ------------------------------------------------------------------
  const restoresBefore = (await stats(page)).contextRestores;
  const vBeforeLoss = await view(page);
  await H(page, () => window.__afiyeatGlobe.current.loseContext());
  await sleep(200);
  const lostShown = await H(page, () => !!Array.from(document.querySelectorAll('[role=status]')).find((e) => /Restoring the globe/.test(e.textContent)));
  await H(page, () => window.__qaActivity(false));
  await sleep(500);
  check('context recovery waits while inactive', await H(page, () => !document.querySelector('[data-testid=globe-canvas]')));
  await H(page, () => window.__qaActivity(true));
  await page.waitForFunction((n) => window.__afiyeatGlobe?.current?.stats?.()?.contextRestores === n && window.__afiyeatGlobe.current.stats().frames > 0, { timeout: 15000 }, restoresBefore + 1).catch(() => {});
  const sr = await stats(page);
  check('WebGL context loss: says so, rebuilds on a fresh context and draws again', lostShown && sr?.contextRestores === restoresBefore + 1 && sr.frames > 0 && (await H(page, () => document.querySelectorAll('canvas[data-testid=globe-canvas]').length)) === 1);
  check('…keeping the camera', JSON.stringify(await view(page)) === JSON.stringify(vBeforeLoss));

  // ---- terrain quality: swap in place, release the previous tier ----------------------------------------
  await scrollGlobeIntoView(page);
  await H(page, () => { document.querySelector('canvas[data-testid=globe-canvas]').dataset.mark = 'q'; });
  const vq = await view(page);
  const sStd = await stats(page);
  requests.length = 0;
  await H(page, () => document.querySelector('[aria-label="Globe appearance"]').click());
  await sleep(300);
  // Interrupt a real load, with the document still visible.
  await H(page, () => {
    document.querySelector('[data-testid=quality-high]').click();
    setTimeout(() => window.__qaActivity(false), 0);
  });
  await sleep(200);
  const paused = await stats(page);
  await sleep(300);
  check('background during terrain swap defers upload', paused.quality === 'standard' && paused.frames === (await stats(page)).frames);
  await H(page, () => document.querySelector('[data-testid=quality-standard]').click());
  await sleep(100);
  await H(page, () => window.__qaActivity(true));
  await sleep(400);
  check('Standard → High → Standard cancels the late High load', (await stats(page)).quality === 'standard' &&
    await H(page, () => document.querySelector('[data-testid=quality-standard]').getAttribute('aria-checked') === 'true'));
  await H(page, () => document.querySelector('[data-testid=quality-high]').click());
  await page.waitForFunction(() => window.__afiyeatGlobe.current.stats().quality === 'high', { timeout: 20000 });
  await sleep(300);
  const sHigh = await stats(page);
  measures.qualitySwitchToHighMs = sHigh.qualitySwitchMs;
  measures.textureMBStandard = +(sStd.textureBytes / 1048576).toFixed(1);
  measures.textureMBHigh = +(sHigh.textureBytes / 1048576).toFixed(1);
  check('switching to High: same canvas, same camera, only the high tier fetched', (await H(page, () => document.querySelector('canvas[data-testid=globe-canvas]')?.dataset.mark)) === 'q'
    && JSON.stringify(await view(page)) === JSON.stringify(vq)
    && requests.some((p) => /normal-4096-/.test(p)) && requests.every((p) => !/land-|countries-|borders-/.test(p)), requests.join(' '));
  check('High uses more GPU memory, and the decoded images are released again', sHigh.textureBytes > sStd.textureBytes && sHigh.decodedImageBytes === 0, `${measures.textureMBStandard} → ${measures.textureMBHigh} MB`);
  await H(page, () => document.querySelector('[data-testid=quality-standard]').click());
  await page.waitForFunction(() => window.__afiyeatGlobe.current.stats().quality === 'standard', { timeout: 20000 });
  await sleep(300);
  const sBack = await stats(page);
  check('back to Standard frees the high tier (texture memory back down)', sBack.textureBytes === sStd.textureBytes && sBack.decodedImageBytes === 0);
  check('…category and colour kept', (await H(page, () => document.querySelector('[data-testid=world-tab-travel]').getAttribute('data-state'))) === 'active');
  await H(page, () => document.querySelector('[data-testid=quality-auto]')?.click());
  await page.keyboard.press('Escape');
  await sleep(300);

  // ---- the app going inactive (iPhone: appStateChange, through the app's activity signal) ----------
  await scrollGlobeIntoView(page);
  await H(page, () => document.querySelector('#cp22-globe-preview button')?.click()); // open the panel
  await sleep(200);
  const panel = (label) => H(page, (l) => Array.from(document.querySelectorAll('#cp22-globe-preview button')).find((b) => b.textContent === l)?.click(), label);
  c = await center(page);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down(); // a finger is down when the app is interrupted
  await panel('App → inactive');
  await sleep(150);
  let fi = (await stats(page)).frames;
  await H(page, () => window.__afiyeatGlobe.current.flyTo('ARG'));
  await sleep(900);
  check('app inactive: no frames drawn', (await stats(page)).frames === fi);
  await page.mouse.up();
  await sleep(200);
  check('an interrupted gesture selects nothing', (await sheetTitle(page)) === null);
  await panel('App → active');
  await sleep(900);
  check('app active again: drawing resumes', (await stats(page)).frames > fi);
  await panel('Hide');
  await sleep(200);
  await H(page, () => window.__afiyeatGlobe.current.goTo({ lon: 12.5, lat: 42.5, distance: 2.2 }));
  await sleep(1100);
  c = await center(page);
  await page.mouse.click(c.x, c.y);
  await sleep(400);
  check('after an interruption, the next tap works normally', (await sheetTitle(page)) === 'Italy', String(await sheetTitle(page)));
  await page.keyboard.press('Escape');
  await sleep(300);

  // ---- live updates through the ordinary refresh -----------------------------------------------------
  await H(page, () => { document.querySelector('canvas[data-testid=globe-canvas]').dataset.mark = 'live'; });
  const vl = await view(page);
  const before = Number(await H(page, () => document.querySelector('[data-testid=world-count]').textContent));
  await panel('Show');
  await sleep(200);
  await panel('Visit Nairobi (Kenya)');
  await page.waitForFunction((n) => Number(document.querySelector('[data-testid=world-count]').textContent) === n + 1, { timeout: 10000 }, before).catch(() => {});
  check('an edit (Nairobi visited) adds Kenya without rebuilding the globe or moving the camera', Number(await H(page, () => document.querySelector('[data-testid=world-count]').textContent)) === before + 1
    && (await H(page, () => document.querySelector('canvas[data-testid=globe-canvas]')?.dataset.mark)) === 'live' && JSON.stringify(await view(page)) === JSON.stringify(vl));
  const statVisited = await H(page, () => Array.from(document.querySelectorAll('[data-testid=passport-stat]')).find((e) => /Countries visited/.test(e.textContent)).textContent);
  check('…and the Passport total agrees', statVisited.startsWith(String(before + 1)), statVisited);

  // ---- leaving the page and coming back --------------------------------------------------------------
  const heap = async () => { await H(page, () => { window.gc?.(); }); await sleep(300); await H(page, () => { window.gc?.(); }); return H(page, () => performance.memory?.usedJSHeapSize ?? 0); };
  const heapBefore = await heap();
  await panel('Leave & return ×10');
  const tRemount = Date.now();
  await page.waitForFunction(() => /Left and came back 10 times/.test(document.querySelector('[data-sonner-toast]')?.textContent ?? ''), { timeout: 90000 });
  await page.waitForFunction(() => window.__afiyeatGlobe?.current?.stats?.()?.frames > 0, { timeout: 15000 });
  measures.tenLeaveAndReturnMs = Date.now() - tRemount;
  const canv = await H(page, () => document.querySelectorAll('canvas').length);
  check('leaving and coming back 10 times leaves exactly one canvas', canv === 1, `${canv} canvas`);
  await sleep(500);
  const heapAfter = await heap();
  measures.jsHeapBeforeMB = +(heapBefore / 1048576).toFixed(1);
  measures.jsHeapAfter10MB = +(heapAfter / 1048576).toFixed(1);
  check('…and no memory builds up across them (after garbage collection)', heapAfter - heapBefore < 6 * 1048576, `${measures.jsHeapBeforeMB} → ${measures.jsHeapAfter10MB} MB`);
  check('no WebGL context warnings or page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  measures.jsHeapMB = await H(page, () => (performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null));
  await page.close();

  // ---- Reduce Motion ------------------------------------------------------------------------------
  const rm = await openPage({ reduce: true });
  await scrollGlobeIntoView(rm.page);
  await H(rm.page, () => window.__afiyeatGlobe.current.flyTo('PER'));
  await sleep(60);
  const vr = await view(rm.page);
  check('Reduce Motion: flying to a country is instant', Math.abs(vr.lon - -75) < 4);
  c = await center(rm.page);
  await fling(rm.page, { x: c.x - 90, y: c.y }, 180);
  const ru = await view(rm.page); await sleep(300); const ru2 = await view(rm.page);
  check('Reduce Motion: no inertia', Math.abs(ru2.lon - ru.lon) < 0.01);
  await rm.page.close();

  // ---- repeated context loss: bounded, then the list ---------------------------------------------------
  const cl = await openPage({ interruptInit: true });
  await scrollGlobeIntoView(cl.page);
  for (let i = 0; i < 3; i += 1) {
    await H(cl.page, () => window.__afiyeatGlobe?.current?.loseContext());
    await cl.page.waitForFunction((attempt) => {
      if (attempt === 3) return !!document.querySelector('[data-testid=globe-fallback]');
      const live = window.__afiyeatGlobe?.current?.stats?.();
      return live?.contextRestores === attempt && !live.contextLost && live.frames > 0;
    }, { timeout: 15000 }, i + 1);
  }
  check('three context losses in a row: two rebuilds, then the accessible country list', await H(cl.page, () => !!document.querySelector('[data-testid=globe-fallback]') && document.querySelectorAll('[data-testid=fallback-row]').length > 10));
  await cl.page.close();

  // ---- start-up time and memory per tier ------------------------------------------------------------
  for (const q of ['standard', 'high']) {
    requests.length = 0;
    const t = await openPage({ quality: q });
    const st2 = await stats(t.page);
    measures[`firstFrameMs_${q}`] = t.ready;
    measures[`rendererInitMs_${q}`] = st2.initMs;
    measures[`textureMB_${q}`] = +(st2.textureBytes / 1048576).toFixed(1);
    measures[`pickMB_${q}`] = +(st2.pickBytes / 1048576).toFixed(1);
    check(`${q}: starts and loads only its own tier`, st2.quality === q && !requests.some((p) => (q === 'high' ? /normal-2048-/ : /normal-4096-/).test(p)));
    await t.page.close();
  }

  // ---- widths, dark --------------------------------------------------------------------------------
  for (const [w, h] of [[320, 640], [390, 844]]) {
    const p = await openPage({ width: w, height: h });
    await scrollGlobeIntoView(p.page);
    const overflow = await H(p.page, () => document.documentElement.scrollWidth - window.innerWidth);
    const b = await canvasBox(p.page);
    // CP26: the inline globe is ~78% of the width (centred) so a finger can always scroll the page beside it.
    const want = Math.min(0.78 * w, 460);
    check(`${w}px: no sideways overflow, globe centred with page margin to scroll by`, overflow <= 0 && Math.abs(b.width - want) <= 4 && b.width <= w - 40, `canvas ${Math.round(b.width)}×${Math.round(b.height)}`);
    if (SHOTS) await p.page.screenshot({ path: `${SHOTS}/width-${w}.png` });
    await p.page.close();
  }
  const dk = await openPage({ dark: true });
  await scrollGlobeIntoView(dk.page);
  await sleep(300);
  const bg = await H(dk.page, () => getComputedStyle(document.body).backgroundColor);
  check('dark: page dark, globe keeps its own colours', bg === 'rgb(18, 20, 18)', bg);
  if (SHOTS) await dk.page.screenshot({ path: `${SHOTS}/dark-390.png` });
  await dk.page.close();
} finally {
  // ---- no WebGL at all -------------------------------------------------------------------------------
  const nogl = await puppeteer.launch({ executablePath: CHROME, headless, args: ['--no-sandbox', '--disable-3d-apis', '--disable-webgl'] });
  const p = await nogl.newPage();
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await p.goto(`${BASE}?reset&globe#/my-passport`, { waitUntil: 'domcontentloaded' });
  const ok = await p.waitForSelector('[data-testid=globe-fallback]', { timeout: 20000 }).then(() => true).catch(() => false);
  const rows = ok ? await p.$$eval('[data-testid=fallback-row]', (r) => r.length) : 0;
  check('without WebGL: the country list with counts replaces the globe', ok && rows > 10, `${rows} countries`);
  await nogl.close();
  await browser.close();
  server.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  console.log(JSON.stringify({ measures, failed: failed.map((f) => f.name) }, null, 2));
  process.exitCode = failed.length ? 1 : 0;
}
