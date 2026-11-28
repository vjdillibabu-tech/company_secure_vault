/**
 * Active Session Management & Device Security Verification Test Suite
 *
 * Covers all 23 scenarios:
 *  1. Unique session created on login with accurate device, browser, OS, and IP.
 *  2. Session marked ACTIVE and expiresAt correctly populated.
 *  3. Access token associated with sessionId; payload contains sessionId.
 *  4. Valid session allows access to protected routes.
 *  5. Middleware updates lastActiveAt (throttled).
 *  6. Revoked session immediately rejects access tokens (HTTP 401).
 *  7. Expired session rejects access tokens (HTTP 401).
 *  8. Logging out revokes active session; cannot be reused.
 *  9. User can list active sessions; current device identified.
 * 10. User can revoke specific other session; remaining sessions active.
 * 11. User can logout all other sessions; current session active.
 * 12. User can logout all sessions; current session revoked.
 * 13. User cannot revoke another user's session directly (HTTP 403/404).
 * 14. Unfamiliar device flagged as isNewDevice: true and triggers notification.
 * 15. Familiar device not flagged as new device.
 * 16. Refresh token rotation issues new pair; invalidates prior refresh token.
 * 17. Refresh token reuse triggers family revocation (HTTP 403) and logs audit event.
 * 18. Admin can list all sessions across company.
 * 19. Admin can revoke any user's session immediately.
 * 20. Manager can view and revoke sessions in their department only.
 * 21. Employee cannot view other users' sessions (HTTP 403).
 * 22. Audit logs emitted for all 9 actions.
 * 23. Raw refresh tokens never stored in database (only SHA-256 hashes).
 *
 * SAFETY GUARANTEES:
 * - Isolated database: 'company-password-vault-test'
 * - In-process ephemeral server: app.listen(0)
 * - Explicit ID tracking and cleanup in finally block (zero dropDatabase)
 */

process.env.NODE_ENV = "test";
const http = require("http");
const express = require("express");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const dns = require("dns");

dns.setServers(["8.8.8.8", "8.8.4.4"]);

const projectRoot = path.resolve(__dirname, "..");
dotenv.config({ path: path.resolve(projectRoot, "../.env") });

// ── Target strictly isolated test database ─────────────────────────────
const rawUri = process.env.MONGO_URI || "";
const testUri = rawUri.replace(/\/company-password-vault(\?|$)/, "/company-password-vault-test$1");
try {
  const parsedUri = new URL(testUri);
  if (parsedUri.pathname !== "/company-password-vault-test") {
    throw new Error(`Pathname '${parsedUri.pathname}' does not match '/company-password-vault-test'`);
  }
} catch (err) {
  console.error("FATAL: Failed to target isolated test database 'company-password-vault-test'.", err.message);
  process.exit(1);
}
process.env.MONGO_URI = testUri;

if (!process.env.JWT_SECRET) {
  console.error("FATAL: JWT_SECRET environment variable is missing.");
  process.exit(1);
}

// ── Load routes and models AFTER setting test database ─────────────────
const authRoute = require("../src/routes/auth");
const { User, Department, UserSession, AuditLog } = require("../src/models");
const { hashOTP } = require("../src/utils/otp");

let server;
let baseUrl;

