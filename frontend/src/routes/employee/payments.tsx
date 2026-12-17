import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { PaymentsPage } from "@/pages/payments-page";
import { EmptyState } from "@/components/empty-state";
import { PermissionGuard } from "@/lib/auth-rbac";
import { useCanViewPayments } from "@/lib/access";

export const Route = createFileRoute("/employee/payments")({
  component: EmployeePaymentsGate,
});

function EmployeePaymentsGate() {
  const showPayments = useCanViewPayments();
  const navigate = useNavigate();

  return (
    <PermissionGuard
      permission="payments.read"
      fallback={
        <EmptyState
          icon={Lock}
          title="Payments is restricted"
          description="An administrator has not given your account access to the Payments section."
          actionLabel="Back to overview"
          onAction={() => void navigate({ to: "/employee/dashboard" })}
        />
      }
    >
      {showPayments ? (
        <PaymentsPage />
      ) : (
        <EmptyState
          icon={Lock}
          title="Payments is restricted"
          description="An administrator has not given your account access to the Payments section."
          actionLabel="Back to overview"
          onAction={() => void navigate({ to: "/employee/dashboard" })}
        />
      )}
    </PermissionGuard>
  );
}
