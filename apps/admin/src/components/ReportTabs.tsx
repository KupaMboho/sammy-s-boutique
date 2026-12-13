import { Link } from "@tanstack/react-router";

const TABS = [
  { to: "/reports/sales", label: "Sales" },
  { to: "/reports/deposits", label: "Deposits" },
  { to: "/reports/utilisation", label: "Utilisation" },
  { to: "/reports/valuation", label: "Valuation" },
  { to: "/reports/exceptions", label: "Exceptions" },
  { to: "/reports/vat", label: "VAT" },
] as const;

/**
 * Deliberately still plain router Links, not shadcn/ui's Tabs (Radix's Tabs
 * models same-page panel switching — content that updates in place — and
 * announces itself to assistive tech that way. These are six distinct pages
 * at six distinct URLs; using Tabs here would be a real accessibility
 * regression, not an upgrade. Restyled on the new semantic tokens
 * (text-primary/text-muted-foreground) for visual consistency with
 * everything else in this migration, nothing else changed.
 */
export function ReportTabs({
  active,
}: {
  readonly active: "sales" | "deposits" | "utilisation" | "valuation" | "exceptions" | "vat";
}) {
  return (
    // Six labels don't fit a phone, and an unwrapped flex row would squash them
    // into wrapped, unreadable stubs — so the strip scrolls sideways instead,
    // each tab keeping its full label.
    <div className="no-print mb-lg flex gap-sm overflow-x-auto border-b border-border">
      {TABS.map((tab) => (
        <Link
          key={tab.to}
          to={tab.to}
          className={`shrink-0 whitespace-nowrap border-b-2 px-md py-sm text-sm font-medium ${
            tab.to === `/reports/${active}` ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          {tab.label}
        </Link>
      ))}
    </div>
  );
}
