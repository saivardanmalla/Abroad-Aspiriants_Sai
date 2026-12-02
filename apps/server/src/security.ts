import crypto from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { config } from "./config.ts";

const jwtKey = new TextEncoder().encode(config.jwtSecret);

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export async function createAccessToken(payload: {
  userId: string;
  organizationId: string;
  roles: string[];
  permissions: string[];
  sessionId: string;
}): Promise<string> {
  return new SignJWT({
    org_id: payload.organizationId,
    roles: payload.roles,
    perms: payload.permissions,
    sid: payload.sessionId,
    type: "access",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.userId)
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime(`${config.accessTokenMinutes}m`)
    .sign(jwtKey);
}

export async function createRefreshToken(payload: {
  userId: string;
  organizationId: string;
  sessionId: string;
  tokenFamily: string;
}): Promise<{ token: string; expiresAt: Date }> {
  const expiresAt = new Date(Date.now() + config.refreshTokenDays * 86400 * 1000);
  const token = await new SignJWT({
    org_id: payload.organizationId,
    sid: payload.sessionId,
    fam: payload.tokenFamily,
    type: "refresh",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.userId)
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime(`${config.refreshTokenDays}d`)
    .sign(jwtKey);
  return { token, expiresAt };
}

export async function verifyJwt(token: string, expectedType: "access" | "refresh") {
  const { payload } = await jwtVerify(token, jwtKey);
  if (payload.type !== expectedType) {
    throw new Error(`Invalid token type: expected ${expectedType}`);
  }
  return payload;
}

export function generateCsrfToken(sessionId: string): string {
  const nonce = crypto.randomBytes(16).toString("hex");
  const sig = crypto
    .createHmac("sha256", config.csrfSecret)
    .update(`${sessionId}:${nonce}`)
    .digest("hex");
  return `${nonce}.${sig}`;
}

export function verifyCsrfToken(token: string, sessionId: string): boolean {
  const idx = token.indexOf(".");
  if (idx <= 0) return false;
  const nonce = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = crypto
    .createHmac("sha256", config.csrfSecret)
    .update(`${sessionId}:${nonce}`)
    .digest("hex");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
