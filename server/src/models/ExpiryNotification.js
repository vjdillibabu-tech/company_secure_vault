const mongoose = require("mongoose");

const expiryNotificationSchema = new mongoose.Schema(
  {
    credentialId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Credential",
      required: [true, "Credential ID is required"],
      index: true,
    },
    credentialName: {
      type: String,
      required: [true, "Credential name is required"],
      trim: true,
    },
    department: {
      type: String,
      default: "",
      trim: true,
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
        values: ["super_admin", "admin", "manager", "employee", "developer"],
        message: "{VALUE} is not a valid recipient role",
      },
      required: true,
    },
    intervalDays: {
      type: Number,
      enum: {
        values: [30, 14, 7, 1, 0], // 0 indicates expired
        message: "{VALUE} is not a valid reminder interval",
      },
      required: true,
    },
    expiryDate: {
      type: Date,
      required: [true, "Expiry date is required"],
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

// Unique compound index to guarantee deduplication per credential, reminder interval, and recipient
expiryNotificationSchema.index(
  { credentialId: 1, intervalDays: 1, recipientId: 1 },
  { unique: true }
);

module.exports = mongoose.model("ExpiryNotification", expiryNotificationSchema);
