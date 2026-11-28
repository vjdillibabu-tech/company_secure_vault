/**
 * Phase 3: Authentication and RBAC Hardening Test Suite
 *
 * Verifies:
 * 1. Admin/Super Admin self-registration is blocked (HTTP 403).
 * 2. Manager registration creates employee with status: "pending_approval" and requestedRole: "manager".
 * 3. Employee registration creates active employee.
 * 4. Self role changes are blocked; profile update ignores role.
 * 5. Admin can change user roles and status; non-admin cannot.
 * 6. Security Condition 1: When a user's department changes, access to previous
 *    department credentials is immediately revoked (removed from assignedTo,
 *    pending/approved access requests expired, OTP cleared, audit logged).
 * 7. Security Condition 2: OTP verification enforces 5-min expiry and 5-attempt lockout.
 * 8. Department-scoped RBAC: Managers cannot access credentials outside their department.
 */

process.env.NODE_ENV = "test";
const express = require("express");
const http = require("http");
const dotenv = require("dotenv");
const path = require("path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

// Ensure isolated test database
const rawUri = process.env.MONGO_URI || "";
const testUri = rawUri.replace(/\/company-password-vault(\?|$)/, "/company-password-vault-test$1");
try {
  const parsedUri = new URL(testUri);
  if (parsedUri.pathname !== "/company-password-vault-test") {
    throw new Error(`Pathname '${parsedUri.pathname}' does not match '/company-password-vault-test'`);
  }
} catch (err) {
  console.error("FATAL: Failed to target isolated test database 'company-password-vault-test'. Aborting test execution for safety.", err.message);
  process.exit(1);
}
process.env.MONGO_URI = testUri;

const connectDB = require("../src/config/db");
const authRoute = require("../src/routes/auth");
const credentialRoute = require("../src/routes/credential");
const passwordRevealRoute = require("../src/routes/passwordReveal");
const auditLogRoute = require("../src/routes/auditLog");
const { User, Credential, AccessRequest, AuditLog, Department } = require("../src/models");
const { encrypt } = require("../src/utils/encryption");

let server;
let baseUrl;

function req(method, endpoint, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, baseUrl);
    const data = body ? JSON.stringify(body) : null;
    const headers = {
      "Content-Type": "application/json",
    };
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method,
      headers,
    };

    const r = http.request(options, (res) => {
      let chunks = "";
      res.on("data", (c) => (chunks += c));
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(chunks) });
        } catch {
          resolve({ status: res.statusCode, body: chunks });
        }
      });
    });

    r.on("error", reject);
    if (data) r.write(data);
    r.end();
  });
}

function makeToken(userId) {
  return jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: "1h" });
}

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    passed++;
    console.log(`  PASS: ${message}`);
  } else {
    failed++;
    console.error(`  FAIL: ${message}`);
  }
}

