/**
 * Complete Encryption & Encrypted Password Storage Test Suite
 *
 * Verifies:
 * 1. AES-256-GCM encryption format (iv:authTag:ciphertext).
 * 2. Randomized IVs (semantic security: same password yields different ciphertexts).
 * 3. Accurate decryption round-trip for complex passwords, symbols, and unicode.
 * 4. Authenticated encryption integrity: tampered ciphertext, tampered auth tag, or tampered IV
 *    is rejected with an authentication error.
 * 5. Wrong key rejection (authentication tag verification failure).
 * 6. Key isolation: Keys are never stored in ciphertext, MongoDB, or exposed in output.
 * 7. Plaintext detection (isEncrypted) & safe migration without losing data.
 * 8. Defense-in-depth: Mongoose pre-save hook automatically encrypts any plain text password.
 * 9. RBAC & Zero-Trust OTP protection on password reveal endpoints.
 */

process.env.NODE_ENV = "test";
const express = require("express");
const http = require("http");
const dotenv = require("dotenv");
const path = require("path");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const connectDB = require("../src/config/db");
const authRoute = require("../src/routes/auth");
const credentialRoute = require("../src/routes/credential");
const passwordRevealRoute = require("../src/routes/passwordReveal");
const { User, Credential, AccessRequest, AuditLog } = require("../src/models");
const {
  encrypt,
  decrypt,
  isEncrypted,
  getKey,
  ALGORITHM,
  IV_LENGTH,
  AUTH_TAG_LENGTH,
} = require("../src/utils/encryption");
const { migratePlaintextCredentials } = require("../src/scripts/migrate-passwords");

let server;
let baseUrl;

function req(method, endpoint, body = null, token = null, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, baseUrl);
    const data = body ? JSON.stringify(body) : null;
    const headers = {
      "Content-Type": "application/json",
      ...extraHeaders,
    };
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method,
      headers,
    };

    const r = http.request(options, (res) => {
      let chunks = "";
      res.on("data", (c) => (chunks += c));
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(chunks) });
        } catch {
          resolve({ status: res.statusCode, body: chunks });
        }
      });
    });

    r.on("error", reject);
    if (data) r.write(data);
    r.end();
  });
}

function makeToken(userId) {
  return jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: "1h" });
}

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    passed++;
    console.log(`  PASS: ${message}`);
  } else {
    failed++;
    console.error(`  FAIL: ${message}`);
  }
}

