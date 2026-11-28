/**
 * ─────────────────────────────────────────────────────────────────────────────
 * Unit Test Suite: Department Assignment & Consistency (Task 1)
 * ─────────────────────────────────────────────────────────────────────────────
 * Validates:
 * 1. Correct department assignment to user & manager
 * 2. Missing / non-existent department validation (HTTP 400)
 * 3. Single-manager association & stale manager cleanup across departments
 * 4. Active user counts in department metrics (excluding suspended/inactive)
 * 5. Manager department employee isolation
 * 6. Cross-department access denial and backend RBAC enforcement (HTTP 403)
 * ─────────────────────────────────────────────────────────────────────────────
 */

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret-for-department-assignment";

const express = require("express");
const http = require("http");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const { User, Department, Credential, AccessRequest, CredentialShare, AuditLog, Team } = require("../src/models");

const authRoute = require("../src/routes/auth");
const departmentRoute = require("../src/routes/department");
const dashboardRoute = require("../src/routes/dashboard");
const credentialRoute = require("../src/routes/credential");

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
  console.log("Department Assignment & Consistency Unit Test Suite");
  console.log("=======================================================\n");

  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoute);
  app.use("/api/departments", departmentRoute);
  app.use("/api/dashboard", dashboardRoute);
  app.use("/api/credentials", credentialRoute);

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

  // Stub logging and async operations to avoid Mongoose buffering timeouts
  AuditLog.create = () => Promise.resolve({});
  AccessRequest.create = () => Promise.resolve({});
  AccessRequest.updateMany = () => Promise.resolve({ modifiedCount: 0 });
  Credential.find = () => createMockQuery([]);
  Credential.updateMany = () => Promise.resolve({ modifiedCount: 0 });
  CredentialShare.countDocuments = () => Promise.resolve(0);

  const adminId = new mongoose.Types.ObjectId();
  const managerId = new mongoose.Types.ObjectId();
  const employeeId = new mongoose.Types.ObjectId();

  const engDeptId = new mongoose.Types.ObjectId();
  const opsDeptId = new mongoose.Types.ObjectId();

  const adminUser = {
    _id: adminId,
    name: "Admin User",
    email: "admin@company.vault",
    role: "admin",
    status: "active",
    department: "",
    save: function () { return Promise.resolve(this); },
  };

  const managerUser = {
    _id: managerId,
    name: "Manager User",
    email: "manager@company.vault",
    role: "manager",
    status: "active",
    department: "Operations",
    save: function () { return Promise.resolve(this); },
  };

  const employeeUser = {
    _id: employeeId,
    name: "Employee User",
    email: "employee@company.vault",
    role: "employee",
    status: "active",
    department: "Operations",
    save: function () { return Promise.resolve(this); },
  };

  const engDepartment = {
    _id: engDeptId,
    name: "Engineering",
    description: "Software engineering",
    managerId: null,
    createdBy: adminId,
    save: function () { return Promise.resolve(this); },
  };

  const opsDepartment = {
    _id: opsDeptId,
    name: "Operations",
    description: "Infrastructure and ops",
    managerId: managerId,
    createdBy: adminId,
    save: function () { return Promise.resolve(this); },
  };

  const adminToken = makeToken(adminUser);
  const managerToken = makeToken(managerUser);
  const employeeToken = makeToken(employeeUser);

  // ─────────────────────────────────────────────────────────────
  // SUITE 1: Correct Department Assignment & Validation
  // ─────────────────────────────────────────────────────────────
  console.log("--- Suite 1: Department Assignment Validation ---");

  User.findById = (id) => {
    if (id?.toString() === adminId.toString()) return Promise.resolve(adminUser);
    if (id?.toString() === managerId.toString()) return Promise.resolve(managerUser);
    if (id?.toString() === employeeId.toString()) return Promise.resolve(employeeUser);
    return Promise.resolve(null);
  };

  Department.findOne = (query) => {
    if (query?.name?.$regex && query.name.$regex.test("Engineering")) {
      return Promise.resolve(engDepartment);
    }
    if (query?.name?.$regex && query.name.$regex.test("Operations")) {
      return Promise.resolve(opsDepartment);
    }
    return Promise.resolve(null);
  };

  Department.findById = (id) => {
    if (id?.toString() === engDeptId.toString()) return createMockQuery(engDepartment);
    if (id?.toString() === opsDeptId.toString()) return createMockQuery(opsDepartment);
    return createMockQuery(null);
  };

  Department.updateMany = () => Promise.resolve({ modifiedCount: 1 });
  Department.updateOne = () => Promise.resolve({ modifiedCount: 1 });

  // 1. Assign existing department to employee -> HTTP 200
  const assignValidRes = await req(
    "PUT",
    `/api/auth/users/${employeeId}/department`,
    { department: "engineering" }, // lowercase input should resolve to canonical "Engineering"
    adminToken
  );
  assert(assignValidRes.status === 200, "Admin can assign user to an existing department (got 200)");
  assert(
    assignValidRes.body.user?.department === "Engineering",
    `Department name is canonicalized to official Department document name ('Engineering', got '${assignValidRes.body.user?.department}')`
  );

  // 2. Assign non-existent department to employee -> HTTP 400
  const assignInvalidRes = await req(
    "PUT",
    `/api/auth/users/${employeeId}/department`,
    { department: "NonExistentDept" },
    adminToken
  );
  assert(
    assignInvalidRes.status === 400,
    `Assigning non-existent department is rejected with HTTP 400 (got ${assignInvalidRes.status})`
  );

  // 3. Non-admin attempting to change department -> HTTP 403
  const empChangeRes = await req(
    "PUT",
    `/api/auth/users/${employeeId}/department`,
    { department: "Operations" },
    employeeToken
  );
  assert(empChangeRes.status === 403, `Non-admin cannot change departments (got ${empChangeRes.status})`);

  // ─────────────────────────────────────────────────────────────
  // SUITE 2: Manager Department Reassignment & Association Cleanup
  // ─────────────────────────────────────────────────────────────
  console.log("\n--- Suite 2: Manager Department Association Cleanup ---");

  let unassignedManagerCall = false;
  Department.updateMany = (filter) => {
    if (filter?.managerId) {
      unassignedManagerCall = true;
    }
    return Promise.resolve({ modifiedCount: 1 });
  };

  const assignMgrRes = await req(
    "PUT",
    `/api/departments/${engDeptId}/manager`,
    { managerId: managerId.toString() },
    adminToken
  );
  assert(assignMgrRes.status === 200, "Admin can assign manager to department (got 200)");
  assert(
    unassignedManagerCall,
    "Department.updateMany unassigns manager from previous departments to prevent duplicate manager links"
  );

  // ─────────────────────────────────────────────────────────────
  // SUITE 3: Active User Counts in Department Metrics
  // ─────────────────────────────────────────────────────────────
  console.log("\n--- Suite 3: Active User Counts in Department Metrics ---");

  Department.find = () => ({
    populate: () => ({
      populate: () => ({
        sort: () => ({
          lean: () => Promise.resolve([engDepartment, opsDepartment]),
        }),
      }),
      sort: () => ({
        lean: () => Promise.resolve([engDepartment, opsDepartment]),
      }),
    }),
  });

  let countedStatusFilter = null;
  User.countDocuments = (filter = {}) => {
    if (filter.department) {
      countedStatusFilter = filter.status;
      if (filter.department?.$regex?.test("Engineering")) return Promise.resolve(0);
      if (filter.department?.$regex?.test("Operations")) return Promise.resolve(2);
    }
    return Promise.resolve(2);
  };

  Credential.countDocuments = () => Promise.resolve(0);

  const deptsRes = await req("GET", "/api/departments", null, adminToken);
  assert(deptsRes.status === 200, "GET /api/departments returns HTTP 200");
  assert(
    countedStatusFilter === "active",
    "GET /api/departments calculates employeeCount filtering strictly by status: 'active'"
  );
  const engCount = deptsRes.body.departments?.find((d) => d.name === "Engineering")?.employeeCount;
  const opsCount = deptsRes.body.departments?.find((d) => d.name === "Operations")?.employeeCount;
  assert(engCount === 0, `Engineering reflects 0 active users (got ${engCount})`);
  assert(opsCount === 2, `Operations reflects 2 active users (got ${opsCount})`);

  // ─────────────────────────────────────────────────────────────
  // SUITE 4: Manager Department Scoping & Cross-Department Denial
  // ─────────────────────────────────────────────────────────────
  console.log("\n--- Suite 4: Manager Department Scoping & RBAC Denial ---");

  managerUser.department = "Operations";
  employeeUser.department = "Operations";

  User.find = (filter = {}) => {
    if (filter.department?.$regex?.test("Operations")) {
      return createMockQuery([employeeUser]);
    }
    return createMockQuery([]);
  };

  const deptEmpRes = await req("GET", "/api/auth/department-employees", null, managerToken);
  assert(deptEmpRes.status === 200, "GET /api/auth/department-employees returns HTTP 200");
  assert(
    deptEmpRes.body.employees?.length === 1 && deptEmpRes.body.employees[0].department === "Operations",
    "Manager sees only employees belonging to their assigned department (Operations)"
  );

  // Manager attempting to create a credential for a different department -> HTTP 403
  const crossDeptCredRes = await req(
    "POST",
    "/api/credentials",
    {
      credentialName: "Cross Dept DB",
      username: "admin_cross",
      password: "TestPassword123!",
      category: "database",
      department: "Engineering", // Manager is in Operations!
    },
    managerToken
  );
  assert(
    crossDeptCredRes.status === 403,
    `Manager creating credential for another department is blocked with HTTP 403 (got ${crossDeptCredRes.status})`
  );

  // Manager with no assigned department -> HTTP 403
  const unassignedMgr = {
    _id: new mongoose.Types.ObjectId(),
    name: "Unassigned Manager",
    email: "unassigned@company.vault",
    role: "manager",
    status: "active",
    department: "",
    save: function () { return Promise.resolve(this); },
  };
  User.findById = (id) => {
    if (id?.toString() === unassignedMgr._id.toString()) return Promise.resolve(unassignedMgr);
    return Promise.resolve(null);
  };
  Department.findOne = () => Promise.resolve(null);

  const unassignedMgrToken = makeToken(unassignedMgr);
  const unassignedCreateRes = await req(
    "POST",
    "/api/credentials",
    {
      credentialName: "No Dept DB",
      username: "admin_nodept",
      password: "TestPassword123!",
      category: "database",
    },
    unassignedMgrToken
  );
  assert(
    unassignedCreateRes.status === 403,
    `Manager without assigned department is blocked with HTTP 403 (got ${unassignedCreateRes.status})`
  );

  // ─────────────────────────────────────────────────────────────
  // SUITE 5: Task 2 — Manager Add Credential Specific Validations
  // ─────────────────────────────────────────────────────────────
  console.log("\n--- Suite 5: Manager Add Credential Minimal Fix Validations ---");

  let savedCredentialDoc = null;
  Credential.create = (doc) => {
    savedCredentialDoc = doc;
    return Promise.resolve({
      ...doc,
      _id: new mongoose.Types.ObjectId(),
      save: function () { return Promise.resolve(this); },
    });
  };

  const sampleTeamId = new mongoose.Types.ObjectId();
  Team.findById = (id) => {
    if (id?.toString() === sampleTeamId.toString()) {
      return Promise.resolve({
        _id: sampleTeamId,
        name: "Engineering Core Team",
        adminId: managerId,
        members: [managerId, employeeId],
      });
    }
    return Promise.resolve(null);
  };

  // Reset user lookup for manager and admin
  User.findById = (id) => {
    if (id?.toString() === adminId.toString()) return Promise.resolve(adminUser);
    if (id?.toString() === managerId.toString()) return Promise.resolve(managerUser);
    if (id?.toString() === employeeId.toString()) return Promise.resolve(employeeUser);
    return Promise.resolve(null);
  };

  // 1. Manager with Engineering department creates department-wide credential
  managerUser.department = "Engineering";
  const engManagerToken = makeToken(managerUser);

  const mgrValidCredRes = await req(
    "POST",
    "/api/credentials",
    {
      credentialName: "Engineering Staging DB",
      username: "eng_admin",
      password: "StrongPassword123!",
      category: "development_tools",
      accessLevel: "department",
    },
    engManagerToken
  );
  assert(mgrValidCredRes.status === 201, `Manager with Engineering department creates department credential (got ${mgrValidCredRes.status})`);
  assert(
    savedCredentialDoc?.department === "Engineering",
    `Credential is strictly bound to verified manager department 'Engineering' (saved: '${savedCredentialDoc?.department}')`
  );

  // 2. Manager cannot create credential with invalid access level "private" (HTTP 400)
  const mgrPrivateRes = await req(
    "POST",
    "/api/credentials",
    {
      credentialName: "Private Cred",
      username: "eng_admin",
      password: "StrongPassword123!",
      category: "development_tools",
      accessLevel: "private",
    },
    engManagerToken
  );
  assert(
    mgrPrivateRes.status === 400,
    `Manager credential creation with invalid access level 'private' returns HTTP 400 (got ${mgrPrivateRes.status})`
  );

  // 3. Manager cannot create credential for another department (Finance) -> HTTP 403
  const mgrFinanceRes = await req(
    "POST",
    "/api/credentials",
    {
      credentialName: "Finance Ledger",
      username: "eng_admin",
      password: "StrongPassword123!",
      category: "project_management",
      accessLevel: "department",
      department: "Finance",
    },
    engManagerToken
  );
  assert(
    mgrFinanceRes.status === 403,
    `Manager cannot create credentials for another department 'Finance' (got ${mgrFinanceRes.status})`
  );

  // 4. Team-based Manager workflow: Manager can specify a valid teamId -> HTTP 201
  const mgrTeamCredRes = await req(
    "POST",
    "/api/credentials",
    {
      credentialName: "Team Internal App",
      username: "team_admin",
      password: "StrongPassword123!",
      category: "internal_team_apps",
      accessLevel: "team_members",
      teamId: sampleTeamId.toString(),
    },
    engManagerToken
  );
  assert(
    mgrTeamCredRes.status === 201,
    `Manager can create team-scoped credential when specifying valid teamId (got ${mgrTeamCredRes.status})`
  );
  assert(
    savedCredentialDoc?.teamId?.toString() === sampleTeamId.toString(),
    `Team-scoped credential correctly records teamId`
  );

  // 5. Existing Admin credential creation continues passing (Admin can specify custom department)
  const adminCredRes = await req(
    "POST",
    "/api/credentials",
    {
      credentialName: "Global AWS Account",
      username: "root_admin",
      password: "StrongPassword123!",
      category: "cloud_aws",
      accessLevel: "company",
      department: "Infrastructure",
    },
    adminToken
  );
  assert(adminCredRes.status === 201, `Admin credential creation succeeds (got ${adminCredRes.status})`);
  assert(savedCredentialDoc?.department === "Infrastructure", `Admin can assign credential to custom department`);

  // 6. Existing Employee credential creation continues passing
  const empCredRes = await req(
    "POST",
    "/api/credentials",
    {
      credentialName: "Work Email Login",
      username: "john_emp",
      password: "StrongPassword123!",
      category: "company_email",
      accessLevel: "private",
    },
    employeeToken
  );
  assert(empCredRes.status === 201, `Employee credential creation succeeds (got ${empCredRes.status})`);
  assert(savedCredentialDoc?.accessLevel === "private", `Employee credential defaults/saves to private`);

  console.log("\n=======================================================");
  console.log(`Results: ${passed} PASSED, ${failed} FAILED`);
  console.log("=======================================================\n");

  if (failed > 0) process.exitCode = 1;
  server.close();
}

runTests();
