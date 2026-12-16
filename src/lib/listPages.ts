const PAGE_SIZE = 200;

type Page<T> = { data: T[] | null; error: unknown };

// PostgREST pages are smaller than its default result cap. Callers must use
// a stable sort with a unique tie breaker. No partial result escapes on error.
export async function fetchListPages<T extends { id: string }>(read: (first: number, last: number) => PromiseLike<Page<T>>) {
  const rows = new Map<string, T>();
  for (let first = 0; ; first += PAGE_SIZE) {
    const { data, error } = await read(first, first + PAGE_SIZE - 1);
    if (error) throw error;
    for (const row of data ?? []) rows.set(row.id, row);
    if (!data || data.length < PAGE_SIZE) return [...rows.values()];
  }
}
