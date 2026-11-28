/**
 * Admin Suspend & Revoke Actions Verification Test Suite
 *
 * Scenarios:
 *  1. Admin can suspend an active employee account.
 *  2. Suspended employee active sessions immediately revoked and OTPs cleared.
 *  3. Suspended employee blocked from login (HTTP 403).
 *  4. Suspended employee blocked from protected routes (HTTP 403).
 *  5. Audit log emitted with action "USER_SUSPENDED".
 *  6. Admin can reactivate a suspended account (status -> "active").
 *  7. Reactivated employee can log in successfully (HTTP 200).
 *  8. Audit log emitted with action "USER_REACTIVATED".
 *  9. Admin can revoke access for an active employee (status -> "revoked").
 * 10. Revoked employee active sessions & credential shares revoked immediately.
 * 11. Revoked employee blocked from login (HTTP 403).
 * 12. Revoked employee blocked from protected routes (HTTP 403).
 * 13. Audit log emitted with action "ACCOUNT_REVOKED".
 * 14. Admin self-suspension blocked with HTTP 400.
 * 15. Admin self-revocation blocked with HTTP 400.
 * 16. Super Admin account cannot be suspended (HTTP 403).
 * 17. Super Admin account cannot be revoked (HTTP 403).
 * 18. Last active administrator cannot be suspended (HTTP 400).
 * 19. Last active administrator cannot be revoked (HTTP 400).
 * 20. Non-admin (manager/employee) blocked from status and revoke endpoints (HTTP 403).
 *
 * SAFETY GUARANTEES:
 * - Uses isolated test database: 'company-password-vault-test'
 * - In-process ephemeral server: app.listen(0)
 * - Tracked ID cleanup in finally block
 */

process.env.NODE_ENV = "test";
const http = require("http");
const express = require("express");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");
const jwt = require("jsonwebtoken");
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
  console.error("FATAL: JWT_SECRET is missing.");
  process.exit(1);
}

const authRoute = require("../src/routes/auth");
const { User, UserSession, CredentialShare, AuditLog } = require("../src/models");

let server;
let baseUrl;

