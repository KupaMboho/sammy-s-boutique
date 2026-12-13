import type { ReactNode } from "react";
import { Inbox, type LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

/**
 * Every list gets one of these, not a blank table (CLAUDE.md rule 1 — no seeded data
 * means genuinely empty lists are the normal starting state, not a bug to hide).
 *
 * `icon` is optional with a generic default (Inbox) so all 17 existing call sites
 * keep working unchanged — a more specific icon per empty state is a nice-to-have
 * for a later pass, not a reason to touch every call site in this one.
 */
export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
}: {
  readonly icon?: LucideIcon;
  readonly title: string;
  readonly description: string;
  readonly action?: ReactNode;
}) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-sm p-xl text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Icon size={22} />
        </span>
        <div>
          <p className="text-base font-medium text-foreground">{title}</p>
          <p className="mx-auto mt-xs max-w-md text-sm text-muted-foreground">{description}</p>
        </div>
        {action && <div className="mt-xs">{action}</div>}
      </CardContent>
    </Card>
  );
}
