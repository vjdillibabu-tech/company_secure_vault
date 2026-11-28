const crypto = require("crypto");
const nodemailer = require("nodemailer");

// ──────────────────────────────────────────────
// OTP Configuration
// ──────────────────────────────────────────────
const OTP_LENGTH = 6;
const OTP_EXPIRY_MINUTES = 5;
const MAX_OTP_ATTEMPTS = 5;

/**
 * Generate a cryptographically secure numeric OTP.
 * Uses crypto.randomInt for uniform distribution.
 */
function generateOTP() {
  const min = Math.pow(10, OTP_LENGTH - 1); // 100000
  const max = Math.pow(10, OTP_LENGTH);     // 1000000
  return crypto.randomInt(min, max).toString();
}

/**
 * Get the expiry date for a new OTP.
 */
function getOTPExpiry(expiryMinutes = OTP_EXPIRY_MINUTES) {
  return new Date(Date.now() + expiryMinutes * 60 * 1000);
}

function hashOTP(code) {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET must be configured to hash OTP codes.");
  }
  return crypto.createHmac("sha256", process.env.JWT_SECRET).update(code).digest("hex");
}

function otpHashesMatch(expectedHash, candidateHash) {
  if (
    typeof expectedHash !== "string" ||
    typeof candidateHash !== "string" ||
    !/^[a-f0-9]{64}$/i.test(expectedHash) ||
    !/^[a-f0-9]{64}$/i.test(candidateHash)
  ) {
    return false;
  }

  return crypto.timingSafeEqual(
    Buffer.from(expectedHash, "hex"),
    Buffer.from(candidateHash, "hex")
  );
}

/**
 * Validate an OTP code against stored data.
 * Returns { valid, error } where error explains the failure reason.
 */
function validateOTP(storedCode, storedExpiresAt, storedAttempts, inputCode) {
  if (!storedCode || !storedExpiresAt) {
    return { valid: false, error: "No OTP has been sent. Please request a new code." };
  }

  if (storedAttempts >= MAX_OTP_ATTEMPTS) {
    return { valid: false, error: "Too many failed attempts. Please request a new code." };
  }

  if (new Date() > new Date(storedExpiresAt)) {
    return { valid: false, error: "OTP has expired. Please request a new code." };
  }

  if (storedCode !== inputCode) {
    return { valid: false, error: "Invalid OTP code. Please try again." };
  }

  return { valid: true, error: null };
}

/**
 * Mask an email address for secure logging and display.
 * e.g., "john.doe@gmail.com" -> "jo****e@gmail.com"
 */
function maskEmail(email) {
  if (!email || typeof email !== "string") return "";
  const [local, domain] = email.split("@");
  if (!domain) return email;
  if (local.length <= 2) return `${local[0]}***@${domain}`;
  return `${local.slice(0, 2)}${"*".repeat(Math.min(local.length - 3, 5))}${local.slice(-1)}@${domain}`;
}

/**
 * Check whether SMTP credentials in environment variables are actively configured
 * (i.e., not empty and not default placeholders).
 */
function isSMTPConfigured() {
  const user = process.env.SMTP_USER ? process.env.SMTP_USER.trim() : "";
  const pass = process.env.SMTP_PASS ? process.env.SMTP_PASS.trim() : "";
  const isPlaceholder =
    !user ||
    !pass ||
    user === "your-email@gmail.com" ||
    pass === "your-gmail-app-password" ||
    user.includes("example.com");

  return !isPlaceholder;
}

// ──────────────────────────────────────────────
// Nodemailer transporter (with dynamic config tracking)
// ──────────────────────────────────────────────
let _transporter = null;
let _lastConfigKey = "";

function getTransporter() {
  if (!isSMTPConfigured()) {
    _transporter = null;
    return null;
  }

  const host = process.env.SMTP_HOST ? process.env.SMTP_HOST.trim() : "smtp.gmail.com";
  const port = parseInt(process.env.SMTP_PORT || "587", 10);
  const user = process.env.SMTP_USER ? process.env.SMTP_USER.trim() : "";
  const rawPass = process.env.SMTP_PASS ? process.env.SMTP_PASS.trim() : "";
  // Google App Passwords often contain spaces ("xxxx xxxx xxxx xxxx")
  const pass = rawPass.replace(/\s+/g, "");

  const configKey = `${host}:${port}:${user}:${pass}`;
  if (_transporter && _lastConfigKey === configKey) {
    return _transporter;
  }

  const isGmail = host === "smtp.gmail.com" || user.endsWith("@gmail.com") || process.env.SMTP_SERVICE === "gmail";

  if (isGmail) {
    // Built-in Gmail transport optimizes port, SSL/TLS handshake, and connection handling
    _transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user, pass },
      pool: false,
    });
  } else {
    _transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
      tls: {
        rejectUnauthorized: process.env.NODE_ENV === "production",
      },
    });
  }

  _lastConfigKey = configKey;
  return _transporter;
}

