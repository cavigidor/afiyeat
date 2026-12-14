#!/usr/bin/env node
// CP17 / CP17.1 guest browsing - checks through the REAL HTTP API (PostgREST + GoTrue) of a LOCAL Supabase
// stack. Never a hosted project: the script refuses any URL that is not on this machine.
//
//   supabase start                                   # Docker; applies supabase/migrations
//   eval "$(supabase status -o env)"                 # API_URL, ANON_KEY, DB_URL for the local stack only
//   SUPABASE_URL="$API_URL" SUPABASE_ANON_KEY="$ANON_KEY" SUPABASE_DB_URL="$DB_URL" \
//     node supabase/tests/guest-browsing/http-verify.mjs
//   supabase stop --no-backup                        # throw the local stack away afterwards
//
// What it does, on the local stack only:
//   1. applies the release proposals in checklist order (3a-9d, see tests/releaseSequence.db.test.ts)
//      and reloads the API schema cache;
//   2. signs up three throwaway users through the Auth API (random passwords, never printed);
//   3. seeds a list, a restaurant and a recipe straight into the local database;
//   4. checks, over HTTP: the private schema is not exposed, signed-out reads return only allowlisted
//      fields, signed-out and wrong-user writes are refused, shared links follow the guest switches
//      (get_shared_preview), blocks hold for signed-in readers, and switching off takes effect at once;
//   5. deletes what it created. Exit code 0 only if every check passed.
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import postgres from 'postgres';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const API = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const DB = process.env.SUPABASE_DB_URL;
const local = (u) => { try { return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(u).hostname); } catch { return false; } };
if (!API || !ANON || !DB) { console.error('Set SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_DB_URL from `supabase status -o env`.'); process.exit(2); }
if (!local(API) || !local(DB)) { console.error('Refusing: these checks only run against a local Supabase stack (127.0.0.1 / localhost).'); process.exit(2); }

const sql = postgres(DB, { max: 1, onnotice: () => undefined });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`); };
const tag = randomBytes(4).toString('hex');

async function http(method, route, { token, body, headers = {} } = {}) {
  const res = await fetch(`${API}${route}`, {
    method,
    headers: { apikey: ANON, Authorization: `Bearer ${token ?? ANON}`, 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, json };
}
const rpc = (fn, args = {}, opts = {}) => http('POST', `/rest/v1/rpc/${fn}`, { ...opts, body: args });
const keys = (o) => (o && typeof o === 'object' ? Object.keys(o).sort() : null);
const refused = (r) => r.status === 401 || r.status === 403 || (r.json && /permission denied|not_authenticated|42501/.test(JSON.stringify(r.json)));

async function signUp(name) {
  const email = `guest-http-${name}-${tag}@example.test`;
  const r = await http('POST', '/auth/v1/signup', { body: { email, password: randomBytes(18).toString('base64url') } });
  if (!r.json?.access_token) throw new Error(`sign-up for ${name} returned ${r.status}; local auth needs email confirmations off (the default)`);
  return { id: r.json.user.id, token: r.json.access_token };
}

const created = [];
try {
  // 1. Proposals in checklist order (each is replay-safe), then the API schema cache.
  const seq = [...readFileSync(path.join(repo, 'tests/releaseSequence.db.test.ts'), 'utf8').matchAll(/^\s+'([^']+\.sql)', \/\/ /gm)].map((m) => m[1]);
  for (const f of seq) await sql.unsafe(readFileSync(path.join(repo, 'db/proposals', f), 'utf8')).simple();
  await sql`NOTIFY pgrst, 'reload schema'`;
  await new Promise((r) => setTimeout(r, 2000));
  console.log(`applied ${seq.length} proposals (${seq[0]} … ${seq.at(-1)})`);

  // 2-3. Throwaway people and content.
  const A = await signUp('owner'), B = await signUp('other'), C = await signUp('blocked');
  created.push(A.id, B.id, C.id);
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
  check('guest_list is empty before anyone opts in', (await rpc('guest_list', { p_user_id: A.id, p_list_id: wines.id })).json === null);
  check('signed-out list preview needs consent', (await rpc('get_shared_preview', { p_type: 'custom_list', p_id: books.id })).json === null);
  check('signed-out place preview needs an account', (await rpc('get_shared_preview', { p_type: 'restaurant', p_id: rest.id })).json === null);

  // 4c. Writes without permission.
  check('signed out cannot change a switch', refused(await rpc('set_my_guest_profile_visibility', { p_allow: true })));
  check('signed out cannot approve a collection', refused(await rpc('set_official_collection_guest_visibility', { p_list_id: wines.id, p_visible: true })));
  check('signed out cannot insert a list', refused(await http('POST', '/rest/v1/custom_lists', { body: { user_id: A.id, name: 'x', icon: '🍷' } })));
  await http('PATCH', `/rest/v1/profiles?user_id=eq.${A.id}`, { body: { display_name: 'Hacked' } });
  check('signed out cannot edit a profile', (await sql`SELECT display_name FROM public.profiles WHERE user_id = ${A.id}`)[0].display_name === 'Owner');
  const wrong = await rpc('set_my_guest_list_visibility', { p_list_id: wines.id, p_allow: true }, { token: B.token });
  check('another user cannot open someone else\'s list', wrong.status >= 400 && /not_your_list/.test(JSON.stringify(wrong.json)), `HTTP ${wrong.status}`);
  check('a non-admin cannot approve a collection', (await rpc('set_official_collection_guest_visibility', { p_list_id: wines.id, p_visible: true }, { token: B.token })).status >= 400);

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
  check('a list without its own switch stays closed', (await rpc('get_shared_preview', { p_type: 'custom_list', p_id: books.id })).json === null);
  check('public recipes still open signed out', (await rpc('get_shared_preview', { p_type: 'recipe', p_id: recipe.id })).json?.title === 'Public soup');
  const many = await rpc('guest_search_profiles', { p_query: 'owner_', p_limit: 1000 });
  check('search is bounded', many.status === 200 && Array.isArray(many.json) && many.json.length <= 50);

  // 4f. Signed-in readers: existing behaviour and blocks.
  check('signed in: place preview unchanged', (await rpc('get_shared_preview', { p_type: 'restaurant', p_id: rest.id }, { token: B.token })).json?.name === 'Owner Diner');
  check('blocked person gets no guest list', (await rpc('guest_list', { p_user_id: A.id, p_list_id: wines.id }, { token: C.token })).json === null);
  check('blocked person gets no preview', (await rpc('get_shared_preview', { p_type: 'custom_list', p_id: wines.id }, { token: C.token })).json === null);

  // 4g. Revocation applies to the very next request.
  await rpc('set_my_guest_list_visibility', { p_list_id: wines.id, p_allow: false }, { token: A.token });
  check('list switch off: guest_list closes at once', (await rpc('guest_list', { p_user_id: A.id, p_list_id: wines.id })).json === null);
  check('list switch off: shared link closes at once', (await rpc('get_shared_preview', { p_type: 'custom_list', p_id: wines.id })).json === null);
  await rpc('set_my_guest_profile_visibility', { p_allow: false }, { token: A.token });
  check('profile switch off: profile closes at once', (await rpc('guest_profile', { p_user_id: A.id })).json === null);
} catch (e) {
  check('run completed', false, e.message);
} finally {
  // 5. Clean up what this run created (local stack only). Guest switches go with the users (ON DELETE CASCADE).
  if (created.length) await sql`DELETE FROM auth.users WHERE id = ANY(${created}::uuid[])`.catch(() => undefined);
  await sql.end();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
