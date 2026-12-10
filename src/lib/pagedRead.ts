// Every row of a read, a page at a time (CP15). The query must be ordered by a unique column (id) so the
// pages are deterministic. A page shorter than requested is NOT taken to mean "the end": a backend whose
// response limit is smaller than the page size returns short pages, so reading continues from the next
// row until a page comes back empty. A failure is thrown - never returned as "no rows" or a partial list.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Builder = any;
type Page = { data: unknown[] | null; error: { code?: string; message?: string } | null; status?: number };

export const PAGE_SIZE = 1000;
/** Far beyond any personal list; reaching it means something is wrong, and that's an error, not a cut-off. */
const MAX_PAGES = 500;

export async function readAllPages<T>(query: () => Builder, pageSize = PAGE_SIZE): Promise<T[]> {
  const rows: T[] = [];
  let from = 0;
  for (let n = 0; n < MAX_PAGES; n++) {
    const res: Page = await query().range(from, from + pageSize - 1);
    if (res.error) throw Object.assign(new Error(res.error.message ?? 'Request failed'), { code: res.error.code, status: res.status });
    const page = (res.data ?? []) as T[];
    if (page.length === 0) return rows;
    rows.push(...page);
    from += page.length;
  }
  throw new Error('Too many rows to read');
}