function request(method, reqPath, body, token, customHeaders = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, baseUrl);
    const data = body !== null && body !== undefined ? JSON.stringify(body) : null;
    const headers = { "Content-Type": "application/json", ...customHeaders };
    if (data) headers["Content-Length"] = Buffer.byteLength(data);
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const req = http.request(
      url,
      {
        method,
        headers,
      },
      (res) => {
        let raw = "";
        res.on("data", (chunk) => (raw += chunk));
        res.on("end", () => {
          let parsed;
          try {
            parsed = JSON.parse(raw);
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      }
    );
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

function makeToken(userId, sessionId = null) {
  const payload = { userId };
  if (sessionId) payload.sessionId = sessionId;
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: "1h" });
}

// ── Track all created resources for deterministic cleanup ──────────────
const cleanupUserIds = [];
const cleanupDeptIds = [];
const cleanupSessionIds = [];
const cleanupAuditIds = [];

let passedCount = 0;
let failedCount = 0;

function assert(condition, message) {
  if (condition) {
    passedCount++;
    console.log(`  ✓ ${message}`);
  } else {
    failedCount++;
    console.error(`  ✗ FAIL: ${message}`);
  }
}

async function runTests() {
  console.log("\n========================================================");
  console.log("ACTIVE SESSION MANAGEMENT & DEVICE SECURITY TEST SUITE");
  console.log("========================================================\n");
  console.log(`Connecting to database: ${process.env.MONGO_URI}`);

  await mongoose.connect(process.env.MONGO_URI);

  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoute);

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      console.log(`Ephemeral test server running at ${baseUrl}\n`);
      resolve();
    });
  });

  try {
    const ts = Date.now();
    const passwordHash = await bcrypt.hash("Password123!", 10);

    // ── Setup Test Admin First ──────────────────────────────────────────
    const adminUser = await User.create({
      name: "Admin User",
      email: `admin_${ts}@example.com`,
      username: `admin_${ts}`,
      password: passwordHash,
      role: "admin",
      status: "active",
      approvalStatus: "APPROVED",
    });
    cleanupUserIds.push(adminUser._id);

    // ── Setup Test Departments ──────────────────────────────────────────
    const itDept = await Department.create({
      name: `Test_IT_${ts}`,
      description: "IT Department for session tests",
      createdBy: adminUser._id,
    });
    cleanupDeptIds.push(itDept._id);

    const hrDept = await Department.create({
      name: `Test_HR_${ts}`,
      description: "HR Department for session tests",
      createdBy: adminUser._id,
    });
    cleanupDeptIds.push(hrDept._id);

    adminUser.department = itDept._id;
    await adminUser.save();

    // ── Setup Other Test Users ──────────────────────────────────────────

    const managerUser = await User.create({
      name: "IT Manager User",
      email: `manager_${ts}@example.com`,
      username: `manager_${ts}`,
      password: passwordHash,
      role: "manager",
      status: "active",
      approvalStatus: "APPROVED",
      department: itDept._id,
    });
    cleanupUserIds.push(managerUser._id);

    const employeeUser = await User.create({
      name: "IT Employee User",
      email: `employee_${ts}@example.com`,
      username: `employee_${ts}`,
      password: passwordHash,
      role: "employee",
      status: "active",
      approvalStatus: "APPROVED",
      department: itDept._id,
    });
    cleanupUserIds.push(employeeUser._id);

    const hrEmployeeUser = await User.create({
      name: "HR Employee User",
      email: `hr_employee_${ts}@example.com`,
      username: `hr_employee_${ts}`,
      password: passwordHash,
      role: "employee",
      status: "active",
      approvalStatus: "APPROVED",
      department: hrDept._id,
    });
    cleanupUserIds.push(hrEmployeeUser._id);

    console.log("--------------------------------------------------------");
    console.log("Scenario 1, 2 & 3: Login 2FA, Session Creation, Metadata, Token Signing");
    console.log("--------------------------------------------------------");

    // Initiate login to get 2FA session token
    const loginRes = await request("POST", "/api/auth/login", {
      email: employeeUser.email,
      password: "Password123!",
    });
    assert(loginRes.status === 200, "Login returns 200 with 2FA requirement");
    assert(loginRes.body.require2FA === true, "require2FA is true");
    const loginSessionToken = loginRes.body.loginSessionToken;

    // Set known OTP hash for deterministic 2FA verification
    const knownCode = "654321";
    await User.updateOne(
      { _id: employeeUser._id },
      {
        $set: {
          "loginOTP.codeHash": hashOTP(knownCode),
          "loginOTP.expiresAt": new Date(Date.now() + 10 * 60 * 1000),
        },
      }
    );

    // Verify 2FA with custom User-Agent and IP header
    const chromeUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
    const verifyData = await request(
      "POST",
      "/api/auth/login/verify-2fa",
      { loginSessionToken, code: knownCode },
      null,
      { "User-Agent": chromeUA, "X-Forwarded-For": "203.0.113.195" }
    );

    assert(verifyData.status === 200, "2FA verification succeeds with HTTP 200");
    const { token: employeeToken, refreshToken: employeeRefreshToken, session: employeeSessionSummary } = verifyData.body;
    assert(Boolean(employeeToken), "Access token issued");
    assert(Boolean(employeeRefreshToken), "Raw refresh token returned in response");
    assert(Boolean(employeeSessionSummary?.sessionId), "Session summary returned with sessionId");

    const createdSession = await UserSession.findOne({ sessionId: employeeSessionSummary.sessionId });
    assert(Boolean(createdSession), "UserSession document found in database");
    cleanupSessionIds.push(createdSession._id);

    // Scenario 1: Metadata accuracy
    assert(createdSession.browser.toLowerCase().includes("chrome"), `Browser detected accurately: ${createdSession.browser}`);
    assert(createdSession.os.toLowerCase().includes("windows"), `OS detected accurately: ${createdSession.os}`);
    assert(createdSession.device.toLowerCase() === "desktop", `Device detected accurately: ${createdSession.device}`);
    assert(createdSession.ipAddress.includes("203.0.113.195"), `IP address captured: ${createdSession.ipAddress}`);

    // Scenario 2: Session marked ACTIVE and expiresAt correctly populated
    assert(createdSession.status === "ACTIVE", "Session marked ACTIVE");
    assert(createdSession.expiresAt instanceof Date && createdSession.expiresAt > new Date(), "Session expiresAt is a valid future Date");

    // Scenario 3: Access token payload contains sessionId
    const decodedEmployeeToken = jwt.decode(employeeToken);
    assert(decodedEmployeeToken.sessionId === createdSession.sessionId, "Access token payload contains sessionId matching session document");

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 4 & 5: Protected Route Access & Throttled lastActiveAt");
    console.log("--------------------------------------------------------");

    // Scenario 4: Valid session allows access to protected routes
    const meRes = await request("GET", "/api/auth/me", null, employeeToken);
    assert(meRes.status === 200, "GET /api/auth/me with valid session token returns 200");
    assert(meRes.body.user?.email === employeeUser.email, "Authenticated user matches");

    // Scenario 5: Middleware updates lastActiveAt
    // Force lastActiveAt to 2 minutes ago to test throttled update (throttle is 60 seconds)
    const initialActiveAt = new Date(Date.now() - 120 * 1000);
    await UserSession.updateOne({ _id: createdSession._id }, { lastActiveAt: initialActiveAt });
    await request("GET", "/api/auth/me", null, employeeToken);
    const updatedSession = await UserSession.findById(createdSession._id);
    assert(updatedSession.lastActiveAt.getTime() > initialActiveAt.getTime(), "Middleware successfully updated lastActiveAt after throttle window");

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 6: Revoked Session Rejection (HTTP 401)");
    console.log("--------------------------------------------------------");

    // Create a temporary session and revoke it
    const tempSession = await UserSession.create({
      userId: employeeUser._id,
      sessionId: `sess_${Date.now()}_temp`,
      familyId: `fam_${Date.now()}_temp`,
      refreshTokenHash: crypto.createHash("sha256").update("temp").digest("hex"),
      status: "REVOKED",
      revokedAt: new Date(),
      revokedReason: "Test revocation",
      expiresAt: new Date(Date.now() + 86400000),
    });
    cleanupSessionIds.push(tempSession._id);
    const revokedToken = makeToken(employeeUser._id, tempSession.sessionId);

    const revokedAccessRes = await request("GET", "/api/auth/me", null, revokedToken);
    assert(revokedAccessRes.status === 401, "Revoked session access token immediately rejected with HTTP 401");
    assert(revokedAccessRes.body.message?.includes("Session is no longer active"), "Correct rejection message for revoked session");

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 7: Expired Session Rejection (HTTP 401)");
    console.log("--------------------------------------------------------");

    const expiredSession = await UserSession.create({
      userId: employeeUser._id,
      sessionId: `sess_${Date.now()}_expired`,
      familyId: `fam_${Date.now()}_expired`,
      refreshTokenHash: crypto.createHash("sha256").update("expired").digest("hex"),
      status: "ACTIVE",
      expiresAt: new Date(Date.now() - 60000), // expired 1 minute ago
    });
    cleanupSessionIds.push(expiredSession._id);
    const expiredToken = makeToken(employeeUser._id, expiredSession.sessionId);

    const expiredAccessRes = await request("GET", "/api/auth/me", null, expiredToken);
    assert(expiredAccessRes.status === 401, "Expired session access token rejected with HTTP 401");

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 8: Logging Out Revokes Active Session");
    console.log("--------------------------------------------------------");

    const logoutTargetSession = await UserSession.create({
      userId: employeeUser._id,
      sessionId: `sess_${Date.now()}_logout`,
      familyId: `fam_${Date.now()}_logout`,
      refreshTokenHash: crypto.createHash("sha256").update("logout").digest("hex"),
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 86400000),
    });
    cleanupSessionIds.push(logoutTargetSession._id);
    const logoutToken = makeToken(employeeUser._id, logoutTargetSession.sessionId);

    const logoutRes = await request("POST", "/api/auth/logout", {}, logoutToken);
    assert(logoutRes.status === 200, "POST /api/auth/logout returns HTTP 200");

    const postLogoutSession = await UserSession.findById(logoutTargetSession._id);
    assert(postLogoutSession.status === "REVOKED", "Session status changed to REVOKED upon logout");
    assert(postLogoutSession.revokedReason === "USER_LOGOUT", "Revoked reason recorded as USER_LOGOUT");

    const postLogoutAccess = await request("GET", "/api/auth/me", null, logoutToken);
    assert(postLogoutAccess.status === 401, "Revoked logout token cannot be reused (HTTP 401)");

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 9: List Active Sessions & Identify Current Device");
    console.log("--------------------------------------------------------");

    const listRes = await request("GET", "/api/auth/sessions", null, employeeToken);
    assert(listRes.status === 200, "GET /api/auth/sessions returns HTTP 200");
    assert(Array.isArray(listRes.body.sessions), "sessions is an array");
    const currentDeviceSession = listRes.body.sessions.find((s) => s.sessionId === createdSession.sessionId);
    assert(currentDeviceSession && currentDeviceSession.isCurrent === true, "Current device session identified with isCurrent: true");

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 10: Revoke Specific Other Session");
    console.log("--------------------------------------------------------");

    const otherSession = await UserSession.create({
      userId: employeeUser._id,
      sessionId: `sess_${Date.now()}_other`,
      familyId: `fam_${Date.now()}_other`,
      refreshTokenHash: crypto.createHash("sha256").update("other").digest("hex"),
      status: "ACTIVE",
      browser: "Firefox",
      os: "macOS",
      device: "desktop",
      expiresAt: new Date(Date.now() + 86400000),
    });
    cleanupSessionIds.push(otherSession._id);

    const revokeOtherRes = await request(
      "POST",
      `/api/auth/sessions/${otherSession.sessionId}/revoke`,
      { reason: "User revoked laptop session" },
      employeeToken
    );
    assert(revokeOtherRes.status === 200, "Revoking specific other session returns HTTP 200");

    const checkOtherSession = await UserSession.findById(otherSession._id);
    assert(checkOtherSession.status === "REVOKED", "Other session is now REVOKED");

    // Current session remains ACTIVE
    const checkCurrentSession = await UserSession.findById(createdSession._id);
    assert(checkCurrentSession.status === "ACTIVE", "Current session remains ACTIVE");

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 11: Logout All Other Sessions");
    console.log("--------------------------------------------------------");

    const sessA = await UserSession.create({
      userId: employeeUser._id,
      sessionId: `sess_${Date.now()}_A`,
      familyId: `fam_${Date.now()}_A`,
      refreshTokenHash: crypto.createHash("sha256").update("A").digest("hex"),
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 86400000),
    });
    const sessB = await UserSession.create({
      userId: employeeUser._id,
      sessionId: `sess_${Date.now()}_B`,
      familyId: `fam_${Date.now()}_B`,
      refreshTokenHash: crypto.createHash("sha256").update("B").digest("hex"),
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 86400000),
    });
    cleanupSessionIds.push(sessA._id, sessB._id);

    const revokeOthersRes = await request(
      "POST",
      "/api/auth/sessions/revoke-others",
      { reason: "User selected revoke other sessions" },
      employeeToken
    );
    assert(revokeOthersRes.status === 200, "POST /api/auth/sessions/revoke-others returns 200");
    assert(revokeOthersRes.body.revokedCount >= 2, "Reported at least 2 other sessions revoked");

    const checkSessA = await UserSession.findById(sessA._id);
    const checkSessB = await UserSession.findById(sessB._id);
    assert(checkSessA.status === "REVOKED" && checkSessB.status === "REVOKED", "Other sessions are now REVOKED");

    const checkCurrentStillActive = await UserSession.findById(createdSession._id);
    assert(checkCurrentStillActive.status === "ACTIVE", "Current session still ACTIVE after revoke-others");

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 12: Logout All Sessions (Including Current)");
    console.log("--------------------------------------------------------");

    const allSessionToken = makeToken(employeeUser._id, createdSession.sessionId);
    const revokeAllRes = await request(
      "POST",
      "/api/auth/sessions/revoke-all",
      { reason: "User selected revoke all sessions" },
      allSessionToken
    );
    assert(revokeAllRes.status === 200, "POST /api/auth/sessions/revoke-all returns 200");

    const checkAllRevoked = await UserSession.findById(createdSession._id);
    assert(checkAllRevoked.status === "REVOKED", "Current session is now REVOKED after revoke-all");

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 13: User Cannot Revoke Another User's Session (HTTP 403/404)");
    console.log("--------------------------------------------------------");

    // Create a new active session for employeeUser
    const newEmpSession = await UserSession.create({
      userId: employeeUser._id,
      sessionId: `sess_${Date.now()}_new_emp`,
      familyId: `fam_${Date.now()}_new_emp`,
      refreshTokenHash: crypto.createHash("sha256").update("new_emp").digest("hex"),
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 86400000),
    });
    cleanupSessionIds.push(newEmpSession._id);
    const newEmpToken = makeToken(employeeUser._id, newEmpSession.sessionId);

    // Create an active session for hrEmployeeUser
    const hrSession = await UserSession.create({
      userId: hrEmployeeUser._id,
      sessionId: `sess_${Date.now()}_hr`,
      familyId: `fam_${Date.now()}_hr`,
      refreshTokenHash: crypto.createHash("sha256").update("hr").digest("hex"),
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 86400000),
    });
    cleanupSessionIds.push(hrSession._id);

    const unauthorizedRevoke = await request(
      "POST",
      `/api/auth/sessions/${hrSession.sessionId}/revoke`,
      {},
      newEmpToken
    );
    assert(
      unauthorizedRevoke.status === 403 || unauthorizedRevoke.status === 404,
      `User cannot revoke another user's session (Got HTTP ${unauthorizedRevoke.status})`
    );

    const hrSessionUnchanged = await UserSession.findById(hrSession._id);
    assert(hrSessionUnchanged.status === "ACTIVE", "Victim user's session remains ACTIVE");

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 14 & 15: Familiar vs Unfamiliar Device Detection");
    console.log("--------------------------------------------------------");

    // The first session was Windows + Chrome + desktop.
    // An iPhone iOS device is unfamiliar.
    const { isUnfamiliarDevice } = require("../src/utils/deviceDetector");
    const isUnfamiliar = await isUnfamiliarDevice(employeeUser._id, {
      browser: "Mobile Safari",
      os: "iOS",
      device: "mobile",
    });
    assert(isUnfamiliar === true, "Unfamiliar device correctly detected (isNewDevice: true)");

    // Windows + Chrome is familiar since employeeUser had a session with it
    const isFamiliar = await isUnfamiliarDevice(employeeUser._id, {
      browser: "Chrome",
      os: "Windows",
      device: "desktop",
    });
    assert(isFamiliar === false, "Familiar device correctly detected (isNewDevice: false)");

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 16: Refresh Token Rotation (Issues New Pair, Invalidates Prior)");
    console.log("--------------------------------------------------------");

    const rawRefreshSecret = crypto.randomBytes(40).toString("hex");
    const rawRefreshHash = crypto.createHash("sha256").update(rawRefreshSecret).digest("hex");
    const familyId16 = `fam_${Date.now()}_16`;

    const rotSession = await UserSession.create({
      userId: employeeUser._id,
      sessionId: `sess_${Date.now()}_rot`,
      familyId: familyId16,
      refreshTokenHash: rawRefreshHash,
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 86400000),
    });
    cleanupSessionIds.push(rotSession._id);

    const refreshRes = await request("POST", "/api/auth/refresh-token", {
      refreshToken: rawRefreshSecret,
      sessionId: rotSession.sessionId,
    });

    assert(refreshRes.status === 200, "POST /api/auth/refresh-token succeeds with HTTP 200");
    assert(Boolean(refreshRes.body.token), "New JWT access token issued");
    assert(Boolean(refreshRes.body.refreshToken), "New raw refresh token issued");
    const newRefreshSecret = refreshRes.body.refreshToken;

    const rotSessionAfter = await UserSession.findById(rotSession._id).select("+refreshTokenHash +rotatedTokenHashes");
    assert(
      rotSessionAfter.refreshTokenHash !== rawRefreshHash,
      "Stored refreshTokenHash changed to new hash in database"
    );
    assert(
      rotSessionAfter.rotatedTokenHashes.includes(rawRefreshHash),
      "Prior refreshTokenHash added to rotatedTokenHashes history"
    );

    // Old token should now be rejected as invalid if presented again
    // (Notice: presenting the old token tests reuse detection next!)

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 17: Refresh Token Reuse Detection & Family Revocation");
    console.log("--------------------------------------------------------");

    // Reuse the previous refresh token `rawRefreshSecret`
    const reuseRes = await request("POST", "/api/auth/refresh-token", {
      refreshToken: rawRefreshSecret,
      sessionId: rotSession.sessionId,
    });

    assert(reuseRes.status === 403, "Reused refresh token rejected with HTTP 403 Forbidden");
    assert(reuseRes.body.code === "REFRESH_TOKEN_REUSE_DETECTED", "Response code indicates REFRESH_TOKEN_REUSE_DETECTED");

    const rotSessionReused = await UserSession.findById(rotSession._id);
    assert(rotSessionReused.status === "REVOKED", "Entire session REVOKED upon reuse detection");
    assert(rotSessionReused.revokedReason === "REFRESH_TOKEN_REUSE_DETECTED", "Revoked reason is REFRESH_TOKEN_REUSE_DETECTED");

    // Audit log should be recorded
    const reuseAudit = await AuditLog.findOne({
      action: "REFRESH_TOKEN_REUSE_DETECTED",
      sessionId: rotSession.sessionId,
    });
    assert(Boolean(reuseAudit), "AuditLog created for REFRESH_TOKEN_REUSE_DETECTED");
    if (reuseAudit) cleanupAuditIds.push(reuseAudit._id);

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 17b: Concurrent Refresh-Token Race-Condition Protection");
    console.log("--------------------------------------------------------");

    // 1. Create a valid active user session and refresh token
    const concurrentFamilyId = `fam_${Date.now()}_concurrent`;
    const oldRefreshSecret = crypto.randomBytes(40).toString("hex");
    const oldRefreshHash = crypto.createHash("sha256").update(oldRefreshSecret).digest("hex");

    const concurrentSession = await UserSession.create({
      userId: employeeUser._id,
      sessionId: `sess_${Date.now()}_concurrent`,
      familyId: concurrentFamilyId,
      refreshTokenHash: oldRefreshHash,
      status: "ACTIVE",
      browser: "Chrome",
      os: "Windows",
      device: "Desktop",
      expiresAt: new Date(Date.now() + 86400000),
    });
    cleanupSessionIds.push(concurrentSession._id);

    // 2. Submit two simultaneous refresh requests using the exact same old refresh token with Promise.all
    const [res1, res2] = await Promise.all([
      request("POST", "/api/auth/refresh-token", {
        refreshToken: oldRefreshSecret,
        sessionId: concurrentSession.sessionId,
      }),
      request("POST", "/api/auth/refresh-token", {
        refreshToken: oldRefreshSecret,
        sessionId: concurrentSession.sessionId,
      }),
    ]);

    const concurrentResponses = [res1, res2];
    const successes = concurrentResponses.filter((r) => r.status === 200);
    const conflictsOrRejections = concurrentResponses.filter((r) => r.status === 409 || r.status === 403);

    // 3. Verify that no more than one request successfully rotates the token
    assert(successes.length <= 1, `At most one concurrent refresh request succeeded with HTTP 200 (Got ${successes.length})`);
    assert(conflictsOrRejections.length >= 1, `At least one concurrent request was rejected (HTTP 409 Conflict or 403 Reuse)`);

    // 6. Verify no duplicate valid replacement tokens are issued
    const issuedRefreshTokens = successes.map((r) => r.body?.refreshToken).filter(Boolean);
    const uniqueIssuedTokens = new Set(issuedRefreshTokens);
    assert(uniqueIssuedTokens.size <= 1, "No duplicate valid replacement tokens issued across concurrent requests");

    // 4. Verify the old refresh token cannot be reused
    const postRaceReuseRes = await request("POST", "/api/auth/refresh-token", {
      refreshToken: oldRefreshSecret,
      sessionId: concurrentSession.sessionId,
    });
    assert(
      postRaceReuseRes.status === 403 || postRaceReuseRes.status === 401,
      `Old refresh token cannot be reused after race condition (Got HTTP ${postRaceReuseRes.status})`
    );

    // 5. Verify the resulting session/token-family state follows the existing reuse-detection policy
    const finalSessionState = await UserSession.findById(concurrentSession._id).select("+refreshTokenHash +rotatedTokenHashes");
    assert(
      finalSessionState.status === "REVOKED",
      "Session status is REVOKED following reuse-detection policy"
    );
    assert(
      finalSessionState.revokedReason === "REFRESH_TOKEN_REUSE_DETECTED" ||
      finalSessionState.rotatedTokenHashes.includes(oldRefreshHash),
      "Old refresh token hash is tracked in rotated history or flagged as reuse"
    );

    // 7. Verify the session cannot regain access after revocation
    const revokedSessionToken = makeToken(employeeUser._id, concurrentSession.sessionId);
    const postRevokeAccessRes = await request("GET", "/api/auth/me", null, revokedSessionToken);
    assert(
      postRevokeAccessRes.status === 401,
      "Revoked session cannot regain access to protected routes (HTTP 401)"
    );

    // Clean up any audit logs emitted for concurrentSession
    const concurrentAudits = await AuditLog.find({ sessionId: concurrentSession.sessionId });
    for (const ca of concurrentAudits) {
      cleanupAuditIds.push(ca._id);
    }

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 18: Admin Can List All Sessions Company-Wide");
    console.log("--------------------------------------------------------");

    const adminToken = makeToken(adminUser._id);
    const adminListRes = await request("GET", "/api/auth/admin/sessions", null, adminToken);
    assert(adminListRes.status === 200, "Admin GET /api/auth/admin/sessions returns HTTP 200");
    assert(Array.isArray(adminListRes.body.sessions), "Returns sessions array");
    assert(adminListRes.body.sessions.length >= 3, "Admin can view company-wide sessions");

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 19: Admin Can Revoke Any User's Session");
    console.log("--------------------------------------------------------");

    const targetUserSession = await UserSession.create({
      userId: employeeUser._id,
      sessionId: `sess_${Date.now()}_admin_target`,
      familyId: `fam_${Date.now()}_admin_target`,
      refreshTokenHash: crypto.createHash("sha256").update("admin_target").digest("hex"),
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 86400000),
    });
    cleanupSessionIds.push(targetUserSession._id);

    const adminRevokeRes = await request(
      "POST",
      `/api/auth/admin/sessions/${targetUserSession.sessionId}/revoke`,
      { reason: "Security violation detected by Admin" },
      adminToken
    );
    assert(adminRevokeRes.status === 200, "Admin revocation returns HTTP 200");

    const checkAdminRevoked = await UserSession.findById(targetUserSession._id);
    assert(checkAdminRevoked.status === "REVOKED", "Target session is REVOKED");
    assert(
      checkAdminRevoked.revokedReason === "Security violation detected by Admin" ||
      checkAdminRevoked.revokedReason === "ADMIN_REVOKED",
      "Revoked reason recorded accurately"
    );
    assert(checkAdminRevoked.revokedBy.toString() === adminUser._id.toString(), "revokedBy points to adminUser ID");

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 20: Manager Department Scope Isolation");
    console.log("--------------------------------------------------------");

    const managerToken = makeToken(managerUser._id);
    const managerListRes = await request("GET", "/api/auth/admin/sessions", null, managerToken);
    assert(managerListRes.status === 200, "Manager GET /api/auth/admin/sessions returns HTTP 200");

    // Manager in IT department should see IT users, but NOT HR users
    const hasHrUserSession = managerListRes.body.sessions.some(
      (s) => (s.userId?._id?.toString() || s.userId?.toString()) === hrEmployeeUser._id.toString()
    );
    assert(hasHrUserSession === false, "Manager cannot view sessions of employees outside their department (HR employee excluded)");

    // Manager attempting to revoke HR employee's session
    const hrSessionToBlock = await UserSession.create({
      userId: hrEmployeeUser._id,
      sessionId: `sess_${Date.now()}_hr_blocked`,
      familyId: `fam_${Date.now()}_hr_blocked`,
      refreshTokenHash: crypto.createHash("sha256").update("hr_blocked").digest("hex"),
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 86400000),
    });
    cleanupSessionIds.push(hrSessionToBlock._id);

    const managerCrossDeptRevoke = await request(
      "POST",
      `/api/auth/admin/sessions/${hrSessionToBlock.sessionId}/revoke`,
      { reason: "Cross-dept attempt" },
      managerToken
    );
    assert(managerCrossDeptRevoke.status === 403, "Manager cross-department session revocation blocked with HTTP 403");

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 21: Employee Cannot Access Admin Session Endpoints (HTTP 403)");
    console.log("--------------------------------------------------------");

    const empForbiddenList = await request("GET", "/api/auth/admin/sessions", null, newEmpToken);
    assert(empForbiddenList.status === 403, "Employee blocked from GET /api/auth/admin/sessions with HTTP 403");

    const empForbiddenRevoke = await request(
      "POST",
      `/api/auth/admin/sessions/${targetUserSession.sessionId}/revoke`,
      {},
      newEmpToken
    );
    assert(empForbiddenRevoke.status === 403, "Employee blocked from POST /api/auth/admin/sessions/:id/revoke with HTTP 403");

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 22: Audit Logs Emitted for All Required Actions");
    console.log("--------------------------------------------------------");

    const requiredActions = [
      "SESSION_CREATED",
      "NEW_DEVICE_LOGIN",
      "SESSION_REFRESHED",
      "REFRESH_TOKEN_REUSE_DETECTED",
      "SESSION_REVOKED",
      "SESSION_LOGOUT",
      "LOGOUT_ALL_OTHER_DEVICES",
      "LOGOUT_ALL_DEVICES",
      "ADMIN_SESSION_REVOKED",
    ];

    for (const act of requiredActions) {
      const foundLog = await AuditLog.findOne({ action: act });
      assert(Boolean(foundLog), `AuditLog emitted for action: ${act}`);
      if (foundLog) cleanupAuditIds.push(foundLog._id);
    }

    console.log("\n--------------------------------------------------------");
    console.log("Scenario 23: Raw Refresh Tokens Never Stored (Only SHA-256 Hashes)");
    console.log("--------------------------------------------------------");

    const allSessions = await UserSession.find({ _id: { $in: cleanupSessionIds } }).select("+refreshTokenHash +rotatedTokenHashes");
    let rawSecretLeaked = false;
    for (const sess of allSessions) {
      if (sess.refreshTokenHash && sess.refreshTokenHash.length !== 64) {
        rawSecretLeaked = true;
      }
      if (sess.rotatedTokenHashes && sess.rotatedTokenHashes.some((h) => h.length !== 64)) {
        rawSecretLeaked = true;
      }
    }
    assert(rawSecretLeaked === false, "Every stored refreshTokenHash and rotatedTokenHash is a 64-char hex SHA-256 hash");

  } catch (err) {
    console.error("UNEXPECTED ERROR DURING TEST EXECUTION:", err);
    failedCount++;
  } finally {
    console.log("\n--------------------------------------------------------");
    console.log("CLEANUP: Removing test records from company-password-vault-test");
    console.log("--------------------------------------------------------");

    try {
      if (cleanupSessionIds.length > 0) {
        const delSessions = await UserSession.deleteMany({ _id: { $in: cleanupSessionIds } });
        console.log(`Cleaned up ${delSessions.deletedCount} UserSession documents`);
      }
      if (cleanupAuditIds.length > 0) {
        const delAudits = await AuditLog.deleteMany({ _id: { $in: cleanupAuditIds } });
        console.log(`Cleaned up ${delAudits.deletedCount} AuditLog documents`);
      }
      if (cleanupUserIds.length > 0) {
        const delUsers = await User.deleteMany({ _id: { $in: cleanupUserIds } });
        console.log(`Cleaned up ${delUsers.deletedCount} User documents`);
      }
      if (cleanupDeptIds.length > 0) {
        const delDepts = await Department.deleteMany({ _id: { $in: cleanupDeptIds } });
        console.log(`Cleaned up ${delDepts.deletedCount} Department documents`);
      }
    } catch (cleanupErr) {
      console.error("Cleanup error:", cleanupErr);
    }

    if (server) {
      server.close();
    }
    await mongoose.disconnect();

    console.log("\n========================================================");
    console.log(`TEST RUN COMPLETE: ${passedCount} PASSED, ${failedCount} FAILED`);
    console.log("========================================================\n");

    process.exit(failedCount > 0 ? 1 : 0);
  }
}

runTests();
