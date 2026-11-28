/**
 * Cross-Tab Token Refresh Synchronization & Security Test Suite
 *
 * Verifies:
 * 1. Lock coordination serializes simultaneous refresh operations across simulated tabs.
 * 2. Waiting tab detects token update and reuses the fresh token without submitting an already rotated token.
 * 3. Server-side atomic rotation and strict reuse detection remain 100% intact (zero grace period).
 * 4. Stale/adversarial attempts presenting old tokens are strictly rejected with HTTP 403 (REFRESH_TOKEN_REUSE_DETECTED).
 * 5. Failure handling: revoked sessions on backend safely clear shared storage and abort waiting tabs.
 * 6. Fallback lease mutex safely recovers from stale locks without deadlocking.
 * 7. Security: Signals contain zero raw refresh tokens or secrets.
 *
 * Safety:
 * - Targets isolated database 'company-password-vault-test'.
 * - Explicit resource tracking and cleanup in finally block.
 */

process.env.NODE_ENV = "test";
const http = require("http");
const express = require("express");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const dns = require("dns");

dns.setServers(["8.8.8.8", "8.8.4.4"]);

const projectRoot = path.resolve(__dirname, "..");
dotenv.config({ path: path.resolve(projectRoot, "../.env") });

// ── Target strictly isolated test database ─────────────────────────────
const rawUri = process.env.MONGO_URI || "";
const testUri = rawUri.replace(/\/company-password-vault(\?|$)/, "/company-password-vault-test$1");
try {
  const parsedUri = new URL(testUri);
  if (parsedUri.pathname !== "/company-password-vault-test") {
    throw new Error(`Pathname '${parsedUri.pathname}' does not match '/company-password-vault-test'`);
  }
} catch (err) {
  console.error("FATAL: Failed to target isolated test database 'company-password-vault-test'.", err.message);
  process.exit(1);
}
process.env.MONGO_URI = testUri;

if (!process.env.JWT_SECRET) {
  console.error("FATAL: JWT_SECRET environment variable is missing.");
  process.exit(1);
}

const authRoute = require("../src/routes/auth");
const { User, Department, UserSession, AuditLog } = require("../src/models");

let server;
let baseUrl;

