const express = require("express");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const {
  verifyToken, denyRole, requireRole, authorizeRole,
  getClientIP, ROLE_HIERARCHY,
} = require("../middleware/auth");
const { Credential, AuditLog, User, AccessRequest, ExpiryNotification, CredentialShare, Team, Department } = require("../models");
const { encrypt, decrypt } = require("../utils/encryption");
const { checkBreach } = require("../utils/breachCheck");
const {
  calculateRemainingDays,
  getExpiryStatus,
  syncExpiryNotifications,
  clearObsoleteNotifications,
} = require("../services/expiryService");
const {
  ROLE_PERMISSIONS,
  getAllowedCategories,
  getAllowedAccessLevels,
  canCreateInCategory,
  canCreateProductionCredential,
} = require("../config/rolePermissions");

const router = express.Router();

// All credential routes require authentication
router.use(verifyToken);

// ──────────────────────────────────────────────
// GET /api/credentials/permissions — Get role-specific permissions
// Returns the categories, access levels, environments, and fields
// for the authenticated user's role
// ──────────────────────────────────────────────
router.get("/permissions", async (req, res) => {
  try {
    const { role } = req.user;
    const permissions = ROLE_PERMISSIONS[role];

    if (!permissions) {
      return res.status(403).json({
        message: "Your role does not have credential vault access.",
      });
    }

    res.status(200).json({
      role,
      permissions: {
        categories: permissions.categories,
        accessLevels: permissions.accessLevels,
        environments: permissions.environments,
        fields: permissions.fields,
        canCreateProduction: permissions.canCreateProduction,
        canManageAllCredentials: permissions.canManageAllCredentials,
        requiresTeamSelection: permissions.requiresTeamSelection,
        requiresProjectSelection: permissions.requiresProjectSelection,
      },
    });
  } catch (error) {
    console.error("Get permissions error:", error);
    res.status(500).json({ message: "Server error while fetching permissions." });
  }
});

