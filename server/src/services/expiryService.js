const { ExpiryNotification } = require("../models");

/**
 * Calculates remaining days until password expiry.
 * @param {Date|string} expiryDate 
 * @param {Date} [fromDate=new Date()]
 * @returns {number|null} Remaining days (can be negative for expired), or null if no expiry set.
 */
function calculateRemainingDays(expiryDate, fromDate = new Date()) {
  if (!expiryDate) return null;
  const exp = new Date(expiryDate).getTime();
  const from = new Date(fromDate).getTime();
  if (isNaN(exp)) return null;
  return Math.ceil((exp - from) / (1000 * 60 * 60 * 24));
}

/**
 * Evaluates password expiry status based on expiry date.
 * - "expired": expiry date has passed (< 0 days remaining)
 * - "expiring_soon": expires within 30 days (0 to 30 days remaining)
 * - "active": no expiry set, or expires in > 30 days
 */
function getExpiryStatus(expiryDate, fromDate = new Date()) {
  if (!expiryDate) return "active";
  const remaining = calculateRemainingDays(expiryDate, fromDate);
  if (remaining === null) return "active";
  if (remaining < 0) return "expired";
  if (remaining <= 30) return "expiring_soon";
  return "active";
}

/**
 * Identifies the applicable reminder interval for a given remaining day count.
 * Reminder intervals:
 * - 0: Expired (< 0 days)
 * - 1: 1 day before expiry (<= 1 day)
 * - 7: 7 days before expiry (<= 7 days)
 * - 14: 14 days before expiry (<= 14 days)
 * - 30: 30 days before expiry (<= 30 days)
 * @param {number|null} remainingDays
 * @returns {number|null} Applicable interval [30, 14, 7, 1, 0] or null if >30 days.
 */
function getReminderInterval(remainingDays) {
  if (remainingDays === null || remainingDays === undefined) return null;
  if (remainingDays < 0) return 0;
  if (remainingDays <= 1) return 1;
  if (remainingDays <= 7) return 7;
  if (remainingDays <= 14) return 14;
  if (remainingDays <= 30) return 30;
  return null;
}

/**
 * Evaluates credentials for a user and creates/deduplicates expiry notifications.
 * Uses MongoDB unique index on { credentialId, intervalDays, recipientId } to prevent duplicate alerts.
 * 
 * @param {Object} user User object with _id, role, department
 * @param {Array} credentials Array of credential documents
 * @returns {Promise<Array>} List of user's active expiry notifications
 */
async function syncExpiryNotifications(user, credentials) {
  if (!user || !Array.isArray(credentials) || credentials.length === 0) {
    return [];
  }

  const userId = user._id || user.id;
  const userRole = user.role;
  const now = new Date();

  const operations = [];

  for (const cred of credentials) {
    if (!cred.passwordExpiresAt) continue;

    const remaining = calculateRemainingDays(cred.passwordExpiresAt, now);
    const interval = getReminderInterval(remaining);

    if (interval === null) continue;

    const credId = cred._id || cred.id;
    const credName = cred.credentialName || cred.siteName || "Unnamed Credential";
    const dept = cred.department || user.department || "";

    operations.push({
      updateOne: {
        filter: {
          credentialId: credId,
          intervalDays: interval,
          recipientId: userId,
        },
        update: {
          $setOnInsert: {
            credentialId: credId,
            credentialName: credName,
            department: dept,
            recipientId: userId,
            recipientRole: userRole,
            intervalDays: interval,
            expiryDate: cred.passwordExpiresAt,
            dismissed: false,
          },
        },
        upsert: true,
      },
    });
  }

  if (operations.length > 0) {
    try {
      await ExpiryNotification.bulkWrite(operations, { ordered: false });
    } catch (err) {
      // Ignore duplicate key errors (code 11000) from concurrent runs
      if (err.code !== 11000 && !err.writeErrors) {
        console.error("Bulk write expiry notifications warning:", err.message);
      }
    }
  }

  // Fetch all undismissed notifications for this user, sorted by urgency
  const notifications = await ExpiryNotification.find({
    recipientId: userId,
    dismissed: false,
  })
    .sort({ intervalDays: 1, createdAt: -1 })
    .lean();

  return notifications;
}

/**
 * Removes obsolete notification records when a credential's expiry date is updated or password rotated.
 * @param {string|mongoose.Types.ObjectId} credentialId 
 */
async function clearObsoleteNotifications(credentialId) {
  if (!credentialId) return;
  await ExpiryNotification.deleteMany({ credentialId });
}

module.exports = {
  calculateRemainingDays,
  getExpiryStatus,
  getReminderInterval,
  syncExpiryNotifications,
  clearObsoleteNotifications,
};
