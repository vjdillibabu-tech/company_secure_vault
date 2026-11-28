const express = require("express");
const { verifyToken } = require("../middleware/auth");
const { User, Team, Credential, AuditLog, Department, AccessRequest, CredentialShare } = require("../models");
const { calculateRemainingDays } = require("../services/expiryService");

const router = express.Router();

// All dashboard routes require authentication
router.use(verifyToken);

// ──────────────────────────────────────────────
// GET /api/dashboard/stats — Aggregated security overview
// Available to all authenticated users; scoped by role
// ──────────────────────────────────────────────
router.get("/stats", async (req, res) => {
  try {
    const { role, userId } = req.user;
    const isAdmin = role === "super_admin" || role === "admin";

    // ── 1. User & Department stats ──
    let totalUsers = 0;
    let activeUsers = 0;
    let pendingApprovals = 0;
    let suspendedUsers = 0;
    let totalTeams = 0;
    let totalDepartments = 0;
    let pendingAccessRequests = 0;
    let activeShares = 0;
    let departmentsSummary = [];
    let departmentName = null;

    if (isAdmin) {
      totalUsers = await User.countDocuments();
      activeUsers = await User.countDocuments({ status: "active" });
      pendingApprovals = await User.countDocuments({ status: "pending_approval" });
      suspendedUsers = await User.countDocuments({ status: "suspended" });
      totalTeams = await Team.countDocuments();
      totalDepartments = await Department.countDocuments();
      pendingAccessRequests = await AccessRequest.countDocuments({ status: "pending" });
      activeShares = await CredentialShare.countDocuments({ status: "active" });

      const depts = await Department.find()
        .populate("managerId", "name email role status")
        .sort({ name: 1 })
        .lean();

      departmentsSummary = await Promise.all(
        depts.map(async (dept) => ({
          _id: dept._id,
          name: dept.name,
          manager: dept.managerId?.name || "Unassigned",
          managerEmail: dept.managerId?.email || null,
          employeeCount: await User.countDocuments({
            department: { $regex: new RegExp(`^${dept.name}$`, "i") },
            status: "active",
          }),
          credentialCount: await Credential.countDocuments({
            department: { $regex: new RegExp(`^${dept.name}$`, "i") },
          }),
        }))
      );
    } else if (role === "manager") {
      const user = await User.findById(userId);
      departmentName = user?.department?.trim() || null;
      if (!departmentName && user) {
        const managedDept = await Department.findOne({ managerId: user._id });
        if (managedDept) {
          departmentName = managedDept.name;
          user.department = managedDept.name;
          await user.save();
        }
      }

      if (departmentName) {
        const deptRegex = new RegExp(`^${departmentName.trim()}$`, "i");
        totalUsers = await User.countDocuments({ department: deptRegex });
        activeUsers = await User.countDocuments({ department: deptRegex, status: "active" });
        pendingApprovals = await User.countDocuments({ department: deptRegex, status: "pending_approval" });
        suspendedUsers = await User.countDocuments({ department: deptRegex, status: "suspended" });

        const deptUsers = await User.find({ department: deptRegex }, "_id");
        const deptUserIds = deptUsers.map((u) => u._id);

        pendingAccessRequests = await AccessRequest.countDocuments({
          status: "pending",
          requesterId: { $in: deptUserIds },
        });

        const deptCreds = await Credential.find({
          $or: [{ addedBy: user._id }, { department: deptRegex }],
        }).select("_id");
        const deptCredIds = deptCreds.map((c) => c._id);

        activeShares = await CredentialShare.countDocuments({
          status: "active",
          $or: [
            { sharedByUserId: user._id },
            { sharedWithUserId: { $in: deptUserIds } },
            { credentialId: { $in: deptCredIds } },
            { department: deptRegex },
          ],
        });
      }
    }

    // ── 2. Credential stats (role-scoped) ──
    let credFilter = {};
    if (isAdmin) {
      // Admin sees everything across the entire company
      credFilter = {};
    } else if (role === "manager") {
      // Manager sees own credentials + assigned + department credentials
      const user = await User.findById(userId);
      const managerConditions = [{ addedBy: userId }, { assignedTo: userId }];
      if (user?.department) {
        managerConditions.push({ department: user.department });
      }
      if (user?.teamId) {
        managerConditions.push({ teamId: user.teamId });
      }
      credFilter = {
        $and: [
          { $or: managerConditions },
          { revokedUsers: { $ne: userId } },
        ],
      };
    } else {
      // Employee — own + explicitly assigned + shared department credentials
      const user = await User.findById(userId);
      const employeeConditions = [{ addedBy: userId }, { assignedTo: userId }];
      if (user?.department) {
        employeeConditions.push({
          department: user.department,
          accessLevel: { $in: ["department", "team", "shared_with_team"] },
        });
      }
      if (user?.teamId) {
        employeeConditions.push({ teamId: user.teamId, accessLevel: { $in: ["team", "shared_with_team"] } });
      }
      credFilter = {
        $and: [
          { $or: employeeConditions },
          { revokedUsers: { $ne: userId } },
        ],
      };
    }

    const allCredentials = await Credential.find(credFilter).lean();
    const totalCredentials = allCredentials.length;

    // Health breakdown
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);

    let breached = 0;
    let weak = 0;
    let expiring = 0;
    let expired = 0;
    let healthy = 0;

    for (const cred of allCredentials) {
      if (cred.compromised) {
        breached++;
      } else if (cred.passwordStrength !== undefined && cred.passwordStrength <= 1) {
        weak++;
      }

      if (cred.passwordExpiresAt) {
        const rem = calculateRemainingDays(cred.passwordExpiresAt, now);
        if (rem !== null && rem < 0) {
          expired++;
        } else if (rem !== null && rem <= 30) {
          expiring++;
        } else {
          healthy++;
        }
      } else if (cred.lastRotated) {
        // Expiring: last rotated > 90 days ago
        if (new Date(cred.lastRotated) < ninetyDaysAgo) {
          expiring++;
        } else {
          healthy++;
        }
      } else {
        // No lastRotated: check updatedAt
        if (new Date(cred.updatedAt) < ninetyDaysAgo) {
          expiring++;
        } else {
          healthy++;
        }
      }
    }

    // ── 3. Alerts: breached + weak ──
    const alerts = breached + weak;

    // ── 4. Recent activity (last 10 entries) ──
    let activityFilter = {};
    if (isAdmin) {
      activityFilter = {};
    } else if (role === "manager") {
      const user = await User.findById(userId);
      if (user?.department) {
        const deptRegex = new RegExp(`^${user.department.trim()}$`, "i");
        const deptUsers = await User.find({ department: deptRegex }, "_id");
        const deptUserIds = deptUsers.map((u) => u._id);
        const deptCreds = await Credential.find({ department: deptRegex }, "_id");
        const deptCredIds = deptCreds.map((c) => c._id);

        activityFilter = {
          $or: [
            { userId: { $in: deptUserIds } },
            { targetUserId: { $in: deptUserIds } },
            { credentialId: { $in: deptCredIds } },
          ],
        };
      } else {
        activityFilter.userId = userId;
      }
    } else {
      activityFilter.userId = userId;
    }

    const recentActivity = await AuditLog.find(activityFilter)
      .populate("userId", "name email role")
      .populate("credentialId", "siteName")
      .populate("targetUserId", "name email")
      .sort({ timestamp: -1 })
      .limit(10)
      .lean();

    // Format activity for frontend
    const formattedActivity = recentActivity.map((log) => {
      const userName = log.userId?.name || "Unknown";
      let description = "";
      let icon = "info"; // info, shield, key, user, alert, team

      switch (log.action) {
        case "CREATE_CREDENTIAL":
          description = `${userName} added ${log.credentialId?.siteName || "a credential"}`;
          icon = "key";
          break;
        case "VIEW_CREDENTIAL":
          description = `${userName} viewed ${log.credentialId?.siteName || "a credential"}`;
          icon = "eye";
          break;
        case "UPDATE_CREDENTIAL":
          description = `${userName} updated ${log.credentialId?.siteName || "a credential"}`;
          icon = "key";
          break;
        case "DELETE_CREDENTIAL":
          description = `${userName} deleted a credential`;
          icon = "alert";
          break;
        case "LOGIN":
          description = `${userName} signed in`;
          icon = "user";
          break;
        case "REGISTER":
          description = `${userName} created an account`;
          icon = "user";
          break;
        case "CREATE_TEAM":
          description = `${userName} created a new team`;
          icon = "team";
          break;
        case "ADD_MEMBER":
          description = `${userName} added a member to a team`;
          icon = "team";
          break;
        case "REMOVE_MEMBER":
          description = `${userName} removed a member from a team`;
          icon = "team";
          break;
        case "ROLE_CHANGE":
          description = `${userName} changed ${log.targetUserId?.name || "a user"}'s role`;
          icon = "shield";
          break;
        case "PASSWORD_CHANGE":
          description = `${userName} changed their password`;
          icon = "shield";
          break;
        case "PROFILE_UPDATE":
          description = `${userName} updated their profile`;
          icon = "user";
          break;
        case "LOGOUT":
          description = `${userName} signed out`;
          icon = "user";
          break;
        case "UNAUTHORIZED_ATTEMPT":
          description = `${userName} attempted unauthorized access`;
          icon = "alert";
          break;
        case "ACCESS_REQUESTED":
          description = `${userName} requested access to a resource`;
          icon = "shield";
          break;
        case "ACCESS_APPROVED":
          description = `${userName} approved an access request`;
          icon = "shield";
          break;
        case "SHARE_CREDENTIAL":
          description = `${userName} shared a credential with ${log.targetUserId?.name || "an employee"}`;
          icon = "key";
          break;
        case "REVOKE_SHARE":
          description = `${userName} revoked shared access for a credential`;
          icon = "alert";
          break;
        case "ACCESS_REJECTED":
          description = `${userName} rejected an access request`;
          icon = "alert";
          break;
        default:
          description = `${userName} performed ${log.action.replace(/_/g, " ").toLowerCase()}`;
          icon = "info";
      }

      return {
        _id: log._id,
        action: log.action,
        description,
        icon,
        timestamp: log.timestamp,
        user: log.userId,
      };
    });

    // ── 5. Credential age distribution (for chart) ──
    let last7Days = 0;
    let last30Days = 0;
    let older = 0;
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    for (const cred of allCredentials) {
      const created = new Date(cred.createdAt);
      if (created > sevenDaysAgo) last7Days++;
      else if (created > thirtyDaysAgo) last30Days++;
      else older++;
    }

    res.status(200).json({
      overview: {
        users: totalUsers,
        activeUsers,
        pendingApprovals,
        suspendedUsers,
        secrets: totalCredentials,
        departments: totalDepartments,
        teams: totalTeams,
        pendingRequests: pendingAccessRequests,
        activeShares,
        alerts,
        department: departmentName,
      },
      health: {
        healthy,
        expiring,
        expired,
        weak,
        breached,
        total: totalCredentials,
      },
      recentActivity: formattedActivity,
      credentialAge: {
        last7Days,
        last30Days,
        older,
      },
      departmentsSummary,
      isAdmin,
    });
  } catch (error) {
    console.error("Dashboard stats error:", error);
    res.status(500).json({ message: "Server error while fetching dashboard stats." });
  }
});

module.exports = router;
