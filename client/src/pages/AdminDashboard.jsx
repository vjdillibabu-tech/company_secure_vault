import { useState, useEffect, useCallback, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import SidebarLayout from "../components/SidebarLayout";
import ShareCredentialModal from "../components/ShareCredentialModal";
import AdminSessionsSection from "../components/AdminSessionsSection";
import { CATEGORY_ICONS } from "../config/credentialConfig";

// Role badge styling
const ROLE_BADGES = {
  admin: "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20",
  super_admin: "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20",
  manager: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
  employee: "bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20",
  developer: "bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20",
};

// Status badge styling
const STATUS_BADGES = {
  active: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
  pending_approval: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 animate-pulse",
  suspended: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20",
  rejected: "bg-gray-500/10 text-gray-500 dark:text-gray-400 border-gray-500/20",
  inactive: "bg-gray-500/10 text-gray-500 dark:text-gray-400 border-gray-500/20",
  revoked: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
};

export default function AdminDashboard() {
  const { user, api } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  // Active tab in dashboard (overview | users | departments | requests | credentials | security)
  const currentTab = searchParams.get("tab") || "overview";
  const setTab = (tabName) => {
    setSearchParams({ tab: tabName });
  };

  // ── Data States ──
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [accessRequests, setAccessRequests] = useState([]);
  const [credentials, setCredentials] = useState([]);

  // ── UI States ──
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState({ show: false, message: "", type: "success" });

  // ── Filter & Search States ──
  const [userSearch, setUserSearch] = useState("");
  const [userStatusFilter, setUserStatusFilter] = useState("all");
  const [deptSearch, setDeptSearch] = useState("");
  const [requestStatusFilter, setRequestStatusFilter] = useState("pending");
  const [credSearch, setCredSearch] = useState("");
  const [credDeptFilter, setCredDeptFilter] = useState("all");

  // ── Modal States ──
  // User modals
  const [selectedUser, setSelectedUser] = useState(null);
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [newRole, setNewRole] = useState("employee");
  const [showDeptModal, setShowDeptModal] = useState(false);
  const [newUserDept, setNewUserDept] = useState("");
  const [showDeleteUserModal, setShowDeleteUserModal] = useState(false);

  // Approval / Rejection / Revoke modals
  const [showApproveModal, setShowApproveModal] = useState(false);
  const [userToApprove, setUserToApprove] = useState(null);
  const [approvalRole, setApprovalRole] = useState("employee");
  const [approvalDept, setApprovalDept] = useState("");

  const [showRevokeModal, setShowRevokeModal] = useState(false);
  const [userToRevoke, setUserToRevoke] = useState(null);
  const [revokeReason, setRevokeReason] = useState("");

  const [showSuspendModal, setShowSuspendModal] = useState(false);
  const [userToSuspend, setUserToSuspend] = useState(null);
  const [suspendReason, setSuspendReason] = useState("");
  const [suspendTargetAction, setSuspendTargetAction] = useState("suspend"); // "suspend" | "reactivate"

  const [showRejectModal, setShowRejectModal] = useState(false);
  const [userToReject, setUserToReject] = useState(null);
  const [rejectReason, setRejectReason] = useState("");

  // Department modals
  const [showCreateDeptModal, setShowCreateDeptModal] = useState(false);
  const [deptForm, setDeptForm] = useState({ name: "", description: "", managerId: "" });
  const [editingDept, setEditingDept] = useState(null);
  const [showEditDeptModal, setShowEditDeptModal] = useState(false);
  const [showAssignManagerModal, setShowAssignManagerModal] = useState(false);
  const [selectedManagerId, setSelectedManagerId] = useState("");
  const [deptToDelete, setDeptToDelete] = useState(null);
  const [showDeleteDeptModal, setShowDeleteDeptModal] = useState(false);
  const [reassignTargetDept, setReassignTargetDept] = useState("");

  // Access request modals
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [showReviewRequestModal, setShowReviewRequestModal] = useState(false);
  const [reviewAction, setReviewAction] = useState("approved"); // approved | rejected
  const [reviewHours, setReviewHours] = useState(8);
  const [reviewNote, setReviewNote] = useState("");

  // Share credential modal
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareTargetCred, setShareTargetCred] = useState(null);

  // Action busy indicators
  const [actionBusy, setActionBusy] = useState(false);

  // Toast helper
  const showToast = (message, type = "success") => {
    setToast({ show: true, message, type });
    setTimeout(() => {
      setToast({ show: false, message: "", type: "success" });
    }, 4500);
  };

  // ──────────────────────────────────────────────
  // Fetch All Admin Data
  // Gracefully handles individual endpoint errors without blocking the dashboard
  // ──────────────────────────────────────────────
  const fetchAllData = useCallback(async () => {
    try {
      setError("");
      setLoading(true);

      const [statsResult, usersResult, deptsResult, requestsResult, credsResult] = await Promise.allSettled([
        api.get("/dashboard/stats"),
        api.get("/auth/users"),
        api.get("/departments"),
        api.get("/credentials/access-requests"),
        api.get("/credentials"),
      ]);

      const failedSections = [];

      // 1. Dashboard Stats
      if (statsResult.status === "fulfilled") {
        setStats(statsResult.value.data);
      } else {
        console.error("Dashboard stats fetch error:", statsResult.reason);
        failedSections.push("overview metrics");
      }

      // 2. Users
      if (usersResult.status === "fulfilled") {
        setUsers(usersResult.value.data.users || []);
      } else {
        console.error("Users directory fetch error:", usersResult.reason);
        failedSections.push("user directory");
      }

      // 3. Departments
      if (deptsResult.status === "fulfilled") {
        setDepartments(deptsResult.value.data.departments || []);
      } else {
        console.error("Departments fetch error:", deptsResult.reason);
        failedSections.push("departments");
      }

      // 4. Access Requests
      if (requestsResult.status === "fulfilled") {
        setAccessRequests(requestsResult.value.data.accessRequests || []);
      } else {
        console.error("Access requests fetch error:", requestsResult.reason);
        failedSections.push("access requests");
      }

      // 5. Credentials
      if (credsResult.status === "fulfilled") {
        setCredentials(credsResult.value.data.credentials || []);
      } else {
        console.error("Credentials fetch error:", credsResult.reason);
        failedSections.push("credential inventory");
      }

      if (failedSections.length > 0) {
        if (failedSections.length === 5) {
          setError("Failed to connect to the backend server. Please verify the backend is running.");
        } else {
          setError(`Some dashboard sections could not be loaded: ${failedSections.join(", ")}. Other sections remain functional.`);
        }
      }
    } catch (err) {
      console.error("Admin dashboard fetch error:", err);
      setError(err.response?.data?.message || "Failed to load admin dashboard data.");
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  // ──────────────────────────────────────────────
  // User Actions
  // ──────────────────────────────────────────────
  const handleOpenApproveModal = (u) => {
    setUserToApprove(u);
    setApprovalRole(u.requestedRole || u.role || "employee");
    setApprovalDept(u.department || (departments.length > 0 ? departments[0].name : ""));
    setShowApproveModal(true);
  };

  const handleConfirmApprove = async () => {
    if (!userToApprove) return;
    try {
      setActionBusy(true);
      const res = await api.post(`/auth/users/${userToApprove._id}/approve`, {
        role: approvalRole,
        department: approvalDept,
      });
      showToast(res.data.message || `User ${userToApprove.name} approved successfully.`);
      setShowApproveModal(false);
      setUserToApprove(null);
      await fetchAllData();
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to approve user.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleOpenRejectModal = (u) => {
    setUserToReject(u);
    setRejectReason("");
    setShowRejectModal(true);
  };

  const handleConfirmReject = async () => {
    if (!userToReject) return;
    try {
      setActionBusy(true);
      const res = await api.post(`/auth/users/${userToReject._id}/reject`, { reason: rejectReason });
      showToast(res.data.message || `User ${userToReject.name} rejected.`);
      setShowRejectModal(false);
      setUserToReject(null);
      await fetchAllData();
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to reject user.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleOpenRevokeModal = (u) => {
    setUserToRevoke(u);
    setRevokeReason("");
    setShowRevokeModal(true);
  };

  const handleConfirmRevoke = async () => {
    if (!userToRevoke) return;
    try {
      setActionBusy(true);
      const res = await api.post(`/auth/users/${userToRevoke._id}/revoke`, { reason: revokeReason });
      showToast(res.data.message || `User ${userToRevoke.name}'s access revoked.`);
      setShowRevokeModal(false);
      setUserToRevoke(null);
      await fetchAllData();
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to revoke user.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleChangeRole = async () => {
    if (!selectedUser) return;
    try {
      setActionBusy(true);
      const res = await api.put(`/auth/users/${selectedUser._id}/role`, { role: newRole });
      showToast(res.data.message || "User role updated.");
      setShowRoleModal(false);
      await fetchAllData();
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to update role.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleChangeDepartment = async () => {
    if (!selectedUser) return;
    try {
      setActionBusy(true);
      const res = await api.put(`/auth/users/${selectedUser._id}/department`, { department: newUserDept });
      showToast(res.data.message || "User department updated.");
      setShowDeptModal(false);
      await fetchAllData();
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to update department.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleOpenSuspendModal = (u, isReactivate = false) => {
    setUserToSuspend(u);
    setSuspendReason("");
    setSuspendTargetAction(isReactivate ? "reactivate" : "suspend");
    setShowSuspendModal(true);
  };

  const handleConfirmSuspend = async () => {
    if (!userToSuspend) return;
    const nextStatus = suspendTargetAction === "reactivate" ? "active" : "suspended";
    try {
      setActionBusy(true);
      const res = await api.put(`/auth/users/${userToSuspend._id}/status`, {
        status: nextStatus,
        reason: suspendReason || undefined,
      });
      showToast(res.data.message || `User account ${nextStatus === "suspended" ? "suspended" : "reactivated"}.`);
      setShowSuspendModal(false);
      setUserToSuspend(null);
      await fetchAllData();
    } catch (err) {
      showToast(err.response?.data?.message || `Failed to ${suspendTargetAction} user.`, "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!selectedUser) return;
    try {
      setActionBusy(true);
      const res = await api.delete(`/auth/users/${selectedUser._id}`);
      showToast(res.data.message || "User deleted.");
      setShowDeleteUserModal(false);
      await fetchAllData();
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to delete user.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  // ──────────────────────────────────────────────
  // Department Actions
  // ──────────────────────────────────────────────
  const handleCreateDepartment = async (e) => {
    e.preventDefault();
    if (!deptForm.name.trim()) {
      showToast("Department name is required.", "error");
      return;
    }
    try {
      setActionBusy(true);
      const payload = {
        name: deptForm.name.trim(),
        description: deptForm.description.trim(),
        managerId: deptForm.managerId || null,
      };
      const res = await api.post("/departments", payload);
      showToast(res.data.message || "Department created successfully.");
      setShowCreateDeptModal(false);
      setDeptForm({ name: "", description: "", managerId: "" });
      await fetchAllData();
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to create department.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleUpdateDepartment = async (e) => {
    e.preventDefault();
    if (!editingDept || !editingDept.name.trim()) return;
    try {
      setActionBusy(true);
      const res = await api.put(`/departments/${editingDept._id}`, {
        name: editingDept.name.trim(),
        description: (editingDept.description || "").trim(),
      });
      showToast(res.data.message || "Department updated.");
      setShowEditDeptModal(false);
      await fetchAllData();
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to update department.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleAssignManager = async () => {
    if (!editingDept) return;
    try {
      setActionBusy(true);
      const res = await api.put(`/departments/${editingDept._id}/manager`, {
        managerId: selectedManagerId || null,
      });
      showToast(res.data.message || "Department manager updated.");
      setShowAssignManagerModal(false);
      await fetchAllData();
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to assign manager.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteDepartment = async () => {
    if (!deptToDelete) return;
    try {
      setActionBusy(true);
      const res = await api.delete(`/departments/${deptToDelete._id}`, {
        data: { reassignTo: reassignTargetDept || undefined },
      });
      showToast(res.data.message || "Department deleted.");
      setShowDeleteDeptModal(false);
      setDeptToDelete(null);
      setReassignTargetDept("");
      await fetchAllData();
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to delete department.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  // ──────────────────────────────────────────────
  // Access Request Actions
  // ──────────────────────────────────────────────
  const handleReviewRequest = async () => {
    if (!selectedRequest) return;
    try {
      setActionBusy(true);
      const payload = {
        status: reviewAction,
        reviewNote: reviewNote.trim() || undefined,
        expiresInHours: reviewAction === "approved" ? Number(reviewHours) : undefined,
      };
      const res = await api.put(`/credentials/access-requests/${selectedRequest._id}`, payload);
      showToast(res.data.message || `Request ${reviewAction}.`);
      setShowReviewRequestModal(false);
      setSelectedRequest(null);
      setReviewNote("");
      await fetchAllData();
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to review request.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  // ──────────────────────────────────────────────
  // Filtered Lists
  // ──────────────────────────────────────────────
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const matchSearch =
        u.name?.toLowerCase().includes(userSearch.toLowerCase()) ||
        u.email?.toLowerCase().includes(userSearch.toLowerCase()) ||
        u.username?.toLowerCase().includes(userSearch.toLowerCase()) ||
        u.department?.toLowerCase().includes(userSearch.toLowerCase());
      const matchStatus = userStatusFilter === "all" || u.status === userStatusFilter;
      return matchSearch && matchStatus;
    });
  }, [users, userSearch, userStatusFilter]);

  const filteredDepartments = useMemo(() => {
    return departments.filter((d) => {
      return (
        d.name?.toLowerCase().includes(deptSearch.toLowerCase()) ||
        d.description?.toLowerCase().includes(deptSearch.toLowerCase()) ||
        d.managerId?.name?.toLowerCase().includes(deptSearch.toLowerCase())
      );
    });
  }, [departments, deptSearch]);

  const filteredRequests = useMemo(() => {
    return accessRequests.filter((r) => {
      if (requestStatusFilter === "all") return true;
      return r.status === requestStatusFilter;
    });
  }, [accessRequests, requestStatusFilter]);

  const filteredCredentials = useMemo(() => {
    return credentials.filter((c) => {
      const title = c.credentialName || c.siteName || "";
      const matchSearch =
        title.toLowerCase().includes(credSearch.toLowerCase()) ||
        c.username?.toLowerCase().includes(credSearch.toLowerCase()) ||
        c.category?.toLowerCase().includes(credSearch.toLowerCase());
      const matchDept = credDeptFilter === "all" || c.department === credDeptFilter;
      return matchSearch && matchDept;
    });
  }, [credentials, credSearch, credDeptFilter]);

  // Candidates for manager assignment
  const managerCandidates = useMemo(() => {
    return users.filter((u) => u.role === "manager" || u.role === "admin" || u.role === "super_admin");
  }, [users]);

  // Pending user signups count
  const pendingUserCount = useMemo(() => {
    return users.filter((u) => u.status === "pending_approval").length;
  }, [users]);

  // Pending access requests count
  const pendingRequestCount = useMemo(() => {
    return accessRequests.filter((r) => r.status === "pending").length;
  }, [accessRequests]);

  return (
    <SidebarLayout>
      <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
        {/* Toast Alert */}
        {toast.show && (
          <div
            className={`fixed top-5 right-5 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-2xl border text-sm font-medium transition-all transform duration-300 ${
              toast.type === "error"
                ? "bg-red-950/90 text-red-200 border-red-800"
                : "bg-emerald-950/90 text-emerald-200 border-emerald-800"
            }`}
          >
            <span>{toast.type === "error" ? "❌" : "✅"}</span>
            <span>{toast.message}</span>
            <button
              onClick={() => setToast({ show: false, message: "", type: "success" })}
              className="ml-3 text-xs opacity-70 hover:opacity-100"
            >
              ✕
            </button>
          </div>
        )}

        {/* Header with Title & Live Refresh */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-200 dark:border-vault-border pb-6">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-md text-xs font-bold uppercase tracking-wider bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                Enterprise Admin
              </span>
              <span className="text-xs text-gray-400 dark:text-gray-500">AES-256-GCM Vault</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold text-gray-900 dark:text-gray-100 mt-1">
              Company Administration Center
            </h1>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
              Manage company employees, departments, role permissions, and access approvals.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={fetchAllData}
              disabled={loading || actionBusy}
              className="flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-xl border border-gray-200 dark:border-vault-border bg-white dark:bg-vault-card hover:bg-gray-50 dark:hover:bg-vault-border/50 text-gray-700 dark:text-gray-200 transition-all shadow-sm"
              title="Refresh live data"
            >
              <svg
                className={`w-4 h-4 ${loading ? "animate-spin text-primary-500" : ""}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              <span>{loading ? "Refreshing..." : "Sync Live"}</span>
            </button>

            <Link
              to="/admin/credentials"
              className="flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl bg-gradient-to-r from-primary-600 to-primary-700 text-white shadow-lg shadow-primary-500/20 hover:from-primary-500 hover:to-primary-600 transition-all"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
              <span>Open Vault</span>
            </Link>
          </div>
        </div>

        {/* Global Error Banner */}
        {error && (
          <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-sm flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span>⚠️</span>
              <span>{error}</span>
            </div>
            <button onClick={fetchAllData} className="underline text-xs font-semibold hover:text-red-300">
              Retry
            </button>
          </div>
        )}

        {/* ──────────────────────────────────────────────
            TOP NAVIGATION TABS
        ────────────────────────────────────────────── */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-gray-200 dark:border-vault-border scrollbar-thin">
          {[
            { id: "overview", label: "Overview", icon: "📊" },
            { id: "users", label: "User Management", icon: "👥", badge: pendingUserCount },
            { id: "departments", label: "Departments", icon: "🏢" },
            { id: "requests", label: "Access Requests", icon: "🛡️", badge: pendingRequestCount },
            { id: "credentials", label: "Credential Inventory", icon: "🔐" },
            { id: "sessions", label: "Active Sessions", icon: "💻" },
            { id: "security", label: "Security & Audit", icon: "⚡" },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setTab(tab.id)}
              className={`flex items-center gap-2 px-3.5 sm:px-4 py-2 sm:py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${
                currentTab === tab.id
                  ? "bg-primary-500/15 text-primary-600 dark:text-primary-400 border border-primary-500/30 shadow-sm"
                  : "text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-vault-card"
              }`}
            >
              <span className="text-sm sm:text-base">{tab.icon}</span>
              <span>{tab.label}</span>
              {Boolean(tab.badge && tab.badge > 0) && (
                <span className="px-1.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500 text-gray-950">
                  {tab.badge}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Loading Spinner */}
        {loading && !stats && (
          <div className="flex flex-col items-center justify-center py-20 space-y-3">
            <div className="w-10 h-10 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin"></div>
            <p className="text-sm text-gray-400">Loading company metrics...</p>
          </div>
        )}

        {/* ──────────────────────────────────────────────
            SECTION 1: COMPANY OVERVIEW TAB
        ────────────────────────────────────────────── */}
        {currentTab === "overview" && stats && (
          <div className="space-y-6">
            {/* KPI Metric Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Card 1: Users */}
              <div className="p-5 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Company Users</span>
                  <div className="w-8 h-8 rounded-lg bg-blue-500/10 text-blue-500 flex items-center justify-center text-sm font-bold">
                    👥
                  </div>
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold text-gray-900 dark:text-gray-100">
                    {stats.overview?.users || users.length}
                  </span>
                  <span className="text-xs text-emerald-500 font-medium">
                    {stats.overview?.activeUsers || 0} active
                  </span>
                </div>
                <div className="mt-3 pt-3 border-t border-gray-100 dark:border-vault-border/50 flex items-center justify-between text-xs">
                  <span className="text-gray-400">Pending Approval:</span>
                  <button
                    onClick={() => setTab("users")}
                    className={`font-semibold ${
                      pendingUserCount > 0 ? "text-amber-500 font-bold hover:underline" : "text-gray-400"
                    }`}
                  >
                    {pendingUserCount} candidate(s)
                  </button>
                </div>
              </div>

              {/* Card 2: Departments */}
              <div className="p-5 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Departments</span>
                  <div className="w-8 h-8 rounded-lg bg-purple-500/10 text-purple-500 flex items-center justify-center text-sm font-bold">
                    🏢
                  </div>
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold text-gray-900 dark:text-gray-100">
                    {stats.overview?.departments || departments.length}
                  </span>
                  <span className="text-xs text-gray-400 font-medium">active units</span>
                </div>
                <div className="mt-3 pt-3 border-t border-gray-100 dark:border-vault-border/50 flex items-center justify-between text-xs">
                  <span className="text-gray-400">Heads Assigned:</span>
                  <span className="font-semibold text-purple-500">
                    {departments.filter((d) => d.managerId).length} / {departments.length}
                  </span>
                </div>
              </div>

              {/* Card 3: Credential Vault */}
              <div className="p-5 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Vault Secrets</span>
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-500 flex items-center justify-center text-sm font-bold">
                    🔐
                  </div>
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold text-gray-900 dark:text-gray-100">
                    {stats.overview?.secrets || credentials.length}
                  </span>
                  <span className="text-xs text-emerald-500 font-medium">
                    {stats.health?.healthy || 0} healthy
                  </span>
                </div>
                <div className="mt-3 pt-3 border-t border-gray-100 dark:border-vault-border/50 flex items-center justify-between text-xs">
                  <span className="text-gray-400">Security Alerts:</span>
                  <span
                    className={`font-semibold ${
                      (stats.overview?.alerts || 0) > 0 ? "text-red-500 font-bold" : "text-emerald-500"
                    }`}
                  >
                    {stats.overview?.alerts || 0} weak/breached
                  </span>
                </div>
              </div>

              {/* Card 4: Access Requests */}
              <div className="p-5 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Access Requests</span>
                  <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-500 flex items-center justify-center text-sm font-bold">
                    🛡️
                  </div>
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold text-gray-900 dark:text-gray-100">
                    {pendingRequestCount}
                  </span>
                  <span className="text-xs text-amber-500 font-medium">pending review</span>
                </div>
                <div className="mt-3 pt-3 border-t border-gray-100 dark:border-vault-border/50 flex items-center justify-between text-xs">
                  <span className="text-gray-400">Action Required:</span>
                  <button
                    onClick={() => setTab("requests")}
                    className="font-semibold text-primary-500 hover:underline"
                  >
                    Review Queue →
                  </button>
                </div>
              </div>
            </div>

            {/* Department Summary & Security Activity Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Department Overview Panel */}
              <div className="lg:col-span-2 p-6 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="font-bold text-gray-900 dark:text-gray-100 text-lg">Department Allocation</h3>
                    <p className="text-xs text-gray-400">Employee and credential distribution by department</p>
                  </div>
                  <button
                    onClick={() => setTab("departments")}
                    className="text-xs text-primary-500 hover:text-primary-400 font-semibold"
                  >
                    Manage All →
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-gray-200 dark:border-vault-border/60 text-xs text-gray-400 font-semibold uppercase">
                        <th className="pb-3">Department</th>
                        <th className="pb-3">Assigned Head</th>
                        <th className="pb-3 text-center">Employees</th>
                        <th className="pb-3 text-center">Credentials</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-vault-border/40">
                      {departments.length === 0 ? (
                        <tr>
                          <td colSpan="4" className="py-6 text-center text-sm text-gray-400">
                            No departments created yet.{" "}
                            <button
                              onClick={() => {
                                setTab("departments");
                                setShowCreateDeptModal(true);
                              }}
                              className="text-primary-500 underline"
                            >
                              Create your first department
                            </button>
                          </td>
                        </tr>
                      ) : (
                        departments.slice(0, 6).map((dept) => (
                          <tr key={dept._id} className="hover:bg-gray-50 dark:hover:bg-vault-border/20">
                            <td className="py-3 font-medium text-gray-900 dark:text-gray-100">{dept.name}</td>
                            <td className="py-3 text-sm text-gray-600 dark:text-gray-300">
                              {dept.managerId ? (
                                <span className="flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                                  {dept.managerId.name}
                                </span>
                              ) : (
                                <span className="text-xs text-amber-500/80 italic">Unassigned</span>
                              )}
                            </td>
                            <td className="py-3 text-center font-semibold text-gray-700 dark:text-gray-300">
                              {dept.employeeCount || 0}
                            </td>
                            <td className="py-3 text-center font-semibold text-gray-700 dark:text-gray-300">
                              {dept.credentialCount || 0}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Security Health & Alerts */}
              <div className="p-6 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm flex flex-col justify-between">
                <div>
                  <h3 className="font-bold text-gray-900 dark:text-gray-100 text-lg mb-1">Vault Cryptography</h3>
                  <p className="text-xs text-gray-400 mb-4">AES-256-GCM authenticated encryption health</p>

                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-gray-400">Cipher Strength</span>
                      <span className="font-bold text-purple-400">AES-256-GCM (256-bit)</span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-gray-400">Integrity Verification</span>
                      <span className="font-bold text-emerald-400">128-bit Auth Tag</span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-gray-400">Zero-Trust OTP</span>
                      <span className="font-bold text-blue-400">5-min Expiry / 5-try Lockout</span>
                    </div>
                  </div>

                  <div className="mt-6 pt-4 border-t border-gray-100 dark:border-vault-border/50">
                    <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Password Health</p>
                    <div className="w-full bg-gray-200 dark:bg-vault-border h-2.5 rounded-full overflow-hidden flex">
                      <div
                        className="bg-emerald-500 h-full"
                        style={{
                          width: `${
                            credentials.length > 0
                              ? ((stats.health?.healthy || 0) / credentials.length) * 100
                              : 100
                          }%`,
                        }}
                        title="Healthy"
                      ></div>
                      <div
                        className="bg-amber-500 h-full"
                        style={{
                          width: `${
                            credentials.length > 0
                              ? ((stats.health?.expiring || 0) / credentials.length) * 100
                              : 0
                          }%`,
                        }}
                        title="Expiring"
                      ></div>
                      <div
                        className="bg-red-500 h-full"
                        style={{
                          width: `${
                            credentials.length > 0
                              ? ((stats.health?.weak || 0 + (stats.health?.breached || 0)) / credentials.length) * 100
                              : 0
                          }%`,
                        }}
                        title="Weak / Breached"
                      ></div>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-gray-400 mt-2">
                      <span className="flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                        Healthy: {stats.health?.healthy || 0}
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                        Expiring: {stats.health?.expiring || 0}
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                        Expired: {stats.health?.expired || 0}
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-red-500"></span>
                        Weak: {(stats.health?.weak || 0) + (stats.health?.breached || 0)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-6 pt-4 border-t border-gray-100 dark:border-vault-border/50">
                  <Link
                    to="/admin/audit-log"
                    className="w-full py-2 px-3 rounded-xl border border-gray-200 dark:border-vault-border text-xs font-semibold text-center block text-gray-600 dark:text-gray-300 hover:text-primary-400 hover:border-primary-500/40 transition-all"
                  >
                    View Security Audit Logs →
                  </Link>
                </div>
              </div>
            </div>
          </div>
        )}



        {/* ──────────────────────────────────────────────
            SECTION 2: USER MANAGEMENT TAB
        ────────────────────────────────────────────── */}
        {currentTab === "users" && (
          <div className="space-y-6">
            {/* Filter & Search Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
              <div className="flex items-center gap-3 flex-1">
                <div className="relative flex-1 max-w-md">
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search user by name, email, role, or department..."
                    className="w-full pl-9 pr-4 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                  />
                  <svg className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                </div>

                <select
                  value={userStatusFilter}
                  onChange={(e) => setUserStatusFilter(e.target.value)}
                  className="px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-700 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending_approval">Pending Approval ({pendingUserCount})</option>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                  <option value="rejected">Rejected</option>
                  <option value="revoked">Revoked</option>
                </select>
              </div>

              <div className="text-xs text-gray-400">
                Showing <span className="font-bold text-gray-700 dark:text-gray-200">{filteredUsers.length}</span> of{" "}
                {users.length} users
              </div>
            </div>

            {/* Users Table */}
            <div className="rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="bg-gray-50/50 dark:bg-vault-dark/40 border-b border-gray-200 dark:border-vault-border text-xs text-gray-400 font-semibold uppercase">
                      <th className="py-3.5 px-4">User</th>
                      <th className="py-3.5 px-4">Role</th>
                      <th className="py-3.5 px-4">Department</th>
                      <th className="py-3.5 px-4">Status</th>
                      <th className="py-3.5 px-4">Joined</th>
                      <th className="py-3.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-vault-border/50">
                    {filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan="6" className="py-10 text-center text-sm text-gray-400">
                          No users match the search/filter criteria.
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((u) => {
                        const isSelf = u._id === user?.id || u._id === user?._id;
                        const isSuperAdmin = u.role === "super_admin";

                        // Eligibility checks with specific explanatory reasons
                        let suspendEligible = true;
                        let suspendReason = "";
                        const isSuspended = u.status === "suspended";

                        if (isSelf) {
                          suspendEligible = false;
                          suspendReason = "You cannot suspend your own account.";
                        } else if (isSuperAdmin) {
                          suspendEligible = false;
                          suspendReason = "Super Admin accounts cannot be suspended.";
                        } else if (u.status === "revoked") {
                          suspendEligible = false;
                          suspendReason = "Account access has already been revoked.";
                        }

                        let revokeEligible = true;
                        let revokeReasonText = "";
                        if (isSelf) {
                          revokeEligible = false;
                          revokeReasonText = "You cannot revoke access for your own account.";
                        } else if (isSuperAdmin) {
                          revokeEligible = false;
                          revokeReasonText = "Super Admin accounts cannot be revoked.";
                        } else if (u.status === "revoked") {
                          revokeEligible = false;
                          revokeReasonText = "Account access is already revoked.";
                        }

                        return (
                          <tr key={u._id} className="hover:bg-gray-50/50 dark:hover:bg-vault-border/20 transition-colors">
                            {/* User details */}
                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-full bg-gradient-to-br from-primary-500/20 to-primary-700/20 text-primary-500 font-bold flex items-center justify-center text-xs">
                                  {u.name?.charAt(0)?.toUpperCase() || "?"}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <p className="font-semibold text-gray-900 dark:text-gray-100 truncate">{u.name}</p>
                                    {isSelf && (
                                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-purple-500/10 text-purple-400 font-bold">
                                        You
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-gray-400 truncate">{u.email}</p>
                                </div>
                              </div>
                            </td>

                            {/* Role */}
                            <td className="py-3.5 px-4">
                              <div className="flex flex-col items-start gap-1">
                                <span className={`px-2 py-0.5 rounded-md text-xs font-semibold border ${ROLE_BADGES[u.role] || ROLE_BADGES.employee}`}>
                                  {u.role}
                                </span>
                                {u.requestedRole && u.status === "pending_approval" && (
                                  <span className="text-[10px] text-amber-500 font-medium">
                                    Requested: {u.requestedRole}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Department */}
                            <td className="py-3.5 px-4">
                              {u.department ? (
                                <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-gray-100 dark:bg-vault-border/40 text-gray-700 dark:text-gray-300">
                                  {u.department}
                                </span>
                              ) : (
                                <span className="text-xs text-gray-400 italic">None</span>
                              )}
                            </td>

                            {/* Status */}
                            <td className="py-3.5 px-4">
                              <span className={`px-2 py-0.5 rounded-md text-xs font-semibold border capitalize ${STATUS_BADGES[u.status] || STATUS_BADGES.inactive}`}>
                                {u.status?.replace("_", " ")}
                              </span>
                            </td>

                            {/* Joined */}
                            <td className="py-3.5 px-4 text-xs text-gray-400 whitespace-nowrap">
                              {new Date(u.createdAt).toLocaleDateString()}
                            </td>

                            {/* Actions */}
                            <td className="py-3.5 px-4 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                {/* If pending approval, show Approve/Reject directly */}
                                {u.status === "pending_approval" ? (
                                  <>
                                    <button
                                      onClick={() => handleOpenApproveModal(u)}
                                      disabled={actionBusy}
                                      className="px-2.5 py-1 text-xs font-bold rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25 transition-all"
                                      title="Approve registration"
                                    >
                                      ✓ Approve
                                    </button>
                                    <button
                                      onClick={() => handleOpenRejectModal(u)}
                                      disabled={actionBusy}
                                      className="px-2.5 py-1 text-xs font-bold rounded-lg bg-red-500/15 text-red-400 border border-red-500/30 hover:bg-red-500/25 transition-all"
                                      title="Reject registration"
                                    >
                                      ✕ Reject
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    {/* Action 1: Edit Role Button */}
                                    <button
                                      onClick={() => {
                                        setSelectedUser(u);
                                        setNewRole(u.role);
                                        setShowRoleModal(true);
                                      }}
                                      disabled={isSelf || isSuperAdmin || actionBusy}
                                      className="p-1.5 rounded-lg text-gray-400 hover:text-purple-400 hover:bg-purple-500/10 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                                      title={isSelf ? "You cannot change your own role." : (isSuperAdmin ? "Super Admin role cannot be modified." : "Change Role")}
                                    >
                                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                                      </svg>
                                    </button>

                                    {/* Action 2: Assign Department Button */}
                                    <button
                                      onClick={() => {
                                        setSelectedUser(u);
                                        setNewUserDept(u.department || "");
                                        setShowDeptModal(true);
                                      }}
                                      disabled={actionBusy}
                                      className="p-1.5 rounded-lg text-gray-400 hover:text-blue-400 hover:bg-blue-500/10 transition-all"
                                      title="Assign Department"
                                    >
                                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                                      </svg>
                                    </button>

                                    {/* Action 3: Suspend / Reactivate User Button */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (suspendEligible && !actionBusy) {
                                          handleOpenSuspendModal(u, isSuspended);
                                        }
                                      }}
                                      disabled={!suspendEligible || actionBusy}
                                      className={`p-1.5 rounded-lg transition-all ${
                                        !suspendEligible
                                          ? "text-gray-400/40 dark:text-gray-600 cursor-not-allowed opacity-40"
                                          : isSuspended
                                          ? "text-emerald-500 hover:text-emerald-400 hover:bg-emerald-500/15 cursor-pointer shadow-sm"
                                          : "text-amber-500 hover:text-amber-400 hover:bg-amber-500/15 cursor-pointer shadow-sm"
                                      }`}
                                      title={!suspendEligible ? suspendReason : (isSuspended ? "Reactivate Suspended User" : "Suspend User Account")}
                                      aria-label={!suspendEligible ? suspendReason : (isSuspended ? "Reactivate User" : "Suspend User")}
                                    >
                                      {isSuspended ? (
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                        </svg>
                                      ) : (
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 9v6m4-6v6m7-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                                        </svg>
                                      )}
                                    </button>

                                    {/* Action 4: Revoke User Access Button */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (revokeEligible && !actionBusy) {
                                          handleOpenRevokeModal(u);
                                        }
                                      }}
                                      disabled={!revokeEligible || actionBusy}
                                      className={`p-1.5 rounded-lg transition-all ${
                                        !revokeEligible
                                          ? "text-gray-400/40 dark:text-gray-600 cursor-not-allowed opacity-40"
                                          : "text-rose-500 hover:text-rose-400 hover:bg-rose-500/15 cursor-pointer shadow-sm"
                                      }`}
                                      title={!revokeEligible ? revokeReasonText : "Revoke User Access & Permissions"}
                                      aria-label={!revokeEligible ? revokeReasonText : "Revoke User Access"}
                                    >
                                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                                      </svg>
                                    </button>

                                    {/* Action 5: Delete User Button */}
                                    <button
                                      onClick={() => {
                                        setSelectedUser(u);
                                        setShowDeleteUserModal(true);
                                      }}
                                      disabled={isSelf || isSuperAdmin || actionBusy}
                                      className="p-1.5 rounded-lg text-gray-400 hover:text-red-400 hover:bg-red-500/10 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                                      title={isSelf ? "You cannot delete your own account." : (isSuperAdmin ? "Super Admin accounts cannot be deleted." : "Delete User")}
                                    >
                                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                      </svg>
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}



        {/* ──────────────────────────────────────────────
            SECTION 3 & 4: DEPARTMENT MANAGEMENT TAB
        ────────────────────────────────────────────── */}
        {currentTab === "departments" && (
          <div className="space-y-6">
            {/* Header / Actions Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
              <div className="relative flex-1 max-w-md">
                <input
                  type="text"
                  value={deptSearch}
                  onChange={(e) => setDeptSearch(e.target.value)}
                  placeholder="Search departments or managers..."
                  className="w-full pl-9 pr-4 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                />
                <svg className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
              </div>

              <button
                onClick={() => {
                  setDeptForm({ name: "", description: "", managerId: "" });
                  setShowCreateDeptModal(true);
                }}
                className="flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl bg-gradient-to-r from-primary-600 to-primary-700 text-white shadow-md shadow-primary-500/20 hover:from-primary-500 hover:to-primary-600 transition-all self-start sm:self-auto"
              >
                <span>+</span>
                <span>Create Department</span>
              </button>
            </div>

            {/* Department Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredDepartments.length === 0 ? (
                <div className="col-span-full py-12 text-center p-6 rounded-2xl border border-dashed border-gray-300 dark:border-vault-border">
                  <p className="text-gray-400 text-sm">No departments found.</p>
                </div>
              ) : (
                filteredDepartments.map((dept) => (
                  <div
                    key={dept._id}
                    className="p-5 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm flex flex-col justify-between hover:border-primary-500/30 transition-all"
                  >
                    <div>
                      {/* Top row: Name & badges */}
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="font-bold text-gray-900 dark:text-gray-100 text-lg">{dept.name}</h4>
                          <p className="text-xs text-gray-400 mt-1 line-clamp-2">
                            {dept.description || "No description provided."}
                          </p>
                        </div>
                        <div className="w-8 h-8 rounded-xl bg-primary-500/10 text-primary-400 flex items-center justify-center font-bold text-sm shrink-0">
                          🏢
                        </div>
                      </div>

                      {/* Manager Section */}
                      <div className="mt-4 p-3 rounded-xl bg-gray-50 dark:bg-vault-dark/50 border border-gray-100 dark:border-vault-border/50">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-gray-400">Department Head:</span>
                          <button
                            onClick={() => {
                              setEditingDept(dept);
                              setSelectedManagerId(dept.managerId?._id || "");
                              setShowAssignManagerModal(true);
                            }}
                            className="text-primary-500 hover:underline font-semibold"
                          >
                            {dept.managerId ? "Reassign" : "+ Assign Head"}
                          </button>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2">
                          {dept.managerId ? (
                            <>
                              <div className="w-6 h-6 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center text-xs font-bold">
                                {dept.managerId.name?.charAt(0)}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-gray-800 dark:text-gray-200 truncate">
                                  {dept.managerId.name}
                                </p>
                                <p className="text-[10px] text-gray-400 truncate">{dept.managerId.email}</p>
                              </div>
                            </>
                          ) : (
                            <span className="text-xs text-amber-500/90 italic">No Manager Assigned</span>
                          )}
                        </div>
                      </div>

                      {/* Stat Counters */}
                      <div className="mt-4 grid grid-cols-2 gap-2 text-center text-xs">
                        <div className="p-2 rounded-lg bg-gray-50 dark:bg-vault-dark/30 border border-gray-100 dark:border-vault-border/30">
                          <span className="text-gray-400 block text-[11px]">Employees</span>
                          <span className="font-bold text-gray-800 dark:text-gray-200 text-sm">
                            {dept.employeeCount || 0}
                          </span>
                        </div>
                        <div className="p-2 rounded-lg bg-gray-50 dark:bg-vault-dark/30 border border-gray-100 dark:border-vault-border/30">
                          <span className="text-gray-400 block text-[11px]">Secrets</span>
                          <span className="font-bold text-gray-800 dark:text-gray-200 text-sm">
                            {dept.credentialCount || 0}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Department Actions Footer */}
                    <div className="mt-5 pt-3 border-t border-gray-100 dark:border-vault-border/50 flex items-center justify-between text-xs">
                      <button
                        onClick={() => {
                          setEditingDept(dept);
                          setShowEditDeptModal(true);
                        }}
                        className="text-gray-500 dark:text-gray-400 hover:text-primary-500 font-medium"
                      >
                        Edit Details
                      </button>

                      <button
                        onClick={() => {
                          setDeptToDelete(dept);
                          setReassignTargetDept("");
                          setShowDeleteDeptModal(true);
                        }}
                        className="text-red-500 hover:text-red-400 font-medium"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* ──────────────────────────────────────────────
            SECTION 5: ACCESS REQUESTS TAB
        ────────────────────────────────────────────── */}
        {currentTab === "requests" && (
          <div className="space-y-6">
            {/* Filter Bar */}
            <div className="flex items-center justify-between p-4 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
              <div className="flex items-center gap-2">
                {["pending", "approved", "rejected", "all"].map((status) => (
                  <button
                    key={status}
                    onClick={() => setRequestStatusFilter(status)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize transition-all ${
                      requestStatusFilter === status
                        ? "bg-primary-500/15 text-primary-400 border border-primary-500/30"
                        : "text-gray-400 hover:bg-gray-100 dark:hover:bg-vault-border/30"
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>

              <span className="text-xs text-gray-400">
                {filteredRequests.length} request(s) listed
              </span>
            </div>

            {/* Requests Table */}
            <div className="rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="bg-gray-50/50 dark:bg-vault-dark/40 border-b border-gray-200 dark:border-vault-border text-xs text-gray-400 font-semibold uppercase">
                      <th className="py-3.5 px-4">Requester</th>
                      <th className="py-3.5 px-4">Target Resource</th>
                      <th className="py-3.5 px-4">Type</th>
                      <th className="py-3.5 px-4">Reason</th>
                      <th className="py-3.5 px-4">Status</th>
                      <th className="py-3.5 px-4">Date</th>
                      <th className="py-3.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-vault-border/50">
                    {filteredRequests.length === 0 ? (
                      <tr>
                        <td colSpan="7" className="py-10 text-center text-sm text-gray-400">
                          No access requests found with status '{requestStatusFilter}'.
                        </td>
                      </tr>
                    ) : (
                      filteredRequests.map((req) => (
                        <tr key={req._id} className="hover:bg-gray-50/50 dark:hover:bg-vault-border/20">
                          {/* Requester */}
                          <td className="py-3.5 px-4">
                            <p className="font-semibold text-gray-900 dark:text-gray-100">{req.requesterId?.name || "Unknown"}</p>
                            <p className="text-xs text-gray-400">{req.requesterId?.email}</p>
                          </td>

                          {/* Resource Name */}
                          <td className="py-3.5 px-4">
                            <span className="font-medium text-gray-800 dark:text-gray-200">{req.resourceName}</span>
                            <span className="block text-[11px] text-gray-400 capitalize">{req.category}</span>
                          </td>

                          {/* Type */}
                          <td className="py-3.5 px-4 text-xs font-mono text-gray-400">
                            {req.requestType?.replace(/_/g, " ")}
                          </td>

                          {/* Reason */}
                          <td className="py-3.5 px-4 text-xs text-gray-400 max-w-xs truncate" title={req.reason}>
                            {req.reason}
                          </td>

                          {/* Status */}
                          <td className="py-3.5 px-4">
                            <span
                              className={`px-2 py-0.5 rounded-md text-xs font-semibold capitalize border ${
                                req.status === "approved"
                                  ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                                  : req.status === "rejected"
                                  ? "bg-red-500/10 text-red-400 border-red-500/20"
                                  : req.status === "expired"
                                  ? "bg-gray-500/10 text-gray-400 border-gray-500/20"
                                  : "bg-amber-500/10 text-amber-400 border-amber-500/20 animate-pulse"
                              }`}
                            >
                              {req.status}
                            </span>
                          </td>

                          {/* Date */}
                          <td className="py-3.5 px-4 text-xs text-gray-400 whitespace-nowrap">
                            {new Date(req.createdAt).toLocaleDateString()}
                          </td>

                          {/* Review Action */}
                          <td className="py-3.5 px-4 text-right">
                            {req.status === "pending" ? (
                              <button
                                onClick={() => {
                                  setSelectedRequest(req);
                                  setReviewAction("approved");
                                  setShowReviewRequestModal(true);
                                }}
                                className="px-3 py-1 text-xs font-bold rounded-lg bg-primary-600 text-white hover:bg-primary-500 transition-all shadow-sm"
                              >
                                Review Request
                              </button>
                            ) : (
                              <span className="text-xs text-gray-400 italic">Reviewed</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}



        {/* ──────────────────────────────────────────────
            SECTION 6: CREDENTIAL INVENTORY TAB
        ────────────────────────────────────────────── */}
        {currentTab === "credentials" && (
          <div className="space-y-6">
            {/* Filter Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
              <div className="flex items-center gap-3 flex-1">
                <div className="relative flex-1 max-w-md">
                  <input
                    type="text"
                    value={credSearch}
                    onChange={(e) => setCredSearch(e.target.value)}
                    placeholder="Search company credentials by name, user, category..."
                    className="w-full pl-9 pr-4 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                  />
                  <svg className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                </div>

                <select
                  value={credDeptFilter}
                  onChange={(e) => setCredDeptFilter(e.target.value)}
                  className="px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-700 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                >
                  <option value="all">All Departments</option>
                  {departments.map((d) => (
                    <option key={d._id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <Link
                to="/admin/credentials"
                className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-primary-500/30 text-primary-400 hover:bg-primary-500/10 transition-all text-center"
              >
                Full Vault & Password Reveal →
              </Link>
            </div>

            {/* Credential Table */}
            <div className="rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="bg-gray-50/50 dark:bg-vault-dark/40 border-b border-gray-200 dark:border-vault-border text-xs text-gray-400 font-semibold uppercase">
                      <th className="py-3.5 px-4">Credential Name</th>
                      <th className="py-3.5 px-4">Username / Identity</th>
                      <th className="py-3.5 px-4">Category</th>
                      <th className="py-3.5 px-4">Department</th>
                      <th className="py-3.5 px-4">Expiry Status</th>
                      <th className="py-3.5 px-4">Access Level</th>
                      <th className="py-3.5 px-4">Encryption</th>
                      <th className="py-3.5 px-4">Last Rotated</th>
                      <th className="py-3.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-vault-border/50">
                    {filteredCredentials.length === 0 ? (
                      <tr>
                        <td colSpan="9" className="py-10 text-center text-sm text-gray-400">
                          No company credentials found.
                        </td>
                      </tr>
                    ) : (
                      filteredCredentials.map((c) => {
                        const icon = CATEGORY_ICONS[c.category] || "🔑";
                        const name = c.credentialName || c.siteName || "Unnamed Credential";
                        return (
                          <tr key={c._id} className="hover:bg-gray-50/50 dark:hover:bg-vault-border/20">
                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-2">
                                <span className="text-base">{icon}</span>
                                <span className="font-semibold text-gray-900 dark:text-gray-100">{name}</span>
                              </div>
                            </td>
                            <td className="py-3.5 px-4 font-mono text-xs text-gray-600 dark:text-gray-300">
                              {c.username}
                            </td>
                            <td className="py-3.5 px-4">
                              <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-gray-100 dark:bg-vault-border/40 text-gray-700 dark:text-gray-300 capitalize">
                                {c.category?.replace(/_/g, " ")}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-xs text-gray-400">
                              {c.department || "General"}
                            </td>
                            <td className="py-3.5 px-4">
                              {c.status === "expired" ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-500 border border-rose-500/20">
                                  Expired {c.remainingDays !== null ? `(${Math.abs(c.remainingDays)}d ago)` : ""}
                                </span>
                              ) : c.status === "expiring_soon" ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-500 border border-amber-500/20">
                                  Expires in {c.remainingDays}d
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                                  Active
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-blue-500/10 text-blue-400 border border-blue-500/20 capitalize">
                                {c.accessLevel || "private"}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-xs font-bold text-emerald-400">
                              AES-256-GCM
                            </td>
                            <td className="py-3.5 px-4 text-xs text-gray-400 whitespace-nowrap">
                              {new Date(c.updatedAt).toLocaleDateString()}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <button
                                onClick={() => {
                                  setShareTargetCred(c);
                                  setShowShareModal(true);
                                }}
                                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 border border-indigo-500/20 transition-all inline-flex items-center gap-1.5"
                                title="Share Credential with Employee"
                              >
                                <span>🤝</span>
                                <span>Share</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}



        {/* ──────────────────────────────────────────────
            SECTION 7: SECURITY & AUDIT TAB
        ────────────────────────────────────────────── */}
        {currentTab === "security" && stats && (
          <div className="space-y-6">
            <div className="flex items-center justify-between p-4 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
              <div>
                <h3 className="font-bold text-gray-900 dark:text-gray-100 text-base">Real-Time Security Activity Stream</h3>
                <p className="text-xs text-gray-400">Tracks logins, credential modifications, and permission updates</p>
              </div>
              <Link
                to="/admin/audit-log"
                className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-primary-600 text-white hover:bg-primary-500 transition-all shadow-sm"
              >
                Comprehensive Audit Center →
              </Link>
            </div>

            <div className="p-6 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
              <div className="space-y-4">
                {stats.recentActivity?.length === 0 ? (
                  <p className="text-center text-sm text-gray-400 py-8">No recent security events recorded.</p>
                ) : (
                  stats.recentActivity?.map((act, idx) => (
                    <div
                      key={act._id || idx}
                      className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-vault-dark/40 border border-gray-100 dark:border-vault-border/40 hover:border-primary-500/20 transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-primary-500/10 text-primary-400 flex items-center justify-center text-sm">
                          ⚡
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-gray-800 dark:text-gray-200">{act.description}</p>
                          <span className="text-[10px] font-mono text-purple-400 font-bold uppercase tracking-wider">
                            {act.action}
                          </span>
                        </div>
                      </div>
                      <span className="text-xs text-gray-400 whitespace-nowrap">
                        {new Date(act.timestamp).toLocaleString()}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* ──────────────────────────────────────────────
            ACTIVE SESSIONS TAB
        ────────────────────────────────────────────── */}
        {currentTab === "sessions" && (
          <AdminSessionsSection userRole="admin" />
        )}

        {/* ──────────────────────────────────────────────
            MODAL 1: CHANGE USER ROLE
        ────────────────────────────────────────────── */}
        {showRoleModal && selectedUser && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl p-6 max-w-md w-full shadow-2xl max-h-[90vh] overflow-y-auto">
              <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">
                Change Role for {selectedUser.name}
              </h3>
              <p className="text-xs text-gray-400 mt-1">
                Select the new company role for this employee.
              </p>

              <div className="mt-4 space-y-2">
                {[
                  { id: "employee", label: "Employee", desc: "Limited access based on department permissions" },
                  { id: "manager", label: "Manager", desc: "Controls department credentials & approves access" },
                  { id: "admin", label: "Admin", desc: "Full company-level administrative access" },
                ].map((r) => (
                  <label
                    key={r.id}
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                      newRole === r.id
                        ? "bg-primary-500/10 border-primary-500/50 text-gray-900 dark:text-gray-100"
                        : "border-gray-200 dark:border-vault-border text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-vault-border/20"
                    }`}
                  >
                    <input
                      type="radio"
                      name="role"
                      value={r.id}
                      checked={newRole === r.id}
                      onChange={(e) => setNewRole(e.target.value)}
                      className="mt-1"
                    />
                    <div>
                      <span className="text-sm font-bold block">{r.label}</span>
                      <span className="text-xs text-gray-400">{r.desc}</span>
                    </div>
                  </label>
                ))}
              </div>

              <div className="mt-6 flex items-center justify-end gap-3">
                <button
                  onClick={() => setShowRoleModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-400 hover:text-gray-200"
                >
                  Cancel
                </button>
                <button
                  onClick={handleChangeRole}
                  disabled={actionBusy}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-primary-600 text-white hover:bg-primary-500"
                >
                  {actionBusy ? "Saving..." : "Confirm Role Change"}
                </button>
              </div>
            </div>
          </div>
        )}



        {/* ──────────────────────────────────────────────
            MODAL 2: ASSIGN USER DEPARTMENT
        ────────────────────────────────────────────── */}
        {showDeptModal && selectedUser && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl p-6 max-w-md w-full shadow-2xl max-h-[90vh] overflow-y-auto">
              <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">
                Assign Department to {selectedUser.name}
              </h3>
              <p className="text-xs text-gray-400 mt-1">
                Moving a user immediately revokes access to previous department credentials.
              </p>

              <div className="mt-4">
                <label className="text-xs font-semibold text-gray-400 block mb-1">Target Department</label>
                <select
                  value={newUserDept}
                  onChange={(e) => setNewUserDept(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                >
                  <option value="">None / Unassigned</option>
                  {departments.map((d) => (
                    <option key={d._id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="mt-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-500 leading-relaxed">
                ⚠️ <strong>Security Notice:</strong> Changing department revokes all active and approved credential permissions from '{selectedUser.department || "previous department"}'.
              </div>

              <div className="mt-6 flex items-center justify-end gap-3">
                <button
                  onClick={() => setShowDeptModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-400 hover:text-gray-200"
                >
                  Cancel
                </button>
                <button
                  onClick={handleChangeDepartment}
                  disabled={actionBusy}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-primary-600 text-white hover:bg-primary-500"
                >
                  {actionBusy ? "Saving..." : "Update Department"}
                </button>
              </div>
            </div>
          </div>
        )}



        {/* ──────────────────────────────────────────────
            MODAL 3: DELETE USER
        ────────────────────────────────────────────── */}
        {showDeleteUserModal && selectedUser && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl p-6 max-w-md w-full shadow-2xl max-h-[90vh] overflow-y-auto">
              <h3 className="text-lg font-bold text-red-500">Delete User Account</h3>
              <p className="text-sm text-gray-300 mt-2">
                Are you sure you want to delete <strong>{selectedUser.name}</strong> ({selectedUser.email})?
              </p>
              <p className="text-xs text-gray-400 mt-1">
                This will unassign them from any department manager roles, remove them from all shared credentials, and permanently remove the account.
              </p>

              <div className="mt-6 flex items-center justify-end gap-3">
                <button
                  onClick={() => setShowDeleteUserModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-400 hover:text-gray-200"
                >
                  Cancel
                </button>
                <button
                  onClick={handleDeleteUser}
                  disabled={actionBusy}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-red-600 text-white hover:bg-red-500"
                >
                  {actionBusy ? "Deleting..." : "Permanently Delete"}
                </button>
              </div>
            </div>
          </div>
        )}



        {/* ──────────────────────────────────────────────
            MODAL: APPROVE REGISTRATION
        ────────────────────────────────────────────── */}
        {showApproveModal && userToApprove && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
              <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
                <span className="text-emerald-500">✓</span> Approve Registration
              </h3>
              <p className="text-xs text-gray-400">
                Assign an authorized role and department to approve <strong>{userToApprove.name}</strong> ({userToApprove.email}).
              </p>

              <div>
                <label className="text-xs font-semibold text-gray-400 block mb-1">Assign Role *</label>
                <select
                  value={approvalRole}
                  onChange={(e) => setApprovalRole(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500 capitalize"
                >
                  <option value="employee">Employee (Default)</option>
                  <option value="manager">Department Manager</option>
                  <option value="admin">Administrator</option>
                  <option value="developer">Developer</option>
                </select>
                {userToApprove.requestedRole && (
                  <p className="text-[11px] text-amber-500 mt-1">
                    Applicant requested: <span className="font-semibold">{userToApprove.requestedRole}</span>
                  </p>
                )}
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-400 block mb-1">Assign Department</label>
                <select
                  value={approvalDept}
                  onChange={(e) => setApprovalDept(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                >
                  <option value="">None / Unassigned</option>
                  {departments.map((d) => (
                    <option key={d._id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowApproveModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-400 hover:text-gray-200"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmApprove}
                  disabled={actionBusy}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 text-white hover:bg-emerald-500 shadow-md"
                >
                  {actionBusy ? "Approving..." : "Confirm Approval"}
                </button>
              </div>
            </div>
          </div>
        )}



        {/* ──────────────────────────────────────────────
            MODAL: REJECT REGISTRATION
        ────────────────────────────────────────────── */}
        {showRejectModal && userToReject && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
              <h3 className="text-lg font-bold text-red-500 flex items-center gap-2">
                <span>✕</span> Reject Registration
              </h3>
              <p className="text-xs text-gray-400">
                Are you sure you want to reject the registration application for <strong>{userToReject.name}</strong> ({userToReject.email})?
              </p>

              <div>
                <label className="text-xs font-semibold text-gray-400 block mb-1">Reason for Rejection (Optional)</label>
                <textarea
                  rows="3"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="e.g. Unverified email, outside organization, duplicate submission..."
                  className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowRejectModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-400 hover:text-gray-200"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmReject}
                  disabled={actionBusy}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-red-600 text-white hover:bg-red-500 shadow-md"
                >
                  {actionBusy ? "Rejecting..." : "Confirm Rejection"}
                </button>
              </div>
            </div>
          </div>
        )}



        {/* ──────────────────────────────────────────────
            MODAL: SUSPEND / REACTIVATE USER ACCOUNT
        ────────────────────────────────────────────── */}
        {showSuspendModal && userToSuspend && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
              <h3 className={`text-lg font-bold flex items-center gap-2 ${
                suspendTargetAction === "reactivate" ? "text-emerald-500" : "text-amber-500"
              }`}>
                <span>{suspendTargetAction === "reactivate" ? "✅" : "⏸️"}</span>
                <span>{suspendTargetAction === "reactivate" ? "Reactivate User Account" : "Suspend User Account"}</span>
              </h3>

              <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-gray-500">User:</span>
                  <span className="font-semibold text-gray-800 dark:text-gray-200">{userToSuspend.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Email:</span>
                  <span className="text-gray-600 dark:text-gray-400 font-mono">{userToSuspend.email}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Role:</span>
                  <span className="capitalize text-primary-500 font-medium">{userToSuspend.role}</span>
                </div>
                {userToSuspend.department && (
                  <div className="flex justify-between">
                    <span className="text-gray-500">Department:</span>
                    <span className="text-gray-700 dark:text-gray-300">{userToSuspend.department}</span>
                  </div>
                )}
              </div>

              <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                {suspendTargetAction === "reactivate" ? (
                  <>
                    Reactivating <strong>{userToSuspend.name}</strong> will restore their account to active status. They will be permitted to sign in to the vault with their existing credentials and 2FA.
                  </>
                ) : (
                  <>
                    Suspending <strong>{userToSuspend.name}</strong> will immediately terminate all their active sessions, invalidate active tokens, and prevent sign-in to the vault until reactivated by an administrator.
                  </>
                )}
              </p>

              {suspendTargetAction === "suspend" && (
                <div>
                  <label className="text-xs font-semibold text-gray-400 block mb-1">Suspension Reason (Optional)</label>
                  <textarea
                    rows="2"
                    value={suspendReason}
                    onChange={(e) => setSuspendReason(e.target.value)}
                    placeholder="e.g. Investigation pending, extended leave, security review..."
                    className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                  />
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowSuspendModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-400 hover:text-gray-200"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSuspend}
                  disabled={actionBusy}
                  className={`px-4 py-2 text-xs font-semibold rounded-xl text-white shadow-md transition-all ${
                    suspendTargetAction === "reactivate"
                      ? "bg-emerald-600 hover:bg-emerald-500"
                      : "bg-amber-600 hover:bg-amber-500"
                  }`}
                >
                  {actionBusy
                    ? (suspendTargetAction === "reactivate" ? "Reactivating..." : "Suspending...")
                    : (suspendTargetAction === "reactivate" ? "Reactivate Account" : "Confirm Suspension")}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ──────────────────────────────────────────────
            MODAL: REVOKE USER ACCOUNT
        ────────────────────────────────────────────── */}
        {showRevokeModal && userToRevoke && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
              <h3 className="text-lg font-bold text-rose-500 flex items-center gap-2">
                <span>⚠️</span> Revoke User Access
              </h3>

              <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-gray-500">User:</span>
                  <span className="font-semibold text-gray-800 dark:text-gray-200">{userToRevoke.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Email:</span>
                  <span className="text-gray-600 dark:text-gray-400 font-mono">{userToRevoke.email}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Role:</span>
                  <span className="capitalize text-primary-500 font-medium">{userToRevoke.role}</span>
                </div>
                {userToRevoke.department && (
                  <div className="flex justify-between">
                    <span className="text-gray-500">Department:</span>
                    <span className="text-gray-700 dark:text-gray-300">{userToRevoke.department}</span>
                  </div>
                )}
              </div>

              <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                Revoking access will immediately invalidate all active sessions, revoke granted credential shares, and permanently block <strong>{userToRevoke.name}</strong> from vault access. Credential ownership and encrypted vault data remain preserved.
              </p>

              <div>
                <label className="text-xs font-semibold text-gray-400 block mb-1">Revocation Reason (Optional)</label>
                <textarea
                  rows="3"
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                  placeholder="e.g. Employee offboarding, security violation, contract terminated..."
                  className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowRevokeModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-400 hover:text-gray-200"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmRevoke}
                  disabled={actionBusy}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-rose-600 text-white hover:bg-rose-500 shadow-md"
                >
                  {actionBusy ? "Revoking..." : "Revoke Account Access"}
                </button>
              </div>
            </div>
          </div>
        )}



        {/* ──────────────────────────────────────────────
            MODAL 4: CREATE DEPARTMENT
        ────────────────────────────────────────────── */}
        {showCreateDeptModal && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <form
              onSubmit={handleCreateDepartment}
              className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">Create New Department</h3>

              <div>
                <label className="text-xs font-semibold text-gray-400 block mb-1">Department Name *</label>
                <input
                  type="text"
                  required
                  value={deptForm.name}
                  onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                  placeholder="e.g. Engineering, Finance, Operations"
                  className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-400 block mb-1">Description</label>
                <textarea
                  rows="3"
                  value={deptForm.description}
                  onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })}
                  placeholder="Briefly describe department scope and responsibilities..."
                  className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-400 block mb-1">Department Head (Manager)</label>
                <select
                  value={deptForm.managerId}
                  onChange={(e) => setDeptForm({ ...deptForm, managerId: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                >
                  <option value="">None / Assign Later</option>
                  {managerCandidates.map((m) => (
                    <option key={m._id} value={m._id}>
                      {m.name} ({m.role}) - {m.email}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowCreateDeptModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-400 hover:text-gray-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-primary-600 text-white hover:bg-primary-500"
                >
                  {actionBusy ? "Creating..." : "Create Department"}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* ──────────────────────────────────────────────
            MODAL 5: EDIT DEPARTMENT
        ────────────────────────────────────────────── */}
        {showEditDeptModal && editingDept && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <form
              onSubmit={handleUpdateDepartment}
              className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">Edit Department Details</h3>

              <div>
                <label className="text-xs font-semibold text-gray-400 block mb-1">Department Name *</label>
                <input
                  type="text"
                  required
                  value={editingDept.name}
                  onChange={(e) => setEditingDept({ ...editingDept, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-400 block mb-1">Description</label>
                <textarea
                  rows="3"
                  value={editingDept.description || ""}
                  onChange={(e) => setEditingDept({ ...editingDept, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowEditDeptModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-400 hover:text-gray-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-primary-600 text-white hover:bg-primary-500"
                >
                  {actionBusy ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* ──────────────────────────────────────────────
            MODAL 6: ASSIGN DEPARTMENT MANAGER
        ────────────────────────────────────────────── */}
        {showAssignManagerModal && editingDept && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl p-6 max-w-md w-full shadow-2xl max-h-[90vh] overflow-y-auto">
              <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">
                Assign Manager for {editingDept.name}
              </h3>
              <p className="text-xs text-gray-400 mt-1">
                Select a Manager or Admin to lead this department.
              </p>

              <div className="mt-4">
                <label className="text-xs font-semibold text-gray-400 block mb-1">Department Head</label>
                <select
                  value={selectedManagerId}
                  onChange={(e) => setSelectedManagerId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                >
                  <option value="">None / Unassigned</option>
                  {managerCandidates.map((m) => (
                    <option key={m._id} value={m._id}>
                      {m.name} ({m.role}) - {m.email}
                    </option>
                  ))}
                </select>
              </div>

              <div className="mt-6 flex items-center justify-end gap-3">
                <button
                  onClick={() => setShowAssignManagerModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-400 hover:text-gray-200"
                >
                  Cancel
                </button>
                <button
                  onClick={handleAssignManager}
                  disabled={actionBusy}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-primary-600 text-white hover:bg-primary-500"
                >
                  {actionBusy ? "Saving..." : "Confirm Assignment"}
                </button>
              </div>
            </div>
          </div>
        )}



        {/* ──────────────────────────────────────────────
            MODAL 7: DELETE DEPARTMENT (SAFE WITH REASSIGNMENT)
        ────────────────────────────────────────────── */}
        {showDeleteDeptModal && deptToDelete && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl p-6 max-w-md w-full shadow-2xl max-h-[90vh] overflow-y-auto">
              <h3 className="text-lg font-bold text-red-500">Delete Department: {deptToDelete.name}</h3>

              {((deptToDelete.employeeCount || 0) > 0 || (deptToDelete.credentialCount || 0) > 0) ? (
                <div className="mt-3 space-y-3">
                  <p className="text-xs text-amber-400 leading-relaxed">
                    ⚠️ <strong>Safe Deletion Protection:</strong> This department currently has{" "}
                    <strong>{deptToDelete.employeeCount || 0} employee(s)</strong> and{" "}
                    <strong>{deptToDelete.credentialCount || 0} credential(s)</strong>. To prevent data loss, please select a department to transfer them to before deleting.
                  </p>

                  <div>
                    <label className="text-xs font-semibold text-gray-400 block mb-1">
                      Reassign Employees & Credentials To *
                    </label>
                    <select
                      value={reassignTargetDept}
                      onChange={(e) => setReassignTargetDept(e.target.value)}
                      required
                      className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                    >
                      <option value="">Select target department...</option>
                      {departments
                        .filter((d) => d._id !== deptToDelete._id)
                        .map((d) => (
                          <option key={d._id} value={d.name}>
                            {d.name}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-gray-400 mt-2">
                  This department has no active employees or credentials. It can be safely deleted.
                </p>
              )}

              <div className="mt-6 flex items-center justify-end gap-3">
                <button
                  onClick={() => setShowDeleteDeptModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-400 hover:text-gray-200"
                >
                  Cancel
                </button>
                <button
                  onClick={handleDeleteDepartment}
                  disabled={
                    actionBusy ||
                    (((deptToDelete.employeeCount || 0) > 0 || (deptToDelete.credentialCount || 0) > 0) &&
                      !reassignTargetDept)
                  }
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-red-600 text-white hover:bg-red-500 disabled:opacity-40"
                >
                  {actionBusy ? "Deleting..." : "Delete Department"}
                </button>
              </div>
            </div>
          </div>
        )}



        {/* ──────────────────────────────────────────────
            MODAL 8: REVIEW ACCESS REQUEST
        ────────────────────────────────────────────── */}
        {showReviewRequestModal && selectedRequest && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
              <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">Review Access Request</h3>

              <div className="p-3 rounded-xl bg-gray-50 dark:bg-vault-dark/50 border border-gray-200 dark:border-vault-border text-xs space-y-1">
                <p><strong>Employee:</strong> {selectedRequest.requesterId?.name} ({selectedRequest.requesterId?.email})</p>
                <p><strong>Requested Resource:</strong> {selectedRequest.resourceName}</p>
                <p><strong>Category:</strong> {selectedRequest.category}</p>
                <p><strong>Reason:</strong> {selectedRequest.reason}</p>
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-400 block mb-1">Decision</label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setReviewAction("approved")}
                    className={`py-2 px-3 text-xs font-bold rounded-xl border transition-all ${
                      reviewAction === "approved"
                        ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/40"
                        : "border-gray-200 dark:border-vault-border text-gray-400 hover:bg-gray-100 dark:hover:bg-vault-border/20"
                    }`}
                  >
                    ✓ Approve Access
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewAction("rejected")}
                    className={`py-2 px-3 text-xs font-bold rounded-xl border transition-all ${
                      reviewAction === "rejected"
                        ? "bg-red-500/15 text-red-400 border-red-500/40"
                        : "border-gray-200 dark:border-vault-border text-gray-400 hover:bg-gray-100 dark:hover:bg-vault-border/20"
                    }`}
                  >
                    ✕ Reject Access
                  </button>
                </div>
              </div>

              {reviewAction === "approved" && (
                <div>
                  <label className="text-xs font-semibold text-gray-400 block mb-1">Access Duration (Expiry)</label>
                  <select
                    value={reviewHours}
                    onChange={(e) => setReviewHours(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                  >
                    <option value={1}>1 Hour</option>
                    <option value={4}>4 Hours</option>
                    <option value={8}>8 Hours (Standard Work Shift)</option>
                    <option value={24}>24 Hours (1 Day)</option>
                    <option value={72}>3 Days</option>
                    <option value={168}>7 Days (1 Week)</option>
                  </select>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-gray-400 block mb-1">Review Note (Optional)</label>
                <input
                  type="text"
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="e.g. Approved for sprint maintenance"
                  className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-vault-border bg-gray-50 dark:bg-vault-dark text-gray-800 dark:text-gray-200 focus:outline-none focus:border-primary-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowReviewRequestModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-400 hover:text-gray-200"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleReviewRequest}
                  disabled={actionBusy}
                  className={`px-4 py-2 text-xs font-semibold rounded-xl text-white ${
                    reviewAction === "approved" ? "bg-emerald-600 hover:bg-emerald-500" : "bg-red-600 hover:bg-red-500"
                  }`}
                >
                  {actionBusy ? "Submitting..." : `Submit ${reviewAction === "approved" ? "Approval" : "Rejection"}`}
                </button>
              </div>
            </div>
          </div>
        )}



        <ShareCredentialModal
          isOpen={showShareModal}
          onClose={() => setShowShareModal(false)}
          credential={shareTargetCred}
          onSuccess={fetchAllData}
        />
      </div>
    </SidebarLayout>
  );
}
