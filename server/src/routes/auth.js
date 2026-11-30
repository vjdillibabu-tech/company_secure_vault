
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const passport = require("passport");
const { User, Team, AuditLog, Credential, AccessRequest, Department, CredentialShare, UserSession } = require("../models");
const { verifyToken, requireRole, authorizeRole, ROLE_HIERARCHY, getClientIP } = require("../middleware/auth");
const googleOAuthConfig = require("../config/googleOAuth");
const {
  generateOTP,
  getOTPExpiry,
  hashOTP,
  otpHashesMatch,
  sendEmailOTP,
  sendAdminRegistrationNotification,
  sendNewDeviceLoginNotification,
  maskEmail,
  isResendConfigured,
} = require("../utils/otp");
const { parseUserAgent, isUnfamiliarDevice } = require("../utils/deviceDetector");

const router = express.Router();
const PASSWORD_RESET_OTP_EXPIRY_MINUTES = 5;
const PASSWORD_RESET_TOKEN_EXPIRY = "5m";
const PASSWORD_RESET_MAX_ATTEMPTS = 5;
const PASSWORD_RESET_RESEND_COOLDOWN_MS = 60 * 1000;
const PASSWORD_RESET_RESPONSE = {
  message: "If an account exists for that email, a password reset code has been sent.",
};
const INVALID_PASSWORD_RESET_CODE = "The password reset code is invalid or expired.";

// ── Login 2FA Configuration ──
const LOGIN_2FA_EXPIRY_MINUTES = 5;
const LOGIN_2FA_MAX_ATTEMPTS = 5;
const LOGIN_2FA_COOLDOWN_SECONDS = 60;
const LOGIN_2FA_LOCKOUT_MINUTES = 15;

function hashResetToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// Initialize Passport
router.use(passport.initialize());

// ──────────────────────────────────────────────
// Password reset
// ──────────────────────────────────────────────
router.post("/forgot-password", async (req, res) => {
  try {
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!email) {
      return res.status(400).json({ message: "Email is required." });
    }

    const user = await User.findOne({ email });
    if (user) {
      const lastSentAt = user.passwordReset?.lastSentAt;
      const elapsed = lastSentAt ? Date.now() - new Date(lastSentAt).getTime() : Infinity;
      if (elapsed >= PASSWORD_RESET_RESEND_COOLDOWN_MS) {
        const otp = generateOTP();
        user.passwordReset = {
          otpHash: hashOTP(otp),
          otpExpiresAt: getOTPExpiry(PASSWORD_RESET_OTP_EXPIRY_MINUTES),
          attempts: 0,
          lastSentAt: new Date(),
          resetTokenHash: null,
          resetTokenExpiresAt: null,
        };
        await user.save();

        try {
          // Always use the registered user.email from the database
          await sendEmailOTP(user.email, otp, {
            purpose: "password-reset",
            expiryMinutes: PASSWORD_RESET_OTP_EXPIRY_MINUTES,
          });
        } catch (error) {
          console.error("Password reset email delivery failed:", error.message || error);
          await User.updateOne(
            { _id: user._id, "passwordReset.otpHash": user.passwordReset.otpHash },
            {
              $set: {
                "passwordReset.otpHash": null,
                "passwordReset.otpExpiresAt": null,
                "passwordReset.attempts": 0,
              },
            }
          );
          return res.status(503).json({
            message: "Failed to deliver verification email. Please check your email configuration or try again later.",
          });
        }
      }
    }

    return res.status(202).json(PASSWORD_RESET_RESPONSE);
  } catch (error) {
    console.error("Password reset request error:", error);
    return res.status(500).json({ message: "Unable to process the password reset request." });
  }
});

router.post("/verify-password-reset-otp", async (req, res) => {
  try {
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const { code } = req.body;
    if (!email || typeof code !== "string" || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ message: INVALID_PASSWORD_RESET_CODE });
    }

    const user = await User.findOne({ email }).select("+passwordReset.otpHash");
    const reset = user?.passwordReset;
    const now = new Date();

    if (!user || !reset?.otpHash || !reset.otpExpiresAt) {
      return res.status(400).json({ message: INVALID_PASSWORD_RESET_CODE });
    }

    if (reset.otpExpiresAt <= now) {
      await User.updateOne(
        { _id: user._id },
        {
          $set: {
            "passwordReset.otpHash": null,
            "passwordReset.otpExpiresAt": null,
            "passwordReset.attempts": 0,
          },
        }
      );
      return res.status(400).json({
        message: "The verification code has expired. Please request a new code.",
        expired: true,
      });
    }

    if (reset.attempts >= PASSWORD_RESET_MAX_ATTEMPTS) {
      await User.updateOne(
        { _id: user._id },
        {
          $set: {
            "passwordReset.otpHash": null,
            "passwordReset.otpExpiresAt": null,
            "passwordReset.attempts": 0,
          },
        }
      );
      return res.status(400).json({
        message: "Too many failed attempts. Please request a new code.",
        maxAttemptsReached: true,
      });
    }

    const candidateHash = hashOTP(code);
    if (!otpHashesMatch(reset.otpHash, candidateHash)) {
      const newAttempts = (reset.attempts || 0) + 1;
      if (newAttempts >= PASSWORD_RESET_MAX_ATTEMPTS) {
        await User.updateOne(
          { _id: user._id },
          {
            $set: {
              "passwordReset.otpHash": null,
              "passwordReset.otpExpiresAt": null,
              "passwordReset.attempts": 0,
            },
          }
        );
        return res.status(400).json({
          message: "Too many failed attempts. Please request a new code.",
          maxAttemptsReached: true,
        });
      }

      await User.updateOne(
        {
          _id: user._id,
          "passwordReset.otpHash": reset.otpHash,
          "passwordReset.otpExpiresAt": { $gt: now },
        },
        { $inc: { "passwordReset.attempts": 1 } }
      );

      const remaining = PASSWORD_RESET_MAX_ATTEMPTS - newAttempts;
      return res.status(400).json({
        message: `Incorrect verification code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`,
        attemptsRemaining: remaining,
      });
    }

    const resetToken = jwt.sign(
      {
        userId: user._id.toString(),
        purpose: "password_reset",
        jti: crypto.randomBytes(32).toString("hex"),
      },
      process.env.JWT_SECRET,
      { expiresIn: PASSWORD_RESET_TOKEN_EXPIRY }
    );
    const resetTokenExpiresAt = new Date(Date.now() + 5 * 60 * 1000);
    const claimResult = await User.updateOne(
      {
        _id: user._id,
        "passwordReset.otpHash": reset.otpHash,
        "passwordReset.otpExpiresAt": { $gt: now },
        "passwordReset.attempts": { $lt: PASSWORD_RESET_MAX_ATTEMPTS },
      },
      {
        $set: {
          "passwordReset.otpHash": null,
          "passwordReset.otpExpiresAt": null,
          "passwordReset.attempts": 0,
          "passwordReset.resetTokenHash": hashResetToken(resetToken),
          "passwordReset.resetTokenExpiresAt": resetTokenExpiresAt,
        },
      }
    );

    if (claimResult.matchedCount !== 1) {
      return res.status(400).json({ message: INVALID_PASSWORD_RESET_CODE });
    }

    return res.status(200).json({ message: "Code verified successfully.", resetToken });
  } catch (error) {
    console.error("Password reset code verification error:", error);
    return res.status(500).json({ message: "Unable to verify the password reset code." });
  }
});

router.post("/reset-password", async (req, res) => {
  try {
    const { resetToken, newPassword } = req.body;
    if (typeof resetToken !== "string" || typeof newPassword !== "string" || newPassword.length < 6) {
      return res.status(400).json({ message: "A valid reset token and password of at least 6 characters are required." });
    }

    let decoded;
    try {
      decoded = jwt.verify(resetToken, process.env.JWT_SECRET);
    } catch {
      return res.status(400).json({ message: "The password reset token is invalid or expired." });
    }

    if (!decoded || typeof decoded === "string" || decoded.purpose !== "password_reset" || !decoded.userId) {
      return res.status(400).json({ message: "The password reset token is invalid or expired." });
    }

    const salt = await bcrypt.genSalt(12);
    const hashedPassword = await bcrypt.hash(newPassword, salt);
    const updateResult = await User.updateOne(
      {
        _id: decoded.userId,
        "passwordReset.resetTokenHash": hashResetToken(resetToken),
        "passwordReset.resetTokenExpiresAt": { $gt: new Date() },
      },
      {
        $set: {
          password: hashedPassword,
          "passwordReset.otpHash": null,
          "passwordReset.otpExpiresAt": null,
          "passwordReset.attempts": 0,
          "passwordReset.resetTokenHash": null,
          "passwordReset.resetTokenExpiresAt": null,
        },
      },
      { runValidators: true }
    );

    if (updateResult.matchedCount !== 1) {
      return res.status(400).json({ message: "The password reset token is invalid, expired, or already used." });
    }

    // Audit log
    const user = await User.findById(decoded.userId);
    await AuditLog.create({
      userId: decoded.userId,
      userRole: user?.role || "employee",
      action: "PASSWORD_CHANGE",
      details: "Password reset via OTP verification",
      ipAddress: getClientIP(req),
      result: "success",
    }).catch(() => {});

    return res.status(200).json({ message: "Password reset successfully." });
  } catch (error) {
    console.error("Password reset error:", error);
    return res.status(500).json({ message: "Unable to reset the password." });
  }
});

