#!/usr/bin/env node
// CP15.1: measure how the add/edit item editors fit real iPhone viewports (not just widths).
// Serves dist-demo/, opens each editor at 390×844 and 320×568 (and optionally with large text),
// screenshots it, and measures:
//   - overflow:   how far the editor's scrolling body (or the dialog itself) runs past what's visible (px)
//   - saveVisible: whether the primary Save/Add button is fully on screen without scrolling
//   - smallTargets: tappable controls smaller than 44×44 px (inputs are judged by height only)
//
//   node scripts/preview/editor-fit.mjs [--out preview-shots/cp15.1-before] [--only shared-add,custom-edit] [--text 1.3]
import http from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ROOT = path.resolve('dist-demo');
const OUT = path.resolve(opt('--out', 'preview-shots/editor-fit'));
const ONLY = opt('--only', '') ? opt('--only').split(',') : null;
const TEXT = Number(opt('--text', '1'));
// --keyboard: the visible area with the iPhone keyboard open (844 - 336 pt keyboard), which is what 100dvh follows.
const VIEWPORTS = args.includes('--keyboard') ? [{ width: 390, height: 508 }] : [{ width: 390, height: 844 }, { width: 320, height: 568 }];
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
if (!existsSync(path.join(ROOT, 'index.html'))) { console.error('Run npm run build:demo first.'); process.exit(2); }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const server = http.createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(ROOT, p === '/' ? 'index.html' : p);
  if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  try { res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(await readFile(file)); }
  catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/index.html`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- helpers (work on the old and the new UI: they look for any of several labels) ---
async function clickAny(page, labels, scope = 'document') {
  const ok = await page.evaluate((ls, sc) => {
    const root = sc === 'dialog' ? [...document.querySelectorAll('[role="dialog"]')].pop() ?? document : document;
    const els = [...root.querySelectorAll('button, a, [role="tab"], [role="menuitem"], [role="option"], [role="radio"]')].filter((e) => e.getClientRects().length);
    for (const l of ls) {
      const re = l instanceof Object && l.re ? new RegExp(l.re, 'i') : null;
      const el = els.find((e) => {
        const t = (e.textContent ?? '').trim(), a = e.getAttribute('aria-label') ?? '';
        return re ? re.test(t) || re.test(a) : t === l || a === l;
      });
      if (el) { el.scrollIntoView({ block: 'center' }); el.click(); return true; }
    }
    return false;
  }, labels, scope);
  if (!ok) throw new Error(`nothing to tap: ${JSON.stringify(labels)}`);
  await sleep(700);
}
async function clickTextContaining(page, text) {
  const ok = await page.evaluate((t) => {
    const el = [...document.querySelectorAll('main button, main a, main [role="button"], main li, main div[tabindex]')]
      .filter((e) => e.getClientRects().length).find((e) => (e.textContent ?? '').includes(t) && e.children.length < 12);
    if (!el) return false;
    el.scrollIntoView({ block: 'center' });
    el.click();
    return true;
  }, text);
  if (!ok) throw new Error(`nothing containing "${text}"`);
  await sleep(800);
}
async function openList(page, name) {
  const ok = await page.evaluate((n) => {
    const el = [...document.querySelectorAll('main button')].find((b) => b.querySelector('span span')?.textContent?.trim() === n);
    if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true;
  }, name);
  if (!ok) throw new Error(`no list "${name}"`);
  await sleep(900);
}
const demoDb = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('afiyeat-demo-db-v1') ?? '{}'));
async function go(page, route) {
  await page.goto(`${base}#${route}`, { waitUntil: 'networkidle0' }).catch(() => undefined);
  await page.evaluate((r) => { if (location.hash !== `#${r}`) location.hash = r; }, route);
  await sleep(1100);
}
async function setDestination(page, key) {
  await page.evaluate((k) => {
    const d = JSON.parse(localStorage.getItem('afiyeat-demo-db-v1'));
    const dest = k.startsWith('custom:') ? `custom:${d.custom_lists.find((l) => l.name === k.slice(7)).id}` : k;
    localStorage.setItem('afiyeat:add-item:recent-destinations', JSON.stringify([dest]));
    localStorage.setItem('afiyeat:add-item:last-destination', dest);
  }, key);
}
async function sharedListRoute(page) {
  const d = await demoDb(page);
  return `/my-lists/shared/${d.shared_lists[0].id}`;
}

