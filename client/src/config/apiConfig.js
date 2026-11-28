/**
 * API Configuration for Role-Based Company Vault
 *
 * Resolves the backend API base URL:
 * - Development default: falls back to "/api" which routes through the local Vite dev proxy.
 * - Production: reads from VITE_API_BASE_URL (or VITE_API_URL fallback).
 * - Automatic normalization:
 *   - Strips leading and trailing whitespace.
 *   - Strips any trailing slashes ("/").
 *   - Automatically guarantees a single "/api" segment suffix.
 *   - Prevents duplicate "/api/api" segments when the user provides a URL that already ends with "/api".
 */

export function resolveApiBaseUrl(rawInput) {
  if (!rawInput || typeof rawInput !== "string") {
    return "/api";
  }

  const trimmed = rawInput.trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === "/api") {
    return "/api";
  }

  if (trimmed.endsWith("/api")) {
    return trimmed;
  }

  return `${trimmed}/api`;
}

const envBaseUrl =
  typeof import.meta !== "undefined" && import.meta.env
    ? (import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL || "")
    : "";

export const API_BASE_URL = resolveApiBaseUrl(envBaseUrl);

export default API_BASE_URL;
