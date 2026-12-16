#!/usr/bin/env node
// Run on a fresh disposable Supabase stack after guest-browsing/http-verify.mjs.
// The API is real GoTrue and PostgREST. SQL is used to set up fixtures, observe
// concurrent transactions, and assert their resulting state.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import postgres from 'postgres';
import { localStack } from '../guest-browsing/local-stack.mjs';

const { api, anon, db } = localStack();
const repeat = process.argv.includes('--verify-only');
const sql = postgres(db, { max: 4, onnotice: () => undefined });
const reviewName = 'review_selected_shared_items';
const copyName = 'copy_selected_shared_items';
const tag = randomBytes(4).toString('hex');
let total = 0;

async function check(name, test) {
  try { await test(); total++; console.log(`PASS  ${name}`); }
  catch (error) { console.error(`FAIL  ${name}: ${error.message}`); throw error; }
}

async function http(method, route, { token = anon, body, headers = {} } = {}) {
  const result = await fetch(`${api}${route}`, {
    method, redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const value = await result.text();
  let json;
  try { json = value ? JSON.parse(value) : null; } catch { json = null; }
  return { status: result.status, json };
}

function expectStatus(response, status) {
  assert.equal(response.status, status, `HTTP ${response.status}, ${response.json?.code ?? '(none)'}: ${response.json?.message ?? ''}`);
  return response.json;
}

async function person(name) {
  const data = expectStatus(await http('POST', '/auth/v1/signup', {
    body: { email: `cp24-${tag}-${name}@example.test`, password: randomBytes(20).toString('base64url') },
  }), 200);
  assert.ok(data.user?.id && data.access_token, 'The local Auth signup must issue a real session');
  return { id: data.user.id, token: data.access_token };
}

const rpc = (fn, actor, body, headers) => http('POST', `/rest/v1/rpc/${fn}`, { token: actor?.token, body, headers });
const input = (actor, partner, items, overrides = {}) => ({
  p_viewer: actor.id, p_kind: 'restaurants', p_source: null, p_items: items,
  p_target: null, p_partner: partner.id, p_name: null, ...overrides,
});
const review = async (actor, args) => expectStatus(await rpc(reviewName, actor, args), 200);
const request = (args, plan, id = randomUUID()) => ({ ...args, p_request: id, p_review: plan.version });
const copy = (actor, args) => rpc(copyName, actor, args);

// Exact legacy select and minimal write response from main at 94e8099.
// Modern-only fields and side effects are checked separately as SQL evidence.
const oldColumns = 'id,name,address,latitude,longitude,status,rating,price_level,notes,added_by,apple_place_id';
const oldItems = (actor, id) => http('GET', `/rest/v1/shared_list_items?select=${oldColumns}&list_id=eq.${id}&order=created_at.desc`, { token: actor?.token });
const observeItem = async (id) => (await sql`SELECT * FROM public.shared_list_items WHERE id=${id}`)[0];
const oldInsert = (actor, list, extras) => http('POST', '/rest/v1/shared_list_items', {
  token: actor.token, headers: { Prefer: 'return=minimal' },
  body: { list_id: list, added_by: actor.id, name: 'Legacy place', status: 'to_go', ...extras },
});
const oldEdit = (actor, item, body) => http('PATCH', `/rest/v1/shared_list_items?id=eq.${item}`, {
  token: actor.token, headers: { Prefer: 'return=minimal' }, body,
});

async function waitForBlockedCopies(expected) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const [activity] = await sql`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE wait_event_type='Lock' AND query ILIKE '%copy_selected_shared_items%'
        AND pid <> pg_backend_pid()`;
    if (activity.waiting >= expected) return;
    await delay(50);
  }
  throw new Error(`Did not observe ${expected} simultaneous PostgREST requests waiting inside PostgreSQL`);
}

async function dropCommittedResponse(actor, payload) {
  let upstream;
  const proxy = createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      upstream = await copy(actor, JSON.parse(Buffer.concat(chunks).toString('utf8')));
    } finally {
      // The upstream response has arrived after PostgreSQL committed. Give
      // the client no response bytes, as with an interrupted connection.
      res.destroy();
    }
  });
  await new Promise((resolve, reject) => proxy.once('error', reject).listen(0, '127.0.0.1', resolve));
  try {
    await assert.rejects(fetch(`http://127.0.0.1:${proxy.address().port}/copy`, {
      method: 'POST', body: JSON.stringify(payload), signal: AbortSignal.timeout(15000),
    }), /fetch failed/);
    return expectStatus(upstream, 200);
  } finally { await new Promise((resolve) => proxy.close(resolve)); }
}

