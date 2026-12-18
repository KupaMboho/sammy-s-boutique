import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CenteredCard, Login } from "./components/Login";
import { CodeStep } from "./components/CodeStep";
import { SetPassword } from "./components/SetPassword";
import { Button, ErrorNote, Loading } from "./components/ui";
import "@fontsource/playfair-display/400.css";
import "@fontsource/playfair-display/400-italic.css";
import "@fontsource/playfair-display/600.css";
import "./index.css";
import { AuthProvider, signOut, useAuth } from "./lib/auth";
import { isConfigured } from "./lib/supabase";
import { applyTheme } from "./lib/theme";
import { router } from "./router";

applyTheme();

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, retry: 1, refetchOnWindowFocus: true } },
});

function App() {
  const auth = useAuth();
  if (!isConfigured) {
    return (
      <CenteredCard title="Sammy's Boutique" subtitle="Admin">
        <ErrorNote
          error={
            new Error(
              "This site is missing its Supabase settings (VITE_SUPABASE_URL and VITE_SUPABASE_KEY).",
            )
          }
        />
      </CenteredCard>
    );
  }
  if (auth.loading) return <Loading />;
  if (!auth.session) return <Login />;
  // Before anything else: with two-step sign-in on, the server shows nothing until the code.
  if (auth.needsCode && auth.factorId) return <CodeStep factorId={auth.factorId} />;
  if (auth.mustSetPassword) return <SetPassword />;
  if (auth.assuranceError || auth.membershipError || auth.noAccess) {
    return (
      <CenteredCard title="Sammy's Boutique" subtitle="Admin">
        <div className="space-y-4">
          <ErrorNote
            error={
              auth.assuranceError ??
              auth.membershipError ??
              new Error(
                "This login is not active for the shop. Ask the owner to switch you back on.",
              )
            }
          />
          <Button
            kind="secondary"
            onClick={() => {
              void signOut().then(() => queryClient.clear());
            }}
          >
            Sign out
          </Button>
        </div>
      </CenteredCard>
    );
  }
  return <RouterProvider router={router} />;
}

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root");
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