// ──────────────────────────────────────────────
// POST /api/auth/register
// ──────────────────────────────────────────────
// The role selected during registration becomes the user's permanent role.
// Privileged roles (super_admin, admin, manager) require admin approval.
// Until approved, the user's effective role defaults to "employee" and
// the requested role is stored separately.
// ──────────────────────────────────────────────
router.post("/register", async (req, res) => {
  try {
    const { name, email, password, role, username } = req.body;

    // Validation
    if (!name || !email || !password) {
      return res.status(400).json({ message: "Name, email, and password are required." });
    }

    if (!username) {
      return res.status(400).json({ message: "Username is required." });
    }

    // Validate username format
    if (!/^[a-zA-Z][a-zA-Z0-9_-]{2,29}$/.test(username)) {
      return res.status(400).json({
        message: "Username must start with a letter, be 3-30 characters, and contain only letters, numbers, underscores, or hyphens.",
      });
    }

    // Check if user already exists (email or username)
    const existingEmail = await User.findOne({ email });
    if (existingEmail) {
      return res.status(409).json({ message: "An account with this email already exists." });
    }

    const existingUsername = await User.findOne({ username });
    if (existingUsername) {
      return res.status(409).json({ message: "This username is already taken." });
    }

    // Hash password
    const salt = await bcrypt.genSalt(12);
    const hashedPassword = await bcrypt.hash(password, salt);

    // ═══ ROLE ASSIGNMENT & REGISTRATION APPROVAL LOGIC ═══
    // CRITICAL SECURITY:
    // Never trust role submitted by the frontend.
    // Self-registration as Admin or SuperAdmin is strictly forbidden.
    // All new registrations receive safe default role: "employee"
    // and status: "pending_approval".
    // No usable session token, access token, or JWT is issued upon registration.
    if (role === "admin" || role === "super_admin") {
      return res.status(403).json({
        message: "Registration as Admin is not permitted. An Admin must assign this role.",
      });
    }

    let requestedRole = null;
    if (role && ["manager", "developer"].includes(role)) {
      requestedRole = role;
    }

    const user = await User.create({
      name,
      email,
      username,
      password: hashedPassword,
      role: "employee",
      requestedRole,
      department: "",
      status: "pending_approval",
    });

    // Audit log
    await AuditLog.create({
      userId: user._id,
      userRole: user.role,
      action: "REGISTRATION_SUBMITTED",
      details: requestedRole
        ? `Registration submitted as employee (requested: ${requestedRole}, pending approval)`
        : `Registration submitted for approval as employee`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    // Asynchronously notify admin via email
    sendAdminRegistrationNotification({
      name: user.name,
      email: user.email,
      requestedRole: user.requestedRole,
      registrationTime: user.createdAt,
    }).catch((err) => {
      console.error("Failed to notify admin of new registration:", err.message);
    });

    res.status(201).json({
      message: "Registration submitted successfully. Your account is waiting for Admin approval.",
      status: "pending_approval",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        username: user.username,
        role: user.role,
        requestedRole: user.requestedRole,
        department: user.department,
        status: user.status,
        teamId: user.teamId,
        profilePicture: user.profilePicture,
      },
    });
  } catch (error) {
    console.error("Register error:", error);

    // Handle MongoDB duplicate key error (race condition on unique fields)
    if (error.code === 11000) {
      const field = Object.keys(error.keyValue || {})[0];
      return res.status(409).json({
        message: field === "username"
          ? "This username is already taken."
          : "An account with this email already exists.",
      });
    }

    res.status(500).json({ message: "Server error during registration." });
  }
});

// ──────────────────────────────────────────────
// POST /api/auth/login
// ──────────────────────────────────────────────
// After login, the backend retrieves the user's role from the database
// and returns it. The frontend redirects to the role-based dashboard.
// The user NEVER selects a role during login.
// ──────────────────────────────────────────────
// POST /api/auth/login — Step 1: Verify Credentials & Issue 2FA Challenge
// Requires valid email and password.
// Enforces Two-Factor Authentication (2FA) for all roles (Admin, Manager, Employee, etc.).
// Does NOT issue JWT authentication tokens until 2FA OTP is verified.
// ──────────────────────────────────────────────
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required." });
    }

    // Find user and explicitly include password field
    const user = await User.findOne({ email }).select("+password +loginOTP.codeHash");
    if (!user) {
      // Audit log for failed login attempt
      await AuditLog.create({
        userId: null,
        userRole: null,
        action: "LOGIN",
        details: `Failed login attempt for email: ${email} (account not found)`,
        ipAddress: getClientIP(req),
        result: "failure",
      }).catch(() => {});

      return res.status(401).json({ message: "Invalid email or password." });
    }

    // Check account status
    if (user.status === "pending_approval") {
      return res.status(403).json({ message: "Your account is waiting for Admin approval." });
    }

    if (user.status === "rejected") {
      return res.status(403).json({ message: "Your account registration has been rejected." });
    }

    if (user.status === "revoked") {
      return res.status(403).json({ message: "Your account access has been revoked. Contact an administrator." });
    }

    if (user.status === "suspended") {
      return res.status(403).json({ message: "Your account has been suspended. Contact an administrator." });
    }

    if (user.status === "inactive") {
      return res.status(403).json({ message: "Your account is inactive. Contact an administrator." });
    }

    // Compare password
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      // Audit log for failed login
      await AuditLog.create({
        userId: user._id,
        userRole: user.role,
        action: "LOGIN",
        details: "Failed login attempt (wrong password)",
        ipAddress: getClientIP(req),
        result: "failure",
      }).catch(() => {});

      return res.status(401).json({ message: "Invalid email or password." });
    }

    // Check if account 2FA verification is currently locked
    const now = Date.now();
    if (user.loginOTP?.lockedUntil && new Date(user.loginOTP.lockedUntil).getTime() > now) {
      const waitMinutes = Math.ceil((new Date(user.loginOTP.lockedUntil).getTime() - now) / (60 * 1000));
      return res.status(429).json({
        message: `Account verification is temporarily locked due to too many failed attempts. Please try again in ${waitMinutes} minute(s).`,
      });
    }

    // Check if email service is configured (Requirement 12)
    const isConfigured = isResendConfigured();
    if (!isConfigured && process.env.NODE_ENV !== "test") {
      return res.status(503).json({
        message: "Two-Factor Authentication email service is not configured. An active SMTP email service is required to deliver your login verification code. Please contact your administrator.",
        requireEmailConfig: true,
      });
    }

    // Generate 6-digit numeric OTP and hash it immediately
    const otp = generateOTP();
    const hashed = hashOTP(otp);

    user.loginOTP = {
      codeHash: hashed,
      expiresAt: new Date(now + LOGIN_2FA_EXPIRY_MINUTES * 60 * 1000),
      attempts: 0,
      lastSentAt: new Date(now),
      lockedUntil: null,
    };
    await user.save();

    // Deliver OTP via registered email
    try {
      await sendEmailOTP(user.email, otp, {
        purpose: "login-2fa",
        expiryMinutes: LOGIN_2FA_EXPIRY_MINUTES,
      });
    } catch (mailError) {
      console.error("Failed to deliver login 2FA OTP:", mailError.message || mailError);
      user.loginOTP.codeHash = null;
      await user.save();
      return res.status(503).json({
        message: "Failed to deliver verification email. Please check your email configuration or try again later.",
      });
    }

    // Audit log: credentials verified & 2FA challenge dispatched
    await AuditLog.create({
      userId: user._id,
      userRole: user.role,
      action: "LOGIN",
      details: "Password verified; login 2FA verification code dispatched to email",
      ipAddress: getClientIP(req),
      result: "success",
    }).catch(() => {});

    // Generate temporary 2FA verification session token (valid for 10 minutes)
    // NOTE: This is NOT the authenticated session token; it cannot access vault credentials
    const loginSessionToken = jwt.sign(
      { userId: user._id.toString(), email: user.email, type: "login_2fa" },
      process.env.JWT_SECRET,
      { expiresIn: "10m" }
    );

    return res.status(200).json({
      require2FA: true,
      loginSessionToken,
      email: maskEmail(user.email),
      message: "A 6-digit verification code has been sent to your registered email.",
      expiresIn: LOGIN_2FA_EXPIRY_MINUTES * 60,
      resendCooldown: LOGIN_2FA_COOLDOWN_SECONDS,
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ message: "Server error during login." });
  }
});

