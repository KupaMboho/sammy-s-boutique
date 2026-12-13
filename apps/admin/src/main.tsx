import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createRouter } from "@tanstack/react-router";
import { AuthProvider } from "./lib/auth";
import { supabase } from "./lib/supabase";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { routeTree } from "./routeTree.gen";
import "./index.css";

/**
 * A server-revoked JWT (still locally "valid" until this happens) used to
 * surface as a raw Postgrest error string on whichever query/mutation hit it
 * first — no detection, no forced sign-out. This is the one place that
 * catches it for every query/mutation in the app: Supabase's own
 * onAuthStateChange (lib/auth.tsx) already handles the SIGNED_OUT event this
 * triggers and shows the login screen.
 */
function isAuthFailure(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  const message = error instanceof Error ? error.message : String(error);
  return code === "PGRST301" || /jwt expired|invalid claim|invalid jwt/i.test(message);
}

function handlePossibleAuthFailure(error: unknown): void {
  if (isAuthFailure(error)) void supabase.auth.signOut();
}

const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: handlePossibleAuthFailure }),
  mutationCache: new MutationCache({ onError: handlePossibleAuthFailure }),
});
const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const container = document.getElementById("root");
if (!container) throw new Error("#root element not found");

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
