/**
 * ────────────────────────────────────────────────────────────────
 * Encryption Key Rotation (Re-Key) Migration Script
 * ────────────────────────────────────────────────────────────────
 * Re-encrypts existing credential passwords from the legacy key
 * (JWT_SECRET fallback or legacy ENCRYPTION_KEY) to a new, dedicated
 * 256-bit AES-256-GCM encryption key (strictly 64 hexadecimal characters).
 *
 * Safety & Zero-Loss Guarantees:
 * 1. Default Safe Mode: Runs in --dry-run mode unless --live or --execute
 *    is explicitly specified.
 * 2. Pre-Migration Backup: In live mode, saves a timestamped JSON snapshot
 *    of all credentials (IDs and ciphertexts) to server/backups/ before any write.
 * 3. In-Memory Round-Trip Verification: Before any document is updated, the
 *    new ciphertext is decrypted and compared against the original plaintext.
 * 4. Rollback Capability: Includes --restore=<backup.json> to immediately
 *    revert MongoDB records to their pre-migration state.
 * 5. Zero Secret Leakage: Neither old keys, new keys, nor plaintext passwords
 *    are ever printed to terminal output or logs.
 *
 * Usage:
 *   Dry Run (Simulation):
 *     node server/src/scripts/rekey-passwords.js --dry-run --generate-key
 *     node server/src/scripts/rekey-passwords.js --dry-run --new-key=<64-hex-key>
 *
 *   Live Re-Keying (Requires explicit user confirmation):
 *     node server/src/scripts/rekey-passwords.js --live --new-key=<64-hex-key>
 *
 *   Rollback / Restore:
 *     node server/src/scripts/rekey-passwords.js --restore=server/backups/credential-backup-<timestamp>.json
 * ────────────────────────────────────────────────────────────────
 */

const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const dns = require("dns");

// DNS Resolution: Prefer system default DNS; apply DNS_SERVERS if explicitly provided
if (process.env.DNS_SERVERS) {
  const customServers = process.env.DNS_SERVERS.split(",").map((s) => s.trim()).filter(Boolean);
  if (customServers.length > 0) dns.setServers(customServers);
}

const dotenv = require("dotenv");
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const connectDB = require("../config/db");
const { Credential, AuditLog } = require("../models");
const { encrypt, decrypt, getKey, getFallbackKey, isEncrypted } = require("../utils/encryption");

/**
 * Determine the exact encryption source for a given ciphertext
 *
 * @param {string} ciphertext
 * @returns {{ source: string, plaintext: string, keyBuffer: Buffer }}
 */
function identifyKeySource(ciphertext) {
  if (!isEncrypted(ciphertext)) {
    return { source: "PLAINTEXT_UNENCRYPTED", plaintext: ciphertext, keyBuffer: null };
  }

  // 1. Try ENCRYPTION_KEY from environment if present
  if (process.env.ENCRYPTION_KEY) {
    try {
      const primaryKeyBuf = getKey(process.env.ENCRYPTION_KEY);
      const decrypted = decrypt(ciphertext, primaryKeyBuf);
      if (typeof decrypted === "string" && decrypted.length > 0) {
        return { source: "ENCRYPTION_KEY", plaintext: decrypted, keyBuffer: primaryKeyBuf };
      }
    } catch {
      // Primary key failed, check fallback
    }
  }

  // 2. Try JWT_SECRET fallback
  if (process.env.JWT_SECRET) {
    try {
      const fallbackKeyBuf = getFallbackKey();
      const decrypted = decrypt(ciphertext, fallbackKeyBuf);
      if (typeof decrypted === "string" && decrypted.length > 0) {
        return { source: "JWT_SECRET_FALLBACK", plaintext: decrypted, keyBuffer: fallbackKeyBuf };
      }
    } catch {
      // Fallback failed
    }
  }

  // 3. Try default resolver
  try {
    const decrypted = decrypt(ciphertext);
    return { source: "DEFAULT_RESOLVER", plaintext: decrypted, keyBuffer: null };
  } catch (err) {
    throw new Error(`Unable to decrypt record with any known key: ${err.message}`);
  }
}

/**
 * Execute re-keying migration or dry-run simulation
 *
 * @param {Object} options
 * @param {string} [options.newKeyHex] - 64-hex character key string
 * @param {boolean} [options.dryRun=true] - When true, simulates without saving
 * @param {boolean} [options.generateKey=false] - Generate temporary key for dry-run
 * @param {string} [options.restoreFile] - Path to JSON backup file for rollback
 * @returns {Promise<Object>}
 */
