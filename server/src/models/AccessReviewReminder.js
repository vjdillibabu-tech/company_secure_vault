const mongoose = require("mongoose");

const accessReviewReminderSchema = new mongoose.Schema(
  {
    campaignId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AccessReviewCampaign",
      required: [true, "Campaign ID is required"],
      index: true,
    },
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Recipient ID is required"],
      index: true,
    },
    recipientRole: {
      type: String,
      enum: {
        values: ["admin", "manager", "employee"],
        message: "{VALUE} is not a valid recipient role",
      },
      required: true,
    },
    daysBeforeDue: {
      type: Number,
      required: [true, "Days before due is required"],
    },
    sentAt: {
      type: Date,
      default: Date.now,
    },
    dismissed: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

accessReviewReminderSchema.index(
  { campaignId: 1, recipientId: 1, daysBeforeDue: 1 },
  { unique: true }
);

module.exports = mongoose.model("AccessReviewReminder", accessReviewReminderSchema);
