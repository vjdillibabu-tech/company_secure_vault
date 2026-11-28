const express = require("express");
const { verifyToken, requireRole } = require("../middleware/auth");
const { Department, User, Credential, AccessRequest, AuditLog } = require("../models");

const router = express.Router();

// Helper to get client IP
const getClientIP = (req) =>
  req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
  req.connection?.remoteAddress ||
  req.socket?.remoteAddress ||
  "unknown";

// All department routes require Admin authentication
router.use(verifyToken);
router.use(requireRole("admin", "super_admin"));

// ──────────────────────────────────────────────
// GET /api/departments — List all departments
// Returns departments with employee and credential counts
// ──────────────────────────────────────────────
router.get("/", async (req, res) => {
  try {
    const departments = await Department.find()
      .populate("managerId", "name email role status")
      .populate("createdBy", "name email")
      .sort({ name: 1 })
      .lean();

    // Attach real-time employee and credential counts
    const departmentsWithCounts = await Promise.all(
      departments.map(async (dept) => {
        const employeeCount = await User.countDocuments({
          department: { $regex: new RegExp(`^${dept.name}$`, "i") },
          status: "active",
        });

        const credentialCount = await Credential.countDocuments({
          department: { $regex: new RegExp(`^${dept.name}$`, "i") },
        });

        return {
          ...dept,
          employeeCount,
          credentialCount,
        };
      })
    );

    res.status(200).json({ departments: departmentsWithCounts });
  } catch (error) {
    console.error("List departments error:", error);
    res.status(500).json({ message: "Server error while fetching departments." });
  }
});

// ──────────────────────────────────────────────
// POST /api/departments — Create a new department
// ──────────────────────────────────────────────
router.post("/", async (req, res) => {
  try {
    const { name, description, managerId } = req.body;

    if (!name || typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ message: "Department name is required." });
    }

    const trimmedName = name.trim();
    if (trimmedName.length > 100) {
      return res.status(400).json({ message: "Department name cannot exceed 100 characters." });
    }

    // Check duplicate name (case-insensitive)
    const existing = await Department.findOne({
      name: { $regex: new RegExp(`^${trimmedName}$`, "i") },
    });

    if (existing) {
      return res.status(400).json({ message: `Department "${trimmedName}" already exists.` });
    }

    let assignedManagerId = null;
    let managerUser = null;

    if (managerId) {
      managerUser = await User.findById(managerId);
      if (!managerUser) {
        return res.status(404).json({ message: "Specified manager user not found." });
      }

      const allowedRoles = ["manager", "admin", "super_admin"];
      if (!allowedRoles.includes(managerUser.role)) {
        return res.status(400).json({
          message: `User ${managerUser.name} has role '${managerUser.role}'. Only users with Manager or Admin roles can be assigned as department heads.`,
        });
      }

      assignedManagerId = managerUser._id;
    }

    const department = await Department.create({
      name: trimmedName,
      description: (description || "").trim(),
      managerId: assignedManagerId,
      createdBy: req.user.userId,
    });

    // If manager was assigned, update the manager's department and clear previous department associations
    if (managerUser) {
      await Department.updateMany(
        { managerId: managerUser._id, _id: { $ne: department._id } },
        { $set: { managerId: null } }
      );
      managerUser.department = trimmedName;
      await managerUser.save();
    }

    await AuditLog.create({
      userId: req.user.userId,
      userRole: req.user.role,
      action: "CREATE_DEPARTMENT",
      resource: "department",
      resourceId: department._id.toString(),
      details: `Created department "${department.name}"${managerUser ? ` with Manager ${managerUser.name}` : ""}`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    const populatedDept = await Department.findById(department._id)
      .populate("managerId", "name email role status")
      .populate("createdBy", "name email");

    res.status(201).json({
      message: "Department created successfully.",
      department: populatedDept,
    });
  } catch (error) {
    console.error("Create department error:", error);
    res.status(500).json({ message: "Server error while creating department." });
  }
});

// ──────────────────────────────────────────────
// GET /api/departments/:id — Get department details
// ──────────────────────────────────────────────
router.get("/:id", async (req, res) => {
  try {
    const department = await Department.findById(req.params.id)
      .populate("managerId", "name email role status")
      .populate("createdBy", "name email")
      .lean();

    if (!department) {
      return res.status(404).json({ message: "Department not found." });
    }

    // Members in this department
    const members = await User.find(
      { department: { $regex: new RegExp(`^${department.name}$`, "i") } },
      "name email username role status createdAt"
    ).sort({ name: 1 });

    // Credentials in this department (without sensitive passwords)
    const credentials = await Credential.find({
      department: { $regex: new RegExp(`^${department.name}$`, "i") },
    })
      .select("-encryptedPassword")
      .sort({ createdAt: -1 });

    res.status(200).json({
      department,
      members,
      credentials,
    });
  } catch (error) {
    console.error("Get department error:", error);
    res.status(500).json({ message: "Server error while fetching department." });
  }
});