/**
 * Send an email OTP to the user.
 *
 * If SMTP is configured (SMTP_HOST, SMTP_USER, SMTP_PASS env vars),
 * sends a real email via Nodemailer.
 *
 * Otherwise, falls back to logging the OTP to the server console
 * for development/testing (in non-production environments).
 */
async function sendEmailOTP(email, otp, options = {}) {
  const { purpose = "verification", expiryMinutes = OTP_EXPIRY_MINUTES } = options;
  const isPasswordReset = purpose === "password-reset";
  const isLogin2FA = purpose === "login-2fa";
  const transporter = getTransporter();

  if (transporter && process.env.NODE_ENV !== "test") {
    // ════════════════════════════════════════════════
    // PRODUCTION / LIVE SMTP MODE: Send real email via Nodemailer
    // ════════════════════════════════════════════════
    const smtpUser = process.env.SMTP_USER.trim();
    let from = process.env.SMTP_FROM ? process.env.SMTP_FROM.trim() : "";
    if (!from || from.includes("your-email@gmail.com")) {
      from = `Company Vault <${smtpUser}>`;
    }

    const emailSubject = isLogin2FA
      ? "Company Vault — Two-Factor Authentication Code"
      : isPasswordReset
      ? "Company Vault — Password Reset Code"
      : "Company Vault — Verification Code";

    const emailHeading = isLogin2FA
      ? "Login Verification Code"
      : isPasswordReset
      ? "Password Reset Code"
      : "Verification Code";

    const emailIntro = isLogin2FA
      ? "To complete your login, use the 2FA verification code below:"
      : isPasswordReset
      ? "Use this code to reset your Company Vault password:"
      : "To verify your identity, use the code below:";

    try {
      await transporter.sendMail({
        from,
        to: email,
        subject: emailSubject,
        text: [
          isLogin2FA
            ? "Your Company Vault login 2FA verification code is:"
            : isPasswordReset
            ? "Your Company Vault password reset code is:"
            : "Your Company Vault verification code is:",
          "",
          `    ${otp}`,
          "",
          `This code expires in ${expiryMinutes} minutes.`,
          "",
          "If you did not attempt to sign in, please secure your account immediately.",
          "",
          "— Company Vault Security",
        ].join("\n"),
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 24px;">
            <div style="text-align: center; margin-bottom: 32px;">
              <div style="display: inline-block; background: linear-gradient(135deg, #3b82f6, #6366f1); border-radius: 12px; padding: 12px; margin-bottom: 16px;">
                <svg width="28" height="28" fill="none" viewBox="0 0 24 24" stroke="white" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"/>
                </svg>
              </div>
              <h2 style="color: #1f2937; font-size: 20px; font-weight: 700; margin: 0;">${emailHeading}</h2>
            </div>
            <p style="color: #6b7280; font-size: 14px; line-height: 1.6; margin-bottom: 24px;">
              ${emailIntro}
            </p>
            <div style="background: #f3f4f6; border-radius: 12px; padding: 20px; text-align: center; margin-bottom: 24px;">
              <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #1f2937; font-family: 'Courier New', monospace;">${otp}</span>
            </div>
            <p style="color: #9ca3af; font-size: 12px; text-align: center; margin-bottom: 4px;">
              This code expires in <strong>${expiryMinutes} minutes</strong>.
            </p>
            <p style="color: #9ca3af; font-size: 12px; text-align: center;">
              If you did not attempt to sign in, please secure your account immediately.
            </p>
            <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
            <p style="color: #d1d5db; font-size: 11px; text-align: center;">
              Company Vault Security — Never share this code with anyone.
            </p>
          </div>
        `,
      });

      console.log(`📧 2FA OTP email successfully delivered to ${maskEmail(email)}`);
      return { success: true, message: "OTP sent to email" };
    } catch (mailError) {
      console.error(`❌ SMTP delivery failed to ${maskEmail(email)}:`, mailError.message);
      throw mailError;
    }
  }

  // ════════════════════════════════════════════════
  // TEST MODE: Avoid real delivery, never log plaintext OTP for 2FA
  // ════════════════════════════════════════════════
  if (process.env.NODE_ENV === "test") {
    return { success: true, message: "OTP sent to email (test environment)" };
  }

  // ════════════════════════════════════════════════
  // SECURITY CHECK: If no email service is configured, report the requirement.
  // Never display fake OTPs or log plaintext OTPs to console for 2FA.
  // ════════════════════════════════════════════════
  if (isLogin2FA || process.env.NODE_ENV === "production") {
    throw new Error("SMTP email service is not configured. Two-Factor Authentication requires an active email service to deliver verification codes.");
  }

  console.log(`\n📧 ─── EMAIL OTP (DEV FALLBACK) ────────────`);
  console.log(`   To:      ${maskEmail(email)}`);
  console.log(`   Purpose: ${isPasswordReset ? "Password Reset" : "Verification"}`);
  console.log(`   Code:    ${otp}`);
  console.log(`   Expires in: ${expiryMinutes} minutes`);
  console.log(`───────────────────────────────────────────\n`);

  // Simulate network delay
  await new Promise((resolve) => setTimeout(resolve, 300));

  return { success: true, message: "OTP sent to email (dev fallback: see server console)" };
}

/**
 * Simulate sending a phone OTP via SMS.
 * In production, integrate with Twilio, AWS SNS, etc.
 * For development, logs the OTP to the server console.
 */
async function sendPhoneOTP(phoneNumber, otp) {
  const maskedPhone = phoneNumber ? `${phoneNumber.slice(0, 3)}****${phoneNumber.slice(-2)}` : "";
  console.log(`\n📱 ─── PHONE OTP ──────────────────────────`);
  console.log(`   To:   ${maskedPhone}`);
  if (process.env.NODE_ENV !== "production") {
    console.log(`   Code: ${otp}`);
  }
  console.log(`   Expires in: ${OTP_EXPIRY_MINUTES} minutes`);
  console.log(`───────────────────────────────────────────\n`);

  await new Promise((resolve) => setTimeout(resolve, 300));

  return { success: true, message: "OTP sent to phone (dev: see server console)" };
}

/**
 * Send an email notification to the Admin when a new registration occurs.
 * Wrapped in safe handling; errors should be caught and not crash registration.
 */
async function sendAdminRegistrationNotification(applicantData) {
  const { name, email, requestedRole, registrationTime = new Date() } = applicantData;
  const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL || process.env.ADMIN_EMAIL || process.env.SMTP_USER;

  if (!adminEmail) {
    console.log(`[Admin Notification] No admin email configured to notify for applicant: ${maskEmail(email)}`);
    return { success: false, message: "No admin email configured" };
  }

  const transporter = getTransporter();
  if (transporter && process.env.NODE_ENV !== "test") {
    const smtpUser = process.env.SMTP_USER ? process.env.SMTP_USER.trim() : "";
    let from = process.env.SMTP_FROM ? process.env.SMTP_FROM.trim() : "";
    if (!from || from.includes("your-email@gmail.com")) {
      from = `Company Vault <${smtpUser}>`;
    }

    const appUrl = process.env.CLIENT_URL || process.env.APP_URL || "http://localhost:5173";
    const approvalLink = `${appUrl}/admin?tab=users&filter=pending_approval`;

    try {
      await transporter.sendMail({
        from,
        to: adminEmail,
        subject: `Company Vault — New Registration Pending Approval: ${name}`,
        text: [
          "A new user has registered and is awaiting administrator approval:",
          "",
          `Name: ${name}`,
          `Email: ${email}`,
          `Requested Role: ${requestedRole || "employee"}`,
          `Registration Time: ${new Date(registrationTime).toUTCString()}`,
          "",
          `Review and approve this registration at: ${approvalLink}`,
          "",
          "— Company Vault Security System",
        ].join("\n"),
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
            <h2 style="color: #1f2937; margin-top: 0;">New User Registration Pending Approval</h2>
            <p style="color: #4b5563; font-size: 14px;">A new account has registered and requires administrator approval before access is granted.</p>
            <table style="width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 14px;">
              <tr><td style="padding: 8px 0; color: #6b7280; font-weight: 600;">Applicant Name:</td><td style="padding: 8px 0; color: #111827;">${name}</td></tr>
              <tr><td style="padding: 8px 0; color: #6b7280; font-weight: 600;">Email Address:</td><td style="padding: 8px 0; color: #111827;">${email}</td></tr>
              <tr><td style="padding: 8px 0; color: #6b7280; font-weight: 600;">Requested Role:</td><td style="padding: 8px 0; color: #111827;">${requestedRole || "employee"}</td></tr>
              <tr><td style="padding: 8px 0; color: #6b7280; font-weight: 600;">Registration Time:</td><td style="padding: 8px 0; color: #111827;">${new Date(registrationTime).toUTCString()}</td></tr>
            </table>
            <div style="text-align: center; margin: 28px 0;">
              <a href="${approvalLink}" style="background-color: #6366f1; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: 600; display: inline-block;">Open Approval Dashboard</a>
            </div>
            <p style="color: #9ca3af; font-size: 12px; margin-bottom: 0;">Company Vault Security Alert</p>
          </div>
        `,
      });
      console.log(`📧 Admin notification email dispatched to ${maskEmail(adminEmail)} for new user ${maskEmail(email)}`);
      return { success: true };
    } catch (err) {
      console.error(`❌ Failed to send admin notification email to ${maskEmail(adminEmail)}:`, err.message);
      return { success: false, error: err.message };
    }
  }

  // Non-live or test environment
  console.log(`📧 [Admin Notification (Mock/Test)] New registration for ${maskEmail(email)} notified to ${maskEmail(adminEmail)}`);
  return { success: true };
}