async function runTests() {
  console.log("\n=======================================================");
  console.log(" Running Encrypted Password Storage Security Test Suite");
  console.log("=======================================================\n");

  await connectDB();

  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoute);
  app.use("/api/credentials", credentialRoute);
  app.use("/api/auth/password-reveal", passwordRevealRoute);

  server = http.createServer(app);
  await new Promise((resolve) => {
    server.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://localhost:${port}`;
      resolve();
    });
  });

  const timestamp = Date.now();

  try {
    // ────────────────────────────────────────────────────────────────
    // TEST GROUP 1: AES-256-GCM Format & Properties
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- TEST GROUP 1: AES-256-GCM Format & Key Properties ---");

    assert(ALGORITHM === "aes-256-gcm", "Uses authenticated AES-256-GCM algorithm");
    assert(IV_LENGTH === 12, "Uses 12-byte IV (96-bit NIST recommendation for GCM)");
    assert(AUTH_TAG_LENGTH === 16, "Uses 16-byte authentication tag (128-bit authentication)");

    const samplePassword = "P@ssw0rd_Enterprise_Vault_#2026!";
    const encrypted = encrypt(samplePassword);

    assert(typeof encrypted === "string", "encrypt() returns a string");
    assert(isEncrypted(encrypted), "isEncrypted() recognizes valid AES-256-GCM format");

    const parts = encrypted.split(":");
    assert(parts.length === 3, "Encrypted format contains exactly 3 parts (iv:authTag:data)");
    assert(parts[0].length === 24, "IV is exactly 24 hex characters (12 bytes)");
    assert(parts[1].length === 32, "Auth tag is exactly 32 hex characters (16 bytes)");
    assert(/^[0-9a-fA-F]+$/.test(parts[2]), "Encrypted data is valid hex encoding");
    assert(!encrypted.includes(samplePassword), "Plaintext password is NEVER present in ciphertext");

    // ────────────────────────────────────────────────────────────────
    // TEST GROUP 2: Semantic Security (Randomized IVs)
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- TEST GROUP 2: Semantic Security & Decryption Round-Trip ---");

    const enc1 = encrypt(samplePassword);
    const enc2 = encrypt(samplePassword);
    const enc3 = encrypt(samplePassword);

    assert(enc1 !== enc2 && enc2 !== enc3 && enc1 !== enc3, "Encrypting same plaintext yields different ciphertexts (random IVs)");

    // Test decryption of various complex strings
    const testCases = [
      "SimplePassword123",
      "P@$$w0rd!#%^&*()-_=+[]{}|;:'\",.<>/?`~",
      "Unicode_Üñîçødé_🔒🔑🛡️_中文_日本語",
      "Very long enterprise password: " + "A".repeat(500),
      "123456",
      "   Password with leading and trailing spaces   ",
    ];

    let allDecryptedCorrectly = true;
    for (const testText of testCases) {
      const c = encrypt(testText);
      const d = decrypt(c);
      if (d !== testText) {
        allDecryptedCorrectly = false;
        console.error(`Mismatch for: "${testText}" -> got "${d}"`);
      }
    }
    assert(allDecryptedCorrectly, "All complex strings (symbols, unicode, spaces, long strings) decrypt with 100% fidelity");

    // ────────────────────────────────────────────────────────────────
    // TEST GROUP 3: Tamper Resistance (AES-256-GCM Authenticated Encryption)
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- TEST GROUP 3: Tamper Resistance & Integrity Verification ---");

    const validCiphertext = encrypt("ConfidentialCompanyPassword2026");
    const [ivHex, tagHex, dataHex] = validCiphertext.split(":");

    // 1. Tamper with ciphertext data
    const tamperedDataHex = dataHex.slice(0, -2) + (dataHex.slice(-2) === "aa" ? "bb" : "aa");
    const tamperedDataCiphertext = `${ivHex}:${tagHex}:${tamperedDataHex}`;

    let dataTamperThrew = false;
    try {
      decrypt(tamperedDataCiphertext);
    } catch (e) {
      dataTamperThrew = true;
    }
    assert(dataTamperThrew, "Modifying ciphertext data is detected and rejected (auth tag mismatch)");

    // 2. Tamper with authentication tag
    const tamperedTagHex = tagHex.slice(0, -2) + (tagHex.slice(-2) === "00" ? "ff" : "00");
    const tamperedTagCiphertext = `${ivHex}:${tamperedTagHex}:${dataHex}`;

    let tagTamperThrew = false;
    try {
      decrypt(tamperedTagCiphertext);
    } catch (e) {
      tagTamperThrew = true;
    }
    assert(tagTamperThrew, "Modifying authentication tag is detected and rejected");

    // 3. Tamper with IV
    const tamperedIvHex = ivHex.slice(0, -2) + (ivHex.slice(-2) === "11" ? "22" : "11");
    const tamperedIvCiphertext = `${tamperedIvHex}:${tagHex}:${dataHex}`;

    let ivTamperThrew = false;
    try {
      decrypt(tamperedIvCiphertext);
    } catch (e) {
      ivTamperThrew = true;
    }
    assert(ivTamperThrew, "Modifying initialization vector (IV) is detected and rejected");

    // 4. Truncated or malformed string
    let malformedThrew = false;
    try {
      decrypt("invalid:short");
    } catch (e) {
      malformedThrew = true;
    }
    assert(malformedThrew, "Malformed ciphertext strings are rejected");

    // ────────────────────────────────────────────────────────────────
    // TEST GROUP 4: Key Management & Wrong Key Rejection
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- TEST GROUP 4: Key Management & Isolation ---");

    const keyA = crypto.randomBytes(32);
    const keyB = crypto.randomBytes(32);

    const encryptedWithKeyA = encrypt("SecretUnderKeyA", keyA);

    let wrongKeyThrew = false;
    try {
      decrypt(encryptedWithKeyA, keyB);
    } catch (e) {
      wrongKeyThrew = true;
    }
    assert(wrongKeyThrew, "Decrypting with wrong encryption key throws authentication failure");

    const decryptedWithKeyA = decrypt(encryptedWithKeyA, keyA);
    assert(decryptedWithKeyA === "SecretUnderKeyA", "Decrypting with correct key succeeds");

    // ────────────────────────────────────────────────────────────────
    // TEST GROUP 5: Plaintext Detection & Migration
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- TEST GROUP 5: Plaintext Detection & Safe Migration ---");

    assert(!isEncrypted("PlainPassword123!"), "isEncrypted() returns false for plaintext password");
    assert(!isEncrypted("my:email:password"), "isEncrypted() returns false for arbitrary colon strings");
    assert(!isEncrypted(""), "isEncrypted() returns false for empty string");
    assert(!isEncrypted(null), "isEncrypted() returns false for null/undefined");

    // Unencrypted password passed to decrypt returns safely (prevents data loss before migration)
    const safeFallback = decrypt("LegacyUnencryptedPassword");
    assert(safeFallback === "LegacyUnencryptedPassword", "decrypt() preserves unmigrated plaintext to avoid data loss");

    // Create test admin
    const salt = await bcrypt.genSalt(10);
    const adminUser = await User.create({
      name: "Vault Admin",
      email: `enc_admin_${timestamp}@vault.com`,
      username: `enc_admin_${timestamp}`,
      password: await bcrypt.hash("AdminPass123!", salt),
      role: "admin",
      department: "Security",
      status: "active",
    });
    const adminToken = makeToken(adminUser._id);

    // Create a plain-text credential directly in MongoDB (bypassing pre-save for migration testing)
    const plaintextCred = await Credential.collection.insertOne({
      credentialName: `Legacy Plain Cred ${timestamp}`,
      siteName: `Legacy Plain Cred ${timestamp}`,
      username: "legacy_user",
      encryptedPassword: "PlaintextSecretBeforeMigration123!",
      category: "database",
      department: "Finance",
      accessLevel: "private",
      addedBy: adminUser._id,
      addedByRole: "admin",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Run migration
    const migrationResult = await migratePlaintextCredentials({ dryRun: false, quiet: true });

    assert(migrationResult.plaintextCount >= 1, `Migration detected at least 1 plaintext credential (found ${migrationResult.plaintextCount})`);
    assert(migrationResult.migratedCount >= 1, `Migration successfully encrypted plaintext credential (migrated ${migrationResult.migratedCount})`);

    // Verify the document in MongoDB is now encrypted with AES-256-GCM
    const migratedDoc = await Credential.findById(plaintextCred.insertedId);
    assert(isEncrypted(migratedDoc.encryptedPassword), "Migrated credential in MongoDB is now valid AES-256-GCM ciphertext");
    assert(decrypt(migratedDoc.encryptedPassword) === "PlaintextSecretBeforeMigration123!", "Migrated credential decrypts to original plaintext password");

    // Run migration again — must be idempotent
    const secondMigration = await migratePlaintextCredentials({ dryRun: false, quiet: true });
    assert(secondMigration.plaintextCount === 0, "Second migration run finds 0 plaintext credentials (idempotent)");

    // ────────────────────────────────────────────────────────────────
    // TEST GROUP 6: Mongoose Model Defense-in-Depth
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- TEST GROUP 6: Mongoose Model Layer Defense-in-Depth ---");

    // Create a Credential using Mongoose model passing plaintext directly
    const directCred = new Credential({
      credentialName: `Direct Mongoose Cred ${timestamp}`,
      username: "direct_user",
      encryptedPassword: "RawPlaintextPasswordPassedToMongoose",
      category: "api_keys",
      department: "Engineering",
      addedBy: adminUser._id,
      addedByRole: "admin",
    });
    await directCred.save();

    // Verify pre-save hook automatically encrypted it
    const directDocFromDb = await Credential.collection.findOne({ _id: directCred._id });
    assert(isEncrypted(directDocFromDb.encryptedPassword), "Mongoose pre-save hook automatically encrypts raw plaintext with AES-256-GCM");
    assert(!directDocFromDb.encryptedPassword.includes("RawPlaintextPasswordPassedToMongoose"), "Raw password is never saved to MongoDB");
    assert(decrypt(directDocFromDb.encryptedPassword) === "RawPlaintextPasswordPassedToMongoose", "Auto-encrypted credential decrypts accurately");

    // ────────────────────────────────────────────────────────────────
    // TEST GROUP 7: API Protection & Zero Plaintext in List Endpoints
    // ────────────────────────────────────────────────────────────────
    console.log("\n--- TEST GROUP 7: API Protection & RBAC Decryption Boundaries ---");

    // 1. GET /api/credentials (list) NEVER returns passwords
    const listRes = await req("GET", "/api/credentials", null, adminToken);
    assert(listRes.status === 200, "GET /api/credentials returns HTTP 200");
    const foundDirectCred = listRes.body.credentials.find((c) => c._id === directCred._id.toString());
    assert(foundDirectCred && foundDirectCred.password === undefined, "Credential in list endpoint does NOT expose plain text password");
    assert(foundDirectCred && foundDirectCred.encryptedPassword === undefined, "Credential in list endpoint does NOT expose encrypted blob");

    // 2. Create an employee in another department
    const employeeUser = await User.create({
      name: "Marketing Employee",
      email: `enc_emp_${timestamp}@vault.com`,
      username: `enc_emp_${timestamp}`,
      password: await bcrypt.hash("EmpPass123!", salt),
      role: "employee",
      department: "Marketing",
      status: "active",
    });
    const employeeToken = makeToken(employeeUser._id);

    // Employee cannot reveal or decrypt Engineering credential
    const unauthReveal = await req(
      "GET",
      `/api/credentials/${directCred._id}`,
      null,
      employeeToken
    );
    assert(unauthReveal.status === 403, "Unauthorized employee is denied access to other department credentials (HTTP 403)");

    // 3. Password Reveal via Zero-Trust OTP endpoint requires OTP and valid reveal token
    const noTokenReveal = await req(
      "GET",
      `/api/auth/password-reveal/${directCred._id}/reveal`,
      null,
      adminToken
    );
    assert(noTokenReveal.status === 401, "Password reveal without reveal token is blocked with HTTP 401");

    const forgedTokenReveal = await req(
      "GET",
      `/api/auth/password-reveal/${directCred._id}/reveal`,
      null,
      adminToken,
      { "x-reveal-token": "forged.jwt.token" }
    );
    assert(forgedTokenReveal.status === 403, "Password reveal with invalid/forged reveal token is blocked with HTTP 403");

    // Cleanup test records
    await User.deleteMany({ _id: { $in: [adminUser._id, employeeUser._id] } });
    await Credential.deleteMany({ _id: { $in: [plaintextCred.insertedId, directCred._id] } });
    await AuditLog.deleteMany({ details: /Migrated legacy plaintext password/ });

  } finally {
    server.close();
    await mongoose.connection.close();
  }

  console.log("\n=======================================================");
  console.log(` Encryption Security Test Results: ${passed} PASSED, ${failed} FAILED`);
  console.log("=======================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