try {
  const [marker] = await sql`SELECT project FROM qa_net.disposable`;
  assert.equal(marker?.project, process.env.QA_PROJECT, 'Wrong disposable stack');
  const [state] = await sql`SELECT to_regprocedure('public.review_selected_shared_items(uuid,text,uuid,uuid[],uuid,uuid,text)') AS cp24,
    to_regclass('public.shared_list_statuses') AS cp15, to_regclass('afiyeat_guest.profile_settings') AS cp17,
    current_setting('server_version') AS postgres`;
  assert.ok(state.cp15 && state.cp17 && !!state.cp24 === repeat,
    'Expected the cumulative baseline or an explicitly selected CP24-only recheck');
  console.log(`Disposable stack ${marker.project}, PostgreSQL ${state.postgres}`);

  const [a, b, outsider] = await Promise.all([person('owner'), person('partner'), person('outsider')]);
  const [destination] = await sql`INSERT INTO public.shared_lists(name,user_a,user_b) VALUES ('Legacy list',${a.id},${b.id}) RETURNING id`;
  const [source] = await sql`INSERT INTO public.shared_lists(name,user_a,user_b) VALUES ('Approved source',${a.id},${b.id}) RETURNING id`;
  const [foreign] = await sql`INSERT INTO public.shared_lists(name,user_a,user_b) VALUES ('Foreign',${a.id},${outsider.id}) RETURNING id`;
  const saved = await sql`INSERT INTO public.restaurants(user_id,name,notes,address,status,visited_at)
    SELECT ${a.id}, 'Reviewed restaurant ' || n, 'private note', '24 Private Street',
           CASE WHEN n=6 THEN 'went_to' ELSE 'to_go' END, CASE WHEN n=6 THEN now() END
    FROM generate_series(1,6) n RETURNING id,name`;

  let legacy;
  await check(repeat ? 'old build can add and read a legacy item with CP24 applied' :
    'old build can add and read a legacy item on the cumulative baseline', async () => {
    expectStatus(await oldInsert(a, destination.id, { notes: 'Existing private note', address: 'Existing owner address' }), 201);
    [legacy] = expectStatus(await oldItems(b, destination.id), 200);
    assert.equal(legacy?.status, 'to_go');
  });

  if (!repeat) {
    const proposal = await readFile(new URL('../../../db/proposals/cp24_selected_shared_items.sql', import.meta.url), 'utf8');
    // The proposal owns its transaction. Send it through a dedicated
    // single-connection client so it cannot share the concurrent test pool.
    const migration = postgres(db, { max: 1, onnotice: () => undefined });
    try { await migration.unsafe(proposal).simple(); } finally { await migration.end(); }
    await sql`NOTIFY pgrst, 'reload schema'`;
  }


  const [ownedFolder] = await sql`INSERT INTO public.folders(user_id,name,color) VALUES (${a.id}, 'Owned folder', '#123456') RETURNING id`;
  const [otherFolder] = await sql`INSERT INTO public.folders(user_id,name,color) VALUES (${b.id}, 'Partner folder', '#234567') RETURNING id`;
  await sql`UPDATE public.restaurants SET folder_ids=ARRAY[${ownedFolder.id}::uuid,${otherFolder.id}::uuid] WHERE id=${saved[0].id}`;
  const args = input(a, b, saved.slice(0, 2).map(({ id }) => id), { p_target: destination.id });
  let approved;
  for (let attempt = 0; attempt < 45; attempt++) {
    const result = await rpc(reviewName, a, args);
    if (result.status === 200) { approved = result.json; break; }
    if (result.status !== 404) expectStatus(result, 200);
    await delay(100);
  }
  assert.ok(approved?.version, 'PostgREST schema cache did not expose the review RPC');

  await check('public RPCs run as caller, anon execution is revoked, and private tables enforce RLS', async () => {
    const rights = await sql`SELECT p.proname, p.prosecdef,
      has_function_privilege('authenticated', p.oid, 'EXECUTE') AS member,
      has_function_privilege('anon', p.oid, 'EXECUTE') AS anonymous
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname IN (${reviewName},${copyName})`;
    assert.equal(rights.length, 2);
    assert.ok(rights.every((row) => row.member && !row.anonymous && !row.prosecdef));
    const tables = await sql`SELECT relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='afiyeat_bulk' AND c.relkind='r'`;
    assert.equal(tables.length, 2);
    assert.ok(tables.every(({ relrowsecurity }) => relrowsecurity));
    const [helper] = await sql`SELECT has_function_privilege('anon', 'afiyeat_bulk.copy_plan(uuid,text,uuid,uuid[],uuid,uuid,text)', 'EXECUTE') AS anonymous`;
    assert.equal(helper.anonymous, false);
  });
  await check('receipts, origins, and internal functions are unreachable through PostgREST', async () => {
    for (const name of ['receipts', 'item_origins']) {
      const response = await http('GET', `/rest/v1/${name}?select=*`, { token: a.token, headers: { 'Accept-Profile': 'afiyeat_bulk' } });
      assert.equal(expectStatus(response, 406).code, 'PGRST106');
    }
    assert.equal(expectStatus(await rpc('copy_plan', a, args, { 'Content-Profile': 'afiyeat_bulk' }), 406).code, 'PGRST106');
    expectStatus(await rpc('copy_plan', a, args), 404);
  });
  await check('restaurant review uses only owned folders and requires no broad table grants', async () => {
    const [rights] = await sql`SELECT
      has_table_privilege('authenticated','public.folders','SELECT') AS folder_read,
      has_table_privilege('authenticated','public.restaurants','UPDATE') AS restaurant_write,
      has_function_privilege('anon','afiyeat_bulk.owned_restaurant_folder_names(uuid)','EXECUTE') AS anon_folders,
      has_function_privilege('anon','afiyeat_bulk.lock_owned_restaurants(uuid[])','EXECUTE') AS anon_locks`;
    assert.deepEqual(rights, { folder_read: false, restaurant_write: false, anon_folders: false, anon_locks: false });
    const categories = approved.items.find(({ id }) => id === saved[0].id).category_map;
    assert.deepEqual(categories, [{ name: 'Owned folder', targetName: null, targetId: null }]);
    expectStatus(await rpc('owned_restaurant_folder_names', a, { p_item: saved[0].id }), 404);
  });
  await check('signed-out callers and forged identities cannot review or mutate', async () => {
    expectStatus(await rpc(reviewName, null, args), 401);
    expectStatus(await copy(null, request(args, approved)), 401);
    expectStatus(await rpc(reviewName, outsider, args), 403);
    expectStatus(await copy(outsider, request(args, approved)), 403);
    expectStatus(await rpc(reviewName, b, { ...args, p_viewer: b.id, p_partner: a.id, p_target: foreign.id }), 403);
    const endpoint = await review(a, { ...args, p_items: [randomUUID()] });
    assert.deepEqual(endpoint.items, []);
  });
  await check('review returns the exact authorized selection without private transfer fields', async () => {
    assert.deepEqual(approved.items.map(({ id }) => id).sort(), [...args.p_items].sort());
    const text = JSON.stringify(approved);
    assert.doesNotMatch(text, /private note|Private Street|apple_place_id|has_location|visited_at/);
  });

  let responses;
  await check('simultaneous adds contend on one destination and insert the selection only once', async () => {
    let work;
    await sql.begin(async (tx) => {
      await tx`SELECT 1 FROM public.shared_lists WHERE id=${destination.id} FOR UPDATE`;
      work = [copy(a, request(args, approved)), copy(a, request(args, approved))];
      await waitForBlockedCopies(2);
    });
    responses = (await Promise.all(work)).map((response) => expectStatus(response, 200));
    assert.deepEqual(responses.map(({ added }) => added).sort(), [0, 2]);
    assert.deepEqual(responses.map(({ alreadyPresent }) => alreadyPresent).sort(), [0, 2]);
    const result = expectStatus(await oldItems(a, destination.id), 200);
    assert.equal(result.length, 3);
    assert.deepEqual(result.filter(({ id }) => id !== legacy.id).map(({ name }) => name).sort(), saved.slice(0, 2).map(({ name }) => name).sort());
  });

  let sharedIds;
  await check('both members can concurrently add a shared source with one copy per origin', async () => {
    const originals = await sql`INSERT INTO public.shared_list_items(list_id,added_by,name,status)
      VALUES (${source.id},${a.id},'Shared original A','to_go'),(${source.id},${b.id},'Shared original B','went_to') RETURNING id`;
    sharedIds = originals.map(({ id }) => id);
    const from = (actor, partner) => input(actor, partner, sharedIds, { p_kind: 'shared', p_source: source.id, p_target: destination.id });
    const requestA = from(a, b);
    const requestB = from(b, a);
    const [planA, planB] = await Promise.all([review(a, requestA), review(b, requestB)]);
    let work;
    await sql.begin(async (tx) => {
      await tx`SELECT 1 FROM public.shared_lists WHERE id=${destination.id} FOR UPDATE`;
      work = [copy(a, request(requestA, planA)), copy(b, request(requestB, planB))];
      await waitForBlockedCopies(2);
    });
    const receipts = (await Promise.all(work)).map((response) => expectStatus(response, 200));
    assert.deepEqual(receipts.map(({ added }) => added).sort(), [0, 2]);
    assert.deepEqual(receipts.map(({ alreadyPresent }) => alreadyPresent).sort(), [0, 2]);
    expectStatus(await rpc(reviewName, outsider, { ...requestA, p_viewer: outsider.id, p_partner: a.id }), 403);
    assert.deepEqual(expectStatus(await oldItems(outsider, destination.id), 200), []);
  });

  let created;
  await check('dropped response after create commits and retry returns the exact original list', async () => {
    const selection = [saved[2].id, saved[5].id];
    const createArgs = input(a, b, selection, { p_name: 'Exact selected list' });
    const plan = await review(a, createArgs);
    const payload = request(createArgs, plan);
    created = await dropCommittedResponse(a, payload);
    assert.equal(created.added, selection.length);

    const retried = expectStatus(await copy(a, payload), 200);
    const refreshedRequest = expectStatus(await copy(a, request(createArgs, plan)), 200);
    assert.deepEqual(retried, { ...created, reused: true });
    assert.deepEqual(refreshedRequest, retried);
    const rows = expectStatus(await oldItems(b, created.listId), 200);
    assert.deepEqual(rows.map(({ name }) => name).sort(), [saved[2].name, saved[5].name].sort());
    assert.equal(rows.find(({ name }) => name === saved[5].name)?.status, 'went_to');
    assert.ok(rows.every((row) => row.address === null && row.notes === null));
    const observations = await Promise.all(rows.map(({ id }) => observeItem(id)));
    assert.ok(observations.every(({ visited_at }) => visited_at === null));
    const [count] = await sql`SELECT count(*)::int AS n FROM public.shared_lists WHERE name='Exact selected list' AND user_a=${a.id}`;
    assert.equal(count.n, 1);
  });

  await check('older build reads and edits existing and copied lists without losing hidden fields or inventing a visit', async () => {
    await sql`UPDATE public.shared_lists SET show_notes=false,show_location=false WHERE id=${destination.id}`;
    expectStatus(await oldEdit(b, legacy.id, { name: 'Legacy edited', notes: null, address: null, status: 'to_go', visited_at: null }), 204);
    const changed = await observeItem(legacy.id);
    assert.equal(changed.name, 'Legacy edited');
    assert.equal(changed.notes, 'Existing private note');
    assert.equal(changed.address, 'Existing owner address');
    assert.equal(changed.visited_at, null);
    const recent = expectStatus(await oldItems(b, created.listId), 200);
    const completed = await observeItem(recent.find(({ status }) => status === 'went_to').id);
    expectStatus(await oldEdit(b, completed.id, { name: 'Renamed by older build', status: 'went_to', visited_at: new Date().toISOString() }), 204);
    const copyEdit = await observeItem(completed.id);
    assert.equal(copyEdit.name, 'Renamed by older build');
    assert.equal(copyEdit.status_id, completed.status_id);
    assert.equal(copyEdit.visited_at, null);
    expectStatus(await oldInsert(b, created.listId, { name: 'Added by old build' }), 201);
    const newLegacy = expectStatus(await oldItems(b, created.listId), 200).find(({ name }) => name === 'Added by old build');
    expectStatus(await oldEdit(b, newLegacy.id, { status: 'went_to', visited_at: new Date().toISOString() }), 204);
    const visited = await observeItem(newLegacy.id);
    assert.equal(visited.status, 'went_to');
    assert.ok(visited.visited_at);
    assert.equal(expectStatus(await oldItems(a, created.listId), 200).length, 3);
  });

  await check('stale confirmations abort atomically on changed items or destination settings', async () => {
    const payload = input(a, b, [saved[3].id], { p_target: destination.id });
    const original = await review(a, payload);
    await sql`UPDATE public.restaurants SET name='Changed source after review' WHERE id=${saved[3].id}`;
    assert.equal(expectStatus(await copy(a, request(payload, original)), 400).code, '23514');
    const updated = await review(a, payload);
    await sql`UPDATE public.shared_lists SET name='Changed destination after review' WHERE id=${destination.id}`;
    assert.equal(expectStatus(await copy(a, request(payload, updated)), 400).code, '23514');
    const rows = expectStatus(await oldItems(a, destination.id), 200);
    assert.ok(!rows.some(({ name }) => name === 'Changed source after review'));
  });

  await check('a block revokes both reviewed copies and old-client reads and writes', async () => {
    const late = input(a, b, sharedIds, { p_kind: 'shared', p_source: source.id, p_target: destination.id });
    const plan = await review(a, late);
    await sql`INSERT INTO public.blocked_users(blocker_id,blocked_id) VALUES (${b.id},${a.id})`;
    expectStatus(await copy(a, request(late, plan)), 403);
    expectStatus(await rpc(reviewName, a, late), 403);
    assert.deepEqual(expectStatus(await oldItems(b, destination.id), 200), []);
    expectStatus(await oldInsert(b, destination.id, { name: 'Blocked insertion' }), 403);
    expectStatus(await oldEdit(b, legacy.id, { name: 'Blocked edit' }), 204);
    assert.equal((await observeItem(legacy.id)).name, 'Legacy edited');
  });
  console.log(`CP24 HTTP staging: ${total}/${total} passed`);
} finally { await sql.end(); }