// ──────────────────────────────────────────────
// POST /api/credentials — Create a credential
// Enforces role-based category and environment validation
// ──────────────────────────────────────────────
router.post("/", async (req, res) => {
  try {
    const { role, userId, teamId: userTeamId } = req.user;
    const {
      credentialName, siteName, username, password,
      websiteUrl, category, environment,
      accessLevel, teamId, project, description,
    } = req.body;

    // Use credentialName or fallback to siteName for backward compat
    const effectiveName = credentialName || siteName;

    if (!effectiveName || !username || !password) {
      return res.status(400).json({
        message: "Credential name, username, and password are required.",
      });
    }

    if (!category) {
      return res.status(400).json({ message: "Category is required." });
    }

    // ═══ RBAC: Validate category is allowed for this role ═══
    if (!canCreateInCategory(role, category)) {
      // Log unauthorized attempt
      await AuditLog.create({
        userId,
        userRole: role,
        action: "UNAUTHORIZED_ATTEMPT",
        details: `Attempted to create credential in restricted category: ${category}`,
        ipAddress: getClientIP(req),
        result: "denied",
      });

      return res.status(403).json({
        message: `Your role (${role}) cannot create credentials in the "${category}" category.`,
        requiresApproval: true,
      });
    }

    // ═══ RBAC: Validate environment restrictions ═══
    if (environment === "production" && !canCreateProductionCredential(role)) {
      await AuditLog.create({
        userId,
        userRole: role,
        action: "UNAUTHORIZED_ATTEMPT",
        details: "Attempted to create production credential without permission",
        ipAddress: getClientIP(req),
        result: "denied",
      });

      return res.status(403).json({
        message: "Production credentials require approval. Please use the access request system.",
        requiresApproval: true,
        requestType: "production_credential",
      });
    }

    // Determine user and validate department restrictions
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    // ═══ RBAC: Manager department enforcement ═══
    let mgrDept = "";
    if (role === "manager") {
      mgrDept = user.department?.trim() || "";
      if (!mgrDept) {
        const managedDept = await Department.findOne({ managerId: user._id });
        if (managedDept) {
          mgrDept = managedDept.name;
          user.department = managedDept.name;
          await user.save();
        }
      }
      if (!mgrDept) {
        return res.status(403).json({
          message: "You must have an assigned department to create credentials. Please contact an Administrator.",
        });
      }
      if (
        req.body.department &&
        req.body.department.trim().toLowerCase() !== mgrDept.toLowerCase()
      ) {
        return res.status(403).json({
          message: "You can only create credentials within your assigned department.",
        });
      }
    }

    // ═══ RBAC: Validate access level is allowed for this role ═══
    const defaultAccessLevel = role === "manager" ? "department" : "private";
    const effectiveAccessLevel = accessLevel || defaultAccessLevel;

    const allowedLevels = getAllowedAccessLevels(role);
    if (allowedLevels.length > 0 && !allowedLevels.includes(effectiveAccessLevel)) {
      return res.status(400).json({
        message: `Access level "${effectiveAccessLevel}" is not available for your role.`,
      });
    }

    // ═══ RBAC: Manager must select team if required by permissions ═══
    const perms = ROLE_PERMISSIONS[role];
    if (perms?.requiresTeamSelection && !teamId && !user.teamId) {
      return res.status(400).json({
        message: "Team selection is required for your role.",
      });
    }

    // Determine which team this credential belongs to
    let effectiveTeamId = null;
    if (teamId && String(teamId).trim() !== "") {
      if (!mongoose.Types.ObjectId.isValid(teamId)) {
        return res.status(400).json({ message: "Invalid team ID format." });
      }
      const teamExists = await Team.findById(teamId);
      if (!teamExists) {
        return res.status(400).json({ message: "Selected team does not exist." });
      }

      // Non-admins can only add credentials to their own team
      if (role !== "super_admin" && role !== "admin") {
        const isMemberOrAdmin =
          (user.teamId && user.teamId.toString() === teamId.toString()) ||
          (teamExists.adminId && teamExists.adminId.toString() === userId.toString()) ||
          (teamExists.members && teamExists.members.some((m) => m.toString() === userId.toString()));
        if (!isMemberOrAdmin) {
          return res.status(403).json({
            message: "You can only add credentials to your own team.",
          });
        }
      }
      effectiveTeamId = teamId;
    } else if (req.body.teamId === undefined && user.teamId && role !== "super_admin" && role !== "admin") {
      effectiveTeamId = user.teamId;
    }

    // Encrypt the password before saving
    const encryptedPassword = encrypt(password);

    // Check password against HaveIBeenPwned (k-anonymity)
    const breach = await checkBreach(password);

    const effectiveDepartment = (role === "manager")
      ? mgrDept
      : (role === "admin" || role === "super_admin")
        ? (req.body.department !== undefined ? String(req.body.department).trim() : (user.department || ""))
        : (user.department || "");

    let parsedExpiry = null;
    if (req.body.passwordExpiresAt) {
      const d = new Date(req.body.passwordExpiresAt);
      if (!isNaN(d.getTime())) {
        parsedExpiry = d;
      }
    }

    const credential = await Credential.create({
      credentialName: effectiveName,
      siteName: effectiveName, // backward compat
      username,
      encryptedPassword,
      websiteUrl: websiteUrl || null,
      category,
      environment: environment || "",
      accessLevel: effectiveAccessLevel,
      teamId: effectiveTeamId,
      department: effectiveDepartment,
      passwordExpiresAt: parsedExpiry,
      project: project || null,
      description: description || null,
      addedBy: userId,
      addedByRole: role,
      compromised: breach.compromised,
      breachCount: breach.count,
      breachCheckFailed: breach.breachCheckFailed,
    });

    await AuditLog.create({
      userId,
      userRole: role,
      action: "CREATE_CREDENTIAL",
      credentialId: credential._id,
      resource: "credential",
      resourceId: credential._id.toString(),
      details: `Created ${category} credential: ${effectiveName}`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    // Return credential without the encrypted password
    const responseMessage = breach.compromised
      ? `Credential saved, but this password has appeared in ${breach.count.toLocaleString()} data breaches!`
      : breach.breachCheckFailed
      ? "Credential created. Breach check unavailable — status unknown."
      : "Credential created successfully.";

    res.status(201).json({
      message: responseMessage,
      credential: {
        _id: credential._id,
        credentialName: credential.credentialName,
        siteName: credential.siteName,
        username: credential.username,
        websiteUrl: credential.websiteUrl,
        category: credential.category,
        environment: credential.environment,
        accessLevel: credential.accessLevel,
        teamId: credential.teamId,
        department: credential.department,
        project: credential.project,
        description: credential.description,
        addedBy: credential.addedBy,
        addedByRole: credential.addedByRole,
        compromised: credential.compromised,
        breachCount: credential.breachCount,
        breachCheckFailed: credential.breachCheckFailed,
        passwordExpiresAt: credential.passwordExpiresAt,
        status: getExpiryStatus(credential.passwordExpiresAt),
        remainingDays: calculateRemainingDays(credential.passwordExpiresAt),
        createdAt: credential.createdAt,
        updatedAt: credential.updatedAt,
      },
    });
  } catch (error) {
    console.error("Create credential error:", error);
    res.status(500).json({ message: "Server error while creating credential." });
  }
});

/**
 * Helper to build role-scoped MongoDB query filter for credentials
 */
function buildRoleCredentialFilter(user, role, extraCredentialIds = []) {
  const userId = user._id || user.id;
  if (role === "admin" || role === "super_admin") {
    return {};
  }
  if (role === "manager") {
    const managerConditions = [{ addedBy: userId }, { assignedTo: userId }];
    if (user?.department) {
      managerConditions.push({ department: { $regex: new RegExp(`^${user.department.trim()}$`, "i") } });
    }
    if (user?.teamId) {
      managerConditions.push({
        teamId: user.teamId,
        accessLevel: { $in: ["team_members", "team", "selected_employees", "department"] },
      });
    }
    return {
      $and: [
        { $or: managerConditions },
        { revokedUsers: { $ne: userId } },
      ],
    };
  }
  // Employee
  const employeeConditions = [{ addedBy: userId }, { assignedTo: userId }];
  if (extraCredentialIds && extraCredentialIds.length > 0) {
    employeeConditions.push({ _id: { $in: extraCredentialIds } });
  }
  if (user?.department) {
    employeeConditions.push({
      department: user.department,
      accessLevel: { $in: ["department", "team", "shared_with_team"] },
    });
  }
  if (user?.teamId) {
    employeeConditions.push({
      teamId: user.teamId,
      accessLevel: { $in: ["team", "shared_with_team"] },
    });
  }
  return {
    $and: [
      { $or: employeeConditions },
      { revokedUsers: { $ne: userId } },
    ],
  };
}

// ──────────────────────────────────────────────
// GET /api/credentials — List credentials
// Backend filters credentials based on authenticated user's role
// NEVER returns all credentials to non-admin roles
// Supports status filter (?status=all|active|expiring_soon|expired)
// ──────────────────────────────────────────────
router.get("/", async (req, res) => {
  try {
    const { role, userId, teamId: userTeamId } = req.user;
    const user = await User.findById(userId);

    // Keep manager department synchronized with Department.managerId if empty
    if (role === "manager" && (!user?.department || !user?.department.trim())) {
      const managedDept = await Department.findOne({ managerId: user?._id });
      if (managedDept) {
        user.department = managedDept.name;
        await user.save();
      }
    }

    let extraCredentialIds = [];
    const shareMap = new Map();
    if (role === "employee") {
      const activeShares = await CredentialShare.find({
        sharedWithUserId: userId,
        status: "active",
      }).populate("sharedByUserId", "name email role department");

      for (const s of activeShares) {
        if (s.credentialId) {
          extraCredentialIds.push(s.credentialId);
          shareMap.set(s.credentialId.toString(), s);
        }
      }
    }

    let filter = buildRoleCredentialFilter(user, role, extraCredentialIds);

    const { status } = req.query;
    const now = new Date();
    const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    let statusCondition = null;
    if (status === "expired") {
      statusCondition = { passwordExpiresAt: { $ne: null, $lt: now } };
    } else if (status === "expiring_soon") {
      statusCondition = { passwordExpiresAt: { $ne: null, $gte: now, $lte: thirtyDaysFromNow } };
    } else if (status === "active") {
      statusCondition = {
        $or: [
          { passwordExpiresAt: null },
          { passwordExpiresAt: { $gt: thirtyDaysFromNow } },
        ],
      };
    }

    if (statusCondition) {
      if (filter.$and) {
        filter = { $and: [...filter.$and, statusCondition] };
      } else if (filter.$or) {
        filter = { $and: [{ $or: filter.$or }, statusCondition] };
      } else {
        filter = { ...filter, ...statusCondition };
      }
    }

    const credentials = await Credential.find(filter)
      .select("-encryptedPassword") // Never send encrypted blob in list
      .populate("addedBy", "name email role")
      .sort({ createdAt: -1 });

    const mapped = credentials.map((c) => {
      const doc = c.toObject ? c.toObject() : { ...c };
      const share = shareMap.get(doc._id.toString());
      return {
        ...doc,
        isSharedWithMe: !!share,
        sharePermission: share ? share.permission : null,
        sharedBy: share ? share.sharedByUserId : null,
        sharedAt: share ? share.createdAt : null,
        shareStatus: share ? share.status : null,
        status: getExpiryStatus(doc.passwordExpiresAt, now),
        remainingDays: calculateRemainingDays(doc.passwordExpiresAt, now),
      };
    });

    res.status(200).json({ credentials: mapped });
  } catch (error) {
    console.error("List credentials error:", error);
    res.status(500).json({ message: "Server error while fetching credentials." });
  }
});

// ──────────────────────────────────────────────
// POST /api/credentials/access-request — Request access
// For developers requesting production access,
// or employees requesting restricted resources
// ──────────────────────────────────────────────
router.post("/access-request", async (req, res) => {
  try {
    const { role, userId } = req.user;
    const { requestType, category, reason, resourceName } = req.body;

    if (!requestType || !category || !reason || !resourceName) {
      return res.status(400).json({
        message: "Request type, category, reason, and resource name are required.",
      });
    }

    const accessRequest = await AccessRequest.create({
      requesterId: userId,
      requestType,
      category,
      reason,
      resourceName,
    });

    await AuditLog.create({
      userId,
      userRole: role,
      action: "ACCESS_REQUESTED",
      resource: "access_request",
      resourceId: accessRequest._id.toString(),
      details: `Requested ${requestType} access for: ${resourceName} (${category})`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    res.status(201).json({
      message: "Access request submitted successfully. An administrator will review your request.",
      accessRequest: {
        _id: accessRequest._id,
        requestType: accessRequest.requestType,
        category: accessRequest.category,
        resourceName: accessRequest.resourceName,
        status: accessRequest.status,
        createdAt: accessRequest.createdAt,
      },
    });
  } catch (error) {
    console.error("Access request error:", error);
    res.status(500).json({ message: "Server error while submitting access request." });
  }
});

// ──────────────────────────────────────────────
// GET /api/credentials/access-requests — List access requests
// Admin/Super Admin see all, others see their own
// ──────────────────────────────────────────────
router.get("/access-requests", async (req, res) => {
  try {
    const { role, userId } = req.user;
    let filter = {};

    if (role === "manager") {
      const user = await User.findById(userId);
      if (user?.department) {
        const deptUsers = await User.find(
          { department: { $regex: new RegExp(`^${user.department.trim()}$`, "i") } },
          "_id"
        );
        filter.requesterId = { $in: deptUsers.map((u) => u._id) };
      } else {
        filter.requesterId = userId;
      }
    } else if (role !== "super_admin" && role !== "admin") {
      filter.requesterId = userId;
    }

    const requests = await AccessRequest.find(filter)
      .populate("requesterId", "name email role department")
      .populate("reviewedBy", "name email role department")
      .sort({ createdAt: -1 });

    res.status(200).json({ accessRequests: requests });
  } catch (error) {
    console.error("List access requests error:", error);
    res.status(500).json({ message: "Server error while fetching access requests." });
  }
});

// ──────────────────────────────────────────────
// PUT /api/credentials/access-requests/:id — Approve/reject
// Admin, Super Admin, and Manager (for assigned department)
// ──────────────────────────────────────────────
router.put("/access-requests/:id", authorizeRole("super_admin", "admin", "manager"), async (req, res) => {
  try {
    const { role, userId } = req.user;
    const { status, reviewNote, expiresInHours } = req.body;

    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({ message: "Status must be 'approved' or 'rejected'." });
    }

    const request = await AccessRequest.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ message: "Access request not found." });
    }

    if (request.status !== "pending") {
      return res.status(400).json({ message: "This request has already been reviewed." });
    }

    // Manager RBAC: can only review requests from employees within assigned department
    if (role === "manager") {
      const user = await User.findById(userId);
      const requester = await User.findById(request.requesterId);
      if (
        !user?.department ||
        !requester?.department ||
        user.department.trim().toLowerCase() !== requester.department.trim().toLowerCase()
      ) {
        return res.status(403).json({
          message: "You can only review access requests from employees in your assigned department.",
        });
      }
    }

    request.status = status;
    request.reviewedBy = userId;
    request.reviewedAt = new Date();
    request.reviewNote = reviewNote || null;

    if (status === "approved" && expiresInHours) {
      request.expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);
    }

    await request.save();

    // If approved and bound to a specific credential, explicitly restore requester
    if (status === "approved" && request.credentialId) {
      await Credential.updateOne(
        { _id: request.credentialId },
        {
          $addToSet: { assignedTo: request.requesterId },
          $pull: { revokedUsers: request.requesterId },
        }
      );
    }

    const action = status === "approved" ? "ACCESS_APPROVED" : "ACCESS_REJECTED";
    await AuditLog.create({
      userId,
      userRole: role,
      action,
      targetUserId: request.requesterId,
      resource: "access_request",
      resourceId: request._id.toString(),
      details: `${status} access request for: ${request.resourceName}`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    res.status(200).json({
      message: `Access request ${status}.`,
      accessRequest: request,
    });
  } catch (error) {
    console.error("Review access request error:", error);
    res.status(500).json({ message: "Server error while reviewing access request." });
  }
});

// ──────────────────────────────────────────────
// GET /api/credentials/expiry-alerts — Role-scoped expiry alerts
// Automatically generates and deduplicates notification reminders for:
// 30, 14, 7, 1 day before expiry, and expired (0 days)
// ──────────────────────────────────────────────
router.get("/expiry-alerts", async (req, res) => {
  try {
    const { role, userId } = req.user;
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    const baseFilter = buildRoleCredentialFilter(user, role);
    let filter = {
      ...baseFilter,
      passwordExpiresAt: { $ne: null },
    };
    if (baseFilter.$and) {
      filter = {
        $and: [...baseFilter.$and, { passwordExpiresAt: { $ne: null } }],
      };
    } else if (baseFilter.$or) {
      filter = {
        $and: [{ $or: baseFilter.$or }, { passwordExpiresAt: { $ne: null } }],
      };
    }

    const credentials = await Credential.find(filter)
      .select("credentialName siteName department category passwordExpiresAt addedBy")
      .lean();

    const now = new Date();
    let activeCount = 0;
    let expiringSoonCount = 0;
    let expiredCount = 0;

    for (const cred of credentials) {
      const stat = getExpiryStatus(cred.passwordExpiresAt, now);
      if (stat === "expired") expiredCount++;
      else if (stat === "expiring_soon") expiringSoonCount++;
      else activeCount++;
    }

    // Sync / deduplicate notifications in database
    const notifications = await syncExpiryNotifications(user, credentials);

    const alerts = notifications.map((n) => {
      const remainingDays = calculateRemainingDays(n.expiryDate, now);
      return {
        _id: n._id,
        credentialId: n.credentialId,
        credentialName: n.credentialName,
        department: n.department || "General",
        intervalDays: n.intervalDays,
        remainingDays,
        expiryDate: n.expiryDate,
        isExpired: n.intervalDays === 0 || (remainingDays !== null && remainingDays < 0),
        status: (remainingDays !== null && remainingDays < 0) ? "expired" : "expiring_soon",
        dismissed: n.dismissed,
        notifiedAt: n.createdAt,
      };
    });

    res.status(200).json({
      summary: {
        totalWithExpiry: credentials.length,
        active: activeCount,
        expiringSoon: expiringSoonCount,
        expired: expiredCount,
      },
      alerts,
    });
  } catch (error) {
    console.error("Get expiry alerts error:", error);
    res.status(500).json({ message: "Server error while fetching expiry alerts." });
  }
});

// ──────────────────────────────────────────────
// PATCH /api/credentials/expiry-alerts/:id/dismiss — Dismiss an alert
// ──────────────────────────────────────────────
router.patch("/expiry-alerts/:id/dismiss", async (req, res) => {
  try {
    const { userId } = req.user;
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid alert notification ID." });
    }

    const notification = await ExpiryNotification.findOneAndUpdate(
      { _id: req.params.id, recipientId: userId },
      { dismissed: true },
      { returnDocument: "after" }
    );

    if (!notification) {
      return res.status(404).json({ message: "Alert notification not found or access denied." });
    }

    res.status(200).json({ message: "Alert dismissed successfully.", notification });
  } catch (error) {
    console.error("Dismiss alert error:", error);
    res.status(500).json({ message: "Server error while dismissing alert." });
  }
});

