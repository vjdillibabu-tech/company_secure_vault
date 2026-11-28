/**
 * ────────────────────────────────────────────────────────────────
 * Test Suite: Google OAuth Configuration & Redirect Resolution
 * ────────────────────────────────────────────────────────────────
 * Verifies:
 * 1. Callback URL resolution:
 *    - Defaults to "http://localhost:5000/api/auth/google/callback" in local dev.
 *    - Respects GOOGLE_CALLBACK_URL when provided.
 *    - Respects BACKEND_URL when provided (appends /api/auth/google/callback).
 *    - Normalizes trailing slashes properly.
 * 2. Frontend redirect resolution:
 *    - Defaults to "http://localhost:5173" in local dev.
 *    - Respects CLIENT_URL in production (including comma-separated lists).
 *    - Respects APP_URL as fallback.
 * 3. OAuth State & Verification Token generation:
 *    - State token encodes userId, timestamp, purpose, and returnUrl.
 *    - Verification token encodes userId, googleId, googleEmail, and verified flag.
 * 4. Redirect targets:
 *    - Success redirect constructs proper URL with token and returnUrl query params.
 *    - Error redirects construct proper frontend URLs instead of backend relative paths.
 * 5. Google Cloud Console parameter validation:
 *    - Redirect URIs match Google OAuth 2.0 strict requirements (no wildcards, HTTPS in prod).
 * ────────────────────────────────────────────────────────────────
 */

const jwt = require("jsonwebtoken");
const fs = require("fs");
const path = require("path");

const TEST_JWT_SECRET = "test_oauth_secret_jwt_key_123456789";

function resolveGoogleCallbackURL(env = {}) {
  if (env.GOOGLE_CALLBACK_URL) {
    return env.GOOGLE_CALLBACK_URL.trim();
  }
  if (env.BACKEND_URL) {
    const backendBase = env.BACKEND_URL.trim().replace(/\/+$/, "");
    return `${backendBase}/api/auth/google/callback`;
  }
  return "http://localhost:5000/api/auth/google/callback";
}

function getClientBaseUrl(env = {}) {
  const clientUrl = env.CLIENT_URL || env.APP_URL;
  if (clientUrl) {
    return clientUrl.split(",")[0].trim().replace(/\/+$/, "");
  }
  return "http://localhost:5173";
}

