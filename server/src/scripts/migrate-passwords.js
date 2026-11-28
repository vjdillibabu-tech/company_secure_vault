/**
 * ────────────────────────────────────────────────────────────────
 * Password Encryption Migration Script
 * ────────────────────────────────────────────────────────────────
 * Identifies legacy unencrypted / plain-text credential passwords
 * in MongoDB and encrypts them using AES-256-GCM authenticated encryption.
 *
 * Features:
 * - Safe & idempotent: Already-encrypted credentials (AES-256-GCM or legacy CBC)
 *   are left intact.
 * - Dry-run mode: Pass --dry-run to audit credentials without modifying MongoDB.
 * - Zero secret leakage: Passwords and keys are never printed to console or logs.
 * - Audit trail: Records migration activity in MongoDB AuditLog.
 *
 * Usage:
 *   node server/src/scripts/migrate-passwords.js
 *   node server/src/scripts/migrate-passwords.js --dry-run
 * ────────────────────────────────────────────────────────────────
 */

const path = require("path");
const dotenv = require("dotenv");
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const connectDB = require("../config/db");
const { Credential, AuditLog } = require("../models");
const { encrypt, isEncrypted } = require("../utils/encryption");

/**
 * Perform migration of plain-text credentials to AES-256-GCM
 *
 * @param {Object} options
 * @param {boolean} options.dryRun - When true, simulates migration without saving changes
 * @param {boolean} options.quiet - Suppress console output (for tests)
 * @returns {Promise<{total: number, plaintextCount: number, migratedCount: number, alreadyEncryptedCount: number, errors: Array}>}
 */
async function migratePlaintextCredentials(options = {}) {
  const { dryRun = false, quiet = false } = options;

  if (!quiet) {
    console.log("🔒 Starting Password Encryption Audit & Migration...");
    if (dryRun) console.log("   [DRY RUN MODE] No changes will be written to MongoDB.");
  }

  const credentials = await Credential.find({});
  let plaintextCount = 0;
  let migratedCount = 0;
  let alreadyEncryptedCount = 0;
  const errors = [];

  for (const cred of credentials) {
    try {
      const encryptedValue = cred.encryptedPassword;

      if (isEncrypted(encryptedValue)) {
        alreadyEncryptedCount++;
        continue;
      }

      // Plaintext credential detected
      plaintextCount++;

      if (!dryRun) {
        // Encrypt with AES-256-GCM
        cred.encryptedPassword = encrypt(encryptedValue);
        await cred.save();

        await AuditLog.create({
          userId: cred.addedBy,
          userRole: cred.addedByRole || "admin",
          action: "UPDATE_CREDENTIAL",
          credentialId: cred._id,
          resource: "credential",
          resourceId: cred._id.toString(),
          details: "Migrated legacy plaintext password to AES-256-GCM authenticated encryption",
          result: "success",
        }).catch(() => {});

        migratedCount++;
      }
    } catch (err) {
      errors.push({ id: cred._id, name: cred.credentialName, error: err.message });
    }
  }

  if (!quiet) {
    console.log("\n==================================================");
    console.log(" Password Storage Migration Summary:");
    console.log(`   Total credentials examined:     ${credentials.length}`);
    console.log(`   Already AES-256-GCM encrypted:   ${alreadyEncryptedCount}`);
    console.log(`   Plain-text credentials found:   ${plaintextCount}`);
    console.log(`   Successfully encrypted:         ${dryRun ? 0 : migratedCount}`);
    console.log(`   Errors encountered:             ${errors.length}`);
    console.log("==================================================\n");
  }

  return {
    total: credentials.length,
    plaintextCount,
    migratedCount: dryRun ? 0 : migratedCount,
    alreadyEncryptedCount,
    errors,
  };
}

// Direct execution from CLI
if (require.main === module) {
  (async () => {
    try {
      await connectDB();
      const isDryRun = process.argv.includes("--dry-run");
      await migratePlaintextCredentials({ dryRun: isDryRun });
      process.exit(0);
    } catch (error) {
      console.error("Migration script failed:", error.message || error);
      process.exit(1);
    }
  })();
}

module.exports = { migratePlaintextCredentials };
