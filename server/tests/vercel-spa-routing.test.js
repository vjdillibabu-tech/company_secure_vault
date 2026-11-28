/**
 * ────────────────────────────────────────────────────────────────
 * Test Suite: Vercel SPA Routing Configuration
 * ────────────────────────────────────────────────────────────────
 * Verifies:
 * 1. client/vercel.json exists and is valid JSON.
 * 2. Rewrites configuration routes frontend routes to /index.html.
 * 3. Rewrites pattern correctly matches all React Router paths:
 *    - /login, /register, /profile, /password-generator
 *    - /dashboard, /dashboard/admin, /dashboard/manager, /dashboard/employee
 *    - /admin/credentials, /admin/teams, /admin/audit-log
 *    - /forgot-password, /reset-password, /verification-success
 * 4. Rewrites pattern excludes API endpoints:
 *    - /api, /api/, /api/health, /api/auth/login, /api/credentials, etc.
 * 5. Production build output (dist/index.html) exists.
 * ────────────────────────────────────────────────────────────────
 */

const fs = require("fs");
const path = require("path");

function runTests() {
  console.log("Starting Vercel SPA Routing Tests...\n");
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

  // 1. Check file existence and JSON validity
  const vercelJsonPath = path.resolve(__dirname, "../../client/vercel.json");
  assert(fs.existsSync(vercelJsonPath), "client/vercel.json exists");

  let vercelConfig = null;
  try {
    const rawContent = fs.readFileSync(vercelJsonPath, "utf8");
    vercelConfig = JSON.parse(rawContent);
    assert(true, "client/vercel.json is valid JSON");
  } catch (err) {
    assert(false, `client/vercel.json JSON parse error: ${err.message}`);
    process.exit(1);
  }

  // 2. Validate rewrites structure
  assert(Array.isArray(vercelConfig.rewrites), "vercel.json has 'rewrites' array");
  assert(vercelConfig.rewrites.length > 0, "rewrites array is non-empty");

  const spaRule = vercelConfig.rewrites.find(
    (rule) => rule.destination === "/index.html"
  );
  assert(Boolean(spaRule), "Rewrite rule targeting /index.html exists");

  const sourcePattern = spaRule.source;
  console.log(`\nEvaluating SPA Rewrite Source Pattern: ${sourcePattern}\n`);

  // Create RegExp representing Vercel's anchor-wrapped path matching
  const regex = new RegExp(`^${sourcePattern}$`);

  // 3. Frontend routes that MUST match (rewritten to /index.html)
  const frontendRoutes = [
    "/",
    "/login",
    "/register",
    "/forgot-password",
    "/reset-password",
    "/verification-success",
    "/dashboard",
    "/dashboard/super-admin",
    "/dashboard/admin",
    "/admin/credentials",
    "/dashboard/manager",
    "/dashboard/developer",
    "/dashboard/employee",
    "/profile",
    "/password-generator",
    "/admin/teams",
    "/admin/audit-log",
    "/arbitrary-client-subpage",
    "/nested/deep/view/item-42",
  ];

  for (const route of frontendRoutes) {
    assert(
      regex.test(route),
      `Frontend route '${route}' matches rewrite pattern -> rewritten to /index.html`
    );
  }

  // 4. API routes that MUST NOT match (must NOT be rewritten to /index.html)
  const apiRoutes = [
    "/api",
    "/api/",
    "/api/health",
    "/api/auth/login",
    "/api/auth/me",
    "/api/auth/refresh-token",
    "/api/credentials",
    "/api/credentials/12345/shares",
    "/api/departments",
    "/api/teams",
    "/api/audit-logs",
    "/api/dashboard/stats",
  ];

  for (const apiRoute of apiRoutes) {
    assert(
      !regex.test(apiRoute),
      `API route '${apiRoute}' bypassed by rewrite pattern -> NOT rewritten to /index.html`
    );
  }

  // 5. Verify build output
  const indexPath = path.resolve(__dirname, "../../client/dist/index.html");
  assert(fs.existsSync(indexPath), "Production build output client/dist/index.html exists");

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
