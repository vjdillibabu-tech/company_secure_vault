/**
 * ─────────────────────────────────────────────────────────────────────────────
 * Test Suite: Manager Dashboard & Department Security Modules
 * ─────────────────────────────────────────────────────────────────────────────
 * Validates all 6 modules of the Enterprise Manager Dashboard:
 * 1. Department Overview (GET /api/dashboard/stats with department scoping)
 * 2. Department Credential Vault (GET /api/credentials scoped to department)
 * 3. Employee Management (GET /api/auth/department-employees + role change blocked)
 * 4. Access Request Center (GET & PUT /api/credentials/access-requests with department isolation)
 * 5. Password Sharing (GET /api/credentials/department-shares & PATCH /api/credentials/shares/:id/revoke)
 * 6. Security Monitoring (GET /api/audit-logs/department & GET /api/credentials/expiry-alerts)
 * ─────────────────────────────────────────────────────────────────────────────
 */

process.env.NODE_ENV = "test";
const express = require("express");
const http = require("http");
const dotenv = require("dotenv");
const path = require("path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const dns = require("dns");

dns.setServers(["8.8.8.8", "8.8.4.4"]);

const projectRoot = path.resolve(__dirname, "..");
dotenv.config({ path: path.resolve(projectRoot, "../.env") });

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

// Ensure JWT secret is configured
if (!process.env.JWT_SECRET) {
  console.error("FATAL: JWT_SECRET environment variable is missing. Aborting test execution for safety.");
  process.exit(1);
}

const dashboardRoute = require("../src/routes/dashboard");
const credentialRoute = require("../src/routes/credential");
const authRoute = require("../src/routes/auth");
const auditLogRoute = require("../src/routes/auditLog");
const { User, Credential, AccessRequest, CredentialShare, AuditLog, Department } = require("../src/models");
const { encrypt } = require("../src/utils/encryption");

let server;
let baseUrl;

function req(method, endpoint, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, baseUrl);
    const data = body !== null && body !== undefined ? JSON.stringify(body) : null;
    const headers = {
      "Content-Type": "application/json",
    };
    if (data) {
      headers["Content-Length"] = Buffer.byteLength(data);
    }
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const request = http.request(
      url,
      {
        method,
        headers,
      },
      (res) => {
        let resData = "";
        res.on("data", (chunk) => {
          resData += chunk;
        });
        res.on("end", () => {
          let parsed;
          try {
            parsed = JSON.parse(resData);
          } catch {
            parsed = resData;
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      }
    );

    request.on("error", reject);
    if (data) {
      request.write(data);
    }
    request.end();
  });
}

function generateToken(user) {
  return jwt.sign(
    {
      userId: user._id.toString(),
      role: user.role,
      email: user.email,
      department: user.department || "",
      teamId: user.teamId ? user.teamId.toString() : null,
    },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
}

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✓ ${message}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${message}`);
    failed++;
  }
}

async function runTests() {
  console.log("\n=======================================================");
  console.log("Starting Manager Dashboard Enterprise Modules Test Suite");
  console.log("=======================================================\n");

  const createdUserIds = [];
  const createdCredentialIds = [];
  const createdAccessRequestIds = [];
  const createdShareIds = [];
  const createdAuditLogIds = [];

  try {
    await mongoose.connect(testUri);
    console.log("Connected to test database:", mongoose.connection.name);

    const app = express();
    app.use(express.json());
    app.use("/api/dashboard", dashboardRoute);
    app.use("/api/credentials", credentialRoute);
    app.use("/api/auth", authRoute);
    app.use("/api/audit-logs", auditLogRoute);

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        console.log(`Test server running on ${baseUrl}\n`);
        resolve();
      });
    });

    // Cleanup previous test data safely by test identifiers
    await User.deleteMany({ email: /@mgr-dash-test\.com$/ });
    await Credential.deleteMany({ credentialName: /MgrDashTest/ });
    await AccessRequest.deleteMany({ resourceName: /MgrDashReq/ });
    await AuditLog.deleteMany({ details: /MgrDashTest/ });

    // Measure pre-existing department users before creating test fixtures
    const preExistingEngUsers = await User.countDocuments({ department: /^Engineering$/i });

    const passwordHash = await bcrypt.hash("Password123!", 10);

    // 1. Seed Users (managerEng + employeeEng = 2 users in Engineering)
    const adminUser = await User.create({
      username: "admin_mgr_dash",
      name: "Global Admin",
      email: "admin@mgr-dash-test.com",
      password: passwordHash,
      role: "admin",
      status: "active",
      department: "Administration",
    });
    createdUserIds.push(adminUser._id);

    const managerEng = await User.create({
      username: "mgr_eng_dash",
      name: "Eng Manager",
      email: "mgr_eng@mgr-dash-test.com",
      password: passwordHash,
      role: "manager",
      status: "active",
      department: "Engineering",
    });
    createdUserIds.push(managerEng._id);

    const managerFin = await User.create({
      username: "mgr_fin_dash",
      name: "Fin Manager",
      email: "mgr_fin@mgr-dash-test.com",
      password: passwordHash,
      role: "manager",
      status: "active",
      department: "Finance",
    });
    createdUserIds.push(managerFin._id);

    const employeeEng = await User.create({
      username: "emp_eng_dash",
      name: "Eng Dev Alice",
      email: "alice.eng@mgr-dash-test.com",
      password: passwordHash,
      role: "employee",
      status: "active",
      department: "Engineering",
    });
    createdUserIds.push(employeeEng._id);

    const employeeFin = await User.create({
      username: "emp_fin_dash",
      name: "Fin Analyst Bob",
      email: "bob.fin@mgr-dash-test.com",
      password: passwordHash,
      role: "employee",
      status: "active",
      department: "Finance",
    });
    createdUserIds.push(employeeFin._id);

    const expectedEngUsers = preExistingEngUsers + 2;

    // 2. Seed Credentials
    const engCred = await Credential.create({
      credentialName: "MgrDashTest Eng Database",
      siteName: "MgrDashTest Eng Database",
      username: "db_eng_admin",
      encryptedPassword: encrypt("SuperSecret1!"),
      category: "development_tools",
      accessLevel: "department",
      department: "Engineering",
      addedBy: managerEng._id,
      addedByRole: "manager",
      passwordExpiresAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000), // 10 days out (expiring_soon)
    });
    createdCredentialIds.push(engCred._id);

    const finCred = await Credential.create({
      credentialName: "MgrDashTest Fin System",
      siteName: "MgrDashTest Fin System",
      username: "fin_admin",
      encryptedPassword: encrypt("FinanceSecret1!"),
      category: "project_management",
      accessLevel: "department",
      department: "Finance",
      addedBy: managerFin._id,
      addedByRole: "manager",
    });
    createdCredentialIds.push(finCred._id);

    // 3. Seed Access Request
    const engRequest = await AccessRequest.create({
      requesterId: employeeEng._id,
      requestType: "production_credential",
      category: "development_tools",
      resourceName: "MgrDashReq AWS Production",
      reason: "Need deploy access for project release",
      status: "pending",
    });
    createdAccessRequestIds.push(engRequest._id);

    const finRequest = await AccessRequest.create({
      requesterId: employeeFin._id,
      requestType: "production_credential",
      category: "payment_billing",
      resourceName: "MgrDashReq Payment Gateway",
      reason: "Need quarterly report access",
      status: "pending",
    });
    createdAccessRequestIds.push(finRequest._id);

    // 4. Seed Credential Share
    const engShare = await CredentialShare.create({
      credentialId: engCred._id,
      sharedByUserId: managerEng._id,
      sharedByRole: "manager",
      sharedWithUserId: employeeEng._id,
      department: "Engineering",
      permission: "request_reveal",
      status: "active",
    });
    createdShareIds.push(engShare._id);

    const adminToken = generateToken(adminUser);
    const engManagerToken = generateToken(managerEng);
    const finManagerToken = generateToken(managerFin);
    const engEmployeeToken = generateToken(employeeEng);

    // ─────────────────────────────────────────────────────────────
    // MODULE 1: Department Overview (GET /api/dashboard/stats)
    // ─────────────────────────────────────────────────────────────
    console.log("--- Module 1: Department Overview & Stats ---");

    const statsRes = await req("GET", "/api/dashboard/stats", null, engManagerToken);
    assert(statsRes.status === 200, "Manager receives HTTP 200 on /api/dashboard/stats");
    assert(
      statsRes.body.overview?.department === "Engineering",
      `Overview reports manager's assigned department 'Engineering' (got '${statsRes.body.overview?.department}')`
    );
    assert(
      statsRes.body.overview?.users === expectedEngUsers,
      `Overview reports exact expected users in department (expected ${expectedEngUsers} = ${preExistingEngUsers} pre-existing + 2 test fixtures, got ${statsRes.body.overview?.users})`
    );
    assert(
      statsRes.body.overview?.secrets >= 1,
      `Overview reports department credentials count >= 1 (got ${statsRes.body.overview?.secrets})`
    );
    assert(
      statsRes.body.overview?.activeShares >= 1,
      `Overview reports active credential shares count >= 1 (got ${statsRes.body.overview?.activeShares})`
    );
    assert(
      statsRes.body.overview?.pendingRequests >= 1,
      `Overview reports department pending access requests count >= 1 (got ${statsRes.body.overview?.pendingRequests})`
    );

    // ─────────────────────────────────────────────────────────────
    // MODULE 2: Department Credential Vault
    // ─────────────────────────────────────────────────────────────
    console.log("\n--- Module 2: Department Credential Vault ---");

    const credsRes = await req("GET", "/api/credentials", null, engManagerToken);
    assert(credsRes.status === 200, "Manager receives HTTP 200 on /api/credentials");
    assert(
      credsRes.body.credentials.some((c) => c._id === engCred._id.toString()),
      "Manager can see Engineering department credential"
    );
    assert(
      !credsRes.body.credentials.some((c) => c._id === finCred._id.toString()),
      "Manager is strictly isolated from Finance department credentials"
    );

    // ─────────────────────────────────────────────────────────────
    // MODULE 3: Employee Management
    // ─────────────────────────────────────────────────────────────
    console.log("\n--- Module 3: Employee Management ---");

    const deptEmployeesRes = await req("GET", "/api/auth/department-employees", null, engManagerToken);
    assert(deptEmployeesRes.status === 200, "Manager receives HTTP 200 on /api/auth/department-employees");
    assert(
      Array.isArray(deptEmployeesRes.body.employees),
      "Response includes employees array"
    );
    assert(
      deptEmployeesRes.body.employees.some((e) => e.email === "alice.eng@mgr-dash-test.com"),
      "Department employees list includes Engineering employee Alice"
    );
    assert(
      !deptEmployeesRes.body.employees.some((e) => e.email === "bob.fin@mgr-dash-test.com"),
      "Department employees list excludes Finance employee Bob"
    );

    const aliceRecord = deptEmployeesRes.body.employees.find((e) => e.email === "alice.eng@mgr-dash-test.com");
    assert(
      aliceRecord?.activeSharesCount >= 1,
      `Employee record includes activeSharesCount >= 1 (got ${aliceRecord?.activeSharesCount})`
    );

    // Manager role change attempt must be blocked with HTTP 403
    const roleChangeRes = await req(
      "PUT",
      `/api/auth/users/${employeeEng._id}/role`,
      { role: "manager" },
      engManagerToken
    );
    assert(
      roleChangeRes.status === 403,
      `Manager attempting to change employee role is rejected with HTTP 403 (got ${roleChangeRes.status})`
    );

    // ─────────────────────────────────────────────────────────────
    // MODULE 4: Access Request Center
    // ─────────────────────────────────────────────────────────────
    console.log("\n--- Module 4: Access Request Center ---");

    const reqsListRes = await req("GET", "/api/credentials/access-requests", null, engManagerToken);
    assert(reqsListRes.status === 200, "Manager receives HTTP 200 on /api/credentials/access-requests");
    assert(
      reqsListRes.body.accessRequests.some((r) => r._id === engRequest._id.toString()),
      "Manager sees access requests submitted by department employees"
    );
    assert(
      !reqsListRes.body.accessRequests.some((r) => r._id === finRequest._id.toString()),
      "Manager does NOT see access requests from other departments (Finance)"
    );

    // Manager approving request from their own department
    const approveEngRes = await req(
      "PUT",
      `/api/credentials/access-requests/${engRequest._id}`,
      { status: "approved", expiresInHours: 24, reviewNote: "Approved for deployment shift" },
      engManagerToken
    );
    assert(
      approveEngRes.status === 200,
      `Manager can approve department employee access request (HTTP 200, got ${approveEngRes.status})`
    );
    assert(
      approveEngRes.body.accessRequest?.status === "approved",
      "Request status successfully updated to 'approved'"
    );

    // Manager attempting to review request from another department must be blocked with HTTP 403
    const crossReviewRes = await req(
      "PUT",
      `/api/credentials/access-requests/${finRequest._id}`,
      { status: "rejected" },
      engManagerToken
    );
    assert(
      crossReviewRes.status === 403,
      `Manager attempting cross-department review is rejected with HTTP 403 (got ${crossReviewRes.status})`
    );

    // ─────────────────────────────────────────────────────────────
    // MODULE 5: Password Sharing & Revocation
    // ─────────────────────────────────────────────────────────────
    console.log("\n--- Module 5: Password Sharing & Revocation ---");

    const sharesListRes = await req("GET", "/api/credentials/department-shares", null, engManagerToken);
    assert(sharesListRes.status === 200, "Manager receives HTTP 200 on /api/credentials/department-shares");
    assert(
      sharesListRes.body.shares.some((s) => s._id === engShare._id.toString()),
      "Manager sees department share record"
    );

    // Revoke share endpoint test
    const revokeRes = await req(
      "PATCH",
      `/api/credentials/shares/${engShare._id}/revoke`,
      null,
      engManagerToken
    );
    assert(
      revokeRes.status === 200,
      `Manager can revoke department credential share (HTTP 200, got ${revokeRes.status})`
    );
    assert(
      revokeRes.body.share?.status === "revoked",
      "Share record status updated to 'revoked'"
    );

    // Manager cannot revoke share of another department
    const finShare = await CredentialShare.create({
      credentialId: finCred._id,
      sharedByUserId: managerFin._id,
      sharedByRole: "manager",
      sharedWithUserId: employeeFin._id,
      department: "Finance",
      permission: "view_details",
      status: "active",
    });
    createdShareIds.push(finShare._id);

    const crossRevokeRes = await req(
      "PATCH",
      `/api/credentials/shares/${finShare._id}/revoke`,
      null,
      engManagerToken
    );
    assert(
      crossRevokeRes.status === 403,
      `Manager attempting cross-department share revocation is rejected with HTTP 403 (got ${crossRevokeRes.status})`
    );

    // Employee cannot revoke share
    const empRevokeRes = await req(
      "PATCH",
      `/api/credentials/shares/${finShare._id}/revoke`,
      null,
      engEmployeeToken
    );
    assert(
      empRevokeRes.status === 403,
      `Employee attempting share revocation is rejected with HTTP 403 (got ${empRevokeRes.status})`
    );

    // ─────────────────────────────────────────────────────────────
    // MODULE 6: Security Monitoring (Audit Logs & Expiry Alerts)
    // ─────────────────────────────────────────────────────────────
    console.log("\n--- Module 6: Security Monitoring ---");

    // Seed an audit log in Engineering
    const engLog = await AuditLog.create({
      userId: employeeEng._id,
      userRole: "employee",
      action: "VIEW_CREDENTIAL",
      credentialId: engCred._id,
      details: "MgrDashTest Employee viewed metadata",
      result: "success",
    });
    createdAuditLogIds.push(engLog._id);

    // Seed an audit log in Finance
    const finLog = await AuditLog.create({
      userId: employeeFin._id,
      userRole: "employee",
      action: "VIEW_CREDENTIAL",
      credentialId: finCred._id,
      details: "MgrDashTest Finance employee viewed metadata",
      result: "success",
    });
    createdAuditLogIds.push(finLog._id);

    const deptLogsRes = await req("GET", "/api/audit-logs/department", null, engManagerToken);
    assert(deptLogsRes.status === 200, "Manager receives HTTP 200 on /api/audit-logs/department");
    assert(
      deptLogsRes.body.logs.some((l) => l.details?.includes("Employee viewed metadata")),
      "Manager sees audit log from their department employee"
    );
    assert(
      !deptLogsRes.body.logs.some((l) => l.details?.includes("Finance employee viewed metadata")),
      "Manager does NOT see audit log from other departments (Finance)"
    );

    // Employee blocked from department audit log
    const empLogsRes = await req("GET", "/api/audit-logs/department", null, engEmployeeToken);
    assert(
      empLogsRes.status === 403,
      `Employee is blocked from /api/audit-logs/department with HTTP 403 (got ${empLogsRes.status})`
    );

    // Expiry alerts test
    const expiryAlertsRes = await req("GET", "/api/credentials/expiry-alerts", null, engManagerToken);
    assert(expiryAlertsRes.status === 200, "Manager receives HTTP 200 on /api/credentials/expiry-alerts");
    assert(
      Array.isArray(expiryAlertsRes.body.alerts),
      "Expiry alerts returns an array of alerts"
    );

    console.log("\n=======================================================");
    console.log(`Results: ${passed} PASSED, ${failed} FAILED`);
    console.log("=======================================================\n");

    if (failed > 0) {
      process.exitCode = 1;
    }
  } catch (err) {
    console.error("Test execution error:", err);
    process.exitCode = 1;
  } finally {
    if (server) server.close();
    if (mongoose.connection.readyState === 1) {
      if (createdShareIds.length > 0) {
        await CredentialShare.deleteMany({ _id: { $in: createdShareIds } });
      }
      if (createdAccessRequestIds.length > 0) {
        await AccessRequest.deleteMany({ _id: { $in: createdAccessRequestIds } });
      }
      if (createdCredentialIds.length > 0) {
        await Credential.deleteMany({ _id: { $in: createdCredentialIds } });
      }
      if (createdAuditLogIds.length > 0 || createdUserIds.length > 0) {
        await AuditLog.deleteMany({
          $or: [
            { _id: { $in: createdAuditLogIds } },
            { userId: { $in: createdUserIds } },
            { targetUserId: { $in: createdUserIds } },
          ],
        });
      }
      if (createdUserIds.length > 0) {
        await User.deleteMany({ _id: { $in: createdUserIds } });
      }
      console.log("🧹 Test records cleaned up safely.\n");
      await mongoose.disconnect();
    }
  }
}

runTests();
