import { createFileRoute } from "@tanstack/react-router";
import { PermissionGuard } from "@/lib/auth-rbac";
import { ReportsPage } from "@/pages/reports-page";

export const Route = createFileRoute("/admin/reports")({
  component: () => (
    <PermissionGuard permission="reports.view">
      <ReportsPage />
    </PermissionGuard>
  ),
});