/**
 * Send an email notification to user when a login from an unfamiliar/new device is detected.
 * Wrapped in safe error handling so that notification failure never breaks login.
 */
async function sendNewDeviceLoginNotification(userEmail, deviceData = {}) {
  const { browser, os, ipAddress, loginTime = new Date() } = deviceData;
  const transporter = getTransporter();

  if (transporter && process.env.NODE_ENV !== "test") {
    const smtpUser = process.env.SMTP_USER ? process.env.SMTP_USER.trim() : "";
    let from = process.env.SMTP_FROM ? process.env.SMTP_FROM.trim() : "";
    if (!from || from.includes("your-email@gmail.com")) {
      from = `Company Vault Security <${smtpUser}>`;
    }

    try {
      await transporter.sendMail({
        from,
        to: userEmail,
        subject: "Security Alert: New Device Login to Your Company Vault Account",
        text: [
          "A login from a new or unfamiliar device was detected on your account:",
          "",
          `Device / Browser: ${browser || "Unknown"} on ${os || "Unknown"}`,
          `IP Address: ${ipAddress || "Unknown"}`,
          `Login Time: ${new Date(loginTime).toUTCString()}`,
          "",
          "If this was you, no action is needed.",
          "If you did not initiate this login, please log out all devices immediately from your Active Sessions dashboard and change your password.",
          "",
          "— Company Vault Security Team",
        ].join("\n"),
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #fecaca; border-radius: 12px; background: #fff;">
            <div style="display: flex; align-items: center; margin-bottom: 16px;">
              <span style="font-size: 24px; margin-right: 8px;">🛡️</span>
              <h2 style="color: #991b1b; margin: 0; font-size: 18px;">Security Alert: New Device Login</h2>
            </div>
            <p style="color: #4b5563; font-size: 14px; line-height: 1.5;">
              A login to your Company Vault account was detected from an unfamiliar device or browser environment:
            </p>
            <div style="background: #f9fafb; border-radius: 8px; padding: 16px; margin: 16px 0; font-size: 13px; line-height: 1.6; border: 1px solid #e5e7eb;">
              <div><strong>Device & Browser:</strong> ${browser || "Unknown"} on ${os || "Unknown"}</div>
              <div><strong>IP Address:</strong> ${ipAddress || "Unknown"}</div>
              <div><strong>Timestamp:</strong> ${new Date(loginTime).toUTCString()}</div>
            </div>
            <p style="color: #6b7280; font-size: 12px; line-height: 1.5;">
              If this was you, you can safely disregard this message. If you did not sign in recently, please log in to your account and revoke all sessions from your Security Center.
            </p>
            <p style="color: #9ca3af; font-size: 11px; margin-top: 20px; margin-bottom: 0;">Company Vault Security System</p>
          </div>
        `,
      });
      console.log(`📧 New device login notification email dispatched to ${maskEmail(userEmail)}`);
      return { success: true };
    } catch (err) {
      console.error(`❌ Failed to send new device notification to ${maskEmail(userEmail)}:`, err.message);
      return { success: false, error: err.message };
    }
  }

  // Non-live or test environment
  console.log(`📧 [Security Alert (Mock/Test)] New device login notification for ${maskEmail(userEmail)} (${browser} on ${os})`);
  return { success: true };
}

module.exports = {
  generateOTP,
  getOTPExpiry,
  validateOTP,
  hashOTP,
  otpHashesMatch,
  sendEmailOTP,
  sendAdminRegistrationNotification,
  sendNewDeviceLoginNotification,
  sendPhoneOTP,
  isSMTPConfigured,
  maskEmail,
  getTransporter,
  OTP_LENGTH,
  OTP_EXPIRY_MINUTES,
  MAX_OTP_ATTEMPTS,
};
