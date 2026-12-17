import { createFileRoute } from "@tanstack/react-router";
import { UnauthorizedView } from "@/lib/auth-rbac";

export const Route = createFileRoute("/unauthorized")({
  component: UnauthorizedRoute,
});

function UnauthorizedRoute() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background">
      <UnauthorizedView
        title="403 — Unauthorized Access"
        message="Your account role or assigned permissions do not allow access to this page."
      />
    </main>
  );
}
