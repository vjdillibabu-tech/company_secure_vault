/**
 * ─────────────────────────────────────────────────────────────────────────────
 * Integration & Unit Tests: Specific Employee Credential Sharing & RBAC (Phase 1)
 * ─────────────────────────────────────────────────────────────────────────────
 * Validates all requirements of Phase 1:
 * 1. Admin can share credentials they are authorized to manage.
 * 2. Manager can share only credentials belonging to their assigned department.
 * 3. Manager blocked from cross-department sharing (different credential or recipient dept).
 * 4. Employee cannot share credentials by default (HTTP 403).
 * 5. Selection of specific active employees (/api/credentials/shareable-employees).
 * 6. Permissions enforcement:
 *    - "view_details": Employee can view metadata, but blocked from reveal and OTP.
 *    - "request_reveal": Employee can view metadata and proceed with OTP reveal.
 * 7. Duplicate active shares prevention (HTTP 400).
 * 8. "Shared with Me" listing (/api/credentials/shared-with-me).
 * 9. Sharing status display (Active / Revoked).
 * 10. Audit logging: action "SHARE_CREDENTIAL", recipient, date, permission.
 * 11. Zero secret leakage: actual/encrypted passwords never exposed.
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

// Use isolated test database
const rawUri = process.env.MONGO_URI || "";
const testUri = rawUri.replace(/\/company-password-vault(\?|$)/, "/company-password-vault-test$1");
process.env.MONGO_URI = testUri;

const credentialRoute = require("../src/routes/credential");
const passwordRevealRoute = require("../src/routes/passwordReveal");
const { User, Credential, Department, CredentialShare, AuditLog } = require("../src/models");
const { encrypt } = require("../src/utils/encryption");

let server;
let baseUrl;

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    passed++;
    console.log(`  [PASS] ${message}`);
  } else {
    failed++;
    console.error(`  [FAIL] ${message}`);
  }
}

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

    const options = {
      method,
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      headers,
    };

    const clientReq = http.request(options, (res) => {
      let rawData = "";
      res.on("data", (chunk) => {
        rawData += chunk;
      });
      res.on("end", () => {
        let parsed = null;
        try {
          parsed = rawData ? JSON.parse(rawData) : null;
        } catch {
          parsed = rawData;
        }
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: parsed,
        });
      });
    });

    clientReq.on("error", reject);
    if (data) {
      clientReq.write(data);
    }
    clientReq.end();
  });
}

function makeToken(user) {
  return jwt.sign(
    {
      userId: user._id.toString(),
      role: user.role,
      department: user.department || "",
    },
    process.env.JWT_SECRET || "test-secret-key-for-vault",
    { expiresIn: "1h" }
  );
}

function makeRevealToken(user, credentialId) {
  return jwt.sign(
    {
      userId: user._id.toString(),
      credentialId: credentialId.toString(),
      purpose: "password_reveal",
      timestamp: Date.now(),
    },
    process.env.JWT_SECRET || "test-secret-key-for-vault",
    { expiresIn: "5m" }
  );
}

async function runTests() {
  try {
    console.log("\n=======================================================");
    console.log("INTEGRATION TESTS: CREDENTIAL SHARING & RBAC (PHASE 1)");
    console.log("=======================================================\n");

    const app = express();
    app.use(express.json());
    app.use("/api/credentials", credentialRoute);
    app.use("/api/auth/password-reveal", passwordRevealRoute);

    server = http.createServer(app);
    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testUri, { serverSelectionTimeoutMS: 20000 });
    }

    // Clean up test data
    await User.deleteMany({ email: /@sharing-test\.com$/ });
    await Credential.deleteMany({ credentialName: /SharingTest/ });
    await CredentialShare.deleteMany({});
    await AuditLog.deleteMany({ action: "SHARE_CREDENTIAL" });

    const passwordHash = await bcrypt.hash("Password123!", 10);

    // Create Departments
    await Department.findOneAndUpdate(
      { name: "Engineering" },
      { name: "Engineering", description: "Engineering Dept" },
      { upsert: true }
    );
    await Department.findOneAndUpdate(
      { name: "Finance" },
      { name: "Finance", description: "Finance Dept" },
      { upsert: true }
    );

    // Create Test Users
    const adminUser = await User.create({
      username: "admin_sharing_test",
      name: "Admin User",
      email: "admin@sharing-test.com",
      password: passwordHash,
      role: "admin",
      status: "active",
      department: "Management",
    });

    const managerEng = await User.create({
      username: "mng_eng_sharing_test",
      name: "Manager Eng",
      email: "mng_eng@sharing-test.com",
      password: passwordHash,
      role: "manager",
      status: "active",
      department: "Engineering",
    });

    const managerFin = await User.create({
      username: "mng_fin_sharing_test",
      name: "Manager Fin",
      email: "mng_fin@sharing-test.com",
      password: passwordHash,
      role: "manager",
      status: "active",
      department: "Finance",
    });

    const empEng1 = await User.create({
      username: "emp_eng1_sharing_test",
      name: "Alice Eng",
      email: "alice@sharing-test.com",
      password: passwordHash,
      role: "employee",
      status: "active",
      department: "Engineering",
    });

    const empEng2 = await User.create({
      username: "emp_eng2_sharing_test",
      name: "Bob Eng",
      email: "bob@sharing-test.com",
      password: passwordHash,
      role: "employee",
      status: "active",
      department: "Engineering",
    });

    const empFin = await User.create({
      username: "emp_fin_sharing_test",
      name: "Carol Fin",
      email: "carol@sharing-test.com",
      password: passwordHash,
      role: "employee",
      status: "active",
      department: "Finance",
    });

    const adminToken = makeToken(adminUser);
    const managerEngToken = makeToken(managerEng);
    const managerFinToken = makeToken(managerFin);
    const empEng1Token = makeToken(empEng1);
    const empEng2Token = makeToken(empEng2);
    const empFinToken = makeToken(empFin);

    // Create Test Credentials
    const engCred = await Credential.create({
      credentialName: "SharingTest Eng AWS",
      siteName: "SharingTest Eng AWS",
      username: "aws-admin-eng",
      encryptedPassword: encrypt("SuperSecretAWS123!"),
      category: "cloud_aws",
      environment: "development",
      accessLevel: "private",
      department: "Engineering",
      addedBy: managerEng._id,
      addedByRole: "manager",
    });

    const finCred = await Credential.create({
      credentialName: "SharingTest Fin QuickBooks",
      siteName: "SharingTest Fin QuickBooks",
      username: "qb-admin-fin",
      encryptedPassword: encrypt("SuperSecretQB123!"),
      category: "payment_billing",
      environment: "production",
      accessLevel: "private",
      department: "Finance",
      addedBy: managerFin._id,
      addedByRole: "manager",
    });

    const companyCred = await Credential.create({
      credentialName: "SharingTest Company Zoom",
      siteName: "SharingTest Company Zoom",
      username: "zoom-admin",
      encryptedPassword: encrypt("SuperSecretZoom123!"),
      category: "productivity_tools",
      environment: "production",
      accessLevel: "company",
      department: "",
      addedBy: adminUser._id,
      addedByRole: "admin",
    });

    // ─────────────────────────────────────────────────────────────────────────
    // GROUP 1: Shareable Employees Selection
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n--- Group 1: Shareable Employees Selection ---");

    const adminShareables = await req("GET", "/api/credentials/shareable-employees", null, adminToken);
    assert(adminShareables.status === 200, "Admin receives HTTP 200 on /api/credentials/shareable-employees");
    const adminEmails = (adminShareables.body.employees || []).map((e) => e.email);
    assert(
      adminEmails.includes("alice@sharing-test.com") && adminEmails.includes("carol@sharing-test.com"),
      "Admin sees active employees from all departments"
    );

    const mngShareables = await req("GET", "/api/credentials/shareable-employees", null, managerEngToken);
    assert(mngShareables.status === 200, "Manager receives HTTP 200 on /api/credentials/shareable-employees");
    const mngEmails = (mngShareables.body.employees || []).map((e) => e.email);
    assert(
      mngEmails.includes("alice@sharing-test.com") && mngEmails.includes("bob@sharing-test.com"),
      "Manager receives active employees within assigned department (Engineering)"
    );
    assert(
      !mngEmails.includes("carol@sharing-test.com"),
      "Manager is strictly isolated from employees of other departments (Finance)"
    );

    const empShareables = await req("GET", "/api/credentials/shareable-employees", null, empEng1Token);
    assert(empShareables.status === 403, "Employee is denied access to shareable employees (HTTP 403)");

    // ─────────────────────────────────────────────────────────────────────────
    // GROUP 2: Authorization & Sharing Rules
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n--- Group 2: Authorization & Sharing Rules ---");

    // Manager Eng shares with Alice Eng (permission: view_details)
    const share1 = await req(
      "POST",
      `/api/credentials/${engCred._id}/share`,
      { employeeId: empEng1._id.toString(), permission: "view_details" },
      managerEngToken
    );
    assert(share1.status === 201, "Manager Eng shares Engineering credential with Alice Eng (HTTP 201)");
    assert(share1.body.share.permission === "view_details", "Recorded sharing permission is view_details");
    assert(share1.body.share.status === "active", "Recorded sharing status is active");

    // Prevent duplicate active share
    const dupShare = await req(
      "POST",
      `/api/credentials/${engCred._id}/share`,
      { employeeId: empEng1._id.toString(), permission: "request_reveal" },
      managerEngToken
    );
    assert(dupShare.status === 400, "Duplicate active share request returns HTTP 400");
    assert(
      dupShare.body.message.includes("already actively shared"),
      "Duplicate response explains credential is already actively shared"
    );

    // Manager Eng blocked from cross-department sharing: target employee in Finance
    const crossEmpShare = await req(
      "POST",
      `/api/credentials/${engCred._id}/share`,
      { employeeId: empFin._id.toString(), permission: "request_reveal" },
      managerEngToken
    );
    assert(crossEmpShare.status === 403, "Manager Eng blocked from sharing with Finance employee (HTTP 403)");
    assert(
      crossEmpShare.body.message.includes("outside their assigned department"),
      "Cross-department recipient error message returned"
    );

    // Manager Eng blocked from cross-department sharing: credential in Finance
    const crossCredShare = await req(
      "POST",
      `/api/credentials/${finCred._id}/share`,
      { employeeId: empEng2._id.toString(), permission: "request_reveal" },
      managerEngToken
    );
    assert(crossCredShare.status === 403, "Manager Eng blocked from sharing Finance credential (HTTP 403)");

    // Employee cannot share credentials
    const empShareAttempt = await req(
      "POST",
      `/api/credentials/${engCred._id}/share`,
      { employeeId: empEng2._id.toString(), permission: "request_reveal" },
      empEng1Token
    );
    assert(empShareAttempt.status === 403, "Employee is strictly blocked from sharing credentials (HTTP 403)");

    // Admin shares company credential with Carol Fin (permission: request_reveal)
    const adminShare = await req(
      "POST",
      `/api/credentials/${companyCred._id}/share`,
      { employeeId: empFin._id.toString(), permission: "request_reveal" },
      adminToken
    );
    assert(adminShare.status === 201, "Admin shares company credential with Carol Fin (HTTP 201)");
    assert(adminShare.body.share.permission === "request_reveal", "Recorded permission is request_reveal");

    // ─────────────────────────────────────────────────────────────────────────
    // GROUP 3: Audit Logging
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n--- Group 3: Audit Logging ---");

    const auditEntry = await AuditLog.findOne({
      action: "SHARE_CREDENTIAL",
      credentialId: engCred._id,
      targetUserId: empEng1._id,
    });
    assert(auditEntry !== null, "AuditLog entry with action SHARE_CREDENTIAL was created");
    assert(auditEntry.userId.toString() === managerEng._id.toString(), "AuditLog correctly identifies sharer userId");
    assert(auditEntry.userRole === "manager", "AuditLog correctly identifies sharer role");
    assert(auditEntry.targetUserId.toString() === empEng1._id.toString(), "AuditLog correctly identifies recipient employee");
    assert(auditEntry.details.includes("view_details"), "AuditLog details record the specific sharing permission");

    // ─────────────────────────────────────────────────────────────────────────
    // GROUP 4: Permission Enforcement (view_details vs request_reveal)
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n--- Group 4: Permission Enforcement (view_details vs request_reveal) ---");

    // Alice Eng has view_details on engCred:
    const aliceGetCred = await req("GET", `/api/credentials/${engCred._id}`, null, empEng1Token);
    assert(aliceGetCred.status === 200, "Alice Eng can view credential metadata via GET /:id (HTTP 200)");
    assert(aliceGetCred.body.credential.isSharedWithMe === true, "Response marks credential as isSharedWithMe: true");
    assert(aliceGetCred.body.credential.sharePermission === "view_details", "Response provides sharePermission: view_details");

    // Alice Eng is blocked from requesting OTP for view_details credential
    const aliceOtpReq = await req(
      "POST",
      "/api/auth/password-reveal/request-otp",
      { credentialId: engCred._id.toString() },
      empEng1Token
    );
    assert(aliceOtpReq.status === 403, "Employee with view_details is BLOCKED from requesting OTP (HTTP 403)");
    assert(
      aliceOtpReq.body.message.includes("view-only access"),
      "Message explains that view-only access blocks password reveal"
    );

    // Alice Eng is blocked from verify-reveal route for view_details credential
    const fakeRevealToken = makeRevealToken(empEng1, engCred._id);
    const aliceVerifyReveal = await req(
      "POST",
      "/api/credentials/verify-reveal",
      { credentialId: engCred._id.toString(), verificationToken: fakeRevealToken },
      empEng1Token
    );
    assert(aliceVerifyReveal.status === 403, "Employee with view_details is BLOCKED from verify-reveal (HTTP 403)");

    // Carol Fin has request_reveal on companyCred:
    const carolRevealToken = makeRevealToken(empFin, companyCred._id);
    const carolVerifyReveal = await req(
      "POST",
      "/api/credentials/verify-reveal",
      { credentialId: companyCred._id.toString(), verificationToken: carolRevealToken },
      empFinToken
    );
    assert(carolVerifyReveal.status === 200, "Employee with request_reveal successfully reveals password (HTTP 200)");
    assert(carolVerifyReveal.body.password === "SuperSecretZoom123!", "Decrypted password matches original secret");

    // ─────────────────────────────────────────────────────────────────────────
    // GROUP 5: Shared with Me Listing (/api/credentials/shared-with-me)
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n--- Group 5: Shared with Me Listing ---");

    const aliceShared = await req("GET", "/api/credentials/shared-with-me", null, empEng1Token);
    assert(aliceShared.status === 200, "Alice Eng calls GET /api/credentials/shared-with-me (HTTP 200)");
    assert(aliceShared.body.credentials.length === 1, "Alice Eng has exactly 1 shared credential");
    assert(
      aliceShared.body.credentials[0]._id.toString() === engCred._id.toString(),
      "Alice Eng's shared credential is engCred"
    );
    assert(
      aliceShared.body.credentials[0].sharedBy.name === "Manager Eng",
      "Shared credential populates sharer name"
    );
    assert(
      aliceShared.body.credentials[0].sharePermission === "view_details",
      "Shared credential includes sharePermission view_details"
    );
    assert(
      aliceShared.body.credentials[0].shareStatus === "active",
      "Shared credential includes shareStatus active"
    );

    const bobShared = await req("GET", "/api/credentials/shared-with-me", null, empEng2Token);
    assert(bobShared.status === 200, "Bob Eng calls GET /api/credentials/shared-with-me (HTTP 200)");
    assert(bobShared.body.credentials.length === 0, "Bob Eng (no shares granted) sees 0 shared credentials");

    // ─────────────────────────────────────────────────────────────────────────
    // GROUP 6: Credential Shares Management (/api/credentials/:id/shares)
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n--- Group 6: Credential Shares Management ---");

    const sharesList = await req("GET", `/api/credentials/${engCred._id}/shares`, null, managerEngToken);
    assert(sharesList.status === 200, "Manager Eng retrieves shares for engCred (HTTP 200)");
    assert(sharesList.body.shares.length === 1, "Shares list contains 1 active share");
    assert(
      sharesList.body.shares[0].sharedWithUserId.email === "alice@sharing-test.com",
      "Shares list populates recipient employee details"
    );
    assert(sharesList.body.shares[0].status === "active", "Shares list displays status Active");

    const empSharesCheck = await req("GET", `/api/credentials/${engCred._id}/shares`, null, empEng1Token);
    assert(empSharesCheck.status === 403, "Employee cannot inspect credential shares list (HTTP 403)");

    // ─────────────────────────────────────────────────────────────────────────
    // GROUP 7: Zero Secret Leakage Audit
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n--- Group 7: Zero Secret Leakage Audit ---");

    const audit1 = JSON.stringify(adminShareables.body);
    const audit2 = JSON.stringify(aliceShared.body);
    const audit3 = JSON.stringify(sharesList.body);

    assert(!audit1.includes("encryptedPassword") && !audit1.includes("SuperSecret"), "Shareable employees leaks zero passwords");
    assert(!audit2.includes("encryptedPassword") && !audit2.includes("SuperSecretAWS123!"), "Shared-with-me leaks zero passwords");
    assert(!audit3.includes("encryptedPassword") && !audit3.includes("SuperSecretAWS123!"), "Shares list leaks zero passwords");

    // ─────────────────────────────────────────────────────────────────────────
    // SUMMARY
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n=======================================================");
    console.log(`RESULTS: ${passed} PASSED, ${failed} FAILED`);
    console.log("=======================================================\n");

    if (failed > 0) {
      process.exit(1);
    }
  } finally {
    if (server) {
      await new Promise((r) => server.close(r));
    }
    await User.deleteMany({ email: /@sharing-test\.com$/ });
    await Credential.deleteMany({ credentialName: /SharingTest/ });
    await CredentialShare.deleteMany({});
    await AuditLog.deleteMany({ action: "SHARE_CREDENTIAL" });
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