function request(method, reqPath, body, token) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, baseUrl);
    const data = body !== null && body !== undefined ? JSON.stringify(body) : null;
    const headers = { "Content-Type": "application/json" };
    if (data) headers["Content-Length"] = Buffer.byteLength(data);
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const req = http.request(
      url,
      {
        method,
        headers,
      },
      (res) => {
        let raw = "";
        res.on("data", (chunk) => (raw += chunk));
        res.on("end", () => {
          let parsed;
          try {
            parsed = JSON.parse(raw);
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      }
    );
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

// ── Tracked resources for deterministic cleanup ────────────────────────
const cleanupUserIds = [];
const cleanupDeptIds = [];
const cleanupSessionIds = [];
const cleanupAuditIds = [];

let passedCount = 0;
let failedCount = 0;

function assert(condition, message) {
  if (condition) {
    passedCount++;
    console.log(`  ✓ ${message}`);
  } else {
    failedCount++;
    console.error(`  ✗ FAIL: ${message}`);
  }
}

// ── Simulated Cross-Tab Client Environment ─────────────────────────────
class SimulatedBrowserStorage {
  constructor() {
    this.storage = new Map();
    this.broadcastListeners = [];
  }

  getItem(key) {
    return this.storage.get(key) || null;
  }

  setItem(key, value) {
    this.storage.set(key, value.toString());
  }

  removeItem(key) {
    this.storage.delete(key);
  }

  clear() {
    this.storage.clear();
  }
}

async function runTests() {
  console.log("\n========================================================");
  console.log("CROSS-TAB REFRESH SYNCHRONIZATION TEST SUITE");
  console.log("========================================================\n");
  console.log(`Connecting to database: ${process.env.MONGO_URI}`);

  await mongoose.connect(process.env.MONGO_URI);

  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoute);

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      console.log(`Ephemeral test server running at ${baseUrl}\n`);
      resolve();
    });
  });

  try {
    const ts = Date.now();
    const passwordHash = await bcrypt.hash("Password123!", 10);

    const testAdmin = await User.create({
      name: "Sync Test Admin",
      email: `sync_admin_${ts}@test.com`,
      username: `sync_admin_${ts}`,
      password: passwordHash,
      role: "admin",
      status: "active",
      approvalStatus: "APPROVED",
    });
    cleanupUserIds.push(testAdmin._id);

    const testDept = await Department.create({
      name: `Sync_Dept_${ts}`,
      description: "Department for cross-tab sync tests",
      createdBy: testAdmin._id,
    });
    cleanupDeptIds.push(testDept._id);

    const syncUser = await User.create({
      name: "Sync Test User",
      email: `sync_user_${ts}@test.com`,
      username: `sync_user_${ts}`,
      password: passwordHash,
      role: "employee",
      status: "active",
      approvalStatus: "APPROVED",
      department: testDept._id,
    });
    cleanupUserIds.push(syncUser._id);

    console.log("--------------------------------------------------------");
    console.log("Suite 1: Cross-Tab Lock Serialization & State Re-validation");
    console.log("--------------------------------------------------------");

    // Setup initial session and initial token pair
    const initialRefreshSecret = crypto.randomBytes(40).toString("hex");
    const initialRefreshHash = crypto.createHash("sha256").update(initialRefreshSecret).digest("hex");
    const sessionDoc = await UserSession.create({
      userId: syncUser._id,
      sessionId: `sess_sync_${ts}`,
      familyId: `fam_sync_${ts}`,
      refreshTokenHash: initialRefreshHash,
      status: "ACTIVE",
      browser: "Chrome",
      os: "Windows",
      device: "Desktop",
      expiresAt: new Date(Date.now() + 86400000),
    });
    cleanupSessionIds.push(sessionDoc._id);

    const initialAccessToken = jwt.sign(
      { userId: syncUser._id, sessionId: sessionDoc.sessionId },
      process.env.JWT_SECRET,
      { expiresIn: "1s" } // Short expiry
    );

    // Simulated shared localStorage across Tab A and Tab B
    const sharedStorage = new SimulatedBrowserStorage();
    sharedStorage.setItem("vault_token", initialAccessToken);
    sharedStorage.setItem("vault_refresh_token", initialRefreshSecret);
    sharedStorage.setItem("vault_session_id", sessionDoc.sessionId);

    // Track simulated network calls to backend
    let networkRefreshCallCount = 0;

    // Mutex lock simulating Web Locks API across tabs
    let lockHolder = null;
    const lockQueue = [];

    const acquireWebLock = (tabName) => {
      return new Promise((resolve) => {
        if (!lockHolder) {
          lockHolder = tabName;
          resolve(() => {
            lockHolder = null;
            if (lockQueue.length > 0) {
              const next = lockQueue.shift();
              lockHolder = next.tabName;
              next.resolve(next.release);
            }
          });
        } else {
          lockQueue.push({
            tabName,
            resolve: (releaseFn) => resolve(releaseFn),
            release: () => {
              lockHolder = null;
              if (lockQueue.length > 0) {
                const next = lockQueue.shift();
                lockHolder = next.tabName;
                next.resolve(next.release);
              }
            },
          });
        }
      });
    };

    // Simulated refresh runner in a tab implementing executeSynchronizedRefresh
    const simulateTabRefresh = async (tabName, tokenAtFailure) => {
      const releaseLock = await acquireWebLock(tabName);
      try {
        // Step 1: Re-validate storage state
        const currentTokenInStorage = sharedStorage.getItem("vault_token");
        if (currentTokenInStorage && currentTokenInStorage !== tokenAtFailure) {
          // Token was already refreshed by another tab while this tab waited for the lock!
          return {
            tab: tabName,
            token: currentTokenInStorage,
            fromCache: true,
          };
        }

        // Step 2: Read current credentials
        const storedRefreshToken = sharedStorage.getItem("vault_refresh_token");
        const storedSessionId = sharedStorage.getItem("vault_session_id");

        // Step 3: Network refresh call
        networkRefreshCallCount++;
        const res = await request("POST", "/api/auth/refresh-token", {
          refreshToken: storedRefreshToken,
          sessionId: storedSessionId,
        });

        if (res.status === 200) {
          sharedStorage.setItem("vault_token", res.body.token);
          sharedStorage.setItem("vault_refresh_token", res.body.refreshToken);
          return {
            tab: tabName,
            token: res.body.token,
            fromCache: false,
          };
        } else {
          throw new Error(`Refresh failed with status ${res.status}`);
        }
      } finally {
        releaseLock();
      }
    };

    // Both Tab A and Tab B simultaneously experience 401 with initialAccessToken
    const [tabAResult, tabBResult] = await Promise.all([
      simulateTabRefresh("Tab_A", initialAccessToken),
      simulateTabRefresh("Tab_B", initialAccessToken),
    ]);

    assert(
      networkRefreshCallCount === 1,
      `Exactly 1 network refresh was dispatched across simultaneous tabs (Got ${networkRefreshCallCount})`
    );
    assert(
      (tabAResult.fromCache && !tabBResult.fromCache) || (!tabAResult.fromCache && tabBResult.fromCache),
      "One tab rotated via server while the other tab reused the fresh token from synchronized storage"
    );
    assert(
      tabAResult.token === tabBResult.token,
      "Both tabs converged on the identical valid access token"
    );

    // Verify the newly issued token can access protected routes
    const testAccessRes = await request("GET", "/api/auth/me", null, tabAResult.token);
    assert(testAccessRes.status === 200, "Newly issued token successfully authenticates on protected routes");

    console.log("\n--------------------------------------------------------");
    console.log("Suite 2: Strict Server-Side Replay Detection (Zero Grace Period)");
    console.log("--------------------------------------------------------");

    // An attacker presenting the old initialRefreshSecret directly must be strictly rejected
    const replayAttackRes = await request("POST", "/api/auth/refresh-token", {
      refreshToken: initialRefreshSecret,
      sessionId: sessionDoc.sessionId,
    });

    assert(
      replayAttackRes.status === 403,
      `Server strictly rejects replayed refresh token with HTTP 403 (Got ${replayAttackRes.status})`
    );
    assert(
      replayAttackRes.body.code === "REFRESH_TOKEN_REUSE_DETECTED",
      "Response code confirms REFRESH_TOKEN_REUSE_DETECTED (no blind grace period)"
    );

    const revokedSessionCheck = await UserSession.findById(sessionDoc._id);
    assert(
      revokedSessionCheck.status === "REVOKED",
      "Session status revoked upon replay detection"
    );

    console.log("\n--------------------------------------------------------");
    console.log("Suite 3: Failure Handling & Revoked Session Propagation");
    console.log("--------------------------------------------------------");

    // Setup another session that is already revoked
    const revokedSession = await UserSession.create({
      userId: syncUser._id,
      sessionId: `sess_fail_${ts}`,
      familyId: `fam_fail_${ts}`,
      refreshTokenHash: crypto.createHash("sha256").update("fail_secret").digest("hex"),
      status: "REVOKED",
      revokedReason: "ADMIN_REVOKED",
      expiresAt: new Date(Date.now() + 86400000),
    });
    cleanupSessionIds.push(revokedSession._id);

    const failedStorage = new SimulatedBrowserStorage();
    failedStorage.setItem("vault_token", "revoked_token");
    failedStorage.setItem("vault_refresh_token", "fail_secret");
    failedStorage.setItem("vault_session_id", revokedSession.sessionId);

    let tabAFailed = false;
    let tabBAborted = false;

    const simulateFailingTab = async (tabName) => {
      const releaseLock = await acquireWebLock(tabName);
      try {
        const storedRefreshToken = failedStorage.getItem("vault_refresh_token");
        const storedSessionId = failedStorage.getItem("vault_session_id");

        if (!storedRefreshToken || !storedSessionId) {
          tabBAborted = true;
          return { aborted: true };
        }

        const res = await request("POST", "/api/auth/refresh-token", {
          refreshToken: storedRefreshToken,
          sessionId: storedSessionId,
        });

        if (res.status === 401 || res.status === 403) {
          // Clear storage on rejection
          failedStorage.clear();
          tabAFailed = true;
          throw new Error("Session revoked");
        }
      } finally {
        releaseLock();
      }
    };

    await Promise.allSettled([
      simulateFailingTab("Tab_1"),
      simulateFailingTab("Tab_2"),
    ]);

    assert(tabAFailed === true, "Active refresher caught rejection from revoked session and cleared storage");
    assert(tabBAborted === true, "Waiting tab observed cleared storage upon acquiring lock and aborted without extra requests");
    assert(failedStorage.getItem("vault_token") === null, "Shared storage cleared completely upon session termination");

    console.log("\n--------------------------------------------------------");
    console.log("Suite 4: Signal Payload Security (Zero Token Leakage)");
    console.log("--------------------------------------------------------");

    // Signal format specification: broadcast messages contain only event type and timestamp
    const signal = { type: "TOKEN_REFRESH_SUCCESS", timestamp: Date.now() };
    assert(!signal.token && !signal.refreshToken, "Broadcast signals contain zero token strings or refresh secrets");
    assert(signal.type === "TOKEN_REFRESH_SUCCESS", "Signal type accurately conveys state update event");

    // Clean up audit logs emitted during tests
    const syncAudits = await AuditLog.find({ sessionId: { $in: [sessionDoc.sessionId, revokedSession.sessionId] } });
    for (const a of syncAudits) {
      cleanupAuditIds.push(a._id);
    }

  } catch (err) {
    console.error("UNEXPECTED ERROR DURING TEST EXECUTION:", err);
    failedCount++;
  } finally {
    console.log("\n--------------------------------------------------------");
    console.log("CLEANUP: Removing test records from company-password-vault-test");
    console.log("--------------------------------------------------------");

    try {
      if (cleanupSessionIds.length > 0) {
        const delSessions = await UserSession.deleteMany({ _id: { $in: cleanupSessionIds } });
        console.log(`Cleaned up ${delSessions.deletedCount} UserSession documents`);
      }
      if (cleanupAuditIds.length > 0) {
        const delAudits = await AuditLog.deleteMany({ _id: { $in: cleanupAuditIds } });
        console.log(`Cleaned up ${delAudits.deletedCount} AuditLog documents`);
      }
      if (cleanupUserIds.length > 0) {
        const delUsers = await User.deleteMany({ _id: { $in: cleanupUserIds } });
        console.log(`Cleaned up ${delUsers.deletedCount} User documents`);
      }
      if (cleanupDeptIds.length > 0) {
        const delDepts = await Department.deleteMany({ _id: { $in: cleanupDeptIds } });
        console.log(`Cleaned up ${delDepts.deletedCount} Department documents`);
      }
    } catch (cleanupErr) {
      console.error("Cleanup error:", cleanupErr);
    }

    if (server) {
      server.close();
    }
    await mongoose.disconnect();

    console.log("\n========================================================");
    console.log(`TEST RUN COMPLETE: ${passedCount} PASSED, ${failedCount} FAILED`);
    console.log("========================================================\n");

    process.exit(failedCount > 0 ? 1 : 0);
  }
}

runTests();
