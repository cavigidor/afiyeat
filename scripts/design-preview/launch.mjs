#!/usr/bin/env node
// Afiyeat demo preview with the CP16 production design (local only; nothing is deployed).
//
//   npm run design:preview                 build the demo app and open it in your browser
//   npm run design:preview -- --no-build   reuse the last build
//   npm run design:preview -- --port 4400  another port
//   npm run design:preview -- --guest      open signed out, on Afiyeat Picks (CP17 guest browsing)
//   npm run design:preview -- --home       open signed out, on the public homepage (CP19)
//   npm run design:preview -- --loading    CP20 loading states with a simulated network (Fast/Normal/Slow/Offline)
//   npm run design:preview -- --launch     CP21A opening animation preview (cold launch, session, appearance)
//   npm run design:preview -- --motion     CP23A motion: Current / Proposed, Reduce Motion, slow playback, shortcuts
//   npm run design:preview -- --globe      CP22A My World topographic globe (synthetic data, My Passport)
//
// The demo runs on invented demo data with an in-browser fake backend: it never talks to Afiyeat's
// servers and writes nothing outside your browser's local storage. Light / dark follow your Mac's
// appearance (System Settings > Appearance), live. Stop it with Ctrl+C.
import { spawnSync, spawn } from 'node:child_process';
import { existsSync, statSync, createReadStream } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
process.chdir(repo);
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const value = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const PORT = Number(value('--port') ?? 4320);

const run = (cmd, cmdArgs) => {
  const r = spawnSync(cmd, cmdArgs, { stdio: 'inherit' });
  if (r.status !== 0) { console.error(`\n✖ ${cmd} ${cmdArgs.join(' ')} failed.`); process.exit(r.status ?? 1); }
};

if (!existsSync(path.join(repo, 'node_modules'))) run('npm', ['ci']);
if (!flag('--no-build') || !existsSync(path.join(repo, 'dist-demo', 'index.html'))) run('npm', ['run', 'build:demo']);

const ROOT = path.join(repo, 'dist-demo');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.webp': 'image/webp', '.ico': 'image/x-icon' };
http.createServer((req, res) => {
  const p = decodeURIComponent((req.url ?? '/').split('?')[0]);
  let file = path.normalize(path.join(ROOT, p === '/' ? 'index.html' : p));
  if (!file.startsWith(ROOT) || !existsSync(file) || statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => {
  const url = flag('--motion') ? `http://127.0.0.1:${PORT}/?reset&motion#/explore`
    : flag('--globe') ? `http://127.0.0.1:${PORT}/?reset&globe#/my-passport`
    : flag('--launch') ? `http://127.0.0.1:${PORT}/?reset&launch#/`
    : flag('--loading') ? `http://127.0.0.1:${PORT}/?reset&loading#/explore`
    : flag('--home') ? `http://127.0.0.1:${PORT}/?reset&guest#/`
    : flag('--guest') ? `http://127.0.0.1:${PORT}/?reset&guest#/picks` : `http://127.0.0.1:${PORT}/?reset#/explore`;
  console.log(`\n✔ Afiyeat preview: ${url}`);
  if (flag('--motion')) console.log('  Motion panel (bottom right): Current / Proposed, Reduce Motion, Slow ×5, Light / Dark, and shortcuts to each flow.');
  if (flag('--globe')) console.log('  My World is at the top of My Passport. Panel (bottom left): synthetic data sets, Light/Dark, Reduce Motion, failure tests, live performance.');
  if (flag('--launch')) console.log('  Use the dark panel (bottom right): Replay cold launch, account, session check, appearance, Reduce Motion.');
  if (flag('--loading')) console.log('  Use the dark panel (bottom left) to pick a simulated network: Fast, Normal, Slow or Offline.');
  if (flag('--guest') || flag('--home')) console.log('  Signed out. Sign in with any password to continue as the demo user.');
  console.log('  Demo data only. Dark mode follows your Mac\'s appearance. Ctrl+C to stop.\n');
  if (!flag('--no-open')) spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore', detached: true }).unref();
});
