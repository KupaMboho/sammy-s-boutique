import * as Dialog from "@radix-ui/react-dialog";
import type { LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

/** Small building blocks. Colours and sizes come from the theme (index.css); tap targets ≥ 48px. */

type ButtonKind = "primary" | "secondary" | "danger" | "quiet";

const BUTTON: Record<ButtonKind, string> = {
  primary: "bg-primary text-on-primary hover:bg-primary-pressed",
  secondary: "bg-raised text-ink border border-line-strong hover:bg-page",
  danger: "bg-danger text-inverse hover:opacity-90",
  quiet: "text-primary hover:bg-primary-soft hover:text-on-primary-soft",
};

export function Button({
  kind = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { readonly kind?: ButtonKind }) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${BUTTON[kind]} ${className}`}
    />
  );
}

export function Card({
  title,
  action,
  children,
  className = "",
}: {
  readonly title?: string;
  readonly action?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <section className={`rounded-2xl bg-raised p-5 shadow-card ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="font-display text-lg font-semibold text-ink">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly actions?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-3xl font-semibold text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

/** A stat card: round icon, label, big number, and the change against the period before. */
export function Kpi({
  label,
  value,
  note,
  icon: Icon,
  change,
}: {
  readonly label: string;
  readonly value: string;
  readonly note?: string | undefined;
  readonly icon?: LucideIcon | undefined;
  /** Basis points against the previous period; null = nothing to compare with. */
  readonly change?: number | null | undefined;
}) {
  return (
    <div className="flex gap-3 rounded-2xl bg-raised p-4 shadow-card">
      {Icon && (
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-badge text-badge-ink">
          <Icon aria-hidden="true" size={22} strokeWidth={1.75} />
        </span>
      )}
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink">{label}</p>
        <p className="mt-1 text-2xl font-semibold text-ink tabular-nums">{value}</p>
        {(change !== undefined || note) && (
          <p className="mt-1 text-xs text-muted">
            {change !== undefined && <Change bp={change} />} {note}
          </p>
        )}
      </div>
    </div>
  );
}

/** "↑ 24.6%" in green or "↓ 8.0%" in red; the arrow and the word in the label carry it, not colour alone. */
export function Change({ bp }: { readonly bp: number | null }) {
  if (bp === null) return <span className="text-xs font-medium text-muted">new</span>;
  const up = bp >= 0;
  const pct = (Math.abs(bp) / 100).toFixed(1);
  return (
    <span
      className={`text-xs font-semibold ${up ? "text-up" : "text-down"}`}
      aria-label={`${up ? "up" : "down"} ${pct} percent`}
    >
      {up ? "↑" : "↓"} {pct}%
    </span>
  );
}

export function Field({
  label,
  error,
  hint,
  children,
}: {
  readonly label: string;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-ink">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      {error && (
        <span role="alert" className="mt-1 block text-sm text-danger-fg">
          {error}
        </span>
      )}
    </label>
  );
}

const INPUT =
  "block min-h-12 w-full rounded-xl border border-line-strong bg-bg px-3 text-base text-ink";

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${INPUT} ${props.className ?? ""}`} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${INPUT} ${props.className ?? ""}`} />;
}

export function Loading({ what = "Loading" }: { readonly what?: string }) {
  return (
    <p role="status" className="py-10 text-center text-muted">
      {what}…
    </p>
  );
}

export function ErrorNote({ error }: { readonly error: unknown }) {
  const message = error instanceof Error ? error.message : "Something went wrong.";
  return (
    <p role="alert" className="rounded-xl bg-danger-bg p-3 text-sm text-danger-fg">
      {message}
    </p>
  );
}

export function Empty({ children }: { readonly children: ReactNode }) {
  return <p className="py-10 text-center text-muted">{children}</p>;
}

type BadgeTone = "neutral" | "success" | "warning" | "danger" | "info";

const BADGE: Record<BadgeTone, string> = {
  neutral: "bg-surface text-muted",
  success: "bg-success-bg text-success-fg",
  warning: "bg-warning-bg text-warning-fg",
  danger: "bg-danger-bg text-danger-fg",
  info: "bg-info-bg text-info-fg",
};

export function Badge({ tone = "neutral", children }: { readonly tone?: BadgeTone; readonly children: ReactNode }) {
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${BADGE[tone]}`}>
      {children}
    </span>
  );
}

/** A plain table with a header row. Cells are rendered by the caller. */
export function Table({
  head,
  children,
}: {
  readonly head: readonly { readonly label: string; readonly numeric?: boolean }[];
  readonly children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl bg-raised shadow-card">
      <table className="w-full text-sm">
        <thead className="border-b border-line text-left text-muted">
          <tr>
            {head.map((h) => (
              <th key={h.label} className={`px-4 py-3 font-medium ${h.numeric ? "text-right" : ""}`}>
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}

export const td = "px-4 py-3 align-top";
export const tdNum = "px-4 py-3 text-right tabular-nums align-top";

/** A dialog for edit forms. */
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description?: string;
  readonly children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-night/50" />
        <Dialog.Content className="fixed top-1/2 left-1/2 max-h-[90vh] w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-raised p-6 shadow-xl">
          <Dialog.Title className="font-display text-xl font-semibold text-ink">{title}</Dialog.Title>
          {description ? (
            <Dialog.Description className="mt-1 text-sm text-muted">{description}</Dialog.Description>
          ) : (
            <Dialog.Description className="sr-only">{title}</Dialog.Description>
          )}
          <div className="mt-4">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