// ──────────────────────────────────────────────
// POST /api/auth/login/verify-2fa — Step 2: Verify Login OTP & Issue JWT
// ──────────────────────────────────────────────
const handleVerifyLogin2FA = async (req, res) => {
  try {
    const { loginSessionToken, code } = req.body;

    if (!loginSessionToken) {
      return res.status(401).json({ message: "Login verification session missing or expired. Please sign in again." });
    }

    if (!code || typeof code !== "string" || !/^\d{6}$/.test(code.trim())) {
      return res.status(400).json({ message: "Please enter a valid 6-digit verification code." });
    }

    let payload;
    try {
      payload = jwt.verify(loginSessionToken, process.env.JWT_SECRET);
      if (payload.type !== "login_2fa") {
        return res.status(401).json({ message: "Invalid verification session. Please sign in again." });
      }
    } catch {
      return res.status(401).json({ message: "Verification session has expired. Please sign in again." });
    }

    const user = await User.findById(payload.userId).select("+loginOTP.codeHash");
    if (!user) {
      return res.status(401).json({ message: "User account not found. Please sign in again." });
    }

    if (user.status === "pending_approval") {
      return res.status(403).json({ message: "Your account is waiting for Admin approval." });
    }

    if (user.status === "rejected") {
      return res.status(403).json({ message: "Your account registration has been rejected." });
    }

    if (user.status === "revoked") {
      return res.status(403).json({ message: "Your account access has been revoked. Contact an administrator." });
    }

    if (user.status === "suspended") {
      return res.status(403).json({ message: "Your account has been suspended. Contact an administrator." });
    }

    if (user.status === "inactive") {
      return res.status(403).json({ message: "Your account is inactive. Contact an administrator." });
    }

    const now = Date.now();

    // Check lockout
    if (user.loginOTP?.lockedUntil && new Date(user.loginOTP.lockedUntil).getTime() > now) {
      const waitMinutes = Math.ceil((new Date(user.loginOTP.lockedUntil).getTime() - now) / (60 * 1000));
      return res.status(429).json({
        message: `Account verification is temporarily locked due to too many failed attempts. Please try again in ${waitMinutes} minute(s).`,
      });
    }

    // Check expiry
    if (!user.loginOTP?.codeHash || !user.loginOTP.expiresAt || now > new Date(user.loginOTP.expiresAt).getTime()) {
      user.loginOTP = { codeHash: null, expiresAt: null, attempts: 0, lastSentAt: null, lockedUntil: null };
      await user.save();
      return res.status(400).json({ message: "Verification code has expired. Please request a new code or sign in again." });
    }

    // Check max attempts
    if (user.loginOTP.attempts >= LOGIN_2FA_MAX_ATTEMPTS) {
      user.loginOTP.lockedUntil = new Date(now + LOGIN_2FA_LOCKOUT_MINUTES * 60 * 1000);
      user.loginOTP.codeHash = null;
      await user.save();
      return res.status(429).json({
        message: `Maximum attempts reached. Verification is locked for ${LOGIN_2FA_LOCKOUT_MINUTES} minutes.`,
      });
    }

    // Timing-safe OTP hash comparison
    const candidateHash = hashOTP(code.trim());
    const isMatch = otpHashesMatch(user.loginOTP.codeHash, candidateHash);

    if (!isMatch) {
      user.loginOTP.attempts = (user.loginOTP.attempts || 0) + 1;
      const remaining = LOGIN_2FA_MAX_ATTEMPTS - user.loginOTP.attempts;

      if (user.loginOTP.attempts >= LOGIN_2FA_MAX_ATTEMPTS) {
        user.loginOTP.lockedUntil = new Date(now + LOGIN_2FA_LOCKOUT_MINUTES * 60 * 1000);
        user.loginOTP.codeHash = null;
        await user.save();

        await AuditLog.create({
          userId: user._id,
          userRole: user.role,
          action: "LOGIN",
          details: `Login 2FA failed: maximum attempts reached. Account locked for ${LOGIN_2FA_LOCKOUT_MINUTES}m`,
          ipAddress: getClientIP(req),
          result: "failure",
        }).catch(() => {});

        return res.status(429).json({
          message: `Maximum ${LOGIN_2FA_MAX_ATTEMPTS} incorrect attempts reached. Verification is locked for ${LOGIN_2FA_LOCKOUT_MINUTES} minutes.`,
        });
      }

      await user.save();

      await AuditLog.create({
        userId: user._id,
        userRole: user.role,
        action: "LOGIN",
        details: `Failed login 2FA code attempt (${user.loginOTP.attempts}/${LOGIN_2FA_MAX_ATTEMPTS})`,
        ipAddress: getClientIP(req),
        result: "failure",
      }).catch(() => {});

      return res.status(400).json({
        message: `Invalid verification code. ${remaining} attempt(s) remaining.`,
        remainingAttempts: remaining,
      });
    }

    // ═══ SUCCESS: Anti-Replay Protection ═══
    // Immediately clear stored OTP hash so it can never be reused
    user.loginOTP = {
      codeHash: null,
      expiresAt: null,
      attempts: 0,
      lastSentAt: null,
      lockedUntil: null,
    };
    await user.save();

    // ═══ ACTIVE SESSION & DEVICE SECURITY CREATION ═══
    const userAgent = req.headers["user-agent"] || "";
    const deviceInfo = parseUserAgent(userAgent);
    const clientIp = getClientIP(req);

    // Look up prior sessions for this user to detect unfamiliar environments
    const priorSessions = await UserSession.find({ userId: user._id }, "browser os device createdAt");
    const isNew = await isUnfamiliarDevice(priorSessions, deviceInfo);

    if (isNew) {
      await AuditLog.create({
        userId: user._id,
        userRole: user.role,
        action: "NEW_DEVICE_LOGIN",
        details: `New device login detected: ${deviceInfo.browser} on ${deviceInfo.os} (${deviceInfo.device}) from IP ${clientIp}`,
        ipAddress: clientIp,
        result: "success",
      }).catch(() => {});

      // Asynchronously trigger new device security alert email (non-blocking)
      sendNewDeviceLoginNotification(user.email, {
        browser: deviceInfo.browser,
        os: deviceInfo.os,
        ipAddress: clientIp,
        loginTime: new Date(now),
      }).catch((err) => {
        console.error("New device notification error:", err.message);
      });
    }

    // Cryptographic Session ID and Refresh Token Family
    const sessionId = crypto.randomUUID();
    const familyId = crypto.randomUUID();
    const rawRefreshToken = crypto.randomBytes(32).toString("hex");
    const refreshTokenHash = crypto.createHash("sha256").update(rawRefreshToken).digest("hex");
    const sessionExpiry = new Date(now + 7 * 24 * 60 * 60 * 1000); // 7 days

    await UserSession.create({
      userId: user._id,
      sessionId,
      familyId,
      device: deviceInfo.device,
      browser: deviceInfo.browser,
      os: deviceInfo.os,
      userAgent,
      ipAddress: clientIp,
      loginAt: new Date(now),
      lastActiveAt: new Date(now),
      expiresAt: sessionExpiry,
      refreshTokenHash,
      status: "ACTIVE",
      isNewDevice: isNew,
    });

    // Generate real vault JWT token associated with sessionId
    const token = jwt.sign(
      { userId: user._id, sessionId },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    // Audit log successful authenticated login & session creation
    await AuditLog.create({
      userId: user._id,
      userRole: user.role,
      action: "LOGIN",
      sessionId,
      details: "Successful login with Two-Factor Authentication (2FA)",
      ipAddress: clientIp,
      result: "success",
    }).catch(() => {});

    await AuditLog.create({
      userId: user._id,
      userRole: user.role,
      action: "SESSION_CREATED",
      sessionId,
      details: `Active session created on ${deviceInfo.browser} (${deviceInfo.os})`,
      ipAddress: clientIp,
      result: "success",
    }).catch(() => {});

    return res.status(200).json({
      message: "Login successful.",
      token,
      refreshToken: rawRefreshToken,
      sessionId,
      session: {
        sessionId,
        device: deviceInfo.device,
        browser: deviceInfo.browser,
        os: deviceInfo.os,
        isNewDevice: isNew,
      },
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        username: user.username,
        role: user.role,
        requestedRole: user.requestedRole,
        department: user.department || "",
        status: user.status,
        teamId: user.teamId,
        profilePicture: user.profilePicture,
      },
    });
  } catch (error) {
    console.error("2FA verify error:", error);
    return res.status(500).json({ message: "Server error during 2FA verification." });
  }
};

router.post("/login/verify-2fa", handleVerifyLogin2FA);
router.post("/verify-login-2fa", handleVerifyLogin2FA);

// ──────────────────────────────────────────────
// POST /api/auth/login/resend-2fa — Resend 2FA OTP with 60s Cooldown
// ──────────────────────────────────────────────
const handleResendLogin2FA = async (req, res) => {
  try {
    const { loginSessionToken } = req.body;

    if (!loginSessionToken) {
      return res.status(401).json({ message: "Login verification session missing or expired. Please sign in again." });
    }

    let payload;
    try {
      payload = jwt.verify(loginSessionToken, process.env.JWT_SECRET);
      if (payload.type !== "login_2fa") {
        return res.status(401).json({ message: "Invalid verification session. Please sign in again." });
      }
    } catch {
      return res.status(401).json({ message: "Verification session has expired. Please sign in again." });
    }

    const user = await User.findById(payload.userId).select("+loginOTP.codeHash");
    if (!user) {
      return res.status(401).json({ message: "User account not found." });
    }

    const now = Date.now();

    // Check lockout
    if (user.loginOTP?.lockedUntil && new Date(user.loginOTP.lockedUntil).getTime() > now) {
      const waitMinutes = Math.ceil((new Date(user.loginOTP.lockedUntil).getTime() - now) / (60 * 1000));
      return res.status(429).json({
        message: `Account verification is locked. Please try again in ${waitMinutes} minute(s).`,
      });
    }

    // Enforce 60-second cooldown
    const lastSent = user.loginOTP?.lastSentAt ? new Date(user.loginOTP.lastSentAt).getTime() : 0;
    const diffSec = (now - lastSent) / 1000;
    if (diffSec < LOGIN_2FA_COOLDOWN_SECONDS) {
      const waitSec = Math.ceil(LOGIN_2FA_COOLDOWN_SECONDS - diffSec);
      return res.status(429).json({
        message: `Please wait ${waitSec} second(s) before requesting a new verification code.`,
        retryAfter: waitSec,
      });
    }

    // Check email service
    const isConfigured = isResendConfigured();
    if (!isConfigured && process.env.NODE_ENV !== "test") {
      return res.status(503).json({
        message: "Two-Factor Authentication email service is not configured. Please contact your administrator.",
        requireEmailConfig: true,
      });
    }

    // Generate fresh OTP
    const otp = generateOTP();
    user.loginOTP = {
      codeHash: hashOTP(otp),
      expiresAt: new Date(now + LOGIN_2FA_EXPIRY_MINUTES * 60 * 1000),
      attempts: 0,
      lastSentAt: new Date(now),
      lockedUntil: null,
    };
    await user.save();

    try {
      await sendEmailOTP(user.email, otp, {
        purpose: "login-2fa",
        expiryMinutes: LOGIN_2FA_EXPIRY_MINUTES,
      });
    } catch (mailError) {
      console.error("Failed to resend login 2FA OTP:", mailError.message || mailError);
      user.loginOTP.codeHash = null;
      await user.save();
      return res.status(503).json({
        message: "Failed to send verification email. Please check your email configuration or try again later.",
      });
    }

    await AuditLog.create({
      userId: user._id,
      userRole: user.role,
      action: "LOGIN",
      details: "Resent Two-Factor Authentication login code",
      ipAddress: getClientIP(req),
      result: "success",
    }).catch(() => {});

    return res.status(200).json({
      message: "A new 6-digit verification code has been sent to your email.",
      resendCooldown: LOGIN_2FA_COOLDOWN_SECONDS,
      expiresIn: LOGIN_2FA_EXPIRY_MINUTES * 60,
    });
  } catch (error) {
    console.error("Resend 2FA error:", error);
    return res.status(500).json({ message: "Server error while resending verification code." });
  }
};

