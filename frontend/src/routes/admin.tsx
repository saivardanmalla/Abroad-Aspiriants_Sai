import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/app-shell";
import { RoleGuard } from "@/lib/auth-rbac";
import { WorkspaceContext } from "@/lib/workspace";

export const Route = createFileRoute("/admin")({ component: AdminLayout });

function AdminLayout() {
  return (
    <RoleGuard role="admin">
      <WorkspaceContext.Provider value={{ role: "admin", base: "/admin" }}>
        <AppShell />
      </WorkspaceContext.Provider>
    </RoleGuard>
  );
}
