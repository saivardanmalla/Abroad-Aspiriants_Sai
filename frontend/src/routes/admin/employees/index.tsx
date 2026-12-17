import { createFileRoute } from "@tanstack/react-router";
import { PermissionGuard } from "@/lib/auth-rbac";
import { EmployeesPage } from "@/pages/employees-page";

export const Route = createFileRoute("/admin/employees/")({
  component: () => (
    <PermissionGuard permission="employees.read">
      <EmployeesPage />
    </PermissionGuard>
  ),
});
