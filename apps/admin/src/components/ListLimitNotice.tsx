import { AlertTriangle } from "lucide-react";
import type { Paged } from "../lib/paged";

/**
 * Says out loud that a list is incomplete.
 *
 * Renders nothing when everything matched fits — the common case — so it costs
 * a reader nothing until it has something to tell them. It is styled as a
 * warning rather than a quiet caption on purpose: a partial list that *looks*
 * complete is how someone reads a total off the screen and acts on a number
 * that was never the whole figure.
 *
 * Do NOT pair this with <Pagination> on the same list. `truncated` is true on
 * every page but the last, so a paginated list would raise a warning about rows
 * the reader can simply page to — crying wolf about something that isn't wrong.
 * This belongs only where there is a hard ceiling you cannot page past.
 */
export function ListLimitNotice<T>({
  result,
  noun,
  hint = "Narrow the date range or filters to see the rest.",
}: {
  readonly result: Paged<T> | undefined;
  /** Plural noun for the rows, e.g. "orders". */
  readonly noun: string;
  readonly hint?: string;
}) {
  if (!result?.truncated) return null;

  return (
    <div className="mb-md flex items-start gap-sm rounded-lg border border-warning-border bg-warning-bg p-md">
      <AlertTriangle size={18} className="mt-[2px] shrink-0 text-warning-fg" />
      <p className="text-sm text-warning-fg">
        Showing the first <span className="font-semibold tabular-nums">{result.rows.length.toLocaleString("en-ZA")}</span> of{" "}
        <span className="font-semibold tabular-nums">{result.total.toLocaleString("en-ZA")}</span> {noun}. {hint}
      </p>
    </div>
  );
}
