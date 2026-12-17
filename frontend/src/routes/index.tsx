import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { ShellSkeleton } from "@/components/loading-state";
import { useAuth } from "@/lib/auth-rbac";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  const { user, isLoading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (isLoading) return;
    if (!user) void navigate({ to: "/login", replace: true });
    else if (user.role === "admin") void navigate({ to: "/admin/dashboard", replace: true });
    else void navigate({ to: "/employee/dashboard", replace: true });
  }, [isLoading, user, navigate]);

  return <ShellSkeleton />;
}
