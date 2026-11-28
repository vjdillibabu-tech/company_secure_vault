/**
 * ────────────────────────────────────────────────────────────────
 * Phase 4: Admin Dashboard & Department Management Test Suite
 * ────────────────────────────────────────────────────────────────
 * Verifies Step 1 & Step 2 implementation:
 * 1. Department Model & Admin-only Department APIs:
 *    - Non-admin (Employee, Manager) blocked with HTTP 403.
 *    - Admin can create, list, view, and update departments.
 *    - Department name uniqueness and input validation.
 * 2. Manager Assignment:
 *    - Reject assigning non-manager/non-admin users as Department Head.
 *    - Assigning valid Manager succeeds and updates manager's department.
 *    - Unassigning manager succeeds.
 * 3. Department Deletion Safety:
 *    - Prevent deleting department with active employees/credentials.
 *    - Deleting with safe reassignment transfers employees & credentials.
 * 4. User Lifecycle Management:
 *    - Admin approves pending manager signup -> active manager.
 *    - Admin rejects user registration -> rejected status.
 *    - Admin self-deletion is blocked.
 *    - Admin can delete managed users (unassigns from credentials/departments).
 * 5. Enhanced Dashboard Stats:
 *    - Admin receives enriched overview (departments, pendingApprovals, pendingRequests).
 *    - Employee receives role-scoped stats without company-wide breakdown.
 * 6. Audit Trail & Data Security:
 *    - Every administrative action generates an AuditLog entry.
 *    - No passwords, keys, or ciphertexts exposed in responses.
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

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const connectDB = require("../src/config/db");
const authRoute = require("../src/routes/auth");
const departmentRoute = require("../src/routes/department");
const dashboardRoute = require("../src/routes/dashboard");
const auditLogRoute = require("../src/routes/auditLog");
const { User, Department, Credential, AccessRequest, AuditLog } = require("../src/models");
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
  console.log(" Running Phase 4: Admin Dashboard & Department Tests");
  console.log("=======================================================\n");

  await connectDB();

  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoute);
  app.use("/api/departments", departmentRoute);
  app.use("/api/dashboard", dashboardRoute);
  app.use("/api/audit-logs", auditLogRoute);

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

  // Seed test users
  const adminUser = await User.create({
    name: "Phase4 Admin",
    username: `p4_admin_${timestamp}`,
    email: `p4_admin_${timestamp}@vault.com`,
    password: await bcrypt.hash("AdminPass123!", 10),
    role: "admin",
    status: "active",
    department: "Executive",
  });

  const managerUser = await User.create({
    name: "Phase4 Manager",
    username: `p4_mgr_${timestamp}`,
    email: `p4_mgr_${timestamp}@vault.com`,
    password: await bcrypt.hash("ManagerPass123!", 10),
    role: "manager",
    status: "active",
    department: "Operations",
  });

  const employeeUser = await User.create({
    name: "Phase4 Employee",
    username: `p4_emp_${timestamp}`,
    email: `p4_emp_${timestamp}@vault.com`,
    password: await bcrypt.hash("EmpPass123!", 10),
    role: "employee",
    status: "active",
    department: "Operations",
  });

  const pendingUser = await User.create({
    name: "Pending Candidate",
    username: `p4_pending_${timestamp}`,
    email: `p4_pending_${timestamp}@vault.com`,
    password: await bcrypt.hash("CandidatePass123!", 10),
    role: "employee",
    requestedRole: "manager",
    status: "pending_approval",
    department: "Security",
  });

  const adminToken = createToken(adminUser._id.toString(), adminUser.email, "admin");
  const managerToken = createToken(managerUser._id.toString(), managerUser.email, "manager");
  const employeeToken = createToken(employeeUser._id.toString(), employeeUser.email, "employee");

  let createdDeptId = null;
  const deptName = `SecOps_${timestamp}`;
  const targetDeptName = `Target_${timestamp}`;

  try {
    // ──────────────────────────────────────────────
    // TEST GROUP 1: Department API Authorization
    // ──────────────────────────────────────────────
    console.log("--- TEST GROUP 1: Department API Authorization ---");
    {
      const empGet = await req("GET", "/api/departments", null, employeeToken);
      assert(empGet.status === 403, "Employee is denied access to GET /api/departments (got 403)");

      const mgrPost = await req("POST", "/api/departments", { name: "Unauthorized" }, managerToken);
      assert(mgrPost.status === 403, "Manager is denied access to POST /api/departments (got 403)");

      const adminGet = await req("GET", "/api/departments", null, adminToken);
      assert(adminGet.status === 200, "Admin successfully accesses GET /api/departments (got 200)");
      assert(Array.isArray(adminGet.data.departments), "Response returns departments array");
    }

    // ──────────────────────────────────────────────
    // TEST GROUP 2: Department Creation & Validation
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 2: Department Creation & Validation ---");
    {
      const emptyNameRes = await req("POST", "/api/departments", { name: "   " }, adminToken);
      assert(emptyNameRes.status === 400, "Empty department name is rejected with HTTP 400");

      const createRes = await req(
        "POST",
        "/api/departments",
        {
          name: deptName,
          description: "Security Operations Department",
        },
        adminToken
      );
      assert(createRes.status === 201, `Admin creates department "${deptName}" successfully (got 201)`);
      assert(createRes.data.department?.name === deptName, "Created department matches requested name");
      createdDeptId = createRes.data.department?._id;

      const dupRes = await req(
        "POST",
        "/api/departments",
        { name: deptName.toLowerCase(), description: "Duplicate" },
        adminToken
      );
      assert(dupRes.status === 400, "Duplicate department name is rejected with HTTP 400");

      // Create target department for reassignment test
      const targetCreate = await req(
        "POST",
        "/api/departments",
        { name: targetDeptName, description: "Reassignment Destination" },
        adminToken
      );
      assert(targetCreate.status === 201, `Target department "${targetDeptName}" created successfully`);
    }

    // ──────────────────────────────────────────────
    // TEST GROUP 3: Department Details, Update & Counts
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 3: Department Details, Update & Counts ---");
    {
      const detailRes = await req("GET", `/api/departments/${createdDeptId}`, null, adminToken);
      assert(detailRes.status === 200, "Fetch department details by ID returns HTTP 200");
      assert(detailRes.data.department?._id === createdDeptId, "Detail returns correct department ID");
      assert(Array.isArray(detailRes.data.members), "Detail returns members array");
      assert(Array.isArray(detailRes.data.credentials), "Detail returns credentials array");

      const updateRes = await req(
        "PUT",
        `/api/departments/${createdDeptId}`,
        { description: "Updated SecOps Description" },
        adminToken
      );
      assert(updateRes.status === 200, "Update department description returns HTTP 200");
      assert(
        updateRes.data.department?.description === "Updated SecOps Description",
        "Description successfully updated"
      );
    }

    // ──────────────────────────────────────────────
    // TEST GROUP 4: Department Manager Assignment
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 4: Department Manager Assignment ---");
    {
      // Attempt to assign employee as manager
      const invalidAssign = await req(
        "PUT",
        `/api/departments/${createdDeptId}/manager`,
        { managerId: employeeUser._id.toString() },
        adminToken
      );
      assert(invalidAssign.status === 400, "Assigning employee as Department Head is rejected with HTTP 400");

      // Assign valid manager
      const validAssign = await req(
        "PUT",
        `/api/departments/${createdDeptId}/manager`,
        { managerId: managerUser._id.toString() },
        adminToken
      );
      assert(validAssign.status === 200, "Assigning valid Manager to department returns HTTP 200");
      assert(
        validAssign.data.department?.managerId?._id === managerUser._id.toString(),
        "Department managerId updated to manager user ID"
      );

      // Verify manager's user record department was updated
      const updatedManagerUser = await User.findById(managerUser._id);
      assert(
        updatedManagerUser.department === deptName,
        `Manager user department updated to "${deptName}"`
      );

      // Unassign manager
      const unassignRes = await req(
        "PUT",
        `/api/departments/${createdDeptId}/manager`,
        { managerId: null },
        adminToken
      );
      assert(unassignRes.status === 200, "Unassigning manager returns HTTP 200");
      assert(unassignRes.data.department?.managerId === null, "Department managerId is now null");
    }

    // ──────────────────────────────────────────────
    // TEST GROUP 5: Department Deletion Safety Checks
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 5: Department Deletion Safety Checks ---");
    {
      // Assign employee and credential to department
      await User.findByIdAndUpdate(employeeUser._id, { department: deptName });
      const testCred = await Credential.create({
        credentialName: `SecOps Cred ${timestamp}`,
        siteName: `SecOps Cred ${timestamp}`,
        username: "admin_user",
        encryptedPassword: encrypt("TestPassword123!"),
        category: "internal_portal",
        department: deptName,
        addedBy: adminUser._id,
        addedByRole: "admin",
        accessLevel: "department",
      });

      // Attempt to delete without reassignment (Must Fail)
      const blockedDelete = await req("DELETE", `/api/departments/${createdDeptId}`, {}, adminToken);
      assert(blockedDelete.status === 400, "Deleting department with active employees/credentials is blocked with HTTP 400");
      assert(blockedDelete.data.hasActiveResources === true, "Response indicates active resources exist");

      // Delete with safe reassignment to target department
      const safeDelete = await req(
        "DELETE",
        `/api/departments/${createdDeptId}`,
        { reassignTo: targetDeptName },
        adminToken
      );
      assert(safeDelete.status === 200, `Safe delete with reassignment to "${targetDeptName}" returns HTTP 200`);

      // Verify employee was reassigned
      const reassignedEmp = await User.findById(employeeUser._id);
      assert(
        reassignedEmp.department === targetDeptName,
        `Employee was automatically reassigned to "${targetDeptName}"`
      );

      // Verify credential was reassigned
      const reassignedCred = await Credential.findById(testCred._id);
      assert(
        reassignedCred.department === targetDeptName,
        `Credential was automatically reassigned to "${targetDeptName}"`
      );

      // Verify department was removed
      const deptCheck = await Department.findById(createdDeptId);
      assert(deptCheck === null, "Original department document was deleted from MongoDB");
    }

    // ──────────────────────────────────────────────
    // TEST GROUP 6: User Approval, Rejection & Deletion
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 6: User Approval, Rejection & Deletion ---");
    {
      // 1. Non-admin blocked
      const empApprove = await req("POST", `/api/auth/users/${pendingUser._id}/approve`, {}, employeeToken);
      assert(empApprove.status === 403, "Non-admin cannot approve user signup (got 403)");

      // 2. Admin approves pending candidate
      const adminApprove = await req("POST", `/api/auth/users/${pendingUser._id}/approve`, {}, adminToken);
      assert(adminApprove.status === 200, "Admin approves pending signup with HTTP 200");
      assert(adminApprove.data.user?.role === "manager", "User role is updated to requested 'manager'");
      assert(adminApprove.data.user?.status === "active", "User status is now 'active'");

      // 3. Admin rejects a user
      const testRejectUser = await User.create({
        name: "Reject Candidate",
        username: `p4_reject_${timestamp}`,
        email: `p4_reject_${timestamp}@vault.com`,
        password: await bcrypt.hash("Pass123!", 10),
        role: "employee",
        status: "pending_approval",
      });

      const rejectRes = await req(
        "POST",
        `/api/auth/users/${testRejectUser._id}/reject`,
        { reason: "Incomplete verification" },
        adminToken
      );
      assert(rejectRes.status === 200, "Admin rejects user signup with HTTP 200");
      assert(rejectRes.data.user?.status === "rejected", "User status updated to 'rejected'");

      // 4. Admin self-deletion block
      const selfDelete = await req("DELETE", `/api/auth/users/${adminUser._id}`, null, adminToken);
      assert(selfDelete.status === 400, "Admin attempting self-deletion is blocked with HTTP 400");

      // 5. Admin deletes user
      const deleteUserRes = await req("DELETE", `/api/auth/users/${testRejectUser._id}`, null, adminToken);
      assert(deleteUserRes.status === 200, "Admin deletes user with HTTP 200");
      const deletedCheck = await User.findById(testRejectUser._id);
      assert(deletedCheck === null, "User successfully removed from MongoDB");
    }

    // ──────────────────────────────────────────────
    // TEST GROUP 7: Enhanced Dashboard Statistics
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 7: Enhanced Dashboard Statistics ---");
    {
      const adminStats = await req("GET", "/api/dashboard/stats", null, adminToken);
      assert(adminStats.status === 200, "GET /api/dashboard/stats returns HTTP 200 for Admin");
      assert(typeof adminStats.data.overview?.users === "number", "Overview contains total users count");
      assert(typeof adminStats.data.overview?.departments === "number", "Overview contains total departments count");
      assert(typeof adminStats.data.overview?.pendingApprovals === "number", "Overview contains pendingApprovals count");
      assert(typeof adminStats.data.overview?.pendingRequests === "number", "Overview contains pendingRequests count");
      assert(Array.isArray(adminStats.data.departmentsSummary), "Admin receives departmentsSummary array");

      const empStats = await req("GET", "/api/dashboard/stats", null, employeeToken);
      assert(empStats.status === 200, "GET /api/dashboard/stats returns HTTP 200 for Employee");
      assert(empStats.data.isAdmin === false, "Employee isAdmin is false");
    }

    // ──────────────────────────────────────────────
    // TEST GROUP 8: Audit Logging & Security Zero-Leakage
    // ──────────────────────────────────────────────
    console.log("\n--- TEST GROUP 8: Audit Trail & Zero Leakage ---");
    {
      const auditRes = await req("GET", "/api/audit-logs?limit=20", null, adminToken);
      assert(auditRes.status === 200, "GET /api/audit-logs returns HTTP 200");
      const actions = (auditRes.data.logs || []).map((l) => l.action);
      assert(actions.includes("CREATE_DEPARTMENT"), "AuditLog recorded CREATE_DEPARTMENT event");
      assert(actions.includes("DELETE_DEPARTMENT"), "AuditLog recorded DELETE_DEPARTMENT event");
      assert(actions.includes("DELETE_USER"), "AuditLog recorded DELETE_USER event");

      // Zero-leakage check on department list endpoint
      const deptList = await req("GET", "/api/departments", null, adminToken);
      const jsonStr = JSON.stringify(deptList.data);
      assert(!jsonStr.includes("encryptedPassword"), "Department APIs NEVER expose encryptedPassword");
      assert(!jsonStr.includes("passwordRevealOTP"), "Department APIs NEVER expose OTP fields");
    }
  } finally {
    // Clean up seeded test records
    await User.deleteMany({
      email: { $in: [adminUser.email, managerUser.email, employeeUser.email, pendingUser.email] },
    });
    await Department.deleteMany({ name: { $in: [deptName, targetDeptName] } });
    await Credential.deleteMany({ title: { $regex: new RegExp(`SecOps Cred ${timestamp}`) } });
    await AuditLog.deleteMany({ userId: adminUser._id });

    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }

  console.log("\n=======================================================");
  console.log(` Phase 4 Test Results: ${passed} PASSED, ${failed} FAILED`);
  console.log("=======================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
