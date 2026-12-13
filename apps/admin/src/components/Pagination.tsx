import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Paged } from "../lib/paged";

/**
 * Previous/Next across a bounded list.
 *
 * Renders nothing when everything fits on one page, so short lists — which is
 * most of them in a single-store business — stay uncluttered.
 *
 * States the total rather than only the page number, because "Page 1 of 34" on
 * its own invites the reader to assume the first page is representative. The
 * row count is the number that tells them whether to filter instead of paging.
 */
export function Pagination<T>({
  result,
  onPageChange,
  noun,
}: {
  readonly result: Paged<T> | undefined;
  readonly onPageChange: (page: number) => void;
  /** Plural noun for the rows, e.g. "orders". */
  readonly noun: string;
}) {
  if (!result || result.pageCount <= 1) return null;

  const first = result.page * result.pageSize + 1;
  const last = result.page * result.pageSize + result.rows.length;

  return (
    <div className="no-print mt-md flex flex-wrap items-center justify-between gap-sm">
      <p className="text-sm text-muted-foreground">
        <span className="tabular-nums">{first.toLocaleString("en-ZA")}</span>–
        <span className="tabular-nums">{last.toLocaleString("en-ZA")}</span> of{" "}
        <span className="font-medium tabular-nums text-foreground">{result.total.toLocaleString("en-ZA")}</span> {noun}
      </p>

      <div className="flex items-center gap-sm">
        <Button
          variant="outline"
          onClick={() => onPageChange(result.page - 1)}
          disabled={result.page === 0}
          aria-label="Previous page"
        >
          <ChevronLeft size={16} />
          Previous
        </Button>
        <span className="whitespace-nowrap text-sm text-muted-foreground">
          Page <span className="tabular-nums">{result.page + 1}</span> of{" "}
          <span className="tabular-nums">{result.pageCount}</span>
        </span>
        <Button
          variant="outline"
          onClick={() => onPageChange(result.page + 1)}
          disabled={result.page >= result.pageCount - 1}
          aria-label="Next page"
        >
          Next
          <ChevronRight size={16} />
        </Button>
      </div>
    </div>
  );
}
