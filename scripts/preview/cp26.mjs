// CP26 demo screenshots: My World by place (regions, wine and coffee regions, a multi-country region) and the
// geographic selector with a suggestion. Synthetic data only; no network beyond localhost.
//   npm run build:demo && node scripts/preview/cp26.mjs <out-dir>
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const OUT = path.resolve(process.argv[2] ?? 'preview-shots/cp26');
const ROOT = path.resolve('dist-demo');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.bin': 'application/octet-stream' };
const server = http.createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(ROOT, p === '/' ? 'index.html' : p);
  try { res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(await readFile(file)); } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
await mkdir(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('request', (r) => { const u = r.url(); if (!u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:')) errors.push(`EXTERNAL ${u}`); });
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.evaluateOnNewDocument(() => {
  localStorage.setItem('afiyeat-demo-globe-distribution', 'regional');
  localStorage.setItem('afiyeat-globe-quality', 'standard');
});
const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
const click = (sel) => page.evaluate((s) => document.querySelector(s)?.click(), sel);
const clickText = (text) => page.evaluate((t) => [...document.querySelectorAll('button,[role=tab],a')].find((b) => b.textContent?.trim() === t)?.click(), text);
const globe = (fn, ...a) => page.evaluate(fn, ...a);
const ready = async () => { for (let i = 0; i < 60; i++) { if (await page.evaluate(() => !document.querySelector('[data-testid=globe-loading]') && !!window.__afiyeatGlobe?.current)) return; await sleep(500); } };

await page.goto(`${origin}/index.html?reset&globe#/my-passport`, { waitUntil: 'networkidle0' });
await page.evaluate(() => document.querySelector('[data-testid=my-world]')?.scrollIntoView({ block: 'start' }));
await ready();

const stage = async (tab, view, name) => {
  await page.click(`[data-testid=world-tab-${tab}]`);
  await sleep(500);
  await globe((v) => window.__afiyeatGlobe.current.goTo(v), view);
  await sleep(1800);
  await page.evaluate(() => document.querySelector('[data-testid=my-world]')?.scrollIntoView({ block: 'start' }));
  await sleep(400);
  await shot(name);
};
await stage('wines', { lon: 2, lat: 43, distance: 2.0 }, '1-wines-tuscany-bordeaux-rioja');
await stage('cuisines', { lon: 40, lat: 30, distance: 2.6 }, '2-cuisines-middle-east-tuscany');
await stage('travel', { lon: -118, lat: 37, distance: 2.0 }, '3-travel-california-only');
await stage('coffee', { lon: 38.5, lat: 7, distance: 1.6 }, '4-coffee-yirgacheffe');

// Details for a region, from the accessible list.
await page.click('[data-testid=world-tab-wines]');
await sleep(400);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Find a place')?.click());
await sleep(600);
await shot('5-places-list');
await page.evaluate(() => [...document.querySelectorAll('[data-testid=place-row]')].find((b) => b.dataset.id === 'reg:ITA:Toscana')?.click());
await sleep(2000);
await shot('6-tuscany-details');
await page.keyboard.press('Escape');
await sleep(300);
await page.evaluate(() => [...document.querySelectorAll('[data-testid=place-row]')].length);
// Napa: no boundary, said so.
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Find a place')?.click());
await sleep(500);
await page.evaluate(() => [...document.querySelectorAll('[data-testid=place-row]')].find((b) => b.dataset.id === 'area:napa')?.click());
await sleep(1500);
await shot('7-napa-no-boundary');
// One list only.
await page.keyboard.press('Escape');
await sleep(300);
await page.select('[data-testid=world-list]', await page.evaluate(() => [...document.querySelectorAll('[data-testid=world-list] option')].find((o) => o.textContent.startsWith('Wish'))?.value));
await globe(() => window.__afiyeatGlobe.current.goTo({ lon: 3, lat: 46, distance: 2.0 }));
await sleep(1800);
await page.evaluate(() => document.querySelector('[data-testid=my-world]')?.scrollIntoView({ block: 'start' }));
await shot('8-wines-one-list');
const stats = await globe(() => window.__afiyeatGlobe.current.stats());
// The geographic selector: a coffee's Origin suggestion, then the picker's search.
await page.goto(`${origin}/index.html?reset#/my-lists`, { waitUntil: 'networkidle0' });
await sleep(1200);
await page.evaluate(() => [...document.querySelectorAll('button,a')].find((x) => /^Coffee Beans\d/.test(x.textContent.trim()))?.click());
await sleep(1500);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add a coffee')?.click());
await sleep(1000);
await (await page.$('[role=dialog] input')).type('Ethiopia Yirgacheffe');
await sleep(500);
await page.evaluate(() => [...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === 'Save and add details')?.click());
await sleep(1500);
await page.evaluate(() => document.querySelector('[data-testid=row-details]')?.click());
await sleep(1000);
await page.evaluate(() => [...document.querySelectorAll('[role=dialog] button')].find((b) => /^More details/.test(b.textContent.trim()))?.click());
await sleep(1500);
await page.evaluate(() => document.querySelector('[data-testid=geo-coffee]')?.scrollIntoView({ block: 'center' }));
await sleep(400);
await shot('9-coffee-origin-suggestion');
await page.evaluate(() => [...document.querySelectorAll('[data-testid=geo-coffee] button')].find((b) => /^Choose/.test(b.getAttribute('aria-label') ?? ''))?.click());
await sleep(1000);
// CP26.1: browse without typing - scroll to the countries, then open one.
await page.evaluate(() => { document.activeElement?.blur(); const l = document.querySelector('[data-testid=geo-results]'); l.scrollTop = 56 * 66; l.dispatchEvent(new Event('scroll')); });
await sleep(700);
await shot('12-geo-browse-scroll');
await page.evaluate(() => { const l = document.querySelector('[data-testid=geo-results]'); l.scrollTop = 0; l.dispatchEvent(new Event('scroll')); });
await sleep(300);
await page.evaluate(() => [...document.querySelectorAll('[data-testid=geo-browse-open]')].find((b) => b.dataset.country === 'Colombia')?.click());
await sleep(700);
await shot('13-geo-browse-country');
await page.evaluate(() => document.querySelector('[data-testid=geo-browse-back]')?.click());
await sleep(300);
await page.type('[data-testid=geo-search]', 'huil');
await sleep(600);
await shot('10-geo-picker-search');
await page.evaluate(() => { const i = document.querySelector('[data-testid=geo-search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ''); i.dispatchEvent(new Event('input', { bubbles: true })); });
await page.type('[data-testid=geo-search]', 'middle');
await sleep(600);
await shot('11-geo-picker-region');
console.log(JSON.stringify({ stats: { textureBytes: stats?.textureBytes, pickBytes: stats?.pickBytes, quality: stats?.quality }, errors }));
await browser.close();
server.close();