router.post("/login/resend-2fa", handleResendLogin2FA);
router.post("/resend-login-2fa", handleResendLogin2FA);

// ──────────────────────────────────────────────
// POST /api/auth/refresh-token — Refresh Token Rotation & Reuse Detection
// ──────────────────────────────────────────────
router.post("/refresh-token", async (req, res) => {
  try {
    const { refreshToken, sessionId } = req.body || {};

    if (!refreshToken || typeof refreshToken !== "string") {
      return res.status(400).json({ message: "Refresh token is required." });
    }

    const candidateHash = crypto.createHash("sha256").update(refreshToken.trim()).digest("hex");

    // Locate session: by sessionId if provided, or by candidateHash in refreshTokenHash or rotatedTokenHashes
    let session = null;
    if (sessionId) {
      session = await UserSession.findOne({ sessionId }).select("+refreshTokenHash +rotatedTokenHashes");
    } else {
      session = await UserSession.findOne({
        $or: [
          { refreshTokenHash: candidateHash },
          { rotatedTokenHashes: candidateHash },
        ],
      }).select("+refreshTokenHash +rotatedTokenHashes");
    }

    if (!session) {
      return res.status(401).json({ message: "Invalid or expired refresh token." });
    }

    // ═══ REFRESH TOKEN REUSE DETECTION (Requirement 7) ═══
    // If a previously rotated token hash is presented, the token has been compromised!
    const isRotatedReuse = session.rotatedTokenHashes && session.rotatedTokenHashes.includes(candidateHash);
    if (isRotatedReuse) {
      session.status = "REVOKED";
      session.revokedReason = "REFRESH_TOKEN_REUSE_DETECTED";
      session.revokedAt = new Date();
      await session.save();

      // Revoke all sessions sharing the same token family
      await UserSession.updateMany(
        { familyId: session.familyId, status: "ACTIVE" },
        {
          $set: {
            status: "REVOKED",
            revokedReason: "REFRESH_TOKEN_REUSE_DETECTED",
            revokedAt: new Date(),
          },
        }
      );

      await AuditLog.create({
        userId: session.userId,
        action: "REFRESH_TOKEN_REUSE_DETECTED",
        sessionId: session.sessionId,
        details: "Compromised refresh token reuse detected. Token family revoked.",
        ipAddress: getClientIP(req),
        result: "failure",
      }).catch(() => {});

      return res.status(403).json({
        message: "Security violation: Refresh token reuse detected. All sessions in this family have been revoked.",
        code: "REFRESH_TOKEN_REUSE_DETECTED",
      });
    }

    // Check if session status is not ACTIVE
    if (session.status === "REVOKED") {
      return res.status(403).json({ message: "Session has been revoked. Please sign in again." });
    }

    // Check if session has expired
    const now = Date.now();
    if (session.expiresAt && now > new Date(session.expiresAt).getTime()) {
      session.status = "EXPIRED";
      await session.save();
      return res.status(401).json({ message: "Session has expired. Please sign in again." });
    }

    // Check hash match
    if (session.refreshTokenHash !== candidateHash) {
      return res.status(401).json({ message: "Invalid refresh token." });
    }

    // Check target user account approval / status
    const user = await User.findById(session.userId);
    if (!user || user.status !== "active") {
      return res.status(403).json({ message: "Account is not active or has been disabled." });
    }

    // Rotate refresh token
    const newRawRefreshToken = crypto.randomBytes(32).toString("hex");
    const newHash = crypto.createHash("sha256").update(newRawRefreshToken).digest("hex");
    const newExpiry = new Date(now + 7 * 24 * 60 * 60 * 1000); // 7 days

    // Atomic update condition on current refreshTokenHash to prevent concurrent race conditions
    const updatedSession = await UserSession.findOneAndUpdate(
      { _id: session._id, refreshTokenHash: candidateHash, status: "ACTIVE" },
      {
        $set: {
          refreshTokenHash: newHash,
          lastActiveAt: new Date(now),
          expiresAt: newExpiry,
        },
        $push: {
          rotatedTokenHashes: { $each: [candidateHash], $slice: -20 },
        },
      },
      { new: true }
    );

    if (!updatedSession) {
      // Another concurrent refresh request just used this token
      return res.status(409).json({ message: "Concurrent token refresh conflict. Please retry." });
    }

    // Issue new access token
    const newAccessToken = jwt.sign(
      { userId: user._id, sessionId: session.sessionId },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    await AuditLog.create({
      userId: user._id,
      userRole: user.role,
      action: "SESSION_REFRESHED",
      sessionId: session.sessionId,
      details: "Session token successfully rotated",
      ipAddress: getClientIP(req),
      result: "success",
    }).catch(() => {});

    return res.status(200).json({
      token: newAccessToken,
      refreshToken: newRawRefreshToken,
      sessionId: session.sessionId,
      expiresIn: 7 * 24 * 60 * 60,
    });
  } catch (error) {
    console.error("Refresh token error:", error);
    return res.status(500).json({ message: "Server error during token refresh." });
  }
});

// ──────────────────────────────────────────────
// GET /api/auth/sessions — List User's Active Sessions
// ──────────────────────────────────────────────
router.get("/sessions", verifyToken, async (req, res) => {
  try {
    const sessions = await UserSession.find(
      { userId: req.user.userId },
      "sessionId device browser os ipAddress loginAt lastActiveAt expiresAt status isNewDevice createdAt"
    ).sort({ lastActiveAt: -1 });

    const currentSessionId = req.user.sessionId || null;

    const formattedSessions = sessions.map((s) => ({
      sessionId: s.sessionId,
      device: s.device,
      browser: s.browser,
      os: s.os,
      ipAddress: s.ipAddress,
      loginAt: s.loginAt,
      lastActiveAt: s.lastActiveAt,
      expiresAt: s.expiresAt,
      status: s.status,
      isNewDevice: s.isNewDevice,
      isCurrent: currentSessionId ? s.sessionId === currentSessionId : false,
    }));

    res.status(200).json({
      sessions: formattedSessions,
      currentSessionId,
    });
  } catch (error) {
    console.error("Fetch sessions error:", error);
    res.status(500).json({ message: "Server error while fetching active sessions." });
  }
});

// ──────────────────────────────────────────────
// POST /api/auth/sessions/:sessionId/revoke — Logout Individual Session
// ──────────────────────────────────────────────
router.post("/sessions/:sessionId/revoke", verifyToken, async (req, res) => {
  try {
    const { sessionId } = req.params;
    const session = await UserSession.findOne({ sessionId });

    if (!session) {
      return res.status(404).json({ message: "Session not found." });
    }

    // Ownership check: user can only revoke their own session!
    if (session.userId.toString() !== req.user.userId) {
      return res.status(403).json({ message: "You cannot revoke another user's session." });
    }

    session.status = "REVOKED";
    session.revokedAt = new Date();
    session.revokedReason = "USER_LOGOUT";
    session.revokedBy = req.user.userId;
    await session.save();

    await AuditLog.create({
      userId: req.user.userId,
      userRole: req.user.role,
      action: "SESSION_REVOKED",
      sessionId: session.sessionId,
      details: `User revoked session on ${session.browser} (${session.os})`,
      ipAddress: getClientIP(req),
      result: "success",
    }).catch(() => {});

    res.status(200).json({ message: "Session revoked successfully.", sessionId });
  } catch (error) {
    console.error("Revoke session error:", error);
    res.status(500).json({ message: "Server error while revoking session." });
  }
});

// ──────────────────────────────────────────────
// POST /api/auth/sessions/revoke-others — Logout All Other Devices
// ──────────────────────────────────────────────
router.post("/sessions/revoke-others", verifyToken, async (req, res) => {
  try {
    const currentSessionId = req.user.sessionId;
    const filter = {
      userId: req.user.userId,
      status: "ACTIVE",
    };
    if (currentSessionId) {
      filter.sessionId = { $ne: currentSessionId };
    }

    const result = await UserSession.updateMany(filter, {
      $set: {
        status: "REVOKED",
        revokedAt: new Date(),
        revokedReason: "LOGOUT_ALL_OTHER_DEVICES",
        revokedBy: req.user.userId,
      },
    });

    await AuditLog.create({
      userId: req.user.userId,
      userRole: req.user.role,
      action: "LOGOUT_ALL_OTHER_DEVICES",
      sessionId: currentSessionId || null,
      details: `User logged out all other devices (${result.modifiedCount} session(s) revoked)`,
      ipAddress: getClientIP(req),
      result: "success",
    }).catch(() => {});

    res.status(200).json({
      message: "Logged out from all other devices successfully.",
      revokedCount: result.modifiedCount,
    });
  } catch (error) {
    console.error("Revoke other sessions error:", error);
    res.status(500).json({ message: "Server error while revoking other sessions." });
  }
});

// ──────────────────────────────────────────────
// POST /api/auth/sessions/revoke-all — Logout All Devices (Including Current)
// ──────────────────────────────────────────────
router.post("/sessions/revoke-all", verifyToken, async (req, res) => {
  try {
    const result = await UserSession.updateMany(
      { userId: req.user.userId, status: "ACTIVE" },
      {
        $set: {
          status: "REVOKED",
          revokedAt: new Date(),
          revokedReason: "LOGOUT_ALL_DEVICES",
          revokedBy: req.user.userId,
        },
      }
    );

    await AuditLog.create({
      userId: req.user.userId,
      userRole: req.user.role,
      action: "LOGOUT_ALL_DEVICES",
      sessionId: req.user.sessionId || null,
      details: `User logged out of all devices (${result.modifiedCount} session(s) revoked)`,
      ipAddress: getClientIP(req),
      result: "success",
    }).catch(() => {});

    res.status(200).json({
      message: "Logged out from all devices successfully.",
      revokedCount: result.modifiedCount,
    });
  } catch (error) {
    console.error("Revoke all sessions error:", error);
    res.status(500).json({ message: "Server error while revoking all sessions." });
  }
});

// ──────────────────────────────────────────────
// GET /api/auth/admin/sessions — Company-Wide Session Management
// Admin: Company-wide | Manager: Department-scoped | Employee: Blocked (403)
// ──────────────────────────────────────────────
router.get("/admin/sessions", verifyToken, requireRole("admin", "super_admin", "manager"), async (req, res) => {
  try {
    const { role, department, userId } = req.user;
    const { status, search, userId: queryUserId } = req.query;

    const query = {};

    if (status && ["ACTIVE", "REVOKED", "EXPIRED"].includes(status.toUpperCase())) {
      query.status = status.toUpperCase();
    }

    if (queryUserId) {
      query.userId = queryUserId;
    }

    // Role-based scoping:
    // Admin / SuperAdmin: company-wide sessions
    // Manager: ONLY eligible employees within their assigned department (+ the manager)
    if (role === "manager") {
      let mgrDept = department?.trim() || "";
      if (!mgrDept) {
        const managedDept = await Department.findOne({ managerId: userId });
        if (managedDept) {
          mgrDept = managedDept.name;
        }
      }

      if (!mgrDept) {
        return res.status(200).json({ success: true, sessions: [], total: 0 });
      }

      const deptUsers = await User.find(
        { department: { $regex: new RegExp(`^${mgrDept.trim()}$`, "i") } },
        "_id"
      );
      const deptUserIds = deptUsers.map((e) => e._id);
      // Ensure manager's own ID is included
      if (!deptUserIds.some((id) => id.toString() === userId.toString())) {
        deptUserIds.push(userId);
      }

      if (query.userId) {
        // If queryUserId was specified, verify it belongs to manager's department
        if (!deptUserIds.some((id) => id.toString() === query.userId.toString())) {
          return res.status(200).json({ success: true, sessions: [], total: 0 });
        }
      } else {
        query.userId = { $in: deptUserIds };
      }
    }

    const sessions = await UserSession.find(
      query,
      "sessionId userId device browser os ipAddress loginAt lastActiveAt expiresAt status isNewDevice revokedAt revokedReason"
    )
      .populate("userId", "name email role department")
      .sort({ lastActiveAt: -1 })
      .lean();

    // Search filtering (by name, email, department, device, browser, os, ip)
    let filteredSessions = sessions;
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filteredSessions = sessions.filter(
        (s) =>
          s.userId?.name?.toLowerCase().includes(q) ||
          s.userId?.email?.toLowerCase().includes(q) ||
          s.userId?.department?.toLowerCase().includes(q) ||
          s.browser?.toLowerCase().includes(q) ||
          s.os?.toLowerCase().includes(q) ||
          s.ipAddress?.toLowerCase().includes(q)
      );
    }

    res.status(200).json({
      success: true,
      sessions: filteredSessions,
      total: filteredSessions.length,
    });
  } catch (error) {
    console.error("Admin fetch sessions error:", error);
    res.status(500).json({ message: "Server error while fetching sessions." });
  }
});

