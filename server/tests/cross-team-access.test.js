/**
 * Cross-team access control test for GET /api/credentials/:id
 * 
 * Self-contained test suite with ephemeral in-process Express server.
 */

process.env.NODE_ENV = "test";
const http = require("http");
const express = require("express");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");
const jwt = require("jsonwebtoken");
const dns = require("dns");

if (process.env.DNS_SERVERS) {
  const customServers = process.env.DNS_SERVERS.split(",").map((s) => s.trim()).filter(Boolean);
  if (customServers.length > 0) dns.setServers(customServers);
}

const projectRoot = path.resolve(__dirname, "..");
dotenv.config({ path: path.resolve(projectRoot, "../.env") });

// Ensure isolated test database
const rawUri = process.env.MONGO_URI || "";
const testUri = rawUri.replace(/\/company-password-vault(\?|$)/, "/company-password-vault-test$1");
try {
  const parsedUri = new URL(testUri);
  if (parsedUri.pathname !== "/company-password-vault-test") {
    throw new Error(`Pathname '${parsedUri.pathname}' does not match '/company-password-vault-test'`);
  }
} catch (err) {
  console.error("FATAL: Failed to target isolated test database 'company-password-vault-test'. Aborting test execution for safety.", err.message);
  process.exit(1);
}
process.env.MONGO_URI = testUri;

// Ensure JWT secret is configured
if (!process.env.JWT_SECRET) {
  console.error("FATAL: JWT_SECRET environment variable is missing. Aborting test execution for safety.");
  process.exit(1);
}

// Load application routes and models AFTER setting test environment and test database URI
const healthRoute = require("../src/routes/health");
const authRoute = require("../src/routes/auth");
const teamRoute = require("../src/routes/team");
const credentialRoute = require("../src/routes/credential");
const { User, Team, Credential, AuditLog } = require("../src/models");

let server;
let baseUrl;

function request(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const data = body !== null && body !== undefined ? JSON.stringify(body) : null;
    const headers = { "Content-Type": "application/json" };
    if (data) headers["Content-Length"] = Buffer.byteLength(data);
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const req = http.request(url, { method, headers }, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });

    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

