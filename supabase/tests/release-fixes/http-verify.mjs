#!/usr/bin/env node
// Release fixes before the 1.1 production window, on a fresh disposable Supabase stack
// AFTER guest-browsing/http-verify.mjs and cp24/http-verify.mjs (so 3a-9e are applied).
//   1. 9d.1 guest request limits through the real API: 429 above the limit, 503 when paused,
//      the hard signed-out switch, the rollback, and which client-address header the gate saw.
//   2. Shared-list photos: stored with a 60-second cache lifetime, served with it, and a signed
//      URL stops working after it expires.
// Real GoTrue, PostgREST and Storage; SQL only for setup and observation.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import postgres from 'postgres';
import { localStack } from '../guest-browsing/local-stack.mjs';

const { api, anon, db } = localStack();
const sql = postgres(db, { max: 2, onnotice: () => undefined });
const tag = randomBytes(4).toString('hex');
const proposal = (f) => readFile(new URL(`../../../db/proposals/${f}`, import.meta.url), 'utf8');
let total = 0;
const evidence = {};

async function check(name, test) {
  try { await test(); total++; console.log(`PASS  ${name}`); }
  catch (error) { console.error(`FAIL  ${name}: ${error.message}`); throw error; }
}
async function http(method, route, { token = anon, body, headers = {}, raw = false } = {}) {
  const isBytes = body instanceof Uint8Array;
  const r = await fetch(`${api}${route}`, {
    method, redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { apikey: anon, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(isBytes ? {} : { 'Content-Type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : isBytes ? body : JSON.stringify(body),
  });
  const buf = Buffer.from(await r.arrayBuffer());
  let json = null;
  if (!raw) { try { json = buf.length ? JSON.parse(buf.toString()) : null; } catch { json = null; } }
  return { status: r.status, json, buf, headers: r.headers };
}
async function signup(label) {
  const r = await http('POST', '/auth/v1/signup', { body: { email: `fix-${label}-${tag}@example.test`, password: randomBytes(18).toString('base64url') } });
  assert.equal(r.status, 200, `signup ${r.status}`);
  return { id: r.json.user.id, token: r.json.access_token };
}
const presets = (token, headers = {}) => http('POST', '/rest/v1/rpc/guest_collection_presets', { token, body: {}, headers });
const limits = (perClient, all = 100000, enabled = true) =>
  sql`UPDATE afiyeat_guest.request_limits SET per_client_per_minute = ${perClient}, all_clients_per_minute = ${all}, enabled = ${enabled}, updated_at = now()`;
const until = async (fn, ok, tries = 40) => { let r; for (let i = 0; i < tries; i++) { r = await fn(); if (ok(r)) return r; await delay(250); } return r; };

const member = await signup('member');

// ------------------------------------------------------------------ 9d.1 through the API
await check('9d.1 applies as postgres on top of the cumulative sequence (twice, harmlessly)', async () => {
  const file = await proposal('guest_browsing_rate_limit.sql');
  await sql.begin((tx) => tx.unsafe(file).simple());
  await sql.begin((tx) => tx.unsafe(file).simple());
  await sql`NOTIFY pgrst, 'reload schema'`;
  await sql`DELETE FROM afiyeat_guest.request_counts`;
  const r = await until(() => presets(anon), (x) => x.status === 200);
  assert.equal(r.status, 200, `guest call after apply: HTTP ${r.status}`);
});

await check('signed-out calls above the per-client limit get HTTP 429 and are not counted', async () => {
  await sql`DELETE FROM afiyeat_guest.request_counts`;
  await limits(3);
  for (let i = 0; i < 3; i++) assert.equal((await presets(anon)).status, 200);
  const r = await presets(anon);
  assert.equal(r.status, 429, `HTTP ${r.status} ${JSON.stringify(r.json)}`);
  assert.match(String(r.json?.message), /Too many requests/);
  const [{ hits }] = await sql`SELECT max(hits)::int hits FROM afiyeat_guest.request_counts WHERE client_key <> 'all'`;
  assert.equal(hits, 3);
  const sources = await sql`SELECT DISTINCT key_source FROM afiyeat_guest.request_counts WHERE client_key <> 'all'`;
  evidence.address_header_seen_by_gate_locally = sources.map((s) => s.key_source);
});

await check('signed-in callers are not counted', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await presets(member.token)).status, 200);
});

await check('the all-clients limit refuses rotating addresses with 429', async () => {
  await sql`DELETE FROM afiyeat_guest.request_counts`;
  await limits(1000, 2);
  const seen = [];
  for (let n = 1; n <= 4; n++) seen.push((await presets(anon, { 'X-Forwarded-For': `192.0.2.${n}` })).status);
  assert.deepEqual(seen.slice(0, 2), [200, 200]);
  assert.ok(seen.slice(2).every((s) => s === 429), `statuses ${seen}`);
});

await check('the operator switch pauses every guest function with 503 for everyone, and resumes', async () => {
  await sql`DELETE FROM afiyeat_guest.request_counts`;
  await limits(120, 3000, false);
  for (const fn of ['guest_collections', 'guest_collection_presets', 'guest_search_profiles']) {
    const body = fn === 'guest_search_profiles' ? { p_query: 'abc' } : {};
    const a = await http('POST', `/rest/v1/rpc/${fn}`, { body });
    assert.equal(a.status, 503, `${fn} anon HTTP ${a.status}`);
  }
  assert.equal((await presets(member.token)).status, 503);
  assert.equal((await http('POST', '/rest/v1/rpc/my_guest_visibility', { token: member.token, body: {} })).status, 200, 'owner settings stay available');
  await limits(120, 3000, true);
  assert.equal((await presets(anon)).status, 200);
});

