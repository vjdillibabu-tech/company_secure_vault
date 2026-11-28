const crypto = require("crypto");

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // Recommended IV length for GCM (96 bits)
const AUTH_TAG_LENGTH = 16; // 128-bit authentication tag

/**
 * Derive or retrieve a consistent 32-byte key from environment variables.
 * Supports:
 * 1. 64-character hex string in ENCRYPTION_KEY (direct 256-bit key)
 * 2. 32-byte Buffer in customKey parameter
 * 3. Passphrase derived via scryptSync with a dedicated salt
 * 4. Fallback to JWT_SECRET for backward compatibility
 */
function getKey(customKey = null) {
  if (customKey) {
    if (Buffer.isBuffer(customKey) && customKey.length === 32) {
      return customKey;
    }
    if (typeof customKey === "string" && /^[0-9a-fA-F]{64}$/.test(customKey)) {
      return Buffer.from(customKey, "hex");
    }
    return crypto.scryptSync(String(customKey), "vault-salt", 32);
  }

  const envKey = process.env.ENCRYPTION_KEY;
  if (envKey && typeof envKey === "string") {
    const trimmed = envKey.trim();
    if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
      return Buffer.from(trimmed, "hex");
    }
    return crypto.scryptSync(trimmed, "vault-salt", 32);
  }

  const secret = process.env.JWT_SECRET || "fallback-secret-key";
  return crypto.scryptSync(secret, "vault-salt", 32);
}

/**
 * Get fallback key (derived from JWT_SECRET) for zero-downtime key rotation
 */
function getFallbackKey() {
  const secret = process.env.JWT_SECRET || "fallback-secret-key";
  return crypto.scryptSync(secret, "vault-salt", 32);
}

/**
 * Check if a string is a valid encrypted ciphertext (GCM or legacy CBC format).
 * GCM format: ivHex(24):authTagHex(32):ciphertextHex
 * CBC format: ivHex(32):ciphertextHex
 */
function isEncrypted(value) {
  if (typeof value !== "string" || !value) return false;
  const parts = value.split(":");

  if (parts.length === 3) {
    const [ivHex, authTagHex, encryptedHex] = parts;
    return (
      /^[0-9a-fA-F]{24}$/.test(ivHex) &&
      /^[0-9a-fA-F]{32}$/.test(authTagHex) &&
      /^[0-9a-fA-F]+$/.test(encryptedHex) &&
      encryptedHex.length % 2 === 0
    );
  }

  if (parts.length === 2) {
    const [ivHex, encryptedHex] = parts;
    return (
      /^[0-9a-fA-F]{32}$/.test(ivHex) &&
      /^[0-9a-fA-F]+$/.test(encryptedHex) &&
      encryptedHex.length % 2 === 0
    );
  }

  return false;
}

/**
 * Encrypt a plaintext string using AES-256-GCM (authenticated encryption).
 * Generates a fresh cryptographically random 12-byte IV for every encryption.
 * Returns a colon-delimited string: iv:authTag:encryptedData (all hex-encoded).
 */
function encrypt(plaintext, customKey = null) {
  if (typeof plaintext !== "string") {
    throw new Error("Plaintext must be a string");
  }

  const key = getKey(customKey);
  const iv = crypto.randomBytes(IV_LENGTH);

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });

  let encrypted = cipher.update(plaintext, "utf8", "hex");
  encrypted += cipher.final("hex");

  const authTag = cipher.getAuthTag();

  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted}`;
}

/**
 * Decrypt an AES-256-GCM encrypted string.
 * Validates the authentication tag to guarantee ciphertext integrity and authenticity.
 * If data or tag has been tampered with, an error is thrown.
 *
 * Backward compatibility & Migration safety:
 * - If string has colons (attempted ciphertext format) but is malformed/tampered, throws an error.
 * - If string is a single unencrypted token (legacy plaintext before migration), preserves it safely.
 * - Supports legacy CBC format (iv:data).
 * - Uses fallback key derivation if primary key fails on legacy records.
 */
function decrypt(ciphertext, customKey = null) {
  if (typeof ciphertext !== "string" || !ciphertext) {
    throw new Error("Ciphertext must be a non-empty string");
  }

  const parts = ciphertext.split(":");

  if (parts.length === 3) {
    // Standard AES-256-GCM format: iv:authTag:encryptedData
    const [ivHex, authTagHex, encryptedHex] = parts;

    if (
      !/^[0-9a-fA-F]{24}$/.test(ivHex) ||
      !/^[0-9a-fA-F]{32}$/.test(authTagHex) ||
      !/^[0-9a-fA-F]*$/.test(encryptedHex) ||
      encryptedHex.length % 2 !== 0
    ) {
      throw new Error("Malformed AES-256-GCM ciphertext format");
    }

    const iv = Buffer.from(ivHex, "hex");
    const authTag = Buffer.from(authTagHex, "hex");
    const key = getKey(customKey);

    try {
      const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
        authTagLength: AUTH_TAG_LENGTH,
      });
      decipher.setAuthTag(authTag);

      let decrypted = decipher.update(encryptedHex, "hex", "utf8");
      decrypted += decipher.final("utf8");

      return decrypted;
    } catch (primaryError) {
      // If customKey was provided, don't fallback — rethrow error directly
      if (customKey) {
        throw primaryError;
      }

      // If ENCRYPTION_KEY was set but failed, try legacy key derived from JWT_SECRET
      if (process.env.ENCRYPTION_KEY) {
        try {
          const fallbackKey = getFallbackKey();
          const fallbackDecipher = crypto.createDecipheriv(ALGORITHM, fallbackKey, iv, {
            authTagLength: AUTH_TAG_LENGTH,
          });
          fallbackDecipher.setAuthTag(authTag);

          let decrypted = fallbackDecipher.update(encryptedHex, "hex", "utf8");
          decrypted += fallbackDecipher.final("utf8");

          return decrypted;
        } catch {
          throw primaryError;
        }
      }

      throw primaryError;
    }
  } else if (parts.length === 2) {
    // Legacy CBC format: iv:encryptedData (backward compatibility)
    const [ivHex, encryptedHex] = parts;

    if (
      !/^[0-9a-fA-F]{32}$/.test(ivHex) ||
      !/^[0-9a-fA-F]*$/.test(encryptedHex) ||
      encryptedHex.length % 2 !== 0
    ) {
      throw new Error("Malformed legacy CBC ciphertext format");
    }

    const iv = Buffer.from(ivHex, "hex");
    const key = getKey(customKey);

    const decipher = crypto.createDecipheriv("aes-256-cbc", key, iv);

    let decrypted = decipher.update(encryptedHex, "hex", "utf8");
    decrypted += decipher.final("utf8");

    return decrypted;
  }

  // If ciphertext is a single string (no colons) and not encrypted:
  // It is a legacy plaintext password before migration — return it to prevent data loss.
  return ciphertext;
}

module.exports = {
  encrypt,
  decrypt,
  isEncrypted,
  getKey,
  ALGORITHM,
  IV_LENGTH,
  AUTH_TAG_LENGTH,
};