// ──────────────────────────────────────────────
// POST /api/auth/admin/sessions/:sessionId/revoke — Revoke Session
// Admin: company-wide | Manager: department employees only
// ──────────────────────────────────────────────
router.post("/admin/sessions/:sessionId/revoke", verifyToken, requireRole("admin", "super_admin", "manager"), async (req, res) => {
  try {
    const { sessionId } = req.params;
    const { reason } = req.body || {};
    const { role, department, userId } = req.user;

    const session = await UserSession.findOne({ sessionId });
    if (!session) {
      return res.status(404).json({ message: "Session not found." });
    }

    // Manager RBAC: ensure target session belongs to user in manager's assigned department
    if (role === "manager") {
      let mgrDept = department?.trim() || "";
      if (!mgrDept) {
        const managedDept = await Department.findOne({ managerId: userId });
        if (managedDept) mgrDept = managedDept.name;
      }

      const targetUser = await User.findById(session.userId);
      const targetDept = targetUser?.department ? targetUser.department.trim().toLowerCase() : "";
      if (!mgrDept || !targetDept || targetDept !== mgrDept.toLowerCase()) {
        return res.status(403).json({
          message: "Access denied. You can only revoke sessions for users within your assigned department.",
        });
      }
    }

    session.status = "REVOKED";
    session.revokedAt = new Date();
    session.revokedReason = reason || (role === "manager" ? "MANAGER_REVOKED" : "ADMIN_REVOKED");
    session.revokedBy = userId;
    await session.save();

    await AuditLog.create({
      userId,
      userRole: role,
      action: role === "manager" ? "SESSION_REVOKED" : "ADMIN_SESSION_REVOKED",
      targetUserId: session.userId,
      sessionId: session.sessionId,
      details: `${role === "manager" ? "Manager" : "Admin"} revoked session on ${session.browser} (${session.os})${reason ? `: ${reason}` : ""}`,
      ipAddress: getClientIP(req),
      result: "success",
    }).catch(() => {});

    res.status(200).json({
      success: true,
      message: "Session revoked successfully.",
      sessionId,
      session,
    });
  } catch (error) {
    console.error("Admin revoke session error:", error);
    res.status(500).json({ message: "Server error while revoking session." });
  }
});

// ──────────────────────────────────────────────
// POST /api/auth/logout — Audit-logged logout with session revocation
// ──────────────────────────────────────────────
router.post("/logout", verifyToken, async (req, res) => {
  try {
    if (req.user?.sessionId) {
      await UserSession.updateOne(
        { sessionId: req.user.sessionId, status: "ACTIVE" },
        {
          $set: {
            status: "REVOKED",
            revokedAt: new Date(),
            revokedReason: "USER_LOGOUT",
            revokedBy: req.user.userId,
          },
        }
      );
    }

    await AuditLog.create({
      userId: req.user.userId,
      userRole: req.user.role,
      action: "SESSION_LOGOUT",
      sessionId: req.user.sessionId || null,
      details: "User logged out current session",
      ipAddress: getClientIP(req),
      result: "success",
    }).catch(() => {});

    res.status(200).json({ message: "Logged out successfully." });
  } catch (error) {
    console.error("Logout error:", error);
    res.status(200).json({ message: "Logged out." });
  }
});

// ──────────────────────────────────────────────
// GET /api/auth/me — Get current user profile
// ──────────────────────────────────────────────
// This endpoint is the source of truth for the frontend.
// The role returned here comes directly from the database.
// ──────────────────────────────────────────────
router.get("/me", verifyToken, async (req, res) => {
  try {
    const user = await User.findById(req.user.userId);
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    // Keep manager department synchronized with Department.managerId if empty
    if (user.role === "manager" && (!user.department || !user.department.trim())) {
      const managedDept = await Department.findOne({ managerId: user._id });
      if (managedDept) {
        user.department = managedDept.name;
        await user.save();
      }
    }

    res.status(200).json({
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        username: user.username,
        role: user.role,            // From DATABASE — source of truth
        requestedRole: user.requestedRole,
        department: user.department || "",
        status: user.status,
        teamId: user.teamId,
        profilePicture: user.profilePicture,
        googleLinked: !!user.googleId, // Indicates if Google account is linked
        googleEmail: user.googleEmail, // The linked Google email (masked for security)
      },
    });
  } catch (error) {
    console.error("Get profile error:", error);
    res.status(500).json({ message: "Server error while fetching profile." });
  }
});

// ──────────────────────────────────────────────
// PUT /api/auth/profile — Update name/email/picture
// ──────────────────────────────────────────────
// NOTE: The role field is NEVER accepted from this endpoint.
// Users cannot change their own role.
// ──────────────────────────────────────────────
router.put("/profile", verifyToken, async (req, res) => {
  try {
    const { name, email, profilePicture } = req.body;
    const user = await User.findById(req.user.userId);

    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    // ═══ SECURITY: Ignore any role field in the request body ═══
    // The profile update endpoint NEVER allows role changes.

    // Check if email is being changed and if it's already taken
    if (email && email !== user.email) {
      const existing = await User.findOne({ email });
      if (existing) {
        return res.status(409).json({ message: "This email is already in use." });
      }
      user.email = email;
    }

    if (name) user.name = name;
    if (profilePicture !== undefined) user.profilePicture = profilePicture;

    await user.save();

    // Audit log
    await AuditLog.create({
      userId: user._id,
      userRole: req.user.role,
      action: "PROFILE_UPDATE",
      ipAddress: getClientIP(req),
      result: "success",
    });

    res.status(200).json({
      message: "Profile updated successfully.",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        username: user.username,
        role: user.role,
        requestedRole: user.requestedRole,
        department: user.department || "",
        status: user.status,
        teamId: user.teamId,
        profilePicture: user.profilePicture,
      },
    });
  } catch (error) {
    console.error("Update profile error:", error);
    res.status(500).json({ message: "Server error while updating profile." });
  }
});

// ──────────────────────────────────────────────
// PUT /api/auth/change-password
// Requires current password verification (bcrypt.compare)
// ──────────────────────────────────────────────
router.put("/change-password", verifyToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: "Current password and new password are required." });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ message: "New password must be at least 6 characters." });
    }

    // Fetch user with password field
    const user = await User.findById(req.user.userId).select("+password");
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    // Verify current password
    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(403).json({ message: "Current password is incorrect." });
    }

    // Hash and save new password
    const salt = await bcrypt.genSalt(12);
    user.password = await bcrypt.hash(newPassword, salt);
    await user.save();

    // Audit log
    await AuditLog.create({
      userId: user._id,
      userRole: req.user.role,
      action: "PASSWORD_CHANGE",
      ipAddress: getClientIP(req),
      result: "success",
    });

    res.status(200).json({ message: "Password changed successfully." });
  } catch (error) {
    console.error("Change password error:", error);
    res.status(500).json({ message: "Server error while changing password." });
  }
});

// ──────────────────────────────────────────────
// GET /api/auth/users — List all users
// super_admin: all users | admin: all users
// ──────────────────────────────────────────────
router.get("/users", verifyToken, requireRole("super_admin", "admin"), async (req, res) => {
  try {
    const { status } = req.query;
    const filter = {};
    if (status) {
      filter.status = status;
    }
    const users = await User.find(filter, "name email username role status requestedRole teamId department createdAt").sort({ createdAt: -1 });
    res.status(200).json({ users });
  } catch (error) {
    console.error("List users error:", error);
    res.status(500).json({ message: "Server error while fetching users." });
  }
});

