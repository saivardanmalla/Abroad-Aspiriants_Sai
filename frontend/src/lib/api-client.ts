/**
 * Typed HTTP client for communicating with the consolidated Express 5 backend (`/api/v1`).
 * Supports cookie-based JWT auth with automatic CSRF header forwarding and
 * transparent 401 refresh-token rotation.
 */

const RAW_API_BASE_URL =
  (typeof import.meta !== "undefined" &&
    (import.meta as { env?: Record<string, string> }).env?.VITE_API_BASE_URL) ||
  "/api/v1";

function resolveApiBaseUrl(): string {
  if (
    typeof window !== "undefined" &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api\/v1$/i.test(RAW_API_BASE_URL)
  ) {
    // Route through the active browser origin's `/api/v1` proxy so HttpOnly & CSRF cookies
    // remain first-party whether accessed via localhost, 127.0.0.1, or a LAN dev IP.
    return "/api/v1";
  }
  return RAW_API_BASE_URL;
}

const API_BASE_URL = resolveApiBaseUrl();

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.split("; ").find((row) => row.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split("=", 2)[1] ?? "") : null;
}

export class ApiError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  retryOnUnauthorized = true,
): Promise<T> {
  const url = path.startsWith("http") ? path : `${API_BASE_URL}${path}`;
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  const method = (options.method ?? "GET").toUpperCase();
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    const csrf = readCookie("aa_csrf_token");
    if (csrf) headers.set("X-CSRF-Token", csrf);
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: "include",
  });

  if (res.status === 401 && retryOnUnauthorized && !path.includes("/auth/refresh")) {
    const refreshCsrf = readCookie("aa_csrf_token");
    const refreshRes = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: refreshCsrf ? { "X-CSRF-Token": refreshCsrf } : undefined,
    });
    if (refreshRes.ok) {
      return apiRequest<T>(path, options, false);
    }
  }

  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body?.detail) detail = body.detail;
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(res.status, detail);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
