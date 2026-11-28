/**
 * ────────────────────────────────────────────────────────────────
 * Employee Dashboard & Security Scoping Test Suite
 * ────────────────────────────────────────────────────────────────
 * Tests all backend aspects of the Employee Dashboard:
 * 1. Overview & Stats: Scoped exclusively to employee's accessible credentials.
 * 2. Credential Vault Scoping:
 *    - Sees only own, assigned, or shared department/team credentials.
 *    - Blocked from seeing other departments' credentials.
 *    - Never exposes encrypted password blob in listing.
 * 3. Password Reveal Flow:
 *    - Requires OTP verification to retrieve reveal token.
 *    - Blocked with HTTP 403 if attempting to reveal other department's credential.
 * 4. Access Requests:
 *    - Employee can submit access requests.
 *    - Employee sees ONLY their own access requests.
 *    - Employee is blocked from approving requests (HTTP 403).
 * 5. Admin & Manager Management APIs blocked:
 *    - GET & POST /api/departments -> HTTP 403
 *    - GET /api/teams -> HTTP 403
 *    - GET /api/auth/users -> HTTP 403
 *    - PUT /api/auth/users/:id/role -> HTTP 403
 *    - GET /api/audit-logs (admin route) -> HTTP 403
 * 6. Personal Activity Logs:
 *    - GET /api/audit-logs/my-activity -> HTTP 200 with only own audit logs.
 * 7. Profile Management:
 *    - PUT /api/auth/profile updates name/email/picture safely.
 *    - Role field is immutable (cannot elevate own role).
 *    - PUT /api/auth/change-password requires correct current password.
 * ────────────────────────────────────────────────────────────────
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
process.env.MONGO_URI = testUri;

const authRoute = require("../src/routes/auth");
const credentialRoute = require("../src/routes/credential");
const departmentRoute = require("../src/routes/department");
const teamRoute = require("../src/routes/team");
const dashboardRoute = require("../src/routes/dashboard");
const auditLogRoute = require("../src/routes/auditLog");
const passwordRevealRoute = require("../src/routes/passwordReveal");

const crypto = require("crypto");
const { User, Credential, AccessRequest, Department, Team, AuditLog } = require("../src/models");
const { encrypt } = require("../src/utils/encryption");

let server;
let baseUrl;

function req(method, endpoint, body = null, token = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, baseUrl);
    const data = body !== null && body !== undefined ? JSON.stringify(body) : null;
    const reqHeaders = {
      "Content-Type": "application/json",
      ...headers,
    };
    if (data) {
      reqHeaders["Content-Length"] = Buffer.byteLength(data);
    }
    if (token) {
      reqHeaders["Authorization"] = `Bearer ${token}`;
    }

    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method,
      headers: reqHeaders,
    };

    const r = http.request(options, (res) => {
      let chunks = "";
      res.on("data", (c) => (chunks += c));
      res.on("end", () => {
        try {
          const parsed = chunks ? JSON.parse(chunks) : {};
          resolve({ status: res.statusCode, data: parsed });
        } catch {
          resolve({ status: res.statusCode, text: chunks });
        }
      });
    });

    r.on("error", reject);
    if (data) r.write(data);
    r.end();
  });
}

function createToken(userId, email, role) {
  const secret = process.env.JWT_SECRET || "fallback-secret-key";
  return jwt.sign({ userId, email, role }, secret, { expiresIn: "1h" });
}

async function runTests() {
  console.log("\n=======================================================");
  console.log(" Running Employee Dashboard & Security Scoping Tests");
  console.log("=======================================================\n");

  await mongoose.connect(testUri);

  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoute);
  app.use("/api/auth/password-reveal", passwordRevealRoute);
  app.use("/api/credentials", credentialRoute);
  app.use("/api/departments", departmentRoute);
  app.use("/api/teams", teamRoute);
  app.use("/api/dashboard", dashboardRoute);
  app.use("/api/audit-logs", auditLogRoute);

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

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

  // Cleanup any old test records
  const TEST_PREFIX = "emp_test_";
  await User.deleteMany({ email: new RegExp(TEST_PREFIX) });
  await Credential.deleteMany({ credentialName: new RegExp(TEST_PREFIX) });
  await AccessRequest.deleteMany({ reason: new RegExp(TEST_PREFIX) });
  await Department.deleteMany({ name: new RegExp(TEST_PREFIX) });
  await AuditLog.deleteMany({ details: new RegExp(TEST_PREFIX) });

  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash("EmployeePass123!", salt);

  // 1. Create Test Users
  // Employee 1 in Engineering
  const emp1 = await User.create({
    name: "Alice Engineer",
    username: `${TEST_PREFIX}alice`,
    email: `${TEST_PREFIX}alice@example.com`,
    password: hashedPassword,
    role: "employee",
    department: "Engineering",
    status: "active",
  });
  const emp1Token = createToken(emp1._id.toString(), emp1.email, "employee");

  // Employee 2 in Marketing
  const emp2 = await User.create({
    name: "Bob Marketer",
    username: `${TEST_PREFIX}bob`,
    email: `${TEST_PREFIX}bob@example.com`,
    password: hashedPassword,
    role: "employee",
    department: "Marketing",
    status: "active",
  });
  const emp2Token = createToken(emp2._id.toString(), emp2.email, "employee");

  // Admin user
  const admin = await User.create({
    name: "Charlie Admin",
    username: `${TEST_PREFIX}charlie`,
    email: `${TEST_PREFIX}admin@example.com`,
    password: hashedPassword,
    role: "admin",
    status: "active",
  });
  const adminToken = createToken(admin._id.toString(), admin.email, "admin");

  // 2. Create Test Credentials
  // Cred 1: Engineering department credential
  const credEng = await Credential.create({
    credentialName: `${TEST_PREFIX}EngDatabase`,
    siteName: "Internal Postgres",
    username: "db_user",
    encryptedPassword: encrypt("EngSecretPassword123!"),
    category: "database",
    environment: "development",
    accessLevel: "department",
    department: "Engineering",
    addedBy: admin._id,
    addedByRole: "admin",
  });

  // Cred 2: Marketing department credential
  const credMkt = await Credential.create({
    credentialName: `${TEST_PREFIX}MarketingHub`,
    siteName: "HubSpot",
    username: "mkt_user",
    encryptedPassword: encrypt("MktSecretPassword123!"),
    category: "saas_company_tools",
    environment: "production",
    accessLevel: "department",
    department: "Marketing",
    addedBy: admin._id,
    addedByRole: "admin",
  });

  // Cred 3: Personal credential added by Alice
  const credAlice = await Credential.create({
    credentialName: `${TEST_PREFIX}AlicePersonal`,
    siteName: "Docker Hub",
    username: "alice_dock",
    encryptedPassword: encrypt("DockerSecret123!"),
    category: "development",
    environment: "development",
    accessLevel: "private",
    department: "Engineering",
    addedBy: emp1._id,
    addedByRole: "employee",
  });

  try {
    // ══════════════════════════════════════════════════════════════════
    // GROUP 1: Overview & Stats Scoping
    // ══════════════════════════════════════════════════════════════════
    console.log("--- Group 1: Overview & Stats Scoping ---");
    {
      const res = await req("GET", "/api/dashboard/stats", null, emp1Token);
      assert(res.status === 200, "GET /api/dashboard/stats returns HTTP 200 for Employee");
      assert(res.data.overview?.secrets !== undefined, "Returns secrets/credentials count for Employee");
      assert(res.data.isAdmin === false, "Identifies user as non-admin");
      assert(res.data.departmentsSummary?.length === 0, "Does NOT expose admin department breakdown to Employee (empty array)");
      assert(res.data.overview?.pendingApprovals === 0, "Does NOT expose pendingApprovals to Employee (0 for non-admin)");
    }

    // ══════════════════════════════════════════════════════════════════
    // GROUP 2: Credential Vault Data Scoping & Security
    // ══════════════════════════════════════════════════════════════════
    console.log("\n--- Group 2: Credential Vault Scoping ---");
    {
      const res = await req("GET", "/api/credentials", null, emp1Token);
      assert(res.status === 200, "GET /api/credentials returns HTTP 200 for Employee");
      const creds = res.data.credentials || [];

      const hasEngCred = creds.some((c) => c.credentialName === `${TEST_PREFIX}EngDatabase`);
      const hasAliceCred = creds.some((c) => c.credentialName === `${TEST_PREFIX}AlicePersonal`);
      const hasMktCred = creds.some((c) => c.credentialName === `${TEST_PREFIX}MarketingHub`);

      assert(hasEngCred, "Employee can access shared department credential (Engineering)");
      assert(hasAliceCred, "Employee can access own created credential");
      assert(!hasMktCred, "Employee CANNOT see other department credential (Marketing)");

      // Check no encrypted passwords exposed in list
      const exposesBlob = creds.some((c) => c.encryptedPassword !== undefined);
      assert(!exposesBlob, "GET /api/credentials does NOT expose encryptedPassword blob in listing");
    }

    // ══════════════════════════════════════════════════════════════════
    // GROUP 3: Password Reveal Flow with OTP
    // ══════════════════════════════════════════════════════════════════
    console.log("\n--- Group 3: Password Reveal Flow & RBAC ---");
    {
      // 3.1: Attempt to request reveal OTP for Marketing credential as Engineering employee
      const blockedOtp = await req(
        "POST",
        "/api/auth/password-reveal/request-otp",
        { credentialId: credMkt._id.toString() },
        emp1Token
      );
      assert(
        blockedOtp.status === 403,
        "Employee blocked (HTTP 403) from requesting reveal OTP for another department's credential"
      );

      // 3.2: Request reveal OTP for accessible Engineering credential
      const allowedOtp = await req(
        "POST",
        "/api/auth/password-reveal/request-otp",
        { credentialId: credEng._id.toString() },
        emp1Token
      );
      assert(
        allowedOtp.status === 200,
        "Employee can request reveal OTP for accessible department credential (HTTP 200)"
      );

      // 3.3: Complete reveal by setting valid OTP hash in DB directly (mocking email delivery)
      const testCode = "654321";
      const sha256Hash = crypto.createHash("sha256").update(testCode).digest("hex");
      await User.updateOne(
        { _id: emp1._id },
        {
          $set: {
            "passwordRevealOTP.codeHash": sha256Hash,
            "passwordRevealOTP.expiresAt": new Date(Date.now() + 5 * 60 * 1000),
            "passwordRevealOTP.credentialId": credEng._id.toString(),
            "passwordRevealOTP.attempts": 0,
            "passwordRevealOTP.used": false,
          },
        }
      );

      // Verify reveal OTP
      const verifyRes = await req(
        "POST",
        "/api/auth/password-reveal/verify-otp",
        { code: testCode, credentialId: credEng._id.toString() },
        emp1Token
      );
      if (verifyRes.status !== 200) {
        console.log("DEBUG verifyRes:", verifyRes);
      }
      assert(verifyRes.status === 200, "OTP verification succeeds (HTTP 200) and returns revealToken");
      const revealToken = verifyRes.data.revealToken;
      assert(typeof revealToken === "string" && revealToken.length > 20, "Valid reveal token returned");

      // Reveal decrypted password
      const revealRes = await req(
        "GET",
        `/api/auth/password-reveal/${credEng._id}/reveal`,
        null,
        emp1Token,
        { "x-reveal-token": revealToken }
      );
      assert(revealRes.status === 200, "Password revealed successfully (HTTP 200)");
      assert(revealRes.data.password === "EngSecretPassword123!", "Reveals correct decrypted plaintext password");
    }

    // ══════════════════════════════════════════════════════════════════
    // GROUP 4: Access Requests Submission & Scoping
    // ══════════════════════════════════════════════════════════════════
    console.log("\n--- Group 4: Access Requests Submission & Scoping ---");
    let accessRequestId;
    {
      // 4.1: Submit access request
      const createRes = await req(
        "POST",
        "/api/credentials/access-request",
        {
          requestType: "production_credential",
          category: "production",
          resourceName: `${TEST_PREFIX}ProdRedisCluster`,
          reason: `${TEST_PREFIX}Need access to debug cache replication lag`,
        },
        emp1Token
      );
      assert(createRes.status === 201, "Employee can submit access request (HTTP 201)");
      accessRequestId = createRes.data.accessRequest?._id;
      assert(accessRequestId !== undefined, "Access request ID returned");

      // 4.2: List access requests as Alice
      const aliceListRes = await req("GET", "/api/credentials/access-requests", null, emp1Token);
      assert(aliceListRes.status === 200, "GET /api/credentials/access-requests returns HTTP 200");
      const aliceRequests = aliceListRes.data.accessRequests || [];
      const hasAliceReq = aliceRequests.some((r) => r.resourceName === `${TEST_PREFIX}ProdRedisCluster`);
      assert(hasAliceReq, "Alice can see her submitted access request");

      // 4.3: List access requests as Bob (Employee 2) - should NOT see Alice's request
      const bobListRes = await req("GET", "/api/credentials/access-requests", null, emp2Token);
      const bobRequests = bobListRes.data.accessRequests || [];
      const bobSeesAliceReq = bobRequests.some((r) => r.resourceName === `${TEST_PREFIX}ProdRedisCluster`);
      assert(!bobSeesAliceReq, "Bob CANNOT see Alice's access request (scoped strictly to requester)");

      // 4.4: Employee attempts to approve access request -> HTTP 403
      const empApproveRes = await req(
        "PUT",
        `/api/credentials/access-requests/${accessRequestId}`,
        { status: "approved" },
        emp1Token
      );
      assert(empApproveRes.status === 403, "Employee is BLOCKED from approving access request (HTTP 403)");
    }

    // ══════════════════════════════════════════════════════════════════
    // GROUP 5: Block Admin & Manager Management APIs for Employee
    // ══════════════════════════════════════════════════════════════════
    console.log("\n--- Group 5: Block Restricted Admin/Manager APIs for Employee ---");
    {
      // 5.1: Departments
      const deptListRes = await req("GET", "/api/departments", null, emp1Token);
      assert(deptListRes.status === 403, "GET /api/departments blocked for Employee (HTTP 403)");

      const deptCreateRes = await req("POST", "/api/departments", { name: `${TEST_PREFIX}HackedDept` }, emp1Token);
      assert(deptCreateRes.status === 403, "POST /api/departments blocked for Employee (HTTP 403)");

      // 5.2: Teams
      const teamListRes = await req("GET", "/api/teams", null, emp1Token);
      assert(teamListRes.status === 403, "GET /api/teams blocked for Employee (HTTP 403)");

      // 5.3: Users list & role elevation
      const usersListRes = await req("GET", "/api/auth/users", null, emp1Token);
      assert(usersListRes.status === 403, "GET /api/auth/users blocked for Employee (HTTP 403)");

      const roleElevateRes = await req(
        "PUT",
        `/api/auth/users/${emp1._id}/role`,
        { role: "admin" },
        emp1Token
      );
      assert(roleElevateRes.status === 403, "PUT /api/auth/users/:id/role blocked for Employee (HTTP 403)");

      // 5.4: Admin Audit Log
      const auditLogRes = await req("GET", "/api/audit-logs", null, emp1Token);
      assert(auditLogRes.status === 403, "GET /api/audit-logs (admin route) blocked for Employee (HTTP 403)");
    }

    // ══════════════════════════════════════════════════════════════════
    // GROUP 6: Personal Activity Logs Scoping
    // ══════════════════════════════════════════════════════════════════
    console.log("\n--- Group 6: Personal Activity Logs Scoping ---");
    {
      // Create test audit log for Alice and Bob
      await AuditLog.create({
        userId: emp1._id,
        userRole: "employee",
        action: "VIEW_CREDENTIAL",
        details: `${TEST_PREFIX}Alice viewed engineering database`,
        result: "success",
      });

      await AuditLog.create({
        userId: emp2._id,
        userRole: "employee",
        action: "LOGIN",
        details: `${TEST_PREFIX}Bob signed in from workstation`,
        result: "success",
      });

      const res = await req("GET", "/api/audit-logs/my-activity", null, emp1Token);
      assert(res.status === 200, "GET /api/audit-logs/my-activity returns HTTP 200 for Employee");
      const logs = res.data.logs || [];

      const hasAliceLog = logs.some((l) => l.details === `${TEST_PREFIX}Alice viewed engineering database`);
      const hasBobLog = logs.some((l) => l.details === `${TEST_PREFIX}Bob signed in from workstation`);

      assert(hasAliceLog, "Employee receives their own audit activity");
      assert(!hasBobLog, "Employee CANNOT see another user's audit activity (strict userId filter)");
    }

    // ══════════════════════════════════════════════════════════════════
    // GROUP 7: Profile Management & Role Immutability
    // ══════════════════════════════════════════════════════════════════
    console.log("\n--- Group 7: Profile Management & Security ---");
    {
      // 7.1: Update permitted profile fields
      const updateRes = await req(
        "PUT",
        "/api/auth/profile",
        {
          name: "Alice E. Updated",
          email: `${TEST_PREFIX}alice_new@example.com`,
          role: "admin", // Malicious attempt to elevate role
        },
        emp1Token
      );
      assert(updateRes.status === 200, "PUT /api/auth/profile returns HTTP 200 for valid update");
      assert(updateRes.data.user?.name === "Alice E. Updated", "Profile name updated correctly");
      assert(updateRes.data.user?.role === "employee", "Role remains 'employee' (role tampering ignored)");

      // Verify in database directly
      const refreshedAlice = await User.findById(emp1._id);
      assert(refreshedAlice.role === "employee", "Database role remains 'employee' — elevation blocked");

      // 7.2: Password change verification
      const badPassRes = await req(
        "PUT",
        "/api/auth/change-password",
        { currentPassword: "WrongPassword!", newPassword: "NewSecretPassword123!" },
        emp1Token
      );
      assert(badPassRes.status === 403, "Incorrect current password rejected with HTTP 403");

      const goodPassRes = await req(
        "PUT",
        "/api/auth/change-password",
        { currentPassword: "EmployeePass123!", newPassword: "NewSecretPassword123!" },
        emp1Token
      );
      assert(goodPassRes.status === 200, "Valid password change succeeds with HTTP 200");
    }

  } finally {
    // Clean up test records
    await User.deleteMany({ email: new RegExp(TEST_PREFIX) });
    await Credential.deleteMany({ credentialName: new RegExp(TEST_PREFIX) });
    await AccessRequest.deleteMany({ reason: new RegExp(TEST_PREFIX) });
    await Department.deleteMany({ name: new RegExp(TEST_PREFIX) });
    await AuditLog.deleteMany({ details: new RegExp(TEST_PREFIX) });

    if (server) {
      server.close();
    }
    await mongoose.disconnect();
  }

  console.log("\n=======================================================");
  console.log(` Results: ${passed} PASSED, ${failed} FAILED`);
  console.log("=======================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
