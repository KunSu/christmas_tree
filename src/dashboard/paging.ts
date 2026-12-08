/**
 * The loader's paging (src/dashboard/load.ts), kept apart so it can be tested
 * without a server. A page shorter than asked for is not the end: a project
 * whose Data API "max rows" is below PAGE_SIZE answers every page short. Only
 * an empty page ends a read.
 */

/** Rows asked for per request. */
export const PAGE_SIZE = 1000;

/** Reads `fetchPage(from, to)` (inclusive, as `.range()` takes it) from where the last page ended, until an empty page. */
export async function pageByOffset<Row>(fetchPage: (from: number, to: number) => PromiseLike<Row[]>): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    const page = await fetchPage(rows.length, rows.length + PAGE_SIZE - 1);
    if (page.length === 0) return rows;
    rows.push(...page);
  }
}

/** Reads numbered pages (1, 2, …) of PAGE_SIZE until an empty one. */
export async function pageByNumber<Row>(fetchPage: (page: number, perPage: number) => PromiseLike<Row[]>): Promise<Row[]> {
  const rows: Row[] = [];
  for (let page = 1; ; page += 1) {
    const batch = await fetchPage(page, PAGE_SIZE);
    if (batch.length === 0) return rows;
    rows.push(...batch);
  }
}
