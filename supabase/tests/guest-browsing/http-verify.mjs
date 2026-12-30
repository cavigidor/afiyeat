#!/usr/bin/env node
// CP17 / CP17.1 guest browsing - checks through the REAL HTTP API (PostgREST + GoTrue) of a LOCAL Supabase
// stack. Never a hosted project: the script refuses any URL that is not on this machine.
//
// See docs/release/consolidated/RELEASE_READINESS.md for isolated setup and required checks.
// Run bootstrap-local.mjs against a fresh empty stack before this script.
import { localStack } from './local-stack.mjs';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const { api: API, anon: ANON, db: DB } = localStack();
const sql = postgres(DB, { max: 1, onnotice: () => undefined });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`); };
const tag = randomBytes(4).toString('hex');

async function http(method, route, { token, body, headers = {} } = {}) {
  const res = await fetch(`${API}${route}`, {
    method, redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { apikey: ANON, Authorization: `Bearer ${token ?? ANON}`, 'Content-Type': 'application/json', ...headers },
    body: Buffer.isBuffer(body) ? body : body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, json };
}
const rpc = (fn, args = {}, opts = {}) => http('POST', `/rest/v1/rpc/${fn}`, { ...opts, body: args });
const empty = (r) => r.status === 200 && r.json === null;
const keys = (o) => (o && typeof o === 'object' ? Object.keys(o).sort() : null);
const refused = (r) => r.status === 401 || r.status === 403;

async function signUp(name) {
  const email = `guest-http-${name}-${tag}@example.test`;
  const r = await http('POST', '/auth/v1/signup', { body: { email, password: randomBytes(18).toString('base64url') } });
  if (!r.json?.access_token) throw new Error(`sign-up for ${name} returned ${r.status}; local auth needs email confirmations off (the default)`);
  created.push(r.json.user.id);
  return { id: r.json.user.id, token: r.json.access_token };
}

const created = [];
try {
  const [mark] = await sql`select project from qa_net.disposable`;
  if (mark?.project !== process.env.QA_PROJECT) throw Error('Wrong disposable database');
  // CP10 replaces a CP9 policy. Never restart the sequence over its final state.
  if (!process.argv.includes('--verify-only')) {
    if ((await sql`select to_regclass('public.official_collections') as relation`)[0].relation) throw Error('Expected fresh baseline');

    // The cumulative baseline is the rehearsed sequence up to 9d. Later steps (9d.1 onwards) are
    // applied and verified by their own suites (release-fixes, cp24) on top of this one.
    const all = [...readFileSync(path.join(repo, 'tests/releaseSequence.db.test.ts'), 'utf8').matchAll(/^\s+'([^']+\.sql)', \/\/ /gm)].map((m) => m[1]);
    const seq = all.slice(0, all.indexOf('guest_browsing.sql') + 1);
    if (seq.length !== 14 || seq.at(-1) !== 'guest_browsing.sql') throw Error('Review release sequence');
    for (const f of seq) await sql.unsafe(readFileSync(path.join(repo, 'db/proposals', f), 'utf8')).simple();
    await sql`NOTIFY pgrst, 'reload schema'`;
    await new Promise((r) => setTimeout(r, 2000));
    console.log(`applied ${seq.length} proposals (${seq[0]} … ${seq.at(-1)})`);

  }
  // 2-3. Throwaway people and content.
  const A = await signUp('owner'), B = await signUp('other'), C = await signUp('blocked');

  await sql`UPDATE public.profiles SET username = ${'owner_' + tag}, display_name = 'Owner', is_private = false WHERE user_id = ${A.id}`;
  await sql`UPDATE public.profiles SET username = ${'other_' + tag}, is_private = false WHERE user_id = ${B.id}`;
  await sql`UPDATE public.profiles SET username = ${'blocked_' + tag}, is_private = false WHERE user_id = ${C.id}`;
  const [wines] = await sql`INSERT INTO public.custom_lists (user_id, name, icon, color, visibility) VALUES (${A.id}, 'Wines', '🍷', '#7B4FA0', 'profile') RETURNING id`;
  const [books] = await sql`INSERT INTO public.custom_lists (user_id, name, icon, color, visibility) VALUES (${A.id}, 'Books', '📚', '#2A5C9A', 'profile') RETURNING id`;
  await sql`INSERT INTO public.custom_list_items (list_id, user_id, name, notes, address, latitude, longitude, apple_place_id)
            VALUES (${wines.id}, ${A.id}, 'Barolo', 'private note', '12 Home St', 41.9, -87.6, 'I0000000000HTTP1'), (${books.id}, ${A.id}, 'A book', NULL, NULL, NULL, NULL, NULL)`;
  const [rest] = await sql`INSERT INTO public.restaurants (user_id, name, address) VALUES (${A.id}, 'Owner Diner', '12 Home St') RETURNING id`;
  const [recipe] = await sql`INSERT INTO public.recipes (user_id, title, is_public) VALUES (${A.id}, 'Public soup', true) RETURNING id`;
  await sql`INSERT INTO public.blocked_users (blocker_id, blocked_id) VALUES (${A.id}, ${C.id})`;

  // 4a. The private schema is not reachable through the API.
  const sch1 = await http('GET', '/rest/v1/profile_settings?select=*', { headers: { 'Accept-Profile': 'afiyeat_guest' } });
  check('afiyeat_guest tables are not served (Accept-Profile)', sch1.status === 406 || sch1.json?.code === 'PGRST106', `HTTP ${sch1.status}`);
  const sch2 = await http('POST', '/rest/v1/rpc/list_impl', { headers: { 'Content-Profile': 'afiyeat_guest' }, body: {} });
  check('afiyeat_guest functions are not served (Content-Profile)', sch2.status === 406 || sch2.json?.code === 'PGRST106', `HTTP ${sch2.status}`);
  const sch3 = await rpc('list_eligible', { p_user_id: A.id, p_list_id: wines.id });
  check('helpers are not callable from public', sch3.status === 404, `HTTP ${sch3.status}`);

  // 4b. Defaults: nothing is visible signed out, and old share links no longer open.
  check('guest_list is empty before anyone opts in', empty(await rpc('guest_list', { p_user_id: A.id, p_list_id: wines.id })));
  check('signed-out list preview needs consent', empty(await rpc('get_shared_preview', { p_type: 'custom_list', p_id: books.id })));
  check('signed-out place preview needs an account', empty(await rpc('get_shared_preview', { p_type: 'restaurant', p_id: rest.id })));

  // 4c. Writes without permission.
  check('signed out cannot change a switch', refused(await rpc('set_my_guest_profile_visibility', { p_allow: true })));
  check('signed out cannot approve a collection', refused(await rpc('set_official_collection_guest_visibility', { p_list_id: wines.id, p_visible: true })));
  check('signed out cannot insert a list', refused(await http('POST', '/rest/v1/custom_lists', { body: { user_id: A.id, name: 'x', icon: '🍷' } })));
  const attempt = await http('PATCH', `/rest/v1/profiles?user_id=eq.${A.id}`, { body: { display_name: 'Hacked' } });
  check('signed out cannot edit a profile', [401, 403, 204].includes(attempt.status) && (await sql`SELECT display_name FROM public.profiles WHERE user_id = ${A.id}`)[0].display_name === 'Owner');
  const wrong = await rpc('set_my_guest_list_visibility', { p_list_id: wines.id, p_allow: true }, { token: B.token });
  check('another user cannot open someone else\'s list', wrong.status >= 400 && /not_your_list/.test(JSON.stringify(wrong.json)), `HTTP ${wrong.status}`);
  check('a non-admin cannot approve a collection', (await rpc('set_official_collection_guest_visibility', { p_list_id: wines.id, p_visible: true }, { token: B.token })).status === 403);

  // 4d. The owner opts in to the profile and one list.
  check('owner turns the profile on', (await rpc('set_my_guest_profile_visibility', { p_allow: true }, { token: A.token })).status === 200);
  check('owner turns the list on', (await rpc('set_my_guest_list_visibility', { p_list_id: wines.id, p_allow: true }, { token: A.token })).status === 200);

  // 4e. What signed-out visitors receive.
  const prof = (await rpc('guest_profile', { p_user_id: A.id })).json;
  check('guest_profile fields', JSON.stringify(keys(prof)) === JSON.stringify(['avatar_color', 'avatar_emoji', 'display_name', 'list_count', 'lists', 'user_id', 'username']), JSON.stringify(keys(prof)));
  const list = (await rpc('guest_list', { p_user_id: A.id, p_list_id: wines.id })).json;
  check('guest_list item fields are name and categories only', JSON.stringify(keys(list?.items?.[0])) === '["categories","name"]', JSON.stringify(list?.items?.[0]));
  const pv = (await rpc('get_shared_preview', { p_type: 'custom_list', p_id: wines.id })).json;
  check('signed-out list preview: guest-safe fields', JSON.stringify(keys(pv)) === JSON.stringify(['color', 'icon', 'id', 'item_count', 'items', 'name', 'owner', 'type']), JSON.stringify(keys(pv)));
  check('no address, coordinates, Apple id or notes anywhere', !/Home St|41\.9|I0000000000HTTP1|private note/.test(JSON.stringify([prof, list, pv])));
  check('a list without its own switch stays closed', empty(await rpc('get_shared_preview', { p_type: 'custom_list', p_id: books.id })));
  check('public recipes still open signed out', (await rpc('get_shared_preview', { p_type: 'recipe', p_id: recipe.id })).json?.title === 'Public soup');
  const many = await rpc('guest_search_profiles', { p_query: 'owner_', p_limit: 1000 });
  check('search is bounded', many.status === 200 && Array.isArray(many.json) && many.json.length <= 50);

  // 4f. Signed-in readers: existing behaviour and blocks.
  check('signed in: place preview unchanged', (await rpc('get_shared_preview', { p_type: 'restaurant', p_id: rest.id }, { token: B.token })).json?.name === 'Owner Diner');
  check('blocked person gets no guest list', empty(await rpc('guest_list', { p_user_id: A.id, p_list_id: wines.id }, { token: C.token })));
  check('blocked person gets no preview', empty(await rpc('get_shared_preview', { p_type: 'custom_list', p_id: wines.id }, { token: C.token })));

  const auth = await http('GET', '/auth/v1/user', { token: B.token });
  check('Auth resolves the signed-in viewer', auth.status === 200 && auth.json.id === B.id);
  const settings = await http('GET', '/auth/v1/settings');
  check('anonymous Auth sign-ins disabled (guest uses anon role)', settings.status === 200 && settings.json.external?.anonymous_users === false, JSON.stringify(settings.json.external));
  const none = (r) => r.status === 200 && Array.isArray(r.json) && r.json.length === 0;
  const denied = (r) => [401, 403].includes(r.status) || none(r);
  for (const name of ['custom_list_item_owner_values', 'official_collections', 'feedback_submissions',
    'shared_list_statuses', 'shared_list_item_images', 'terms_acceptances', 'place_cache', 'restaurant_owner_values']) {
    const r = await http('GET', '/rest/v1/' + name + '?select=*&limit=1');
    check('raw private table denied: ' + name, [401, 403].includes(r.status), String(r.status));
  }
  for (const q of ['o', 'o'.repeat(51), '%%']) {
    check('search rejects short, long or wildcard enumeration: ' + q.length, none(await rpc('guest_search_profiles', { p_query: q })));
  }
  check('search finds the opted-in owner', many.json.some((p) => p.user_id === A.id));
  const wineArgs = { p_user_id: A.id, p_list_id: wines.id };
  await sql`INSERT INTO custom_list_items (list_id, user_id, name)
    SELECT ${wines.id}, ${A.id}, 'Bottle ' || n FROM generate_series(1,52) n`;
  const page1 = await rpc('guest_list', { ...wineArgs, p_limit: 1000, p_offset: -5 });
  const page2 = await rpc('guest_list', { ...wineArgs, p_limit: 1000, p_offset: 50 });
  check('53 items, 50 max, negative offset clamped and disjoint last page',
    page1.status === 200 && page2.status === 200 && page1.json.items.length === 50 && page2.json.items.length === 3 &&
    new Set([...page1.json.items, ...page2.json.items].map((i) => i.name)).size === 53);
  await sql`INSERT INTO moderation_hidden (content_type, content_id, owner_id, reason) VALUES ('custom_list', ${wines.id}, ${A.id}, 'moderator')`;
  check('moderation closes opted-in list', empty(await rpc('guest_list', wineArgs)));
  await sql`DELETE FROM moderation_hidden WHERE content_id = ${wines.id}`;
  await sql`UPDATE profiles SET is_private = true WHERE user_id = ${A.id}`;
  check('private profile and list override consent', empty(await rpc('guest_profile', { p_user_id: A.id })) && empty(await rpc('guest_list', wineArgs)));
  for (const [table, filter] of [['custom_list_items', 'list_id=eq.' + wines.id], ['custom_lists', 'id=eq.' + wines.id], ['restaurants', 'id=eq.' + rest.id]]) {
    for (const token of [undefined, B.token]) {
      const r = await http('GET', '/rest/v1/' + table + '?' + filter, { token });
      check('raw private rows denied: ' + table + (token ? ' viewer' : ' guest'), denied(r), String(r.status));
    }
  }
  const profile = (token) => http('GET', '/rest/v1/profiles?select=user_id&user_id=eq.' + A.id, { token });
  check('private profile row visible only to owner', (await profile(A.token)).json?.[0]?.user_id === A.id &&
    none(await profile(B.token)) && denied(await profile()));
  await sql`UPDATE profiles SET is_private = false WHERE user_id = ${A.id}`;

  // Real membership, protected photo and deletion (membership is immutable in 9c).
  const [shared] = await sql`INSERT INTO shared_lists (name,user_a,user_b,show_photos)
    VALUES ('QA shared',${A.id},${B.id},true) RETURNING id`;
  const [item] = await sql`INSERT INTO shared_list_items (list_id,added_by,name,status)
    VALUES (${shared.id},${A.id},'Shared','to_go') RETURNING id`;
  const items = (token) => http('GET', '/rest/v1/shared_list_items?id=eq.' + item.id, { token });
  const member = await items(B.token);
  check('only members can read shared item', member.status === 200 && member.json[0]?.id === item.id && none(await items(C.token)) && denied(await items()));
  const comments = (token) => http('GET', '/rest/v1/shared_list_item_comments?item_id=eq.' + item.id, { token });
  const posted = await http('POST', '/rest/v1/shared_list_item_comments', { token: A.token,
    body: { list_id: shared.id, item_id: item.id, user_id: A.id, comment: 'QA only' } });
  const thread = await comments(B.token);
  check('members can comment and outsiders cannot read', posted.status === 201 && thread.status === 200 &&
    thread.json[0]?.comment === 'QA only' && none(await comments(C.token)) && denied(await comments()));
  const move = (token, revision, statusId) => http('PATCH',
    '/rest/v1/shared_list_items?id=eq.' + item.id + '&list_id=eq.' + shared.id +
    '&edit_revision=eq.' + revision + '&select=id,status,status_id,visited_at,edit_revision',
    { token, headers: { Prefer: 'return=representation' }, body: { status_id: statusId, status: 'to_go' } });
  const key = 'shared-list-images/' + shared.id + '/' + item.id + '/qa.png';
  const photo = (token) => http('GET', '/storage/v1/object/authenticated/' + key, { token });
  const upload = (token) => http('POST', '/storage/v1/object/' + key, {
    token, headers: { 'Content-Type': 'image/png' },
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  });
  const inaccessible = (r) => [400, 401, 403, 404].includes(r.status) && /not found|unauthorized|access denied|row.level|invalid|jwt|forbidden|not_found|does not exist/i.test(JSON.stringify(r.json));
  const wrongUpload = await upload(C.token);
  check('nonmember upload denied', inaccessible(wrongUpload), JSON.stringify(wrongUpload));
  const up = await upload(A.token);
  check('member photo upload', up.status === 200, JSON.stringify(up));
  const image = await http('POST', '/rest/v1/shared_list_item_images', { token: A.token,
    body: { list_id: shared.id, item_id: item.id, user_id: A.id, image_url: API + '/storage/v1/object/public/' + key } });
  check('member attaches photo record', image.status === 201, JSON.stringify(image));
  const view = await photo(B.token);
  check('second member can read photo bytes', view.status === 200 && view.json?.includes('PNG'), JSON.stringify(view.json)?.slice(0, 120));
  const sign = () => http('POST', '/storage/v1/object/sign/' + key, { token: B.token, body: { expiresIn: 60 } });
  const signedPhoto = await sign();
  check('member can request a 60 second signature', signedPhoto.status === 200 && !!signedPhoto.json?.signedURL);
  for (const token of [C.token, undefined]) {
    const r = await photo(token);
    check('private photo denied to ' + (token ? 'nonmember' : 'guest'), inaccessible(r), JSON.stringify(r));
  }
  await sql`INSERT INTO blocked_users (blocker_id, blocked_id) VALUES (${A.id}, ${B.id})`;
  check('blocked member cannot sign again', inaccessible(await sign()));
  check('block also hides comments and yields zero rows on update', none(await comments(B.token)) &&
    none(await move(B.token, member.json[0].edit_revision, member.json[0].status_id)));
  const pathToPhoto = signedPhoto.json.signedURL;
  if (!pathToPhoto.startsWith('/object/sign/' + key + '?token=')) throw Error('Unexpected signed object path');
  const signedBytes = () => http('GET', '/storage/v1' + pathToPhoto);
  const existing = await signedBytes();
  check('an existing bearer link still works after block', existing.status === 200 && existing.json?.includes('PNG'));
  // Wait past both the 60-second TTL and clock skew, without logging the bearer URL.
  await new Promise((resolve) => setTimeout(resolve, 66000));
  const expired = await signedBytes();
  check('expired bearer cannot read bytes', [400, 401, 403].includes(expired.status) &&
    /expired|invalid/i.test(JSON.stringify(expired.json)), String(expired.status));
  const lists = () => http('GET', '/rest/v1/shared_lists?id=eq.' + shared.id, { token: B.token });
  check('block hides shared list, item and photo', none(await lists()) && none(await items(B.token)) && inaccessible(await photo(B.token)));
  await sql`DELETE FROM blocked_users WHERE blocker_id = ${A.id} AND blocked_id = ${B.id}`;
  check('unblock restores member access', (await lists()).json?.[0]?.id === shared.id && (await photo(B.token)).status === 200);
  const legacy = await http('PATCH', '/rest/v1/shared_list_items?id=eq.' + item.id, {
    token: B.token, headers: { Prefer: 'return=representation' }, body: { status: 'went_to' },
  });
  check('legacy status maps to V2 with a visit date', legacy.status === 200 && legacy.json[0]?.status === 'went_to' &&
    legacy.json[0]?.status_id && legacy.json[0]?.visited_at);
  const revision = legacy.json[0].edit_revision;
  const original = member.json[0].status_id;
  const moved = await move(B.token, revision, original);
  check('V2 move confirms the exact returned row and status', moved.status === 200 && moved.json.length === 1 &&
    moved.json[0].id === item.id && moved.json[0].status_id === original && moved.json[0].edit_revision > revision);
  check('stale edit returns successful empty array', none(await move(B.token, revision, original)));
  const del = await http('DELETE', '/rest/v1/shared_lists?id=eq.' + shared.id, { token: A.token, headers: { Prefer: 'return=representation' } });
  check('owner deletion confirmed', del.status === 200 && del.json[0]?.id === shared.id, String(del.status));
  check('former member loses row and Storage access on next request', none(await items(B.token)) && inaccessible(await photo(B.token)));

  // The only published records here are synthetic rows in this disposable DB.
  await sql`INSERT INTO user_roles (user_id,role) VALUES (${B.id},'admin')`;
  const [pick] = await sql`INSERT INTO custom_lists(user_id,name,icon,visibility) VALUES (${B.id},'QA','☕','private') RETURNING id`;
  await sql`INSERT INTO custom_list_items(list_id,user_id,name,notes) VALUES
    (${pick.id},${B.id},'Beans','Editorial'),(${pick.id},${A.id},'Mismatch','Private')`;
  const args = { p_list_id: pick.id };
  const admin = { token: B.token };
  const status = (p_status) => rpc('set_official_collection_status', { ...args, p_status }, admin);
  const read = () => rpc('guest_collection', args);
  const create = await rpc('save_official_collection', { ...args, p_title: 'Local QA', p_description: 'Test', p_preset_key: 'coffee_shops' }, admin);
  check('editor creates draft and publishes locally', create.status === 204 && (await status('published')).status === 204, JSON.stringify(create));
  check('publication alone gives no guest access', empty(await read()));
  const approve = await rpc('set_official_collection_guest_visibility', { ...args, p_visible: true }, admin);
  check('editor approves guest access', approve.status === 200 && approve.json === true, JSON.stringify(approve));
  const approved = await read();
  const summary = await rpc('guest_collections');
  const signed = await rpc('get_official_collection', args, { token: A.token });
  check('historical ownership mismatch excluded from both readers and guest count',
    approved.status === 200 && approved.json?.item_count === 1 && signed.status === 200 &&
    [approved, signed].every((r) => r.json?.items?.length === 1 && r.json.items[0].name === 'Beans') &&
    summary.status === 200 && summary.json.some((p) => p.list_id === pick.id && p.item_count === 1));
  await sql`INSERT INTO moderation_hidden (content_type, content_id, owner_id, reason)
    VALUES ('custom_list', ${pick.id}, ${B.id}, 'moderator')`;
  check('moderation removes guest collection and index', empty(await read()) && none(await rpc('guest_collections')));
  await sql`DELETE FROM moderation_hidden WHERE content_id = ${pick.id}`;
  check('unpublishing revokes guest and member detail', (await status('draft')).status === 204 && empty(await read()) &&
    empty(await rpc('get_official_collection', args, { token: A.token })));

  // 4g. Revocation applies to the very next request.
  await rpc('set_my_guest_list_visibility', { p_list_id: wines.id, p_allow: false }, { token: A.token });
  check('list switch off: guest_list closes at once', empty(await rpc('guest_list', { p_user_id: A.id, p_list_id: wines.id })));
  check('list switch off: shared link closes at once', empty(await rpc('get_shared_preview', { p_type: 'custom_list', p_id: wines.id })));
  await rpc('set_my_guest_profile_visibility', { p_allow: false }, { token: A.token });
  check('profile switch off: profile closes at once', empty(await rpc('guest_profile', { p_user_id: A.id })));
} catch (e) {
  check('run completed', false, e.message);
} finally {
  // 5. Clean up what this run created (local stack only). Guest switches go with the users (ON DELETE CASCADE).
  if (created.length) await sql`DELETE FROM auth.users WHERE id = ANY(${created}::uuid[])`
    .catch((e) => check('fixture cleanup', false, e.message));
  await sql.end();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
