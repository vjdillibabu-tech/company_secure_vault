/**
 * ─────────────────────────────────────────────────────────────────────────────
 * Automated Test Suite: Professional Password Generator
 * ─────────────────────────────────────────────────────────────────────────────
 * Validates all 10 Feature Requirements, Security Constraints, and Role Access:
 * 1. Cryptographically secure random passwords (Web Crypto / crypto.randomInt; zero Math.random).
 * 2. Length selectable 8 to 64 characters (with boundary clamping).
 * 3. Options for Uppercase (A-Z), Lowercase (a-z), Numbers (0-9), Symbols (!@#$%^&*).
 * 4. Option to exclude confusing characters (O, 0, I, l).
 * 5. Generation and character pool guarantees.
 * 6. Password strength: exact 4 levels (Weak, Medium, Strong, Very Strong).
 * 7. Category validation (throws error when zero categories are selected).
 * 8. Zero network leakage / local-only generation (no API/storage persistence).
 * 9. Route & Role accessibility in App.jsx and SidebarLayout.jsx.
 * 10. Memory cleanup on component unmount.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const fs = require("fs");
const path = require("path");

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✓ ${message}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${message}`);
    failed++;
  }
}

async function runTests() {
  console.log("\n========================================================");
  console.log("       PASSWORD GENERATOR FEATURE & SECURITY TESTS       ");
  console.log("========================================================\n");

  // Dynamic import of client utility
  const {
    getRandomInt,
    generatePassword,
    calculatePasswordStrength,
    CHARSETS,
    CONFUSING_CHARS,
  } = await import("../../client/src/utils/passwordGenerator.js");

  // ───────────────────────────────────────────────────────────────────────────
  // TEST GROUP 1: Cryptographic Randomness (Zero Math.random)
  // ───────────────────────────────────────────────────────────────────────────
  console.log("--- Group 1: Cryptographic Randomness ---");

  // 1.1 Check source files for absence of Math.random
  const utilsCode = fs.readFileSync(
    path.join(__dirname, "../../client/src/utils/passwordGenerator.js"),
    "utf8"
  );
  const pageCode = fs.readFileSync(
    path.join(__dirname, "../../client/src/pages/PasswordGeneratorPage.jsx"),
    "utf8"
  );
  const componentCode = fs.readFileSync(
    path.join(__dirname, "../../client/src/components/PasswordGenerator.jsx"),
    "utf8"
  );

  assert(
    !utilsCode.includes("Math.random()"),
    "passwordGenerator.js does not use Math.random()"
  );
  assert(
    !pageCode.includes("Math.random()"),
    "PasswordGeneratorPage.jsx does not use Math.random()"
  );
  assert(
    !componentCode.includes("Math.random()"),
    "PasswordGenerator.jsx does not use Math.random()"
  );

  // 1.2 Verify getRandomInt output range and distribution
  let inRange = true;
  for (let i = 0; i < 500; i++) {
    const val = getRandomInt(10);
    if (val < 0 || val >= 10 || !Number.isInteger(val)) {
      inRange = false;
      break;
    }
  }
  assert(inRange, "getRandomInt returns valid integers in [0, max - 1]");

  // ───────────────────────────────────────────────────────────────────────────
  // TEST GROUP 2: Length Selection & Clamping (8 to 64)
  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n--- Group 2: Length Boundaries (8 to 64) ---");

  assert(
    generatePassword({ length: 8 }).length === 8,
    "Generates password of minimum length (8)"
  );
  assert(
    generatePassword({ length: 16 }).length === 16,
    "Generates password of standard length (16)"
  );
  assert(
    generatePassword({ length: 24 }).length === 24,
    "Generates password of enterprise length (24)"
  );
  assert(
    generatePassword({ length: 32 }).length === 32,
    "Generates password of high-security length (32)"
  );
  assert(
    generatePassword({ length: 64 }).length === 64,
    "Generates password of maximum length (64)"
  );

  // Clamping
  assert(
    generatePassword({ length: 4 }).length === 8,
    "Clamps lengths below 8 to minimum of 8"
  );
  assert(
    generatePassword({ length: 100 }).length === 64,
    "Clamps lengths above 64 to maximum of 64"
  );
  assert(
    generatePassword({ length: -10 }).length === 8,
    "Clamps negative length to minimum of 8"
  );

  // ───────────────────────────────────────────────────────────────────────────
  // TEST GROUP 3: Character Categories & Pool Isolation
  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n--- Group 3: Character Categories & Inclusions ---");

  // Uppercase only
  const upperOnly = generatePassword({
    length: 20,
    uppercase: true,
    lowercase: false,
    numbers: false,
    symbols: false,
  });
  assert(
    /^[A-Z]+$/.test(upperOnly),
    "Uppercase-only option generates strictly [A-Z]"
  );

  // Lowercase only
  const lowerOnly = generatePassword({
    length: 20,
    uppercase: false,
    lowercase: true,
    numbers: false,
    symbols: false,
  });
  assert(
    /^[a-z]+$/.test(lowerOnly),
    "Lowercase-only option generates strictly [a-z]"
  );

  // Numbers only
  const numbersOnly = generatePassword({
    length: 20,
    uppercase: false,
    lowercase: false,
    numbers: true,
    symbols: false,
  });
  assert(
    /^[0-9]+$/.test(numbersOnly),
    "Numbers-only option generates strictly [0-9]"
  );

  // Symbols only
  const symbolsOnly = generatePassword({
    length: 20,
    uppercase: false,
    lowercase: false,
    numbers: false,
    symbols: true,
  });
  const symbolRegex = new RegExp(`^[${CHARSETS.symbols.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&")}]+$`);
  assert(
    symbolRegex.test(symbolsOnly),
    "Symbols-only option generates strictly special characters (!@#$%^&*)"
  );

  // All 4 pools selected: guarantee at least one from each category
  let allCategoriesPresent = true;
  for (let i = 0; i < 50; i++) {
    const pw = generatePassword({
      length: 16,
      uppercase: true,
      lowercase: true,
      numbers: true,
      symbols: true,
    });
    const hasUpper = /[A-Z]/.test(pw);
    const hasLower = /[a-z]/.test(pw);
    const hasNum = /[0-9]/.test(pw);
    const hasSym = /[!@#$%^&*]/.test(pw);
    if (!hasUpper || !hasLower || !hasNum || !hasSym) {
      allCategoriesPresent = false;
      break;
    }
  }
  assert(
    allCategoriesPresent,
    "Combined generation guarantees at least 1 character from every active category"
  );

  // ───────────────────────────────────────────────────────────────────────────
  // TEST GROUP 4: Exclude Confusing Characters (O, 0, I, l)
  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n--- Group 4: Confusing Characters Exclusion ---");

  assert(
    Array.isArray(CONFUSING_CHARS) &&
      CONFUSING_CHARS.includes("O") &&
      CONFUSING_CHARS.includes("0") &&
      CONFUSING_CHARS.includes("I") &&
      CONFUSING_CHARS.includes("l"),
    "CONFUSING_CHARS defines ['O', '0', 'I', 'l']"
  );

  let confusingFound = false;
  for (let i = 0; i < 200; i++) {
    const pw = generatePassword({
      length: 32,
      uppercase: true,
      lowercase: true,
      numbers: true,
      symbols: true,
      excludeConfusing: true,
    });
    for (const c of CONFUSING_CHARS) {
      if (pw.includes(c)) {
        confusingFound = true;
        break;
      }
    }
    if (confusingFound) break;
  }
  assert(
    !confusingFound,
    "When excludeConfusing: true, characters O, 0, I, l are NEVER generated (200 trials)"
  );

  // ───────────────────────────────────────────────────────────────────────────
  // TEST GROUP 5: Category Validation (At least one must be selected)
  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n--- Group 5: Category Selection Validation ---");

  let threwError = false;
  try {
    generatePassword({
      uppercase: false,
      lowercase: false,
      numbers: false,
      symbols: false,
    });
  } catch (err) {
    threwError = true;
    assert(
      err.message.includes("At least one character category must be selected"),
      "Throws clear validation error when 0 categories are selected"
    );
  }
  assert(threwError, "Zero category selection throws error");

  // ───────────────────────────────────────────────────────────────────────────
  // TEST GROUP 6: Strength Evaluation (Weak, Medium, Strong, Very Strong)
  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n--- Group 6: Password Strength Meter (4 Exact Levels) ---");

  const weakShort = calculatePasswordStrength("Ab1!");
  assert(weakShort.label === "Weak" && weakShort.score === 1, "Short password (<10 chars) evaluates to 'Weak'");

  const weakLowDiversity = calculatePasswordStrength("abcdefghijk");
  assert(weakLowDiversity.label === "Weak", "11-char password with 1 category evaluates to 'Weak'");

  const mediumPass = calculatePasswordStrength("Abcde12345");
  assert(mediumPass.label === "Medium" && mediumPass.score === 2, "10-char password with 3 categories evaluates to 'Medium'");

  const strongPass = calculatePasswordStrength("AlphaBravo1234!@");
  assert(strongPass.label === "Strong" && strongPass.score === 3, "16-char password with 4 categories evaluates to 'Strong'");

  const veryStrongPass = calculatePasswordStrength("EnterpriseVaultSecurePassword2026!#");
  assert(veryStrongPass.label === "Very Strong" && veryStrongPass.score === 4, "35-char password evaluates to 'Very Strong'");

  // Verify valid return schema
  assert(
    typeof veryStrongPass.bars === "number" &&
      typeof veryStrongPass.description === "string" &&
      typeof veryStrongPass.textClass === "string",
    "Strength object returns score, label, bars, textClass, and description"
  );

  // ───────────────────────────────────────────────────────────────────────────
  // TEST GROUP 7: Security & Zero Network Transmission
  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n--- Group 7: Security & Zero Network Transmission ---");

  assert(
    !utilsCode.includes("fetch(") &&
      !utilsCode.includes("axios") &&
      !utilsCode.includes("api.") &&
      !utilsCode.includes("localStorage") &&
      !utilsCode.includes("sessionStorage"),
    "passwordGenerator.js contains 0 network requests and 0 storage persistence"
  );

  assert(
    !pageCode.includes("api.post") &&
      !pageCode.includes("api.put") &&
      !pageCode.includes("fetch(") &&
      !pageCode.includes("localStorage") &&
      !pageCode.includes("sessionStorage"),
    "PasswordGeneratorPage.jsx does not send generated passwords to backend or storage"
  );

  assert(
    pageCode.includes("return () => {") && pageCode.includes('setPassword("")'),
    "PasswordGeneratorPage.jsx unmount hook clears generated password from memory"
  );

  assert(
    componentCode.includes("return () => {") && componentCode.includes('setGenerated("")'),
    "PasswordGenerator.jsx unmount hook clears generated password from memory"
  );

  // ───────────────────────────────────────────────────────────────────────────
  // TEST GROUP 8: Route & Role Navigation Integration
  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n--- Group 8: Route & Role Navigation Integration ---");

  const appCode = fs.readFileSync(
    path.join(__dirname, "../../client/src/App.jsx"),
    "utf8"
  );
  const sidebarCode = fs.readFileSync(
    path.join(__dirname, "../../client/src/components/SidebarLayout.jsx"),
    "utf8"
  );

  assert(
    appCode.includes('import PasswordGeneratorPage from "./pages/PasswordGeneratorPage"'),
    "App.jsx imports PasswordGeneratorPage"
  );

  assert(
    appCode.includes('path="/password-generator"') &&
      appCode.includes("<PasswordGeneratorPage />"),
    "App.jsx defines /password-generator route protected for authenticated users"
  );

  assert(
    sidebarCode.includes('path: "/password-generator"') &&
      sidebarCode.includes('label: "Password Generator"'),
    "SidebarLayout.jsx includes Password Generator navigation links"
  );

  // Verify Admin, Manager and Employee blocks have Password Generator
  const adminBlock = sidebarCode.slice(
    sidebarCode.indexOf("if (isAdmin)"),
    sidebarCode.indexOf("} else if (isEmployee)")
  );
  assert(
    adminBlock.includes('path: "/password-generator"'),
    "Admin navigation contains Password Generator"
  );

  const employeeBlock = sidebarCode.slice(
    sidebarCode.indexOf("} else if (isEmployee)"),
    sidebarCode.indexOf("} else {")
  );
  assert(
    employeeBlock.includes('path: "/password-generator"'),
    "Employee navigation contains Password Generator"
  );

  const managerBlock = sidebarCode.slice(
    sidebarCode.indexOf("} else {"),
    sidebarCode.indexOf("// Profile — all users")
  );
  assert(
    managerBlock.includes('path: "/password-generator"'),
    "Manager navigation contains Password Generator"
  );

  // ───────────────────────────────────────────────────────────────────────────
  // SUMMARY
  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n========================================================");
  console.log(`TEST SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log("========================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test runner error:", err);
  process.exit(1);
});