async function runTests() {
  console.log("\n=======================================================");
  console.log(" Running Phase 3: Authentication and RBAC Hardening Tests");
  console.log("=======================================================\n");

  await connectDB();

  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoute);
  app.use("/api/credentials", credentialRoute);
  app.use("/api/auth/password-reveal", passwordRevealRoute);
  app.use("/api/audit-logs", auditLogRoute);

  server = http.createServer(app);
  await new Promise((resolve) => {
    server.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://localhost:${port}`;
      resolve();
    });
  });

  const timestamp = Date.now();
  const testAdminEmail = `p3_admin_${timestamp}@vault.com`;
  const testManagerEmail = `p3_manager_${timestamp}@vault.com`;
  const testEmployeeEmail = `p3_employee_${timestamp}@vault.com`;
  const createdDepartmentIds = [];

  try {
    // ────────────────────────────────────────────────────────────────
    // TEST 1: Block Admin Self-Registration
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- TEST GROUP 1: Registration Hardening ---");
    const regAdminRes = await req("POST", "/api/auth/register", {
      name: "Malicious Admin",
      email: `evil_admin_${timestamp}@test.com`,
      username: `evil_admin_${timestamp}`,
      password: "Password123!",
      role: "admin",
    });

    assert(
      regAdminRes.status === 403,
      `Self-registration as 'admin' is blocked with HTTP 403 (got ${regAdminRes.status})`
    );

    const regSuperAdminRes = await req("POST", "/api/auth/register", {
      name: "Malicious SuperAdmin",
      email: `evil_sa_${timestamp}@test.com`,
      username: `evil_sa_${timestamp}`,
      password: "Password123!",
      role: "super_admin",
    });

    assert(
      regSuperAdminRes.status === 403,
      `Self-registration as 'super_admin' is blocked with HTTP 403 (got ${regSuperAdminRes.status})`
    );

    // ────────────────────────────────────────────────────────────────
    // TEST 2: Manager Registration sets pending_approval
    // ────────────────────────────────────────────────────────────────
    const regManagerRes = await req("POST", "/api/auth/register", {
      name: "Finance Manager",
      email: testManagerEmail,
      username: `mgr_${timestamp}`,
      password: "Password123!",
      role: "manager",
      department: "Finance",
    });

    assert(
      regManagerRes.status === 201,
      `Manager registration succeeds with HTTP 201 (got ${regManagerRes.status})`
    );
    assert(
      regManagerRes.body.user.role === "employee",
      `Effective role defaults to 'employee' until Admin approval (got ${regManagerRes.body.user.role})`
    );
    assert(
      regManagerRes.body.user.requestedRole === "manager",
      `Requested role is stored as 'manager' (got ${regManagerRes.body.user.requestedRole})`
    );
    assert(
      regManagerRes.body.user.status === "pending_approval",
      `Status is 'pending_approval' (got ${regManagerRes.body.user.status})`
    );

    // ────────────────────────────────────────────────────────────────
    // TEST 3: Employee Registration sets active employee
    // ────────────────────────────────────────────────────────────────
    const regEmployeeRes = await req("POST", "/api/auth/register", {
      name: "Finance Employee",
      email: testEmployeeEmail,
      username: `emp_${timestamp}`,
      password: "Password123!",
      role: "employee",
      department: "Finance",
    });

    assert(
      regEmployeeRes.status === 201,
      `Employee registration succeeds with HTTP 201 (got ${regEmployeeRes.status})`
    );
    assert(
      regEmployeeRes.body.user.role === "employee",
      `Effective role is 'employee' (got ${regEmployeeRes.body.user.role})`
    );
    assert(
      regEmployeeRes.body.user.status === "active",
      `Status is 'active' (got ${regEmployeeRes.body.user.status})`
    );

    // Create a real Admin user directly in DB for testing admin operations
    const salt = await bcrypt.genSalt(10);
    const adminPasswordHash = await bcrypt.hash("AdminPass123!", salt);
    const adminUser = await User.create({
      name: "System Admin",
      email: testAdminEmail,
      username: `admin_${timestamp}`,
      password: adminPasswordHash,
      role: "admin",
      department: "Security",
      status: "active",
    });
    const adminToken = makeToken(adminUser._id);

    // Ensure required department fixtures exist for this test (tracking only fixtures created by this run)
    let opsDept = await Department.findOne({ name: /^Operations$/i });
    if (!opsDept) {
      opsDept = await Department.create({
        name: "Operations",
        description: "Operations Department",
        createdBy: adminUser._id,
      });
      createdDepartmentIds.push(opsDept._id);
    }

    let financeDept = await Department.findOne({ name: /^Finance$/i });
    if (!financeDept) {
      financeDept = await Department.create({
        name: "Finance",
        description: "Finance Department",
        createdBy: adminUser._id,
      });
      createdDepartmentIds.push(financeDept._id);
    }

    const managerUser = await User.findOne({ email: testManagerEmail });
    const employeeUser = await User.findOne({ email: testEmployeeEmail });

    // ────────────────────────────────────────────────────────────────
    // TEST 4: Role Changes & Admin Control
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- TEST GROUP 2: Admin Approval & Role Control ---");
    const employeeToken = makeToken(employeeUser._id);

    // Non-admin cannot change roles
    const unauthRoleChange = await req(
      "PUT",
      `/api/auth/users/${managerUser._id}/role`,
      { role: "manager" },
      employeeToken
    );
    assert(
      unauthRoleChange.status === 403,
      `Employee cannot change roles (got ${unauthRoleChange.status})`
    );

    // Admin approves manager role
    const approveManagerRes = await req(
      "PUT",
      `/api/auth/users/${managerUser._id}/role`,
      { role: "manager" },
      adminToken
    );
    assert(
      approveManagerRes.status === 200,
      `Admin successfully promotes user to 'manager' (got ${approveManagerRes.status})`
    );
    assert(
      approveManagerRes.body.user.role === "manager",
      `User role is now 'manager' (got ${approveManagerRes.body.user.role})`
    );
    assert(
      approveManagerRes.body.user.status === "active",
      `Manager account is now 'active' (got ${approveManagerRes.body.user.status})`
    );

    // User cannot change own role
    const selfRoleChange = await req(
      "PUT",
      `/api/auth/users/${adminUser._id}/role`,
      { role: "employee" },
      adminToken
    );
    assert(
      selfRoleChange.status === 400,
      `User cannot change own role (got ${selfRoleChange.status})`
    );

    // Profile update endpoint ignores role field
    const profileRes = await req(
      "PUT",
      "/api/auth/profile",
      { name: "Still Employee", role: "admin" },
      employeeToken
    );
    assert(
      profileRes.status === 200 && profileRes.body.user.role === "employee",
      `Profile update safely ignores 'role' field (got ${profileRes.body?.user?.role})`
    );

    // ────────────────────────────────────────────────────────────────
    // TEST 5: Security Condition 1 - Immediate Credential Revocation on Department Change
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- TEST GROUP 3: Security Condition 1 (Immediate Revocation on Department Change) ---");
    const managerToken = makeToken(managerUser._id);

    // Create a credential in "Finance" department assigned to the manager
    const financeCred = await Credential.create({
      credentialName: `Finance DB ${timestamp}`,
      siteName: `Finance DB ${timestamp}`,
      username: "finance_user",
      encryptedPassword: encrypt("FinanceSecret123!"),
      category: "database",
      department: "Finance",
      accessLevel: "department",
      assignedTo: [managerUser._id, employeeUser._id],
      addedBy: adminUser._id,
      addedByRole: "admin",
    });

    // Create an access request for this credential
    const accessReq = await AccessRequest.create({
      requesterId: managerUser._id,
      credentialId: financeCred._id,
      requestType: "restricted_resource",
      category: "database",
      reason: "Quarterly audit access",
      resourceName: financeCred.credentialName,
      status: "approved",
    });

    // Set an active reveal OTP session and initialize department to Finance
    await User.updateOne(
      { _id: managerUser._id },
      {
        $set: {
          department: "Finance",
          "passwordRevealOTP.codeHash": "fakehash123",
          "passwordRevealOTP.expiresAt": new Date(Date.now() + 5 * 60 * 1000),
          "passwordRevealOTP.credentialId": financeCred._id.toString(),
          "passwordRevealOTP.used": false,
        },
      }
    );
    await User.updateOne({ _id: employeeUser._id }, { $set: { department: "Finance" } });

    // Admin changes Manager's department from "Finance" to "Operations"
    const deptChangeRes = await req(
      "PUT",
      `/api/auth/users/${managerUser._id}/department`,
      { department: "Operations" },
      adminToken
    );

    assert(
      deptChangeRes.status === 200,
      `Department change endpoint succeeds with HTTP 200 (got ${deptChangeRes.status})`
    );
    assert(
      deptChangeRes.body.user.department === "Operations",
      `User department is updated to 'Operations' (got ${deptChangeRes.body.user.department})`
    );

    // Verify Manager ID was revoked from assignedTo on Finance credential
    const updatedFinanceCred = await Credential.findById(financeCred._id);
    const isManagerStillAssigned = updatedFinanceCred.assignedTo.some(
      (id) => id.toString() === managerUser._id.toString()
    );
    assert(
      !isManagerStillAssigned,
      `Manager ID was immediately removed from 'assignedTo' on Finance credentials`
    );

    // Verify other employees' access was NOT touched
    const isEmployeeStillAssigned = updatedFinanceCred.assignedTo.some(
      (id) => id.toString() === employeeUser._id.toString()
    );
    assert(
      isEmployeeStillAssigned,
      `Other department employees retained their assigned access`
    );

    // Verify active access request was expired
    const updatedAccessReq = await AccessRequest.findById(accessReq._id);
    assert(
      updatedAccessReq.status === "expired",
      `Approved access request for old department credential was marked 'expired' (got ${updatedAccessReq.status})`
    );

    // Verify active password reveal OTP was cleared
    const updatedManagerUser = await User.findById(managerUser._id).select("+passwordRevealOTP.codeHash");
    assert(
      updatedManagerUser.passwordRevealOTP?.codeHash === null,
      `Active password reveal OTP session was invalidated`
    );

    // Verify AuditLog recorded DEPARTMENT_CHANGE
    const deptAudit = await AuditLog.findOne({
      targetUserId: managerUser._id,
      action: "DEPARTMENT_CHANGE",
    }).sort({ timestamp: -1 });
    assert(
      !!deptAudit,
      `AuditLog recorded DEPARTMENT_CHANGE event with target user`
    );

    // ────────────────────────────────────────────────────────────────
    // TEST 6: Security Condition 2 - OTP Verification Expiry & Retry Limits
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- TEST GROUP 4: Security Condition 2 (OTP Constraints) ---");

    // Test password reveal OTP request
    const otpReqRes = await req(
      "POST",
      "/api/auth/password-reveal/request-otp",
      { credentialId: financeCred._id },
      adminToken
    );
    assert(
      otpReqRes.status === 200,
      `Password reveal OTP request succeeds with HTTP 200 (got ${otpReqRes.status})`
    );
    assert(
      otpReqRes.body.expiresInMinutes === 5,
      `OTP enforces 5-minute expiry (got ${otpReqRes.body.expiresInMinutes} min)`
    );

    // Rapid resend within cooldown is rate-limited
    const rapidResendRes = await req(
      "POST",
      "/api/auth/password-reveal/request-otp",
      { credentialId: financeCred._id },
      adminToken
    );
    assert(
      rapidResendRes.status === 429,
      `Rapid OTP resend within cooldown returns HTTP 429 Rate Limit (got ${rapidResendRes.status})`
    );

    // Incorrect OTP increments attempts counter
    const wrongOtpRes = await req(
      "POST",
      "/api/auth/password-reveal/verify-otp",
      { credentialId: financeCred._id, code: "000000" },
      adminToken
    );
    assert(
      wrongOtpRes.status === 400 && wrongOtpRes.body.attemptsRemaining !== undefined,
      `Incorrect OTP returns HTTP 400 and tracks remaining attempts (got ${wrongOtpRes.body.attemptsRemaining} remaining)`
    );

    // Simulate 5 failed attempts (lockout)
    await User.updateOne(
      { _id: adminUser._id },
      { $set: { "passwordRevealOTP.attempts": 5 } }
    );
    const lockedOtpRes = await req(
      "POST",
      "/api/auth/password-reveal/verify-otp",
      { credentialId: financeCred._id, code: "000000" },
      adminToken
    );
    assert(
      lockedOtpRes.status === 400 && lockedOtpRes.body.maxAttemptsReached === true,
      `Exceeding 5 failed attempts enforces lockout (maxAttemptsReached: true)`
    );

    // ────────────────────────────────────────────────────────────────
    // TEST 7: Department-Scoped Credential Boundaries
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- TEST GROUP 5: Department-Scoped Credential Boundaries ---");

    // Manager (now in Operations) tries to fetch Finance credential
    const crossDeptGetRes = await req(
      "GET",
      `/api/credentials/${financeCred._id}`,
      null,
      managerToken
    );
    assert(
      crossDeptGetRes.status === 403,
      `Manager in 'Operations' is blocked from accessing 'Finance' credential with HTTP 403 (got ${crossDeptGetRes.status})`
    );

    // Manager tries to edit Finance credential
    const crossDeptPutRes = await req(
      "PUT",
      `/api/credentials/${financeCred._id}`,
      { credentialName: "Hacked" },
      managerToken
    );
    assert(
      crossDeptPutRes.status === 403,
      `Manager is blocked from editing credential outside their department (got ${crossDeptPutRes.status})`
    );

    // Manager in Operations creates an Operations credential
    const opsCredRes = await req(
      "POST",
      "/api/credentials",
      {
        credentialName: `Ops Portal ${timestamp}`,
        username: "ops_admin",
        password: "OpsPassword123!",
        category: "internal_team_apps",
        accessLevel: "department",
      },
      managerToken
    );
    assert(
      opsCredRes.status === 201,
      `Manager can create credentials in their own department (got ${opsCredRes.status})`
    );

    const opsCredId = opsCredRes.body.credential._id;

    // Manager can access their own department credential
    const opsCredGetRes = await req(
      "GET",
      `/api/credentials/${opsCredId}`,
      null,
      managerToken
    );
    assert(
      opsCredGetRes.status === 200,
      `Manager can access credentials within their assigned department (got ${opsCredGetRes.status})`
    );

    // Employee in Finance is blocked from accessing Operations credential
    const empCrossDeptRes = await req(
      "GET",
      `/api/credentials/${opsCredId}`,
      null,
      employeeToken
    );
    assert(
      empCrossDeptRes.status === 403,
      `Employee in 'Finance' is blocked from accessing 'Operations' credential (got ${empCrossDeptRes.status})`
    );

    // Cleanup test records
    await User.deleteMany({
      email: { $in: [testAdminEmail, testManagerEmail, testEmployeeEmail] },
    });
    await Credential.deleteMany({
      _id: { $in: [financeCred._id, opsCredId] },
    });
    await AccessRequest.deleteMany({ _id: accessReq._id });

  } finally {
    try {
      if (createdDepartmentIds.length > 0) {
        await Department.deleteMany({ _id: { $in: createdDepartmentIds } });
      }
    } catch {}
    if (server) server.close();
    await mongoose.connection.close();
  }

  console.log("\n=======================================================");
  console.log(` Phase 3 Test Results: ${passed} PASSED, ${failed} FAILED`);
  console.log("=======================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
