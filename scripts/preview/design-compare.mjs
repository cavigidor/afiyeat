// CP16A: the same screens, with the same demo data, in every design - for a fair side-by-side.
//
//   npm run build:demo
//   node scripts/preview/design-compare.mjs [--out docs/design/cp16/screens] [--only lists,editor]
//          [--designs current,host,satoshi] [--viewports phone,small,large,desktop] [--themes light,dark]
//
// Writes <scene>__<viewport>__<theme>__<design>[__text<n>].png and measurements to metrics*.json
// (side-by-side sheets: python3 scripts/preview/design-sheets.py <out> <sheets-dir>):
// horizontal overflow, clipped text, touch targets under 44 pt, the font actually used, layout shift after
// load, and any request leaving the machine. Satoshi is skipped (and said so) if its font isn't installed.
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import { readFile, mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { SCENES } from './scenes.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', 'docs/design/cp16/screens'));
const ROOT = path.resolve('dist-demo');
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const ONLY = opt('--only', '') ? opt('--only').split(',') : null;
const VIEWPORTS = {
  phone: { width: 390, height: 844, mobile: true },
  small: { width: 320, height: 568, mobile: true },
  large: { width: 430, height: 932, mobile: true },
  desktop: { width: 1280, height: 800, mobile: false },
  keyboard: { width: 390, height: 508, mobile: true }, // 844 minus the iPhone keyboard (what 100dvh follows)
};
const VPS = opt('--viewports', 'phone,small').split(',');
const THEMES = opt('--themes', 'light').split(',');
let DESIGNS = opt('--designs', 'current,host,satoshi').split(',');
const TEXT = Number(opt('--text', '1'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const satoshiFile = path.join(ROOT, 'design-preview-fonts/satoshi/Satoshi-Variable.woff2');
const haveSatoshi = await access(satoshiFile).then(() => true, () => false);
if (!haveSatoshi && DESIGNS.includes('satoshi')) {
  console.log('Satoshi is not installed in dist-demo/design-preview-fonts - skipping the Satoshi column.');
  DESIGNS = DESIGNS.filter((d) => d !== 'satoshi');
}

// --- demo-data helpers ----------------------------------------------------------------------------
const DB = 'afiyeat-demo-db-v1';
/** Change the demo database, then reload so the app reads it. */
const patch = (fn) => async (page) => {
  await page.evaluate((src, key) => {
    const db = JSON.parse(localStorage.getItem(key));
    new Function('db', src)(db);
    localStorage.setItem(key, JSON.stringify(db));
  }, `(${fn.toString()})(db)`, DB);
  await page.reload({ waitUntil: 'networkidle0' });
  await sleep(700);
};
const go = (hash) => async (page) => { await page.evaluate((h) => { location.hash = h; }, hash); await sleep(1100); };
const goList = (name, extra = '') => async (page) => {
  await page.evaluate((n, e) => { const d = JSON.parse(localStorage.getItem('afiyeat-demo-db-v1')); const l = d.custom_lists.find((x) => x.name === n); location.hash = `/my-lists/${l.id}${e}`; }, name, extra);
  await sleep(1200);
};
const firstItem = (listName) => `(() => { const d = JSON.parse(localStorage.getItem('afiyeat-demo-db-v1')); const l = d.custom_lists.find((x) => x.name === '${listName}'); return d.custom_list_items.find((i) => i.list_id === l.id).id; })()`;
const openItem = (listName) => async (page) => {
  const id = await page.evaluate(firstItem(listName));
  await goList(listName, `?item=${id}`)(page);
  await sleep(500);
};
const clickByText = (text) => async (page) => {
  await page.evaluate((t) => [...document.querySelectorAll('button, a, [role="menuitem"]')].find((b) => b.textContent?.trim() === t || b.getAttribute('aria-label') === t)?.click(), text);
  await sleep(700);
};
const all = (...fns) => async (page) => { for (const f of fns) await f(page); };
const fail = (tables) => async (page) => { await page.evaluate((t) => localStorage.setItem('afiyeat-demo-fail', t), tables); await page.reload({ waitUntil: 'networkidle0' }); await sleep(900); };
const focusName = async (page) => { await page.evaluate(() => document.querySelector('#editor-name')?.focus()); await sleep(300); };

const LONG_LIST = 'Weekend wine bars and natural wine shops worth the detour across town';
const LONG_ITEM = 'Bodega Vinícola Señorío de Güell – Reserva Especial Çeşme Bağları 2019 (magnum)';

const scene = (name) => SCENES.find((s) => s.name === name);
const CP16_SCENES = [
  { name: 'explore', base: scene('explore') },
  { name: 'explore-preview', base: scene('explore-preview') },
  { name: 'lists', base: scene('lists') },
  { name: 'restaurant-list', base: scene('my-restaurants') },
  { name: 'preset-list', base: scene('list-wines') },
  { name: 'shared-list', base: scene('shared-list') },
  { name: 'item-detail', path: '/my-lists', steps: openItem('Wines') },
  { name: 'editor', path: '/my-lists', steps: all(openItem('Wines'), clickByText('Edit details')) },
  { name: 'editor-keyboard', path: '/my-lists', viewport: 'keyboard', steps: all(openItem('Wines'), clickByText('Edit details'), focusName) },
  { name: 'profile', path: '/profile' },
  { name: 'passport', base: scene('my-passport') },
  { name: 'achievements', base: scene('ach-screen') },
  { name: 'picks', path: '/my-lists?tab=discover' },
  { name: 'picks-collection', path: '/picks/demo-pick-coffee' },
  { name: 'activity', base: scene('activity') },
  { name: 'new-list', base: scene('new-list') },
  // Stress cases (same data changes in every design)
  { name: 'long-names', path: '/my-lists', steps: all(patch((db) => {
    const l = db.custom_lists.find((x) => x.name === 'Wines'); l.name = 'Weekend wine bars and natural wine shops worth the detour across town';
    db.custom_list_items.find((i) => i.list_id === l.id).name = 'Bodega Vinícola Señorío de Güell – Reserva Especial Çeşme Bağları 2019 (magnum)';
  }), goList(LONG_LIST)) },
  { name: 'long-names-hub', path: '/my-lists', steps: patch((db) => { db.custom_lists.find((x) => x.name === 'Wines').name = 'Weekend wine bars and natural wine shops worth the detour across town'; }) },
  { name: 'many-statuses', path: '/my-lists', steps: all(patch((db) => {
    const l = db.custom_lists.find((x) => x.name === 'Wines');
    ['Ordered', 'Cellared', 'Gifted'].forEach((n, i) => db.custom_list_statuses.push({ id: `cp16-st-${i}`, list_id: l.id, user_id: l.user_id, name: n, sort_order: 5 + i, created_at: l.created_at }));
    ['Orange', 'Rosé', 'Dessert', 'Fortified', 'Natural'].forEach((n, i) => db.custom_list_types.push({ id: `cp16-ty-${i}`, list_id: l.id, user_id: l.user_id, name: n, color: '#888888', icon: null, sort_order: 5 + i, created_at: l.created_at }));
  }), goList('Wines')) },
  { name: 'empty-list', path: '/my-lists', steps: all(patch((db) => {
    const l = db.custom_lists.find((x) => x.name === 'Wines'); db.custom_list_items = db.custom_list_items.filter((i) => i.list_id !== l.id);
  }), goList('Wines')) },
  { name: 'error-passport', path: '/my-passport', steps: fail('custom_list_items,restaurants') },
  { name: 'error-achievements', path: '/achievements', steps: fail('custom_list_items,restaurants') },
];

// --- server ---------------------------------------------------------------------------------------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.webp': 'image/webp' };
const server = http.createServer(async (req, res) => {
  const p = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const file = path.join(ROOT, p === '/' ? 'index.html' : p);
  try { const body = await readFile(file); res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/`;

// --- measuring --------------------------------------------------------------------------------------
async function measure(page) {
  return page.evaluate(() => {
    const vw = innerWidth;
    const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && r.bottom > 0 && r.top < innerHeight; };
    const overflowX = Math.max(0, document.documentElement.scrollWidth - vw);
    // Interactive targets under 44 pt (either side), ignoring the demo badge and the preview switcher.
    // Only the topmost layer counts: with a dialog or sheet open, what's behind it can't be touched.
    const dialogs = [...document.querySelectorAll('[role="dialog"]')].filter((d) => d.getBoundingClientRect().height > 0 && !d.closest('[data-design-switcher]'));
    const layer = dialogs.length ? dialogs[dialogs.length - 1] : document;
    const targets = [...layer.querySelectorAll('button, a[href], [role="tab"], [role="radio"], [role="switch"], input:not([type="hidden"]), select, textarea')]
      .filter((el) => visible(el) && !el.closest('[data-design-switcher], #demo-badge, .demo-badge') && !(el.textContent ?? '').includes('Reset'));
    const small = targets.filter((el) => {
      const r = el.getBoundingClientRect();
      // the ::after touch extension used by chips counts as part of the target
      const after = getComputedStyle(el, '::after');
      const extra = after.content !== 'none' && after.position === 'absolute' ? Math.max(0, -parseFloat(after.top || '0')) + Math.max(0, -parseFloat(after.bottom || '0')) : 0;
      return (r.height + extra) < 44 || (r.width < 44 && !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
    });
    // Text cut off without an ellipsis (single-line elements whose content is wider than their box).
    const clippedEls = [...document.querySelectorAll('h1, h2, h3, p, span, button, a, label')].filter((el) => {
      if (!visible(el) || el.children.length > 0) return false;
      if (el.classList.contains('sr-only')) return false; // screen-reader-only text is 1 px wide on purpose
      const cs = getComputedStyle(el);
      return el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis' && cs.overflow !== 'visible' && cs.whiteSpace === 'nowrap';
    });
    const clipped = clippedEls.length;
    const clippedExamples = clippedEls.slice(0, 4).map((el) => `${el.tagName.toLowerCase()} "${(el.textContent || '').trim().slice(0, 30)}" ${el.scrollWidth}>${el.clientWidth}`);
    const body = getComputedStyle(document.body).fontFamily;
    const h1 = document.querySelector('main h1, h1');
    return {
      overflowX, small: small.length,
      smallExamples: small.slice(0, 4).map((el) => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24)}" ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`),
      clipped, clippedExamples, font: body.split(',')[0].replace(/["']/g, ''),
      h1: h1 ? { text: h1.textContent?.trim().slice(0, 40), size: getComputedStyle(h1).fontSize, weight: getComputedStyle(h1).fontWeight } : null,
      fontsLoaded: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family} ${f.weight}`).slice(0, 6),
    };
  });
}

// --- run ----------------------------------------------------------------------------------------------
await mkdir(OUT, { recursive: true });
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--font-render-hinting=none'] });
const metrics = [];
const external = new Set();
try {
  for (const s of CP16_SCENES) {
    if (ONLY && !ONLY.includes(s.name)) continue;
    const vps = s.viewport ? [s.viewport] : VPS;
    for (const vpName of vps) {
      const vp = VIEWPORTS[vpName];
      for (const theme of THEMES) {
        for (const design of DESIGNS) {
          const page = await browser.newPage();
          page.on('request', (r) => { const u = r.url(); if (!u.startsWith('http://127.0.0.1') && !u.startsWith('data:') && !u.startsWith('blob:')) external.add(u); });
          await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: 2, isMobile: vp.mobile, hasTouch: vp.mobile });
          await page.evaluateOnNewDocument((c) => { try {
            localStorage.setItem('afiyeat-design-preview-v1', JSON.stringify(c));
            // A simulated failure lasts for this scene only (cleared on its first load, kept on reloads).
            if (!sessionStorage.getItem('cp16-started')) { localStorage.removeItem('afiyeat-demo-fail'); sessionStorage.setItem('cp16-started', '1'); }
          } catch { /* */ } },
            { design, theme, text: TEXT, switcher: false, editorial: false });
          // Layout shift after first paint (fonts swapping in would show here).
          await page.evaluateOnNewDocument(() => {
            window.__cls = 0;
            try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch { /* */ }
          });
          const src = s.base ?? s;
          try {
            await page.goto(`${base}?reset#${src.path ?? s.path}`, { waitUntil: 'networkidle0' });
            await page.evaluate(() => history.replaceState(null, '', location.pathname + location.hash));
            await sleep(src.settle ?? 900);
            const cls = await page.evaluate(() => window.__cls);
            if (src.steps) await src.steps(page);
            await sleep(600);
            const m = await measure(page);
            metrics.push({ scene: s.name, viewport: vpName, theme, design, text: TEXT, clsAtLoad: Number(cls.toFixed(4)), ...m });
            await page.screenshot({ path: path.join(OUT, `${s.name}__${vpName}__${theme}__${design}${TEXT !== 1 ? `__text${TEXT}` : ''}.png`) });
          } catch (e) {
            metrics.push({ scene: s.name, viewport: vpName, theme, design, error: String(e.message ?? e) });
          }
          await page.close();
        }
      }
    }
  }
} finally {
  await browser.close();
  server.close();
}
const name = `metrics${TEXT !== 1 ? `-text${TEXT}` : ''}${ONLY ? `-${ONLY.join('+')}` : ''}.json`;
await writeFile(path.join(OUT, name), JSON.stringify({ satoshiInstalled: haveSatoshi, externalRequests: [...external], metrics }, null, 2));
for (const m of metrics) console.log(`${m.scene.padEnd(18)} ${m.viewport.padEnd(8)} ${m.theme.padEnd(5)} ${m.design.padEnd(8)} ${m.error ? `ERROR ${m.error}` : `font=${m.font} overflowX=${m.overflowX} small=${m.small} clipped=${m.clipped} cls=${m.clsAtLoad}`}`);
console.log(`external requests: ${external.size ? [...external].join(', ') : 'none'}`);
