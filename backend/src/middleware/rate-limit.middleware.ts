import type { RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../config/env.js";

export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  message: string;
  keyPrefix?: string;
}): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    max: options.max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { detail: options.message, code: "RATE_LIMITED" },
    skip: () => env.isTest && process.env.ENABLE_RATE_LIMIT_IN_TEST !== "true",
    keyGenerator: (req) => {
      const ip = req.ip || "unknown";
      return options.keyPrefix ? `${options.keyPrefix}:${ip}` : ip;
    },
  });
}

export const apiLimiter: RequestHandler = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 3000,
  message: "Too many API requests, please try again later.",
  keyPrefix: "api",
});

export const authLimiter: RequestHandler = createRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  message: "Too many authentication attempts, please slow down.",
  keyPrefix: "auth",
});

export const portalLimiter: RequestHandler = createRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  message: "Too many portal requests, please try again later.",
  keyPrefix: "portal",
});
