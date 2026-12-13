/**
 * Bounded list reads.
 *
 * Every list in this portal used to fetch its table unbounded. That is worse
 * than slow: PostgREST enforces a server-side row cap, and when a result
 * exceeds it the response is a **200 with a short array** — no error, no flag.
 * A busy month's sales report would have shown a confident total quietly
 * missing rows, and nothing in the UI could have known.
 *
 * So every list read goes through here and comes back saying how many rows
 * exist, not just how many arrived. `truncated` is the bit that matters: it
 * lets a screen say "showing 500 of 3 214" instead of silently lying.
 *
 * The same function serves both stages of this work — a guard-railed list is
 * simply page 0, and pagination is the same call with `page` moving.
 */

/** Rows per page once a list is paginated. */
export const PAGE_SIZE = 100;

/**
 * Ceiling for lists that are not yet paginated. Well under any plausible
 * PostgREST cap, so *we* decide where the list stops and can say so, rather
 * than the server truncating at a boundary we can't see.
 */
export const GUARD_LIMIT = 500;

export interface Paged<T> {
  readonly rows: readonly T[];
  /** Total matching rows on the server, not the number returned. */
  readonly total: number;
  /** True when more rows match than were fetched — the screen must say so. */
  readonly truncated: boolean;
  readonly page: number;
  readonly pageSize: number;
  readonly pageCount: number;
}

/**
 * The shape of a Supabase query that has had `.select(cols, { count: "exact" })`
 * applied. Declared structurally so this file needs no `any` and no import of
 * PostgREST's generic builder types, which are awkward to name at a call site.
 */
interface CountingQuery {
  range(from: number, to: number): PromiseLike<{
    data: unknown;
    error: { message: string } | null;
    count: number | null;
  }>;
}

export async function fetchPaged<T>(
  query: CountingQuery,
  options: { readonly page?: number; readonly pageSize?: number } = {},
): Promise<Paged<T>> {
  const page = Math.max(0, options.page ?? 0);
  const pageSize = options.pageSize ?? GUARD_LIMIT;
  const from = page * pageSize;

  const { data, error, count } = await query.range(from, from + pageSize - 1);
  if (error) throw error;

  // The one cast in this file, and the reason `data` above is `unknown`:
  // PostgREST's builder types its rows from the select *string*, which no
  // caller can name. Casting once here beats a cast at all 19 call sites — and
  // every caller already declares the row interface it expects.
  const rows = (data ?? []) as T[];
  // `count` is null when the caller forgot `{ count: "exact" }`. Falling back to
  // the rows we got keeps the list working; it just can't claim a total, so
  // `truncated` stays false rather than guessing.
  const total = count ?? from + rows.length;

  return {
    rows,
    total,
    truncated: total > from + rows.length,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}
