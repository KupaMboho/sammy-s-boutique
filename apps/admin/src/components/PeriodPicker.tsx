import { type Period, type PeriodKind, formatPeriod, periodFor } from "@sammys/core";
import { CalendarDays } from "lucide-react";
import { todayInHarare } from "../lib/format";

const KINDS: readonly { readonly kind: PeriodKind; readonly label: string }[] = [
  { kind: "today", label: "Today" },
  { kind: "week", label: "This week" },
  { kind: "month", label: "This month" },
];

export function usePeriod(kind: PeriodKind): Period {
  return periodFor(kind, todayInHarare());
}

/** The rounded date pill from the design, with the period choices beside it. */
export function PeriodPicker({
  value,
  onChange,
}: {
  readonly value: PeriodKind;
  readonly onChange: (kind: PeriodKind) => void;
}) {
  const period = usePeriod(value);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="flex min-h-12 items-center gap-2 rounded-full bg-raised px-5 text-sm font-medium text-ink shadow-card">
        <CalendarDays aria-hidden="true" size={18} />
        {formatPeriod(period)}
      </span>
      <div role="radiogroup" aria-label="Period" className="flex rounded-full bg-raised p-1 shadow-card">
        {KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            role="radio"
            aria-checked={value === k.kind}
            onClick={() => onChange(k.kind)}
            className={`min-h-10 rounded-full px-4 text-sm font-medium ${
              value === k.kind ? "bg-primary text-on-primary" : "text-ink hover:bg-page"
            }`}
          >
            {k.label}
          </button>
        ))}
      </div>
    </div>
  );
}
