/**
 * ─────────────────────────────────────────────────────────────────────────────
 * Test Suite: Manager Add Credential Form & RBAC Validation
 * ─────────────────────────────────────────────────────────────────────────────
 * Validates:
 * 1. Role permissions configuration for Manager (accessLevel in fields, department first).
 * 2. Manager credential creation with default accessLevel: "department".
 * 3. Manager credential creation with permitted access levels (manager_only, team_members, selected_employees).
 * 4. Manager credential creation with invalid access levels (private, company) rejected (HTTP 400).
 * 5. Manager without assigned department blocked from credential creation (HTTP 403).
 * 6. Manager cross-department manipulation blocked (HTTP 403).
 * 7. Team selection validation (no synthetic strings like "dept_...", real Team ObjectIds or null).
 * 8. GET /api/teams returns real teams and manager's assigned department.
 * 9. Regression verification for Admin and Employee workflows.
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
const teamRoute = require("../src/routes/team");
const { User, Credential, Department, Team, AuditLog } = require("../src/models");
const { ROLE_PERMISSIONS, getAllowedAccessLevels } = require("../src/config/rolePermissions");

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
  console.log("Starting Manager Add Credential Form & RBAC Test Suite");
  console.log("=======================================================\n");

  try {
    await mongoose.connect(testUri);
    console.log("Connected to isolated test database:", mongoose.connection.name);

    // Setup express app
    const app = express();
    app.use(express.json());
    app.use("/api/credentials", credentialRoute);
    app.use("/api/teams", teamRoute);

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        console.log(`Test server running on ${baseUrl}\n`);
        resolve();
      });
    });

    // Clean test data
    await User.deleteMany({ email: { $regex: /@manager-form-test\.com$/ } });
    await Credential.deleteMany({ credentialName: { $regex: /Manager Form Test/ } });
    await Team.deleteMany({ name: { $regex: /Manager Form Team/ } });

    // Seed test users
    const passwordHash = await bcrypt.hash("Password123!", 10);

    const adminUser = await User.create({
      username: "admin_mgr_test",
      name: "Admin User",
      email: "admin@manager-form-test.com",
      password: passwordHash,
      role: "admin",
      status: "active",
      department: "Administration",
      isMfaEnabled: false,
    });

    const managerWithDept = await User.create({
      username: "eng_mgr_test",
      name: "Engineering Manager",
      email: "manager.eng@manager-form-test.com",
      password: passwordHash,
      role: "manager",
      status: "active",
      department: "Engineering",
      isMfaEnabled: false,
    });

    const managerWithoutDept = await User.create({
      username: "nodept_mgr_test",
      name: "Unassigned Manager",
      email: "manager.nodept@manager-form-test.com",
      password: passwordHash,
      role: "manager",
      status: "active",
      department: null,
      isMfaEnabled: false,
    });

    const employeeUser = await User.create({
      username: "emp_mgr_test",
      name: "Eng Employee",
      email: "employee@manager-form-test.com",
      password: passwordHash,
      role: "employee",
      status: "active",
      department: "Engineering",
      isMfaEnabled: false,
    });

    // Seed a team
    const testTeam = await Team.create({
      name: "Manager Form Team Core",
      adminId: managerWithDept._id,
      members: [employeeUser._id],
    });

    // Assign manager and employee to this team
    managerWithDept.teamId = testTeam._id;
    await managerWithDept.save();
    employeeUser.teamId = testTeam._id;
    await employeeUser.save();

    const otherTeam = await Team.create({
      name: "Manager Form Team Other",
      adminId: adminUser._id,
      members: [],
    });

    const adminToken = generateToken(adminUser);
    const managerToken = generateToken(managerWithDept);
    const noDeptManagerToken = generateToken(managerWithoutDept);
    const employeeToken = generateToken(employeeUser);

    // ─────────────────────────────────────────────────────────────
    // TEST SUITE 1: Role Permissions Configuration & API
    // ─────────────────────────────────────────────────────────────
    console.log("--- Suite 1: Role Permissions Configuration & API ---");

    assert(
      ROLE_PERMISSIONS.manager.fields.includes("accessLevel"),
      "ROLE_PERMISSIONS.manager.fields includes 'accessLevel'"
    );

    assert(
      ROLE_PERMISSIONS.manager.accessLevels[0].value === "department",
      "ROLE_PERMISSIONS.manager.accessLevels has 'department' as primary/first option"
    );

    const managerAllowedLevels = getAllowedAccessLevels("manager");
    assert(
      managerAllowedLevels.includes("department") &&
      managerAllowedLevels.includes("manager_only") &&
      managerAllowedLevels.includes("team_members") &&
      managerAllowedLevels.includes("selected_employees"),
      "getAllowedAccessLevels('manager') returns department, manager_only, team_members, selected_employees"
    );

    assert(
      !managerAllowedLevels.includes("private") && !managerAllowedLevels.includes("company"),
      "Manager allowed access levels does NOT include 'private' or 'company'"
    );

    const permsRes = await req("GET", "/api/credentials/permissions", null, managerToken);
    assert(permsRes.status === 200, "GET /api/credentials/permissions returns HTTP 200 for Manager");
    assert(
      permsRes.body.permissions.fields.includes("accessLevel"),
      "Permissions API returns 'accessLevel' in fields for Manager"
    );
    assert(
      permsRes.body.permissions.accessLevels[0].value === "department",
      "Permissions API returns 'department' as first accessLevel for Manager"
    );

    // ─────────────────────────────────────────────────────────────
    // TEST SUITE 2: Manager Credential Creation with Default Access Level
    // ─────────────────────────────────────────────────────────────
    console.log("\n--- Suite 2: Default Access Level for Manager ---");

    const defaultCreateRes = await req(
      "POST",
      "/api/credentials",
      {
        credentialName: "Manager Form Test Default",
        username: "eng_mgr_default",
        password: "SecretPassword123!",
        category: "development_tools",
      },
      managerToken
    );

    assert(
      defaultCreateRes.status === 201,
      `Manager credential creation without accessLevel succeeds with HTTP 201 (got ${defaultCreateRes.status})`
    );
    assert(
      defaultCreateRes.body.credential?.accessLevel === "department",
      `Credential accessLevel defaulted to 'department' (got '${defaultCreateRes.body.credential?.accessLevel}')`
    );
    assert(
      defaultCreateRes.body.credential?.department === "Engineering",
      `Credential department correctly set to Manager's assigned department 'Engineering'`
    );

    // ─────────────────────────────────────────────────────────────
    // TEST SUITE 3: Permitted Access Levels for Manager
    // ─────────────────────────────────────────────────────────────
    console.log("\n--- Suite 3: Permitted Access Levels for Manager ---");

    for (const level of ["manager_only", "team_members", "selected_employees", "department"]) {
      const res = await req(
        "POST",
        "/api/credentials",
        {
          credentialName: `Manager Form Test ${level}`,
          username: `mgr_${level}`,
          password: "SecretPassword123!",
          category: "project_management",
          accessLevel: level,
        },
        managerToken
      );

      assert(
        res.status === 201,
        `Manager can create credential with permitted accessLevel '${level}' (HTTP 201)`
      );
      assert(
        res.body.credential?.accessLevel === level,
        `Created credential accurately persisted accessLevel '${level}'`
      );
    }

    // ─────────────────────────────────────────────────────────────
    // TEST SUITE 4: Invalid Access Levels Rejected
    // ─────────────────────────────────────────────────────────────
    console.log("\n--- Suite 4: Invalid Access Levels Rejected (HTTP 400) ---");

    const privateRes = await req(
      "POST",
      "/api/credentials",
      {
        credentialName: "Manager Form Test Private Reject",
        username: "mgr_private",
        password: "SecretPassword123!",
        category: "development_tools",
        accessLevel: "private",
      },
      managerToken
    );

    assert(
      privateRes.status === 400,
      `Manager attempting accessLevel 'private' is rejected with HTTP 400 (got ${privateRes.status})`
    );
    assert(
      privateRes.body.message?.includes("Access level \"private\" is not available for your role"),
      `Rejection message clearly states access level 'private' is not available`
    );

    const companyRes = await req(
      "POST",
      "/api/credentials",
      {
        credentialName: "Manager Form Test Company Reject",
        username: "mgr_company",
        password: "SecretPassword123!",
        category: "development_tools",
        accessLevel: "company",
      },
      managerToken
    );

    assert(
      companyRes.status === 400,
      `Manager attempting accessLevel 'company' is rejected with HTTP 400 (got ${companyRes.status})`
    );

    // ─────────────────────────────────────────────────────────────
    // TEST SUITE 5: Manager Without Assigned Department Blocked (HTTP 403)
    // ─────────────────────────────────────────────────────────────
    console.log("\n--- Suite 5: Manager Without Assigned Department Blocked ---");

    const noDeptRes = await req(
      "POST",
      "/api/credentials",
      {
        credentialName: "Manager Form Test No Dept",
        username: "mgr_nodept",
        password: "SecretPassword123!",
        category: "development_tools",
      },
      noDeptManagerToken
    );

    assert(
      noDeptRes.status === 403,
      `Manager without assigned department is blocked with HTTP 403 (got ${noDeptRes.status})`
    );
    assert(
      noDeptRes.body.message?.includes("You must have an assigned department to create credentials"),
      `Clear error message returned: '${noDeptRes.body.message}'`
    );

    // ─────────────────────────────────────────────────────────────
    // TEST SUITE 6: Cross-Department Manipulation Blocked (HTTP 403)
    // ─────────────────────────────────────────────────────────────
    console.log("\n--- Suite 6: Cross-Department Manipulation Blocked ---");

    const crossDeptRes = await req(
      "POST",
      "/api/credentials",
      {
        credentialName: "Manager Form Test Cross Dept",
        username: "mgr_cross",
        password: "SecretPassword123!",
        category: "development_tools",
        department: "Finance", // Engineering manager tries to create in Finance
      },
      managerToken
    );

    assert(
      crossDeptRes.status === 403,
      `Manager attempting cross-department creation is blocked with HTTP 403 (got ${crossDeptRes.status})`
    );
    assert(
      crossDeptRes.body.message?.includes("You can only create credentials within your assigned department"),
      `Clear cross-department message returned: '${crossDeptRes.body.message}'`
    );

    // ─────────────────────────────────────────────────────────────
    // TEST SUITE 7: Team ID Validation & No Synthetic IDs
    // ─────────────────────────────────────────────────────────────
    console.log("\n--- Suite 7: Team ID Validation & Safety ---");

    // 1. Synthetic ID string (e.g. "dept_" + user._id) must be rejected with 400
    const syntheticIdRes = await req(
      "POST",
      "/api/credentials",
      {
        credentialName: "Manager Form Test Synthetic Team",
        username: "mgr_synth",
        password: "SecretPassword123!",
        category: "development_tools",
        teamId: "dept_" + managerWithDept._id,
      },
      managerToken
    );

    assert(
      syntheticIdRes.status === 400,
      `Synthetic team ID 'dept_...' is rejected with HTTP 400 (got ${syntheticIdRes.status})`
    );
    assert(
      syntheticIdRes.body.message?.includes("Invalid team ID format"),
      `Error confirms invalid team ID format without Mongoose CastError`
    );

    // 2. Non-existent valid ObjectId must be rejected with 400
    const nonExistentTeamId = new mongoose.Types.ObjectId();
    const nonExistentRes = await req(
      "POST",
      "/api/credentials",
      {
        credentialName: "Manager Form Test Nonexistent Team",
        username: "mgr_nonexist",
        password: "SecretPassword123!",
        category: "development_tools",
        teamId: nonExistentTeamId.toString(),
      },
      managerToken
    );

    assert(
      nonExistentRes.status === 400,
      `Non-existent valid ObjectId team is rejected with HTTP 400 (got ${nonExistentRes.status})`
    );

    // 3. Team belonging to another manager/admin must be rejected with 403
    const unauthorizedTeamRes = await req(
      "POST",
      "/api/credentials",
      {
        credentialName: "Manager Form Test Other Team",
        username: "mgr_other_team",
        password: "SecretPassword123!",
        category: "development_tools",
        teamId: otherTeam._id.toString(),
      },
      managerToken
    );

    assert(
      unauthorizedTeamRes.status === 403,
      `Unauthorized team selection is rejected with HTTP 403 (got ${unauthorizedTeamRes.status})`
    );

    // 4. Valid team belonging to manager succeeds
    const validTeamRes = await req(
      "POST",
      "/api/credentials",
      {
        credentialName: "Manager Form Test Valid Team",
        username: "mgr_valid_team",
        password: "SecretPassword123!",
        category: "development_tools",
        teamId: testTeam._id.toString(),
      },
      managerToken
    );

    assert(
      validTeamRes.status === 201,
      `Valid team belonging to Manager succeeds with HTTP 201 (got ${validTeamRes.status})`
    );
    assert(
      validTeamRes.body.credential?.teamId?.toString() === testTeam._id.toString(),
      `Credential correctly linked to testTeam._id`
    );

    // 5. Empty string or null teamId succeeds (Department-wide)
    const deptWideRes = await req(
      "POST",
      "/api/credentials",
      {
        credentialName: "Manager Form Test Dept Wide",
        username: "mgr_dept_wide",
        password: "SecretPassword123!",
        category: "development_tools",
        teamId: "",
      },
      managerToken
    );

    assert(
      deptWideRes.status === 201,
      `Department-wide selection (teamId: "") succeeds with HTTP 201 (got ${deptWideRes.status})`
    );
    assert(
      deptWideRes.body.credential?.teamId === null,
      `Department-wide credential has teamId: null in database`
    );

    // ─────────────────────────────────────────────────────────────
    // TEST SUITE 8: GET /api/teams Integration
    // ─────────────────────────────────────────────────────────────
    console.log("\n--- Suite 8: GET /api/teams Integration ---");

    const teamsRes = await req("GET", "/api/teams", null, managerToken);
    assert(teamsRes.status === 200, "GET /api/teams returns HTTP 200 for Manager");
    assert(
      Array.isArray(teamsRes.body.teams),
      "GET /api/teams returns teams array"
    );
    assert(
      teamsRes.body.department === "Engineering",
      `GET /api/teams returns manager's department 'Engineering' (got '${teamsRes.body.department}')`
    );
    assert(
      teamsRes.body.teams.some((t) => t._id.toString() === testTeam._id.toString()),
      "Manager can see testTeam in GET /api/teams"
    );

    // Manager with no team
    const noDeptTeamsRes = await req("GET", "/api/teams", null, noDeptManagerToken);
    assert(noDeptTeamsRes.status === 200, "GET /api/teams returns HTTP 200 for unassigned Manager");
    assert(
      Array.isArray(noDeptTeamsRes.body.teams) && noDeptTeamsRes.body.teams.length === 0,
      "Manager without teams receives empty array []"
    );
    assert(
      noDeptTeamsRes.body.department === null,
      "Unassigned manager returns department: null"
    );

    // ─────────────────────────────────────────────────────────────
    // TEST SUITE 9: Regression Verification for Admin and Employee
    // ─────────────────────────────────────────────────────────────
    console.log("\n--- Suite 9: Regression Verification for Admin & Employee ---");

    // Admin creates credential with company access level
    const adminCreateRes = await req(
      "POST",
      "/api/credentials",
      {
        credentialName: "Manager Form Test Admin Cred",
        username: "admin_user",
        password: "AdminPassword123!",
        category: "admin_account",
        accessLevel: "company",
        department: "Executive",
      },
      adminToken
    );

    assert(
      adminCreateRes.status === 201,
      `Admin can create credential with company accessLevel (HTTP 201, got ${adminCreateRes.status})`
    );
    assert(
      adminCreateRes.body.credential?.accessLevel === "company",
      "Admin credential has accessLevel 'company'"
    );

    // Employee creates credential with private access level
    const employeeCreateRes = await req(
      "POST",
      "/api/credentials",
      {
        credentialName: "Manager Form Test Employee Cred",
        username: "emp_user",
        password: "EmpPassword123!",
        category: "company_email",
        accessLevel: "private",
      },
      employeeToken
    );

    assert(
      employeeCreateRes.status === 201,
      `Employee can create credential with private accessLevel (HTTP 201, got ${employeeCreateRes.status})`
    );

    // Employee cannot access GET /api/teams
    const employeeTeamsRes = await req("GET", "/api/teams", null, employeeToken);
    assert(
      employeeTeamsRes.status === 403,
      `Employee blocked from GET /api/teams with HTTP 403 (got ${employeeTeamsRes.status})`
    );

    // Clean up test data
    await User.deleteMany({ email: { $regex: /@manager-form-test\.com$/ } });
    await Credential.deleteMany({ credentialName: { $regex: /Manager Form Test/ } });
    await Team.deleteMany({ name: { $regex: /Manager Form Team/ } });

    console.log("\n=======================================================");
    console.log(`Results: ${passed} PASSED, ${failed} FAILED`);
    console.log("=======================================================\n");

    if (failed > 0) {
      process.exitCode = 1;
    }
  } catch (err) {
    console.error("Test execution error:", err);
    process.exitCode = 1;
  } finally {
    if (server) {
      server.close();
    }
    await mongoose.disconnect();
  }
}

runTests();
