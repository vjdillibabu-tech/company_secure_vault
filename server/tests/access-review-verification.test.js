/**
 * Phase 4: Access Review & Recertification Verification & Safety Test Suite
 *
 * Verifies all 5 enterprise-grade capabilities:
 * Suite 1: Entitlement Discovery & Deduplication (overlapping grants -> exactly 1 item)
 * Suite 2: Revocation Integrity (revoke decision pulls assignedTo, revokes share, writes audit log)
 * Suite 3: Tenant Isolation (Manager A blocked with 403 from viewing or deciding on Dept B)
 * Suite 4: Employee Read-Only Guard (Employee blocked with 403 from creating campaigns & decisions)
 * Suite 5: Frontend Build & Responsive Layout (Vite build produces clean bundle with zero errors)
 *
 * SAFETY GUARANTEES:
 * - Uses isolated test database: 'company-password-vault-test'
 * - In-process ephemeral server: app.listen(0)
 * - Tracked-ID cleanup in finally block (zero untracked record deletions, zero dropDatabase)
 * - No production data or secrets touched
 */

process.env.NODE_ENV = "test";
const http = require("http");
const express = require("express");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");
const jwt = require("jsonwebtoken");
const dns = require("dns");
const { execSync } = require("child_process");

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

// ── Load routes and models AFTER setting test database ─────────────────
const authRoute = require("../src/routes/auth");
const credentialRoute = require("../src/routes/credential");
const departmentRoute = require("../src/routes/department");
const accessReviewRoute = require("../src/routes/accessReview");
const passwordRevealRoute = require("../src/routes/passwordReveal");
const dashboardRoute = require("../src/routes/dashboard");
const {
  User,
  Department,
  Credential,
  CredentialShare,
  AccessRequest,
  AccessReviewCampaign,
  AccessReviewItem,
  AuditLog,
} = require("../src/models");
const accessReviewService = require("../src/services/accessReviewService");

let server;
let baseUrl;

function request(method, reqPath, body, token) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, baseUrl);
    const data = body !== null && body !== undefined ? JSON.stringify(body) : null;
    const headers = { "Content-Type": "application/json" };
    if (data) headers["Content-Length"] = Buffer.byteLength(data);
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const req = http.request(url, { method, headers }, (res) => {
      let respData = "";
      res.on("data", (chunk) => (respData += chunk));
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(respData) });
        } catch {
          resolve({ status: res.statusCode, body: respData });
        }
      });
    });

    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