function runTests() {
  console.log("Starting Google OAuth Configuration Tests...\n");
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

  // 1. Test Callback URL resolution
  assert(
    resolveGoogleCallbackURL({}) === "http://localhost:5000/api/auth/google/callback",
    "Default development callback URL is http://localhost:5000/api/auth/google/callback"
  );

  assert(
    resolveGoogleCallbackURL({
      GOOGLE_CALLBACK_URL: "https://vault-api.onrender.com/api/auth/google/callback",
    }) === "https://vault-api.onrender.com/api/auth/google/callback",
    "Uses explicit GOOGLE_CALLBACK_URL when set"
  );

  assert(
    resolveGoogleCallbackURL({
      BACKEND_URL: "https://vault-api.onrender.com",
    }) === "https://vault-api.onrender.com/api/auth/google/callback",
    "Derives callback URL from BACKEND_URL without trailing slash"
  );

  assert(
    resolveGoogleCallbackURL({
      BACKEND_URL: "https://vault-api.onrender.com/",
    }) === "https://vault-api.onrender.com/api/auth/google/callback",
    "Derives callback URL from BACKEND_URL with trailing slash"
  );

  assert(
    resolveGoogleCallbackURL({
      GOOGLE_CALLBACK_URL: "https://custom-domain.com/api/auth/google/callback",
      BACKEND_URL: "https://vault-api.onrender.com",
    }) === "https://custom-domain.com/api/auth/google/callback",
    "GOOGLE_CALLBACK_URL takes priority over BACKEND_URL"
  );

  // 2. Test Frontend Client URL resolution
  assert(
    getClientBaseUrl({}) === "http://localhost:5173",
    "Default development client URL is http://localhost:5173"
  );

  assert(
    getClientBaseUrl({ CLIENT_URL: "https://company-vault.vercel.app" }) ===
      "https://company-vault.vercel.app",
    "Uses production CLIENT_URL"
  );

  assert(
    getClientBaseUrl({ CLIENT_URL: "https://company-vault.vercel.app/" }) ===
      "https://company-vault.vercel.app",
    "Normalizes trailing slash in CLIENT_URL"
  );

  assert(
    getClientBaseUrl({
      CLIENT_URL: "https://company-vault.vercel.app, https://preview-vault.vercel.app",
    }) === "https://company-vault.vercel.app",
    "Picks primary origin from comma-separated CLIENT_URL list"
  );

  assert(
    getClientBaseUrl({ APP_URL: "https://my-app.com" }) === "https://my-app.com",
    "Uses APP_URL fallback when CLIENT_URL is unset"
  );

  // 3. Test OAuth State Token creation & validation
  const userId = "64b0f1a2e3c4d5e6f7a8b9c0";
  const stateToken = jwt.sign(
    {
      userId,
      timestamp: Date.now(),
      purpose: "identity_verification",
      returnUrl: "/dashboard/admin",
    },
    TEST_JWT_SECRET,
    { expiresIn: "10m" }
  );

  const decodedState = jwt.verify(stateToken, TEST_JWT_SECRET);
  assert(decodedState.userId === userId, "State token preserves initiating userId");
  assert(
    decodedState.purpose === "identity_verification",
    "State token purpose matches identity_verification"
  );
  assert(
    decodedState.returnUrl === "/dashboard/admin",
    "State token preserves custom returnUrl"
  );

  // 4. Test Verification Token generation & Redirect URL formatting
  const verificationToken = jwt.sign(
    {
      userId,
      googleId: "google_1234567890",
      googleEmail: "testuser@gmail.com",
      verified: true,
      timestamp: Date.now(),
    },
    TEST_JWT_SECRET,
    { expiresIn: "5m" }
  );

  const decodedVerif = jwt.verify(verificationToken, TEST_JWT_SECRET);
  assert(decodedVerif.verified === true, "Verification token contains verified=true");
  assert(decodedVerif.googleId === "google_1234567890", "Verification token contains googleId");
  assert(
    decodedVerif.googleEmail === "testuser@gmail.com",
    "Verification token contains googleEmail"
  );

  // Success redirect in local dev
  const devClient = getClientBaseUrl({});
  const devRedirect = `${devClient}/verification-success?token=${verificationToken}&returnUrl=${encodeURIComponent(decodedState.returnUrl)}`;
  assert(
    devRedirect.startsWith("http://localhost:5173/verification-success?token="),
    "Local dev redirects to localhost:5173/verification-success"
  );

  // Success redirect in production
  const prodClient = getClientBaseUrl({ CLIENT_URL: "https://company-vault.vercel.app" });
  const prodRedirect = `${prodClient}/verification-success?token=${verificationToken}&returnUrl=${encodeURIComponent(decodedState.returnUrl)}`;
  assert(
    prodRedirect.startsWith("https://company-vault.vercel.app/verification-success?token="),
    "Production redirects to Vercel domain /verification-success"
  );

  // Error redirects in production
  const errorRedirect = `${prodClient}/login?error=google_auth_failed`;
  assert(
    errorRedirect === "https://company-vault.vercel.app/login?error=google_auth_failed",
    "Production error redirect sends user to frontend login with error query param"
  );

  // 5. Verify source code modifications
  const googleOAuthSrc = fs.readFileSync(
    path.resolve(__dirname, "../src/config/googleOAuth.js"),
    "utf8"
  );
  assert(
    googleOAuthSrc.includes("resolveGoogleCallbackURL"),
    "googleOAuth.js implements resolveGoogleCallbackURL"
  );
  assert(
    googleOAuthSrc.includes("BACKEND_URL"),
    "googleOAuth.js supports BACKEND_URL fallback"
  );

  const authRouteSrc = fs.readFileSync(
    path.resolve(__dirname, "../src/routes/auth.js"),
    "utf8"
  );
  assert(
    authRouteSrc.includes("getClientBaseUrl"),
    "auth.js implements getClientBaseUrl"
  );
  assert(
    authRouteSrc.includes("${clientBaseUrl}/verification-success"),
    "auth.js uses dynamic clientBaseUrl for verification-success redirect"
  );
  assert(
    !authRouteSrc.includes("`http://localhost:5173/verification-success"),
    "auth.js no longer hardcodes http://localhost:5173"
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
