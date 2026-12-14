import type { SyncTable } from "@sammys/sync";

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago". */
export function backupAge(lastIso: string, nowMs: number): string {
  const minutes = Math.floor((nowMs - Date.parse(lastIso)) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

export type BackupPhase = "not_configured" | "signed_out" | "idle" | "syncing" | "offline";

export interface BackupSummary {
  readonly phase: BackupPhase;
  readonly pending: number;
  readonly failed: number;
  readonly lastBackupAt: string | null;
}

const changes = (n: number) => `${n} ${n === 1 ? "change" : "changes"}`;

/** One line for the More tab and the top of the Backup screen. */
export function backupLine(s: BackupSummary, nowMs: number): string {
  switch (s.phase) {
    case "not_configured":
      return "Backup is not set up in this version of the app.";
    case "signed_out":
      return s.pending > 0
        ? `Not signed in. ${changes(s.pending)} saved on this phone only.`
        : "Not signed in. Sign in to back up and use a second device.";
    case "syncing":
      return "Backing up…";
    default: {
      if (s.failed > 0) return `${changes(s.failed)} could not be backed up. Tap to see why.`;
      if (s.phase === "offline" && s.pending > 0)
        return `Offline. ${changes(s.pending)} will back up when you are online.`;
      if (s.pending > 0) return `${changes(s.pending)} waiting to back up.`;
      if (s.lastBackupAt) return `Backed up ${backupAge(s.lastBackupAt, nowMs)}.`;
      return s.phase === "offline" ? "Offline. Not backed up yet." : "Not backed up yet.";
    }
  }
}

const TABLE_LABELS: Record<SyncTable, string> = {
  settings: "Shop settings",
  staff: "Staff member",
  fx_rates: "Exchange rate",
  categories: "Category",
  products: "Product",
  price_rules: "Multi-buy price",
  suppliers: "Supplier",
  customers: "Customer",
  purchases: "Stock received",
  purchase_lines: "Stock received (item)",
  sales: "Sale",
  sale_lines: "Sale (item)",
  payments: "Payment",
  refunds: "Refund",
  refund_lines: "Refund (item)",
  stock_movements: "Stock change",
  expenses: "Expense",
  cash_ups: "Cash-up",
};

export function changeLabel(table: string, op: string): string {
  const name = TABLE_LABELS[table as SyncTable] ?? table;
  return op === "update" ? `${name} (edit)` : name;
}
