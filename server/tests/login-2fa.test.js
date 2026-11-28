/**
 * ────────────────────────────────────────────────────────────────
 * Two-Factor Authentication (2FA) Login Test Suite
 * ────────────────────────────────────────────────────────────────
 * Verifies:
 * 1. Step 1: Valid email and password triggers 2FA without issuing JWT tokens.
 * 2. 2FA is enforced for all three roles: Admin, Manager, and Employee.
 * 3. Step 2: Valid OTP verification issues JWT authentication token.
 * 4. Incorrect credentials on Step 1 rejected with HTTP 401.
 * 5. Incorrect OTP code on Step 2 rejected with HTTP 400 and remaining attempts.
 * 6. Maximum 5 incorrect attempts temporarily locks verification (HTTP 429).
 * 7. Expired OTP is rejected with HTTP 400.
 * 8. Resend cooldown (60 seconds) strictly enforced (HTTP 429).
 * 9. Replay attack protection: verified OTP cannot be reused.
 * 10. Unauthorized access: loginSessionToken cannot access protected vault endpoints.
 * 11. Security: Plaintext OTP is NEVER stored in MongoDB (only HMAC-SHA256 hash).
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
const dashboardRoute = require("../src/routes/dashboard");
const { User, Credential, AuditLog } = require("../src/models");
const { hashOTP, otpHashesMatch } = require("../src/utils/otp");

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

async function runTests() {
  console.log("\n=======================================================");
  console.log(" Running Login Two-Factor Authentication (2FA) Tests");
  console.log(" Database: company-password-vault-test");
  console.log("=======================================================\n");

  await mongoose.connect(testUri, { serverSelectionTimeoutMS: 10000 });

  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoute);
  app.use("/api/credentials", credentialRoute);
  app.use("/api/dashboard", dashboardRoute);

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

  const timestamp = Date.now();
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

  // Common password for test users
  const testPassword = "VaultPassword123!";
  const hashedPassword = await bcrypt.hash(testPassword, 10);

  // 1. Seed Test Users across all 3 roles
  const adminUser = await User.create({
    name: "2FA Admin",
    username: `admin_2fa_${timestamp}`,
    email: `admin_2fa_${timestamp}@vault.com`,
    password: hashedPassword,
    role: "admin",
    status: "active",
    department: "Executive",
  });

  const managerUser = await User.create({
    name: "2FA Manager",
    username: `mgr_2fa_${timestamp}`,
    email: `mgr_2fa_${timestamp}@vault.com`,
    password: hashedPassword,
    role: "manager",
    status: "active",
    department: "Engineering",
  });

  const employeeUser = await User.create({
    name: "2FA Employee",
    username: `emp_2fa_${timestamp}`,
    email: `emp_2fa_${timestamp}@vault.com`,
    password: hashedPassword,
    role: "employee",
    status: "active",
    department: "Operations",
  });

  try {
    // ──────────────────────────────────────────────
    // TEST GROUP 1: Initial Login Credentials Verification (No JWT Issued)
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 1: Step 1 Credentials Verification & 2FA Requirement ---");
    {
      // Missing credentials
      const badReq = await req("POST", "/api/auth/login", { email: adminUser.email });
      assert(badReq.status === 400, "Missing password rejected with HTTP 400");

      // Invalid password
      const wrongPass = await req("POST", "/api/auth/login", {
        email: adminUser.email,
        password: "WrongPassword999!",
      });
      assert(wrongPass.status === 401, "Invalid password rejected with HTTP 401");

      // Non-existent email
      const notFound = await req("POST", "/api/auth/login", {
        email: "nonexistent_user@vault.com",
        password: testPassword,
      });
      assert(notFound.status === 401, "Non-existent user rejected with HTTP 401");

      // Valid Admin credentials triggers 2FA
      const adminLogin = await req("POST", "/api/auth/login", {
        email: adminUser.email,
        password: testPassword,
      });
      assert(adminLogin.status === 200, "Admin valid login returns HTTP 200");
      assert(adminLogin.data.require2FA === true, "Response specifies require2FA: true");
      assert(Boolean(adminLogin.data.loginSessionToken), "Response includes temporary loginSessionToken");
      assert(!adminLogin.data.token, "CRITICAL: NO JWT vault token is issued on Step 1");
      assert(adminLogin.data.expiresIn === 300, "2FA OTP expiry is 300 seconds (5 minutes)");
      assert(adminLogin.data.resendCooldown === 60, "2FA resend cooldown is 60 seconds");

      // Valid Manager credentials triggers 2FA
      const mgrLogin = await req("POST", "/api/auth/login", {
        email: managerUser.email,
        password: testPassword,
      });
      assert(mgrLogin.status === 200, "Manager valid login returns HTTP 200");
      assert(mgrLogin.data.require2FA === true, "Manager role enforces require2FA: true");
      assert(!mgrLogin.data.token, "Manager login does NOT issue JWT token before 2FA");

      // Valid Employee credentials triggers 2FA
      const empLogin = await req("POST", "/api/auth/login", {
        email: employeeUser.email,
        password: testPassword,
      });
      assert(empLogin.status === 200, "Employee valid login returns HTTP 200");
      assert(empLogin.data.require2FA === true, "Employee role enforces require2FA: true");
      assert(!empLogin.data.token, "Employee login does NOT issue JWT token before 2FA");
    }

    // ──────────────────────────────────────────────
    // TEST GROUP 2: Security & Zero-Plaintext Hashing
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 2: OTP Hashing & Secure Storage ---");
    {
      const userDoc = await User.findById(adminUser._id).select("+loginOTP.codeHash");
      assert(Boolean(userDoc.loginOTP?.codeHash), "loginOTP.codeHash exists in database");
      assert(
        typeof userDoc.loginOTP.codeHash === "string" && userDoc.loginOTP.codeHash.length === 64,
        "OTP is stored as a 64-character hexadecimal HMAC-SHA256 hash"
      );
      assert(!userDoc.loginOTP.code, "Plaintext OTP field does NOT exist in User model");
    }

    // ──────────────────────────────────────────────
    // TEST GROUP 3: 2FA Verification for All Three Roles
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 3: Successful 2FA Verification (Admin, Manager, Employee) ---");
    {
      // 1. Admin 2FA verification
      const adminKnownCode = "482915";
      await User.updateOne(
        { _id: adminUser._id },
        {
          $set: {
            "loginOTP.codeHash": hashOTP(adminKnownCode),
            "loginOTP.expiresAt": new Date(Date.now() + 5 * 60 * 1000),
            "loginOTP.attempts": 0,
          },
        }
      );

      const adminSessionToken = jwt.sign(
        { userId: adminUser._id.toString(), email: adminUser.email, type: "login_2fa" },
        process.env.JWT_SECRET,
        { expiresIn: "10m" }
      );

      const adminVerify = await req("POST", "/api/auth/login/verify-2fa", {
        loginSessionToken: adminSessionToken,
        code: adminKnownCode,
      });

      assert(adminVerify.status === 200, "Admin 2FA verification returns HTTP 200");
      assert(Boolean(adminVerify.data.token), "Authenticated JWT token returned upon valid 2FA");
      assert(adminVerify.data.user?.role === "admin", "Admin role correctly identified from database");

      // Verify that this JWT token actually works on protected endpoints
      const checkAdminAccess = await req("GET", "/api/dashboard/stats", null, adminVerify.data.token);
      assert(checkAdminAccess.status === 200, "Issued JWT token grants access to protected endpoints");

      // 2. Manager 2FA verification
      const mgrKnownCode = "619374";
      await User.updateOne(
        { _id: managerUser._id },
        {
          $set: {
            "loginOTP.codeHash": hashOTP(mgrKnownCode),
            "loginOTP.expiresAt": new Date(Date.now() + 5 * 60 * 1000),
            "loginOTP.attempts": 0,
          },
        }
      );

      const mgrSessionToken = jwt.sign(
        { userId: managerUser._id.toString(), email: managerUser.email, type: "login_2fa" },
        process.env.JWT_SECRET,
        { expiresIn: "10m" }
      );

      const mgrVerify = await req("POST", "/api/auth/login/verify-2fa", {
        loginSessionToken: mgrSessionToken,
        code: mgrKnownCode,
      });

      assert(mgrVerify.status === 200, "Manager 2FA verification returns HTTP 200");
      assert(Boolean(mgrVerify.data.token), "Manager receives JWT token");
      assert(mgrVerify.data.user?.role === "manager", "Manager role correctly identified");

      // 3. Employee 2FA verification
      const empKnownCode = "750241";
      await User.updateOne(
        { _id: employeeUser._id },
        {
          $set: {
            "loginOTP.codeHash": hashOTP(empKnownCode),
            "loginOTP.expiresAt": new Date(Date.now() + 5 * 60 * 1000),
            "loginOTP.attempts": 0,
          },
        }
      );

      const empSessionToken = jwt.sign(
        { userId: employeeUser._id.toString(), email: employeeUser.email, type: "login_2fa" },
        process.env.JWT_SECRET,
        { expiresIn: "10m" }
      );

      const empVerify = await req("POST", "/api/auth/login/verify-2fa", {
        loginSessionToken: empSessionToken,
        code: empKnownCode,
      });

      assert(empVerify.status === 200, "Employee 2FA verification returns HTTP 200");
      assert(Boolean(empVerify.data.token), "Employee receives JWT token");
      assert(empVerify.data.user?.role === "employee", "Employee role correctly identified");
    }

    // ──────────────────────────────────────────────
    // TEST GROUP 4: Replay Attack Protection
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 4: Anti-Replay Protection ---");
    {
      // Attempting to reuse the exact same code that was just successfully verified
      const reVerify = await req("POST", "/api/auth/login/verify-2fa", {
        loginSessionToken: jwt.sign(
          { userId: adminUser._id.toString(), email: adminUser.email, type: "login_2fa" },
          process.env.JWT_SECRET,
          { expiresIn: "10m" }
        ),
        code: "482915",
      });

      assert(reVerify.status === 400, "Replay attack rejected: used OTP cannot be reused (HTTP 400)");
      assert(!reVerify.data.token, "No token returned on replay attempt");
    }

    // ──────────────────────────────────────────────
    // TEST GROUP 5: Incorrect OTP & Max Attempts Lockout
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 5: Incorrect Code & Max Attempts Lockout ---");
    {
      const targetCode = "999888";
      await User.updateOne(
        { _id: employeeUser._id },
        {
          $set: {
            "loginOTP.codeHash": hashOTP(targetCode),
            "loginOTP.expiresAt": new Date(Date.now() + 5 * 60 * 1000),
            "loginOTP.attempts": 0,
            "loginOTP.lockedUntil": null,
          },
        }
      );

      const empSession = jwt.sign(
        { userId: employeeUser._id.toString(), email: employeeUser.email, type: "login_2fa" },
        process.env.JWT_SECRET,
        { expiresIn: "10m" }
      );

      // Attempt 1: Wrong code
      const fail1 = await req("POST", "/api/auth/login/verify-2fa", {
        loginSessionToken: empSession,
        code: "000001",
      });
      assert(fail1.status === 400, "Incorrect code returns HTTP 400");
      assert(fail1.data.remainingAttempts === 4, "Response reports 4 remaining attempts");

      // Attempts 2, 3, 4
      await req("POST", "/api/auth/login/verify-2fa", { loginSessionToken: empSession, code: "000002" });
      await req("POST", "/api/auth/login/verify-2fa", { loginSessionToken: empSession, code: "000003" });
      const fail4 = await req("POST", "/api/auth/login/verify-2fa", { loginSessionToken: empSession, code: "000004" });
      assert(fail4.data.remainingAttempts === 1, "Attempt 4 reports 1 remaining attempt");

      // Attempt 5: Maximum attempts reached -> Lockout!
      const fail5 = await req("POST", "/api/auth/login/verify-2fa", {
        loginSessionToken: empSession,
        code: "000005",
      });
      assert(fail5.status === 429, "5th failed attempt triggers HTTP 429 Lockout");
      assert(fail5.data.message.includes("locked"), "Lockout message returned to client");

      // Verify in DB that account is locked
      const lockedUser = await User.findById(employeeUser._id);
      assert(Boolean(lockedUser.loginOTP?.lockedUntil), "lockedUntil timestamp is set in MongoDB");

      // Subsequent attempt while locked
      const attemptWhileLocked = await req("POST", "/api/auth/login/verify-2fa", {
        loginSessionToken: empSession,
        code: targetCode,
      });
      assert(attemptWhileLocked.status === 429, "Verification while locked returns HTTP 429");
    }

    // ──────────────────────────────────────────────
    // TEST GROUP 6: Expired OTP Code
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 6: Expired OTP Code ---");
    {
      const expiredCode = "333222";
      await User.updateOne(
        { _id: managerUser._id },
        {
          $set: {
            "loginOTP.codeHash": hashOTP(expiredCode),
            "loginOTP.expiresAt": new Date(Date.now() - 10000), // Expired 10s ago
            "loginOTP.attempts": 0,
            "loginOTP.lockedUntil": null,
          },
        }
      );

      const mgrSession = jwt.sign(
        { userId: managerUser._id.toString(), email: managerUser.email, type: "login_2fa" },
        process.env.JWT_SECRET,
        { expiresIn: "10m" }
      );

      const expiredRes = await req("POST", "/api/auth/login/verify-2fa", {
        loginSessionToken: mgrSession,
        code: expiredCode,
      });
      assert(expiredRes.status === 400, "Expired OTP returns HTTP 400");
      assert(expiredRes.data.message.includes("expired"), "Error message specifies code has expired");
    }

    // ──────────────────────────────────────────────
    // TEST GROUP 7: Resend Cooldown (60 Seconds)
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 7: Resend Cooldown Enforcement ---");
    {
      // Reset user state with lastSentAt set to 10 seconds ago
      await User.updateOne(
        { _id: adminUser._id },
        {
          $set: {
            "loginOTP.lastSentAt": new Date(Date.now() - 10 * 1000), // 10s ago
            "loginOTP.lockedUntil": null,
          },
        }
      );

      const adminSession = jwt.sign(
        { userId: adminUser._id.toString(), email: adminUser.email, type: "login_2fa" },
        process.env.JWT_SECRET,
        { expiresIn: "10m" }
      );

      // Resend within cooldown window (10s < 60s)
      const resendEarly = await req("POST", "/api/auth/login/resend-2fa", {
        loginSessionToken: adminSession,
      });
      assert(resendEarly.status === 429, "Resend within 60s cooldown returns HTTP 429");
      assert(resendEarly.data.retryAfter > 0, "Response indicates retryAfter seconds");

      // Simulate cooldown expiry (> 60s)
      await User.updateOne(
        { _id: adminUser._id },
        {
          $set: {
            "loginOTP.lastSentAt": new Date(Date.now() - 65 * 1000), // 65s ago
          },
        }
      );

      const resendSuccess = await req("POST", "/api/auth/login/resend-2fa", {
        loginSessionToken: adminSession,
      });
      assert(resendSuccess.status === 200, "Resend after cooldown returns HTTP 200");
      assert(resendSuccess.data.resendCooldown === 60, "Fresh 60s cooldown returned");
    }

    // ──────────────────────────────────────────────
    // TEST GROUP 8: Unauthorized Access with 2FA Session Token
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 8: Unauthorized Access Prevention ---");
    {
      const fakeSessionToken = jwt.sign(
        { userId: adminUser._id.toString(), email: adminUser.email, type: "login_2fa" },
        process.env.JWT_SECRET,
        { expiresIn: "10m" }
      );

      // Attempt to access credentials with loginSessionToken
      const tryCreds = await req("GET", "/api/credentials", null, fakeSessionToken);
      assert(tryCreds.status === 401 || tryCreds.status === 403, "loginSessionToken CANNOT access /api/credentials");

      // Attempt to access dashboard with loginSessionToken
      const tryDash = await req("GET", "/api/dashboard/stats", null, fakeSessionToken);
      assert(tryDash.status === 401 || tryDash.status === 403, "loginSessionToken CANNOT access /api/dashboard/stats");
    }
  } finally {
    // Clean up seeded test records
    await User.deleteMany({
      email: { $in: [adminUser.email, managerUser.email, employeeUser.email] },
    });
    await AuditLog.deleteMany({
      userId: { $in: [adminUser._id, managerUser._id, employeeUser._id] },
    });

    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log("\n=======================================================");
  console.log(` Login 2FA Test Results: ${passed} PASSED, ${failed} FAILED`);
  console.log("=======================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