// ──────────────────────────────────────────────
// GET /api/credentials/shareable-employees
// Returns list of active employees that the user is authorized to share credentials with.
// Admin: all active employees across the company
// Manager: active employees strictly within their assigned department
// Employee: 403 Forbidden
// ──────────────────────────────────────────────
router.get("/shareable-employees", async (req, res) => {
  try {
    const { role, userId } = req.user;

    if (!["super_admin", "admin", "manager"].includes(role)) {
      return res.status(403).json({ message: "You are not authorized to share credentials." });
    }

    let filter = { role: "employee", status: "active" };

    if (role === "manager") {
      const manager = await User.findById(userId);
      if (!manager?.department) {
        return res.status(200).json({ employees: [] });
      }
      filter.department = { $regex: new RegExp(`^${manager.department.trim()}$`, "i") };
    }

    const employees = await User.find(filter)
      .select("_id name email department role status")
      .sort({ name: 1 });

    res.status(200).json({ employees });
  } catch (error) {
    console.error("Get shareable employees error:", error);
    res.status(500).json({ message: "Server error while fetching shareable employees." });
  }
});

// ──────────────────────────────────────────────
// GET /api/credentials/shared-with-me
// Returns credentials that have been explicitly shared with the current user
// via active CredentialShare records
// ──────────────────────────────────────────────
router.get("/shared-with-me", async (req, res) => {
  try {
    const { userId } = req.user;
    const shares = await CredentialShare.find({ sharedWithUserId: userId, status: "active" })
      .populate({
        path: "credentialId",
        select: "-encryptedPassword",
        populate: { path: "addedBy", select: "name email role" },
      })
      .populate("sharedByUserId", "name email role department")
      .sort({ createdAt: -1 });

    const now = new Date();
    const sharedCredentials = shares
      .filter(
        (s) =>
          s.credentialId != null &&
          !s.credentialId.revokedUsers?.some(
            (id) => id.toString() === userId.toString()
          )
      )
      .map((s) => {
        const cred = s.credentialId.toObject ? s.credentialId.toObject() : s.credentialId;
        return {
          ...cred,
          isSharedWithMe: true,
          shareId: s._id,
          sharePermission: s.permission,
          shareStatus: s.status,
          sharedAt: s.createdAt,
          sharedBy: s.sharedByUserId,
          status: getExpiryStatus(cred.passwordExpiresAt, now),
          remainingDays: calculateRemainingDays(cred.passwordExpiresAt, now),
        };
      });

    res.status(200).json({ credentials: sharedCredentials });
  } catch (error) {
    console.error("List shared-with-me credentials error:", error);
    res.status(500).json({ message: "Server error while fetching shared credentials." });
  }
});

