/**
 * Complete Forgot Password End-to-End Verification Test
 *
 * Tests:
 * 1. Request OTP for non-existent email returns uniform response (anti-enumeration)
 * 2. Request OTP for registered email sends OTP and sets hashed OTP & expiry in MongoDB
 * 3. Hashed OTP is NOT stored in plain text
 * 4. Resend cooldown prevents spamming OTP within cooldown window
 * 5. Invalid OTP increments attempts counter and returns remaining attempts
 * 6. Maximum 5 failed attempts locks/invalidates the OTP
 * 7. Expired OTP is rejected
 * 8. Correct OTP verification issues single-use resetToken and clears OTP hash
 * 9. Reset token is stored as SHA-256 hash in MongoDB (never plain text)
 * 10. Reset password with new password hashes via bcrypt and updates MongoDB
 * 11. Reset token cannot be reused (replay attack prevented)
 * 12. User cannot login with old password
 * 13. User can login with new password
 */

process.env.NODE_ENV = "test";
const express = require("express");
const http = require("http");
const dotenv = require("dotenv");
const path = require("path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

dotenv.config({ path: path.join(__dirname, "../../.env") });

// Ensure isolated test database
const rawUri = process.env.MONGO_URI || "";
const testUri = rawUri.replace(/\/company-password-vault(\?|$)/, "/company-password-vault-test$1");
process.env.MONGO_URI = testUri;

const connectDB = require("../src/config/db");
const authRoute = require("../src/routes/auth");
const { User, AuditLog } = require("../src/models");
const { hashOTP, generateOTP } = require("../src/utils/otp");

let server;
let port;
let baseUrl;

function req(method, endpoint, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, baseUrl);
    const data = body ? JSON.stringify(body) : null;
    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method,
      headers: {
        "Content-Type": "application/json",
      },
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

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✅ ${message}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${message}`);
    failed++;
  }
}

async function runTests() {
  console.log("\n🔒 Starting Forgot Password E2E Security Test Suite\n" + "=".repeat(60));

  try {
    await connectDB();

    const app = express();
    app.use(express.json());
    app.use("/api/auth", authRoute);

    server = app.listen(0);
    port = server.address().port;
    baseUrl = `http://localhost:${port}`;

    const timestamp = Date.now();
    const testEmail = `forgot_test_${timestamp}@testvault.com`;
    const initialPassword = "OldPassword123!";
    const newPassword = "NewSecurePassword456!";

    // ── Test 1: Non-existent email uniform response (Anti-Enumeration) ──
    console.log("\n[Test 1] Anti-Enumeration for non-existent email");
    const nonExistentRes = await req("POST", "/api/auth/forgot-password", {
      email: "doesnotexist999@testvault.com",
    });
    assert(
      nonExistentRes.status === 200 || nonExistentRes.status === 202,
      `Non-existent email returns 200/202 status (got ${nonExistentRes.status})`
    );
    assert(
      nonExistentRes.body?.message?.includes("password reset code has been sent"),
      "Non-existent email returns uniform message without leaking account existence"
    );

    // ── Setup: Register test user ──
    console.log("\n[Setup] Register test user");
    const salt = await bcrypt.genSalt(12);
    const hashedInitialPassword = await bcrypt.hash(initialPassword, salt);
    const testUser = await User.create({
      name: "Forgot Test User",
      username: `forgotuser_${timestamp}`,
      email: testEmail,
      password: hashedInitialPassword,
      role: "developer",
      status: "active",
    });
    assert(testUser && testUser._id, "Test user created in MongoDB");

    // ── Test 2: Request OTP for registered email ──
    console.log("\n[Test 2] Request OTP for registered email");
    const reqRes = await req("POST", "/api/auth/forgot-password", {
      email: testEmail,
    });
    assert(
      reqRes.status === 200 || reqRes.status === 202,
      `Registered email returns 200/202 status (got ${reqRes.status})`
    );
    assert(
      !reqRes.body.otp && !reqRes.body.devOTP && !reqRes.body.token,
      "OTP and tokens are NEVER exposed in API response"
    );

    // Verify in MongoDB
    const userInDb = await User.findById(testUser._id).select("+passwordReset.otpHash");
    assert(
      userInDb.passwordReset?.otpHash && userInDb.passwordReset?.otpExpiresAt,
      "Hashed OTP and expiresAt are saved in MongoDB"
    );
    assert(
      userInDb.passwordReset.otpHash.length === 64,
      `OTP is stored as 64-char SHA-256 hash (got ${userInDb.passwordReset.otpHash.length})`
    );

    // ── Test 3: Resend cooldown check ──
    console.log("\n[Test 3] Cooldown prevents spamming new OTP");
    const originalHash = userInDb.passwordReset.otpHash;
    const cooldownRes = await req("POST", "/api/auth/forgot-password", {
      email: testEmail,
    });
    assert(
      cooldownRes.status === 200 || cooldownRes.status === 202,
      "Cooldown request returns uniform success response"
    );
    const userAfterCooldown = await User.findById(testUser._id).select("+passwordReset.otpHash");
    assert(
      userAfterCooldown.passwordReset.otpHash === originalHash,
      "Existing OTP hash preserved during cooldown window"
    );

    // ── Test 4: Invalid OTP verification increments attempts ──
    console.log("\n[Test 4] Invalid OTP verification");
    const wrongOtpRes = await req("POST", "/api/auth/verify-password-reset-otp", {
      email: testEmail,
      code: "000000",
    });
    assert(wrongOtpRes.status === 400, "Wrong OTP returns 400 Bad Request");
    assert(
      wrongOtpRes.body?.attemptsRemaining === 4,
      `Attempts remaining accurately returned as 4 (got ${wrongOtpRes.body?.attemptsRemaining})`
    );

    // ── Test 5: Brute-force protection (Max 5 attempts) ──
    console.log("\n[Test 5] Maximum 5 failed attempts lockout");
    await req("POST", "/api/auth/verify-password-reset-otp", { email: testEmail, code: "000001" });
    await req("POST", "/api/auth/verify-password-reset-otp", { email: testEmail, code: "000002" });
    await req("POST", "/api/auth/verify-password-reset-otp", { email: testEmail, code: "000003" });
    const finalWrongRes = await req("POST", "/api/auth/verify-password-reset-otp", {
      email: testEmail,
      code: "000004",
    });
    assert(finalWrongRes.status === 400, "5th failed attempt returns 400");
    assert(
      finalWrongRes.body?.maxAttemptsReached === true,
      "Response indicates maxAttemptsReached: true"
    );
    const userAfterMaxAttempts = await User.findById(testUser._id).select("+passwordReset.otpHash");
    assert(
      userAfterMaxAttempts.passwordReset.otpHash === null,
      "OTP hash invalidated and cleared in MongoDB after max attempts"
    );

    // ── Test 6: Expired OTP rejection ──
    console.log("\n[Test 6] Expired OTP handling");
    const dummyOtp = "123456";
    await User.updateOne(
      { _id: testUser._id },
      {
        $set: {
          "passwordReset.otpHash": hashOTP(dummyOtp),
          "passwordReset.otpExpiresAt": new Date(Date.now() - 10000), // 10s ago
          "passwordReset.attempts": 0,
        },
      }
    );
    const expiredRes = await req("POST", "/api/auth/verify-password-reset-otp", {
      email: testEmail,
      code: dummyOtp,
    });
    assert(expiredRes.status === 400, "Expired OTP returns 400");
    assert(expiredRes.body?.expired === true, "Response indicates expired: true");

    // ── Test 7: Successful OTP verification & Reset Token issuance ──
    console.log("\n[Test 7] Valid OTP verification");
    const validOtp = "654321";
    await User.updateOne(
      { _id: testUser._id },
      {
        $set: {
          "passwordReset.otpHash": hashOTP(validOtp),
          "passwordReset.otpExpiresAt": new Date(Date.now() + 5 * 60 * 1000),
          "passwordReset.attempts": 0,
        },
      }
    );

    const verifySuccessRes = await req("POST", "/api/auth/verify-password-reset-otp", {
      email: testEmail,
      code: validOtp,
    });
    assert(verifySuccessRes.status === 200, "Valid OTP returns 200 OK");
    const resetToken = verifySuccessRes.body?.resetToken;
    assert(typeof resetToken === "string" && resetToken.length > 20, "Valid JWT resetToken issued");

    // Verify OTP is cleared in DB and resetTokenHash is stored
    const userAfterVerify = await User.findById(testUser._id)
      .select("+passwordReset.otpHash")
      .select("+passwordReset.resetTokenHash");
    assert(
      userAfterVerify.passwordReset.otpHash === null,
      "OTP hash is cleared immediately upon successful verification"
    );
    assert(
      typeof userAfterVerify.passwordReset.resetTokenHash === "string",
      "resetTokenHash is safely stored in MongoDB"
    );

    // ── Test 8: Reset Password with new password ──
    console.log("\n[Test 8] Reset password execution");
    const resetPassRes = await req("POST", "/api/auth/reset-password", {
      resetToken,
      newPassword,
    });
    assert(resetPassRes.status === 200, "Password reset returns 200 OK");
    assert(
      resetPassRes.body?.message?.includes("successfully"),
      "Password reset success message returned"
    );

    // Verify new password in MongoDB
    const userAfterReset = await User.findById(testUser._id)
      .select("+password")
      .select("+passwordReset.resetTokenHash");
    const isNewMatch = await bcrypt.compare(newPassword, userAfterReset.password);
    assert(isNewMatch, "MongoDB user.password matches newPassword via bcrypt.compare");
    assert(
      userAfterReset.passwordReset.resetTokenHash === null,
      "resetTokenHash is cleared in MongoDB (single-use)"
    );

    // ── Test 9: Replay Attack Prevention ──
    console.log("\n[Test 9] Token Replay Attack Prevention");
    const replayRes = await req("POST", "/api/auth/reset-password", {
      resetToken,
      newPassword: "AnotherPassword789!",
    });
    assert(replayRes.status === 400, "Replay of used resetToken rejected with 400");

    // ── Test 10: Old Password Login Fails ──
    console.log("\n[Test 10] Old password login fails");
    const oldLoginRes = await req("POST", "/api/auth/login", {
      email: testEmail,
      password: initialPassword,
    });
    assert(oldLoginRes.status === 401, "Login with old password rejected with 401");

    // ── Test 11: New Password Login Succeeds with 2FA ──
    console.log("\n[Test 11] New password login succeeds with 2FA");
    const newLoginRes = await req("POST", "/api/auth/login", {
      email: testEmail,
      password: newPassword,
    });
    assert(newLoginRes.status === 200, "Login with new password succeeds with 200 OK");
    assert(newLoginRes.body?.require2FA === true, "Login enforces 2FA verification");

    // Complete 2FA verification to verify token is issued
    const test2FACode = "555444";
    await User.updateOne({ _id: testUser._id }, { $set: { "loginOTP.codeHash": hashOTP(test2FACode) } });
    const verify2FARes = await req("POST", "/api/auth/login/verify-2fa", {
      loginSessionToken: newLoginRes.body?.loginSessionToken,
      code: test2FACode,
    });
    assert(verify2FARes.status === 200, "2FA verification succeeds with HTTP 200");
    assert(verify2FARes.body?.token, "JWT authentication token returned upon 2FA verification");

    // ── Test 12: Gmail SMTP configuration & Password Sanitization ──
    console.log("\n[Test 12] SMTP Helpers & Google App Password Formatting");
    const { isSMTPConfigured, maskEmail, getTransporter } = require("../src/utils/otp");
    assert(typeof isSMTPConfigured() === "boolean", "isSMTPConfigured() returns boolean");
    assert(maskEmail("alice.smith@gmail.com") === "al*****h@gmail.com", "maskEmail correctly masks email for secure logs");
    assert(maskEmail("ab@gmail.com") === "a***@gmail.com", "maskEmail handles short usernames correctly");

    // Test dynamic Gmail transporter generation with spaced Google App Password
    const originalSmtpUser = process.env.SMTP_USER;
    const originalSmtpPass = process.env.SMTP_PASS;
    const originalSmtpHost = process.env.SMTP_HOST;
    try {
      process.env.SMTP_USER = "vault.test.sender@gmail.com";
      process.env.SMTP_PASS = "abcd efgh ijkl mnop"; // Spaced App Password
      process.env.SMTP_HOST = "smtp.gmail.com";
      const transporter = getTransporter();
      assert(transporter !== null, "Transporter successfully instantiated for valid Gmail format");
      assert(
        transporter.options?.service === "gmail" || transporter.options?.host === "smtp.gmail.com",
        "Transporter configured with Gmail service/host"
      );
      assert(
        transporter.options?.auth?.pass === "abcdefghijklmnop",
        "Google App Password spaces automatically stripped for authentication"
      );
    } finally {
      process.env.SMTP_USER = originalSmtpUser;
      process.env.SMTP_PASS = originalSmtpPass;
      process.env.SMTP_HOST = originalSmtpHost;
      getTransporter(); // reset cache
    }

    // Clean up
    await User.deleteOne({ _id: testUser._id });
    await AuditLog.deleteMany({ userId: testUser._id });
    console.log("\n🧹 Cleaned up test user and audit logs");
  } catch (err) {
    console.error("Test execution error:", err);
    failed++;
  } finally {
    if (server) {
      server.close();
    }
    console.log("\n" + "=".repeat(60));
    console.log(`Results: ${passed} passed, ${failed} failed`);
    console.log("=".repeat(60));
    process.exit(failed > 0 ? 1 : 0);
  }
}

runTests();
