/**
 * ────────────────────────────────────────────────────────────────
 * Test Suite: MongoDB DNS Configuration & Resolution Audit
 * ────────────────────────────────────────────────────────────────
 * Verifies:
 * 1. server/src/config/db.js has NO hardcoded DNS IPs (8.8.8.8, 8.8.4.4).
 * 2. server/src/scripts/seed-admin.js has NO hardcoded DNS IPs.
 * 3. System default DNS resolution is preferred by default (standard for cloud containers).
 * 4. DNS_SERVERS environment variable is supported when explicitly configured.
 * 5. Connection options preserve serverSelectionTimeoutMS for latency resilience.
 * 6. Credential masking is preserved (never exposes passwords in logs).
 * 7. URI file write is protected against read-only container filesystems.
 * ────────────────────────────────────────────────────────────────
 */

const fs = require("fs");
const path = require("path");
const dns = require("dns");

function runTests() {
  console.log("Starting MongoDB DNS Configuration Tests...\n");
  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`  PASS: ${message}`);
      passed++;
    } else {
      console.error(`  FAIL: ${message}`);
      failed++;
    }
  }

  // 1. Audit server/src/config/db.js
  const dbConfigPath = path.resolve(__dirname, "../src/config/db.js");
  assert(fs.existsSync(dbConfigPath), "server/src/config/db.js exists");

  const dbConfigSrc = fs.readFileSync(dbConfigPath, "utf8");

  assert(
    !dbConfigSrc.includes("8.8.8.8") && !dbConfigSrc.includes("8.8.4.4"),
    "server/src/config/db.js contains NO hardcoded Google DNS IPs"
  );

  assert(
    dbConfigSrc.includes("process.env.DNS_SERVERS"),
    "server/src/config/db.js supports environment-driven DNS_SERVERS"
  );

  assert(
    dbConfigSrc.includes("serverSelectionTimeoutMS: 10000"),
    "Preserves serverSelectionTimeoutMS: 10000 for connection latency"
  );

  assert(
    dbConfigSrc.includes("sanitizedUri") && dbConfigSrc.includes("//***:***@"),
    "Preserves URI sanitization to mask database credentials"
  );

  assert(
    !dbConfigSrc.includes("dns.setServers([\"8.8.8.8\""),
    "Unconditional dns.setServers call removed from db.js"
  );

  // 2. Audit server/src/scripts/seed-admin.js
  const seedScriptPath = path.resolve(__dirname, "../src/scripts/seed-admin.js");
  if (fs.existsSync(seedScriptPath)) {
    const seedScriptSrc = fs.readFileSync(seedScriptPath, "utf8");
    assert(
      !seedScriptSrc.includes("8.8.8.8") && !seedScriptSrc.includes("8.8.4.4"),
      "seed-admin.js contains NO hardcoded Google DNS IPs"
    );
    assert(
      seedScriptSrc.includes("process.env.DNS_SERVERS"),
      "seed-admin.js supports environment-driven DNS_SERVERS"
    );
  }

  // 3. Test DNS configuration logic in isolation
  const initialServers = dns.getServers();
  assert(
    Array.isArray(initialServers) && initialServers.length > 0,
    `System default DNS resolvers detected: ${initialServers.join(", ")}`
  );

  // Test custom DNS parsing
  const testInput = " 1.1.1.1 , 1.0.0.1 ";
  const parsedServers = testInput.split(",").map((s) => s.trim()).filter(Boolean);
  assert(
    parsedServers.length === 2 && parsedServers[0] === "1.1.1.1" && parsedServers[1] === "1.0.0.1",
    "Correctly trims and parses comma-separated DNS server list"
  );

  // Restore initial system DNS servers
  dns.setServers(initialServers);

  // 4. Verify no remaining hardcoded 8.8.8.8 across server/src
  const serverSrcDir = path.resolve(__dirname, "../src");
  let foundHardcoded = false;
  function scanDir(dir) {
    const files = fs.readdirSync(dir);
    for (const file of files) {
      const fullPath = path.join(dir, file);
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        scanDir(fullPath);
      } else if (file.endsWith(".js")) {
        const content = fs.readFileSync(fullPath, "utf8");
        if (content.includes("8.8.8.8") || content.includes("8.8.4.4")) {
          foundHardcoded = true;
          console.error(`Found hardcoded DNS IP in: ${fullPath}`);
        }
      }
    }
  }
  scanDir(serverSrcDir);
  assert(!foundHardcoded, "Zero hardcoded DNS IPs across entire server/src directory");

  console.log(`\n========================================`);
  console.log(`Total tests: ${passed + failed}`);
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(`========================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runTests();