// ──────────────────────────────────────────────
// POST /api/credentials/:id/share — Share a credential with a specific employee
// ──────────────────────────────────────────────
router.post("/:id/share", async (req, res) => {
  try {
    const { role, userId } = req.user;
    const { employeeId, permission } = req.body;

    // 1. Role check: only super_admin, admin, manager can share
    if (!["super_admin", "admin", "manager"].includes(role)) {
      return res.status(403).json({ message: "Employees are not authorized to share credentials." });
    }

    // 2. Validate credential ID
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid credential ID format." });
    }

    const credential = await Credential.findById(req.params.id);
    if (!credential) {
      return res.status(404).json({ message: "Credential not found." });
    }

    // 3. Manager authorization check: credential must belong to manager's department
    const user = await User.findById(userId);
    let managerDept = user?.department ? user.department.trim() : "";
    if (role === "manager" && !managerDept) {
      const managedDept = await Department.findOne({ managerId: userId });
      if (managedDept) {
        managerDept = managedDept.name;
        user.department = managedDept.name;
        await user.save();
      }
    }

    if (role === "manager") {
      const userDept = managerDept.toLowerCase();
      const credDept = credential.department ? credential.department.trim().toLowerCase() : "";
      const isOwner = credential.addedBy?.toString() === userId;

      if (!isOwner && (!userDept || userDept !== credDept)) {
        return res.status(403).json({
          message: "Managers can only share credentials belonging to their assigned department.",
        });
      }
    }

    // 4. Validate employeeId
    if (!employeeId || !mongoose.Types.ObjectId.isValid(employeeId)) {
      return res.status(400).json({ message: "A valid employee must be selected for sharing." });
    }

    const targetEmployee = await User.findById(employeeId);
    if (!targetEmployee || targetEmployee.role !== "employee") {
      return res.status(400).json({ message: "Target user must be an existing employee." });
    }

    if (targetEmployee.status !== "active") {
      return res.status(400).json({ message: "Credentials can only be shared with active employees." });
    }

    // 5. Manager department check: Manager cannot share with employees outside their assigned department!
    if (role === "manager") {
      const userDept = managerDept.toLowerCase();
      const empDept = targetEmployee.department ? targetEmployee.department.trim().toLowerCase() : "";

      if (!userDept || userDept !== empDept) {
        return res.status(403).json({
          message: "Managers cannot share credentials with employees outside their assigned department.",
        });
      }
    }

    // 6. Validate sharing permission
    const validPermissions = ["view_details", "request_reveal"];
    const effectivePermission = permission && validPermissions.includes(permission)
      ? permission
      : "request_reveal";

    // 7. Prevent duplicate active shares for the same credential and employee
    const existingActiveShare = await CredentialShare.findOne({
      credentialId: credential._id,
      sharedWithUserId: targetEmployee._id,
      status: "active",
    });

    if (existingActiveShare) {
      return res.status(400).json({
        message: `This credential is already actively shared with ${targetEmployee.name} (${targetEmployee.email}).`,
      });
    }

    // 8. Create CredentialShare record
    const share = await CredentialShare.create({
      credentialId: credential._id,
      sharedByUserId: userId,
      sharedByRole: role,
      sharedWithUserId: targetEmployee._id,
      department: targetEmployee.department || managerDept || credential.department || "",
      permission: effectivePermission,
      status: "active",
    });

    // 9. Ensure employee is in credential.assignedTo and un-revoked
    await Credential.updateOne(
      { _id: credential._id },
      {
        $addToSet: { assignedTo: targetEmployee._id },
        $pull: { revokedUsers: targetEmployee._id },
      }
    );

    // 10. Record in AuditLog
    await AuditLog.create({
      userId,
      userRole: role,
      action: "SHARE_CREDENTIAL",
      credentialId: credential._id,
      targetUserId: targetEmployee._id,
      resource: "credential",
      resourceId: credential._id.toString(),
      details: `Shared credential "${credential.credentialName || credential.siteName}" with employee ${targetEmployee.name} (${targetEmployee.email}) with permission "${effectivePermission}"`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    res.status(201).json({
      message: `Credential successfully shared with ${targetEmployee.name}.`,
      share: {
        _id: share._id,
        credentialId: share.credentialId,
        sharedWithUser: {
          _id: targetEmployee._id,
          name: targetEmployee.name,
          email: targetEmployee.email,
          department: targetEmployee.department,
        },
        permission: share.permission,
        status: share.status,
        createdAt: share.createdAt,
      },
    });
  } catch (error) {
    console.error("Share credential error:", error);
    res.status(500).json({ message: "Server error while sharing credential." });
  }
});

// ──────────────────────────────────────────────
// GET /api/credentials/:id/shares — List shares for a credential
// ──────────────────────────────────────────────
router.get("/:id/shares", async (req, res) => {
  try {
    const { role, userId } = req.user;

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid credential ID format." });
    }

    const credential = await Credential.findById(req.params.id);
    if (!credential) {
      return res.status(404).json({ message: "Credential not found." });
    }

    // RBAC: super_admin, admin, or manager of the same department
    if (role !== "super_admin" && role !== "admin") {
      const user = await User.findById(userId);
      const isOwner = credential.addedBy?.toString() === userId;
      const isSameDept = user?.department && credential.department &&
        user.department.trim().toLowerCase() === credential.department.trim().toLowerCase();

      if (role === "manager") {
        if (!isOwner && !isSameDept) {
          return res.status(403).json({ message: "Access denied. You can only view shares for your assigned department." });
        }
      } else {
        return res.status(403).json({ message: "Employees cannot view sharing logs." });
      }
    }

    const shares = await CredentialShare.find({ credentialId: credential._id })
      .populate("sharedWithUserId", "name email department role status")
      .populate("sharedByUserId", "name email role")
      .sort({ createdAt: -1 });

    res.status(200).json({ shares });
  } catch (error) {
    console.error("Get credential shares error:", error);
    res.status(500).json({ message: "Server error while fetching credential shares." });
  }
});

