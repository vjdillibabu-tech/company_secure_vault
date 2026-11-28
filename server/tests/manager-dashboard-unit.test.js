/**
 * ─────────────────────────────────────────────────────────────────────────────
 * Unit Test Suite: Manager Dashboard & Department Security Modules
 * ─────────────────────────────────────────────────────────────────────────────
 * Validates route handlers, RBAC scoping, and security enforcement without
 * external network dependencies:
 * 1. GET /api/dashboard/stats (Department scoping for Manager vs Admin)
 * 2. GET /api/auth/department-employees (Department isolation & active shares count)
 * 3. PUT /api/auth/users/:id/role (Manager blocked from modifying roles -> 403)
 * 4. GET & PUT /api/credentials/access-requests (Department request review & cross-dept -> 403)
 * 5. GET /api/credentials/department-shares & PATCH /api/credentials/shares/:id/revoke
 * 6. GET /api/audit-logs/department (Department audit trail & employee block -> 403)
 * ─────────────────────────────────────────────────────────────────────────────
 */

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret-key-for-manager-dashboard";

const express = require("express");
const http = require("http");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const { User, Credential, AccessRequest, CredentialShare, AuditLog } = require("../src/models");

const dashboardRoute = require("../src/routes/dashboard");
const credentialRoute = require("../src/routes/credential");
const authRoute = require("../src/routes/auth");
const auditLogRoute = require("../src/routes/auditLog");

let server;
let baseUrl;

function req(method, endpoint, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, baseUrl);
    const data = body !== null && body !== undefined ? JSON.stringify(body) : null;
    const headers = { "Content-Type": "application/json" };
    if (data) headers["Content-Length"] = Buffer.byteLength(data);
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const request = http.request(url, { method, headers }, (res) => {
      let resData = "";
      res.on("data", (chunk) => { resData += chunk; });
      res.on("end", () => {
        let parsed;
        try { parsed = JSON.parse(resData); } catch { parsed = resData; }
        resolve({ status: res.statusCode, body: parsed });
      });
    });

    request.on("error", reject);
    if (data) request.write(data);
    request.end();
  });
}

