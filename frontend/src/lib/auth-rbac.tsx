import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ShellSkeleton } from "@/components/loading-state";
import { STUDENTS_QUERY_KEY, queryClient } from "@/lib/query-client";
import { fetchBackendStudents } from "@/lib/backend-sync";
import { useAppStore } from "@/lib/store";
import type { Role, User } from "@/lib/types";

export interface AuthSessionState {
  initialized: boolean;
  loading: boolean;
  error: string | null;
  roles: string[];
  permissions: string[];
}

let sessionState: AuthSessionState = {
  initialized: false,
  loading: false,
  error: null,
  roles: [],
  permissions: [],
};

const listeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of listeners) fn();
}

function setSessionState(patch: Partial<AuthSessionState>) {
  sessionState = { ...sessionState, ...patch };
  notifyListeners();
}

export function readCsrfCookie(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.split("; ").find((row) => row.startsWith("aa_csrf_token="));
  return match ? decodeURIComponent(match.split("=", 2)[1] ?? "") : null;
}

export async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const method = (init.method ?? "GET").toUpperCase();
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    const csrf = readCsrfCookie();
    if (csrf && !headers.has("X-CSRF-Token")) {
      headers.set("X-CSRF-Token", csrf);
    }
  }
  if (!headers.has("Content-Type") && init.body && typeof init.body === "string") {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });
  if (res.status === 401 && path !== "/api/v1/auth/login" && path !== "/api/v1/auth/refresh") {
    // Attempt silent refresh once
    const csrf = readCsrfCookie();
    const refreshRes = await fetch("/api/v1/auth/refresh", {
      method: "POST",
      credentials: "include",
      headers: csrf ? { "X-CSRF-Token": csrf } : undefined,
    }).catch(() => null);
    if (refreshRes && refreshRes.ok) {
      const retryHeaders = new Headers(init.headers);
      const nextCsrf = readCsrfCookie();
      if (nextCsrf && ["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
        retryHeaders.set("X-CSRF-Token", nextCsrf);
      }
      if (!retryHeaders.has("Content-Type") && init.body && typeof init.body === "string") {
        retryHeaders.set("Content-Type", "application/json");
      }
      return fetch(path, { ...init, headers: retryHeaders, credentials: "include" });
    }
    handleSessionExpired();
  }
  return res;
}

export function handleSessionExpired() {
  useAppStore.getState().logout();
  setSessionState({
    initialized: true,
    loading: false,
    roles: [],
    permissions: [],
    error: "Session expired. Please sign in again.",
  });
}

function mapBackendUserToStoreUser(u: {
  id: string;
  email: string;
  full_name: string;
  roles: string[];
  permissions: string[];
}): User {
  const isAdmin = u.roles.includes("admin") || u.roles.includes("super_admin");
  const canPay = isAdmin || u.permissions.includes("payments.read");
  const now = new Date().toISOString();
  return {
    id: u.id,
    name: u.full_name,
    email: u.email,
    phone: "",
    role: isAdmin ? "admin" : "employee",
    title: isAdmin ? "Administrator" : "Counselor",
    department: isAdmin ? "Administration" : "Counseling",
    status: "Active",
    avatarHue: 215,
    lastActive: now,
    joinedAt: now,
    canViewPayments: canPay,
  };
}

async function syncBackendStudentsToStore() {
  try {
    const backendStudents = await fetchBackendStudents();
    useAppStore.getState().reconcileBackendStudents(backendStudents);
    queryClient.setQueryData(STUDENTS_QUERY_KEY, backendStudents);
  } catch {
    // Keep current state if transient network error occurs
  }
}

let initPromise: Promise<void> | null = null;