// ──────────────────────────────────────────────
// GET /api/credentials/department-shares
// List sharing records for manager's department (active and revoked)
// Admin: all department shares
// ──────────────────────────────────────────────
router.get("/department-shares", async (req, res) => {
  try {
    const { role, userId } = req.user;
    if (!["super_admin", "admin", "manager"].includes(role)) {
      return res.status(403).json({ message: "Access denied. Insufficient role." });
    }

    const now = new Date();
    let shares = [];

    if (role === "manager") {
      const user = await User.findById(userId);
      let managerDept = user?.department?.trim() || "";
      if (!managerDept) {
        const managedDept = await Department.findOne({ managerId: userId });
        if (managedDept) {
          managerDept = managedDept.name;
          user.department = managedDept.name;
          await user.save();
        }
      }

      // Department employees
      const deptEmployees = managerDept
        ? await User.find({
            department: { $regex: new RegExp(`^${managerDept}$`, "i") },
            role: "employee",
          }).select("_id name email department")
        : [];
      const deptEmployeeIds = deptEmployees.map((e) => e._id);

      // Department credentials & credentials created by manager
      const deptCredConditions = [{ addedBy: userId }];
      if (managerDept) {
        deptCredConditions.push({
          department: { $regex: new RegExp(`^${managerDept}$`, "i") },
        });
      }
      const deptCreds = await Credential.find({ $or: deptCredConditions })
        .select("_id credentialName siteName category department accessLevel passwordExpiresAt addedBy createdAt")
        .populate("addedBy", "name email role");
      const deptCredIds = deptCreds.map((c) => c._id);

      // Build comprehensive query for CredentialShare
      const shareConditions = [
        { sharedByUserId: userId },
        { sharedWithUserId: { $in: deptEmployeeIds } },
        { credentialId: { $in: deptCredIds } },
      ];
      if (managerDept) {
        shareConditions.push({ department: { $regex: new RegExp(`^${managerDept}$`, "i") } });
      }

      const directShares = await CredentialShare.find({ $or: shareConditions })
        .populate({
          path: "credentialId",
          select: "credentialName siteName category department accessLevel passwordExpiresAt addedBy",
          populate: { path: "addedBy", select: "name email role" },
        })
        .populate("sharedWithUserId", "name email department role status")
        .populate("sharedByUserId", "name email role department")
        .sort({ createdAt: -1 });

      const mappedDirectShares = directShares.map((s) => {
        const doc = s.toObject ? s.toObject() : { ...s };
        const isExpired = doc.credentialId?.passwordExpiresAt && new Date(doc.credentialId.passwordExpiresAt) < now;
        const effectiveStatus = doc.status === "revoked" ? "revoked" : (isExpired ? "expired" : "active");
        return {
          ...doc,
          sharingScope: "Direct Employee",
          status: effectiveStatus,
          rawStatus: doc.status,
          isDepartmentWide: false,
          canRevoke: doc.status === "active",
        };
      });

      // Department-wide credentials (Credential.accessLevel === "department")
      const deptWideCreds = deptCreds.filter((c) => c.accessLevel === "department");
      const mappedDeptWide = deptWideCreds.map((cred) => {
        const isExpired = cred.passwordExpiresAt && new Date(cred.passwordExpiresAt) < now;
        return {
          _id: `dept_${cred._id}`,
          credentialId: cred,
          sharedWithUserId: {
            _id: `dept_all_${cred._id}`,
            name: "All Department Members",
            email: `Department-wide (${cred.department || managerDept})`,
            department: cred.department || managerDept,
            role: "department",
          },
          sharedByUserId: cred.addedBy,
          sharedByRole: cred.addedBy?.role || "manager",
          department: cred.department || managerDept,
          permission: "request_reveal",
          sharingScope: "Department-wide",
          status: isExpired ? "expired" : "active",
          rawStatus: "active",
          isDepartmentWide: true,
          canRevoke: false,
          createdAt: cred.createdAt || new Date(),
        };
      });

      shares = [...mappedDirectShares, ...mappedDeptWide];
    } else {
      // Admin sees everything
      const allShares = await CredentialShare.find({})
        .populate({
          path: "credentialId",
          select: "credentialName siteName category department accessLevel passwordExpiresAt addedBy",
          populate: { path: "addedBy", select: "name email role" },
        })
        .populate("sharedWithUserId", "name email department role status")
        .populate("sharedByUserId", "name email role department")
        .sort({ createdAt: -1 });

      shares = allShares.map((s) => {
        const doc = s.toObject ? s.toObject() : { ...s };
        const isExpired = doc.credentialId?.passwordExpiresAt && new Date(doc.credentialId.passwordExpiresAt) < now;
        const effectiveStatus = doc.status === "revoked" ? "revoked" : (isExpired ? "expired" : "active");
        return {
          ...doc,
          sharingScope: "Direct Employee",
          status: effectiveStatus,
          rawStatus: doc.status,
          isDepartmentWide: false,
          canRevoke: doc.status === "active",
        };
      });
    }

    res.status(200).json({ shares });
  } catch (error) {
    console.error("List department shares error:", error);
    res.status(500).json({ message: "Server error while fetching department shares." });
  }
});