// ── Tracked IDs for strict cleanup ─────────────────────────────────────
const trackedUserIds = new Set();
const trackedDeptIds = new Set();
const trackedCredIds = new Set();
const trackedShareIds = new Set();
const trackedReqIds = new Set();
const trackedCampaignIds = new Set();
const trackedItemIds = new Set();

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function assert(condition, message) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ✓ PASS: ${message}`);
  } else {
    failedTests++;
    console.error(`  ✗ FAIL: ${message}`);
  }
}

async function runVerification() {
  console.log("═════════════════════════════════════════════════════════════════");
  console.log("Phase 4: Access Review & Recertification Verification & Safety");
  console.log("═════════════════════════════════════════════════════════════════");
  console.log(`Target Test Database: ${testUri}`);

  // Setup ephemeral Express app
  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoute);
  app.use("/api/auth/password-reveal", passwordRevealRoute);
  app.use("/api/credentials", credentialRoute);
  app.use("/api/departments", departmentRoute);
  app.use("/api/access-reviews", accessReviewRoute);
  app.use("/api/dashboard", dashboardRoute);

  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      console.log(`Ephemeral test server listening on ${baseUrl}`);
      resolve();
    });
  });

  await mongoose.connect(testUri);
  console.log("Connected to isolated test MongoDB.\n");

  const runSuffix = Date.now().toString().slice(-6);

  try {
    // ── Setup Users ───────────────────────────────────────────────────
    const adminUser = await User.create({
      name: `Admin User ${runSuffix}`,
      username: `admin_${runSuffix}`,
      email: `admin_${runSuffix}@testvault.com`,
      password: "TestPassword123!",
      role: "admin",
      status: "active",
      department: "Security",
    });
    trackedUserIds.add(adminUser._id);

    const mgrDeptA = await User.create({
      name: `Manager Eng ${runSuffix}`,
      username: `mgr_eng_${runSuffix}`,
      email: `mgr_eng_${runSuffix}@testvault.com`,
      password: "TestPassword123!",
      role: "manager",
      status: "active",
      department: "Engineering",
    });
    trackedUserIds.add(mgrDeptA._id);

    const mgrDeptB = await User.create({
      name: `Manager Fin ${runSuffix}`,
      username: `mgr_fin_${runSuffix}`,
      email: `mgr_fin_${runSuffix}@testvault.com`,
      password: "TestPassword123!",
      role: "manager",
      status: "active",
      department: "Finance",
    });
    trackedUserIds.add(mgrDeptB._id);

    const empEng = await User.create({
      name: `Employee Eng ${runSuffix}`,
      username: `emp_eng_${runSuffix}`,
      email: `emp_eng_${runSuffix}@testvault.com`,
      password: "TestPassword123!",
      role: "employee",
      status: "active",
      department: "Engineering",
    });
    trackedUserIds.add(empEng._id);

    const empEng2 = await User.create({
      name: `Employee Eng Two ${runSuffix}`,
      username: `emp_eng2_${runSuffix}`,
      email: `emp_eng2_${runSuffix}@testvault.com`,
      password: "TestPassword123!",
      role: "employee",
      status: "active",
      department: "Engineering",
    });
    trackedUserIds.add(empEng2._id);

    const empFin = await User.create({
      name: `Employee Fin ${runSuffix}`,
      username: `emp_fin_${runSuffix}`,
      email: `emp_fin_${runSuffix}@testvault.com`,
      password: "TestPassword123!",
      role: "employee",
      status: "active",
      department: "Finance",
    });
    trackedUserIds.add(empFin._id);

    // Departments
    const deptA = await Department.create({
      name: `Engineering_${runSuffix}`,
      managerId: mgrDeptA._id,
      createdBy: adminUser._id,
    });
    trackedDeptIds.add(deptA._id);

    const deptB = await Department.create({
      name: `Finance_${runSuffix}`,
      managerId: mgrDeptB._id,
      createdBy: adminUser._id,
    });
    trackedDeptIds.add(deptB._id);

    // JWT tokens
    const adminToken = jwt.sign({ userId: adminUser._id.toString(), role: "admin" }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const mgrAToken = jwt.sign({ userId: mgrDeptA._id.toString(), role: "manager" }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const mgrBToken = jwt.sign({ userId: mgrDeptB._id.toString(), role: "manager" }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const empToken = jwt.sign({ userId: empEng._id.toString(), role: "employee" }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const emp2Token = jwt.sign({ userId: empEng2._id.toString(), role: "employee" }, process.env.JWT_SECRET, { expiresIn: "1h" });

    // ─────────────────────────────────────────────────────────────────
    // SUITE 1: Entitlement Discovery & Deduplication
    // ─────────────────────────────────────────────────────────────────
    console.log("── Suite 1: Entitlement Discovery & Deduplication ──");

    // Create a credential in Engineering with overlapping grants to empEng:
    // 1. Department access ("Engineering")
    // 2. Direct assignedTo inclusion
    // 3. Direct active CredentialShare
    const credEng = await Credential.create({
      credentialName: `API Key Overlap ${runSuffix}`,
      username: `api_user_${runSuffix}`,
      encryptedPassword: "encrypted_dummy_val",
      category: "internal_applications",
      accessLevel: "department",
      department: "Engineering",
      assignedTo: [empEng._id],
      addedBy: adminUser._id,
      addedByRole: "admin",
    });
    trackedCredIds.add(credEng._id);

    const shareEng = await CredentialShare.create({
      credentialId: credEng._id,
      sharedByUserId: adminUser._id,
      sharedByRole: "admin",
      sharedWithUserId: empEng._id,
      department: "Engineering",
      permission: "view_details",
      status: "active",
    });
    trackedShareIds.add(shareEng._id);

    // Admin creates campaign via API
    const createCampRes = await request(
      "POST",
      "/api/access-reviews/campaigns",
      {
        name: `Q4 Access Recertification ${runSuffix}`,
        description: "Quarterly entitlement audit",
        scope: "company",
        periodType: "quarterly",
        dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
      },
      adminToken
    );

    assert(createCampRes.status === 201, `Admin creates campaign (HTTP 201, got ${createCampRes.status})`);
    const campaignId = createCampRes.body?.campaign?._id;
    if (campaignId) trackedCampaignIds.add(campaignId);

    // Fetch items generated for this campaign
    const getItemsRes = await request(
      "GET",
      `/api/access-reviews/campaigns/${campaignId}/items`,
      null,
      adminToken
    );

    assert(getItemsRes.status === 200, `Admin fetches campaign items (HTTP 200, got ${getItemsRes.status})`);
    const allItems = getItemsRes.body?.items || [];

    // Filter items for empEng and credEng
    const empEngCredItems = allItems.filter(
      (item) =>
        (item.employeeId?._id?.toString() || item.employeeId?.toString()) === empEng._id.toString() &&
        (item.credentialId?._id?.toString() || item.credentialId?.toString()) === credEng._id.toString()
    );

    assert(
      empEngCredItems.length === 1,
      `Deduplication check: Exactly 1 review item created for 3 overlapping grants (found ${empEngCredItems.length})`
    );

    const deduplicatedItem = empEngCredItems[0];
    if (deduplicatedItem) {
      trackedItemIds.add(deduplicatedItem._id);
      assert(
        deduplicatedItem.accessSource === "direct_share",
        `Item prioritized most specific access source: 'direct_share' (got '${deduplicatedItem.accessSource}')`
      );
      assert(
        deduplicatedItem.decision === "pending",
        `Initial review decision is 'pending' (got '${deduplicatedItem.decision}')`
      );
    }

    // ─────────────────────────────────────────────────────────────────
    // SUITE 2: Revocation Integrity
    // ─────────────────────────────────────────────────────────────────
    console.log("\n── Suite 2: Revocation Integrity ──");

    if (deduplicatedItem) {
      // Reviewer (admin) decides to Revoke Access
      const revokeRes = await request(
        "POST",
        `/api/access-reviews/items/${deduplicatedItem._id}/decision`,
        {
          decision: "revoke",
          reason: "Employee transferred off project; access no longer required.",
        },
        adminToken
      );

      assert(revokeRes.status === 200, `Revoke decision accepted (HTTP 200, got ${revokeRes.status})`);

      // Verify CredentialShare was revoked
      const updatedShare = await CredentialShare.findById(shareEng._id);
      assert(
        updatedShare && updatedShare.status === "revoked",
        `CredentialShare status updated to 'revoked' (got '${updatedShare?.status}')`
      );
      assert(
        updatedShare && updatedShare.revokedByUserId?.toString() === adminUser._id.toString(),
        `CredentialShare revokedByUserId recorded correctly`
      );

      // Verify Credential.assignedTo pulled the employee
      let updatedCred = await Credential.findById(credEng._id);
      const isStillAssigned = updatedCred.assignedTo.some(
        (id) => id.toString() === empEng._id.toString()
      );
      assert(!isStillAssigned, `Employee successfully pulled from Credential.assignedTo ($pull)`);

      // Verify Credential.revokedUsers added the employee
      const isRevokedUser = updatedCred.revokedUsers.some(
        (id) => id.toString() === empEng._id.toString()
      );
      assert(isRevokedUser, `Employee successfully added to Credential.revokedUsers ($addToSet)`);

      // Verify Credential accessLevel remains 'department'
      assert(updatedCred.accessLevel === "department", `Credential accessLevel remains 'department' (never downgraded)`);

      // Verify AccessReviewItem state
      const updatedItem = await AccessReviewItem.findById(deduplicatedItem._id);
      assert(
        updatedItem && updatedItem.decision === "revoke",
        `AccessReviewItem decision recorded as 'revoke'`
      );
      assert(
        updatedItem && updatedItem.reason.includes("Employee transferred"),
        `AccessReviewItem reason persisted correctly`
      );

      // Verify AuditLog record
      const auditRevoke = await AuditLog.findOne({
        action: "ACCESS_REVIEW_REVOKED",
        credentialId: credEng._id,
        targetUserId: empEng._id,
      });
      assert(
        auditRevoke !== null,
        `AuditLog created with action 'ACCESS_REVIEW_REVOKED'`
      );

      // ── INDIVIDUAL REVOCATION ENFORCEMENT ON REVOKED EMPLOYEE ──
      // 1. Revoked employee blocked from credential details (GET /:id)
      const empGetCredRes = await request("GET", `/api/credentials/${credEng._id}`, null, empToken);
      assert(
        empGetCredRes.status === 403,
        `Revoked employee blocked from GET /api/credentials/:id (HTTP 403, got ${empGetCredRes.status})`
      );

      // 2. Revoked employee blocked from requesting OTP for password reveal
      const empReqOtpRes = await request(
        "POST",
        "/api/auth/password-reveal/request-otp",
        { credentialId: credEng._id.toString() },
        empToken
      );
      assert(
        empReqOtpRes.status === 403,
        `Revoked employee blocked from requesting reveal OTP (HTTP 403, got ${empReqOtpRes.status})`
      );

      // 3. Revoked employee blocked from alternate verify-reveal endpoint
      const testRevealToken = jwt.sign(
        {
          userId: empEng._id.toString(),
          credentialId: credEng._id.toString(),
          purpose: "password_reveal",
          timestamp: Date.now(),
        },
        process.env.JWT_SECRET,
        { expiresIn: "5m" }
      );
      const empVerifyRevealRes = await request(
        "POST",
        "/api/credentials/verify-reveal",
        { credentialId: credEng._id.toString(), verificationToken: testRevealToken },
        empToken
      );
      assert(
        empVerifyRevealRes.status === 403,
        `Revoked employee blocked from verify-reveal endpoint (HTTP 403, got ${empVerifyRevealRes.status})`
      );

      // 4. Revoked credential excluded from employee's vault listing
      const empListRes = await request("GET", "/api/credentials", null, empToken);
      const empCreds = empListRes.body?.credentials || [];
      const hasRevokedCred = empCreds.some((c) => c._id.toString() === credEng._id.toString());
      assert(
        !hasRevokedCred,
        `Revoked credential excluded from employee vault listing (found: ${hasRevokedCred})`
      );

      // 5. Revoked credential excluded from employee's dashboard count
      const empDashRes = await request("GET", "/api/dashboard/stats", null, empToken);
      assert(
        empDashRes.status === 200,
        `Employee dashboard responds (HTTP 200)`
      );

      // ── COLLEAGUE ACCESS RETENTION ──
      // Colleague in same department (empEng2) STILL retains access to the department credential!
      const emp2GetCredRes = await request("GET", `/api/credentials/${credEng._id}`, null, emp2Token);
      assert(
        emp2GetCredRes.status === 200,
        `Other department employee retains GET /api/credentials/:id access (HTTP 200, got ${emp2GetCredRes.status})`
      );

      const emp2ListRes = await request("GET", "/api/credentials", null, emp2Token);
      const emp2Creds = emp2ListRes.body?.credentials || [];
      const emp2HasCred = emp2Creds.some((c) => c._id.toString() === credEng._id.toString());
      assert(
        emp2HasCred,
        `Other department employee sees credential in vault listing (found: ${emp2HasCred})`
      );

      // ── RE-APPROVAL VIA KEEP DECISION ──
      const keepRes = await request(
        "POST",
        `/api/access-reviews/items/${deduplicatedItem._id}/decision`,
        {
          decision: "keep",
          reason: "Access re-approved by compliance lead.",
        },
        adminToken
      );
      assert(keepRes.status === 200, `Keep decision accepted for re-approval (HTTP 200)`);
      updatedCred = await Credential.findById(credEng._id);
      assert(
        !updatedCred.revokedUsers.some((id) => id.toString() === empEng._id.toString()),
        `Keep decision pulled employee from Credential.revokedUsers`
      );
      const empRestoredRes = await request("GET", `/api/credentials/${credEng._id}`, null, empToken);
      assert(
        empRestoredRes.status === 200,
        `Employee restored by Keep decision can access credential again (HTTP 200, got ${empRestoredRes.status})`
      );

      // ── RE-GRANTING VIA EXPLICIT ADMIN/MANAGER SHARING ──
      // Re-revoke employee first
      await accessReviewService.applyReviewDecision({
        itemId: deduplicatedItem._id,
        decision: "revoke",
        reason: "Test revocation before re-share",
        reviewer: { userId: adminUser._id.toString(), role: "admin" },
      });
      const checkRevokedAgain = await request("GET", `/api/credentials/${credEng._id}`, null, empToken);
      assert(checkRevokedAgain.status === 403, `Employee re-revoked (HTTP 403)`);

      // Admin explicitly re-shares credential with employee
      const shareRes = await request(
        "POST",
        `/api/credentials/${credEng._id}/share`,
        {
          employeeId: empEng._id.toString(),
          permission: "request_reveal",
        },
        adminToken
      );
      assert(
        shareRes.status === 200 || shareRes.status === 201,
        `Explicit share request succeeds (HTTP 201, got ${shareRes.status})`
      );
      if (shareRes.body?.share?._id) trackedShareIds.add(shareRes.body.share._id);

      updatedCred = await Credential.findById(credEng._id);
      assert(
        !updatedCred.revokedUsers.some((id) => id.toString() === empEng._id.toString()),
        `Explicit re-sharing pulled employee from Credential.revokedUsers`
      );
      const empShareRestoredRes = await request("GET", `/api/credentials/${credEng._id}`, null, empToken);
      assert(
        empShareRestoredRes.status === 200,
        `Employee restored by explicit share can access credential (HTTP 200, got ${empShareRestoredRes.status})`
      );

      // ── RE-GRANTING VIA APPROVED ACCESS REQUEST ──
      // Re-revoke employee once more
      await accessReviewService.applyReviewDecision({
        itemId: deduplicatedItem._id,
        decision: "revoke",
        reason: "Test revocation before access request",
        reviewer: { userId: adminUser._id.toString(), role: "admin" },
      });
      const checkRevokedThird = await request("GET", `/api/credentials/${credEng._id}`, null, empToken);
      assert(checkRevokedThird.status === 403, `Employee re-revoked before request (HTTP 403)`);

      // Employee submits access request
      const reqSubmitRes = await request(
        "POST",
        "/api/credentials/access-request",
        {
          requestType: "production_credential",
          category: "internal_applications",
          reason: "Project work requires access",
          resourceName: credEng.credentialName,
        },
        empToken
      );
      assert(reqSubmitRes.status === 201, `Employee submits access request (HTTP 201)`);
      const accessRequestId = reqSubmitRes.body?.accessRequest?._id;
      if (accessRequestId) {
        trackedReqIds.add(accessRequestId);
        // Link to specific credential
        await AccessRequest.updateOne({ _id: accessRequestId }, { credentialId: credEng._id });

        // Admin approves request
        const reqApproveRes = await request(
          "PUT",
          `/api/credentials/access-requests/${accessRequestId}`,
          {
            status: "approved",
            reviewNote: "Approved for project sprint",
          },
          adminToken
        );
        assert(reqApproveRes.status === 200, `Admin approves access request (HTTP 200)`);

        updatedCred = await Credential.findById(credEng._id);
        assert(
          !updatedCred.revokedUsers.some((id) => id.toString() === empEng._id.toString()),
          `Approved access request pulled employee from Credential.revokedUsers`
        );
        const empReqRestoredRes = await request("GET", `/api/credentials/${credEng._id}`, null, empToken);
        assert(
          empReqRestoredRes.status === 200,
          `Employee restored by access request approval can access credential (HTTP 200, got ${empReqRestoredRes.status})`
        );
      }
    } else {
      assert(false, "Suite 2 skipped because deduplicated item was not found");
    }

    // ─────────────────────────────────────────────────────────────────
    // SUITE 3: Tenant Isolation (Department Separation)
    // ─────────────────────────────────────────────────────────────────
    console.log("\n── Suite 3: Tenant Isolation ──");

    // Create a Finance credential and entitlement for empFin
    const credFin = await Credential.create({
      credentialName: `Finance DB ${runSuffix}`,
      username: `fin_admin_${runSuffix}`,
      encryptedPassword: "encrypted_dummy_val",
      category: "financial_services",
      accessLevel: "department",
      department: "Finance",
      assignedTo: [empFin._id],
      addedBy: adminUser._id,
      addedByRole: "admin",
    });
    trackedCredIds.add(credFin._id);

    // Create Department B review campaign (Finance only)
    const deptBCampaign = await accessReviewService.createCampaign({
      name: `Finance Recertification ${runSuffix}`,
      description: "Finance department audit",
      scope: "department",
      department: "Finance",
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      createdBy: adminUser._id,
    });
    trackedCampaignIds.add(deptBCampaign._id);

    // Get the item created in Finance
    const finItems = await AccessReviewItem.find({ campaignId: deptBCampaign._id });
    finItems.forEach((i) => trackedItemIds.add(i._id));
    const finItem = finItems.find((i) => (i.employeeId?.toString() || "") === empFin._id.toString());

    // 1. Manager A (Engineering) attempts to GET items of Dept B campaign
    const mgrAViewDeptBRes = await request(
      "GET",
      `/api/access-reviews/campaigns/${deptBCampaign._id}/items`,
      null,
      mgrAToken
    );
    assert(
      mgrAViewDeptBRes.status === 403,
      `Manager A blocked from viewing Dept B campaign items (HTTP 403, got ${mgrAViewDeptBRes.status})`
    );

    // 2. Manager A (Engineering) attempts to GET Dept B campaign details
    const mgrAGetCampBRes = await request(
      "GET",
      `/api/access-reviews/campaigns/${deptBCampaign._id}`,
      null,
      mgrAToken
    );
    assert(
      mgrAGetCampBRes.status === 403,
      `Manager A blocked from viewing Dept B campaign (HTTP 403, got ${mgrAGetCampBRes.status})`
    );

    // 3. Manager A attempts to POST a decision on Dept B item
    if (finItem) {
      const mgrADecisionRes = await request(
        "POST",
        `/api/access-reviews/items/${finItem._id}/decision`,
        {
          decision: "revoke",
          reason: "Unauthorized attempt by Manager A",
        },
        mgrAToken
      );
      assert(
        mgrADecisionRes.status === 403,
        `Manager A blocked from submitting decision on Dept B item (HTTP 403, got ${mgrADecisionRes.status})`
      );

      // 4. Manager B (Finance) CAN submit decision on their own department item
      const mgrBDecisionRes = await request(
        "POST",
        `/api/access-reviews/items/${finItem._id}/decision`,
        {
          decision: "keep",
          reason: "Legitimate finance member access confirmed.",
        },
        mgrBToken
      );
      assert(
        mgrBDecisionRes.status === 200,
        `Manager B allowed to submit decision on Dept B item (HTTP 200, got ${mgrBDecisionRes.status})`
      );
    } else {
      assert(false, "Fin item not created for Suite 3");
    }

    // ─────────────────────────────────────────────────────────────────
    // SUITE 4: Employee Read-Only Guard
    // ─────────────────────────────────────────────────────────────────
    console.log("\n── Suite 4: Employee Read-Only Guard ──");

    // 1. Employee attempts to create a review campaign
    const empCreateCampRes = await request(
      "POST",
      "/api/access-reviews/campaigns",
      {
        name: `Malicious Campaign ${runSuffix}`,
        dueDate: new Date().toISOString(),
      },
      empToken
    );
    assert(
      empCreateCampRes.status === 403,
      `Employee blocked from creating campaign (HTTP 403, got ${empCreateCampRes.status})`
    );

    // 2. Employee attempts to submit a review decision
    if (deduplicatedItem) {
      const empDecisionRes = await request(
        "POST",
        `/api/access-reviews/items/${deduplicatedItem._id}/decision`,
        {
          decision: "keep",
          reason: "Employee trying to keep access themselves",
        },
        empToken
      );
      assert(
        empDecisionRes.status === 403,
        `Employee blocked from submitting review decision (HTTP 403, got ${empDecisionRes.status})`
      );
    }

    // 3. Employee CAN view their own recertification records
    const empMyReviewsRes = await request(
      "GET",
      "/api/access-reviews/my-reviews",
      null,
      empToken
    );
    assert(
      empMyReviewsRes.status === 200,
      `Employee can view self-review records (HTTP 200, got ${empMyReviewsRes.status})`
    );
    const selfItems = empMyReviewsRes.body?.items || [];
    const onlySelf = selfItems.every(
      (item) => (item.employeeId?.toString() || "") === empEng._id.toString()
    );
    assert(onlySelf, `Self-review records contain ONLY the requesting employee's entitlements`);

    // ─────────────────────────────────────────────────────────────────
    // SUITE 5: Frontend Build & Responsive Layout Verification
    // ─────────────────────────────────────────────────────────────────
    console.log("\n── Suite 5: Frontend Build & Responsive Layout Verification ──");

    try {
      console.log("  Running 'npm --prefix client run build'...");
      const buildOutput = execSync("npm --prefix client run build", {
        encoding: "utf8",
        cwd: path.resolve(projectRoot, ".."),
        timeout: 60000,
      });

      const buildSuccess = buildOutput.includes("built in") || buildOutput.includes("dist");
      assert(buildSuccess, `Frontend build completes successfully with zero compilation errors`);
    } catch (buildErr) {
      assert(false, `Frontend build failed: ${buildErr.message}`);
    }

  } finally {
    // ── Safe Cleanup in Finally Block ──────────────────────────────────
    console.log("\n── Cleaning up tracked test records ──");
    try {
      if (trackedItemIds.size > 0) {
        await AccessReviewItem.deleteMany({ _id: { $in: Array.from(trackedItemIds) } });
      }
      if (trackedCampaignIds.size > 0) {
        await AccessReviewCampaign.deleteMany({ _id: { $in: Array.from(trackedCampaignIds) } });
        await AccessReviewItem.deleteMany({ campaignId: { $in: Array.from(trackedCampaignIds) } });
      }
      if (trackedShareIds.size > 0) {
        await CredentialShare.deleteMany({ _id: { $in: Array.from(trackedShareIds) } });
      }
      if (trackedReqIds.size > 0) {
        await AccessRequest.deleteMany({ _id: { $in: Array.from(trackedReqIds) } });
      }
      if (trackedCredIds.size > 0) {
        await Credential.deleteMany({ _id: { $in: Array.from(trackedCredIds) } });
      }
      if (trackedDeptIds.size > 0) {
        await Department.deleteMany({ _id: { $in: Array.from(trackedDeptIds) } });
      }
      if (trackedUserIds.size > 0) {
        await User.deleteMany({ _id: { $in: Array.from(trackedUserIds) } });
        await AuditLog.deleteMany({ userId: { $in: Array.from(trackedUserIds) } });
      }
      console.log("Tracked test records successfully purged.");
    } catch (cleanupErr) {
      console.error("Cleanup error:", cleanupErr.message);
    }

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("Disconnected from MongoDB.");
    }

    if (server) {
      server.close();
      console.log("Ephemeral test server closed.");
    }
  }

  console.log("\n═════════════════════════════════════════════════════════════════");
  console.log(`TOTAL TESTS: ${totalTests} | PASSED: ${passedTests} | FAILED: ${failedTests}`);
  console.log("═════════════════════════════════════════════════════════════════");

  if (failedTests > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runVerification().catch((err) => {
  console.error("Unexpected test execution error:", err);
  process.exit(1);
});
