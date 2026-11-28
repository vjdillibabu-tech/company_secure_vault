const mongoose = require("mongoose");

const accessReviewCampaignSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Campaign name is required"],
      trim: true,
      maxlength: [200, "Campaign name cannot exceed 200 characters"],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [1000, "Description cannot exceed 1000 characters"],
      default: "",
    },
    scope: {
      type: String,
      enum: {
        values: ["company", "department"],
        message: "{VALUE} is not a valid review scope",
      },
      default: "company",
      required: true,
    },
    department: {
      type: String,
      trim: true,
      maxlength: [100, "Department cannot exceed 100 characters"],
      default: "",
    },
    periodType: {
      type: String,
      enum: {
        values: ["monthly", "quarterly", "semi_annual", "annual", "custom"],
        message: "{VALUE} is not a valid review period",
      },
      default: "quarterly",
      required: true,
    },
    startDate: {
      type: Date,
      default: Date.now,
      required: true,
    },
    dueDate: {
      type: Date,
      required: [true, "Due date is required"],
    },
    status: {
      type: String,
      enum: {
        values: ["draft", "active", "completed", "cancelled"],
        message: "{VALUE} is not a valid campaign status",
      },
      default: "active",
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Campaign creator is required"],
    },
    completedAt: {
      type: Date,
      default: null,
    },
    metrics: {
      totalItems: { type: Number, default: 0 },
      reviewedItems: { type: Number, default: 0 },
      pendingItems: { type: Number, default: 0 },
      keptCount: { type: Number, default: 0 },
      revokedCount: { type: Number, default: 0 },
      investigationCount: { type: Number, default: 0 },
      completionPercentage: { type: Number, default: 0 },
    },
  },
  {
    timestamps: true,
  }
);

accessReviewCampaignSchema.index({ status: 1, dueDate: 1 });
accessReviewCampaignSchema.index({ department: 1, status: 1 });

module.exports = mongoose.model("AccessReviewCampaign", accessReviewCampaignSchema);
