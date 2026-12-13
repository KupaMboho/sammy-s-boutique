import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

interface Props {
  readonly children: ReactNode;
}

interface State {
  readonly error: Error | null;
}

/**
 * No React error boundary existed anywhere in this app — a render-time throw
 * (a bad assertion, an unexpectedly-null embedded relation) used to
 * white-screen the whole admin portal with no recovery but a manual browser
 * refresh. Not wired to a crash reporter yet (needs a Sentry DSN, the user's
 * to provide) — componentDidCatch is exactly where that call goes once one
 * exists.
 */
/**
 * Did this throw because the deployed build changed under an open tab?
 *
 * Routes are code-split, so a tab left open across a deploy still asks for
 * chunk filenames that no longer exist. That is not a bug in the page the
 * staff member clicked — it is a stale tab, and the only cure is to fetch the
 * new index.html.
 *
 * Matched on the message because browsers disagree on the wording and none of
 * them give this a distinct error type.
 */
function isStaleBuildError(error: Error): boolean {
  const message = `${error.message} ${error.name}`.toLowerCase();
  return (
    message.includes("dynamically imported module") ||
    message.includes("importing a module script failed") ||
    message.includes("failed to fetch dynamically") ||
    message.includes("error loading dynamically imported module") ||
    // Chrome's wording when the SPA rewrite hands back index.html.
    (message.includes("mime type") && message.includes("text/html")) ||
    message.includes("chunkloaderror")
  );
}

const RELOAD_GUARD = "sammys.staleBuildReloadedAt";
/**
 * How long a reload counts as "just tried".
 *
 * A timestamp rather than a one-shot flag: a flag set for the life of the tab
 * would stop the second deploy of the day from healing itself, while a bare
 * reload would spin forever if the new build were genuinely broken. Inside
 * this window the page stops and shows the error; outside it, it heals.
 */
const RELOAD_WINDOW_MS = 30_000;

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error) {
    console.error("Unhandled render error", error);

    if (!isStaleBuildError(error)) return;
    let recentlyTried = false;
    try {
      const last = Number(sessionStorage.getItem(RELOAD_GUARD) ?? 0);
      recentlyTried = Number.isFinite(last) && Date.now() - last < RELOAD_WINDOW_MS;
      sessionStorage.setItem(RELOAD_GUARD, String(Date.now()));
    } catch {
      // Storage can be blocked outright. Without the guard there is nothing to
      // stop a reload loop, so a tab that cannot remember does not get the
      // automatic retry — the button below still works.
      return;
    }
    if (!recentlyTried) window.location.reload();
  }

  override render() {
    if (this.state.error) {
      // A stale tab is not a fault, and saying "something went wrong" sends
      // somebody looking for a problem that does not exist. Name it instead.
      const stale = isStaleBuildError(this.state.error);
      return (
        <div className="flex h-screen flex-col items-center justify-center gap-md bg-background p-lg">
          <h1 className="text-lg font-semibold text-foreground">
            {stale ? "The portal has been updated" : "Something went wrong"}
          </h1>
          <p className="max-w-md text-center text-sm text-muted-foreground">
            {stale
              ? "This page was loaded before the update. Reload to carry on — nothing has been lost."
              : this.state.error.message || "An unexpected error occurred."}
          </p>
          <Button onClick={() => window.location.reload()}>Reload</Button>
        </div>
      );
    }
    return this.props.children;
  }
}
