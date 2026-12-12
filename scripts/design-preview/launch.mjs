#!/usr/bin/env node
// CP16A design preview launcher (local only; nothing is deployed and nothing leaves your Mac except the
// optional Satoshi download from Fontshare).
//
//   npm run design:preview                 build the demo app and open it in your browser
//   npm run design:preview -- --no-build   reuse the last build
//   npm run design:preview -- --satoshi ~/Downloads/Satoshi_Complete.zip
//
// The demo uses invented demo data and an in-browser fake backend: it never talks to Afiyeat's servers.
// Use the "Aa" button (top right) to switch between Current / Host Grotesk / Satoshi, light / dark and
// text size. Stop it with Ctrl+C.
//
// Satoshi is licensed by the Indian Type Foundry (ITF Free Font License) and is NOT in the repository.
// The launcher looks for your own download (or downloads it from Fontshare once, if you agree), keeps it
// in .design-preview-fonts/ (git-ignored), and copies it into the demo build only - never into public/,
// so it can't end up in the production app by accident.
import { spawnSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, copyFileSync, readdirSync, statSync, createReadStream, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
process.chdir(repo);
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const value = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const PORT = Number(value('--port') ?? 4320);
const FONT_DIR = path.join(repo, '.design-preview-fonts', 'satoshi');
const SATOSHI = path.join(FONT_DIR, 'Satoshi-Variable.woff2');

const run = (cmd, cmdArgs, opts = {}) => {
  const r = spawnSync(cmd, cmdArgs, { stdio: 'inherit', ...opts });
  if (r.status !== 0) { console.error(`\n✖ ${cmd} ${cmdArgs.join(' ')} failed.`); process.exit(r.status ?? 1); }
};
const find = (dir, name) => {
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) { const hit = find(p, name); if (hit) return hit; } else if (e.toLowerCase() === name.toLowerCase()) return p;
  }
  return null;
};

async function ensureSatoshi() {
  if (existsSync(SATOSHI)) return true;
  let zip = value('--satoshi');
  const guess = path.join(os.homedir(), 'Downloads', 'Satoshi_Complete.zip');
  if (!zip && existsSync(guess)) zip = guess;
  if (!zip) {
    console.log('\nSatoshi (one of the two proposed typefaces) is free from Fontshare under the ITF Free Font License,');
    console.log('but it isn\'t stored in the repository. You can download it now from https://www.fontshare.com/fonts/satoshi');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = process.stdin.isTTY ? (await rl.question('Download Satoshi from Fontshare for this preview? [y/N] ')).trim().toLowerCase() : 'n';
    rl.close();
    if (answer !== 'y') { console.log('→ Continuing without Satoshi: the preview will say so when you pick it.'); return false; }
    zip = path.join(os.tmpdir(), 'Satoshi_Complete.zip');
    run('curl', ['-fL', '--retry', '2', '-o', zip, 'https://api.fontshare.com/v2/fonts/download/satoshi']);
  }
  const tmp = path.join(os.tmpdir(), `satoshi-${Date.now()}`);
  mkdirSync(tmp, { recursive: true });
  run('unzip', ['-q', '-o', zip, '-d', tmp]);
  const font = find(tmp, 'Satoshi-Variable.woff2');
  if (!font) { console.error('✖ Satoshi-Variable.woff2 wasn\'t in that zip.'); return false; }
  mkdirSync(FONT_DIR, { recursive: true });
  copyFileSync(font, SATOSHI);
  const license = find(tmp, 'FFL.txt') ?? find(tmp, 'License.txt');
  if (license) copyFileSync(license, path.join(FONT_DIR, 'LICENSE-ITF-FFL.txt'));
  writeFileSync(path.join(FONT_DIR, 'README.txt'), 'Satoshi by Indian Type Foundry, from Fontshare. Used only by the local CP16 design preview. Not committed.\n');
  console.log(`✔ Satoshi ready${license ? ` (licence text saved to ${path.relative(repo, path.join(FONT_DIR, 'LICENSE-ITF-FFL.txt'))} - please read it)` : ''}.`);
  return true;
}

if (!existsSync(path.join(repo, 'node_modules'))) run('npm', ['ci']);
const haveSatoshi = await ensureSatoshi();
if (!flag('--no-build') || !existsSync(path.join(repo, 'dist-demo', 'index.html'))) run('npm', ['run', 'build:demo']);
if (haveSatoshi) {
  const target = path.join(repo, 'dist-demo', 'design-preview-fonts', 'satoshi');
  mkdirSync(target, { recursive: true });
  copyFileSync(SATOSHI, path.join(target, 'Satoshi-Variable.woff2'));
}

const ROOT = path.join(repo, 'dist-demo');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.webp': 'image/webp', '.ico': 'image/x-icon' };
http.createServer((req, res) => {
  const p = decodeURIComponent((req.url ?? '/').split('?')[0]);
  let file = path.normalize(path.join(ROOT, p === '/' ? 'index.html' : p));
  if (!file.startsWith(ROOT) || !existsSync(file) || statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORT}/?reset#/explore?design=host&switcher=1`;
  console.log(`\n✔ Afiyeat design preview: ${url}`);
  console.log('  Demo data only. Tap "Aa" (top right) to switch design, light/dark and text size. Ctrl+C to stop.\n');
  if (!flag('--no-open')) spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore', detached: true }).unref();
});
