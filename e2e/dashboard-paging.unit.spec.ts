import { expect, test } from '@playwright/test';
import { PAGE_SIZE, pageByNumber, pageByOffset } from '../src/dashboard/paging';

/**
 * The loader's paging, against fake tables whose server may answer fewer rows
 * per request than asked for (a project's "max rows" below the page size).
 * Every row must come back once, in order, however short the pages are.
 */

const rows = (n: number) => Array.from({ length: n }, (_, i) => i);

/** A table read by offset (`.range(from, to)`), answering at most `maxRows` rows. */
const offsetTable = (all: number[], maxRows: number) => async (from: number, to: number) =>
  all.slice(from, Math.min(to + 1, from + maxRows));

/** A list paged by number (`listUsers({ page, perPage })`), the server capping `perPage` at `maxPerPage`. */
const numberedList = (all: number[], maxPerPage: number) => async (page: number, perPage: number) => {
  const size = Math.min(perPage, maxPerPage);
  return all.slice((page - 1) * size, page * size);
};

test.describe('pageByOffset', () => {
  test('reads every row when the server answers fewer than a page per request', async () => {
    expect(await pageByOffset(offsetTable(rows(1200), 500))).toEqual(rows(1200));
  });

  test('reads every row when the table fills whole pages exactly', async () => {
    expect(await pageByOffset(offsetTable(rows(2 * PAGE_SIZE), PAGE_SIZE))).toEqual(rows(2 * PAGE_SIZE));
  });

  test('an empty table is one empty read', async () => {
    expect(await pageByOffset(offsetTable([], PAGE_SIZE))).toEqual([]);
  });
});

test.describe('pageByNumber', () => {
  test('reads every entry when the server caps the page size', async () => {
    expect(await pageByNumber(numberedList(rows(130), 50))).toEqual(rows(130));
  });

  test('reads every entry when the list fills whole pages exactly', async () => {
    expect(await pageByNumber(numberedList(rows(PAGE_SIZE), PAGE_SIZE))).toEqual(rows(PAGE_SIZE));
  });
});
