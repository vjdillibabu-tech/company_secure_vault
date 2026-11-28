/**
 * ─────────────────────────────────────────────────────────────────────────────
 * Integration & Unit Tests: Password Expiry Alerts & RBAC
 * ─────────────────────────────────────────────────────────────────────────────
 * Validates all requirements of the Password Expiry Alerts feature:
 * 1. Expiry reminders for 30, 14, 7, and 1 day before expiry, and 0 for expired.
 * 2. Duplicate prevention (unique compound index enforcement).
 * 3. Status identification and filtering (Active, Expiring Soon, Expired).
 * 4. Role-based scoping for Admin, Manager, and Employee.
 * 5. Setting and updating passwordExpiresAt via credential APIs.
 * 6. Zero secret leakage (encryptedPassword absent from all responses).
 * 7. Dismissing alerts.
 * ─────────────────────────────────────────────────────────────────────────────
 */

process.env.NODE_ENV = "test";
const express = require("express");
const http = require("http");
const dotenv = require("dotenv");
const path = require("path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const dns = require("dns");

dns.setServers(["8.8.8.8", "8.8.4.4"]);

const projectRoot = path.resolve(__dirname, "..");
dotenv.config({ path: path.resolve(projectRoot, "../.env") });

// Use isolated test database
const rawUri = process.env.MONGO_URI || "";
const testUri = rawUri.replace(/\/company-password-vault(\?|$)/, "/company-password-vault-test$1");
process.env.MONGO_URI = testUri;

const credentialRoute = require("../src/routes/credential");
const dashboardRoute = require("../src/routes/dashboard");
const { User, Credential, Department, ExpiryNotification } = require("../src/models");
const { encrypt } = require("../src/utils/encryption");
const {
  calculateRemainingDays,
  getExpiryStatus,
  getReminderInterval,
  syncExpiryNotifications,
} = require("../src/services/expiryService");

let server;
let baseUrl;

function req(method, endpoint, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, baseUrl);
    const data = body !== null && body !== undefined ? JSON.stringify(body) : null;
    const headers = {
      "Content-Type": "application/json",
    };
    if (data) {
      headers["Content-Length"] = Buffer.byteLength(data);
    }
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const request = http.request(
      url,
      {
        method,
        headers,
      },
      (res) => {
        let resData = "";
        res.on("data", (chunk) => {
          resData += chunk;
        });
        res.on("end", () => {
          let parsed;
          try {
            parsed = JSON.parse(resData);
          } catch {
            parsed = resData;
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      }
    );

    request.on("error", reject);
    if (data) {
      request.write(data);
    }
    request.end();
  });
}

function generateToken(user) {
  return jwt.sign(
    {
      userId: user._id.toString(),
      role: user.role,
      email: user.email,
      department: user.department || "",
      teamId: user.teamId ? user.teamId.toString() : null,
    },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
}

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
  console.log("\n=======================================================");
  console.log(" Running Password Expiry Alerts & RBAC Integration Tests");
  console.log("=======================================================\n");

  const app = express();
  app.use(express.json());
  app.use("/api/credentials", credentialRoute);
  app.use("/api/dashboard", dashboardRoute);

  await mongoose.connect(testUri);

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

  const now = new Date();
  const testRunId = Date.now().toString(36);

  try {
    // ── Setup Users ──
    const hashedPass = await bcrypt.hash("TestPass123!", 10);

    const adminUser = await User.create({
      name: `Admin ${testRunId}`,
      username: `admin_${testRunId}`,
      email: `admin_${testRunId}@company.com`,
      password: hashedPass,
      role: "admin",
      status: "active",
      department: "Security",
    });

    const managerEng = await User.create({
      name: `Manager Eng ${testRunId}`,
      username: `mgr_eng_${testRunId}`,
      email: `mgr_eng_${testRunId}@company.com`,
      password: hashedPass,
      role: "manager",
      status: "active",
      department: "Engineering",
    });

    const employeeEng = await User.create({
      name: `Employee Eng ${testRunId}`,
      username: `emp_eng_${testRunId}`,
      email: `emp_eng_${testRunId}@company.com`,
      password: hashedPass,
      role: "employee",
      status: "active",
      department: "Engineering",
    });

    const managerFin = await User.create({
      name: `Manager Fin ${testRunId}`,
      username: `mgr_fin_${testRunId}`,
      email: `mgr_fin_${testRunId}@company.com`,
      password: hashedPass,
      role: "manager",
      status: "active",
      department: "Finance",
    });

    const adminToken = generateToken(adminUser);
    const mgrEngToken = generateToken(managerEng);
    const empEngToken = generateToken(employeeEng);
    const mgrFinToken = generateToken(managerFin);

    // ─────────────────────────────────────────────────────────────────────────
    // TEST GROUP 1: Expiry Service Calculation & Interval Logic
    // ─────────────────────────────────────────────────────────────────────────
    console.log("--- Group 1: Expiry Interval & Calculation Logic ---");

    const date40DaysOut = new Date(now.getTime() + 40 * 24 * 60 * 60 * 1000);
    const date25DaysOut = new Date(now.getTime() + 25 * 24 * 60 * 60 * 1000);
    const date12DaysOut = new Date(now.getTime() + 12 * 24 * 60 * 60 * 1000);
    const date5DaysOut = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);
    const date1DayOut = new Date(now.getTime() + 18 * 60 * 60 * 1000); // 18 hours ~ 1 day
    const dateExpired = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000); // 2 days ago

    assert(calculateRemainingDays(date40DaysOut, now) === 40, "Calculates 40 remaining days correctly");
    assert(calculateRemainingDays(dateExpired, now) === -2, "Calculates negative remaining days for expired date");
    assert(calculateRemainingDays(null) === null, "Returns null remaining days for unset expiry");

    assert(getExpiryStatus(date40DaysOut, now) === "active", "40 days out evaluated as 'active'");
    assert(getExpiryStatus(date25DaysOut, now) === "expiring_soon", "25 days out evaluated as 'expiring_soon'");
    assert(getExpiryStatus(dateExpired, now) === "expired", "Past date evaluated as 'expired'");
    assert(getExpiryStatus(null) === "active", "Unset expiry date defaults to 'active'");

    assert(getReminderInterval(40) === null, "40 days out produces no reminder interval (null)");
    assert(getReminderInterval(25) === 30, "25 days out matches interval 30 (30d before expiry)");
    assert(getReminderInterval(12) === 14, "12 days out matches interval 14 (14d before expiry)");
    assert(getReminderInterval(5) === 7, "5 days out matches interval 7 (7d before expiry)");
    assert(getReminderInterval(1) === 1, "1 day out matches interval 1 (1d before expiry)");
    assert(getReminderInterval(-2) === 0, "-2 days out matches interval 0 (expired)");

    // ─────────────────────────────────────────────────────────────────────────
    // TEST GROUP 2: Setting Expiry via POST /api/credentials
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n--- Group 2: Credential Creation with Expiry Date ---");

    const createRes = await req(
      "POST",
      "/api/credentials",
      {
        credentialName: `AWS Production RDS ${testRunId}`,
        username: "rds_admin",
        password: "SuperSecretPassword123!",
        category: "database",
        department: "Engineering",
        passwordExpiresAt: date25DaysOut.toISOString(),
      },
      adminToken
    );

    assert(createRes.status === 201, "Admin creates credential with expiry date (HTTP 201)");
    assert(Boolean(createRes.body.credential?.passwordExpiresAt), "Credential includes passwordExpiresAt timestamp");
    assert(createRes.body.credential?.status === "expiring_soon", "Computed status is 'expiring_soon'");
    assert(typeof createRes.body.credential?.remainingDays === "number", "Computed remainingDays returned");
    assert(!createRes.body.credential?.encryptedPassword, "Encrypted password is NOT exposed in response");

    const credId = createRes.body.credential._id;

    // ─────────────────────────────────────────────────────────────────────────
    // TEST GROUP 3: Updating Expiry via PUT /api/credentials/:id
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n--- Group 3: Updating Expiry Date via PUT ---");

    const updateRes = await req(
      "PUT",
      `/api/credentials/${credId}`,
      {
        passwordExpiresAt: date40DaysOut.toISOString(),
      },
      adminToken
    );

    assert(updateRes.status === 200, "Admin updates passwordExpiresAt (HTTP 200)");
    assert(updateRes.body.credential?.status === "active", "Updated credential status becomes 'active'");
    assert(updateRes.body.credential?.remainingDays >= 39, "Updated remainingDays reflects new expiry date");

    // ─────────────────────────────────────────────────────────────────────────
    // TEST GROUP 4: Status Filtering via GET /api/credentials?status=
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n--- Group 4: Credential Status Filtering (?status=) ---");

    // Create set of test credentials with varied expiry statuses
    const credActive = await Credential.create({
      credentialName: `Active Cred ${testRunId}`,
      username: "active_user",
      encryptedPassword: encrypt("Pass1!"),
      category: "database",
      department: "Engineering",
      passwordExpiresAt: date40DaysOut,
      addedBy: adminUser._id,
      addedByRole: "admin",
    });

    const credExpiring = await Credential.create({
      credentialName: `Expiring Cred ${testRunId}`,
      username: "exp_user",
      encryptedPassword: encrypt("Pass2!"),
      category: "database",
      department: "Engineering",
      passwordExpiresAt: date12DaysOut,
      addedBy: adminUser._id,
      addedByRole: "admin",
    });

    const credExpired = await Credential.create({
      credentialName: `Expired Cred ${testRunId}`,
      username: "expired_user",
      encryptedPassword: encrypt("Pass3!"),
      category: "database",
      department: "Engineering",
      passwordExpiresAt: dateExpired,
      addedBy: adminUser._id,
      addedByRole: "admin",
    });

    // Filter: ?status=active
    const listActive = await req("GET", "/api/credentials?status=active", null, adminToken);
    assert(listActive.status === 200, "GET /api/credentials?status=active returns HTTP 200");
    const activeHasTarget = listActive.body.credentials.some((c) => c._id === credActive._id.toString());
    const activeExcludesExpired = !listActive.body.credentials.some((c) => c._id === credExpired._id.toString());
    assert(activeHasTarget && activeExcludesExpired, "status=active includes future credentials and excludes expired ones");

    // Filter: ?status=expiring_soon
    const listExpiring = await req("GET", "/api/credentials?status=expiring_soon", null, adminToken);
    const expiringHasTarget = listExpiring.body.credentials.some((c) => c._id === credExpiring._id.toString());
    const expiringExcludesActive = !listExpiring.body.credentials.some((c) => c._id === credActive._id.toString());
    assert(expiringHasTarget && expiringExcludesActive, "status=expiring_soon filters credentials expiring within 30 days");

    // Filter: ?status=expired
    const listExpired = await req("GET", "/api/credentials?status=expired", null, adminToken);
    const expiredHasTarget = listExpired.body.credentials.some((c) => c._id === credExpired._id.toString());
    assert(expiredHasTarget, "status=expired filters credentials whose expiry date has passed");

    // ─────────────────────────────────────────────────────────────────────────
    // TEST GROUP 5: Notification Sync & Strict Deduplication
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n--- Group 5: Notification Sync & Deduplication ---");

    // First call to /expiry-alerts
    const alertCall1 = await req("GET", "/api/credentials/expiry-alerts", null, adminToken);
    assert(alertCall1.status === 200, "GET /api/credentials/expiry-alerts returns HTTP 200");
    assert(Array.isArray(alertCall1.body.alerts), "Returns alerts array");
    const initialAlertCount = alertCall1.body.alerts.length;
    assert(initialAlertCount > 0, `Generated ${initialAlertCount} expiry alerts`);

    // Second call to /expiry-alerts
    const alertCall2 = await req("GET", "/api/credentials/expiry-alerts", null, adminToken);
    assert(alertCall2.body.alerts.length === initialAlertCount, "Second call produces zero duplicate alerts (exact count matched)");

    // Direct database count check on ExpiryNotification
    const totalNotificationsInDb = await ExpiryNotification.countDocuments({
      recipientId: adminUser._id,
    });
    assert(totalNotificationsInDb === initialAlertCount, "Database contains exactly 1 unique notification per interval");

    // ─────────────────────────────────────────────────────────────────────────
    // TEST GROUP 6: Role-Based Scoping for Expiry Alerts
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n--- Group 6: Role-Based Scoping (Admin, Manager, Employee) ---");

    // Create a Finance credential expiring soon
    const credFin = await Credential.create({
      credentialName: `Finance Quickbooks ${testRunId}`,
      username: "fin_admin",
      encryptedPassword: encrypt("FinPass1!"),
      category: "saas_company_tools",
      department: "Finance",
      passwordExpiresAt: date5DaysOut,
      addedBy: managerFin._id,
      addedByRole: "manager",
    });

    // 6.1 Admin sees both Engineering and Finance alerts
    const adminAlerts = await req("GET", "/api/credentials/expiry-alerts", null, adminToken);
    const adminHasFin = adminAlerts.body.alerts.some((a) => a.credentialId === credFin._id.toString());
    assert(adminHasFin, "Admin receives company-wide alerts (sees Finance credential)");

    // 6.2 Manager (Engineering) does NOT see Finance alerts
    const mgrEngAlerts = await req("GET", "/api/credentials/expiry-alerts", null, mgrEngToken);
    const mgrEngHasFin = mgrEngAlerts.body.alerts.some((a) => a.credentialId === credFin._id.toString());
    assert(!mgrEngHasFin, "Manager (Engineering) is BLOCKED from seeing Finance expiry alerts");

    // 6.3 Manager (Finance) sees Finance alerts
    const mgrFinAlerts = await req("GET", "/api/credentials/expiry-alerts", null, mgrFinToken);
    const mgrFinHasFin = mgrFinAlerts.body.alerts.some((a) => a.credentialId === credFin._id.toString());
    assert(mgrFinHasFin, "Manager (Finance) receives their own department's expiry alerts");

    // 6.4 Employee sees only permitted credentials
    const empAlerts = await req("GET", "/api/credentials/expiry-alerts", null, empEngToken);
    const empHasFin = empAlerts.body.alerts.some((a) => a.credentialId === credFin._id.toString());
    assert(!empHasFin, "Employee is strictly prevented from seeing other department alerts");

    // ─────────────────────────────────────────────────────────────────────────
    // TEST GROUP 7: Zero Secret Leakage Audit
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n--- Group 7: Zero Password/Secret Exposure Audit ---");

    let passwordFound = false;
    for (const a of adminAlerts.body.alerts) {
      if (a.encryptedPassword || a.password || a.secret) {
        passwordFound = true;
        break;
      }
    }
    assert(!passwordFound, "Expiry alert objects contain ZERO passwords or encrypted blobs");

    // ─────────────────────────────────────────────────────────────────────────
    // TEST GROUP 8: Dismissing an Alert
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n--- Group 8: Dismissing an Alert ---");

    const targetAlert = adminAlerts.body.alerts[0];
    const dismissRes = await req(
      "PATCH",
      `/api/credentials/expiry-alerts/${targetAlert._id}/dismiss`,
      {},
      adminToken
    );
    assert(dismissRes.status === 200, "PATCH /api/credentials/expiry-alerts/:id/dismiss returns HTTP 200");

    const refreshedAdminAlerts = await req("GET", "/api/credentials/expiry-alerts", null, adminToken);
    const stillContains = refreshedAdminAlerts.body.alerts.some((a) => a._id === targetAlert._id);
    assert(!stillContains, "Dismissed alert is excluded from subsequent active alerts");

    // ─────────────────────────────────────────────────────────────────────────
    // SUMMARY
    // ─────────────────────────────────────────────────────────────────────────
    console.log("\n=======================================================");
    console.log(`RESULTS: ${passed} PASSED, ${failed} FAILED`);
    console.log("=======================================================\n");

    if (failed > 0) {
      process.exit(1);
    }
  } finally {
    if (server) {
      await new Promise((r) => server.close(r));
    }
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
