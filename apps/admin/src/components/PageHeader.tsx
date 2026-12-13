import type { ReactNode } from "react";

/** Title / actions template (BRIEF §9) — every list/detail page starts with this.
 * Bold heading + muted subtext, same shape every page already had — now on the
 * shadcn/ui migration's semantic tokens (text-foreground/text-muted-foreground)
 * instead of the literal neutral-900/neutral-600 classes, no visual change. */
export function PageHeader({
  title,
  description,
  actions,
}: {
  readonly title: string;
  readonly description?: string;
  readonly actions?: ReactNode;
}) {
  return (
    // Wraps rather than squeezes: pages carry up to three controls here, and
    // `shrink-0` actions against an unwrapped row crushed the title on a narrow
    // window long before a phone got involved.
    <div className="mb-lg flex flex-wrap items-start justify-between gap-md">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold text-foreground lg:text-3xl">{title}</h1>
        {description && <p className="mt-xs text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-sm">{actions}</div>}
    </div>
  );
}
