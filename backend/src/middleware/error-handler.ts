import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({
    detail: "Endpoint not found",
    code: "NOT_FOUND",
  });
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      detail: err.message,
      code: err.code,
      ...(err.details && !env.isProduction ? { details: err.details } : {}),
      request_id: req.requestId,
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(422).json({
      detail: "Validation failed",
      code: "VALIDATION_ERROR",
      errors: err.flatten(),
      request_id: req.requestId,
    });
    return;
  }

  // Express payload too large
  const errObj = err as { type?: string; status?: number; code?: string; message?: string };
  if (errObj?.type === "entity.too.large" || errObj?.status === 413) {
    res.status(413).json({
      detail: "Request payload too large",
      code: "PAYLOAD_TOO_LARGE",
      request_id: req.requestId,
    });
    return;
  }

  // PostgreSQL constraint mappings without leaking SQL
  if (errObj?.code === "23505") {
    res.status(409).json({
      detail: "Resource already exists",
      code: "CONFLICT",
      request_id: req.requestId,
    });
    return;
  }
  if (errObj?.code === "22P02") {
    res.status(400).json({
      detail: "Malformed identifier format",
      code: "BAD_REQUEST",
      request_id: req.requestId,
    });
    return;
  }
  if (errObj?.code === "23503") {
    res.status(400).json({
      detail: "Referenced record does not exist",
      code: "INVALID_REFERENCE",
      request_id: req.requestId,
    });
    return;
  }

  logger.error(
    {
      err,
      requestId: req.requestId,
      method: req.method,
      path: req.originalUrl,
    },
    "Unhandled server error",
  );

  res.status(500).json({
    detail: env.isProduction ? "Internal server error" : errObj?.message || "Internal server error",
    code: "INTERNAL_ERROR",
    request_id: req.requestId,
  });
}
