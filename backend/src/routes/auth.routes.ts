import { Router, type Router as ExpressRouter } from "express";
import { env } from "../config/env.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authLimiter } from "../middleware/rate-limit.middleware.js";
import { validateBody } from "../middleware/validate.middleware.js";
import { recordAuditEvent, auditContextFromReq } from "../services/audit.service.js";
import {
  changeUserPassword,
  clearAuthCookies,
  confirmPasswordReset,
  createPasswordResetToken,
  disableTotp,
  initiateTotpSetup,
  listUserSessions,
  loginWithPassword,
  revokeAllUserSessions,
  revokeSessionById,
  rotateRefreshSession,
  setAuthCookies,
  verifyAndEnableTotp,
} from "../services/auth.service.js";
import { UnauthorizedError } from "../utils/errors.js";
import {
  changePasswordSchema,
  loginSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  totpVerifySchema,
} from "../validators/auth.validators.js";

export const authRouter: ExpressRouter = Router();

authRouter.post("/login", authLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    const result = await loginWithPassword({
      email: req.body.email,
      password: req.body.password,
      organizationSlug: req.body.organization_slug,
      totpCode: req.body.totp_code,
      ipAddress: req.ip,
      userAgent:
        typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
      requestId: req.requestId,
    });

    setAuthCookies(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      csrfToken: result.csrfToken,
    });

    res.json({
      access_token: result.accessToken,
      token_type: "bearer",
      csrf_token: result.csrfToken,
      user: result.user,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/refresh", authLimiter, async (req, res, next) => {
  try {
    const refreshCookie = req.cookies?.aa_refresh_token;
    const headerRefresh =
      typeof req.body?.refresh_token === "string" ? req.body.refresh_token : undefined;
    const rawRefresh = refreshCookie || headerRefresh;
    if (!rawRefresh) {
      throw new UnauthorizedError("Missing refresh token");
    }

    const result = await rotateRefreshSession({
      refreshToken: rawRefresh,
      csrfHeader:
        typeof req.headers["x-csrf-token"] === "string" ? req.headers["x-csrf-token"] : undefined,
      requireCsrf: Boolean(refreshCookie),
      ipAddress: req.ip,
      userAgent:
        typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
      requestId: req.requestId,
    });

    setAuthCookies(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      csrfToken: result.csrfToken,
    });

    res.json({
      access_token: result.accessToken,
      token_type: "bearer",
      csrf_token: result.csrfToken,
      user: result.user,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/logout", authenticate(), async (req, res, next) => {
  try {
    const p = req.principal!;
    await revokeSessionById(p.sessionId, p.userId, "logout");
    await recordAuditEvent({
      ...auditContextFromReq(req),
      action: "auth.logout",
      resourceType: "session",
      resourceId: p.sessionId,
    });
    clearAuthCookies(res);
    res.json({ status: "logged_out" });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/logout-all", authenticate(), async (req, res, next) => {
  try {
    const p = req.principal!;
    await revokeAllUserSessions(p.userId, "logout_all_devices");
    await recordAuditEvent({
      ...auditContextFromReq(req),
      action: "auth.logout_all",
      resourceType: "user",
      resourceId: p.userId,
    });
    clearAuthCookies(res);
    res.json({ status: "all_sessions_revoked" });
  } catch (err) {
    next(err);
  }
});

authRouter.get("/me", authenticate(), (req, res) => {
  const p = req.principal!;
  res.json({
    id: p.userId,
    organization_id: p.organizationId,
    branch_id: p.branchId,
    email: p.email,
    full_name: p.fullName,
    roles: [...p.roles].sort(),
    permissions: [...p.permissions].sort(),
    employee_id: p.employeeId,
  });
});

authRouter.get("/sessions", authenticate(), async (req, res, next) => {
  try {
    const sessions = await listUserSessions(req.principal!.userId);
    res.json({ items: sessions });
  } catch (err) {
    next(err);
  }
});

authRouter.post(
  "/change-password",
  authenticate(),
  validateBody(changePasswordSchema),
  async (req, res, next) => {
    try {
      const p = req.principal!;
      await changeUserPassword({
        userId: p.userId,
        organizationId: p.organizationId,
        currentPassword: req.body.current_password,
        newPassword: req.body.new_password,
        ipAddress: req.ip,
        userAgent:
          typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
        requestId: req.requestId,
      });
      clearAuthCookies(res);
      res.json({ status: "password_changed", reauthenticate: true });
    } catch (err) {
      next(err);
    }
  },
);

authRouter.post(
  "/password-reset/request",
  authLimiter,
  validateBody(passwordResetRequestSchema),
  async (req, res, next) => {
    try {
      const issued = await createPasswordResetToken({
        email: req.body.email,
        organizationSlug: req.body.organization_slug,
        ipAddress: req.ip,
        requestId: req.requestId,
      });
      res.json({
        status: "if_account_exists_reset_issued",
        ...(issued.issued && !env.isProduction
          ? { reset_token: issued.resetToken, expires_at: issued.expiresAt }
          : {}),
      });
    } catch (err) {
      next(err);
    }
  },
);

authRouter.post(
  "/password-reset/confirm",
  authLimiter,
  validateBody(passwordResetConfirmSchema),
  async (req, res, next) => {
    try {
      await confirmPasswordReset({
        token: req.body.token,
        newPassword: req.body.new_password,
        ipAddress: req.ip,
        requestId: req.requestId,
      });
      clearAuthCookies(res);
      res.json({ status: "password_reset_complete" });
    } catch (err) {
      next(err);
    }
  },
);

authRouter.post("/2fa/setup", authenticate(), async (req, res, next) => {
  try {
    const p = req.principal!;
    const setup = await initiateTotpSetup(p.userId, p.email);
    res.json(setup);
  } catch (err) {
    next(err);
  }
});

authRouter.post(
  "/2fa/verify",
  authenticate(),
  validateBody(totpVerifySchema),
  async (req, res, next) => {
    try {
      await verifyAndEnableTotp(req.principal!.userId, req.body.code);
      res.json({ mfa_enabled: true });
    } catch (err) {
      next(err);
    }
  },
);

authRouter.post("/2fa/disable", authenticate(), async (req, res, next) => {
  try {
    await disableTotp(req.principal!.userId);
    res.json({ mfa_enabled: false });
  } catch (err) {
    next(err);
  }
});
