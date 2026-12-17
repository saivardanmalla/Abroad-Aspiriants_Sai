import { createFileRoute } from "@tanstack/react-router";
import { PermissionGuard } from "@/lib/auth-rbac";
import { SettingsPage } from "@/pages/settings-page";

export const Route = createFileRoute("/admin/settings")({
  component: () => (
    <PermissionGuard permission="settings.manage">
      <SettingsPage />
    </PermissionGuard>
  ),
});
