import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ShellSkeleton } from "@/components/loading-state";
import { signInWithBackend, useAuth } from "@/lib/auth-rbac";
import { toast } from "sonner";

export const Route = createFileRoute("/login")({ component: LoginPage });

const DEMOS = [
  { role: "Admin", email: "admin@demo.com", password: "demo" },
  { role: "Employee", email: "employee@demo.com", password: "demo" },
];

function LoginPage() {
  const { user, isLoading } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [showMfa, setShowMfa] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [resetting, setResetting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // Pre-warm the Render backend while the user types credentials
    void fetch("/api/health").catch(() => undefined);
  }, []);

  useEffect(() => {
    if (isLoading || !user) return;
    void navigate({
      to: user.role === "admin" ? "/admin/dashboard" : "/employee/dashboard",
      replace: true,
    });
  }, [isLoading, user, navigate]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!email.trim() || !password) {
      setError("Enter both email and password.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await signInWithBackend({
        email,
        password,
        totpCode: totpCode.trim() || undefined,
      });
      if (!result.ok) {
        if (result.error.toLowerCase().includes("2fa")) {
          setShowMfa(true);
        }
        setError(result.error);
        return;
      }
      toast.success("Welcome back");
      void navigate({
        to: result.user.role === "admin" ? "/admin/dashboard" : "/employee/dashboard",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgotPassword() {
    if (!email.trim()) {
      toast.message("Enter your email first to request a password reset.");
      return;
    }
    try {
      const res = await fetch("/api/v1/auth/password-reset/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      if (res.ok) {
        setShowResetConfirm(true);
        toast.success(
          "If an active account matches that email, a password reset token was issued.",
        );
      } else {
        toast.error("Unable to submit password reset request.");
      }
    } catch {
      toast.message("Password reset requires the backend authentication service.");
    }
  }

  async function handleConfirmPasswordReset() {
    if (!resetToken.trim() || newPassword.length < 8) {
      toast.error("Enter the reset token and a new password (at least 8 characters).");
      return;
    }
    setResetting(true);
    try {
      const res = await fetch("/api/v1/auth/password-reset/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: resetToken.trim(),
          new_password: newPassword,
        }),
      });
      if (res.ok) {
        toast.success("Password reset complete. You can now sign in.");
        setShowResetConfirm(false);
        setResetToken("");
        setNewPassword("");
      } else {
        const err = (await res.json().catch(() => ({}))) as { detail?: string };
        toast.error(err.detail || "Invalid or expired reset token.");
      }
    } catch {
      toast.error("Unable to reach the authentication service.");
    } finally {
      setResetting(false);
    }
  }

  if (isLoading && user) return <ShellSkeleton />;

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <aside className="relative hidden overflow-hidden bg-foreground text-background lg:flex lg:flex-col">
        <div className="relative z-10 flex flex-1 flex-col p-10">
          <div className="w-fit rounded-lg bg-white/95 px-3 py-1.5 shadow-xs">
            <Logo />
          </div>
          <div className="mt-16 max-w-md">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-background/55">
              Student operations
            </p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight">
              Run applications, payments and visas from one workspace.
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-background/70">
              Counselors operate the workflow. Administrators monitor, audit and control it — with
              the same source of truth.
            </p>
          </div>
          <div className="mt-auto">
            <DashboardArt />
          </div>
        </div>
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 size-80 rounded-full bg-primary/30 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-32 left-10 size-96 rounded-full bg-info/20 blur-3xl"
        />
      </aside>

      <div className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-[400px]">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <h2 className="text-2xl font-semibold tracking-tight">Welcome back</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Sign in to continue to your workspace
          </p>

          <form onSubmit={(e) => void submit(e)} className="mt-8 grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@abroadaspirants.com"
              />
            </div>
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <button
                  type="button"
                  className="text-xs font-medium text-primary"
                  onClick={() => void handleForgotPassword()}
                >
                  Forgot password?
                </button>
              </div>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {showMfa && (
              <div className="grid gap-1.5">
                <Label htmlFor="totp">2FA Authenticator Code</Label>
                <Input
                  id="totp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="6-digit code"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                />
              </div>
            )}
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="h-10" disabled={submitting}>
              {submitting ? "Signing in..." : "Sign in"}
            </Button>
          </form>

          {showResetConfirm && (
            <div className="mt-4 rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Complete password reset
                </p>
                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => setShowResetConfirm(false)}
                >
                  Close
                </button>
              </div>
              <div className="mt-3 grid gap-2.5">
                <Input
                  type="text"
                  placeholder="Reset token"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                />
                <Input
                  type="password"
                  placeholder="New password (min 8 characters)"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
                <Button
                  type="button"
                  variant="secondary"
                  disabled={resetting}
                  onClick={() => void handleConfirmPasswordReset()}
                >
                  {resetting ? "Resetting..." : "Update password"}
                </Button>
              </div>
            </div>
          )}

          {import.meta.env.DEV && (
            <div className="mt-8 rounded-xl border bg-card p-4">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Development Quick Fill
              </p>
              <div className="mt-3 grid gap-2">
                {DEMOS.map((d) => (
                  <button
                    key={d.email}
                    type="button"
                    onClick={() => {
                      setEmail(d.email);
                      setPassword(d.password);
                      setError("");
                    }}
                    className="flex items-center justify-between rounded-lg border bg-background px-3 py-2 text-left text-sm hover:bg-secondary"
                  >
                    <span className="font-medium">{d.role}</span>
                    <span className="font-mono text-xs text-muted-foreground">{d.email}</span>
                  </button>
                ))}
              </div>
              <p className="mt-3 text-micro text-muted-foreground">
                Development-only quick fill. Production authenticates strictly against MongoDB
                sessions.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function DashboardArt() {
  return (
    <div className="rounded-xl border border-background/10 bg-background/5 p-4 shadow-popover">
      <div className="mb-4 flex items-center justify-between">
        <div className="h-2 w-24 rounded-full bg-background/30" />
        <div className="flex gap-1">
          <span className="size-1.5 rounded-full bg-background/30" />
          <span className="size-1.5 rounded-full bg-background/30" />
          <span className="size-1.5 rounded-full bg-background/30" />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {["Students", "Offers", "Visas"].map((l, i) => (
          <div key={l} className="rounded-lg bg-background/8 p-3">
            <div className="text-[10px] uppercase tracking-wider text-background/45">{l}</div>
            <div className="mt-1 font-mono text-lg text-background">{[72, 18, 7][i]}</div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex h-24 items-end gap-1.5 px-1">
        {[40, 55, 48, 70, 62, 80, 74, 88, 92].map((h, i) => (
          <div
            key={i}
            className="flex-1 rounded-t-sm bg-primary/70"
            style={{ height: `${h}%`, opacity: 0.45 + i * 0.05 }}
          />
        ))}
      </div>
    </div>
  );
}