// ──────────────────────────────────────────────
// PUT /api/departments/:id — Update department name / description
// ──────────────────────────────────────────────
router.put("/:id", async (req, res) => {
  try {
    const { name, description } = req.body;
    const department = await Department.findById(req.params.id);

    if (!department) {
      return res.status(404).json({ message: "Department not found." });
    }

    const oldName = department.name;
    let newName = oldName;

    if (name && typeof name === "string") {
      const trimmedName = name.trim();
      if (trimmedName.length > 100) {
        return res.status(400).json({ message: "Department name cannot exceed 100 characters." });
      }

      // If renaming, check for collisions
      if (trimmedName.toLowerCase() !== oldName.toLowerCase()) {
        const existing = await Department.findOne({
          _id: { $ne: department._id },
          name: { $regex: new RegExp(`^${trimmedName}$`, "i") },
        });

        if (existing) {
          return res.status(400).json({ message: `Department "${trimmedName}" already exists.` });
        }

        // Rename department on existing users and credentials to maintain consistency
        await User.updateMany({ department: oldName }, { department: trimmedName });
        await Credential.updateMany({ department: oldName }, { department: trimmedName });
        newName = trimmedName;
      }
    }

    department.name = newName;
    if (description !== undefined) {
      department.description = (description || "").trim();
    }

    await department.save();

    await AuditLog.create({
      userId: req.user.userId,
      userRole: req.user.role,
      action: "UPDATE_DEPARTMENT",
      resource: "department",
      resourceId: department._id.toString(),
      details: `Updated department from "${oldName}" to "${newName}"`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    const updatedDept = await Department.findById(department._id)
      .populate("managerId", "name email role status")
      .populate("createdBy", "name email");

    res.status(200).json({
      message: "Department updated successfully.",
      department: updatedDept,
    });
  } catch (error) {
    console.error("Update department error:", error);
    res.status(500).json({ message: "Server error while updating department." });
  }
});

// ──────────────────────────────────────────────
// PUT /api/departments/:id/manager — Assign or change department Manager
// ──────────────────────────────────────────────
router.put("/:id/manager", async (req, res) => {
  try {
    const { managerId } = req.body;
    const department = await Department.findById(req.params.id);

    if (!department) {
      return res.status(404).json({ message: "Department not found." });
    }

    // If managerId is null or empty, unassign manager
    if (!managerId) {
      department.managerId = null;
      await department.save();

      await AuditLog.create({
        userId: req.user.userId,
        userRole: req.user.role,
        action: "UPDATE_DEPARTMENT",
        resource: "department",
        resourceId: department._id.toString(),
        details: `Unassigned manager from department "${department.name}"`,
        ipAddress: getClientIP(req),
        result: "success",
      });

      return res.status(200).json({
        message: `Department manager unassigned from ${department.name}.`,
        department,
      });
    }

    const managerUser = await User.findById(managerId);
    if (!managerUser) {
      return res.status(404).json({ message: "Specified manager user not found." });
    }

    const allowedRoles = ["manager", "admin", "super_admin"];
    if (!allowedRoles.includes(managerUser.role)) {
      return res.status(400).json({
        message: `User ${managerUser.name} has role '${managerUser.role}'. Only Managers and Admins can be department heads.`,
      });
    }

    const oldDepartment = managerUser.department || "";
    const newDepartment = department.name;

    // Enforce Security Condition 1 if manager is moving from a different department
    if (oldDepartment && oldDepartment.toLowerCase() !== newDepartment.toLowerCase()) {
      // 1. Remove user ID from assignedTo array on credentials of the old department
      await Credential.updateMany(
        { department: oldDepartment, assignedTo: managerUser._id },
        { $pull: { assignedTo: managerUser._id } }
      );

      // 2. Mark any active/pending access requests for old department credentials as expired
      const oldDeptCreds = await Credential.find({ department: oldDepartment }).select("_id");
      const oldDeptCredIds = oldDeptCreds.map((c) => c._id);

      if (oldDeptCredIds.length > 0) {
        await AccessRequest.updateMany(
          {
            requesterId: managerUser._id,
            status: { $in: ["pending", "approved"] },
            credentialId: { $in: oldDeptCredIds },
          },
          {
            $set: {
              status: "expired",
              reviewNote: `Access automatically revoked due to manager reassignment to "${newDepartment}".`,
            },
          }
        );
      }

      // 3. Invalidate any active passwordRevealOTP on the manager
      managerUser.passwordRevealOTP = {
        codeHash: null,
        expiresAt: null,
        attempts: 0,
        credentialId: null,
        used: false,
        lastSentAt: managerUser.passwordRevealOTP?.lastSentAt || null,
      };
    }

    managerUser.department = newDepartment;
    await managerUser.save();

    // Ensure manager is not lingering on any other department
    await Department.updateMany(
      { managerId: managerUser._id, _id: { $ne: department._id } },
      { $set: { managerId: null } }
    );

    department.managerId = managerUser._id;
    await department.save();

    await AuditLog.create({
      userId: req.user.userId,
      userRole: req.user.role,
      action: "ASSIGN_MANAGER",
      resource: "department",
      resourceId: department._id.toString(),
      targetUserId: managerUser._id,
      details: `Assigned ${managerUser.name} as Manager of "${department.name}"`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    const updatedDept = await Department.findById(department._id)
      .populate("managerId", "name email role status")
      .populate("createdBy", "name email");

    res.status(200).json({
      message: `Assigned ${managerUser.name} as Manager of ${department.name}.`,
      department: updatedDept,
    });
  } catch (error) {
    console.error("Assign department manager error:", error);
    res.status(500).json({ message: "Server error while assigning department manager." });
  }
});

// ──────────────────────────────────────────────
// DELETE /api/departments/:id — Delete department
// Requirement 4: Prevent deleting departments with active employees
// or credentials unless safely reassigned.
// ──────────────────────────────────────────────
router.delete("/:id", async (req, res) => {
  try {
    const reassignTo = req.body?.reassignTo || req.query?.reassignTo;
    const department = await Department.findById(req.params.id);

    if (!department) {
      return res.status(404).json({ message: "Department not found." });
    }

    const deptName = department.name;
    const employeeCount = await User.countDocuments({
      department: { $regex: new RegExp(`^${deptName}$`, "i") },
      status: "active",
    });

    const credentialCount = await Credential.countDocuments({
      department: { $regex: new RegExp(`^${deptName}$`, "i") },
    });

    // If department has active employees or credentials and no reassignment target is provided:
    if ((employeeCount > 0 || credentialCount > 0) && !reassignTo) {
      return res.status(400).json({
        message: `Cannot delete department "${deptName}". It still contains ${employeeCount} employee(s) and ${credentialCount} credential(s). Reassign them first or provide 'reassignTo' department name.`,
        hasActiveResources: true,
        employeeCount,
        credentialCount,
      });
    }

    // If reassignTo is provided, safely reassign
    if (reassignTo) {
      const targetDept = await Department.findOne({
        name: { $regex: new RegExp(`^${reassignTo.trim()}$`, "i") },
      });

      if (!targetDept) {
        return res.status(400).json({
          message: `Target reassignment department "${reassignTo}" does not exist.`,
        });
      }

      if (targetDept._id.toString() === department._id.toString()) {
        return res.status(400).json({
          message: "Cannot reassign resources to the department being deleted.",
        });
      }

      // Reassign users
      await User.updateMany(
        { department: { $regex: new RegExp(`^${deptName}$`, "i") } },
        { department: targetDept.name }
      );

      // Reassign credentials
      await Credential.updateMany(
        { department: { $regex: new RegExp(`^${deptName}$`, "i") } },
        { department: targetDept.name }
      );
    }

    await Department.findByIdAndDelete(department._id);

    await AuditLog.create({
      userId: req.user.userId,
      userRole: req.user.role,
      action: "DELETE_DEPARTMENT",
      resource: "department",
      resourceId: department._id.toString(),
      details: `Deleted department "${deptName}"${reassignTo ? ` (reassigned resources to "${reassignTo}")` : ""}`,
      ipAddress: getClientIP(req),
      result: "success",
    });

    res.status(200).json({
      message: `Department "${deptName}" deleted successfully.${reassignTo ? ` Reassigned resources to "${reassignTo}".` : ""}`,
    });
  } catch (error) {
    console.error("Delete department error:", error);
    res.status(500).json({ message: "Server error while deleting department." });
  }
});

module.exports = router;