// ──────────────────────────────────────────────
// GET /api/auth/registrations/pending — List pending registrations
// Admin only
// ──────────────────────────────────────────────
router.get("/registrations/pending", verifyToken, requireRole("super_admin", "admin"), async (req, res) => {
  try {
    const registrations = await User.find(
      { status: "pending_approval" },
      "name email username role status requestedRole teamId department createdAt"
    ).sort({ createdAt: -1 });
    res.status(200).json({ registrations });
  } catch (error) {
    console.error("List pending registrations error:", error);
    res.status(500).json({ message: "Server error while fetching pending registrations." });
  }
});

// ──────────────────────────────────────────────
// GET /api/auth/department-employees — List department employees
// Manager: only assigned department
// Super Admin / Admin: all or specified department
// ──────────────────────────────────────────────
router.get("/department-employees", verifyToken, requireRole("super_admin", "admin", "manager"), async (req, res) => {
  try {
    const { role, userId } = req.user;
    const user = await User.findById(userId);

    let department = "";
    if (role === "manager") {
      department = user?.department?.trim() || "";
      if (!department) {
        const managedDept = await Department.findOne({ managerId: user?._id });
        if (managedDept) {
          department = managedDept.name;
          user.department = managedDept.name;
          await user.save();
        }
      }
      if (!department) {
        return res.status(200).json({ employees: [], department: null });
      }
    } else {
      department = req.query.department || user?.department || "";
    }

    const filter = {
      role: { $in: ["employee", "developer"] },
    };
    if (department) {
      filter.department = { $regex: new RegExp(`^${department}$`, "i") };
    }

    const employees = await User.find(
      filter,
      "name email username role status department createdAt"
    ).sort({ name: 1 }).lean();

    // Attach active share count for each employee
    const employeesWithShares = await Promise.all(
      employees.map(async (emp) => {
        const activeSharesCount = await CredentialShare.countDocuments({
          sharedWithUserId: emp._id,
          status: "active",
        });
        return {
          ...emp,
          activeSharesCount,
        };
      })
    );

    res.status(200).json({ employees: employeesWithShares, department });
  } catch (error) {
    console.error("List department employees error:", error);
    res.status(500).json({ message: "Server error while fetching department employees." });
  }
});

