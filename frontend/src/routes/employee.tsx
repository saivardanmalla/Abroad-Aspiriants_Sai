import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/app-shell";
import { RoleGuard } from "@/lib/auth-rbac";
import { WorkspaceContext } from "@/lib/workspace";

export const Route = createFileRoute("/employee")({ component: EmployeeLayout });

function EmployeeLayout() {
  return (
    <RoleGuard role="employee">
      <WorkspaceContext.Provider value={{ role: "employee", base: "/employee" }}>
        <AppShell />
      </WorkspaceContext.Provider>
    </RoleGuard>
  );
}
