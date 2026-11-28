/**
 * Registration Approval System Verification & Security Test Suite
 *
 * Verifies all required Registration Approval capabilities:
 * Group 1: Public Registration & Token Withholding
 *   - Public applicant registers successfully with status "pending_approval"
 *   - No JWT / auth token issued upon registration
 *   - Response returns: "Registration submitted successfully. Your account is waiting for Admin approval."
 *   - AuditLog records "REGISTRATION_SUBMITTED"
 *
 * Group 2: Critical Role Security & Privilege Escalation Prevention
 *   - Self-registration as "admin" / "super_admin" is blocked with HTTP 403
 *   - Registration with role "manager" forces role to "employee" and requestedRole to "manager"
 *   - Applicant cannot self-assign department (department forced to "")
 *
 * Group 3: Login Status Gate
 *   - "pending_approval" user cannot log in (HTTP 403)
 *   - "rejected" user cannot log in (HTTP 403)
 *   - "revoked" user cannot log in (HTTP 403)
 *   - "suspended" user cannot log in (HTTP 403)
 *
 * Group 4: Middleware Enforcement on Protected Routes
 *   - authenticateUser blocks "pending_approval" user token with HTTP 403
 *   - authenticateUser blocks "rejected" user token with HTTP 403
 *   - authenticateUser blocks "revoked" user token with HTTP 403
 *
 * Group 5: Pending Registrations Discovery
 *   - GET /api/auth/registrations/pending returns pending users (Admin only)
 *   - GET /api/auth/users?status=pending_approval returns pending users
 *   - Non-admin (Employee / Manager) is blocked with HTTP 403
 *
 * Group 6: Admin Approval Flow & Role / Department Assignment
 *   - Admin approves user: status becomes "active", requestedRole cleared
 *   - Admin can assign role and valid department
 *   - Invalid department is rejected with HTTP 400
 *   - Self-approval by Admin is rejected with HTTP 400
 *   - Non-admin calling approve is blocked with HTTP 403
 *   - AuditLog records "REGISTRATION_APPROVED"
 *   - Once approved, user can successfully initiate login
 *
 * Group 7: Admin Rejection Flow
 *   - Admin rejects user with reason: status becomes "rejected"
 *   - Self-rejection by Admin is rejected with HTTP 400
 *   - Non-admin calling reject is blocked with HTTP 403
 *   - AuditLog records "REGISTRATION_REJECTED"
 *   - Rejected user cannot log in
 *
 * Group 8: Account Revocation Flow
 *   - Admin revokes active user: status becomes "revoked"
 *   - Self-revocation by Admin is rejected with HTTP 400
 *   - Non-admin calling revoke is blocked with HTTP 403
 *   - AuditLog records "ACCOUNT_REVOKED"
 *   - Revoked user is blocked from login and protected routes
 *
 * SAFETY GUARANTEES:
 * - Uses isolated test database: 'company-password-vault-test'
 * - In-process ephemeral server: app.listen(0)
 * - Tracked-ID cleanup in finally block (zero dropDatabase)
 * - Zero modification of .env, JWT secrets, or production data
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
  console.error("FATAL: JWT_SECRET environment variable is missing.");
  process.exit(1);
}

// ── Load routes and models AFTER setting test database ─────────────────
const authRoute = require("../src/routes/auth");
const credentialRoute = require("../src/routes/credential");
const departmentRoute = require("../src/routes/department");
const { User, Department, Team, Credential, AuditLog } = require("../src/models");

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

function makeToken(userId) {
  return jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: "1h" });
}

// ── Track all created resources for deterministic cleanup ──────────────
const cleanupUserIds = [];
const cleanupDeptIds = [];
const cleanupAuditIds = [];

let passedCount = 0;
let failedCount = 0;

function assert(condition, message) {
  if (!condition) {
    failedCount++;
    console.error(`  ❌ FAILED: ${message}`);
    throw new Error(message);
  } else {
    passedCount++;
    console.log(`  ✅ PASSED: ${message}`);
  }
}

async function run() {
  console.log("==================================================================");
  console.log("🚀 STARTING REGISTRATION APPROVAL TEST SUITE");
  console.log(`Target Database: ${testUri.replace(/:[^:]*@/, ":***@")}`);
  console.log("==================================================================\n");

  await mongoose.connect(testUri);

  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoute);
  app.use("/api/credentials", credentialRoute);
  app.use("/api/departments", departmentRoute);

  server = app.listen(0);
  const port = server.address().port;
  baseUrl = `http://127.0.0.1:${port}`;

  const ts = Date.now();
  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash("Password123!", salt);

  try {
    // ── Setup: Create Admin, Manager, and Department Fixtures ──
    const adminUser = await User.create({
      name: `Test Admin ${ts}`,
      email: `admin_${ts}@test.com`,
      username: `admin_${ts}`,
      password: passwordHash,
      role: "admin",
      status: "active",
      department: "Security",
    });
    cleanupUserIds.push(adminUser._id);
    const adminToken = makeToken(adminUser._id);

    const managerUser = await User.create({
      name: `Test Manager ${ts}`,
      email: `manager_${ts}@test.com`,
      username: `manager_${ts}`,
      password: passwordHash,
      role: "manager",
      status: "active",
      department: "Engineering",
    });
    cleanupUserIds.push(managerUser._id);
    const managerToken = makeToken(managerUser._id);

    const testDept = await Department.create({
      name: `Engineering_${ts}`,
      description: "Engineering Department for test",
      createdBy: adminUser._id,
    });
    cleanupDeptIds.push(testDept._id);

    // ────────────────────────────────────────────────────────────────
    // GROUP 1: Public Registration & Token Withholding
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- GROUP 1: Public Registration & Token Withholding ---");
    const regEmployeeRes = await request("POST", "/api/auth/register", {
      name: "Alice Applicant",
      email: `alice_${ts}@applicant.com`,
      username: `alice_${ts}`,
      password: "ApplicantPass123!",
      role: "employee",
      department: `Engineering_${ts}`,
    });

    assert(regEmployeeRes.status === 201, `Public registration returns HTTP 201 (got ${regEmployeeRes.status})`);
    assert(
      regEmployeeRes.body.message === "Registration submitted successfully. Your account is waiting for Admin approval.",
      `Registration message matches required approval message (got "${regEmployeeRes.body.message}")`
    );
    assert(
      regEmployeeRes.body.token === undefined || regEmployeeRes.body.token === null,
      "No login session or JWT token is issued upon registration"
    );
    assert(
      regEmployeeRes.body.user.status === "pending_approval",
      `New user status is 'pending_approval' (got '${regEmployeeRes.body.user.status}')`
    );
    assert(
      regEmployeeRes.body.user.role === "employee",
      `New user role defaults to 'employee' (got '${regEmployeeRes.body.user.role}')`
    );
    cleanupUserIds.push(regEmployeeRes.body.user.id);

    // Verify DB state
    const aliceDb = await User.findById(regEmployeeRes.body.user.id);
    assert(aliceDb.status === "pending_approval", "Database record has status 'pending_approval'");
    assert(aliceDb.department === "", "Public registration cannot self-assign department");

    // Verify Audit Log
    const regAudit = await AuditLog.findOne({
      userId: aliceDb._id,
      action: "REGISTRATION_SUBMITTED",
    });
    assert(regAudit !== null, "AuditLog recorded 'REGISTRATION_SUBMITTED' action");
    if (regAudit) cleanupAuditIds.push(regAudit._id);

    // ────────────────────────────────────────────────────────────────
    // GROUP 2: Critical Role Security & Privilege Escalation Prevention
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- GROUP 2: Critical Role Security & Privilege Escalation Prevention ---");

    // 2.1 Self-registration as Admin is blocked with 403
    const regAdminAttempt = await request("POST", "/api/auth/register", {
      name: "Evil Admin",
      email: `evil_admin_${ts}@test.com`,
      username: `evil_admin_${ts}`,
      password: "Password123!",
      role: "admin",
    });
    assert(regAdminAttempt.status === 403, `Registration with role 'admin' is blocked with HTTP 403 (got ${regAdminAttempt.status})`);

    // 2.2 Self-registration as SuperAdmin is blocked with 403
    const regSuperAdminAttempt = await request("POST", "/api/auth/register", {
      name: "Evil SuperAdmin",
      email: `evil_sa_${ts}@test.com`,
      username: `evil_sa_${ts}`,
      password: "Password123!",
      role: "super_admin",
    });
    assert(regSuperAdminAttempt.status === 403, `Registration with role 'super_admin' is blocked with HTTP 403 (got ${regSuperAdminAttempt.status})`);

    // 2.3 Registration with role 'manager' sets role='employee', requestedRole='manager', status='pending_approval'
    const regManagerAttempt = await request("POST", "/api/auth/register", {
      name: "Bob Manager Candidate",
      email: `bob_${ts}@test.com`,
      username: `bob_${ts}`,
      password: "Password123!",
      role: "manager",
    });
    assert(regManagerAttempt.status === 201, `Manager candidate registration returns HTTP 201 (got ${regManagerAttempt.status})`);
    assert(regManagerAttempt.body.user.role === "employee", `Effective role defaults to 'employee' (got '${regManagerAttempt.body.user.role}')`);
    assert(regManagerAttempt.body.user.requestedRole === "manager", `Requested role is stored as 'manager' (got '${regManagerAttempt.body.user.requestedRole}')`);
    assert(regManagerAttempt.body.user.status === "pending_approval", `Status is 'pending_approval' (got '${regManagerAttempt.body.user.status}')`);
    assert(regManagerAttempt.body.token === undefined || regManagerAttempt.body.token === null, "No token issued for manager candidate");
    cleanupUserIds.push(regManagerAttempt.body.user.id);

    // ────────────────────────────────────────────────────────────────
    // GROUP 3: Login Status Gate
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- GROUP 3: Login Status Gate ---");

    // 3.1 Pending user cannot log in
    const loginPendingRes = await request("POST", "/api/auth/login", {
      email: `alice_${ts}@applicant.com`,
      password: "ApplicantPass123!",
    });
    assert(loginPendingRes.status === 403, `Pending user login is blocked with HTTP 403 (got ${loginPendingRes.status})`);
    assert(
      loginPendingRes.body.message === "Your account is waiting for Admin approval.",
      `Blocked pending login message is 'Your account is waiting for Admin approval.' (got '${loginPendingRes.body.message}')`
    );

    // 3.2 Rejected user cannot log in
    const rejectedUser = await User.create({
      name: `Rejected User ${ts}`,
      email: `rejected_${ts}@test.com`,
      username: `rejected_${ts}`,
      password: passwordHash,
      role: "employee",
      status: "rejected",
    });
    cleanupUserIds.push(rejectedUser._id);

    const loginRejectedRes = await request("POST", "/api/auth/login", {
      email: `rejected_${ts}@test.com`,
      password: "Password123!",
    });
    assert(loginRejectedRes.status === 403, `Rejected user login is blocked with HTTP 403 (got ${loginRejectedRes.status})`);
    assert(
      loginRejectedRes.body.message.includes("rejected"),
      `Blocked rejected login mentions rejection (got '${loginRejectedRes.body.message}')`
    );

    // 3.3 Revoked user cannot log in
    const revokedUser = await User.create({
      name: `Revoked User ${ts}`,
      email: `revoked_${ts}@test.com`,
      username: `revoked_${ts}`,
      password: passwordHash,
      role: "employee",
      status: "revoked",
    });
    cleanupUserIds.push(revokedUser._id);

    const loginRevokedRes = await request("POST", "/api/auth/login", {
      email: `revoked_${ts}@test.com`,
      password: "Password123!",
    });
    assert(loginRevokedRes.status === 403, `Revoked user login is blocked with HTTP 403 (got ${loginRevokedRes.status})`);
    assert(
      loginRevokedRes.body.message.includes("revoked"),
      `Blocked revoked login mentions revocation (got '${loginRevokedRes.body.message}')`
    );

    // 3.4 Suspended user cannot log in
    const suspendedUser = await User.create({
      name: `Suspended User ${ts}`,
      email: `suspended_${ts}@test.com`,
      username: `suspended_${ts}`,
      password: passwordHash,
      role: "employee",
      status: "suspended",
    });
    cleanupUserIds.push(suspendedUser._id);

    const loginSuspendedRes = await request("POST", "/api/auth/login", {
      email: `suspended_${ts}@test.com`,
      password: "Password123!",
    });
    assert(loginSuspendedRes.status === 403, `Suspended user login is blocked with HTTP 403 (got ${loginSuspendedRes.status})`);

    // ────────────────────────────────────────────────────────────────
    // GROUP 4: Middleware Enforcement on Protected Routes
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- GROUP 4: Middleware Enforcement on Protected Routes ---");

    // Even if a user acquired a token, authenticateUser checks DB status
    const pendingToken = makeToken(aliceDb._id);
    const protectedPendingRes = await request("GET", "/api/auth/me", null, pendingToken);
    assert(
      protectedPendingRes.status === 403,
      `authenticateUser blocks 'pending_approval' token with HTTP 403 (got ${protectedPendingRes.status})`
    );

    const rejectedToken = makeToken(rejectedUser._id);
    const protectedRejectedRes = await request("GET", "/api/auth/me", null, rejectedToken);
    assert(
      protectedRejectedRes.status === 403,
      `authenticateUser blocks 'rejected' token with HTTP 403 (got ${protectedRejectedRes.status})`
    );

    const revokedToken = makeToken(revokedUser._id);
    const protectedRevokedRes = await request("GET", "/api/auth/me", null, revokedToken);
    assert(
      protectedRevokedRes.status === 403,
      `authenticateUser blocks 'revoked' token with HTTP 403 (got ${protectedRevokedRes.status})`
    );

    // ────────────────────────────────────────────────────────────────
    // GROUP 5: Pending Registrations Discovery
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- GROUP 5: Pending Registrations Discovery ---");

    // 5.1 GET /api/auth/registrations/pending returns pending users for Admin
    const pendingListRes = await request("GET", "/api/auth/registrations/pending", null, adminToken);
    assert(pendingListRes.status === 200, `GET /registrations/pending returns HTTP 200 for Admin (got ${pendingListRes.status})`);
    assert(Array.isArray(pendingListRes.body.registrations), "Pending registrations is an array");
    const foundAlice = pendingListRes.body.registrations.find((u) => u.email === `alice_${ts}@applicant.com`);
    assert(foundAlice !== undefined, "Alice is found in pending registrations list");

    // 5.2 GET /api/auth/users?status=pending_approval returns pending users for Admin
    const filteredUsersRes = await request("GET", "/api/auth/users?status=pending_approval", null, adminToken);
    assert(filteredUsersRes.status === 200, `GET /users?status=pending_approval returns HTTP 200 (got ${filteredUsersRes.status})`);
    const allPending = filteredUsersRes.body.users.every((u) => u.status === "pending_approval");
    assert(allPending, "All users returned by status filter have status 'pending_approval'");

    // 5.3 Non-admin is blocked with 403
    const managerPendingRes = await request("GET", "/api/auth/registrations/pending", null, managerToken);
    assert(managerPendingRes.status === 403, `Manager is blocked with HTTP 403 from pending registrations (got ${managerPendingRes.status})`);

    // ────────────────────────────────────────────────────────────────
    // GROUP 6: Admin Approval Flow & Role / Department Assignment
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- GROUP 6: Admin Approval Flow & Role / Department Assignment ---");

    // 6.1 Non-admin cannot approve
    const unauthApproveRes = await request("POST", `/api/auth/users/${aliceDb._id}/approve`, {}, managerToken);
    assert(unauthApproveRes.status === 403, `Manager cannot approve user registration (got ${unauthApproveRes.status})`);

    // 6.2 Self-approval is rejected
    const selfApproveRes = await request("POST", `/api/auth/users/${adminUser._id}/approve`, {}, adminToken);
    assert(selfApproveRes.status === 400, `Admin self-approval is rejected with HTTP 400 (got ${selfApproveRes.status})`);

    // 6.3 Invalid department is rejected with 400
    const invalidDeptApproveRes = await request(
      "POST",
      `/api/auth/users/${aliceDb._id}/approve`,
      { role: "employee", department: "NonexistentDept_XYZ" },
      adminToken
    );
    assert(
      invalidDeptApproveRes.status === 400,
      `Approval with invalid department returns HTTP 400 (got ${invalidDeptApproveRes.status})`
    );

    // 6.4 Valid approval: assign role 'employee' and department Engineering
    const approveRes = await request(
      "POST",
      `/api/auth/users/${aliceDb._id}/approve`,
      { role: "employee", department: `Engineering_${ts}` },
      adminToken
    );
    assert(approveRes.status === 200, `Admin approval returns HTTP 200 (got ${approveRes.status})`);
    assert(approveRes.body.user.status === "active", `Approved user status is 'active' (got '${approveRes.body.user.status}')`);
    assert(approveRes.body.user.department === `Engineering_${ts}`, `Approved user department is set correctly`);

    // Check DB
    const aliceApprovedDb = await User.findById(aliceDb._id);
    assert(aliceApprovedDb.status === "active", "Database record status is now 'active'");
    assert(aliceApprovedDb.department === `Engineering_${ts}`, "Database record department is set");

    // Verify Audit Log
    const approveAudit = await AuditLog.findOne({
      targetUserId: aliceDb._id,
      action: "REGISTRATION_APPROVED",
    });
    assert(approveAudit !== null, "AuditLog recorded 'REGISTRATION_APPROVED' action");
    if (approveAudit) cleanupAuditIds.push(approveAudit._id);

    // 6.5 Approved user can now initiate login
    const loginApprovedRes = await request("POST", "/api/auth/login", {
      email: `alice_${ts}@applicant.com`,
      password: "ApplicantPass123!",
    });
    // In test environment, valid credentials return either 200 (with require2FA/token) or 200
    assert(
      loginApprovedRes.status === 200,
      `Approved user login initiates successfully with HTTP 200 (got ${loginApprovedRes.status})`
    );

    // ────────────────────────────────────────────────────────────────
    // GROUP 7: Admin Rejection Flow
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- GROUP 7: Admin Rejection Flow ---");

    // Create candidate to reject
    const candidateToReject = await User.create({
      name: `Reject Candidate ${ts}`,
      email: `reject_cand_${ts}@test.com`,
      username: `reject_cand_${ts}`,
      password: passwordHash,
      role: "employee",
      status: "pending_approval",
    });
    cleanupUserIds.push(candidateToReject._id);

    // 7.1 Non-admin cannot reject
    const unauthRejectRes = await request("POST", `/api/auth/users/${candidateToReject._id}/reject`, {}, managerToken);
    assert(unauthRejectRes.status === 403, `Manager cannot reject user registration (got ${unauthRejectRes.status})`);

    // 7.2 Self-rejection by Admin is rejected
    const selfRejectRes = await request("POST", `/api/auth/users/${adminUser._id}/reject`, {}, adminToken);
    assert(selfRejectRes.status === 400, `Admin self-rejection is rejected with HTTP 400 (got ${selfRejectRes.status})`);

    // 7.3 Valid rejection with reason
    const rejectRes = await request(
      "POST",
      `/api/auth/users/${candidateToReject._id}/reject`,
      { reason: "Outside organization domain" },
      adminToken
    );
    assert(rejectRes.status === 200, `Admin rejection returns HTTP 200 (got ${rejectRes.status})`);
    assert(rejectRes.body.user.status === "rejected", `Rejected user status is 'rejected' (got '${rejectRes.body.user.status}')`);

    const candidateRejectedDb = await User.findById(candidateToReject._id);
    assert(candidateRejectedDb.status === "rejected", "Database record status is 'rejected'");

    // Verify Audit Log
    const rejectAudit = await AuditLog.findOne({
      targetUserId: candidateToReject._id,
      action: "REGISTRATION_REJECTED",
    });
    assert(rejectAudit !== null, "AuditLog recorded 'REGISTRATION_REJECTED' action");
    if (rejectAudit) cleanupAuditIds.push(rejectAudit._id);

    // Login blocked
    const loginAfterReject = await request("POST", "/api/auth/login", {
      email: `reject_cand_${ts}@test.com`,
      password: "Password123!",
    });
    assert(loginAfterReject.status === 403, "Rejected user login is blocked with HTTP 403");

    // ────────────────────────────────────────────────────────────────
    // GROUP 8: Account Revocation Flow
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- GROUP 8: Account Revocation Flow ---");

    // Create an active user to revoke
    const userToRevoke = await User.create({
      name: `User To Revoke ${ts}`,
      email: `to_revoke_${ts}@test.com`,
      username: `to_revoke_${ts}`,
      password: passwordHash,
      role: "employee",
      status: "active",
      department: `Engineering_${ts}`,
    });
    cleanupUserIds.push(userToRevoke._id);

    // 8.1 Non-admin cannot revoke
    const unauthRevokeRes = await request("POST", `/api/auth/users/${userToRevoke._id}/revoke`, {}, managerToken);
    assert(unauthRevokeRes.status === 403, `Manager cannot revoke account (got ${unauthRevokeRes.status})`);

    // 8.2 Admin self-revocation is rejected
    const selfRevokeRes = await request("POST", `/api/auth/users/${adminUser._id}/revoke`, {}, adminToken);
    assert(selfRevokeRes.status === 400, `Admin self-revocation is rejected with HTTP 400 (got ${selfRevokeRes.status})`);

    // 8.3 Valid revocation with reason
    const revokeRes = await request(
      "POST",
      `/api/auth/users/${userToRevoke._id}/revoke`,
      { reason: "Offboarded contractor" },
      adminToken
    );
    assert(revokeRes.status === 200, `Admin revocation returns HTTP 200 (got ${revokeRes.status})`);
    assert(revokeRes.body.user.status === "revoked", `Revoked user status is 'revoked' (got '${revokeRes.body.user.status}')`);

    const userRevokedDb = await User.findById(userToRevoke._id);
    assert(userRevokedDb.status === "revoked", "Database record status is 'revoked'");

    // Verify Audit Log
    const revokeAudit = await AuditLog.findOne({
      targetUserId: userToRevoke._id,
      action: "ACCOUNT_REVOKED",
    });
    assert(revokeAudit !== null, "AuditLog recorded 'ACCOUNT_REVOKED' action");
    if (revokeAudit) cleanupAuditIds.push(revokeAudit._id);

    // 8.4 Revoked user is immediately blocked from login
    const loginAfterRevoke = await request("POST", "/api/auth/login", {
      email: `to_revoke_${ts}@test.com`,
      password: "Password123!",
    });
    assert(loginAfterRevoke.status === 403, "Revoked user login is blocked with HTTP 403");

    // 8.5 Revoked user's active token is blocked by authenticateUser middleware
    const revokedActiveToken = makeToken(userToRevoke._id);
    const protectedAfterRevoke = await request("GET", "/api/auth/me", null, revokedActiveToken);
    assert(protectedAfterRevoke.status === 403, "Revoked user token is blocked with HTTP 403");

    console.log("\n==================================================================");
    console.log(`🎉 ALL TESTS COMPLETED: ${passedCount} PASSED, ${failedCount} FAILED`);
    console.log("==================================================================\n");
  } finally {
    // ── Deterministic Cleanup: Only remove records created by this run ──
    console.log("--- Cleaning up tracked test fixtures ---");
    if (cleanupAuditIds.length > 0) {
      await AuditLog.deleteMany({ _id: { $in: cleanupAuditIds } });
    }
    if (cleanupUserIds.length > 0) {
      await AuditLog.deleteMany({ userId: { $in: cleanupUserIds } });
      await AuditLog.deleteMany({ targetUserId: { $in: cleanupUserIds } });
      await User.deleteMany({ _id: { $in: cleanupUserIds } });
    }
    if (cleanupDeptIds.length > 0) {
      await Department.deleteMany({ _id: { $in: cleanupDeptIds } });
    }
    console.log("--- Cleanup complete ---");

    if (server) {
      server.close();
    }
    await mongoose.disconnect();
  }

  if (failedCount > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error("FATAL test error:", err);
  process.exit(1);
});
