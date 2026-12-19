import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { env } from "../config/env.js";

const jwtKey = new TextEncoder().encode(env.sessionSecret);
const BCRYPT_ROUNDS = env.isTest ? 4 : 10;

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash) return false;
  if (
    storedHash.startsWith("$2a$") ||
    storedHash.startsWith("$2b$") ||
    storedHash.startsWith("$2y$")
  ) {
    return bcrypt.compare(password, storedHash);
  }
  // Support legacy scrypt$salt$hex hashes during non-destructive migration
  const parts = storedHash.split("$");
  if (parts.length === 3 && parts[0] === "scrypt") {
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }
  return false;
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
    .setExpirationTime(`${env.ACCESS_TOKEN_MINUTES}m`)
    .sign(jwtKey);
}

export async function createRefreshToken(payload: {
  userId: string;
  organizationId: string;
  sessionId: string;
  tokenFamily: string;
}): Promise<{ token: string; expiresAt: Date }> {
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 86400 * 1000);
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
    .setExpirationTime(`${env.REFRESH_TOKEN_DAYS}d`)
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
    .createHmac("sha256", env.csrfSecret)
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
    .createHmac("sha256", env.csrfSecret)
    .update(`${sessionId}:${nonce}`)
    .digest("hex");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function createSignedDownloadToken(payload: {
  documentId: string;
  organizationId: string;
  userId: string;
  ttlSeconds?: number;
}): Promise<{ token: string; expiresAt: string }> {
  const ttl = payload.ttlSeconds ?? 120;
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
  const token = await new SignJWT({
    doc_id: payload.documentId,
    org_id: payload.organizationId,
    uid: payload.userId,
    type: "doc_download",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${ttl}s`)
    .sign(jwtKey);
  return { token, expiresAt };
}

export async function verifySignedDownloadToken(token: string): Promise<{
  documentId: string;
  organizationId: string;
  userId: string;
}> {
  const { payload } = await jwtVerify(token, jwtKey);
  if (payload.type !== "doc_download") {
    throw new Error("Invalid download token");
  }
  return {
    documentId: String(payload.doc_id),
    organizationId: String(payload.org_id),
    userId: String(payload.uid),
  };
}

// RFC 6238 TOTP (Base32 secret + 6-digit 30s window)
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateTotpSecret(bytes = 20): string {
  const buf = crypto.randomBytes(bytes);
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(input: string): Buffer {
  const cleaned = input.replace(/=+$/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpCode(secret: string, timestampMs = Date.now()): string {
  const counter = Math.floor(timestampMs / 30_000);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac("sha1", decodeBase32(secret)).update(counterBuf).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const code =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return String(code % 1_000_000).padStart(6, "0");
}

export function verifyTotpCode(secret: string, code: string, windowSteps = 1): boolean {
  const normalized = code.trim();
  if (!/^\d{6}$/.test(normalized)) return false;
  const now = Date.now();
  for (let w = -windowSteps; w <= windowSteps; w++) {
    const expected = generateTotpCode(secret, now + w * 30_000);
    if (
      expected.length === normalized.length &&
      crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(normalized))
    ) {
      return true;
    }
  }
  return false;
}

export function buildTotpUri(
  email: string,
  secret: string,
  issuer = "Abroad Aspirants CRM",
): string {
  const label = encodeURIComponent(`${issuer}:${email}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${iss}&algorithm=SHA1&digits=6&period=30`;
}