function makeToken(user) {
  return jwt.sign(
    {
      userId: user._id ? user._id.toString() : (user.id || user),
      email: user.email,
      role: user.role,
      teamId: user.teamId ? user.teamId.toString() : null,
    },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
}

let passed = 0, failed = 0;
const createdUserIds = [];
const createdTeamIds = [];
const createdCredentialIds = [];

function assert(condition, label) {
  if (condition) {
    console.log(`  ✅ ${label}`);
    passed++;
  } else {
    console.log(`  ❌ FAIL: ${label}`);
    failed++;
  }
}

async function run() {
  console.log("\n🔒 Cross-Team Access Control Test\n" + "─".repeat(50));

  try {
    // 0. Connect to isolated test database
    await mongoose.connect(testUri);
    console.log(`Connected to test database: ${mongoose.connection.name}`);

    // Start ephemeral in-process Express server
    const app = express();
    app.use(express.json());
    app.use("/api/health", healthRoute);
    app.use("/api/auth", authRoute);
    app.use("/api/teams", teamRoute);
    app.use("/api/credentials", credentialRoute);

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        console.log(`Test server running on ${baseUrl}\n`);
        resolve();
      });
    });

    // Verify server is up
    const health = await request("GET", "/api/health");
    assert(health.status === 200 && health.body.status === "ok", `Server healthy (${health.body.status})`);

    // ── 1. Register users ──
    console.log("\n1️⃣  Registering users...\n");

    const timestamp = Date.now();
    const adminUsername = `admin_${timestamp}`;
    const empAUsername = `empa_${timestamp}`;
    const empBUsername = `empb_${timestamp}`;

    const adminReg = await request("POST", "/api/auth/register", {
      name: "Admin User",
      username: adminUsername,
      email: `admin_${timestamp}@test.com`,
      password: "admin123",
    });
    const adminId = adminReg.body?.user?.id;
    if (adminId) createdUserIds.push(adminId);
    assert(adminReg.status === 201, `Admin registered (${adminReg.status})`);

    const empAReg = await request("POST", "/api/auth/register", {
      name: "Employee A",
      username: empAUsername,
      email: `empA_${timestamp}@test.com`,
      password: "empA1234",
    });
    const empAId = empAReg.body?.user?.id;
    if (empAId) createdUserIds.push(empAId);
    assert(empAReg.status === 201, `Employee A registered (${empAReg.status})`);

    const empBReg = await request("POST", "/api/auth/register", {
      name: "Employee B",
      username: empBUsername,
      email: `empB_${timestamp}@test.com`,
      password: "empB1234",
    });
    const empBId = empBReg.body?.user?.id;
    if (empBId) createdUserIds.push(empBId);
    assert(empBReg.status === 201, `Employee B registered (${empBReg.status})`);

    // ── 2. Promote admin via direct DB ──
    console.log("\n2️⃣  Promoting admin role via DB...\n");

    await User.findByIdAndUpdate(adminId, { role: "admin" });
    console.log("  ✅ Admin promoted to role: admin");

    const adminUser = await User.findById(adminId);
    const adminToken = makeToken(adminUser);
    assert(adminUser?.role === "admin", `Admin role: ${adminUser?.role}`);

    // ── 3. Create teams and assign ──
    console.log("\n3️⃣  Creating teams and assigning members...\n");

    const teamA = await request("POST", "/api/teams", { name: `Team Alpha ${timestamp}` }, adminToken);
    const teamAId = teamA.body?.team?._id;
    if (teamAId) createdTeamIds.push(teamAId);
    assert(teamA.status === 201, `Team Alpha created`);

    const teamB = await request("POST", "/api/teams", { name: `Team Beta ${timestamp}` }, adminToken);
    const teamBId = teamB.body?.team?._id;
    if (teamBId) createdTeamIds.push(teamBId);
    assert(teamB.status === 201, `Team Beta created`);

    const assignA = await request("POST", `/api/teams/${teamAId}/members`, { userId: empAId }, adminToken);
    assert(assignA.status === 200, `Employee A → Team Alpha`);

    const assignB = await request("POST", `/api/teams/${teamBId}/members`, { userId: empBId }, adminToken);
    assert(assignB.status === 200, `Employee B → Team Beta`);

    const empAUser = await User.findById(empAId);
    const empBUser = await User.findById(empBId);
    const empAToken = makeToken(empAUser);
    const empBToken = makeToken(empBUser);

    // ── 4. Employee A creates a credential ──
    console.log("\n4️⃣  Employee A creates a credential on Team Alpha...\n");

    const credCreate = await request("POST", "/api/credentials", {
      siteName: "Secret AWS Console",
      username: "aws-admin@company.com",
      password: "SuperSecret!@#$%^",
      category: "internal_applications",
      accessLevel: "shared_with_team",
    }, empAToken);
    const credId = credCreate.body?.credential?._id;
    if (credId) createdCredentialIds.push(credId);
    assert(credCreate.status === 201, `Credential created`);
    console.log(`  Credential ID: ${credId}`);

    if (credCreate.status !== 201 || !credId) {
      console.error(`  ❌ Stopping dependent access checks: Credential creation failed with status ${credCreate.status} (${credCreate.body?.message || "missing credential ID"})`);
    } else {
      // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
      // 5. THE CRITICAL TEST
      // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
      console.log("\n5️⃣  🔥 CRITICAL: Employee B (Team Beta) tries to decrypt Team Alpha's credential...\n");

      const crossTeam = await request("GET", `/api/credentials/${credId}`, null, empBToken);

      assert(crossTeam.status === 403, `Status: ${crossTeam.status} (expected 403)`);
      assert(!crossTeam.body?.credential, `No credential data leaked`);
      assert(!crossTeam.body?.password, `No password field in response`);
      console.log(`  Response body: ${JSON.stringify(crossTeam.body)}`);

      // ── 6. Employee A CAN access own credential ──
      console.log("\n6️⃣  Employee A (Team Alpha) accesses their OWN credential...\n");

      const sameTeam = await request("GET", `/api/credentials/${credId}`, null, empAToken);

      assert(sameTeam.status === 200, `Status: ${sameTeam.status} (expected 200)`);
      assert(!Object.hasOwn(sameTeam.body?.credential || {}, "password"),
        "Credential metadata does not include plaintext password");

      // ── 7. Admin CAN access any credential ──
      console.log("\n7️⃣  Admin accesses Team Alpha's credential...\n");

      const adminGet = await request("GET", `/api/credentials/${credId}`, null, adminToken);

      assert(adminGet.status === 200, `Status: ${adminGet.status} (expected 200)`);
      assert(!Object.hasOwn(adminGet.body?.credential || {}, "password"),
        "Admin credential metadata does not include plaintext password");
    }

    // ── 8. Employee B list should be empty ──
    console.log("\n8️⃣  Employee B lists credentials (should see 0)...\n");

    const empBList = await request("GET", "/api/credentials", null, empBToken);
    assert(empBList.status === 200, `List status: ${empBList.status}`);
    assert(empBList.body?.credentials?.length === 0, `Sees ${empBList.body?.credentials?.length} credentials (expected 0)`);

    // ── Summary ──
    console.log("\n" + "═".repeat(50));
    console.log(`Results: ${passed} passed, ${failed} failed`);
    console.log(failed === 0 ? "✅ ALL TESTS PASSED" : "❌ SOME TESTS FAILED");
    console.log("═".repeat(50) + "\n");
  } catch (err) {
    console.error("Test execution error:", err);
    failed++;
  } finally {
    if (server) {
      server.close();
    }
    if (mongoose.connection.readyState === 1) {
      if (createdCredentialIds.length > 0) {
        await Credential.deleteMany({ _id: { $in: createdCredentialIds } });
      }
      if (createdTeamIds.length > 0) {
        await Team.deleteMany({ _id: { $in: createdTeamIds } });
      }
      if (createdUserIds.length > 0) {
        await AuditLog.deleteMany({
          $or: [
            { userId: { $in: createdUserIds } },
            { targetUserId: { $in: createdUserIds } },
          ],
        });
        await User.deleteMany({ _id: { $in: createdUserIds } });
      }
      console.log("🧹 Test records cleaned up safely.\n");
      await mongoose.disconnect();
    }
  }

  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error("Test error:", err);
  process.exit(1);
});
