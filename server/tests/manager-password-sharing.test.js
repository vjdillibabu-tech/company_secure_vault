/**
 * ─────────────────────────────────────────────────────────────────────────────
 * Test Suite: Manager Password Sharing & Department-Level Authorization
 * ─────────────────────────────────────────────────────────────────────────────
 * Validates:
 * 1. Manager fetches /api/credentials/department-shares:
 *    - Returns direct employee shares (scope: Direct Employee)
 *    - Returns department-wide credentials (scope: Department-wide)
 *    - Accurately identifies permissions (request_reveal vs view_details)
 *    - Accurately marks status (active, revoked, expired)
 * 2. Manager shares credential with department employee (POST /api/credentials/:id/share)
 * 3. Manager revokes active share (PATCH /api/credentials/shares/:id/revoke)
 * 4. Cross-department isolation (Manager B cannot see or revoke Manager A's shares)
 * 5. Passwords never exposed in sharing endpoints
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
  console.error("FATAL: Failed to target isolated test database 'company-password-vault-test'. Aborting.", err.message);
  process.exit(1);
}
process.env.MONGO_URI = testUri;

if (!process.env.JWT_SECRET) {
  console.error("FATAL: JWT_SECRET environment variable is missing. Aborting.");
  process.exit(1);
}

const credentialRoute = require("../src/routes/credential");
const { User, Credential, CredentialShare, Department, AuditLog } = require("../src/models");
const { encrypt } = require("../src/utils/encryption");

let server;
let baseUrl;

function req(method, endpoint, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, baseUrl);
    const headers = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const request = http.request(
      url,
      {
        method,
        headers,
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          let parsed;
          try {
            parsed = JSON.parse(data);
          } catch {
            parsed = data;
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      }
    );
    request.on("error", reject);
    if (body) request.write(JSON.stringify(body));
    request.end();
  });
}

function makeToken(user) {
  return jwt.sign(
    {
      userId: user._id.toString(),
      email: user.email,
      role: user.role,
      department: user.department || "",
    },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
}

let testDeptA, testDeptB;
let adminUser;
let managerA, employeeA1, employeeA2;
let managerB, employeeB1;
let credA1, credA2DeptWide, credA3Expired, credB1;
let tokenMgrA, tokenMgrB, tokenEmpA1;

async function setup() {
  await mongoose.connect(process.env.MONGO_URI);

  // Setup express test app
  const app = express();
  app.use(express.json());
  app.use("/api/credentials", credentialRoute);

  server = http.createServer(app);
  await new Promise((res) => server.listen(0, res));
  baseUrl = `http://localhost:${server.address().port}`;

  const ts = Date.now();
  const pwd = await bcrypt.hash("Password123!", 10);

  adminUser = await User.create({
    username: `admin_${ts}`,
    name: "Admin User",
    email: `admin_${ts}@vault.com`,
    password: pwd,
    role: "super_admin",
    status: "active",
  });

  // Create Departments
  testDeptA = await Department.create({
    name: `DeptA_${ts}`,
    description: "Department A for sharing test",
    createdBy: adminUser._id,
  });
  testDeptB = await Department.create({
    name: `DeptB_${ts}`,
    description: "Department B for sharing test",
    createdBy: adminUser._id,
  });

  // Manager A & Employees in Dept A
  managerA = await User.create({
    username: `mgra_${ts}`,
    name: "Manager Alpha",
    email: `mgra_${ts}@vault.com`,
    password: pwd,
    role: "manager",
    department: testDeptA.name,
    status: "active",
  });
  testDeptA.managerId = managerA._id;
  await testDeptA.save();

  employeeA1 = await User.create({
    username: `empa1_${ts}`,
    name: "Employee Alpha One",
    email: `empa1_${ts}@vault.com`,
    password: pwd,
    role: "employee",
    department: testDeptA.name,
    status: "active",
  });

  employeeA2 = await User.create({
    username: `empa2_${ts}`,
    name: "Employee Alpha Two",
    email: `empa2_${ts}@vault.com`,
    password: pwd,
    role: "employee",
    department: testDeptA.name,
    status: "active",
  });

  // Manager B & Employee in Dept B
  managerB = await User.create({
    username: `mgrb_${ts}`,
    name: "Manager Beta",
    email: `mgrb_${ts}@vault.com`,
    password: pwd,
    role: "manager",
    department: testDeptB.name,
    status: "active",
  });
  testDeptB.managerId = managerB._id;
  await testDeptB.save();

  employeeB1 = await User.create({
    username: `empb1_${ts}`,
    name: "Employee Beta One",
    email: `empb1_${ts}@vault.com`,
    password: pwd,
    role: "employee",
    department: testDeptB.name,
    status: "active",
  });

  // Create Credentials
  const encSecret = encrypt("AlphaSecret123!");
  credA1 = await Credential.create({
    credentialName: `Alpha Team Tool ${ts}`,
    siteName: "https://alpha.internal",
    username: "alpha_user",
    encryptedPassword: encSecret,
    category: "internal_portal",
    accessLevel: "team_members",
    department: testDeptA.name,
    addedBy: managerA._id,
    addedByRole: "manager",
  });

  credA2DeptWide = await Credential.create({
    credentialName: `Alpha Dept Wide ${ts}`,
    siteName: "https://alpha-dept.internal",
    username: "dept_user",
    encryptedPassword: encSecret,
    category: "team_saas",
    accessLevel: "department",
    department: testDeptA.name,
    addedBy: managerA._id,
    addedByRole: "manager",
  });

  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  credA3Expired = await Credential.create({
    credentialName: `Alpha Expired Cred ${ts}`,
    siteName: "https://alpha-expired.internal",
    username: "expired_user",
    encryptedPassword: encSecret,
    category: "server",
    accessLevel: "team_members",
    department: testDeptA.name,
    addedBy: managerA._id,
    addedByRole: "manager",
    passwordExpiresAt: yesterday,
  });

  credB1 = await Credential.create({
    credentialName: `Beta Cred ${ts}`,
    siteName: "https://beta.internal",
    username: "beta_user",
    encryptedPassword: encSecret,
    category: "database",
    accessLevel: "team_members",
    department: testDeptB.name,
    addedBy: managerB._id,
    addedByRole: "manager",
  });

  tokenMgrA = makeToken(managerA);
  tokenMgrB = makeToken(managerB);
  tokenEmpA1 = makeToken(employeeA1);
}

async function teardown() {
  if (server) await new Promise((res) => server.close(res));
  if (testDeptA) {
    await User.deleteMany({
      _id: { $in: [adminUser?._id, managerA._id, employeeA1._id, employeeA2._id, managerB._id, employeeB1._id] },
    });
    await Credential.deleteMany({
      _id: { $in: [credA1._id, credA2DeptWide._id, credA3Expired._id, credB1._id] },
    });
    await CredentialShare.deleteMany({
      $or: [
        { sharedByUserId: { $in: [managerA._id, managerB._id] } },
        { sharedWithUserId: { $in: [employeeA1._id, employeeA2._id, employeeB1._id] } },
      ],
    });
    await Department.deleteMany({ _id: { $in: [testDeptA._id, testDeptB._id] } });
  }
  await mongoose.disconnect();
}

async function runTests() {
  console.log("=== STARTING MANAGER PASSWORD SHARING TESTS ===");
  await setup();

  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`  ✓ PASS: ${message}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${message}`);
      failed++;
    }
  }

  try {
    // ── TEST 1: Initial state shows Department-Wide share ──
    console.log("\nTest 1: Manager A views initial department shares");
    const res1 = await req("GET", "/api/credentials/department-shares", null, tokenMgrA);
    assert(res1.status === 200, "Status is 200");
    const deptWideShares = res1.body.shares.filter((s) => s.sharingScope === "Department-wide");
    assert(deptWideShares.length >= 1, "Department-wide credential is listed as Department-wide share");
    assert(deptWideShares[0].isDepartmentWide === true, "isDepartmentWide flag is true");
    assert(deptWideShares[0].canRevoke === false, "Department-wide share cannot be revoked via single-share revoke");

    // ── TEST 2: Manager A shares credA1 with employeeA1 (request_reveal) ──
    console.log("\nTest 2: Manager A shares credA1 with Employee A1 (request_reveal)");
    const res2 = await req(
      "POST",
      `/api/credentials/${credA1._id}/share`,
      { employeeId: employeeA1._id.toString(), permission: "request_reveal" },
      tokenMgrA
    );
    assert(res2.status === 201, "Status is 201 Created");
    assert(res2.body.share.permission === "request_reveal", "Permission is request_reveal");

    // ── TEST 3: Manager A shares credA3Expired with employeeA2 (view_details) ──
    console.log("\nTest 3: Manager A shares expired cred with Employee A2 (view_details)");
    const res3 = await req(
      "POST",
      `/api/credentials/${credA3Expired._id}/share`,
      { employeeId: employeeA2._id.toString(), permission: "view_details" },
      tokenMgrA
    );
    assert(res3.status === 201, "Status is 201 Created");

    // ── TEST 4: Manager A fetches department shares again ──
    console.log("\nTest 4: Manager A fetches updated department shares");
    const res4 = await req("GET", "/api/credentials/department-shares", null, tokenMgrA);
    assert(res4.status === 200, "Status is 200");

    const directShare1 = res4.body.shares.find((s) => s.credentialId?._id === credA1._id.toString());
    assert(!!directShare1, "Direct share 1 is present");
    assert(directShare1.sharingScope === "Direct Employee", "Scope is 'Direct Employee'");
    assert(directShare1.permission === "request_reveal", "Permission is 'request_reveal'");
    assert(directShare1.status === "active", "Status is 'active'");
    assert(directShare1.sharedWithUserId?.name === employeeA1.name, "Recipient matches Employee A1");
    assert(directShare1.canRevoke === true, "canRevoke is true for active share");

    const expiredShare = res4.body.shares.find((s) => s.credentialId?._id === credA3Expired._id.toString());
    assert(!!expiredShare, "Expired share is present");
    assert(expiredShare.status === "expired", "Expired share has effective status 'expired'");
    assert(expiredShare.permission === "view_details", "Permission is 'view_details'");

    // ── TEST 5: Passwords are NEVER exposed ──
    console.log("\nTest 5: Verify encryptedPassword / raw passwords are not exposed");
    const exposedPassword = res4.body.shares.some(
      (s) => s.credentialId?.encryptedPassword || s.credentialId?.password
    );
    assert(!exposedPassword, "Passwords and encrypted blobs are not exposed in shares list");

    // ── TEST 6: Manager A revokes directShare1 ──
    console.log("\nTest 6: Manager A revokes active direct share");
    const res6 = await req("PATCH", `/api/credentials/shares/${directShare1._id}/revoke`, null, tokenMgrA);
    assert(res6.status === 200, "Status is 200 Revoked");
    assert(res6.body.status === "revoked", "Body status is 'revoked'");

    // Re-fetch to verify updated status
    const res6Check = await req("GET", "/api/credentials/department-shares", null, tokenMgrA);
    const revokedShare = res6Check.body.shares.find((s) => s._id === directShare1._id.toString());
    assert(revokedShare.status === "revoked", "Share status is now 'revoked'");
    assert(revokedShare.canRevoke === false, "canRevoke is false for revoked share");

    // Cannot revoke again
    const res6Again = await req("PATCH", `/api/credentials/shares/${directShare1._id}/revoke`, null, tokenMgrA);
    assert(res6Again.status === 400, "Cannot revoke already revoked share (400)");

    // ── TEST 7: Cross-department isolation ──
    console.log("\nTest 7: Cross-Department Isolation");
    // Manager B shares credB1 with employeeB1
    const res7Share = await req(
      "POST",
      `/api/credentials/${credB1._id}/share`,
      { employeeId: employeeB1._id.toString(), permission: "request_reveal" },
      tokenMgrB
    );
    assert(res7Share.status === 201, "Manager B shared credB1 with Employee B1");
    const shareBId = res7Share.body.share._id;

    // Manager A cannot see Manager B's share
    const res7ListA = await req("GET", "/api/credentials/department-shares", null, tokenMgrA);
    const leakInA = res7ListA.body.shares.some((s) => s._id === shareBId);
    assert(!leakInA, "Manager A CANNOT see Manager B's share");

    // Manager A cannot revoke Manager B's share
    const res7RevokeIllegal = await req("PATCH", `/api/credentials/shares/${shareBId}/revoke`, null, tokenMgrA);
    assert(res7RevokeIllegal.status === 403, "Manager A rejected (403) from revoking Manager B's share");

    // Manager B cannot see Manager A's shares
    const res7ListB = await req("GET", "/api/credentials/department-shares", null, tokenMgrB);
    const leakInB = res7ListB.body.shares.some((s) => s._id === directShare1._id.toString());
    assert(!leakInB, "Manager B CANNOT see Manager A's shares");

    // ── TEST 8: Employee cannot access /department-shares ──
    console.log("\nTest 8: Employee role rejected from /department-shares");
    const res8 = await req("GET", "/api/credentials/department-shares", null, tokenEmpA1);
    assert(res8.status === 403, "Employee receives 403 Forbidden");

  } finally {
    await teardown();
  }

  console.log(`\n=== TEST RESULTS: ${passed} PASSED, ${failed} FAILED ===\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test execution error:", err);
  process.exit(1);
});
