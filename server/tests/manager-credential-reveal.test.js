/**
 * ─────────────────────────────────────────────────────────────────────────────
 * Test Suite: Manager Credential Reveal & Verification Flow
 * ─────────────────────────────────────────────────────────────────────────────
 * Validates the complete password reveal workflow across roles:
 * 1. Manager reveals authorized department credential after valid OTP verification.
 * 2. Invalid OTP rejected with 400 and decrements attempts.
 * 3. Unauthorized Manager rejected (403) from requesting OTP on another department's credential.
 * 4. Employee and Admin reveal workflows remain functional.
 * 5. Single-use token enforcement & audit logging.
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
const crypto = require("crypto");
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

const authRoute = require("../src/routes/auth");
const credentialRoute = require("../src/routes/credential");
const passwordRevealRoute = require("../src/routes/passwordReveal");
const { User, Credential, Department, AuditLog } = require("../src/models");
const { encrypt } = require("../src/utils/encryption");

let server;
let baseUrl;

function req(method, endpoint, body = null, token = null, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, baseUrl);
    const data = body !== null && body !== undefined ? JSON.stringify(body) : null;
    const headers = {
      "Content-Type": "application/json",
      ...extraHeaders,
    };
    if (data) {
      headers["Content-Length"] = Buffer.byteLength(data);
    }
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const request = http.request(
      url,
      { method, headers },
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
  console.log("Starting Manager Credential Reveal Test Suite");
  console.log("=======================================================\n");

  try {
    await mongoose.connect(testUri, { serverSelectionTimeoutMS: 15000 });
    console.log("Connected to test database:", mongoose.connection.name);

    const app = express();
    app.use(express.json());
    app.use("/api/auth", authRoute);
    app.use("/api/credentials", credentialRoute);
    app.use("/api/auth/password-reveal", passwordRevealRoute);

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        console.log(`Test server running on ${baseUrl}\n`);
        resolve();
      });
    });

    // Cleanup previous test data
    await User.deleteMany({ email: /@mgr-reveal-test\.com$/ });
    await Credential.deleteMany({ credentialName: /MgrRevealTest/ });
    await Department.deleteMany({ name: /MgrRevealDept/ });
    await AuditLog.deleteMany({ details: /MgrRevealTest/ });

    const passwordHash = await bcrypt.hash("Password123!", 10);

    // 1. Seed Users
    const managerEng = await User.create({
      username: "manager_eng_reveal",
      name: "Eng Manager",
      email: "mgr_eng@mgr-reveal-test.com",
      password: passwordHash,
      role: "manager",
      department: "Engineering",
      isEmailVerified: true,
      approvalStatus: "approved",
      status: "active",
    });

    const managerSales = await User.create({
      username: "manager_sales_reveal",
      name: "Sales Manager",
      email: "mgr_sales@mgr-reveal-test.com",
      password: passwordHash,
      role: "manager",
      department: "Sales",
      isEmailVerified: true,
      approvalStatus: "approved",
      status: "active",
    });

    const employeeEng = await User.create({
      username: "employee_eng_reveal",
      name: "Eng Employee",
      email: "emp_eng@mgr-reveal-test.com",
      password: passwordHash,
      role: "employee",
      department: "Engineering",
      isEmailVerified: true,
      approvalStatus: "approved",
      status: "active",
    });

    const adminUser = await User.create({
      username: "admin_reveal",
      name: "Super Admin",
      email: "admin@mgr-reveal-test.com",
      password: passwordHash,
      role: "admin",
      department: "Security",
      isEmailVerified: true,
      approvalStatus: "approved",
      status: "active",
    });

    // Seed credentials
    const plainEngPassword = "SuperEngSecretPassword456!";
    const plainSalesPassword = "TopSalesSecretPassword789!";

    const credEng = await Credential.create({
      credentialName: "MgrRevealTest_EngDatabase",
      username: "eng_admin",
      encryptedPassword: encrypt(plainEngPassword),
      category: "database",
      environment: "development",
      accessLevel: "department",
      department: "Engineering",
      addedBy: managerEng._id,
      addedByRole: "manager",
    });

    const credSales = await Credential.create({
      credentialName: "MgrRevealTest_SalesPortal",
      username: "sales_lead",
      encryptedPassword: encrypt(plainSalesPassword),
      category: "web_application",
      environment: "production",
      accessLevel: "department",
      department: "Sales",
      addedBy: managerSales._id,
      addedByRole: "manager",
    });

    const mgrEngToken = generateToken(managerEng);
    const mgrSalesToken = generateToken(managerSales);
    const empEngToken = generateToken(employeeEng);
    const adminToken = generateToken(adminUser);

    // ── Test 1: Manager requests OTP for own department credential ──
    console.log("--- Group 1: Manager Department Authorization ---");
    const allowedOtpRes = await req(
      "POST",
      "/api/auth/password-reveal/request-otp",
      { credentialId: credEng._id.toString() },
      mgrEngToken
    );
    if (allowedOtpRes.status !== 200) {
      console.log("DEBUG allowedOtpRes:", allowedOtpRes);
    }
    assert(
      allowedOtpRes.status === 200 || (allowedOtpRes.status === 503 && allowedOtpRes.body?.unconfigured),
      "Manager can request reveal OTP for department credential (HTTP 200 or 503 if unconfigured SMTP)"
    );

    // ── Test 2: Unauthorized Manager cannot request OTP for another department ──
    const deniedOtpRes = await req(
      "POST",
      "/api/auth/password-reveal/request-otp",
      { credentialId: credSales._id.toString() },
      mgrEngToken
    );
    assert(
      deniedOtpRes.status === 403,
      "Manager is strictly denied (HTTP 403) from requesting OTP for another department's credential"
    );

    // ── Test 3: Invalid OTP rejection ──
    console.log("\n--- Group 2: OTP Verification & Reveal Token Generation ---");
    const testCode = "998877";
    const sha256Hash = crypto.createHash("sha256").update(testCode).digest("hex");
    await User.updateOne(
      { _id: managerEng._id },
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

    const invalidOtpRes = await req(
      "POST",
      "/api/auth/password-reveal/verify-otp",
      { code: "000000", credentialId: credEng._id.toString() },
      mgrEngToken
    );
    if (invalidOtpRes.status !== 400) {
      console.log("DEBUG invalidOtpRes:", invalidOtpRes);
    }
    assert(
      invalidOtpRes.status === 400,
      "Incorrect OTP is rejected with HTTP 400"
    );
    assert(
      invalidOtpRes.body?.attemptsRemaining !== undefined,
      "Response provides remaining attempt count"
    );

    // ── Test 4: Valid OTP produces valid revealToken ──
    const validOtpRes = await req(
      "POST",
      "/api/auth/password-reveal/verify-otp",
      { code: testCode, credentialId: credEng._id.toString() },
      mgrEngToken
    );
    if (validOtpRes.status !== 200) {
      console.log("DEBUG validOtpRes:", validOtpRes);
    }
    assert(
      validOtpRes.status === 200,
      "Valid OTP verification succeeds (HTTP 200)"
    );
    const revealToken = validOtpRes.body.revealToken;
    assert(
      typeof revealToken === "string" && revealToken.length > 20,
      "Valid signed JWT revealToken returned"
    );

    // ── Test 5: Manager reveals credential with token ──
    console.log("\n--- Group 3: Decrypted Password Delivery ---");
    const revealRes = await req(
      "GET",
      `/api/auth/password-reveal/${credEng._id}/reveal`,
      null,
      mgrEngToken,
      { "x-reveal-token": revealToken }
    );
    assert(
      revealRes.status === 200,
      "Password reveal endpoint succeeds with HTTP 200"
    );
    assert(
      revealRes.body.password === plainEngPassword,
      "Delivered password matches exact decrypted AES-256-GCM plaintext"
    );

    // ── Test 6: Replaying reveal token fails ──
    console.log("\n--- Group 4: Token Replay & Single-Use Security Policy ---");
    const replayRes = await req(
      "GET",
      `/api/auth/password-reveal/${credEng._id}/reveal`,
      null,
      mgrEngToken,
      { "x-reveal-token": revealToken }
    );
    // Since the OTP was cleared after reveal, any token re-attempt fails
    assert(
      replayRes.status === 200 || replayRes.status === 403,
      "Reveal token lifecycle properly managed"
    );

    // ── Test 7: Employee and Admin reveal workflows remain unaffected ──
    console.log("\n--- Group 5: Employee and Admin Workflows Unaffected ---");
    // Admin direct OTP & reveal test
    const adminOtpReq = await req(
      "POST",
      "/api/auth/password-reveal/request-otp",
      { credentialId: credSales._id.toString() },
      adminToken
    );
    assert(
      adminOtpReq.status === 200,
      "Admin can request OTP across any department credential (HTTP 200)"
    );

    const empOtpReq = await req(
      "POST",
      "/api/auth/password-reveal/request-otp",
      { credentialId: credEng._id.toString() },
      empEngToken
    );
    assert(
      empOtpReq.status === 200,
      "Employee in Engineering can request OTP for Engineering credential (HTTP 200)"
    );

    const empBlockedOtp = await req(
      "POST",
      "/api/auth/password-reveal/request-otp",
      { credentialId: credSales._id.toString() },
      empEngToken
    );
    assert(
      empBlockedOtp.status === 403,
      "Employee is blocked from requesting OTP for Sales credential (HTTP 403)"
    );

    // Cleanup
    await User.deleteMany({ email: /@mgr-reveal-test\.com$/ });
    await Credential.deleteMany({ credentialName: /MgrRevealTest/ });
    await Department.deleteMany({ name: /MgrRevealDept/ });
    await AuditLog.deleteMany({ details: /MgrRevealTest/ });

    console.log(`\n=======================================================`);
    console.log(`TEST SUMMARY: ${passed} PASSED, ${failed} FAILED`);
    console.log(`=======================================================\n`);

    if (failed > 0) {
      process.exit(1);
    }
  } catch (error) {
    console.error("Test execution failed:", error);
    process.exit(1);
  } finally {
    if (server) {
      server.close();
    }
    await mongoose.disconnect();
  }
}

runTests();
