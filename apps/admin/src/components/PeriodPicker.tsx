import { type Period, type PeriodKind, formatPeriod, periodFor } from "@sammys/core";
import { todayInHarare } from "../lib/format";

const KINDS: readonly { readonly kind: PeriodKind; readonly label: string }[] = [
  { kind: "today", label: "Today" },
  { kind: "week", label: "This week" },
  { kind: "month", label: "This month" },
];

export function usePeriod(kind: PeriodKind): Period {
  return periodFor(kind, todayInHarare());
}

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
      <div role="radiogroup" aria-label="Period" className="flex rounded-lg border border-line-strong bg-raised p-1">
        {KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            role="radio"
            aria-checked={value === k.kind}
            onClick={() => onChange(k.kind)}
            className={`min-h-10 rounded-md px-3 text-sm font-medium ${
              value === k.kind ? "bg-primary text-on-primary" : "text-ink hover:bg-surface"
            }`}
          >
            {k.label}
          </button>
        ))}
      </div>
      <span className="text-sm text-muted">{formatPeriod(period)}</span>
    </div>
  );
}
