const mongoose = require("mongoose");

const accessReviewItemSchema = new mongoose.Schema(
  {
    campaignId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AccessReviewCampaign",
      required: [true, "Campaign ID is required"],
      index: true,
    },
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Employee ID is required"],
      index: true,
    },
    employeeName: {
      type: String,
      trim: true,
      default: "",
    },
    employeeEmail: {
      type: String,
      trim: true,
      default: "",
    },
    credentialId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Credential",
      required: [true, "Credential ID is required"],
      index: true,
    },
    credentialName: {
      type: String,
      trim: true,
      default: "",
    },
    department: {
      type: String,
      trim: true,
      maxlength: [100, "Department cannot exceed 100 characters"],
      default: "",
      index: true,
    },
    accessSource: {
      type: String,
      enum: {
        values: ["direct_share", "department", "assigned", "access_request"],
        message: "{VALUE} is not a valid access source",
      },
      required: [true, "Access source is required"],
    },
    permissionType: {
      type: String,
      enum: {
        values: ["view_details", "request_reveal", "standard"],
        message: "{VALUE} is not a valid permission type",
      },
      default: "standard",
    },
    decision: {
      type: String,
      enum: {
        values: ["pending", "keep", "revoke", "needs_investigation"],
        message: "{VALUE} is not a valid review decision",
      },
      default: "pending",
      index: true,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: [1000, "Reason cannot exceed 1000 characters"],
      default: "",
    },
    reviewerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    previousState: {
      credentialShareId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "CredentialShare",
        default: null,
      },
      wasAssigned: {
        type: Boolean,
        default: false,
      },
      accessRequestId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "AccessRequest",
        default: null,
      },
    },
  },
  {
    timestamps: true,
  }
);

// Enforce single review item per credential per employee in each campaign (Deduplication)
accessReviewItemSchema.index(
  { campaignId: 1, employeeId: 1, credentialId: 1 },
  { unique: true }
);

accessReviewItemSchema.index({ campaignId: 1, department: 1, decision: 1 });
accessReviewItemSchema.index({ employeeId: 1, decision: 1 });

module.exports = mongoose.model("AccessReviewItem", accessReviewItemSchema);
