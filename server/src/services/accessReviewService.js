const mongoose = require("mongoose");
const {
  AccessReviewCampaign,
  AccessReviewItem,
  Credential,
  CredentialShare,
  AccessRequest,
  User,
  AuditLog,
} = require("../models");

/**
 * Entitlement Discovery & Deduplication Service
 * Discovers effective employee credential entitlements across:
 * - Direct credential shares (CredentialShare)
 * - Direct credential assignments (Credential.assignedTo)
 * - Active approved access requests (AccessRequest)
 * - Department-wide credential access (Credential.accessLevel === "department")
 *
 * Guarantees deduplication: An employee with multiple overlapping grants
 * to the same credential receives exactly one review item per campaign.
 */
async function discoverEntitlements({ scope = "company", department = "" } = {}) {
  const userFilter = {
    role: { $in: ["employee", "developer"] },
    status: "active",
  };
  if (scope === "department" && department) {
    userFilter.department = department;
  }

  const employees = await User.find(userFilter).select("_id name email department role");
  if (!employees.length) return [];

  const employeeMap = new Map();
  const employeeIds = [];
  employees.forEach((emp) => {
    employeeMap.set(emp._id.toString(), emp);
    employeeIds.push(emp._id);
  });

  // Map keyed by `${employeeId}_${credentialId}` for deduplication
  const entitlementMap = new Map();

  // 1. Direct Credential Shares (highest specificity)
  const activeShares = await CredentialShare.find({
    sharedWithUserId: { $in: employeeIds },
    status: "active",
  }).populate("credentialId", "credentialName department siteName");

  for (const share of activeShares) {
    if (!share.credentialId) continue;
    const emp = employeeMap.get(share.sharedWithUserId.toString());
    if (!emp) continue;

    const credId = share.credentialId._id.toString();
    const key = `${emp._id.toString()}_${credId}`;
    const credName = share.credentialId.credentialName || share.credentialId.siteName || "Unnamed Credential";
    const dept = share.department || share.credentialId.department || emp.department || "";

    entitlementMap.set(key, {
      employeeId: emp._id,
      employeeName: emp.name || "Employee",
      employeeEmail: emp.email || "",
      credentialId: share.credentialId._id,
      credentialName: credName,
      department: dept,
      accessSource: "direct_share",
      permissionType: share.permission === "view_details" ? "view_details" : "request_reveal",
      previousState: {
        credentialShareId: share._id,
        wasAssigned: false,
        accessRequestId: null,
      },
    });
  }

  // 2. Direct assignedTo grants on Credential
  const assignedCreds = await Credential.find({
    assignedTo: { $in: employeeIds },
  }).select("_id credentialName siteName department assignedTo");

  for (const cred of assignedCreds) {
    const credId = cred._id.toString();
    const credName = cred.credentialName || cred.siteName || "Unnamed Credential";
    for (const assignedUserId of cred.assignedTo) {
      const emp = employeeMap.get(assignedUserId.toString());
      if (!emp) continue;

      const key = `${emp._id.toString()}_${credId}`;
      if (entitlementMap.has(key)) {
        // Enrich existing entry with assigned state
        const existing = entitlementMap.get(key);
        existing.previousState.wasAssigned = true;
      } else {
        entitlementMap.set(key, {
          employeeId: emp._id,
          employeeName: emp.name || "Employee",
          employeeEmail: emp.email || "",
          credentialId: cred._id,
          credentialName: credName,
          department: cred.department || emp.department || "",
          accessSource: "assigned",
          permissionType: "request_reveal",
          previousState: {
            credentialShareId: null,
            wasAssigned: true,
            accessRequestId: null,
          },
        });
      }
    }
  }

  // 3. Active approved AccessRequests
  const approvedRequests = await AccessRequest.find({
    requesterId: { $in: employeeIds },
    status: "approved",
    credentialId: { $ne: null },
  }).populate("credentialId", "credentialName department siteName");

  for (const req of approvedRequests) {
    if (!req.credentialId) continue;
    const emp = employeeMap.get(req.requesterId.toString());
    if (!emp) continue;

    const credId = req.credentialId._id.toString();
    const key = `${emp._id.toString()}_${credId}`;
    if (entitlementMap.has(key)) {
      const existing = entitlementMap.get(key);
      existing.previousState.accessRequestId = req._id;
    } else {
      const credName = req.credentialId.credentialName || req.credentialId.siteName || req.resourceName || "Unnamed Credential";
      entitlementMap.set(key, {
        employeeId: emp._id,
        employeeName: emp.name || "Employee",
        employeeEmail: emp.email || "",
        credentialId: req.credentialId._id,
        credentialName: credName,
        department: req.credentialId.department || emp.department || "",
        accessSource: "access_request",
        permissionType: "request_reveal",
        previousState: {
          credentialShareId: null,
          wasAssigned: false,
          accessRequestId: req._id,
        },
      });
    }
  }

  // 4. Department-scoped credentials
  const deptCredQuery = {
    accessLevel: "department",
    department: { $exists: true, $ne: "" },
  };
  if (scope === "department" && department) {
    deptCredQuery.department = department;
  }
  const deptCreds = await Credential.find(deptCredQuery).select("_id credentialName siteName department revokedUsers");

  for (const cred of deptCreds) {
    const credId = cred._id.toString();
    const credName = cred.credentialName || cred.siteName || "Unnamed Credential";
    for (const emp of employees) {
      if (emp.department && emp.department.toLowerCase() === cred.department.toLowerCase()) {
        const key = `${emp._id.toString()}_${credId}`;
        const isRevoked = cred.revokedUsers?.some(
          (id) => id.toString() === emp._id.toString()
        );
        if (!entitlementMap.has(key)) {
          entitlementMap.set(key, {
            employeeId: emp._id,
            employeeName: emp.name || "Employee",
            employeeEmail: emp.email || "",
            credentialId: cred._id,
            credentialName: credName,
            department: cred.department,
            accessSource: "department",
            permissionType: "standard",
            previousState: {
              credentialShareId: null,
              wasAssigned: false,
              accessRequestId: null,
              isRevoked: !!isRevoked,
            },
          });
        }
      }
    }
  }

  return Array.from(entitlementMap.values());
}

