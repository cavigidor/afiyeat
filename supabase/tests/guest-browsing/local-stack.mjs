export function localStack() {
  const { SUPABASE_URL: api, SUPABASE_ANON_KEY: anon, SUPABASE_DB_URL: db, QA_PROJECT: id } = process.env;
  if (!/^afqa-[a-z0-9]{6,20}$/.test(id ?? '') || !anon || api !== 'http://127.0.0.1:58121' ||
      !/^postgres(?:ql)?:\/\/postgres:[^@/?#]+@127\.0\.0\.1:58122\/postgres$/.test(db ?? '')) {
    throw Error('Expected dedicated afqa project and loopback API/DB on ports 58121/58122');
  }
  return { api, anon, db };
}
