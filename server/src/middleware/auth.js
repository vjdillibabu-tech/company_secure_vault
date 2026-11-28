const jwt = require("jsonwebtoken");
const User = require("../models/User");
const UserSession = require("../models/UserSession");

// ──────────────────────────────────────────────
// Role hierarchy (higher rank = more privileges)
// 3 Primary Roles: admin, manager, employee
// (super_admin & developer aliased for backward compatibility)
// ──────────────────────────────────────────────
const ROLE_HIERARCHY = {
  admin: 3,
  super_admin: 3,
  manager: 2,
  employee: 1,
  developer: 1,
};

const ALL_ROLES = ["admin", "manager", "employee"];

/**
 * Middleware: authenticateUser — Verify JWT and retrieve role from DB.
 * NEVER trusts the role in the JWT payload as the source of truth.
 * Always fetches the current role from the database.
 * Attaches full user info to req.user.
 */
const authenticateUser = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Access denied. No token provided." });
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Reject temporary login 2FA challenge tokens — they are NOT authenticated session tokens
    if (decoded.type === "login_2fa") {
      return res.status(401).json({ message: "Two-factor authentication required. Please complete 2FA verification." });
    }

    // ═══ CRITICAL: Always fetch role from database, not JWT ═══
    const user = await User.findById(decoded.userId);
    if (!user) {
      return res.status(401).json({ message: "User account not found." });
    }

    // Check if account is active
    if (user.status === "suspended") {
      return res.status(403).json({ message: "Your account has been suspended." });
    }
    if (user.status === "inactive") {
      return res.status(403).json({ message: "Your account is inactive." });
    }
    if (user.status === "pending_approval") {
      return res.status(403).json({ message: "Your account is pending approval." });
    }
    if (user.status === "rejected") {
      return res.status(403).json({ message: "Your account registration has been rejected." });
    }
    if (user.status === "revoked") {
      return res.status(403).json({ message: "Your account access has been revoked." });
    }

    // ═══ SESSION VALIDATION (Requirement 8) ═══
    // When JWT contains sessionId, verify that session exists, belongs to user, is ACTIVE, and not expired
    if (decoded.sessionId) {
      const session = await UserSession.findOne({
        sessionId: decoded.sessionId,
        userId: user._id,
      });

      if (!session) {
        return res.status(401).json({ message: "Session not found or invalid. Please sign in again." });
      }

      if (session.status !== "ACTIVE") {
        return res.status(401).json({ message: "Session is no longer active. Please sign in again." });
      }

      if (session.expiresAt && new Date() > new Date(session.expiresAt)) {
        session.status = "EXPIRED";
        await session.save().catch(() => {});
        return res.status(401).json({ message: "Session has expired. Please sign in again." });
      }

      // Safe throttled lastActive update (at most once every 60 seconds)
      const now = Date.now();
      if (!session.lastActiveAt || now - new Date(session.lastActiveAt).getTime() > 60000) {
        session.lastActiveAt = new Date(now);
        session.save().catch(() => {});
      }

      req.sessionDoc = session;
    }

    // Normalize to 3 core roles: admin, manager, employee
    const normalizedRole = user.role === "super_admin"
      ? "admin"
      : (user.role === "developer" ? "employee" : user.role);

    // Attach DB-verified user info to request
    // SECURITY: The role comes from the DATABASE, never from JWT or request body
    req.user = {
      userId: user._id.toString(),
      sessionId: decoded.sessionId || null,
      role: normalizedRole, // Normalized to 3 roles: admin, manager, employee
      dbRole: user.role,    // Raw DB role for audit/compat
      username: user.username,
      teamId: user.teamId,
      department: user.department || "",
      name: user.name,
      email: user.email,
      status: user.status,
    };

    next();
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return res.status(401).json({ message: "Token has expired." });
    }
    return res.status(401).json({ message: "Invalid token." });
  }
};

/**
 * Middleware: verifyToken — Lightweight JWT verification (backward compat).
 * Uses DB-verified role via authenticateUser.
 */
const verifyToken = authenticateUser;

/**
 * Middleware factory: authorizeRole — Restrict access to specific roles.
 * Supports the 3 standard roles: admin, manager, employee.
 * Usage: authorizeRole("admin", "manager")
 */
const authorizeRole = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: "Authentication required." });
    }

    // admin always has access to administrative routes
    if (req.user.role === "admin" || req.user.dbRole === "super_admin") {
      if (roles.includes("admin") || roles.includes("super_admin")) {
        return next();
      }
    }

    const expandedRoles = roles.flatMap((r) => {
      if (r === "admin") return ["admin", "super_admin"];
      if (r === "employee") return ["employee", "developer"];
      return [r];
    });

    if (expandedRoles.includes(req.user.role) || expandedRoles.includes(req.user.dbRole)) {
      return next();
    }

    return res.status(403).json({
      message: `Access denied. Required role: ${roles.join(" or ")}.`,
    });
  };
};

// Backward-compat alias
const requireRole = authorizeRole;

/**
 * Middleware factory: authorizePermission — Generic permission check.
 * Takes a function that receives (req) and returns true/false.
 * Usage: authorizePermission((req) => req.user.role === "admin" && someCondition)
 */
const authorizePermission = (checkFn) => {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: "Authentication required." });
    }

    // admin bypasses permission checks
    if (req.user.role === "admin" || req.user.dbRole === "super_admin") {
      return next();
    }

    try {
      const allowed = await checkFn(req);
      if (!allowed) {
        return res.status(403).json({
          message: "Access denied. You do not have permission for this action.",
        });
      }
      next();
    } catch (error) {
      return res.status(500).json({ message: "Permission check failed." });
    }
  };
};

/**
 * Middleware factory: Block specific roles from accessing a route.
 * Usage: denyRole("auditor") — allows everyone except auditors
 */
const denyRole = (...blockedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: "Authentication required." });
    }

    if (blockedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: `Access denied. ${req.user.role} role cannot perform this action.`,
      });
    }

    next();
  };
};

/**
 * Middleware factory: Require user's role to be at or above a minimum rank.
 * Usage: requireMinRole("manager") — allows manager, admin, super_admin
 */
const requireMinRole = (minRole) => {
  const minRank = ROLE_HIERARCHY[minRole];
  if (minRank === undefined) {
    throw new Error(`Unknown role: ${minRole}`);
  }

  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: "Authentication required." });
    }

    const userRank = ROLE_HIERARCHY[req.user.role] || 0;

    if (userRank < minRank) {
      return res.status(403).json({
        message: `Access denied. Minimum required role: ${minRole}.`,
      });
    }

    next();
  };
};

/**
 * Helper: Get client IP address from request
 */
const getClientIP = (req) => {
  return req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
    req.connection?.remoteAddress ||
    req.socket?.remoteAddress ||
    "unknown";
};

module.exports = {
  authenticateUser,
  verifyToken,
  authorizeRole,
  authorizePermission,
  requireRole,
  denyRole,
  requireMinRole,
  getClientIP,
  ROLE_HIERARCHY,
  ALL_ROLES,
};
