import { createFileRoute } from "@tanstack/react-router";
import { PermissionGuard } from "@/lib/auth-rbac";
import { AuditPage } from "@/pages/audit-page";

export const Route = createFileRoute("/admin/audit")({
  component: () => (
    <PermissionGuard permission="audit.read">
      <AuditPage />
    </PermissionGuard>
  ),
});