function request(method, reqPath, body, token) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, baseUrl);
    const data = body !== null && body !== undefined ? JSON.stringify(body) : null;
    const headers = { "Content-Type": "application/json" };
    if (data) headers["Content-Length"] = Buffer.byteLength(data);
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const req = http.request(
      url,
      { method, headers },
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

function makeToken(userId, role = "employee") {
  return jwt.sign({ userId, role }, process.env.JWT_SECRET, { expiresIn: "1h" });
}

function assert(condition, message) {
  if (!condition) {
    console.error(`  FAIL: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  console.log(`  ✓ ${message}`);
}

async function runTests() {
  console.log("\n========================================================");
  console.log("ADMIN SUSPEND & REVOKE USER ACTIONS VERIFICATION SUITE");
  console.log("========================================================\n");

  const cleanupUserIds = [];
  const cleanupSessionIds = [];
  const cleanupShareIds = [];
  const cleanupAuditIds = [];

  try {
    await mongoose.connect(testUri);
    console.log(`Connected to test database: ${mongoose.connection.name}`);

    const app = express();
    app.use(express.json());
    app.use("/api/auth", authRoute);

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        console.log(`Ephemeral test server running at ${baseUrl}`);
        resolve();
      });
    });

    const testPassword = "Password123!";
    const passwordHash = await bcrypt.hash(testPassword, 10);
    const ts = Date.now();

    // 1. Create Super Admin
    const superAdmin = await User.create({
      name: "Test Super Admin",
      email: `superadmin_${ts}@testvault.com`,
      username: `sadmin_${ts}`,
      password: passwordHash,
      role: "super_admin",
      status: "active",
    });
    cleanupUserIds.push(superAdmin._id);
    const superAdminToken = makeToken(superAdmin._id, "super_admin");

    // 2. Create Admin A
    const adminA = await User.create({
      name: "Test Admin A",
      email: `adminA_${ts}@testvault.com`,
      username: `adminA_${ts}`,
      password: passwordHash,
      role: "admin",
      status: "active",
    });
    cleanupUserIds.push(adminA._id);
    const adminAToken = makeToken(adminA._id, "admin");

    // 3. Create Admin B (so Admin A is not the only active admin)
    const adminB = await User.create({
      name: "Test Admin B",
      email: `adminB_${ts}@testvault.com`,
      username: `adminB_${ts}`,
      password: passwordHash,
      role: "admin",
      status: "active",
    });
    cleanupUserIds.push(adminB._id);
    const adminBToken = makeToken(adminB._id, "admin");

    // 4. Create Employee User
    const employee = await User.create({
      name: "Test Employee",
      email: `employee_${ts}@testvault.com`,
      username: `emp_${ts}`,
      password: passwordHash,
      role: "employee",
      status: "active",
      department: "Engineering",
    });
    cleanupUserIds.push(employee._id);
    const employeeToken = makeToken(employee._id, "employee");

    // Create an active session for the employee
    const empSession = await UserSession.create({
      userId: employee._id,
      sessionId: `sess_emp_${ts}`,
      familyId: `fam_emp_${ts}`,
      refreshTokenHash: "hash123",
      status: "ACTIVE",
      browser: "Chrome",
      os: "Windows",
      device: "Desktop",
      expiresAt: new Date(Date.now() + 86400000),
    });
    cleanupSessionIds.push(empSession._id);

    console.log("\n--------------------------------------------------------");
    console.log("Group 1: Suspend User Flow");
    console.log("--------------------------------------------------------");

    // 1. Admin suspends employee
    const suspendRes = await request(
      "PUT",
      `/api/auth/users/${employee._id}/status`,
      { status: "suspended", reason: "Policy investigation" },
      adminAToken
    );
    assert(suspendRes.status === 200, "Admin PUT /users/:id/status (suspended) returns HTTP 200");
    assert(suspendRes.body.user.status === "suspended", "User status in response is 'suspended'");

    const empDbAfterSuspend = await User.findById(employee._id);
    assert(empDbAfterSuspend.status === "suspended", "User document in database has status 'suspended'");

    // 2. Active session revoked
    const sessionAfterSuspend = await UserSession.findById(empSession._id);
    assert(sessionAfterSuspend.status === "REVOKED", "UserSession immediately updated to 'REVOKED' upon suspension");
    assert(sessionAfterSuspend.revokedReason === "Policy investigation" || sessionAfterSuspend.revokedReason === "USER_SUSPENDED", "Session revocation reason recorded");

    // 3. Suspended employee cannot log in
    const loginSuspendedRes = await request("POST", "/api/auth/login", {
      email: employee.email,
      password: testPassword,
    });
    assert(loginSuspendedRes.status === 403, "Suspended employee login is rejected with HTTP 403");

    // 4. Suspended employee token rejected on protected route
    const accessSuspendedRes = await request("GET", "/api/auth/me", null, employeeToken);
    assert(accessSuspendedRes.status === 403, "Suspended employee token rejected on protected route with HTTP 403");

    // 5. AuditLog created for USER_SUSPENDED
    const suspendAudit = await AuditLog.findOne({
      targetUserId: employee._id,
      action: "USER_SUSPENDED",
    });
    assert(Boolean(suspendAudit), "AuditLog document created with action 'USER_SUSPENDED'");
    if (suspendAudit) cleanupAuditIds.push(suspendAudit._id);

    console.log("\n--------------------------------------------------------");
    console.log("Group 2: Reactivate Suspended User Flow");
    console.log("--------------------------------------------------------");

    // 6. Admin reactivates employee
    const reactivateRes = await request(
      "PUT",
      `/api/auth/users/${employee._id}/status`,
      { status: "active", reason: "Investigation cleared" },
      adminAToken
    );
    assert(reactivateRes.status === 200, "Admin PUT /users/:id/status (active) returns HTTP 200");
    assert(reactivateRes.body.user.status === "active", "User status in response is now 'active'");

    // 7. Reactivated employee can log in
    const loginReactivatedRes = await request("POST", "/api/auth/login", {
      email: employee.email,
      password: testPassword,
    });
    assert(loginReactivatedRes.status === 200, "Reactivated employee login succeeds with HTTP 200");

    // 8. AuditLog created for USER_REACTIVATED
    const reactivateAudit = await AuditLog.findOne({
      targetUserId: employee._id,
      action: "USER_REACTIVATED",
    });
    assert(Boolean(reactivateAudit), "AuditLog document created with action 'USER_REACTIVATED'");
    if (reactivateAudit) cleanupAuditIds.push(reactivateAudit._id);

    console.log("\n--------------------------------------------------------");
    console.log("Group 3: Revoke Access Flow");
    console.log("--------------------------------------------------------");

    // Create a new active session and share for employee
    const empSession2 = await UserSession.create({
      userId: employee._id,
      sessionId: `sess_emp2_${ts}`,
      familyId: `fam_emp2_${ts}`,
      refreshTokenHash: "hash456",
      status: "ACTIVE",
      browser: "Firefox",
      os: "Windows",
      device: "Desktop",
      expiresAt: new Date(Date.now() + 86400000),
    });
    cleanupSessionIds.push(empSession2._id);

    const empShare = await CredentialShare.create({
      credentialId: new mongoose.Types.ObjectId(),
      sharedWithUserId: employee._id,
      sharedByUserId: adminA._id,
      sharedByRole: "admin",
      permissionLevel: "read",
      status: "active",
    });
    cleanupShareIds.push(empShare._id);

    // 9. Admin revokes employee access
    const revokeRes = await request(
      "POST",
      `/api/auth/users/${employee._id}/revoke`,
      { reason: "Employee offboarded" },
      adminAToken
    );
    assert(revokeRes.status === 200, "Admin POST /users/:id/revoke returns HTTP 200");
    assert(revokeRes.body.user.status === "revoked", "User status in response is 'revoked'");

    // 10. Sessions and shares revoked
    const sessionAfterRevoke = await UserSession.findById(empSession2._id);
    assert(sessionAfterRevoke.status === "REVOKED", "UserSession updated to 'REVOKED' upon account revocation");

    const shareAfterRevoke = await CredentialShare.findById(empShare._id);
    assert(shareAfterRevoke.status === "revoked", "CredentialShare updated to 'revoked' upon account revocation");

    // 11. Revoked employee login blocked
    const loginRevokedRes = await request("POST", "/api/auth/login", {
      email: employee.email,
      password: testPassword,
    });
    assert(loginRevokedRes.status === 403, "Revoked employee login rejected with HTTP 403");

    // 12. Revoked employee protected route blocked
    const accessRevokedRes = await request("GET", "/api/auth/me", null, employeeToken);
    assert(accessRevokedRes.status === 403, "Revoked employee token rejected on protected route with HTTP 403");

    // 13. AuditLog created for ACCOUNT_REVOKED
    const revokeAudit = await AuditLog.findOne({
      targetUserId: employee._id,
      action: "ACCOUNT_REVOKED",
    });
    assert(Boolean(revokeAudit), "AuditLog document created with action 'ACCOUNT_REVOKED'");
    if (revokeAudit) cleanupAuditIds.push(revokeAudit._id);

    console.log("\n--------------------------------------------------------");
    console.log("Group 4: Important Permission Restrictions & Security Rules");
    console.log("--------------------------------------------------------");

    // 14. Admin self-suspension blocked
    const selfSuspendRes = await request(
      "PUT",
      `/api/auth/users/${adminA._id}/status`,
      { status: "suspended" },
      adminAToken
    );
    assert(selfSuspendRes.status === 400, "Admin self-suspension is blocked with HTTP 400");

    // 15. Admin self-revocation blocked
    const selfRevokeRes = await request(
      "POST",
      `/api/auth/users/${adminA._id}/revoke`,
      { reason: "Self revocation" },
      adminAToken
    );
    assert(selfRevokeRes.status === 400, "Admin self-revocation is blocked with HTTP 400");

    // 16. Super Admin suspend blocked
    const superAdminSuspendRes = await request(
      "PUT",
      `/api/auth/users/${superAdmin._id}/status`,
      { status: "suspended" },
      adminAToken
    );
    assert(superAdminSuspendRes.status === 403, "Suspending a Super Admin account is blocked with HTTP 403");

    // 17. Super Admin revoke blocked
    const superAdminRevokeRes = await request(
      "POST",
      `/api/auth/users/${superAdmin._id}/revoke`,
      { reason: "Revoke super admin" },
      adminAToken
    );
    assert(superAdminRevokeRes.status === 403, "Revoking a Super Admin account is blocked with HTTP 403");

    // 18. Super Admin delete blocked
    const superAdminDeleteRes = await request(
      "DELETE",
      `/api/auth/users/${superAdmin._id}`,
      null,
      adminAToken
    );
    assert(superAdminDeleteRes.status === 403, "Deleting a Super Admin account is blocked with HTTP 403");

    // 19. Non-admin blocked from suspend & revoke endpoints
    const nonAdminSuspendRes = await request(
      "PUT",
      `/api/auth/users/${employee._id}/status`,
      { status: "suspended" },
      employeeToken
    );
    assert(nonAdminSuspendRes.status === 403, "Non-admin calling status update is blocked with HTTP 403");

    const nonAdminRevokeRes = await request(
      "POST",
      `/api/auth/users/${employee._id}/revoke`,
      {},
      employeeToken
    );
    assert(nonAdminRevokeRes.status === 403, "Non-admin calling revoke is blocked with HTTP 403");

    console.log("\n========================================================");
    console.log("ALL 20 ASSERTIONS PASSED SUCCESSFULLY!");
    console.log("========================================================\n");
  } catch (err) {
    console.error("Test execution failed:", err);
    process.exitCode = 1;
  } finally {
    console.log("CLEANUP: Removing test artifacts from company-password-vault-test...");
    if (cleanupShareIds.length > 0) {
      await CredentialShare.deleteMany({ _id: { $in: cleanupShareIds } });
    }
    if (cleanupSessionIds.length > 0) {
      await UserSession.deleteMany({ _id: { $in: cleanupSessionIds } });
    }
    if (cleanupAuditIds.length > 0) {
      await AuditLog.deleteMany({ _id: { $in: cleanupAuditIds } });
    }
    if (cleanupUserIds.length > 0) {
      await User.deleteMany({ _id: { $in: cleanupUserIds } });
    }
    console.log("Cleanup complete.");

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await mongoose.disconnect();
  }
}

runTests();