// ──────────────────────────────────────────────
// PATCH /api/credentials/shares/:id/revoke
// Revoke an active credential share
// Manager: own department credentials only
// Admin: company-wide
// ──────────────────────────────────────────────
router.patch("/shares/:id/revoke", async (req, res) => {
  try {
    const { role, userId } = req.user;
    if (!["super_admin", "admin", "manager"].includes(role)) {
      return res.status(403).json({ message: "Access denied. Insufficient role." });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid share ID format." });
    }

    const share = await CredentialShare.findById(req.params.id);
    if (!share) {
      return res.status(404).json({ message: "Share record not found." });
    }

    if (share.status === "revoked") {
      return res.status(400).json({ message: "This share is already revoked." });
    }

    // Manager RBAC: verify share belongs to manager's assigned department or manager is owner/sharer
    if (role === "manager") {
      const user = await User.findById(userId);
      let managerDept = user?.department?.trim() || "";
      if (!managerDept) {
        const managedDept = await Department.findOne({ managerId: userId });
        if (managedDept) {
          managerDept = managedDept.name;
          user.department = managedDept.name;
          await user.save();
        }
      }

      const credential = await Credential.findById(share.credentialId);
      const recipient = await User.findById(share.sharedWithUserId);

      const isSharer = share.sharedByUserId?.toString() === userId.toString();
      const isOwner = credential?.addedBy?.toString() === userId.toString();
      const isDeptMatch = (
        (managerDept && share.department && share.department.trim().toLowerCase() === managerDept.toLowerCase()) ||
        (managerDept && credential?.department && credential.department.trim().toLowerCase() === managerDept.toLowerCase()) ||
        (managerDept && recipient?.department && recipient.department.trim().toLowerCase() === managerDept.toLowerCase())
      );

      if (!isSharer && !isOwner && !isDeptMatch) {
        return res.status(403).json({
          message: "You can only revoke shares for credentials within your assigned department.",
        });
      }
    }

    share.status = "revoked";
    share.revokedAt = new Date();
    share.revokedByUserId = userId;
    await share.save();

    // Update Credential assignedTo if no other active shares exist for this employee
    const otherActiveShares = await CredentialShare.countDocuments({
      credentialId: share.credentialId,
      sharedWithUserId: share.sharedWithUserId,
      status: "active",
    });

    if (otherActiveShares === 0) {
      await Credential.updateOne(
        { _id: share.credentialId },
        { $pull: { assignedTo: share.sharedWithUserId } }
      );
    }

    await AuditLog.create({
      userId,
      userRole: role,
      action: "REVOKE_SHARE",
      credentialId: share.credentialId,
      targetUserId: share.sharedWithUserId,
      resource: "credential_share",
      resourceId: share._id.toString(),
      details: `Revoked credential share for employee ID ${share.sharedWithUserId}`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    res.status(200).json({
      message: "Credential share revoked successfully.",
      share,
      status: "revoked",
    });
  } catch (error) {
    console.error("Revoke credential share error:", error);
    res.status(500).json({ message: "Server error while revoking credential share." });
  }
});

// ──────────────────────────────────────────────
// GET /api/credentials/:id — Get credential metadata
// Password disclosure is handled only through the OTP-verified reveal routes.
// Backend authorizes access per role.
// ──────────────────────────────────────────────
router.get("/:id", async (req, res, next) => {
  // Skip named sub-routes (handled by their own route definitions above/below)
  const reserved = [
    "permissions",
    "access-request",
    "access-requests",
    "expiry-alerts",
    "verify-reveal",
    "verify-update",
    "shareable-employees",
    "shared-with-me",
    "department-shares",
    "shares",
  ];
  if (reserved.includes(req.params.id)) {
    return next();
  }

  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ message: "Invalid credential ID format." });
  }

  try {
    const { role, userId } = req.user;
    const credential = await Credential.findById(req.params.id)
      .populate("addedBy", "name email role");

    if (!credential) {
      return res.status(404).json({ message: "Credential not found." });
    }

    // ═══ RBAC: Access control ═══
    let activeShare = null;
    if (role !== "admin" && role !== "super_admin") {
      const isRevoked = credential.revokedUsers?.some(
        (id) => id.toString() === userId.toString()
      );
      if (isRevoked) {
        return res.status(403).json({
          message: "Access to this credential has been revoked for your account.",
        });
      }

      const user = await User.findById(userId);
      const isOwner = credential.addedBy?._id?.toString() === userId ||
        credential.addedBy?.toString() === userId;
      const isAssigned = credential.assignedTo?.some((id) => id.toString() === userId);
      const isSameDept = user?.department && credential.department &&
        user.department.toLowerCase() === credential.department.toLowerCase();
      const isSameTeam = user?.teamId && credential.teamId &&
        user.teamId.toString() === credential.teamId.toString();

      activeShare = await CredentialShare.findOne({
        credentialId: credential._id,
        sharedWithUserId: userId,
        status: "active",
      }).populate("sharedByUserId", "name email role department");

      if (role === "manager") {
        if (!isOwner && !isAssigned && !isSameDept && !isSameTeam) {
          return res.status(403).json({ message: "Access denied. You can only access credentials within your assigned department." });
        }
      } else {
        // Employee
        const isShared = (isSameDept || isSameTeam) &&
          ["department", "team", "shared_with_team"].includes(credential.accessLevel);
        if (!isOwner && !isAssigned && !isShared && !activeShare) {
          return res.status(403).json({ message: "Access denied to this credential." });
        }
      }
    } else {
      activeShare = await CredentialShare.findOne({
        credentialId: credential._id,
        sharedWithUserId: userId,
        status: "active",
      }).populate("sharedByUserId", "name email role department");
    }

    await AuditLog.create({
      userId,
      userRole: role,
      action: "VIEW_CREDENTIAL",
      credentialId: credential._id,
      resource: "credential",
      resourceId: credential._id.toString(),
      ipAddress: getClientIP(req),
      result: "success",
    });

    res.status(200).json({
      credential: {
        _id: credential._id,
        credentialName: credential.credentialName,
        siteName: credential.siteName,
        username: credential.username,
        websiteUrl: credential.websiteUrl,
        category: credential.category,
        environment: credential.environment,
        accessLevel: credential.accessLevel,
        teamId: credential.teamId,
        department: credential.department,
        project: credential.project,
        description: credential.description,
        addedBy: credential.addedBy,
        addedByRole: credential.addedByRole,
        passwordExpiresAt: credential.passwordExpiresAt,
        status: getExpiryStatus(credential.passwordExpiresAt),
        remainingDays: calculateRemainingDays(credential.passwordExpiresAt),
        isSharedWithMe: !!activeShare,
        sharePermission: activeShare ? activeShare.permission : null,
        sharedBy: activeShare ? activeShare.sharedByUserId : null,
        sharedAt: activeShare ? activeShare.createdAt : null,
        createdAt: credential.createdAt,
        updatedAt: credential.updatedAt,
      },
    });
  } catch (error) {
    console.error("Get credential error:", error);
    res.status(500).json({ message: "Server error while fetching credential." });
  }
});