export async function initializeAuthSession(): Promise<void> {
  if (typeof window === "undefined") return;
  if (sessionState.initialized) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    setSessionState({ loading: true, error: null });
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch("/api/v1/auth/me", {
        credentials: "include",
        signal: controller.signal,
      });
      if (res.ok) {
        const data = (await res.json()) as {
          id: string;
          email: string;
          full_name: string;
          roles: string[];
          permissions: string[];
        };
        const mapped = mapBackendUserToStoreUser(data);
        useAppStore.setState({ currentUser: mapped });
        setSessionState({
          initialized: true,
          loading: false,
          roles: data.roles ?? [],
          permissions: data.permissions ?? [],
          error: null,
        });
        void syncBackendStudentsToStore();
        return;
      }
    } catch {
      // Backend unreachable or timed out; fall through cleanly
    } finally {
      window.clearTimeout(timer);
    }
    const existing = useAppStore.getState().currentUser;
    if (existing) {
      const derivedRoles = [existing.role];
      const derivedPerms =
        existing.role === "admin"
          ? ["*"]
          : [
              "dashboard.view",
              "students.read",
              "students.create",
              "students.update",
              "applications.read",
              "applications.create",
              "applications.update",
              "documents.read",
              "documents.upload",
              "documents.verify",
              "documents.reject",
              "universities.read",
              "eligibility.evaluate",
              "leads.read",
              "leads.create",
              "leads.update",
              "upload_tokens.manage",
              ...(existing.canViewPayments === true
                ? ["payments.read", "payments.create", "payments.update"]
                : []),
            ];
      setSessionState({
        initialized: true,
        loading: false,
        roles: derivedRoles,
        permissions: derivedPerms,
      });
      return;
    }
    setSessionState({ initialized: true, loading: false, roles: [], permissions: [] });
  })().finally(() => {
    initPromise = null;
  });

  return initPromise;
}

export async function signInWithBackend(input: {
  email: string;
  password: string;
  totpCode?: string;
}): Promise<{ ok: true; user: User } | { ok: false; error: string }> {
  setSessionState({ loading: true, error: null });
  try {
    const res = await fetch("/api/v1/auth/login", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: input.email.trim(),
        password: input.password,
        ...(input.totpCode ? { totp_code: input.totpCode } : {}),
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        user: {
          id: string;
          email: string;
          full_name: string;
          roles: string[];
          permissions: string[];
        };
      };
      const mapped = mapBackendUserToStoreUser(data.user);
      useAppStore.setState({ currentUser: mapped });
      setSessionState({
        initialized: true,
        loading: false,
        roles: data.user.roles,
        permissions: data.user.permissions,
        error: null,
      });
      void syncBackendStudentsToStore();
      return { ok: true, user: mapped };
    }

    const errJson = (await res.json().catch(() => ({}))) as { detail?: string };
    const message = errJson.detail || "Invalid email or password.";
    setSessionState({ loading: false, error: message });
    return { ok: false, error: message };
  } catch {
    // Only allow explicit local dev fallback when backend server isn't started in development
    if (import.meta.env.DEV) {
      const fallback = useAppStore.getState().login(input.email, input.password);
      if (fallback.ok) {
        const u = fallback.user;
        setSessionState({
          initialized: true,
          loading: false,
          roles: [u.role],
          permissions:
            u.role === "admin"
              ? ["*"]
              : [
                  "dashboard.view",
                  "students.read",
                  "students.create",
                  "students.update",
                  "applications.read",
                  "applications.create",
                  "applications.update",
                  "documents.read",
                  "documents.upload",
                  "documents.verify",
                  "documents.reject",
                  "universities.read",
                  "eligibility.evaluate",
                  "leads.read",
                  "leads.create",
                  "leads.update",
                  "upload_tokens.manage",
                  ...(u.canViewPayments === true
                    ? ["payments.read", "payments.create", "payments.update"]
                    : []),
                ],
          error: null,
        });
        return { ok: true, user: u };
      }
      setSessionState({ loading: false, error: fallback.error });
      return fallback;
    }
    const msg = "Authentication server unavailable.";
    setSessionState({ loading: false, error: msg });
    return { ok: false, error: msg };
  }
}