// --- the editors ---
const SCENARIOS = [
  { name: 'universal-add-restaurant', run: async (p) => { await go(p, '/my-lists'); await setDestination(p, 'restaurants'); await go(p, '/my-lists'); await clickAny(p, ['Add item']); } },
  { name: 'universal-add-custom', run: async (p) => { await go(p, '/my-lists'); await setDestination(p, 'custom:Coffee Shops'); await go(p, '/my-lists'); await clickAny(p, ['Add item']); } },
  // CP15.1: Universal Add into a shared list (its own statuses, categories and fields).
  { name: 'universal-add-shared', run: async (p) => {
    await go(p, '/my-lists');
    await p.evaluate(() => {
      const d = JSON.parse(localStorage.getItem('afiyeat-demo-db-v1'));
      const k = `shared:${d.shared_lists[0].id}`;
      localStorage.setItem('afiyeat:add-item:recent-destinations', JSON.stringify([k]));
      localStorage.setItem('afiyeat:add-item:last-destination', k);
    });
    await go(p, '/my-lists'); await clickAny(p, ['Add item']);
  } },
  { name: 'restaurant-add', run: async (p) => { await go(p, '/my-list'); await clickAny(p, ['Add place']); } },
  { name: 'restaurant-edit', run: async (p) => {
    await go(p, '/my-list');
    const d = await demoDb(p);
    const r = d.restaurants.find((x) => x.status === 'went_to') ?? d.restaurants[0];
    await go(p, `/my-list?item=${r.id}`);
    await clickAny(p, ['Edit', 'Edit details', { re: '^Edit' }], 'dialog');
  } },
  { name: 'custom-edit', run: async (p) => {
    await go(p, '/my-lists');
    const d = await demoDb(p);
    const l = d.custom_lists.find((x) => x.name === 'Coffee Shops');
    const it = d.custom_list_items.find((x) => x.list_id === l.id);
    await go(p, `/my-lists/${l.id}?item=${it.id}`);
    await clickAny(p, ['Edit details', 'Edit'], 'dialog');
  } },
  { name: 'custom-edit-books', run: async (p) => {
    await go(p, '/my-lists');
    const d = await demoDb(p);
    const l = d.custom_lists.find((x) => x.name === 'Books');
    const it = d.custom_list_items.find((x) => x.list_id === l.id);
    await go(p, `/my-lists/${l.id}?item=${it.id}`);
    await clickAny(p, ['Edit details', 'Edit'], 'dialog');
  } },
  { name: 'shared-add', run: async (p) => {
    await go(p, '/my-lists'); await go(p, await sharedListRoute(p));
    await clickAny(p, [{ re: '^Add' }, { re: '^Search a' }, { re: '^\\+' }]);
    // The new list's quick add opens a small sheet; its full editor is reached via "Add details".
    await p.evaluate(() => {
      const b = [...document.querySelectorAll('[role="dialog"] button')].find((e) => /add details|more details/i.test(e.textContent ?? ''));
      if (b) b.click();
    });
    await sleep(700);
  } },
  { name: 'shared-edit', run: async (p) => {
    await go(p, '/my-lists'); await go(p, await sharedListRoute(p));
    // Current UI: the item opens its sheet (Edit details). Older UI: the card's options menu (Edit).
    const opened = await p.evaluate(() => !![...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Restaurant options'));
    if (opened) {
      const h = await p.evaluateHandle(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Restaurant options'));
      await h.asElement().click(); await sleep(500);
      await clickAny(p, ['Edit']);
      // Some versions open the item's detail first, with Edit inside it.
      await p.evaluate(() => { const b = [...([...document.querySelectorAll('[role="dialog"]')].pop()?.querySelectorAll('button') ?? [])].find((e) => (e.textContent ?? '').trim() === 'Edit'); b?.click(); });
      await sleep(700);
    } else {
      await clickTextContaining(p, 'Rooftop at The Vista');
      await clickAny(p, ['Edit details', 'Edit', { re: '^Edit' }], 'dialog');
    }
  } },
  { name: 'quick-add-place', run: async (p) => { await go(p, '/my-lists'); await openList(p, 'Coffee Shops'); await clickAny(p, ['Search a café']); } },
];

async function measure(page) {
  return page.evaluate(() => {
    const vh = window.innerHeight, vw = window.innerWidth;
    const dialogs = [...document.querySelectorAll('[role="dialog"]')].filter((d) => d.getClientRects().length);
    const dlg = dialogs.pop();
    if (!dlg) return { error: 'no editor open' };
    const rect = dlg.getBoundingClientRect();
    // The element that scrolls: the dialog itself or something inside it.
    const scrollers = [dlg, ...dlg.querySelectorAll('*')].filter((e) => {
      const s = getComputedStyle(e);
      return /(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1;
    });
    const overflowInside = scrollers.reduce((m, e) => Math.max(m, e.scrollHeight - e.clientHeight), 0);
    const pageOverflow = Math.max(0, Math.round(rect.bottom - vh), Math.round(-rect.top));
    const buttons = [...dlg.querySelectorAll('button, [type="submit"]')].filter((b) => b.getClientRects().length);
    const save = dlg.querySelector('[data-testid="editor-save"]') ?? buttons.find((b) => /^(save|add\b|add to|add item|save changes|update|done)/i.test((b.textContent ?? '').trim()) && !/details|photo|status|category|another/i.test(b.textContent ?? ''));
    const sr = save?.getBoundingClientRect();
    const saveVisible = !!sr && sr.top >= 0 && sr.bottom <= vh && sr.top >= rect.top - 1 && sr.bottom <= rect.bottom + 1
      && !scrollers.some((s) => { const r = s.getBoundingClientRect(); return s.contains(save) && (sr.bottom > r.bottom + 1 || sr.top < r.top - 1); });
    const targets = [...dlg.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role="radio"], [role="checkbox"], [role="switch"], [role="slider"]')]
      .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
    const small = targets.filter((e) => {
      const r = e.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const isField = /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName);
      return isField ? r.height < 44 - 0.5 : (r.height < 44 - 0.5 || r.width < 44 - 0.5);
    }).map((e) => `${e.tagName.toLowerCase()}:${((e.getAttribute('aria-label') || e.textContent || e.getAttribute('placeholder') || '').trim().slice(0, 18))}:${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`);
    return {
      viewport: `${vw}x${vh}`,
      dialogHeight: Math.round(rect.height),
      overflow: Math.round(Math.max(overflowInside, pageOverflow)),
      saveLabel: save ? (save.textContent ?? '').trim().slice(0, 24) : null,
      saveVisible,
      smallTargets: small.length,
      smallExamples: small.slice(0, 6),
    };
  });
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--font-render-hinting=none'] });
await mkdir(OUT, { recursive: true });
const results = [];
try {
  for (const vp of VIEWPORTS) {
    for (const sc of SCENARIOS) {
      if (ONLY && !ONLY.includes(sc.name)) continue;
      const page = await browser.newPage();
      await page.setViewport({ ...vp, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await page.evaluateOnNewDocument((scale) => {
        localStorage.clear();
        if (scale !== 1) document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${16 * scale}px`; });
      }, TEXT);
      // CP16A: --design host|satoshi|current, set after the clear above (the preview switcher hidden; it
      // applies the same text scale itself, so the two agree).
      await page.evaluateOnNewDocument((d, scale) => { try { localStorage.setItem('afiyeat-design-preview-v1', JSON.stringify({ design: d, theme: 'light', text: scale, switcher: false })); } catch {} }, opt('--design', 'current'), TEXT);
      try {
        await sc.run(page);
        await sleep(500);
        const m = await measure(page);
        results.push({ scenario: sc.name, ...m });
        await page.screenshot({ path: path.join(OUT, `${sc.name}-${vp.width}x${vp.height}${TEXT !== 1 ? `-text${TEXT}` : ''}.png`) });
      } catch (e) {
        results.push({ scenario: sc.name, viewport: `${vp.width}x${vp.height}`, error: e.message });
        await page.screenshot({ path: path.join(OUT, `FAILED-${sc.name}-${vp.width}x${vp.height}.png`) }).catch(() => undefined);
      }
      await page.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
await writeFile(path.join(OUT, `fit${TEXT !== 1 ? `-text${TEXT}` : ''}${args.includes('--keyboard') ? '-keyboard' : ''}.json`), JSON.stringify(results, null, 2));
for (const r of results) {
  console.log(r.error
    ? `${r.scenario.padEnd(26)} ${r.viewport}  ERROR ${r.error}`
    : `${r.scenario.padEnd(26)} ${r.viewport}  overflow ${String(r.overflow).padStart(4)}px  save ${r.saveVisible ? 'visible' : 'HIDDEN '} (${r.saveLabel ?? '-'})  small ${r.smallTargets}`);
}