/**
 * Creates an Access Review Campaign and discovers eligible entitlements
 */
async function createCampaign({
  name,
  description = "",
  scope = "company",
  department = "",
  periodType = "quarterly",
  startDate = new Date(),
  dueDate,
  createdBy,
  ipAddress = null,
}) {
  if (!name || !name.trim()) {
    throw new Error("Campaign name is required.");
  }
  if (!dueDate) {
    throw new Error("Due date is required.");
  }

  const campaign = new AccessReviewCampaign({
    name: name.trim(),
    description: (description || "").trim(),
    scope,
    department: scope === "department" ? (department || "").trim() : "",
    periodType,
    startDate: startDate || new Date(),
    dueDate,
    status: "active",
    createdBy,
  });

  await campaign.save();

  // Discover entitlements
  const entitlements = await discoverEntitlements({
    scope: campaign.scope,
    department: campaign.department,
  });

  if (entitlements.length > 0) {
    const itemsToInsert = entitlements.map((ent) => ({
      campaignId: campaign._id,
      employeeId: ent.employeeId,
      employeeName: ent.employeeName,
      employeeEmail: ent.employeeEmail,
      credentialId: ent.credentialId,
      credentialName: ent.credentialName,
      department: ent.department,
      accessSource: ent.accessSource,
      permissionType: ent.permissionType,
      decision: "pending",
      previousState: ent.previousState,
    }));

    try {
      await AccessReviewItem.insertMany(itemsToInsert, { ordered: false });
    } catch (insertErr) {
      // Ignore duplicate key errors if any race condition occurred
      if (!insertErr.message || !insertErr.message.includes("E11000")) {
        console.warn("AccessReviewItem insert warning:", insertErr.message);
      }
    }
  }

  const metrics = await recalculateCampaignMetrics(campaign._id);
  campaign.metrics = metrics;
  await campaign.save();

  await AuditLog.create({
    userId: createdBy,
    userRole: "admin",
    action: "ACCESS_REVIEW_CAMPAIGN_CREATED",
    resource: "access_review_campaign",
    resourceId: campaign._id.toString(),
    details: `Created campaign: ${campaign.name} (${metrics.totalItems} items)`,
    ipAddress,
    result: "success",
  });

  return campaign;
}

/**
 * Recalculates metrics for a campaign
 */
