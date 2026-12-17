import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createRateLimiter } from "../middleware/rate-limit.middleware.js";

describe("Rate limiting middleware", () => {
  it("returns 429 Too Many Requests when threshold is exceeded", async () => {
    const prev = process.env.ENABLE_RATE_LIMIT_IN_TEST;
    process.env.ENABLE_RATE_LIMIT_IN_TEST = "true";
    try {
      const miniApp = express();
      miniApp.use(
        "/limited",
        createRateLimiter({
          windowMs: 60_000,
          max: 3,
          message: "Rate limit exceeded",
          keyPrefix: `test-${Date.now()}`,
        }),
      );
      miniApp.post("/limited", (_req, res) => {
        res.json({ ok: true });
      });

      for (let i = 0; i < 3; i++) {
        const res = await request(miniApp).post("/limited");
        expect(res.status).toBe(200);
      }

      const blocked = await request(miniApp).post("/limited");
      expect(blocked.status).toBe(429);
      expect(blocked.body.code).toBe("RATE_LIMITED");
    } finally {
      if (prev === undefined) delete process.env.ENABLE_RATE_LIMIT_IN_TEST;
      else process.env.ENABLE_RATE_LIMIT_IN_TEST = prev;
    }
  });
});