// ──────────────────────────────────────────────
// PUT /api/auth/users/:id/role — Change a user's role
// Admin only
// ──────────────────────────────────────────────
// This is the ONLY way to change a user's role after registration.
// The role change is logged in the audit trail.
// ──────────────────────────────────────────────
router.put("/users/:id/role", verifyToken, requireRole("admin", "super_admin"), async (req, res) => {
  try {
    const { role } = req.body;
    const { id } = req.params;

    // ═══ SECURITY: Only accept role from server-validated request ═══
    // Validate role against allowed roles
    const validRoles = ["admin", "super_admin", "manager", "employee", "developer"];
    if (!role || !validRoles.includes(role)) {
      return res.status(400).json({
        message: "Invalid role. Must be one of: admin, manager, employee",
      });
    }

    const normalizedRole = role === "super_admin" ? "admin" : (role === "developer" ? "employee" : role);

    const targetUser = await User.findById(id);
    if (!targetUser) {
      return res.status(404).json({ message: "User not found." });
    }

    // Cannot change own role (safety)
    if (targetUser._id.toString() === req.user.userId) {
      return res.status(400).json({ message: "You cannot change your own role." });
    }

    const previousRole = targetUser.role;
    targetUser.role = normalizedRole;
    // Clear pending role request if it matches or when role is updated
    targetUser.requestedRole = null;
    // Activate the user if they were pending approval
    if (targetUser.status === "pending_approval") {
      targetUser.status = "active";
    }
    await targetUser.save();

    // Audit log
    await AuditLog.create({
      userId: req.user.userId,
      userRole: req.user.role,
      action: "ROLE_CHANGE",
      targetUserId: targetUser._id,
      details: `Role changed from ${previousRole} to ${normalizedRole}`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    res.status(200).json({
      message: `${targetUser.name}'s role changed from ${previousRole} to ${normalizedRole}.`,
      user: {
        id: targetUser._id,
        name: targetUser.name,
        email: targetUser.email,
        role: targetUser.role,
        department: targetUser.department,
        status: targetUser.status,
        teamId: targetUser.teamId,
      },
    });
  } catch (error) {
    console.error("Role change error:", error);
    res.status(500).json({ message: "Server error while changing role." });
  }
});

// ──────────────────────────────────────────────
// PUT /api/auth/users/:id/status — Change a user's status
// Admin only
// ──────────────────────────────────────────────
router.put("/users/:id/status", verifyToken, requireRole("admin", "super_admin"), async (req, res) => {
  try {
    const { status, reason } = req.body;
    const { id } = req.params;

    const validStatuses = ["active", "inactive", "suspended", "pending_approval", "rejected", "revoked"];
    if (!status || !validStatuses.includes(status)) {
      return res.status(400).json({
        message: `Invalid status. Must be one of: ${validStatuses.join(", ")}`,
      });
    }

    const targetUser = await User.findById(id);
    if (!targetUser) {
      return res.status(404).json({ message: "User not found." });
    }

    // Safety 1: Cannot change own account status
    if (targetUser._id.toString() === req.user.userId) {
      return res.status(400).json({ message: "You cannot change your own account status." });
    }

    // Safety 2: Super Admin accounts cannot be suspended or deactivated
    if (targetUser.role === "super_admin" && (status === "suspended" || status === "inactive" || status === "revoked")) {
      return res.status(403).json({ message: "Super Admin accounts cannot be suspended or deactivated." });
    }

    // Safety 3: Prevent suspending or deactivating the last active administrator
    if ((targetUser.role === "admin" || targetUser.role === "super_admin") && (status === "suspended" || status === "inactive" || status === "revoked")) {
      const activeAdminCount = await User.countDocuments({
        role: { $in: ["admin", "super_admin"] },
        status: "active",
      });
      if (activeAdminCount <= 1 && targetUser.status === "active") {
        return res.status(400).json({ message: "Cannot suspend or deactivate the last active administrator." });
      }
    }

    const previousStatus = targetUser.status;
    targetUser.status = status;

    if (status === "suspended") {
      // Invalidate active OTPs
      targetUser.passwordRevealOTP = {
        codeHash: null,
        expiresAt: null,
        attempts: 0,
        credentialId: null,
        used: false,
        lastSentAt: targetUser.passwordRevealOTP?.lastSentAt || null,
      };
      targetUser.loginOTP = {
        codeHash: null,
        expiresAt: null,
        attempts: 0,
        lastSentAt: targetUser.loginOTP?.lastSentAt || null,
        lockedUntil: null,
      };

      // Invalidate active user sessions immediately
      await UserSession.updateMany(
        { userId: targetUser._id, status: "ACTIVE" },
        {
          $set: {
            status: "REVOKED",
            revokedAt: new Date(),
            revokedReason: reason || "USER_SUSPENDED",
            revokedBy: req.user.userId,
          },
        }
      );
    }

    await targetUser.save();

    const auditAction = status === "suspended"
      ? "USER_SUSPENDED"
      : (status === "active" && previousStatus === "suspended" ? "USER_REACTIVATED" : "PROFILE_UPDATE");

    await AuditLog.create({
      userId: req.user.userId,
      userRole: req.user.role,
      action: auditAction,
      targetUserId: targetUser._id,
      resource: "user",
      resourceId: targetUser._id.toString(),
      details: `${auditAction === "USER_SUSPENDED" ? "Admin suspended user" : (auditAction === "USER_REACTIVATED" ? "Admin reactivated user" : "Status changed")} ${targetUser.name} (${targetUser.email}) from ${previousStatus} to ${status}${reason ? `: ${reason}` : ""}`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    res.status(200).json({
      message: `${targetUser.name}'s status changed from ${previousStatus} to ${status}.`,
      user: {
        id: targetUser._id,
        name: targetUser.name,
        email: targetUser.email,
        role: targetUser.role,
        department: targetUser.department,
        status: targetUser.status,
        teamId: targetUser.teamId,
      },
    });
  } catch (error) {
    console.error("Status change error:", error);
    res.status(500).json({ message: "Server error while changing status." });
  }
});

// ──────────────────────────────────────────────
// PUT /api/auth/users/:id/department — Change user's department
// Admin only.
// SECURITY CONDITION 1: When a Manager (or employee) changes department,
// immediately revoke access to previous department credentials:
// 1. Remove user ID from assignedTo on previous department credentials.
// 2. Expire active/pending access requests for previous department credentials.
// 3. Clear active password reveal OTP and session on the user.
// ──────────────────────────────────────────────
router.put("/users/:id/department", verifyToken, requireRole("admin", "super_admin"), async (req, res) => {
  try {
    const { department } = req.body;
    const { id } = req.params;

    if (typeof department !== "string") {
      return res.status(400).json({ message: "Department must be a string." });
    }

    const newDepartment = department.trim();
    const targetUser = await User.findById(id);
    if (!targetUser) {
      return res.status(404).json({ message: "User not found." });
    }

    // Validate that target department exists in Department collection
    let canonicalDepartment = "";
    if (newDepartment) {
      const deptDoc = await Department.findOne({
        name: { $regex: new RegExp(`^${newDepartment}$`, "i") },
      });
      if (!deptDoc) {
        return res.status(400).json({
          message: `Department "${newDepartment}" does not exist. Please select an existing department.`,
        });
      }
      canonicalDepartment = deptDoc.name;
    }

    const oldDepartment = targetUser.department || "";

    // If changing from an existing department to a different department, revoke old department credentials
    if (oldDepartment && oldDepartment.toLowerCase() !== canonicalDepartment.toLowerCase()) {
      // 1. Remove user ID from assignedTo array on credentials of the old department
      await Credential.updateMany(
        { department: oldDepartment, assignedTo: targetUser._id },
        { $pull: { assignedTo: targetUser._id } }
      );

      // 2. Mark any active/pending access requests for old department credentials as expired
      const oldDeptCreds = await Credential.find({ department: oldDepartment }).select("_id");
      const oldDeptCredIds = oldDeptCreds.map((c) => c._id);

      if (oldDeptCredIds.length > 0) {
        await AccessRequest.updateMany(
          {
            requesterId: targetUser._id,
            status: { $in: ["pending", "approved"] },
            credentialId: { $in: oldDeptCredIds },
          },
          {
            $set: {
              status: "expired",
              reviewNote: `Access automatically revoked due to department change from "${oldDepartment}" to "${canonicalDepartment || 'None'}".`,
            },
          }
        );
      }

      // 3. Invalidate any active passwordRevealOTP on the user
      targetUser.passwordRevealOTP = {
        codeHash: null,
        expiresAt: null,
        attempts: 0,
        credentialId: null,
        used: false,
        lastSentAt: targetUser.passwordRevealOTP?.lastSentAt || null,
      };

      // 4. If target user is a manager, unassign from previous department manager links
      if (targetUser.role === "manager") {
        await Department.updateMany(
          { managerId: targetUser._id },
          { $set: { managerId: null } }
        );
      }
    }

    targetUser.department = canonicalDepartment;
    await targetUser.save();

    // If target user is a manager and moving to a department that currently lacks a manager, assign them
    if (targetUser.role === "manager" && canonicalDepartment) {
      await Department.updateOne(
        { name: canonicalDepartment, managerId: null },
        { $set: { managerId: targetUser._id } }
      );
    }

    // Audit log
    await AuditLog.create({
      userId: req.user.userId,
      userRole: req.user.role,
      action: "DEPARTMENT_CHANGE",
      targetUserId: targetUser._id,
      resource: "user",
      resourceId: targetUser._id.toString(),
      details: `Department changed from "${oldDepartment || 'None'}" to "${canonicalDepartment || 'None'}". Previous department credentials access revoked.`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    res.status(200).json({
      message: `${targetUser.name}'s department changed from "${oldDepartment || 'None'}" to "${newDepartment}". Previous department credentials access revoked.`,
      user: {
        id: targetUser._id,
        name: targetUser.name,
        email: targetUser.email,
        role: targetUser.role,
        department: targetUser.department,
        status: targetUser.status,
      },
    });
  } catch (error) {
    console.error("Department change error:", error);
    res.status(500).json({ message: "Server error while changing department." });
  }
});

// ──────────────────────────────────────────────
// POST /api/auth/users/:id/approve — Approve pending user signup
// Admin only
// ──────────────────────────────────────────────
router.post("/users/:id/approve", verifyToken, requireRole("admin", "super_admin"), async (req, res) => {
  try {
    const { id } = req.params;
    const { role, department, teamId } = req.body || {};
    const targetUser = await User.findById(id);

    if (!targetUser) {
      return res.status(404).json({ message: "User not found." });
    }

    if (targetUser._id.toString() === req.user.userId) {
      return res.status(400).json({ message: "You cannot approve your own account." });
    }

    // Role to approve
    let approvedRole = role || targetUser.requestedRole || targetUser.role || "employee";
    const allowedRoles = ["admin", "super_admin", "manager", "developer", "employee"];
    if (role && !allowedRoles.includes(role)) {
      return res.status(400).json({ message: "Invalid role specified for approval." });
    }
    if (approvedRole === "super_admin") approvedRole = "admin";
    if (approvedRole === "developer") approvedRole = "employee";

    // Validate and assign department if provided
    let canonicalDept = targetUser.department || "";
    if (department !== undefined && department !== null) {
      if (typeof department !== "string") {
        return res.status(400).json({ message: "Department must be a string." });
      }
      const trimmedDept = department.trim();
      if (trimmedDept) {
        const deptDoc = await Department.findOne({
          name: { $regex: new RegExp(`^${trimmedDept}$`, "i") },
        });
        if (!deptDoc) {
          return res.status(400).json({
            message: `Department "${trimmedDept}" does not exist. Please select an existing department.`,
          });
        }
        canonicalDept = deptDoc.name;
      } else {
        canonicalDept = "";
      }
    }

    // Validate and assign team if provided
    let assignedTeamId = targetUser.teamId || null;
    if (teamId !== undefined && teamId !== null && teamId !== "") {
      const teamDoc = await Team.findById(teamId);
      if (!teamDoc) {
        return res.status(400).json({ message: "Selected team does not exist." });
      }
      assignedTeamId = teamDoc._id;
      if (!teamDoc.members.includes(targetUser._id)) {
        teamDoc.members.push(targetUser._id);
        await teamDoc.save();
      }
    }

    const prevRole = targetUser.role;
    const prevStatus = targetUser.status;
    targetUser.role = approvedRole;
    targetUser.status = "active";
    targetUser.requestedRole = null;
    targetUser.department = canonicalDept;
    targetUser.teamId = assignedTeamId;
    await targetUser.save();

    // If approved as manager for a department that lacks a manager, link it
    if (approvedRole === "manager" && canonicalDept) {
      await Department.updateOne(
        { name: canonicalDept, managerId: null },
        { $set: { managerId: targetUser._id } }
      );
    }

    await AuditLog.create({
      userId: req.user.userId,
      userRole: req.user.role,
      action: "REGISTRATION_APPROVED",
      targetUserId: targetUser._id,
      resource: "user",
      resourceId: targetUser._id.toString(),
      details: `Admin approved ${targetUser.name} (${targetUser.email}) with role '${approvedRole}', department '${canonicalDept || "None"}' (previous status: '${prevStatus}')`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    res.status(200).json({
      message: `User ${targetUser.name} has been approved with role '${approvedRole}'.`,
      user: {
        id: targetUser._id,
        name: targetUser.name,
        email: targetUser.email,
        role: targetUser.role,
        department: targetUser.department,
        teamId: targetUser.teamId,
        status: targetUser.status,
      },
    });
  } catch (error) {
    console.error("Approve user error:", error);
    res.status(500).json({ message: "Server error while approving user." });
  }
});

// ──────────────────────────────────────────────
// POST /api/auth/users/:id/reject — Reject pending user signup
// Admin only
// ──────────────────────────────────────────────
router.post("/users/:id/reject", verifyToken, requireRole("admin", "super_admin"), async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body || {};
    const targetUser = await User.findById(id);

    if (!targetUser) {
      return res.status(404).json({ message: "User not found." });
    }

    if (targetUser._id.toString() === req.user.userId) {
      return res.status(400).json({ message: "You cannot reject your own account." });
    }

    targetUser.status = "rejected";
    targetUser.requestedRole = null;
    await targetUser.save();

    await AuditLog.create({
      userId: req.user.userId,
      userRole: req.user.role,
      action: "REGISTRATION_REJECTED",
      targetUserId: targetUser._id,
      resource: "user",
      resourceId: targetUser._id.toString(),
      details: `Admin rejected user ${targetUser.name} (${targetUser.email})${reason ? `: ${reason}` : ""}`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    res.status(200).json({
      message: `User registration for ${targetUser.name} has been rejected.`,
      user: {
        id: targetUser._id,
        name: targetUser.name,
        email: targetUser.email,
        role: targetUser.role,
        department: targetUser.department,
        status: targetUser.status,
      },
    });
  } catch (error) {
    console.error("Reject user error:", error);
    res.status(500).json({ message: "Server error while rejecting user." });
  }
});

// ──────────────────────────────────────────────
// POST /api/auth/users/:id/revoke — Revoke approved user account
// Admin only
// ──────────────────────────────────────────────
router.post("/users/:id/revoke", verifyToken, requireRole("admin", "super_admin"), async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body || {};
    const targetUser = await User.findById(id);

    if (!targetUser) {
      return res.status(404).json({ message: "User not found." });
    }

    if (targetUser._id.toString() === req.user.userId) {
      return res.status(400).json({ message: "You cannot revoke your own account." });
    }

    // Safety: Super Admin accounts cannot be revoked
    if (targetUser.role === "super_admin") {
      return res.status(403).json({ message: "Super Admin accounts cannot be revoked." });
    }

    // Safety: Prevent revoking the last active administrator
    if ((targetUser.role === "admin" || targetUser.role === "super_admin") && targetUser.status === "active") {
      const activeAdminCount = await User.countDocuments({
        role: { $in: ["admin", "super_admin"] },
        status: "active",
      });
      if (activeAdminCount <= 1) {
        return res.status(400).json({ message: "Cannot revoke the last active administrator." });
      }
    }

    const prevStatus = targetUser.status;
    targetUser.status = "revoked";

    // Invalidate active OTPs/sessions on user
    targetUser.passwordRevealOTP = {
      codeHash: null,
      expiresAt: null,
      attempts: 0,
      credentialId: null,
      used: false,
      lastSentAt: targetUser.passwordRevealOTP?.lastSentAt || null,
    };
    targetUser.loginOTP = {
      codeHash: null,
      expiresAt: null,
      attempts: 0,
      lastSentAt: targetUser.loginOTP?.lastSentAt || null,
      lockedUntil: null,
    };

    await targetUser.save();

    // Invalidate active user sessions and active shares
    await UserSession.updateMany(
      { userId: targetUser._id, status: "ACTIVE" },
      {
        $set: {
          status: "REVOKED",
          revokedAt: new Date(),
          revokedReason: reason || "ACCOUNT_REVOKED",
          revokedBy: req.user.userId,
        },
      }
    );
    await CredentialShare.updateMany(
      { sharedWithUserId: targetUser._id, status: "active" },
      {
        $set: {
          status: "revoked",
          revokedAt: new Date(),
          revokedByUserId: req.user.userId,
        },
      }
    );

    await AuditLog.create({
      userId: req.user.userId,
      userRole: req.user.role,
      action: "ACCOUNT_REVOKED",
      targetUserId: targetUser._id,
      resource: "user",
      resourceId: targetUser._id.toString(),
      details: `Admin revoked access for user ${targetUser.name} (${targetUser.email}) (was ${prevStatus})${reason ? `: ${reason}` : ""}`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    res.status(200).json({
      message: `User ${targetUser.name}'s account access has been revoked.`,
      user: {
        id: targetUser._id,
        name: targetUser.name,
        email: targetUser.email,
        role: targetUser.role,
        department: targetUser.department,
        status: targetUser.status,
      },
    });
  } catch (error) {
    console.error("Revoke user error:", error);
    res.status(500).json({ message: "Server error while revoking user." });
  }
});

// ──────────────────────────────────────────────
// DELETE /api/auth/users/:id — Delete user account
// Admin only
// ──────────────────────────────────────────────
router.delete("/users/:id", verifyToken, requireRole("admin", "super_admin"), async (req, res) => {
  try {
    const { id } = req.params;
    const targetUser = await User.findById(id);

    if (!targetUser) {
      return res.status(404).json({ message: "User not found." });
    }

    // Safety: Admin cannot delete their own account
    if (targetUser._id.toString() === req.user.userId) {
      return res.status(400).json({ message: "You cannot delete your own account." });
    }

    // Safety: Super Admin accounts cannot be deleted
    if (targetUser.role === "super_admin") {
      return res.status(403).json({ message: "Super Admin accounts cannot be deleted." });
    }

    // Safety: Prevent deleting the last active administrator
    if ((targetUser.role === "admin" || targetUser.role === "super_admin") && targetUser.status === "active") {
      const activeAdminCount = await User.countDocuments({
        role: { $in: ["admin", "super_admin"] },
        status: "active",
      });
      if (activeAdminCount <= 1) {
        return res.status(400).json({ message: "Cannot delete the last active administrator." });
      }
    }

    // Unassign if user is manager of any department
    if (Department) {
      await Department.updateMany(
        { managerId: targetUser._id },
        { $set: { managerId: null } }
      );
    }

    // Remove user from assignedTo array on credentials
    await Credential.updateMany(
      { assignedTo: targetUser._id },
      { $pull: { assignedTo: targetUser._id } }
    );

    // Expire any pending access requests made by this user
    await AccessRequest.updateMany(
      { requesterId: targetUser._id, status: "pending" },
      { $set: { status: "expired", reviewNote: "User account was deleted." } }
    );

    // Clean up active sessions and shares for the deleted user
    await UserSession.deleteMany({ userId: targetUser._id });
    await CredentialShare.deleteMany({
      $or: [{ sharedWithUserId: targetUser._id }, { sharedByUserId: targetUser._id }],
    });

    const deletedUserName = targetUser.name;
    const deletedUserEmail = targetUser.email;
    const deletedUserRole = targetUser.role;

    await User.findByIdAndDelete(targetUser._id);

    await AuditLog.create({
      userId: req.user.userId,
      userRole: req.user.role,
      action: "DELETE_USER",
      resource: "user",
      resourceId: targetUser._id.toString(),
      details: `Admin deleted user ${deletedUserName} (${deletedUserEmail}, role: ${deletedUserRole})`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    res.status(200).json({
      message: `User "${deletedUserName}" has been deleted successfully.`,
    });
  } catch (error) {
    console.error("Delete user error:", error);
    res.status(500).json({ message: "Server error while deleting user." });
  }
});

// ──────────────────────────────────────────────
// Google OAuth Routes for Identity Verification
// ──────────────────────────────────────────────

// Helper: Resolve frontend base URL for OAuth redirects
const getClientBaseUrl = () => {
  const clientUrl = process.env.CLIENT_URL || process.env.APP_URL;
  if (clientUrl) {
    return clientUrl.split(",")[0].trim().replace(/\/+$/, "");
  }
  return "http://localhost:5173";
};

// GET /api/auth/google — Initiate Google OAuth for verification
// Requires user to be authenticated first
router.get("/google", verifyToken, async (req, res) => {
  const clientBaseUrl = getClientBaseUrl();
  try {
    const { userId } = req.user;
    const returnUrl = req.query.returnUrl || "/dashboard";

    // Create a state parameter with the user's ID and timestamp
    const state = jwt.sign(
      {
        userId: userId,
        timestamp: Date.now(),
        purpose: "identity_verification",
        returnUrl: returnUrl,
      },
      process.env.JWT_SECRET,
      { expiresIn: "10m" } // State token valid for 10 minutes
    );

    // Redirect to Google OAuth with state parameter
    passport.authenticate("google", {
      scope: ["profile", "email"],
      prompt: "select_account",
      state: state,
    })(req, res);
  } catch (error) {
    console.error("Google OAuth initiation error:", error);
    res.redirect(`${clientBaseUrl}/login?error=oauth_init_failed`);
  }
});

// GET /api/auth/google/callback — Google OAuth callback
router.get("/google/callback",
  (req, res, next) => {
    const clientBaseUrl = getClientBaseUrl();
    passport.authenticate("google", {
      failureRedirect: `${clientBaseUrl}/login?error=google_auth_failed`,
    })(req, res, next);
  },
  async (req, res) => {
    const clientBaseUrl = getClientBaseUrl();
    try {
      // Verify the state parameter to ensure it matches the original user
      const state = req.query.state;
      if (!state) {
        return res.redirect(`${clientBaseUrl}/login?error=missing_state`);
      }

      let decodedState;
      try {
        decodedState = jwt.verify(state, process.env.JWT_SECRET);
      } catch (stateError) {
        return res.redirect(`${clientBaseUrl}/login?error=invalid_state`);
      }

      // Ensure state was for identity verification
      if (decodedState.purpose !== "identity_verification") {
        return res.redirect(`${clientBaseUrl}/login?error=invalid_purpose`);
      }

      // Ensure state is recent (within 10 minutes)
      if (Date.now() - decodedState.timestamp > 10 * 60 * 1000) {
        return res.redirect(`${clientBaseUrl}/login?error=state_expired`);
      }

      // CRITICAL: Ensure the Google account is being linked to the correct user
      // The user who initiated the OAuth flow (from state) must match the user
      // that the Google account is being linked to (from OAuth callback)
      if (req.user._id.toString() !== decodedState.userId) {
        await AuditLog.create({
          userId: decodedState.userId,
          userRole: req.user.role,
          action: "VERIFICATION_FAILED",
          details: "Google account linking failed - user mismatch in OAuth flow",
          ipAddress: getClientIP(req),
          result: "denied",
        });

        return res.redirect(`${clientBaseUrl}/login?error=user_mismatch`);
      }

      // Generate a verification token that includes the Google ID for validation
      const verificationToken = jwt.sign(
        {
          userId: req.user._id,
          googleId: req.user.googleId,
          googleEmail: req.user.googleEmail,
          verified: true,
          timestamp: Date.now(),
        },
        process.env.JWT_SECRET,
        { expiresIn: "5m" } // Short-lived token for verification
      );

      // Log successful verification
      await AuditLog.create({
        userId: req.user._id,
        userRole: req.user.role,
        action: "VERIFICATION_SUCCESS",
        details: "Google identity verified successfully",
        ipAddress: getClientIP(req),
        result: "success",
      });

      // Redirect to frontend with verification token and return URL
      const returnUrl = decodedState.returnUrl || "/dashboard";
      res.redirect(`${clientBaseUrl}/verification-success?token=${verificationToken}&returnUrl=${encodeURIComponent(returnUrl)}`);
    } catch (error) {
      console.error("Google OAuth callback error:", error);
      res.redirect(`${clientBaseUrl}/login?error=verification_failed`);
    }
  }
);

// POST /api/auth/verify-identity — Verify identity token from frontend
router.post("/verify-identity", verifyToken, async (req, res) => {
  try {
    const { verificationToken } = req.body;
    const { userId, role } = req.user;

    if (!verificationToken) {
      return res.status(400).json({ message: "Verification token is required." });
    }

    // Verify the verification token
    try {
      const decoded = jwt.verify(verificationToken, process.env.JWT_SECRET);

      // Ensure the verification token belongs to the same user
      if (decoded.userId !== userId) {
        await AuditLog.create({
          userId,
          userRole: role,
          action: "VERIFICATION_FAILED",
          details: "Verification token does not match current user",
          ipAddress: getClientIP(req),
          result: "denied",
        });

        return res.status(403).json({ message: "Invalid verification token." });
      }

      // Ensure verification is recent (within 5 minutes)
      if (Date.now() - decoded.timestamp > 5 * 60 * 1000) {
        await AuditLog.create({
          userId,
          userRole: role,
          action: "VERIFICATION_FAILED",
          details: "Verification token expired",
          ipAddress: getClientIP(req),
          result: "denied",
        });

        return res.status(403).json({ message: "Verification token expired." });
      }

      // Log successful verification
      await AuditLog.create({
        userId,
        userRole: role,
        action: "VERIFICATION_SUCCESS",
        details: "Google identity verified successfully",
        ipAddress: getClientIP(req),
        result: "success",
      });

      res.status(200).json({
        message: "Identity verified successfully",
        verified: true,
        userId: decoded.userId,
      });
    } catch (jwtError) {
      await AuditLog.create({
        userId,
        userRole: role,
        action: "VERIFICATION_FAILED",
        details: "Invalid verification token",
        ipAddress: getClientIP(req),
        result: "denied",
      });

      return res.status(403).json({ message: "Invalid verification token." });
    }
  } catch (error) {
    console.error("Verify identity error:", error);
    res.status(500).json({ message: "Server error during verification." });
  }
});

// GET /api/auth/google-status — Check Google account linking status
router.get("/google-status", verifyToken, async (req, res) => {
  try {
    const user = await User.findById(req.user.userId);
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    res.status(200).json({
      googleLinked: !!user.googleId,
      googleEmail: user.googleEmail ? user.googleEmail.replace(/(?<=.{2}).(?=.*@)/g, '*') : null, // Mask email for security
      googleProvider: user.googleProvider,
    });
  } catch (error) {
    console.error("Google status error:", error);
    res.status(500).json({ message: "Server error while checking Google status." });
  }
});

module.exports = router;
