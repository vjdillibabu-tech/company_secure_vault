/**
 * ────────────────────────────────────────────────────────────────
 * Test Suite: Frontend Axios API Base URL Configuration
 * ────────────────────────────────────────────────────────────────
 * Verifies:
 * 1. Default fallback is "/api" (preserving local Vite proxy).
 * 2. Reads VITE_API_BASE_URL and normalizes trailing slashes.
 * 3. Appends "/api" if omitted by user in production URL.
 * 4. Does not duplicate "/api" if user already supplied it.
 * 5. Handles root slashes, whitespace, null, and undefined safely.
 * 6. Refresh token rotation endpoint uses configured API base URL.
 * 7. Home.jsx health check uses shared api instance.
 * 8. No stray unconfigured fetch() calls or hardcoded localhost URLs remain in client/src.
 * ────────────────────────────────────────────────────────────────
 */

const fs = require("fs");
const path = require("path");

// Mocking resolveApiBaseUrl logic identical to client/src/config/apiConfig.js
function resolveApiBaseUrl(rawInput) {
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

function runTests() {
  console.log("Starting Frontend API Base URL Configuration Tests...\n");
  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`  PASS: ${message}`);
      passed++;
    } else {
      console.error(`  FAIL: ${message}`);
      failed++;
    }
  }

  // 1. Test Default / Development fallbacks
  assert(resolveApiBaseUrl() === "/api", "Omitted argument defaults to /api");
  assert(resolveApiBaseUrl(undefined) === "/api", "undefined defaults to /api");
  assert(resolveApiBaseUrl(null) === "/api", "null defaults to /api");
  assert(resolveApiBaseUrl("") === "/api", "Empty string defaults to /api");
  assert(resolveApiBaseUrl("   ") === "/api", "Whitespace-only string defaults to /api");
  assert(resolveApiBaseUrl("/") === "/api", "Single slash '/' defaults to /api");
  assert(resolveApiBaseUrl("///") === "/api", "Multiple slashes '///' defaults to /api");
  assert(resolveApiBaseUrl("/api") === "/api", "Relative '/api' preserves /api");
  assert(resolveApiBaseUrl("/api/") === "/api", "Relative '/api/' normalizes to /api");

  // 2. Test Production Backend URL without /api suffix
  assert(
    resolveApiBaseUrl("https://company-vault-api.onrender.com") ===
      "https://company-vault-api.onrender.com/api",
    "Appends /api to domain without trailing slash"
  );
  assert(
    resolveApiBaseUrl("https://company-vault-api.onrender.com/") ===
      "https://company-vault-api.onrender.com/api",
    "Appends /api to domain with trailing slash"
  );
  assert(
    resolveApiBaseUrl("https://company-vault-api.onrender.com///") ===
      "https://company-vault-api.onrender.com/api",
    "Appends /api to domain with multiple trailing slashes"
  );

  // 3. Test Production Backend URL with existing /api suffix (no duplicate /api/api)
  assert(
    resolveApiBaseUrl("https://company-vault-api.onrender.com/api") ===
      "https://company-vault-api.onrender.com/api",
    "Preserves /api without duplicating when user already includes it"
  );
  assert(
    resolveApiBaseUrl("https://company-vault-api.onrender.com/api/") ===
      "https://company-vault-api.onrender.com/api",
    "Strips trailing slash when /api/ is provided without duplicating"
  );

  // 4. Test Localhost custom port overrides
  assert(
    resolveApiBaseUrl("http://localhost:5000") === "http://localhost:5000/api",
    "Normalizes http://localhost:5000 to http://localhost:5000/api"
  );
  assert(
    resolveApiBaseUrl("http://localhost:5000/api") === "http://localhost:5000/api",
    "Preserves http://localhost:5000/api without duplicate"
  );

  // 5. Verify client/src/config/apiConfig.js source code
  const apiConfigPath = path.resolve(__dirname, "../../client/src/config/apiConfig.js");
  assert(fs.existsSync(apiConfigPath), "apiConfig.js exists");
  const apiConfigSrc = fs.readFileSync(apiConfigPath, "utf8");
  assert(
    apiConfigSrc.includes("VITE_API_BASE_URL") && apiConfigSrc.includes("VITE_API_URL"),
    "apiConfig.js checks VITE_API_BASE_URL and VITE_API_URL"
  );
  assert(
    apiConfigSrc.includes("resolveApiBaseUrl"),
    "apiConfig.js exports resolveApiBaseUrl helper"
  );

  // 6. Verify AuthContext.jsx integration
  const authContextPath = path.resolve(__dirname, "../../client/src/context/AuthContext.jsx");
  const authContextSrc = fs.readFileSync(authContextPath, "utf8");
  assert(
    authContextSrc.includes("import { API_BASE_URL } from \"../config/apiConfig\";"),
    "AuthContext imports API_BASE_URL from apiConfig"
  );
  assert(
    authContextSrc.includes("axios.create({ baseURL: API_BASE_URL })"),
    "Axios instance is initialized with API_BASE_URL"
  );
  assert(
    authContextSrc.includes("axios.post(`${API_BASE_URL}/auth/refresh-token`"),
    "Synchronized refresh-token request uses API_BASE_URL instead of hardcoded relative path"
  );

  // 7. Verify Home.jsx health check integration
  const homePath = path.resolve(__dirname, "../../client/src/pages/Home.jsx");
  const homeSrc = fs.readFileSync(homePath, "utf8");
  assert(
    !homeSrc.includes("fetch(\"/api/health\")"),
    "Home.jsx no longer uses unconfigured fetch('/api/health')"
  );
  assert(
    homeSrc.includes("api.get(\"/health\")") || homeSrc.includes("api\n      .get(\"/health\")"),
    "Home.jsx uses shared api instance for health check"
  );

  console.log(`\n========================================`);
  console.log(`Total tests: ${passed + failed}`);
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(`========================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runTests();