function makeToken(user) {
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

function createMockQuery(result) {
  const query = {
    sort: () => query,
    lean: () => Promise.resolve(result),
    populate: () => query,
    select: () => query,
    skip: () => query,
    limit: () => query,
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  };
  return query;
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
  console.log("Manager Dashboard Enterprise Modules Unit Test Suite");
  console.log("=======================================================\n");

  const app = express();
  app.use(express.json());
  app.use("/api/dashboard", dashboardRoute);
  app.use("/api/credentials", credentialRoute);
  app.use("/api/auth", authRoute);
  app.use("/api/audit-logs", auditLogRoute);

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

  const engManagerId = new mongoose.Types.ObjectId();
  const finManagerId = new mongoose.Types.ObjectId();
  const engEmployeeId = new mongoose.Types.ObjectId();
  const finEmployeeId = new mongoose.Types.ObjectId();
  const engCredId = new mongoose.Types.ObjectId();
  const finCredId = new mongoose.Types.ObjectId();
  const engRequestId = new mongoose.Types.ObjectId();
  const finRequestId = new mongoose.Types.ObjectId();
  const engShareId = new mongoose.Types.ObjectId();
  const finShareId = new mongoose.Types.ObjectId();

  const engManager = {
    _id: engManagerId,
    name: "Eng Manager",
    email: "mgr.eng@vault.test",
    role: "manager",
    department: "Engineering",
  };

  const finManager = {
    _id: finManagerId,
    name: "Fin Manager",
    email: "mgr.fin@vault.test",
    role: "manager",
    department: "Finance",
  };

  const engEmployee = {
    _id: engEmployeeId,
    name: "Eng Alice",
    email: "alice@vault.test",
    role: "employee",
    department: "Engineering",
    status: "active",
  };

  const finEmployee = {
    _id: finEmployeeId,
    name: "Fin Bob",
    email: "bob@vault.test",
    role: "employee",
    department: "Finance",
    status: "active",
  };

  const engManagerToken = makeToken(engManager);
  const finManagerToken = makeToken(finManager);
  const engEmployeeToken = makeToken(engEmployee);

  // ─────────────────────────────────────────────────────────────
  // SUITE 1: GET /api/dashboard/stats Scoping
  // ─────────────────────────────────────────────────────────────
  console.log("--- Suite 1: Department Overview & Live Stats ---");

  AuditLog.create = () => Promise.resolve({});
  AccessRequest.create = () => Promise.resolve({});
  CredentialShare.create = () => Promise.resolve({});

  User.findById = (id) => {
    if (id?.toString() === engManagerId.toString()) return Promise.resolve(engManager);
    if (id?.toString() === finManagerId.toString()) return Promise.resolve(finManager);
    if (id?.toString() === engEmployeeId.toString()) return Promise.resolve(engEmployee);
    return Promise.resolve(null);
  };

  User.countDocuments = (filter = {}) => {
    if (filter.department) {
      if (filter.status === "active") return Promise.resolve(3);
      if (filter.status === "pending_approval") return Promise.resolve(1);
      return Promise.resolve(4);
    }
    return Promise.resolve(10);
  };

  User.find = (filter = {}) => {
    return createMockQuery([
      { _id: engEmployeeId, name: "Alice", email: "alice@vault.test", department: "Engineering", role: "employee", status: "active" },
    ]);
  };

  AccessRequest.countDocuments = (filter = {}) => {
    if (filter.status === "pending") return Promise.resolve(2);
    return Promise.resolve(0);
  };

  CredentialShare.countDocuments = (filter = {}) => {
    if (filter.status === "active") return Promise.resolve(5);
    return Promise.resolve(0);
  };

  Credential.find = (filter = {}) => createMockQuery([
    {
      _id: engCredId,
      credentialName: "Eng DB",
      category: "development_tools",
      department: "Engineering",
      passwordExpiresAt: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
    },
  ]);

  AuditLog.find = () => createMockQuery([
    { _id: new mongoose.Types.ObjectId(), action: "CREATE_CREDENTIAL", details: "Created DB", timestamp: new Date() },
  ]);

  const statsRes = await req("GET", "/api/dashboard/stats", null, engManagerToken);
  assert(statsRes.status === 200, "GET /api/dashboard/stats returns HTTP 200 for Manager");
  assert(
    statsRes.body.overview?.department === "Engineering",
    `Overview accurately returns Manager's assigned department 'Engineering' (got '${statsRes.body.overview?.department}')`
  );
  assert(
    statsRes.body.overview?.users === 4,
    `Overview returns department user count = 4 (got ${statsRes.body.overview?.users})`
  );
  assert(
    statsRes.body.overview?.activeShares === 5,
    `Overview returns department active shares count = 5 (got ${statsRes.body.overview?.activeShares})`
  );
  assert(
    statsRes.body.overview?.pendingRequests === 2,
    `Overview returns department pending requests count = 2 (got ${statsRes.body.overview?.pendingRequests})`
  );

  // ─────────────────────────────────────────────────────────────
  // SUITE 2: Employee Management (GET /api/auth/department-employees)
  // ─────────────────────────────────────────────────────────────
  console.log("\n--- Suite 2: Employee Management & Role Modification Protection ---");

  User.find = (filter = {}) => {
    const isEng = filter.department?.$regex
      ? filter.department.$regex.test("Engineering")
      : String(filter.department).includes("Engineering");
    if (isEng) {
      return createMockQuery([engEmployee]);
    }
    return createMockQuery([finEmployee]);
  };

  const deptEmpRes = await req("GET", "/api/auth/department-employees", null, engManagerToken);
  assert(deptEmpRes.status === 200, "GET /api/auth/department-employees returns HTTP 200 for Manager");
  assert(
    deptEmpRes.body.employees?.length === 1 && deptEmpRes.body.employees[0].department === "Engineering",
    "Manager sees only employees within their assigned department (Engineering)"
  );
  assert(
    deptEmpRes.body.employees[0].activeSharesCount === 5,
    "Department employee record includes activeSharesCount"
  );

  // Manager role modification attempt -> 403
  const roleChangeRes = await req(
    "PUT",
    `/api/auth/users/${engEmployeeId}/role`,
    { role: "manager" },
    engManagerToken
  );
  assert(
    roleChangeRes.status === 403,
    `Manager attempting to change employee role is rejected with HTTP 403 (got ${roleChangeRes.status})`
  );

  // ─────────────────────────────────────────────────────────────
  // SUITE 3: Access Request Center (GET & PUT)
  // ─────────────────────────────────────────────────────────────
  console.log("\n--- Suite 3: Access Request Center & Department Authorization ---");

  AccessRequest.find = () => createMockQuery([
    {
      _id: engRequestId,
      requesterId: engEmployee,
      resourceName: "Prod AWS",
      category: "development_tools",
      status: "pending",
    },
  ]);

  const accessReqsRes = await req("GET", "/api/credentials/access-requests", null, engManagerToken);
  assert(accessReqsRes.status === 200, "GET /api/credentials/access-requests returns HTTP 200 for Manager");
  assert(
    accessReqsRes.body.accessRequests.length === 1 && accessReqsRes.body.accessRequests[0].resourceName === "Prod AWS",
    "Manager receives access requests from employees in their department"
  );

  AccessRequest.findById = (id) => {
    const isEng = id.toString() === engRequestId.toString();
    return Promise.resolve({
      _id: id,
      requesterId: isEng ? engEmployeeId : finEmployeeId,
      resourceName: "Test Resource",
      status: "pending",
      save: function () { return Promise.resolve(this); },
    });
  };

  User.findById = (id) => {
    if (id?.toString() === engManagerId.toString()) return Promise.resolve(engManager);
    if (id?.toString() === finManagerId.toString()) return Promise.resolve(finManager);
    if (id?.toString() === engEmployeeId.toString()) return Promise.resolve(engEmployee);
    if (id?.toString() === finEmployeeId.toString()) return Promise.resolve(finEmployee);
    return Promise.resolve(null);
  };

  // Manager approves department employee's request
  const approveRes = await req(
    "PUT",
    `/api/credentials/access-requests/${engRequestId}`,
    { status: "approved", expiresInHours: 24, reviewNote: "Approved for sprint" },
    engManagerToken
  );
  assert(
    approveRes.status === 200,
    `Manager successfully approves department employee request (HTTP 200, got ${approveRes.status})`
  );
  assert(
    approveRes.body.accessRequest?.status === "approved",
    "Request status updated to 'approved'"
  );

  // Manager attempts to review another department's request -> 403
  const crossReviewRes = await req(
    "PUT",
    `/api/credentials/access-requests/${finRequestId}`,
    { status: "approved" },
    engManagerToken
  );
  assert(
    crossReviewRes.status === 403,
    `Manager reviewing another department's request is rejected with HTTP 403 (got ${crossReviewRes.status})`
  );

  // ─────────────────────────────────────────────────────────────
  // SUITE 4: Password Sharing & Revocation
  // ─────────────────────────────────────────────────────────────
  console.log("\n--- Suite 4: Password Sharing & Revocation ---");

  CredentialShare.find = () => createMockQuery([
    {
      _id: engShareId,
      credentialId: { _id: engCredId, credentialName: "Eng DB", department: "Engineering" },
      sharedWithUserId: engEmployee,
      sharedByUserId: engManager,
      department: "Engineering",
      permission: "request_reveal",
      status: "active",
    },
  ]);

  const sharesRes = await req("GET", "/api/credentials/department-shares", null, engManagerToken);
  assert(sharesRes.status === 200, "GET /api/credentials/department-shares returns HTTP 200 for Manager");
  assert(
    sharesRes.body.shares.length === 1 && sharesRes.body.shares[0].department === "Engineering",
    "Manager sees department sharing records"
  );

  // PATCH /api/credentials/shares/:id/revoke
  CredentialShare.findById = (id) => {
    const isEng = id.toString() === engShareId.toString();
    return Promise.resolve({
      _id: id,
      credentialId: isEng ? engCredId : finCredId,
      sharedWithUserId: isEng ? engEmployeeId : finEmployeeId,
      department: isEng ? "Engineering" : "Finance",
      status: "active",
      save: function () { return Promise.resolve(this); },
    });
  };

  Credential.updateOne = () => Promise.resolve({ modifiedCount: 1 });

  // Manager revokes own department share
  const revokeEngRes = await req(
    "PATCH",
    `/api/credentials/shares/${engShareId}/revoke`,
    null,
    engManagerToken
  );
  assert(
    revokeEngRes.status === 200,
    `Manager successfully revokes department credential share (HTTP 200, got ${revokeEngRes.status})`
  );
  assert(
    revokeEngRes.body.share?.status === "revoked",
    "Share status is updated to 'revoked'"
  );

  // Manager attempting to revoke another department share -> 403
  const crossRevokeRes = await req(
    "PATCH",
    `/api/credentials/shares/${finShareId}/revoke`,
    null,
    engManagerToken
  );
  assert(
    crossRevokeRes.status === 403,
    `Manager revoking another department share is blocked with HTTP 403 (got ${crossRevokeRes.status})`
  );

  // Employee attempting to revoke share -> 403
  const empRevokeRes = await req(
    "PATCH",
    `/api/credentials/shares/${engShareId}/revoke`,
    null,
    engEmployeeToken
  );
  assert(
    empRevokeRes.status === 403,
    `Employee attempting to revoke share is blocked with HTTP 403 (got ${empRevokeRes.status})`
  );

  // ─────────────────────────────────────────────────────────────
  // SUITE 5: Security Monitoring & Audit Trail
  // ─────────────────────────────────────────────────────────────
  console.log("\n--- Suite 5: Department Security Monitoring ---");

  AuditLog.countDocuments = () => Promise.resolve(1);
  AuditLog.find = () => createMockQuery([
    {
      _id: new mongoose.Types.ObjectId(),
      action: "VIEW_CREDENTIAL",
      userId: engEmployee,
      details: "Viewed metadata",
      result: "success",
      timestamp: new Date(),
    },
  ]);

  const deptAuditRes = await req("GET", "/api/audit-logs/department", null, engManagerToken);
  assert(deptAuditRes.status === 200, "GET /api/audit-logs/department returns HTTP 200 for Manager");
  assert(
    deptAuditRes.body.department === "Engineering",
    "Department audit logs returns manager's department scope"
  );
  assert(
    deptAuditRes.body.logs.length === 1,
    "Department audit logs returns department logs"
  );

  // Employee blocked from department audit log -> 403
  const empAuditRes = await req("GET", "/api/audit-logs/department", null, engEmployeeToken);
  assert(
    empAuditRes.status === 403,
    `Employee is blocked from department audit logs with HTTP 403 (got ${empAuditRes.status})`
  );

  console.log("\n=======================================================");
  console.log(`Results: ${passed} PASSED, ${failed} FAILED`);
  console.log("=======================================================\n");

  if (failed > 0) process.exitCode = 1;
  server.close();
}

runTests();
