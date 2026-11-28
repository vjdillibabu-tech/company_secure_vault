const express = require("express");
const router = express.Router();
const { authenticateUser, authorizeRole } = require("../middleware/auth");
const {
  AccessReviewCampaign,
  AccessReviewItem,
} = require("../models");
const accessReviewService = require("../services/accessReviewService");

const getClientIP = (req) =>
  req.headers["x-forwarded-for"] || req.socket?.remoteAddress || null;

// All access review routes require authentication
router.use(authenticateUser);

/**
 * POST /api/access-reviews/campaigns — Create review campaign (Admin only)
 */
router.post(
  "/campaigns",
  authorizeRole("admin"),
  async (req, res) => {
    try {
      const {
        name,
        description,
        scope,
        department,
        periodType,
        startDate,
        dueDate,
      } = req.body;

      if (!name || !name.trim()) {
        return res.status(400).json({ message: "Campaign name is required." });
      }
      if (!dueDate) {
        return res.status(400).json({ message: "Due date is required." });
      }

      const campaign = await accessReviewService.createCampaign({
        name,
        description,
        scope,
        department,
        periodType,
        startDate,
        dueDate,
        createdBy: req.user.userId,
        ipAddress: getClientIP(req),
      });

      res.status(201).json({
        message: "Access review campaign created successfully.",
        campaign,
      });
    } catch (error) {
      console.error("Create campaign error:", error);
      res.status(error.status || 500).json({
        message: error.message || "Failed to create access review campaign.",
      });
    }
  }
);

/**
 * GET /api/access-reviews/campaigns — List campaigns (Admin & Manager)
 */
router.get(
  "/campaigns",
  authorizeRole("admin", "manager"),
  async (req, res) => {
    try {
      const query = {};
      if (req.user.role === "manager") {
        const mgrDept = (req.user.department || "").trim();
        query.$or = [{ scope: "company" }, { department: mgrDept }];
      }

      const campaigns = await AccessReviewCampaign.find(query)
        .populate("createdBy", "name email")
        .sort({ createdAt: -1 });

      res.status(200).json({ campaigns });
    } catch (error) {
      console.error("List campaigns error:", error);
      res.status(500).json({ message: "Failed to fetch access review campaigns." });
    }
  }
);

/**
 * GET /api/access-reviews/campaigns/:id — Get campaign details (Admin & Manager)
 */
router.get(
  "/campaigns/:id",
  authorizeRole("admin", "manager"),
  async (req, res) => {
    try {
      const campaign = await AccessReviewCampaign.findById(req.params.id).populate(
        "createdBy",
        "name email"
      );
      if (!campaign) {
        return res.status(404).json({ message: "Campaign not found." });
      }

      if (req.user.role === "manager") {
        const mgrDept = (req.user.department || "").trim().toLowerCase();
        if (
          campaign.scope === "department" &&
          (campaign.department || "").trim().toLowerCase() !== mgrDept
        ) {
          return res.status(403).json({
            message: "You can only view review campaigns within your assigned department.",
          });
        }
      }

      res.status(200).json({ campaign });
    } catch (error) {
      console.error("Get campaign error:", error);
      res.status(500).json({ message: "Failed to fetch campaign." });
    }
  }
);

/**
 * GET /api/access-reviews/campaigns/:id/items — Get campaign items (Admin & Manager)
 */
router.get(
  "/campaigns/:id/items",
  authorizeRole("admin", "manager"),
  async (req, res) => {
    try {
      const campaign = await AccessReviewCampaign.findById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ message: "Campaign not found." });
      }

      const itemQuery = { campaignId: campaign._id };

      if (req.user.role === "manager") {
        const mgrDept = (req.user.department || "").trim();
        if (!mgrDept) {
          return res.status(403).json({
            message: "Manager has no assigned department.",
          });
        }

        if (
          campaign.scope === "department" &&
          campaign.department &&
          campaign.department.trim().toLowerCase() !== mgrDept.toLowerCase()
        ) {
          return res.status(403).json({
            message: "You can only access review items within your assigned department.",
          });
        }

        itemQuery.department = new RegExp(`^${mgrDept}$`, "i");
      }

      if (req.query.decision) {
        itemQuery.decision = req.query.decision;
      }
      if (req.query.department && req.user.role === "admin") {
        itemQuery.department = req.query.department;
      }

      const items = await AccessReviewItem.find(itemQuery)
        .populate("employeeId", "name email department")
        .populate("credentialId", "credentialName siteName category accessLevel")
        .populate("reviewerId", "name email")
        .sort({ department: 1, employeeName: 1 });

      res.status(200).json({ items });
    } catch (error) {
      console.error("Get campaign items error:", error);
      res.status(500).json({ message: "Failed to fetch campaign review items." });
    }
  }
);

/**
 * POST /api/access-reviews/items/:id/decision — Submit review decision (Admin & Manager)
 */
router.post(
  "/items/:id/decision",
  authorizeRole("admin", "manager"),
  async (req, res) => {
    try {
      const { decision, reason } = req.body;
      const { id } = req.params;

      const result = await accessReviewService.applyReviewDecision({
        itemId: id,
        decision,
        reason,
        reviewer: req.user,
        ipAddress: getClientIP(req),
      });

      res.status(200).json({
        message: `Access review decision '${decision}' applied successfully.`,
        item: result.item,
        metrics: result.metrics,
      });
    } catch (error) {
      console.error("Apply decision error:", error);
      res.status(error.status || 500).json({
        message: error.message || "Failed to apply review decision.",
      });
    }
  }
);

/**
 * GET /api/access-reviews/my-reviews — Read-only employee self-review view
 */
router.get("/my-reviews", async (req, res) => {
  try {
    const items = await AccessReviewItem.find({ employeeId: req.user.userId })
      .populate("campaignId", "name periodType startDate dueDate status")
      .populate("credentialId", "credentialName siteName category")
      .sort({ createdAt: -1 });

    res.status(200).json({ items });
  } catch (error) {
    console.error("Get my reviews error:", error);
    res.status(500).json({ message: "Failed to fetch your access reviews." });
  }
});

/**
 * POST /api/access-reviews/campaigns/:id/complete — Mark campaign as complete (Admin only)
 */
router.post(
  "/campaigns/:id/complete",
  authorizeRole("admin"),
  async (req, res) => {
    try {
      const campaign = await AccessReviewCampaign.findById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ message: "Campaign not found." });
      }

      const metrics = await accessReviewService.recalculateCampaignMetrics(campaign._id);
      campaign.status = "completed";
      campaign.completedAt = new Date();
      campaign.metrics = metrics;
      await campaign.save();

      res.status(200).json({
        message: "Campaign marked as completed.",
        campaign,
      });
    } catch (error) {
      console.error("Complete campaign error:", error);
      res.status(500).json({ message: "Failed to complete campaign." });
    }
  }
);

module.exports = router;
