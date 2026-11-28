/**
 * ────────────────────────────────────────────────────────────────
 * Cryptographically Secure Password Generator Utility
 * ────────────────────────────────────────────────────────────────
 * Requirements:
 * 1. Cryptographically secure random generation using Web Crypto API
 *    (window.crypto.getRandomValues in browser) or crypto.randomInt (Node.js).
 *    Never uses insecure pseudo-random generators.
 * 2. Password length from 8 to 64 characters.
 * 3. Options for Uppercase, Lowercase, Numbers, and Special characters (!@#$%^&*).
 * 4. Option to exclude confusing characters (O, 0, I, l).
 * 5. Password strength: Weak, Medium, Strong, Very Strong.
 * 6. Validation that at least one character category is selected.
 * ────────────────────────────────────────────────────────────────
 */

export const CHARSETS = {
  uppercase: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  lowercase: "abcdefghijklmnopqrstuvwxyz",
  numbers: "0123456789",
  symbols: "!@#$%^&*",
};

export const CONFUSING_CHARS = ["O", "0", "I", "l"];

/**
 * Cryptographically secure random integer in range [0, max - 1].
 * Uses window.crypto.getRandomValues in browser environments.
 * Falls back to Node.js crypto in test/runtime environments.
 */
export function getRandomInt(max) {
  if (max <= 0) return 0;

  // Browser environment: Web Crypto API
  if (typeof window !== "undefined" && window.crypto && window.crypto.getRandomValues) {
    const array = new Uint32Array(1);
    window.crypto.getRandomValues(array);
    return array[0] % max;
  }

  // Node.js environment: crypto module
  try {
    // eslint-disable-next-line no-undef
    const cryptoModule = typeof crypto !== "undefined" ? crypto : require("crypto");
    if (cryptoModule.getRandomValues) {
      const array = new Uint32Array(1);
      cryptoModule.getRandomValues(array);
      return array[0] % max;
    }
    if (cryptoModule.randomInt) {
      return cryptoModule.randomInt(0, max);
    }
    const buf = cryptoModule.randomBytes(4);
    return buf.readUInt32BE(0) % max;
  } catch {
    throw new Error("No cryptographically secure random number generator available.");
  }
}

/**
 * Generates a cryptographically secure password based on configuration.
 */
export function generatePassword(options = {}) {
  const {
    length = 16,
    uppercase = true,
    lowercase = true,
    numbers = true,
    symbols = true,
    excludeConfusing = false,
  } = options;

  // Validate that at least one category is selected
  if (!uppercase && !lowercase && !numbers && !symbols) {
    throw new Error("At least one character category must be selected.");
  }

  // Clamp length between 8 and 64
  const targetLength = Math.max(8, Math.min(64, Number(length) || 16));

  const confusingSet = new Set(CONFUSING_CHARS);
  const filterPool = (str) => {
    if (!excludeConfusing) return str;
    return str.split("").filter((c) => !confusingSet.has(c)).join("");
  };

  const pools = [];
  if (uppercase) {
    const pool = filterPool(CHARSETS.uppercase);
    if (pool.length > 0) pools.push(pool);
  }
  if (lowercase) {
    const pool = filterPool(CHARSETS.lowercase);
    if (pool.length > 0) pools.push(pool);
  }
  if (numbers) {
    const pool = filterPool(CHARSETS.numbers);
    if (pool.length > 0) pools.push(pool);
  }
  if (symbols) {
    const pool = filterPool(CHARSETS.symbols);
    if (pool.length > 0) pools.push(pool);
  }

  if (pools.length === 0) {
    throw new Error("No available characters matching the selected options.");
  }

  const allChars = pools.join("");
  const passwordChars = [];

  // Guarantee at least one character from each selected category
  for (let i = 0; i < pools.length; i++) {
    const pool = pools[i];
    const randIdx = getRandomInt(pool.length);
    passwordChars.push(pool[randIdx]);
  }

  // Fill the remainder up to targetLength from the combined character pool
  for (let i = pools.length; i < targetLength; i++) {
    const randIdx = getRandomInt(allChars.length);
    passwordChars.push(allChars[randIdx]);
  }

  // Cryptographically secure Fisher-Yates shuffle
  for (let i = passwordChars.length - 1; i > 0; i--) {
    const j = getRandomInt(i + 1);
    const temp = passwordChars[i];
    passwordChars[i] = passwordChars[j];
    passwordChars[j] = temp;
  }

  return passwordChars.join("");
}

/**
 * Calculates password strength on a 4-level scale:
 * Weak, Medium, Strong, Very Strong.
 */
export function calculatePasswordStrength(password) {
  if (!password || password.length === 0) {
    return {
      score: 0,
      label: "",
      color: "gray",
      bars: 0,
      description: "Enter or generate a password to measure its security strength.",
    };
  }

  const length = password.length;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSymbol = /[!@#$%^&*()_+\-=\[\]{}|;:,.<>?]/.test(password);

  const diversity = [hasUpper, hasLower, hasNumber, hasSymbol].filter(Boolean).length;

  let score = 1; // 1: Weak, 2: Medium, 3: Strong, 4: Very Strong

  if (length < 10) {
    // Under 10 characters is always Weak
    score = 1;
  } else if (length >= 10 && length < 14) {
    if (diversity >= 3) {
      score = 2; // Medium
    } else {
      score = 1; // Weak
    }
  } else if (length >= 14 && length < 18) {
    if (diversity >= 4) {
      score = 3; // Strong
    } else if (diversity >= 2) {
      score = 2; // Medium
    } else {
      score = 1; // Weak
    }
  } else {
    // 18+ characters
    if (diversity >= 3) {
      score = 4; // Very Strong
    } else if (diversity >= 2) {
      score = 3; // Strong
    } else {
      score = 2; // Medium
    }
  }

  const STRENGTH_LEVELS = {
    1: {
      score: 1,
      label: "Weak",
      color: "red",
      textClass: "text-red-500",
      bgClass: "bg-red-500",
      borderClass: "border-red-500/30",
      bars: 1,
      description: "Short length or low character diversity. Vulnerable to automated attacks.",
    },
    2: {
      score: 2,
      label: "Medium",
      color: "amber",
      textClass: "text-amber-500",
      bgClass: "bg-amber-500",
      borderClass: "border-amber-500/30",
      bars: 2,
      description: "Fair complexity, but adding more length or symbols is recommended.",
    },
    3: {
      score: 3,
      label: "Strong",
      color: "blue",
      textClass: "text-blue-500",
      bgClass: "bg-blue-500",
      borderClass: "border-blue-500/30",
      bars: 3,
      description: "Strong password meeting standard organizational security guidelines.",
    },
    4: {
      score: 4,
      label: "Very Strong",
      color: "emerald",
      textClass: "text-emerald-500",
      bgClass: "bg-emerald-500",
      borderClass: "border-emerald-500/30",
      bars: 4,
      description: "Enterprise-grade entropy. Highly resistant to brute-force and dictionary attacks.",
    },
  };

  return STRENGTH_LEVELS[score];
}