// ──────────────────────────────────────────────
// POST /api/credentials/verify-reveal — Verify identity before revealing password
// Supports both OTP-based reveal tokens and legacy Google OAuth tokens
// ──────────────────────────────────────────────
router.post("/verify-reveal", async (req, res) => {
  try {
    const { role, userId } = req.user;
    const { credentialId, verificationToken } = req.body;

    if (!credentialId || !verificationToken) {
      return res.status(400).json({ message: "Credential ID and verification token are required." });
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
          credentialId,
          details: "Password reveal verification failed - token mismatch",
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
          credentialId,
          details: "Password reveal verification failed - token expired",
          ipAddress: getClientIP(req),
          result: "denied",
        });

        return res.status(403).json({ message: "Verification token expired." });
      }

      // Accept OTP-based reveal tokens (purpose: "password_reveal")
      // OR legacy Google OAuth tokens (with googleId)
      if (decoded.purpose === "password_reveal") {
        // OTP-based token — verify credentialId binding
        if (decoded.credentialId !== credentialId) {
          return res.status(403).json({ message: "Verification token is not valid for this credential." });
        }
      } else if (decoded.googleId) {
        // Legacy Google OAuth token — verify Google account link
        const user = await User.findById(userId);
        if (!user.googleId || !user.googleProvider) {
          return res.status(403).json({ message: "Google account not linked." });
        }
        if (decoded.googleId !== user.googleId) {
          return res.status(403).json({ message: "Google identity verification failed." });
        }
      } else {
        return res.status(403).json({ message: "Invalid verification token type." });
      }

      // Verify user has access to the credential
      const credential = await Credential.findById(credentialId);
      if (!credential) {
        return res.status(404).json({ message: "Credential not found." });
      }

      // RBAC check
      if (role !== "admin" && role !== "super_admin") {
        const isRevoked = credential.revokedUsers?.some(
          (id) => id.toString() === userId.toString()
        );
        if (isRevoked) {
          await AuditLog.create({
            userId,
            userRole: role,
            action: "UNAUTHORIZED_ATTEMPT",
            credentialId: credential._id,
            details: "Attempted password reveal on revoked credential via verify-reveal",
            ipAddress: getClientIP(req),
            result: "denied",
          });
          return res.status(403).json({
            message: "Access to this credential has been revoked for your account.",
          });
        }

        const user = await User.findById(userId);
        const isOwner = credential.addedBy?.toString() === userId;
        const isAssigned = credential.assignedTo?.some((id) => id.toString() === userId);
        const isSameDept = user?.department && credential.department &&
          user.department.toLowerCase() === credential.department.toLowerCase();
        const isSameTeam = user?.teamId && credential.teamId &&
          user.teamId.toString() === credential.teamId.toString();

        const activeShare = await CredentialShare.findOne({
          credentialId: credential._id,
          sharedWithUserId: userId,
          status: "active",
        });

        if (role === "manager") {
          if (!isOwner && !isAssigned && !isSameDept && !isSameTeam) {
            return res.status(403).json({ message: "Access denied to this credential." });
          }
        } else {
          // Employee
          const isShared = (isSameDept || isSameTeam) &&
            ["department", "team", "shared_with_team"].includes(credential.accessLevel);
          if (!isOwner && !isAssigned && !isShared && !activeShare) {
            return res.status(403).json({ message: "Access denied to this credential." });
          }

          if (activeShare && activeShare.permission === "view_details" && !isOwner) {
            await AuditLog.create({
              userId,
              userRole: role,
              action: "UNAUTHORIZED_ATTEMPT",
              credentialId: credential._id,
              details: "Attempted password reveal with view_details permission only",
              ipAddress: getClientIP(req),
              result: "denied",
            });
            return res.status(403).json({
              message: "You have view-only access to this credential. Password reveal is not permitted.",
            });
          }
        }
      }

      // Decrypt and return password
      let decryptedPassword;
      try {
        decryptedPassword = decrypt(credential.encryptedPassword);
      } catch {
        decryptedPassword = "[decryption failed]";
      }

      // Log successful password reveal
      await AuditLog.create({
        userId,
        userRole: role,
        action: "PASSWORD_REVEALED",
        credentialId,
        resource: "credential",
        resourceId: credential._id.toString(),
        details: `Password revealed for: ${credential.credentialName}`,
        ipAddress: getClientIP(req),
        result: "success",
      });

      res.status(200).json({
        message: "Password revealed successfully",
        password: decryptedPassword,
      });
    } catch (jwtError) {
      await AuditLog.create({
        userId,
        userRole: role,
        action: "VERIFICATION_FAILED",
        credentialId,
        details: "Password reveal verification failed - invalid token",
        ipAddress: getClientIP(req),
        result: "denied",
      });

      return res.status(403).json({ message: "Invalid verification token." });
    }
  } catch (error) {
    console.error("Verify reveal error:", error);
    res.status(500).json({ message: "Server error during password reveal verification." });
  }
});

// ──────────────────────────────────────────────
// POST /api/credentials/verify-update — Verify identity before updating password
// Supports both OTP-based reveal tokens and legacy Google OAuth tokens
// ──────────────────────────────────────────────
router.post("/verify-update", async (req, res) => {
  try {
    const { role, userId } = req.user;
    const { credentialId, verificationToken, newPassword, confirmPassword } = req.body;

    if (!credentialId || !verificationToken || !newPassword || !confirmPassword) {
      return res.status(400).json({ message: "All fields are required." });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({ message: "Passwords do not match." });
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
          credentialId,
          details: "Password update verification failed - token mismatch",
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
          credentialId,
          details: "Password update verification failed - token expired",
          ipAddress: getClientIP(req),
          result: "denied",
        });

        return res.status(403).json({ message: "Verification token expired." });
      }

      // Accept OTP-based reveal tokens (purpose: "password_reveal")
      // OR legacy Google OAuth tokens (with googleId)
      if (decoded.purpose === "password_reveal") {
        // OTP-based token — verify credentialId binding
        if (decoded.credentialId !== credentialId) {
          return res.status(403).json({ message: "Verification token is not valid for this credential." });
        }
      } else if (decoded.googleId) {
        // Legacy Google OAuth token — verify Google account link
        const user = await User.findById(userId);
        if (!user.googleId || !user.googleProvider) {
          return res.status(403).json({ message: "Google account not linked." });
        }
        if (decoded.googleId !== user.googleId) {
          return res.status(403).json({ message: "Google identity verification failed." });
        }
      } else {
        return res.status(403).json({ message: "Invalid verification token type." });
      }

      // Find credential and verify access
      const credential = await Credential.findById(credentialId);
      if (!credential) {
        return res.status(404).json({ message: "Credential not found." });
      }

      // RBAC check
      if (role !== "admin" && role !== "super_admin") {
        const isRevoked = credential.revokedUsers?.some(
          (id) => id.toString() === userId.toString()
        );
        if (isRevoked) {
          await AuditLog.create({
            userId,
            userRole: role,
            action: "UNAUTHORIZED_ATTEMPT",
            credentialId: credential._id,
            details: "Attempted password update on revoked credential via verify-update",
            ipAddress: getClientIP(req),
            result: "denied",
          });
          return res.status(403).json({
            message: "Access to this credential has been revoked for your account.",
          });
        }

        const user = await User.findById(userId);
        const isOwner = credential.addedBy.toString() === userId;
        const isSameDept = user?.department && credential.department &&
          user.department.toLowerCase() === credential.department.toLowerCase();
        const isSameTeam = user?.teamId && credential.teamId &&
          user.teamId.toString() === credential.teamId.toString();

        if (role === "manager") {
          if (["super_admin", "admin"].includes(credential.addedByRole)) {
            return res.status(403).json({ message: "Manager cannot modify Admin credentials." });
          }
          if (!isOwner && !isSameDept && !isSameTeam) {
            return res.status(403).json({ message: "Access denied to this credential." });
          }
        } else {
          // Employee can only edit their own credentials
          if (!isOwner) {
            return res.status(403).json({ message: "You can only edit your own credentials." });
          }
        }
      }

      // Update password
      credential.encryptedPassword = encrypt(newPassword);
      const breach = await checkBreach(newPassword);
      credential.compromised = breach.compromised;
      credential.breachCount = breach.count;
      credential.breachCheckFailed = breach.breachCheckFailed;
      await credential.save();

      // Log successful password update
      await AuditLog.create({
        userId,
        userRole: role,
        action: "PASSWORD_UPDATED",
        credentialId,
        resource: "credential",
        resourceId: credential._id.toString(),
        details: `Password updated for: ${credential.credentialName}`,
        ipAddress: getClientIP(req),
        result: "success",
      });

      const responseMessage = breach.compromised
        ? `Password updated, but it has appeared in ${breach.count.toLocaleString()} data breaches!`
        : breach.breachCheckFailed
        ? "Password updated. Breach check unavailable — status unknown."
        : "Password updated successfully.";

      res.status(200).json({
        message: responseMessage,
        credential: {
          _id: credential._id,
          credentialName: credential.credentialName,
          siteName: credential.siteName,
          username: credential.username,
          websiteUrl: credential.websiteUrl,
          category: credential.category,
          environment: credential.environment,
          accessLevel: credential.accessLevel,
          teamId: credential.teamId,
          project: credential.project,
          description: credential.description,
          addedBy: credential.addedBy,
          addedByRole: credential.addedByRole,
          compromised: credential.compromised,
          breachCount: credential.breachCount,
          breachCheckFailed: credential.breachCheckFailed,
          createdAt: credential.createdAt,
          updatedAt: credential.updatedAt,
        },
      });
    } catch (jwtError) {
      await AuditLog.create({
        userId,
        userRole: role,
        action: "VERIFICATION_FAILED",
        credentialId,
        details: "Password update verification failed - invalid token",
        ipAddress: getClientIP(req),
        result: "denied",
      });

      return res.status(403).json({ message: "Invalid verification token." });
    }
  } catch (error) {
    console.error("Verify update error:", error);
    res.status(500).json({ message: "Server error during password update verification." });
  }
});

