const mongoose = require("mongoose");

const userSessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "User ID is required"],
      index: true,
    },
    sessionId: {
      type: String,
      required: [true, "Session ID is required"],
      unique: true,
      index: true,
    },
    familyId: {
      type: String,
      required: [true, "Family ID is required"],
      index: true,
    },
    device: {
      type: String,
      default: "Desktop",
      trim: true,
    },
    browser: {
      type: String,
      default: "Unknown Browser",
      trim: true,
    },
    os: {
      type: String,
      default: "Unknown OS",
      trim: true,
    },
    userAgent: {
      type: String,
      default: "",
    },
    ipAddress: {
      type: String,
      default: "unknown",
      trim: true,
    },
    loginAt: {
      type: Date,
      default: Date.now,
    },
    lastActiveAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    expiresAt: {
      type: Date,
      required: [true, "Expiry timestamp is required"],
      index: true,
    },
    refreshTokenHash: {
      type: String,
      required: [true, "Refresh token hash is required"],
      select: false, // Never expose by default
    },
    rotatedTokenHashes: {
      type: [String],
      default: [],
      select: false, // Internal reuse detection list
    },
    status: {
      type: String,
      enum: {
        values: ["ACTIVE", "REVOKED", "EXPIRED"],
        message: "{VALUE} is not a valid session status",
      },
      default: "ACTIVE",
      index: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedReason: {
      type: String,
      default: null,
      trim: true,
    },
    revokedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    isNewDevice: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

// Compound and auxiliary query indexes
userSessionSchema.index({ userId: 1, status: 1 });
userSessionSchema.index({ userId: 1, lastActiveAt: -1 });

module.exports = mongoose.model("UserSession", userSessionSchema);
