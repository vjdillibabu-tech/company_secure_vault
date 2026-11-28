const express = require("express");
const { verifyToken, requireRole } = require("../middleware/auth");
const { AuditLog, User } = require("../models");

const router = express.Router();

// All audit log routes require authentication
router.use(verifyToken);

// ──────────────────────────────────────────────
// GET /api/audit-logs/my-activity — List personal activity logs
// Accessible to Employee, Developer, Manager, Admin
// Strictly filtered by authenticated user's ID
// ──────────────────────────────────────────────
router.get("/my-activity", async (req, res) => {
  try {
    const { action, startDate, endDate, page = 1, limit = 50 } = req.query;
    const filter = { userId: req.user.userId };

    if (action) {
      filter.action = action;
    }

    if (startDate || endDate) {
      filter.timestamp = {};
      if (startDate) {
        filter.timestamp.$gte = new Date(startDate);
      }
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        filter.timestamp.$lte = end;
      }
    }

    const maxLimit = Math.min(parseInt(limit) || 50, 100);
    const skip = (parseInt(page) - 1) * maxLimit;
    const total = await AuditLog.countDocuments(filter);

    const logs = await AuditLog.find(filter)
      .populate("credentialId", "credentialName siteName username")
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(maxLimit)
      .lean();

    res.status(200).json({
      logs,
      pagination: {
        page: parseInt(page),
        limit: maxLimit,
        total,
        pages: Math.ceil(total / maxLimit),
      },
    });
  } catch (error) {
    console.error("Fetch my audit logs error:", error);
    res.status(500).json({ message: "Server error while fetching your activity logs." });
  }
});

// ──────────────────────────────────────────────
// GET /api/audit-logs/department — List department activity logs
// Accessible to Manager (assigned department) & Admin
// ──────────────────────────────────────────────
router.get("/department", async (req, res) => {
  try {
    const { role, userId } = req.user;
    if (!["super_admin", "admin", "manager"].includes(role)) {
      return res.status(403).json({ message: "Access denied. Insufficient role." });
    }

    const { action, startDate, endDate, page = 1, limit = 50 } = req.query;

    const user = await User.findById(userId);
    let filter = {};

    if (role === "manager") {
      if (!user?.department) {
        return res.status(200).json({
          logs: [],
          pagination: { page: 1, limit: 50, total: 0, pages: 0 },
          department: null,
        });
      }

      const deptRegex = new RegExp(`^${user.department.trim()}$`, "i");
      const deptUsers = await User.find({ department: deptRegex }, "_id");
      const deptUserIds = deptUsers.map((u) => u._id);

      const { Credential } = require("../models");
      const deptCreds = await Credential.find({ department: deptRegex }, "_id");
      const deptCredIds = deptCreds.map((c) => c._id);

      filter = {
        $or: [
          { userId: { $in: deptUserIds } },
          { targetUserId: { $in: deptUserIds } },
          { credentialId: { $in: deptCredIds } },
        ],
      };
    }

    if (action) {
      if (filter.$or) {
        filter = { $and: [{ $or: filter.$or }, { action }] };
      } else {
        filter.action = action;
      }
    }

    if (startDate || endDate) {
      const timeFilter = {};
      if (startDate) timeFilter.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        timeFilter.$lte = end;
      }
      if (filter.$and) {
        filter.$and.push({ timestamp: timeFilter });
      } else if (filter.$or) {
        filter = { $and: [{ $or: filter.$or }, { timestamp: timeFilter }] };
      } else {
        filter.timestamp = timeFilter;
      }
    }

    const maxLimit = Math.min(parseInt(limit) || 50, 100);
    const skip = (parseInt(page) - 1) * maxLimit;
    const total = await AuditLog.countDocuments(filter);

    const logs = await AuditLog.find(filter)
      .populate("userId", "name email role department")
      .populate("targetUserId", "name email role department")
      .populate("credentialId", "credentialName siteName username department")
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(maxLimit)
      .lean();

    res.status(200).json({
      logs,
      pagination: {
        page: parseInt(page),
        limit: maxLimit,
        total,
        pages: Math.ceil(total / maxLimit),
      },
      department: user?.department || null,
    });
  } catch (error) {
    console.error("Fetch department audit logs error:", error);
    res.status(500).json({ message: "Server error while fetching department audit logs." });
  }
});

// Admin-only audit log routes
router.use(requireRole("super_admin", "admin"));

// ──────────────────────────────────────────────
// GET /api/audit-logs — List audit logs
// super_admin / admin / auditor (read-only)
// Supports query params: userId, action, startDate, endDate, page, limit
// ──────────────────────────────────────────────
router.get("/", async (req, res) => {
  try {
    const {
      userId,
      action,
      startDate,
      endDate,
      page = 1,
      limit = 50,
    } = req.query;

    const filter = {};

    // Filter by user
    if (userId) {
      filter.userId = userId;
    }

    // Filter by action type
    if (action) {
      filter.action = action;
    }

    // Filter by date range
    if (startDate || endDate) {
      filter.timestamp = {};
      if (startDate) {
        filter.timestamp.$gte = new Date(startDate);
      }
      if (endDate) {
        // Set to end of day
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        filter.timestamp.$lte = end;
      }
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const total = await AuditLog.countDocuments(filter);

    const logs = await AuditLog.find(filter)
      .populate("userId", "name email role")
      .populate("credentialId", "credentialName siteName username")
      .populate("targetUserId", "name email role")
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    res.status(200).json({
      logs,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit)),
      },
    });
  } catch (error) {
    console.error("Fetch audit logs error:", error);
    res.status(500).json({ message: "Server error while fetching audit logs." });
  }
});

// ──────────────────────────────────────────────
// GET /api/audit-logs/users — List all users for filter dropdown
// ──────────────────────────────────────────────
router.get("/users", async (req, res) => {
  try {
    const users = await User.find({}, "name email role").sort({ name: 1 });
    res.status(200).json({ users });
  } catch (error) {
    console.error("Fetch users for audit error:", error);
    res.status(500).json({ message: "Server error while fetching users." });
  }
});

module.exports = router;
