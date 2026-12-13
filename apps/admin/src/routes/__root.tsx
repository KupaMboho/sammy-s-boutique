import { createRootRoute } from "@tanstack/react-router";
import { useAuth } from "../lib/auth";
import { Login } from "../components/Login";
import { SetPassword } from "../components/SetPassword";
import { Shell } from "../components/Shell";

export const Route = createRootRoute({
  component: RootComponent,
});

function RootComponent() {
  const { session, loading, needsPasswordSetup } = useAuth();

  if (loading) {
    return <div className="flex h-screen items-center justify-center text-neutral-500">Loading...</div>;
  }
  if (!session) {
    return <Login />;
  }
  if (needsPasswordSetup) {
    return <SetPassword />;
  }
  return <Shell />;
}
