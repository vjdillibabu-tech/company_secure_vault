const mongoose = require("mongoose");

const credentialShareSchema = new mongoose.Schema(
  {
    credentialId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Credential",
      required: [true, "Credential ID is required"],
      index: true,
    },
    sharedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Shared by user ID is required"],
    },
    sharedByRole: {
      type: String,
      enum: {
        values: ["super_admin", "admin", "manager"],
        message: "{VALUE} is not authorized to share credentials",
      },
      required: [true, "Shared by role is required"],
    },
    sharedWithUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Recipient user ID is required"],
      index: true,
    },
    department: {
      type: String,
      trim: true,
      default: "",
    },
    permission: {
      type: String,
      enum: {
        values: ["view_details", "request_reveal"],
        message: "{VALUE} is not a valid sharing permission",
      },
      default: "request_reveal",
      required: [true, "Sharing permission is required"],
    },
    status: {
      type: String,
      enum: {
        values: ["active", "revoked"],
        message: "{VALUE} is not a valid sharing status",
      },
      default: "active",
      required: true,
      index: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Compound index to optimize queries and lookup of active shares
credentialShareSchema.index({ credentialId: 1, sharedWithUserId: 1, status: 1 });

module.exports = mongoose.model("CredentialShare", credentialShareSchema);
