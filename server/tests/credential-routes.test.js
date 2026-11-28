/**
 * ────────────────────────────────────────────────────────────────
 * Integration Tests: Credential Routes & Access Requests
 * ────────────────────────────────────────────────────────────────
 * Verifies:
 * 1. GET /api/credentials/access-requests returns HTTP 200 for Admin.
 * 2. Unauthenticated requests are rejected with HTTP 401.
 * 3. Employee access-requests are scoped to the employee's own requests.
 * 4. POST /api/credentials/access-request creates requests with HTTP 201.
 * 5. PUT /api/credentials/access-requests/:id blocks unauthorized non-admins (HTTP 403).
 * 6. PUT /api/credentials/access-requests/:id allows Admin review (HTTP 200).
 * 7. GET /api/credentials/:id returns authorized metadata but never plaintext passwords.
 * 8. GET /api/credentials/:id blocks unauthorized cross-department access (HTTP 403).
 * 9. GET /api/credentials/:id validates ID format and does not hang on non-ObjectId values.
 * 10. Public signup cannot self-assign departments or access protected routes while pending.
 * 11. Route ordering guarantees static endpoints (/permissions, /access-requests) never hang.
 * ────────────────────────────────────────────────────────────────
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

// Ensure isolated test database
const rawUri = process.env.MONGO_URI || "";
const testUri = rawUri.replace(/\/company-password-vault(\?|$)/, "/company-password-vault-test$1");
process.env.MONGO_URI = testUri;

const authRoute = require("../src/routes/auth");
const credentialRoute = require("../src/routes/credential");
const { User, Credential, AccessRequest, AuditLog } = require("../src/models");
const { encrypt } = require("../src/utils/encryption");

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
          const parsed = chunks ? JSON.parse(chunks) : {};
          resolve({ status: res.statusCode, data: parsed });
        } catch {
          resolve({ status: res.statusCode, text: chunks });
        }
      });
    });

    r.on("error", reject);
    if (data) r.write(data);
    r.end();
  });
}

function createToken(userId, email, role) {
  const secret = process.env.JWT_SECRET || "fallback-secret-key";
  return jwt.sign({ userId, email, role }, secret, { expiresIn: "1h" });
}

async function runTests() {
  console.log("\n=======================================================");
  console.log(" Running Credential & Access Requests Integration Tests");
  console.log(" Database: company-password-vault-test");
  console.log("=======================================================\n");

  await mongoose.connect(testUri, { serverSelectionTimeoutMS: 10000 });

  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoute);
  app.use("/api/credentials", credentialRoute);

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

  const timestamp = Date.now();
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

  // 1. Seed Test Users
  const adminUser = await User.create({
    name: "Cred Admin",
    username: `cred_admin_${timestamp}`,
    email: `cred_admin_${timestamp}@vault.com`,
    password: await bcrypt.hash("AdminPass123!", 10),
    role: "admin",
    status: "active",
    department: "Executive",
  });

  const managerUser = await User.create({
    name: "Cred Manager",
    username: `cred_mgr_${timestamp}`,
    email: `cred_mgr_${timestamp}@vault.com`,
    password: await bcrypt.hash("ManagerPass123!", 10),
    role: "manager",
    status: "active",
    department: "Engineering",
  });

  const financeManager = await User.create({
    name: "Finance Manager",
    username: `cred_fin_${timestamp}`,
    email: `cred_fin_${timestamp}@vault.com`,
    password: await bcrypt.hash("ManagerPass123!", 10),
    role: "manager",
    status: "active",
    department: "Finance",
  });
  const otherManager = financeManager;

  const employeeUser = await User.create({
    name: "Cred Employee",
    username: `cred_emp_${timestamp}`,
    email: `cred_emp_${timestamp}@vault.com`,
    password: await bcrypt.hash("EmpPass123!", 10),
    role: "employee",
    status: "active",
    department: "Engineering",
  });

  const adminToken = createToken(adminUser._id.toString(), adminUser.email, adminUser.role);
  const managerToken = createToken(managerUser._id.toString(), managerUser.email, managerUser.role);
  const financeManagerToken = createToken(financeManager._id.toString(), financeManager.email, financeManager.role);
  const otherManagerToken = financeManagerToken;
  const employeeToken = createToken(employeeUser._id.toString(), employeeUser.email, employeeUser.role);
  const publicEmployeeEmail = `public_emp_${timestamp}@vault.com`;
  const pendingManagerEmail = `pending_mgr_${timestamp}@vault.com`;

  let testCredential = null;
  let testAccessRequest = null;
  let adminTestAccessRequest = null;
  let publicEmployeeToken = null;
  const registeredUserIds = [];

  try {
    // ──────────────────────────────────────────────
    // TEST GROUP 1: Authentication & Authorization on Access Requests
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 1: Access Requests Route Availability & Auth ---");
    {
      const publicEmployee = await req("POST", "/api/auth/register", {
        name: "Public Employee",
        email: publicEmployeeEmail,
        username: `public_emp_${timestamp}`,
        password: "EmployeePass123!",
        role: "employee",
        department: "Engineering",
      });
      assert(publicEmployee.status === 201, "Public employee signup succeeds");
      publicEmployeeToken = publicEmployee.data.token;
      registeredUserIds.push(publicEmployee.data.user.id);
      const publicEmployeeRecord = await User.findById(publicEmployee.data.user.id);
      assert(
        publicEmployeeRecord.department === "",
        "Public signup cannot self-assign a department"
      );

      const pendingManager = await req("POST", "/api/auth/register", {
        name: "Pending Manager",
        email: pendingManagerEmail,
        username: `pending_mgr_${timestamp}`,
        password: "ManagerPass123!",
        role: "manager",
        department: "Engineering",
      });
      assert(pendingManager.status === 201, "Manager signup creates a pending approval request");
      registeredUserIds.push(pendingManager.data.user.id);
      assert(
        pendingManager.data.user.department === "",
        "Pending manager signup cannot self-assign a department"
      );
      const pendingCredentialList = await req(
        "GET",
        "/api/credentials",
        null,
        pendingManager.data.token
      );
      assert(
        pendingCredentialList.status === 403,
        "Pending manager cannot access protected credential APIs"
      );

      // 1. Unauthenticated request rejected
      const unauthRes = await req("GET", "/api/credentials/access-requests");
      assert(unauthRes.status === 401, "GET /api/credentials/access-requests without token returns HTTP 401");

      // 2. Admin gets access requests (returns HTTP 200, array)
      const adminRes = await req("GET", "/api/credentials/access-requests", null, adminToken);
      assert(adminRes.status === 200, "GET /api/credentials/access-requests returns HTTP 200 for Admin");
      assert(Array.isArray(adminRes.data.accessRequests), "Response contains accessRequests array");

      // 3. Employee gets their own access requests (returns HTTP 200)
      const empRes = await req("GET", "/api/credentials/access-requests", null, employeeToken);
      assert(empRes.status === 200, "GET /api/credentials/access-requests returns HTTP 200 for Employee");
      assert(Array.isArray(empRes.data.accessRequests), "Employee response contains accessRequests array");
    }

    // ──────────────────────────────────────────────
    // TEST GROUP 2: Create & Review Access Requests Lifecycle
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 2: Access Request Submission & Review ---");
    {
      // 1. Validation failure on missing fields
      const badReq = await req("POST", "/api/credentials/access-request", { reason: "Need access" }, employeeToken);
      assert(badReq.status === 400, "POST /api/credentials/access-request with missing fields returns HTTP 400");

      // 2. Employee submits valid access request
      const createRes = await req("POST", "/api/credentials/access-request", {
        requestType: "production_credential",
        category: "database",
        resourceName: `Prod DB Server ${timestamp}`,
        reason: "Need access to run maintenance migrations",
      }, employeeToken);

      assert(createRes.status === 201, "POST /api/credentials/access-request returns HTTP 201 Created");
      assert(createRes.data.accessRequest?.status === "pending", "New request has status 'pending'");
      testAccessRequest = createRes.data.accessRequest;

      // 3. Cross-department Finance Manager cannot approve access request for Engineering employee (HTTP 403 Forbidden)
      const crossDeptApprove = await req("PUT", `/api/credentials/access-requests/${testAccessRequest._id}`, {
        status: "approved",
      }, financeManagerToken);
      assert(crossDeptApprove.status === 403, "Finance Manager receives HTTP 403 for Engineering employee request");

      // 4. Access request remains pending after unauthorized attempt
      const pendingCheck = await AccessRequest.findById(testAccessRequest._id);
      assert(pendingCheck?.status === "pending", "Access request remains pending after unauthorized review attempt");

      // 5. Employee cannot approve access requests (HTTP 403 Forbidden)
      const empApprove = await req("PUT", `/api/credentials/access-requests/${testAccessRequest._id}`, {
        status: "approved",
      }, employeeToken);
      assert(empApprove.status === 403, "Employee cannot approve access requests (HTTP 403 Forbidden)");

      // 6. Same-department Engineering Manager can approve request (HTTP 200)
      const sameDeptApprove = await req("PUT", `/api/credentials/access-requests/${testAccessRequest._id}`, {
        status: "approved",
        reviewNote: "Approved by Engineering Manager.",
      }, managerToken);
      assert(sameDeptApprove.status === 200, "Engineering Manager approves access request with HTTP 200");
      assert(sameDeptApprove.data.accessRequest?.status === "approved", "Request status updated to 'approved'");

      // 7. Submit separate pending access request for Admin approval test
      const adminReqRes = await req("POST", "/api/credentials/access-request", {
        requestType: "production_credential",
        category: "database",
        resourceName: `Prod DB Server Admin ${timestamp}`,
        reason: "Need access for administrative task",
      }, employeeToken);
      assert(adminReqRes.status === 201, "POST /api/credentials/access-request for Admin returns HTTP 201 Created");
      adminTestAccessRequest = adminReqRes.data.accessRequest;

      // 8. Admin approves request (HTTP 200)
      const adminApprove = await req("PUT", `/api/credentials/access-requests/${adminTestAccessRequest._id}`, {
        status: "approved",
        reviewNote: "Approved for standard maintenance window.",
        expiresInHours: 8,
      }, adminToken);
      assert(adminApprove.status === 200, "Admin approves access request with HTTP 200");
      assert(adminApprove.data.accessRequest?.status === "approved", "Request status updated to 'approved' by Admin");

      // 9. Cannot review an already reviewed request
      const reReview = await req("PUT", `/api/credentials/access-requests/${adminTestAccessRequest._id}`, {
        status: "rejected",
      }, adminToken);
      assert(reReview.status === 400, "Reviewing an already reviewed request returns HTTP 400");
    }

    // ──────────────────────────────────────────────
    // TEST GROUP 3: Credential ID Routes & Non-Collision
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 3: Credential ID Operations & Route Ordering ---");
    {
      // 1. Seed a test credential in Engineering department
      const encrypted = encrypt("SecretTestPass123!");
      testCredential = await Credential.create({
        credentialName: `Eng Database ${timestamp}`,
        category: "database",
        environment: "staging",
        accessLevel: "department",
        username: "db_admin",
        encryptedPassword: encrypted,
        department: "Engineering",
        addedBy: managerUser._id,
        addedByRole: "manager",
        status: "active",
      });

      // 2. Admin retrieves credential metadata, without its password
      const adminGetCred = await req("GET", `/api/credentials/${testCredential._id}`, null, adminToken);
      assert(adminGetCred.status === 200, "GET /api/credentials/:id returns HTTP 200 for Admin");
      assert(
        !Object.hasOwn(adminGetCred.data.credential || {}, "password"),
        "Admin metadata response never includes plaintext password"
      );

      // 3. Manager in same department retrieves metadata, without its password
      const sameDeptGet = await req("GET", `/api/credentials/${testCredential._id}`, null, managerToken);
      assert(sameDeptGet.status === 200, "Same-department Manager retrieves credential with HTTP 200");
      assert(
        !Object.hasOwn(sameDeptGet.data.credential || {}, "password"),
        "Manager metadata response never includes plaintext password"
      );

      // 4. Manager in different department is denied (HTTP 403)
      const otherDeptGet = await req("GET", `/api/credentials/${testCredential._id}`, null, otherManagerToken);
      assert(otherDeptGet.status === 403, "Cross-department Manager access is denied with HTTP 403");

      // 5. Employee in the same department retrieves metadata only
      const employeeGet = await req("GET", `/api/credentials/${testCredential._id}`, null, employeeToken);
      assert(employeeGet.status === 200, "Same-department Employee retrieves authorized credential metadata");
      assert(
        !Object.hasOwn(employeeGet.data.credential || {}, "password"),
        "Employee metadata response never includes plaintext password"
      );

      // 6. Public employee cannot access a credential via a submitted department
      const forgedDepartmentGet = await req(
        "GET",
        `/api/credentials/${testCredential._id}`,
        null,
        publicEmployeeToken
      );
      assert(
        forgedDepartmentGet.status === 403,
        "Employee cannot access a department credential by submitting its department at signup"
      );

      // 7. Unauthenticated credential detail requests are rejected
      const unauthCredentialGet = await req("GET", `/api/credentials/${testCredential._id}`);
      assert(unauthCredentialGet.status === 401, "Credential detail requires authentication");

      // 8. Invalid ObjectId format does NOT hang; returns HTTP 400 cleanly
      const invalidIdRes = await req("GET", "/api/credentials/not-a-valid-object-id-12345", null, adminToken);
      assert(invalidIdRes.status === 400, "GET /api/credentials/invalid-id returns HTTP 400 (does not hang)");

      // 9. Static /permissions route still functions cleanly
      const permRes = await req("GET", "/api/credentials/permissions", null, adminToken);
      assert(permRes.status === 200, "GET /api/credentials/permissions returns HTTP 200");
    }
  } finally {
    // Clean up all seeded test documents
    await User.deleteMany({
      email: {
        $in: [
          adminUser.email,
          managerUser.email,
          financeManager.email,
          employeeUser.email,
          publicEmployeeEmail,
          pendingManagerEmail,
        ],
      },
    });
    if (testCredential) {
      await Credential.deleteMany({ _id: testCredential._id });
    }
    if (testAccessRequest) {
      await AccessRequest.deleteMany({ _id: testAccessRequest._id });
    }
    if (adminTestAccessRequest) {
      await AccessRequest.deleteMany({ _id: adminTestAccessRequest._id });
    }
    await AuditLog.deleteMany({
      userId: {
        $in: [
          adminUser._id,
          managerUser._id,
          employeeUser._id,
          ...registeredUserIds,
        ],
      },
    });

    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log("\n=======================================================");
  console.log(` Credential Route Tests: ${passed} PASSED, ${failed} FAILED`);
  console.log("=======================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