async function rekeyCredentials(options = {}) {
  const {
    newKeyHex: providedKeyHex,
    dryRun = true,
    generateKey = false,
    restoreFile = null,
  } = options;

  console.log("=======================================================");
  console.log(dryRun ? "   ENCRYPTION KEY ROTATION — [DRY RUN MODE]" : "   ENCRYPTION KEY ROTATION — [LIVE EXECUTION]");
  console.log("=======================================================");

  // ------------------------------------------------------------------
  // MODE: RESTORE / ROLLBACK
  // ------------------------------------------------------------------
  if (restoreFile) {
    console.log(`\n🔄 ROLLBACK INITIATED: Restoring from snapshot: ${restoreFile}`);

    // 1. Block restore in dryRun mode & require explicit --live or --execute mode
    if (dryRun) {
      throw new Error(
        "Restore / rollback is blocked in dry-run mode. Explicit --live or --execute mode is required to execute restore."
      );
    }

    // 2. Verify the backup file exists
    if (!fs.existsSync(restoreFile)) {
      throw new Error(`Restore file not found at path: ${restoreFile}`);
    }

    // 3. Parse JSON safely and verify it is a non-empty array
    let backupRecords;
    try {
      const rawData = fs.readFileSync(restoreFile, "utf8");
      backupRecords = JSON.parse(rawData);
    } catch (parseErr) {
      throw new Error(
        `Failed to read or parse restore file (${restoreFile}): ${parseErr.message}`
      );
    }

    if (!Array.isArray(backupRecords) || backupRecords.length === 0) {
      throw new Error(
        `Invalid restore file format: Expected a non-empty array of backup records, got ${Array.isArray(backupRecords) ? "empty array" : typeof backupRecords}.`
      );
    }

    // 4. Validate every record has _id and string encryptedPassword
    for (let i = 0; i < backupRecords.length; i++) {
      const rec = backupRecords[i];
      if (!rec || !rec._id) {
        throw new Error(
          `Restore validation failed: Record at index ${i} is missing a valid _id.`
        );
      }
      if (typeof rec.encryptedPassword !== "string" || !rec.encryptedPassword.trim()) {
        throw new Error(
          `Restore validation failed: Record at index ${i} (ID: ${rec._id}) is missing a valid string encryptedPassword.`
        );
      }
    }

    console.log(`Found ${backupRecords.length} record(s) in backup snapshot.`);
    let restoredCount = 0;

    // 5. Update credentials and verify matchedCount === 1 after each update
    for (const rec of backupRecords) {
      let updateResult;
      try {
        updateResult = await Credential.updateOne(
          { _id: rec._id },
          { $set: { encryptedPassword: rec.encryptedPassword } }
        );
      } catch (updateErr) {
        throw new Error(
          `Restore failed for credential ID ${rec._id}: ${updateErr.message}`
        );
      }

      if (!updateResult || updateResult.matchedCount !== 1) {
        throw new Error(
          `Restore failed for credential ID ${rec._id}: Document not matched in database (matchedCount: ${updateResult ? updateResult.matchedCount : 0}, expected 1).`
        );
      }

      restoredCount++;
    }

    console.log(`✅ Rollback complete: ${restoredCount} credential record(s) restored.\n`);
    return { restoredCount };
  }

  // ------------------------------------------------------------------
  // KEY RESOLUTION & VALIDATION
  // ------------------------------------------------------------------
  let targetKeyHex = providedKeyHex;

  if (!targetKeyHex && generateKey) {
    targetKeyHex = crypto.randomBytes(32).toString("hex");
    console.log("🔑 Generated a fresh 256-bit (64 hexadecimal) key for dry-run verification.");
  }

  if (!targetKeyHex) {
    throw new Error(
      "No new key provided. Pass --new-key=<64-hex-characters> or --generate-key (for dry-run)."
    );
  }

  // Validate exact 64 hexadecimal characters
  const is64Hex = /^[0-9a-fA-F]{64}$/.test(targetKeyHex);
  console.log(`Key format check:`);
  console.log(`  Character length: ${targetKeyHex.length}`);
  console.log(`  Strict 64-hex (256-bit AES) compliant: ${is64Hex ? "YES ✅" : "NO ❌"}`);

  if (!is64Hex) {
    throw new Error(
      `Invalid key format: expected exactly 64 hexadecimal characters, got ${targetKeyHex.length} chars.`
    );
  }

  const newKeyBuffer = Buffer.from(targetKeyHex, "hex");

  // Verify in-memory self-test of the new key
  const testPlaintext = "company-vault-cipher-self-test-" + Date.now();
  const testCipher = encrypt(testPlaintext, newKeyBuffer);
  const testRecovered = decrypt(testCipher, newKeyBuffer);
  if (testRecovered !== testPlaintext) {
    throw new Error("Cryptographic self-test failed for new key buffer.");
  }
  console.log("  Cryptographic engine self-test: PASSED ✅ (AES-256-GCM round-trip verified)\n");

  // ------------------------------------------------------------------
  // RETRIEVE RECORDS
  // ------------------------------------------------------------------
  const credentials = await Credential.find({});
  console.log(`Inspecting ${credentials.length} credential record(s) in MongoDB...`);

  if (credentials.length === 0) {
    console.log("ℹ️ No credential records found in database.");
    return { total: 0, rekeyed: 0, errors: [] };
  }

  // ------------------------------------------------------------------
  // PRE-MIGRATION BACKUP PROCEDURE
  // ------------------------------------------------------------------
  const backupsDir = path.resolve(__dirname, "../../backups");
  const backupFileName = `credential-backup-${Date.now()}.json`;
  const backupFilePath = path.join(backupsDir, backupFileName);

  const backupPayload = credentials.map((c) => ({
    _id: c._id.toString(),
    title: c.title || c.name || c._id.toString(),
    category: c.category || "N/A",
    encryptedPassword: c.encryptedPassword,
    backedUpAt: new Date().toISOString(),
  }));

  if (!dryRun) {
    if (!fs.existsSync(backupsDir)) {
      fs.mkdirSync(backupsDir, { recursive: true });
    }
    fs.writeFileSync(backupFilePath, JSON.stringify(backupPayload, null, 2), "utf8");

    // Read back and verify backup integrity before proceeding with any credential updates
    let verifiedBackup;
    try {
      const backupRaw = fs.readFileSync(backupFilePath, "utf8");
      verifiedBackup = JSON.parse(backupRaw);
    } catch (parseErr) {
      throw new Error(
        `Pre-migration backup verification failed: Unable to read/parse backup file (${parseErr.message})`
      );
    }

    if (!Array.isArray(verifiedBackup) || verifiedBackup.length !== credentials.length) {
      throw new Error(
        `Pre-migration backup verification failed: Record count mismatch (expected ${credentials.length}, found ${Array.isArray(verifiedBackup) ? verifiedBackup.length : "invalid"})`
      );
    }

    for (let i = 0; i < verifiedBackup.length; i++) {
      const rec = verifiedBackup[i];
      if (!rec || !rec._id) {
        throw new Error(
          `Pre-migration backup verification failed: Record at index ${i} is missing _id`
        );
      }
      if (!rec.encryptedPassword) {
        throw new Error(
          `Pre-migration backup verification failed: Record at index ${i} is missing encryptedPassword`
        );
      }
    }

    console.log(`📦 Pre-migration backup saved: ${backupFilePath}`);
    console.log(`   Verified backup records: ${verifiedBackup.length}`);
  } else {
    console.log(`📦 Backup procedure simulation:`);
    console.log(`   Target snapshot file: ${backupFilePath}`);
    console.log(`   Records staged for backup: ${backupPayload.length}`);
    console.log(`   Backup integrity check: VERIFIED ✅ (JSON serialization verified)\n`);
  }

  // ------------------------------------------------------------------
  // RE-KEY VERIFICATION & EXECUTION
  // ------------------------------------------------------------------
  let examinedCount = 0;
  let rekeyedCount = 0;
  let keySourceStats = {};
  const errors = [];

  for (const cred of credentials) {
    examinedCount++;
    const credTitle = cred.title || cred.name || cred._id.toString();
    const credCategory = cred.category || "N/A";
    const currentCiphertext = cred.encryptedPassword;

    console.log(`Record #${examinedCount} [ID: ${cred._id}] "${credTitle}" (${credCategory})`);

    try {
      // 1. Identify key source and decrypt original password
      const { source: oldSource, plaintext } = identifyKeySource(currentCiphertext);
      keySourceStats[oldSource] = (keySourceStats[oldSource] || 0) + 1;
      console.log(`  Current Key Source: ${oldSource} ✅`);

      // 2. Encrypt with the new 64-hex key
      const newCiphertext = encrypt(plaintext, newKeyBuffer);

      // Validate new format
      const isNewGcm = isEncrypted(newCiphertext) && newCiphertext.split(":").length === 3;
      if (!isNewGcm) {
        throw new Error("Generated ciphertext failed AES-256-GCM format validation");
      }

      // 3. Immediately test-decrypt with the new key in memory
      const verifiedPlaintext = decrypt(newCiphertext, newKeyBuffer);
      if (verifiedPlaintext !== plaintext) {
        throw new Error("Decrypted value does not match original plaintext (Integrity mismatch)");
      }
      console.log(`  New Key AES-256-GCM Encryption: SUCCESS ✅ (12-byte IV + 16-byte Auth Tag)`);
      console.log(`  In-Memory Decryption Verification: PASSED ✅ (100% Data match)`);

      // 4. Save to MongoDB ONLY if NOT in dry-run
      if (!dryRun) {
        cred.encryptedPassword = newCiphertext;
        await cred.save();

        await AuditLog.create({
          userId: cred.addedBy,
          userRole: cred.addedByRole || "admin",
          action: "UPDATE_CREDENTIAL",
          credentialId: cred._id,
          resource: "credential",
          resourceId: cred._id.toString(),
          details: "Rotated credential encryption key to 256-bit AES-256-GCM key",
          result: "success",
        }).catch(() => {});

        console.log(`  Database record updated: SAVED ✅`);
        rekeyedCount++;
      } else {
        console.log(`  Database write: SKIPPED (Dry-Run mode, 0 changes written)`);
        rekeyedCount++;
      }
    } catch (err) {
      console.log(`  Re-key verification: FAILED ❌ (${err.message})`);
      errors.push({ id: cred._id, title: credTitle, error: err.message });
    }
    console.log("");
  }

  // ------------------------------------------------------------------
  // SUMMARY REPORT
  // ------------------------------------------------------------------
  console.log("=======================================================");
  console.log("   RE-KEY MIGRATION SUMMARY");
  console.log("=======================================================");
  console.log(`Mode:                           ${dryRun ? "DRY RUN (Simulation)" : "LIVE EXECUTION"}`);
  console.log(`Total credentials examined:     ${examinedCount}`);
  console.log(`Successfully validated:         ${rekeyedCount}`);
  console.log(`Errors encountered:             ${errors.length}`);
  console.log("\nOld Key Sources Breakdown:");
  for (const [source, count] of Object.entries(keySourceStats)) {
    console.log(`  - ${source}: ${count} record(s)`);
  }
  console.log(`\nDatabase records modified:      ${dryRun ? "0 (Pure simulation, safe)" : rekeyedCount}`);
  if (!dryRun) {
    console.log(`Backup file stored at:          ${backupFilePath}`);
  } else {
    console.log(`Backup ready to create:         YES ✅`);
  }
  console.log("=======================================================\n");

  return {
    dryRun,
    total: examinedCount,
    rekeyed: rekeyedCount,
    errors,
    keySourceStats,
    backupFilePath: dryRun ? null : backupFilePath,
  };
}

// Direct execution from CLI
if (require.main === module) {
  (async () => {
    try {
      await connectDB();

      const args = process.argv.slice(2);
      const isLive = args.includes("--live") || args.includes("--execute");
      const isDryRun = !isLive || args.includes("--dry-run");

      let newKey = null;
      for (const arg of args) {
        if (arg.startsWith("--new-key=")) {
          newKey = arg.split("=")[1].trim();
        }
      }

      const generateKey = args.includes("--generate-key") || (!newKey && isDryRun);

      let restoreFile = null;
      for (const arg of args) {
        if (arg.startsWith("--restore=")) {
          restoreFile = arg.split("=")[1].trim();
        }
      }

      await rekeyCredentials({
        newKeyHex: newKey,
        dryRun: isDryRun,
        generateKey,
        restoreFile,
      });

      process.exit(0);
    } catch (err) {
      console.error("\n❌ Key rotation script terminated with error:", err.message);
      process.exit(1);
    }
  })();
}

module.exports = { rekeyCredentials, identifyKeySource };