await check('the hard switch removes signed-out access only and is reversible', async () => {
  await sql.begin(async (tx) => tx.unsafe(await proposal('guest_browsing_signed_out_off.sql')).simple());
  const off = await until(() => presets(anon), (x) => x.status !== 200);
  assert.ok([401, 403].includes(off.status), `anon HTTP ${off.status}`);
  assert.equal((await presets(member.token)).status, 200);
  await sql.begin(async (tx) => tx.unsafe(await proposal('guest_browsing_signed_out_on.sql')).simple());
  assert.equal((await until(() => presets(anon), (x) => x.status === 200)).status, 200);
});

await check('the 9d.1 rollback restores 9d behaviour without limits, and 9d.1 re-applies', async () => {
  await sql.begin(async (tx) => tx.unsafe(await proposal('guest_browsing_rate_limit_rollback.sql')).simple());
  await sql`NOTIFY pgrst, 'reload schema'`;
  const [{ v }] = await sql`SELECT provolatile v FROM pg_proc WHERE oid = 'public.guest_collection_presets()'::regprocedure`;
  assert.equal(v, 's');
  for (let i = 0; i < 5; i++) assert.equal((await until(() => presets(anon), (x) => x.status === 200)).status, 200);
  await sql.begin(async (tx) => tx.unsafe(await proposal('guest_browsing_rate_limit.sql')).simple());
  await sql`NOTIFY pgrst, 'reload schema'`;
  await sql`DELETE FROM afiyeat_guest.request_counts`;
  assert.equal((await until(() => presets(anon), (x) => x.status === 200)).status, 200);
});

// ------------------------------------------------------------------ shared-photo signed URLs
const partner = await signup('partner');
const jpeg = new Uint8Array(Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP////////////////////////////////////////////////////////////////////////////////////8AAAsIAAEAAQEBEQD/xAAUAAEAAAAAAAAAAAAAAAAAAAAD/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAAPwBH/9k=', 'base64'));
let key;
await check('a shared-list photo uploaded with the app\'s cacheControl keeps a 60-second cache lifetime', async () => {
  let r = await http('POST', '/rest/v1/shared_lists', { token: member.token, body: { name: `Fix ${tag}`, user_a: member.id, user_b: partner.id }, headers: { Prefer: 'return=representation' } });
  assert.equal(r.status, 201, `list HTTP ${r.status}`);
  const list = r.json[0].id;
  await sql`UPDATE public.shared_lists SET show_photos = true WHERE id = ${list}`;
  r = await http('POST', '/rest/v1/shared_list_items', { token: member.token, body: { list_id: list, added_by: member.id, name: 'Fix item', status: 'to_go' }, headers: { Prefer: 'return=representation' } });
  assert.equal(r.status, 201, `item HTTP ${r.status}`);
  key = `${list}/${r.json[0].id}/p.jpg`;
  // supabase-js sends cacheControl '60' as "cache-control: max-age=60".
  r = await http('POST', `/storage/v1/object/shared-list-images/${key}`, { token: member.token, body: jpeg, headers: { 'Content-Type': 'image/jpeg', 'cache-control': 'max-age=60' } });
  assert.equal(r.status, 200, `upload HTTP ${r.status}`);
  r = await http('POST', '/rest/v1/shared_list_item_images', { token: member.token, body: { item_id: key.split('/')[1], list_id: list, image_url: key }, headers: { Prefer: 'return=minimal' } });
  assert.equal(r.status, 201, `record HTTP ${r.status}`);
  const [{ cc }] = await sql`SELECT metadata->>'cacheControl' cc FROM storage.objects WHERE bucket_id = 'shared-list-images' AND name = ${key}`;
  assert.equal(cc, 'max-age=60');
  evidence.stored_cache_control = cc;
});

// The served Cache-Control header comes from the object's stored metadata (checked above). The local
// file-backed Storage used here may not echo it, so the served value is recorded, and asserted only
// when present; the hosted check happens in the window's acceptance step.
await check('a signed URL serves the photo, then stops working once it expires (served Cache-Control recorded)', async () => {
  const s = await http('POST', `/storage/v1/object/sign/shared-list-images/${key}`, { token: partner.token, body: { expiresIn: 3 } });
  assert.equal(s.status, 200, `sign HTTP ${s.status}`);
  const url = `${api}/storage/v1${s.json.signedURL}`;
  const first = await fetch(url, { signal: AbortSignal.timeout(15000) });
  assert.equal(first.status, 200);
  evidence.signed_response_cache_control = first.headers.get('cache-control');
  if (first.headers.get('cache-control') != null) assert.match(first.headers.get('cache-control'), /max-age=60/);
  await first.arrayBuffer();
  await delay(5000);
  const later = await fetch(url, { signal: AbortSignal.timeout(15000) });
  assert.ok([400, 401, 403].includes(later.status), `expired URL HTTP ${later.status}`);
  evidence.expired_signed_url_status = later.status;
});

await check('the server does not cap a member\'s requested expiry (recorded: the 60-second limit is client-side)', async () => {
  const s = await http('POST', `/storage/v1/object/sign/shared-list-images/${key}`, { token: member.token, body: { expiresIn: 86400 } });
  evidence.member_can_sign_for_one_day = s.status === 200;
});

// Leave 9d.1 applied with its shipped defaults and empty counters, for the guest regression re-run.
await sql`UPDATE afiyeat_guest.request_limits SET enabled = true, per_client_per_minute = 120, all_clients_per_minute = 3000, updated_at = now()`;
await sql`DELETE FROM afiyeat_guest.request_counts`;
evidence.left_applied_with_defaults = true;

console.log(JSON.stringify({ evidence }));
console.log(`Release fixes HTTP: ${total}/${total} passed`);
await sql.end();