async function recalculateCampaignMetrics(campaignId) {
  const items = await AccessReviewItem.find({ campaignId });
  const total = items.length;
  let reviewed = 0;
  let pending = 0;
  let kept = 0;
  let revoked = 0;
  let investigation = 0;

  for (const item of items) {
    if (item.decision === "pending") {
      pending++;
    } else {
      reviewed++;
      if (item.decision === "keep") kept++;
      else if (item.decision === "revoke") revoked++;
      else if (item.decision === "needs_investigation") investigation++;
    }
  }

  const completionPercentage = total > 0 ? Math.round((reviewed / total) * 100) : 0;
  const metrics = {
    totalItems: total,
    reviewedItems: reviewed,
    pendingItems: pending,
    keptCount: kept,
    revokedCount: revoked,
    investigationCount: investigation,
    completionPercentage,
  };

  const updateFields = { metrics };
  if (total > 0 && pending === 0) {
    updateFields.status = "completed";
    updateFields.completedAt = new Date();
  }

  await AccessReviewCampaign.updateOne({ _id: campaignId }, updateFields);
  return metrics;
}

/**
 * Applies a review decision to an AccessReviewItem with RBAC and revocation integrity
 */
async function applyReviewDecision({ itemId, decision, reason = "", reviewer, ipAddress = null }) {
  const validDecisions = ["keep", "revoke", "needs_investigation"];
  if (!validDecisions.includes(decision)) {
    const error = new Error(`Invalid decision '${decision}'. Must be one of: ${validDecisions.join(", ")}`);
    error.status = 400;
    throw error;
  }

  if ((decision === "revoke" || decision === "needs_investigation") && (!reason || !reason.trim())) {
    const error = new Error(`A valid reason is required when selecting '${decision}'.`);
    error.status = 400;
    throw error;
  }

  const item = await AccessReviewItem.findById(itemId);
  if (!item) {
    const error = new Error("Access review item not found.");
    error.status = 404;
    throw error;
  }

  // RBAC Checks
  if (reviewer.role === "employee") {
    const error = new Error("Employees are not authorized to submit review decisions.");
    error.status = 403;
    throw error;
  }

  if (reviewer.role === "manager") {
    const reviewerDept = (reviewer.department || "").trim().toLowerCase();
    const itemDept = (item.department || "").trim().toLowerCase();
    if (!reviewerDept || reviewerDept !== itemDept) {
      const error = new Error("Managers can only review entitlements within their assigned department.");
      error.status = 403;
      throw error;
    }
  }

  // Revocation Integrity Enforcement
  if (decision === "revoke") {
    // 1. Revoke active CredentialShare
    await CredentialShare.updateMany(
      {
        credentialId: item.credentialId,
        sharedWithUserId: item.employeeId,
        status: "active",
      },
      {
        status: "revoked",
        revokedAt: new Date(),
        revokedByUserId: reviewer.userId,
      }
    );

    // 2. Remove employee from Credential.assignedTo and add to revokedUsers exclusion list
    await Credential.updateOne(
      { _id: item.credentialId },
      {
        $pull: { assignedTo: item.employeeId },
        $addToSet: { revokedUsers: item.employeeId },
      }
    );

    // 3. Mark approved access requests as expired
    await AccessRequest.updateMany(
      {
        credentialId: item.credentialId,
        requesterId: item.employeeId,
        status: "approved",
      },
      {
        status: "expired",
      }
    );

    // 4. Audit Log for Revocation
    await AuditLog.create({
      userId: reviewer.userId,
      userRole: reviewer.role,
      action: "ACCESS_REVIEW_REVOKED",
      credentialId: item.credentialId,
      targetUserId: item.employeeId,
      resource: "credential",
      resourceId: item.credentialId.toString(),
      details: `Access revoked during recertification. Reason: ${reason.trim()}`,
      ipAddress,
      result: "success",
    });
  } else if (decision === "keep") {
    // If the employee was previously revoked on this credential, restore access by removing from revokedUsers
    await Credential.updateOne(
      { _id: item.credentialId },
      { $pull: { revokedUsers: item.employeeId } }
    );
  }

  // Update item record
  item.decision = decision;
  item.reason = (reason || "").trim();
  item.reviewerId = reviewer.userId;
  item.reviewedAt = new Date();
  await item.save();

  // Audit decision action
  await AuditLog.create({
    userId: reviewer.userId,
    userRole: reviewer.role,
    action: "ACCESS_REVIEW_DECISION",
    credentialId: item.credentialId,
    targetUserId: item.employeeId,
    resource: "access_review_item",
    resourceId: item._id.toString(),
    details: `Access decision: ${decision}${reason ? ` (${reason.trim()})` : ""}`,
    ipAddress,
    result: "success",
  });

  const updatedMetrics = await recalculateCampaignMetrics(item.campaignId);

  return { item, metrics: updatedMetrics };
}

module.exports = {
  discoverEntitlements,
  createCampaign,
  recalculateCampaignMetrics,
  applyReviewDecision,
};
