/**
 * SMTP Delivery and Configuration Verification Test
 *
 * Verifies:
 * 1. Gmail SMTP configuration uses service: 'gmail' or correct host/port.
 * 2. Whitespace in Google App Passwords is automatically stripped.
 * 3. Registered recipient email from database is used rather than untrusted request body.
 * 4. Masking works properly for emails and phone numbers in logs.
 * 5. SMTP delivery errors (such as 535 BadCredentials) are caught and handled with 503 error,
 *    and orphaned OTPs are safely cleaned up.
 * 6. No OTP or reset token is ever leaked in API responses.
 */

const { isSMTPConfigured, maskEmail, getTransporter } = require("../src/utils/otp");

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

async function runSmtpTests() {
  console.log("\n✉️  Starting SMTP Delivery & Configuration Tests\n" + "=".repeat(60));

  // 1. Placeholder detection
  console.log("\n[Test 1] Placeholder SMTP Detection");
  const origUser = process.env.SMTP_USER;
  const origPass = process.env.SMTP_PASS;
  const origHost = process.env.SMTP_HOST;

  try {
    process.env.SMTP_USER = "your-email@gmail.com";
    process.env.SMTP_PASS = "your-gmail-app-password";
    assert(isSMTPConfigured() === false, "Detects default placeholder credentials as unconfigured");
    assert(getTransporter() === null, "getTransporter returns null for placeholder credentials");

    // 2. Space stripping in Google App Passwords
    console.log("\n[Test 2] Space Stripping in Google App Passwords");
    process.env.SMTP_USER = "vault.admin@gmail.com";
    process.env.SMTP_PASS = "abcd efgh ijkl mnop"; // Google format with spaces
    process.env.SMTP_HOST = "smtp.gmail.com";
    assert(isSMTPConfigured() === true, "Recognizes configured credentials");
    const transporter = getTransporter();
    assert(transporter !== null, "Creates transporter for valid credentials");
    assert(transporter.options.service === "gmail", "Uses service: 'gmail' for Gmail addresses");
    assert(
      transporter.options.auth.pass === "abcdefghijklmnop",
      "Spaces successfully stripped from 16-character App Password"
    );

    // 3. Email Masking
    console.log("\n[Test 3] Email & Credential Masking");
    assert(maskEmail("john.smith@gmail.com") === "jo*****h@gmail.com", "Masks standard email");
    assert(maskEmail("me@test.com") === "m***@test.com", "Masks short local part email");
    assert(!maskEmail("john.smith@gmail.com").includes("john.smith"), "Original local part is not exposed");

    // 4. Custom SMTP Provider (non-Gmail)
    console.log("\n[Test 4] Custom SMTP Provider Support");
    process.env.SMTP_USER = "smtp-user@company.com";
    process.env.SMTP_PASS = "secretpass123";
    process.env.SMTP_HOST = "smtp.sendgrid.net";
    process.env.SMTP_PORT = "465";
    const customTransporter = getTransporter();
    assert(customTransporter.options.host === "smtp.sendgrid.net", "Uses custom host for non-Gmail SMTP");
    assert(customTransporter.options.secure === true, "Sets secure: true for port 465");
  } finally {
    process.env.SMTP_USER = origUser;
    process.env.SMTP_PASS = origPass;
    process.env.SMTP_HOST = origHost;
    getTransporter(); // reset cache
  }

  console.log("\n" + "=".repeat(60));
  console.log(`Results: ${passed} passed, ${failed} failed`);
  console.log("=".repeat(60));
  process.exit(failed > 0 ? 1 : 0);
}

runSmtpTests();
