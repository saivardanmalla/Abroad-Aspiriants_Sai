import pino from "pino";
import { env } from "../config/env.js";

export const logger = pino({
  level: env.isTest ? "silent" : env.isProduction ? "info" : "debug",
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "req.headers['x-csrf-token']",
      "*.password",
      "*.password_hash",
      "*.token",
      "*.refreshToken",
      "*.refresh_token",
      "*.secret",
      "*.mfa_secret",
      "*.passport_number",
    ],
    censor: "[REDACTED]",
  },
});