// ──────────────────────────────────────────────
// PUT /api/credentials/:id — Update a credential
// ──────────────────────────────────────────────
router.put("/:id", async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ message: "Invalid credential ID format." });
  }

  try {
    const { role, userId } = req.user;
    const credential = await Credential.findById(req.params.id);

    if (!credential) {
      return res.status(404).json({ message: "Credential not found." });
    }

    // ═══ RBAC: Access control ═══
    if (role !== "admin" && role !== "super_admin") {
      const user = await User.findById(userId);
      const isOwner = credential.addedBy.toString() === userId;
      const isSameDept = user?.department && credential.department &&
        user.department.toLowerCase() === credential.department.toLowerCase();
      const isSameTeam = user?.teamId && credential.teamId &&
        user.teamId.toString() === credential.teamId.toString();

      if (role === "manager") {
        // Manager cannot modify admin credentials
        if (["super_admin", "admin"].includes(credential.addedByRole)) {
          return res.status(403).json({
            message: "Manager cannot modify Admin credentials.",
          });
        }
        if (!isOwner && !isSameDept && !isSameTeam) {
          return res.status(403).json({ message: "Access denied. You can only modify credentials within your assigned department." });
        }
      } else {
        // Employee can only edit their own credentials
        if (!isOwner) {
          return res.status(403).json({ message: "You can only edit your own credentials." });
        }
      }
    }

    const {
      credentialName, siteName, username, password,
      websiteUrl, category, environment,
      accessLevel, project, description,
    } = req.body;

    const effectiveName = credentialName || siteName;
    if (effectiveName) {
      credential.credentialName = effectiveName;
      credential.siteName = effectiveName;
    }
    if (username) credential.username = username;
    if (websiteUrl !== undefined) credential.websiteUrl = websiteUrl;
    if (category) credential.category = category;
    if (environment !== undefined) credential.environment = environment;
    if (accessLevel) {
      const allowedLevels = getAllowedAccessLevels(role);
      if (allowedLevels.length > 0 && !allowedLevels.includes(accessLevel)) {
        return res.status(400).json({
          message: `Access level "${accessLevel}" is not available for your role.`,
        });
      }
      credential.accessLevel = accessLevel;
    }
    if (project !== undefined) credential.project = project;
    if (description !== undefined) credential.description = description;

    if (req.body.passwordExpiresAt !== undefined) {
      let parsedExpiry = null;
      if (req.body.passwordExpiresAt) {
        const d = new Date(req.body.passwordExpiresAt);
        if (!isNaN(d.getTime())) {
          parsedExpiry = d;
        }
      }
      credential.passwordExpiresAt = parsedExpiry;
      await clearObsoleteNotifications(credential._id);
    }

    // If password changed, re-encrypt and re-check breach status
    if (password) {
      credential.encryptedPassword = encrypt(password);
      const breach = await checkBreach(password);
      credential.compromised = breach.compromised;
      credential.breachCount = breach.count;
      credential.breachCheckFailed = breach.breachCheckFailed;
      await clearObsoleteNotifications(credential._id);
    }

    await credential.save();

    await AuditLog.create({
      userId,
      userRole: role,
      action: "UPDATE_CREDENTIAL",
      credentialId: credential._id,
      resource: "credential",
      resourceId: credential._id.toString(),
      ipAddress: getClientIP(req),
      result: "success",
    });

    const responseMessage = credential.compromised
      ? `Credential updated, but this password has appeared in ${credential.breachCount.toLocaleString()} data breaches!`
      : credential.breachCheckFailed
      ? "Credential updated. Breach check unavailable — status unknown."
      : "Credential updated successfully.";

    res.status(200).json({
      message: responseMessage,
      credential: {
        _id: credential._id,
        credentialName: credential.credentialName,
        siteName: credential.siteName,
        username: credential.username,
        websiteUrl: credential.websiteUrl,
        category: credential.category,
        environment: credential.environment,
        accessLevel: credential.accessLevel,
        teamId: credential.teamId,
        department: credential.department,
        project: credential.project,
        description: credential.description,
        addedBy: credential.addedBy,
        addedByRole: credential.addedByRole,
        compromised: credential.compromised,
        breachCount: credential.breachCount,
        breachCheckFailed: credential.breachCheckFailed,
        passwordExpiresAt: credential.passwordExpiresAt,
        status: getExpiryStatus(credential.passwordExpiresAt),
        remainingDays: calculateRemainingDays(credential.passwordExpiresAt),
        createdAt: credential.createdAt,
        updatedAt: credential.updatedAt,
      },
    });
  } catch (error) {
    console.error("Update credential error:", error);
    res.status(500).json({ message: "Server error while updating credential." });
  }
});

// ──────────────────────────────────────────────
// DELETE /api/credentials/:id — Delete a credential
// super_admin: any | admin: non-super_admin | manager: own team
// ──────────────────────────────────────────────
router.delete("/:id", async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ message: "Invalid credential ID format." });
  }

  try {
    const { role, userId } = req.user;
    const credential = await Credential.findById(req.params.id);

    if (!credential) {
      return res.status(404).json({ message: "Credential not found." });
    }

    // ═══ RBAC: Delete authorization ═══
    if (role === "admin" || role === "super_admin") {
      // Admin can delete any credential
    } else if (role === "manager") {
      const isOwner = credential.addedBy.toString() === userId;
      if (["super_admin", "admin"].includes(credential.addedByRole)) {
        return res.status(403).json({
          message: "Manager cannot delete Admin credentials.",
        });
      }
      const user = await User.findById(userId);
      const isSameDept = user?.department && credential.department &&
        user.department.toLowerCase() === credential.department.toLowerCase();
      const isSameTeam = user?.teamId && credential.teamId &&
        user.teamId.toString() === credential.teamId.toString();
      if (!isOwner && !isSameDept && !isSameTeam) {
        return res.status(403).json({ message: "Access denied. You can only delete credentials within your assigned department." });
      }
    } else {
      // Employee can only delete own credentials
      const isOwner = credential.addedBy.toString() === userId;
      if (!isOwner) {
        return res.status(403).json({ message: "You can only delete your own credentials." });
      }
    }

    await Credential.findByIdAndDelete(req.params.id);
    await CredentialShare.deleteMany({ credentialId: req.params.id });
    await clearObsoleteNotifications(req.params.id);

    await AuditLog.create({
      userId,
      userRole: role,
      action: "DELETE_CREDENTIAL",
      credentialId: credential._id,
      resource: "credential",
      resourceId: credential._id.toString(),
      details: `Deleted credential: ${credential.credentialName}`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    res.status(200).json({ message: "Credential deleted successfully." });
  } catch (error) {
    console.error("Delete credential error:", error);
    res.status(500).json({ message: "Server error while deleting credential." });
  }
});

module.exports = router;