export async function signOutWithBackend(): Promise<void> {
  try {
    await authFetch("/api/v1/auth/logout", { method: "POST" });
  } catch {
    // Clear local session regardless
  } finally {
    useAppStore.getState().logout();
    setSessionState({
      initialized: true,
      loading: false,
      roles: [],
      permissions: [],
      error: null,
    });
  }
}

export function hasRole(user: Pick<User, "role"> | null | undefined, requiredRole: Role): boolean {
  if (!user) return false;
  return user.role === requiredRole;
}

export function hasPermission(
  permissions: readonly string[],
  permission: string,
  user?: Pick<User, "role" | "canViewPayments"> | null,
): boolean {
  if (!user) return false;
  if (user.role === "admin" || permissions.includes("*")) return true;
  if (permission === "payments.read" && user.canViewPayments === true) return true;
  return permissions.includes(permission);
}

export function useAuth() {
  const user = useAppStore((s) => s.currentUser);
  const hydrated = useAppStore((s) => s.hydrated);
  const [, setTick] = useState(0);

  useEffect(() => {
    const fn = () => setTick((t) => t + 1);
    listeners.add(fn);
    if (hydrated && !sessionState.initialized) {
      void initializeAuthSession();
    }
    return () => {
      listeners.delete(fn);
    };
  }, [hydrated]);

  const logout = useCallback(async () => {
    await signOutWithBackend();
  }, []);

  return {
    user,
    isAuthenticated: Boolean(user),
    isLoading: !hydrated || sessionState.loading || (hydrated && !sessionState.initialized),
    error: sessionState.error,
    roles: sessionState.roles.length > 0 ? sessionState.roles : user ? [user.role] : [],
    permissions: sessionState.permissions,
    logout,
  };
}

export function usePermissions() {
  const { user, permissions } = useAuth();
  const permSet = useMemo(() => new Set(permissions), [permissions]);
  const check = useCallback(
    (permission: string) => hasPermission(permissions, permission, user),
    [permissions, user],
  );
  return { permissions: permSet, hasPermission: check };
}

export function UnauthorizedView({
  title = "Access denied",
  message = "You do not have permission to view this resource.",
}: {
  title?: string;
  message?: string;
}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const fallbackRoute = user?.role === "admin" ? "/admin/dashboard" : "/employee/dashboard";

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-4 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <ShieldAlert className="size-6" />
      </div>
      <h1 className="mt-4 text-xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{message}</p>
      <div className="mt-6 flex gap-2">
        <Button
          variant="outline"
          onClick={() => void navigate({ to: user ? fallbackRoute : "/login", replace: true })}
        >
          {user ? "Return to dashboard" : "Sign in"}
        </Button>
      </div>
    </div>
  );
}

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      void navigate({ to: "/login", replace: true });
    }
  }, [isLoading, isAuthenticated, navigate]);

  if (isLoading || !isAuthenticated) return <ShellSkeleton />;
  return <>{children}</>;
}

export function RoleGuard({ role, children }: { role: Role; children: ReactNode }) {
  const { user, isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      void navigate({ to: "/login", replace: true });
    } else if (!hasRole(user, role)) {
      void navigate({ to: "/unauthorized", replace: true });
    }
  }, [isLoading, isAuthenticated, user, role, navigate]);

  if (isLoading || !isAuthenticated || !hasRole(user, role)) return <ShellSkeleton />;
  return <>{children}</>;
}

export function PermissionGuard({
  permission,
  children,
  fallback,
}: {
  permission: string;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { isLoading } = useAuth();
  const { hasPermission: check } = usePermissions();

  if (isLoading) return <ShellSkeleton />;
  if (!check(permission)) {
    return fallback ? <>{fallback}</> : <UnauthorizedView />;
  }
  return <>{children}</>;
}
