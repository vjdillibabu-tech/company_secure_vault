import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import SidebarLayout from "../components/SidebarLayout";
import AddCredentialModal from "../components/AddCredentialModal";
import ShareCredentialModal from "../components/ShareCredentialModal";
import IdentityVerificationModal from "../components/IdentityVerificationModal";
import DeleteConfirmModal from "../components/DeleteConfirmModal";
import AdminSessionsSection from "../components/AdminSessionsSection";
import { CATEGORY_ICONS } from "../config/credentialConfig";

// Badge styling maps
const STATUS_BADGES = {
  active: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
  pending_approval: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 animate-pulse",
  suspended: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20",
  rejected: "bg-gray-500/10 text-gray-500 dark:text-gray-400 border-gray-500/20",
  inactive: "bg-gray-500/10 text-gray-500 dark:text-gray-400 border-gray-500/20",
};

const REQUEST_STATUS_BADGES = {
  pending: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 animate-pulse",
  approved: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
  rejected: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
  expired: "bg-gray-500/10 text-gray-500 dark:text-gray-400 border-gray-500/20",
};

const ACCESS_LEVEL_LABELS = {
  department: "Department",
  manager_only: "Manager Only",
  team_members: "Team Members",
  selected_employees: "Selected Employees",
  private: "Private",
};

export default function ManagerDashboard() {
  const { user, api, refreshUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  // Active tab (overview | vault | employees | requests | sharing | security)
  const currentTab = searchParams.get("tab") || "overview";
  const setTab = (tabName) => {
    setSearchParams({ tab: tabName });
  };

  // ── Data States ──
  const [stats, setStats] = useState(null);
  const [credentials, setCredentials] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [accessRequests, setAccessRequests] = useState([]);
  const [departmentShares, setDepartmentShares] = useState([]);
  const [expiryAlerts, setExpiryAlerts] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);

  // ── UI States ──
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState({ show: false, message: "", type: "success" });
  const [copiedKey, setCopiedKey] = useState(null);

  // ── Modals & Action States ──
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingCredential, setEditingCredential] = useState(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteTargetCred, setDeleteTargetCred] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Sharing Modal
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareTargetCred, setShareTargetCred] = useState(null);

  // Revoke Share Modal
  const [shareToRevoke, setShareToRevoke] = useState(null);
  const [showRevokeModal, setShowRevokeModal] = useState(false);
  const [revoking, setRevoking] = useState(false);

  // Access Request Review Modal
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [reviewAction, setReviewAction] = useState("approved"); // approved | rejected
  const [reviewHours, setReviewHours] = useState(8);
  const [reviewNote, setReviewNote] = useState("");
  const [reviewing, setReviewing] = useState(false);

  // Password Reveal States
  const [showVerifyModal, setShowVerifyModal] = useState(false);
  const [pendingRevealCredId, setPendingRevealCredId] = useState(null);
  const [revealedPasswords, setRevealedPasswords] = useState({});
  const [revealCountdowns, setRevealCountdowns] = useState({});
  const autoHideTimers = useRef({});
  const countdownIntervals = useRef({});

  // ── Filters & Search States ──
  const [credSearch, setCredSearch] = useState("");
  const [credStatusFilter, setCredStatusFilter] = useState("all");
  const [credCategoryFilter, setCredCategoryFilter] = useState("all");
  const [credAccessFilter, setCredAccessFilter] = useState("all");

  const [empSearch, setEmpSearch] = useState("");
  const [empStatusFilter, setEmpStatusFilter] = useState("all");

  const [reqStatusFilter, setReqStatusFilter] = useState("all");

  const [shareSearch, setShareSearch] = useState("");
  const [shareStatusFilter, setShareStatusFilter] = useState("all");
  const [shareScopeFilter, setShareScopeFilter] = useState("all");

  const [auditActionFilter, setAuditActionFilter] = useState("all");

  // ── Navigation Tabs Horizontal Scroll & Affordance ──
  const tabsContainerRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkTabScroll = useCallback(() => {
    const el = tabsContainerRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 6);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 6);
  }, []);

  useEffect(() => {
    checkTabScroll();
    const el = tabsContainerRef.current;
    if (!el) return;
    el.addEventListener("scroll", checkTabScroll, { passive: true });
    window.addEventListener("resize", checkTabScroll);
    return () => {
      el.removeEventListener("scroll", checkTabScroll);
      window.removeEventListener("resize", checkTabScroll);
    };
  }, [checkTabScroll]);

  // Set initial scroll position and keep active tab in view
  useEffect(() => {
    const el = tabsContainerRef.current;
    if (!el) return;
    if (currentTab === "overview") {
      el.scrollTo({ left: 0, behavior: "smooth" });
    } else {
      const activeBtn = el.querySelector(`[data-tab-id="${currentTab}"]`);
      if (activeBtn) {
        activeBtn.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
      }
    }
    const timer = setTimeout(checkTabScroll, 150);
    return () => clearTimeout(timer);
  }, [currentTab, checkTabScroll]);

  const scrollTabs = (direction) => {
    const el = tabsContainerRef.current;
    if (!el) return;
    const scrollAmount = direction === "left" ? -240 : 240;
    el.scrollBy({ left: scrollAmount, behavior: "smooth" });
  };

  // Toast Helper
  const showToast = (message, type = "success") => {
    setToast({ show: true, message, type });
    setTimeout(() => {
      setToast({ show: false, message: "", type: "success" });
    }, 4000);
  };

  // Copy helper
  const handleCopy = (text, key) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    showToast("Copied to clipboard!", "success");
    setTimeout(() => setCopiedKey(null), 2500);
  };

  // ──────────────────────────────────────────────
  // Fetch All Manager Data
  // ──────────────────────────────────────────────
  const fetchData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");

      const [
        statsRes,
        credsRes,
        empRes,
        reqsRes,
        sharesRes,
        alertsRes,
        logsRes,
      ] = await Promise.allSettled([
        api.get("/dashboard/stats"),
        api.get("/credentials"),
        api.get("/auth/department-employees"),
        api.get("/credentials/access-requests"),
        api.get("/credentials/department-shares"),
        api.get("/credentials/expiry-alerts"),
        api.get("/audit-logs/department"),
      ]);

      if (statsRes.status === "fulfilled") setStats(statsRes.value.data);
      if (credsRes.status === "fulfilled") setCredentials(credsRes.value.data.credentials || []);
      if (empRes.status === "fulfilled") setEmployees(empRes.value.data.employees || []);
      if (reqsRes.status === "fulfilled") setAccessRequests(reqsRes.value.data.accessRequests || []);
      if (sharesRes.status === "fulfilled") setDepartmentShares(sharesRes.value.data.shares || []);
      if (alertsRes.status === "fulfilled") setExpiryAlerts(alertsRes.value.data.alerts || []);
      if (logsRes.status === "fulfilled") setAuditLogs(logsRes.value.data.logs || []);
      if (typeof refreshUser === "function") {
        await refreshUser().catch(() => {});
      }
    } catch (err) {
      console.error("Manager dashboard data fetch error:", err);
      setError("Failed to load dashboard data. Please try again.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [api]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Cleanup auto-hide timers
  useEffect(() => {
    return () => {
      Object.values(autoHideTimers.current).forEach(clearTimeout);
      Object.values(countdownIntervals.current).forEach(clearInterval);
    };
  }, []);

  // ──────────────────────────────────────────────
  // Password Reveal & OTP Handlers
  // ──────────────────────────────────────────────
  const clearRevealTimers = (id) => {
    if (autoHideTimers.current[id]) {
      clearTimeout(autoHideTimers.current[id]);
      delete autoHideTimers.current[id];
    }
    if (countdownIntervals.current[id]) {
      clearInterval(countdownIntervals.current[id]);
      delete countdownIntervals.current[id];
    }
    setRevealCountdowns((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleRevealClick = (id) => {
    if (revealedPasswords[id]) {
      clearRevealTimers(id);
      setRevealedPasswords((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }
    setPendingRevealCredId(id);
    setShowVerifyModal(true);
  };

  const handleVerificationSuccess = async (revealToken, verifiedCredId) => {
    const credId = verifiedCredId || pendingRevealCredId;
    if (!credId) return;

    try {
      const res = await api.get(`/auth/password-reveal/${credId}/reveal`, {
        headers: { "x-reveal-token": revealToken },
      });

      const decryptedPass = res.data.password;
      setRevealedPasswords((prev) => ({ ...prev, [credId]: decryptedPass }));
      setShowVerifyModal(false);
      setPendingRevealCredId(null);
      showToast("Password revealed. Auto-hiding in 30 seconds.", "success");

      clearRevealTimers(credId);
      const AUTO_HIDE_SECONDS = 30;
      setRevealCountdowns((prev) => ({ ...prev, [credId]: AUTO_HIDE_SECONDS }));

      countdownIntervals.current[credId] = setInterval(() => {
        setRevealCountdowns((prev) => {
          const current = prev[credId] || 0;
          if (current <= 1) {
            if (countdownIntervals.current[credId]) {
              clearInterval(countdownIntervals.current[credId]);
              delete countdownIntervals.current[credId];
            }
            if (autoHideTimers.current[credId]) {
              clearTimeout(autoHideTimers.current[credId]);
              delete autoHideTimers.current[credId];
            }
            setRevealedPasswords((p) => {
              const next = { ...p };
              delete next[credId];
              return next;
            });
            const { [credId]: _, ...rest } = prev;
            return rest;
          }
          return { ...prev, [credId]: current - 1 };
        });
      }, 1000);

      autoHideTimers.current[credId] = setTimeout(() => {
        clearRevealTimers(credId);
        setRevealedPasswords((prev) => {
          const next = { ...prev };
          delete next[credId];
          return next;
        });
      }, AUTO_HIDE_SECONDS * 1000);
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to reveal password.", "error");
    }
  };

  // ──────────────────────────────────────────────
  // Credential Actions: Add, Edit, Delete
  // ──────────────────────────────────────────────
  const handleOpenAdd = () => {
    setEditingCredential(null);
    setShowAddModal(true);
  };

  const handleOpenEdit = (cred) => {
    setEditingCredential(cred);
    setShowAddModal(true);
  };

  const handleOpenDelete = (cred) => {
    setDeleteTargetCred(cred);
    setShowDeleteModal(true);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTargetCred) return;
    setDeleting(true);
    try {
      await api.delete(`/credentials/${deleteTargetCred._id}`);
      showToast("Credential deleted successfully.", "success");
      setShowDeleteModal(false);
      setDeleteTargetCred(null);
      fetchData(true);
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to delete credential.", "error");
    } finally {
      setDeleting(false);
    }
  };

  // ──────────────────────────────────────────────
  // Sharing Actions: Share & Revoke
  // ──────────────────────────────────────────────
  const handleOpenShare = (cred) => {
    setShareTargetCred(cred);
    setShowShareModal(true);
  };

  const handleOpenRevoke = (share) => {
    setShareToRevoke(share);
    setShowRevokeModal(true);
  };

  const handleConfirmRevoke = async () => {
    if (!shareToRevoke) return;
    setRevoking(true);
    try {
      await api.patch(`/credentials/shares/${shareToRevoke._id}/revoke`);
      showToast("Credential share revoked successfully.", "success");
      setShowRevokeModal(false);
      setShareToRevoke(null);
      fetchData(true);
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to revoke share.", "error");
    } finally {
      setRevoking(false);
    }
  };

  // ──────────────────────────────────────────────
  // Access Request Review Handlers
  // ──────────────────────────────────────────────
  const handleOpenReview = (request) => {
    setSelectedRequest(request);
    setReviewAction("approved");
    setReviewHours(8);
    setReviewNote("");
    setShowReviewModal(true);
  };

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    if (!selectedRequest) return;
    setReviewing(true);
    try {
      await api.put(`/credentials/access-requests/${selectedRequest._id}`, {
        status: reviewAction,
        expiresInHours: reviewAction === "approved" ? Number(reviewHours) : undefined,
        reviewNote,
      });
      showToast(`Access request ${reviewAction}.`, "success");
      setShowReviewModal(false);
      setSelectedRequest(null);
      fetchData(true);
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to review access request.", "error");
    } finally {
      setReviewing(false);
    }
  };

  // ──────────────────────────────────────────────
  // Dismiss Alert Handler
  // ──────────────────────────────────────────────
  const handleDismissAlert = async (alertId) => {
    try {
      await api.patch(`/credentials/expiry-alerts/${alertId}/dismiss`);
      setExpiryAlerts((prev) => prev.filter((a) => a._id !== alertId));
      showToast("Alert dismissed.", "success");
    } catch (err) {
      showToast("Failed to dismiss alert.", "error");
    }
  };

  // ──────────────────────────────────────────────
  // Filtered Lists
  // ──────────────────────────────────────────────
  const filteredCredentials = useMemo(() => {
    return credentials.filter((c) => {
      const name = (c.credentialName || c.siteName || "").toLowerCase();
      const userStr = (c.username || "").toLowerCase();
      const q = credSearch.toLowerCase();
      const matchSearch = !q || name.includes(q) || userStr.includes(q);

      const matchStatus =
        credStatusFilter === "all" ||
        (credStatusFilter === "active" && c.status === "active") ||
        (credStatusFilter === "expiring_soon" && c.status === "expiring_soon") ||
        (credStatusFilter === "expired" && c.status === "expired");

      const matchCat =
        credCategoryFilter === "all" || c.category === credCategoryFilter;

      const matchAccess =
        credAccessFilter === "all" || c.accessLevel === credAccessFilter;

      return matchSearch && matchStatus && matchCat && matchAccess;
    });
  }, [credentials, credSearch, credStatusFilter, credCategoryFilter, credAccessFilter]);

  const filteredEmployees = useMemo(() => {
    return employees.filter((e) => {
      const q = empSearch.toLowerCase();
      const matchSearch =
        !q ||
        (e.name || "").toLowerCase().includes(q) ||
        (e.email || "").toLowerCase().includes(q) ||
        (e.username || "").toLowerCase().includes(q);

      const matchStatus = empStatusFilter === "all" || e.status === empStatusFilter;
      return matchSearch && matchStatus;
    });
  }, [employees, empSearch, empStatusFilter]);

  const filteredRequests = useMemo(() => {
    return accessRequests.filter((r) => {
      if (reqStatusFilter === "all") return true;
      return r.status === reqStatusFilter;
    });
  }, [accessRequests, reqStatusFilter]);

  const filteredShares = useMemo(() => {
    return departmentShares.filter((s) => {
      const q = shareSearch.toLowerCase();
      const credName = (s.credentialId?.credentialName || s.credentialId?.siteName || "").toLowerCase();
      const empName = (s.sharedWithUserId?.name || "").toLowerCase();
      const empEmail = (s.sharedWithUserId?.email || "").toLowerCase();
      const sharerName = (s.sharedByUserId?.name || "").toLowerCase();
      const scope = (s.sharingScope || (s.isDepartmentWide ? "Department-wide" : "Direct Employee")).toLowerCase();

      const matchSearch =
        !q ||
        credName.includes(q) ||
        empName.includes(q) ||
        empEmail.includes(q) ||
        sharerName.includes(q) ||
        scope.includes(q);

      const matchStatus = shareStatusFilter === "all" || s.status === shareStatusFilter;

      let matchScope = true;
      if (shareScopeFilter === "direct") matchScope = s.sharingScope === "Direct Employee" || !s.isDepartmentWide;
      if (shareScopeFilter === "department") matchScope = s.sharingScope === "Department-wide" || s.isDepartmentWide;

      return matchSearch && matchStatus && matchScope;
    });
  }, [departmentShares, shareSearch, shareStatusFilter, shareScopeFilter]);

  const filteredAuditLogs = useMemo(() => {
    return auditLogs.filter((l) => {
      if (auditActionFilter === "all") return true;
      if (auditActionFilter === "reveal") return l.action === "PASSWORD_REVEALED" || l.action === "CREDENTIAL_PASSWORD_REVEALED";
      if (auditActionFilter === "sharing") return l.action === "SHARE_CREDENTIAL" || l.action === "REVOKE_SHARE";
      if (auditActionFilter === "requests") return l.action.startsWith("ACCESS_");
      if (auditActionFilter === "unauthorized") return l.action === "UNAUTHORIZED_ATTEMPT";
      return l.action === auditActionFilter;
    });
  }, [auditLogs, auditActionFilter]);

  const pendingRequestsCount = useMemo(() => {
    return accessRequests.filter((r) => r.status === "pending").length;
  }, [accessRequests]);

  const expiringCredentialsCount = useMemo(() => {
    return credentials.filter((c) => c.status === "expiring_soon" || c.status === "expired").length;
  }, [credentials]);

  const activeSharesCount = useMemo(() => {
    return departmentShares.filter((s) => s.status === "active").length;
  }, [departmentShares]);

  const revokedSharesCount = useMemo(() => {
    return departmentShares.filter((s) => s.status === "revoked").length;
  }, [departmentShares]);

  const totalSharesCount = useMemo(() => {
    return departmentShares.length;
  }, [departmentShares]);

  const departmentName = user?.department || stats?.overview?.department || null;

  return (
    <SidebarLayout>
      <div className="min-h-screen bg-gray-50/50 dark:bg-vault-dark text-gray-900 dark:text-gray-100 p-4 sm:p-6 lg:p-8 min-w-0 max-w-full">
        <div className="max-w-7xl mx-auto space-y-6 min-w-0">

          {/* ─────────────────────────────────────────────────────────────
              HEADER & DEPARTMENT IDENTITY
          ───────────────────────────────────────────────────────────── */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-gray-100">
                  Manager Dashboard
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wider bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                  Manager
                </span>
                {departmentName ? (
                  <span className="flex items-center gap-1.5 px-3 py-0.5 rounded-full text-xs font-medium bg-primary-500/10 text-primary-600 dark:text-primary-400 border border-primary-500/20">
                    <span>🏢</span>
                    <span>{departmentName} Department</span>
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                    ⚠️ No Department Assigned
                  </span>
                )}
              </div>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                Department-level credential vault, team authorization, and security monitoring.
              </p>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                onClick={() => fetchData(true)}
                disabled={refreshing}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-gray-200 dark:border-vault-border text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-vault-border/50 transition-all disabled:opacity-50"
                title="Refresh dashboard data"
              >
                <span className={`text-sm ${refreshing ? "animate-spin" : ""}`}>🔄</span>
                <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
              </button>

              <button
                onClick={handleOpenAdd}
                disabled={!departmentName}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-primary-600 to-primary-500 text-white text-xs font-semibold shadow-md shadow-primary-500/20 hover:shadow-primary-500/30 hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
              >
                <span className="text-base font-bold leading-none">+</span>
                <span>Add Credential</span>
              </button>
            </div>
          </div>

          {/* Missing Department Warning */}
          {!departmentName && (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 flex items-start gap-3 shadow-sm">
              <span className="text-2xl leading-none">⚠️</span>
              <div>
                <h3 className="font-semibold text-sm">Department Assignment Required</h3>
                <p className="text-xs mt-0.5 text-amber-700 dark:text-amber-400">
                  You are not currently assigned to any department. Credential creation, employee management, and access review features require an assigned department. Please contact a Company Administrator.
                </p>
              </div>
            </div>
          )}

          {/* ─────────────────────────────────────────────────────────────
              DASHBOARD MODULE TABS
          ───────────────────────────────────────────────────────────── */}
          <div className="relative group min-w-0 max-w-full">
            {/* Left Scroll Navigation Button */}
            {canScrollLeft && (
              <button
                type="button"
                onClick={() => scrollTabs("left")}
                aria-label="Scroll tabs left"
                className="absolute -left-2.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-lg flex items-center justify-center text-xs text-gray-700 dark:text-gray-200 hover:scale-110 active:scale-95 transition-all focus:outline-none focus:ring-2 focus:ring-primary-500"
              >
                ◀
              </button>
            )}

            {/* Scrollable Tabs Track */}
            <div
              ref={tabsContainerRef}
              className="flex items-center gap-2 overflow-x-auto px-1 py-1.5 scrollbar-thin scroll-smooth overscroll-x-contain max-w-full min-w-0"
              style={{ WebkitOverflowScrolling: "touch" }}
            >
              {[
                { id: "overview", label: "Department Overview", icon: "📊" },
                { id: "vault", label: "Credential Vault", icon: "🔑", count: credentials.length },
                { id: "employees", label: "Employee Management", icon: "👥", count: employees.length },
                { id: "requests", label: "Access Requests", icon: "🛡️", badge: pendingRequestsCount, badgeColor: "bg-amber-500" },
                { id: "sharing", label: "Password Sharing", icon: "🔗", count: activeSharesCount },
                { id: "sessions", label: "Active Sessions", icon: "💻" },
                { id: "security", label: "Security Monitoring", icon: "🔒", badge: expiringCredentialsCount, badgeColor: "bg-rose-500" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  data-tab-id={tab.id}
                  onClick={() => setTab(tab.id)}
                  className={`shrink-0 flex items-center gap-2 px-3.5 sm:px-4 py-2 sm:py-2.5 min-h-[44px] rounded-xl text-xs font-semibold whitespace-nowrap transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${
                    currentTab === tab.id
                      ? "bg-primary-600 text-white shadow-md shadow-primary-500/20"
                      : "bg-white dark:bg-vault-card text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-vault-border hover:bg-gray-100 dark:hover:bg-vault-border/50"
                  }`}
                >
                  <span className="text-sm">{tab.icon}</span>
                  <span>{tab.label}</span>
                  {tab.count !== undefined && (
                    <span
                      className={`ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${
                        currentTab === tab.id
                          ? "bg-white/20 text-white"
                          : "bg-gray-100 dark:bg-vault-border text-gray-600 dark:text-gray-400"
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                  {tab.badge !== undefined && tab.badge > 0 && (
                    <span
                      className={`ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold text-white ${tab.badgeColor} animate-pulse`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* Right Scroll Navigation Button */}
            {canScrollRight && (
              <button
                type="button"
                onClick={() => scrollTabs("right")}
                aria-label="Scroll tabs right"
                className="absolute -right-2.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-lg flex items-center justify-center text-xs text-gray-700 dark:text-gray-200 hover:scale-110 active:scale-95 transition-all focus:outline-none focus:ring-2 focus:ring-primary-500"
              >
                ▶
              </button>
            )}
          </div>

          {/* ─────────────────────────────────────────────────────────────
              MODULE 1: DEPARTMENT OVERVIEW TAB
          ───────────────────────────────────────────────────────────── */}
          {currentTab === "overview" && (
            <div className="space-y-6">
              {/* KPI Cards Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                {/* 1. Department Employees */}
                <div className="p-5 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium text-gray-500 dark:text-gray-400">Department Team</span>
                    <span className="p-2 rounded-xl bg-blue-500/10 text-blue-500 text-base">👥</span>
                  </div>
                  <div className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                    {stats?.overview?.users ?? employees.length}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    <span className="text-emerald-500 font-semibold">{stats?.overview?.activeUsers ?? employees.filter((e) => e.status === "active").length}</span> active members
                  </p>
                </div>

                {/* 2. Department Credentials */}
                <div className="p-5 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium text-gray-500 dark:text-gray-400">Total Credentials</span>
                    <span className="p-2 rounded-xl bg-purple-500/10 text-purple-500 text-base">🔑</span>
                  </div>
                  <div className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                    {stats?.overview?.secrets ?? credentials.length}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    Department-authorized assets
                  </p>
                </div>

                {/* 3. Active Credential Shares */}
                <div className="p-5 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium text-gray-500 dark:text-gray-400">Active Shares</span>
                    <span className="p-2 rounded-xl bg-indigo-500/10 text-indigo-500 text-base">🔗</span>
                  </div>
                  <div className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                    {stats?.overview?.activeShares ?? activeSharesCount}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    Employee delegated grants
                  </p>
                </div>

                {/* 4. Pending Access Requests */}
                <div className="p-5 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium text-gray-500 dark:text-gray-400">Pending Requests</span>
                    <span className="p-2 rounded-xl bg-amber-500/10 text-amber-500 text-base">🛡️</span>
                  </div>
                  <div className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                    {pendingRequestsCount}
                  </div>
                  <p className="text-xs text-amber-600 dark:text-amber-400 mt-1 font-medium">
                    {pendingRequestsCount > 0 ? "Requires your review" : "Up to date"}
                  </p>
                </div>

                {/* 5. Expiring & Expired */}
                <div className="p-5 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium text-gray-500 dark:text-gray-400">Expiry Risk</span>
                    <span className="p-2 rounded-xl bg-rose-500/10 text-rose-500 text-base">⏰</span>
                  </div>
                  <div className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                    {expiringCredentialsCount}
                  </div>
                  <p className="text-xs text-rose-600 dark:text-rose-400 mt-1 font-medium">
                    Expiring soon or expired
                  </p>
                </div>
              </div>

              {/* Middle Section: Credential Health & Quick Actions */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Credential Health Breakdown */}
                <div className="lg:col-span-2 p-6 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                  <h2 className="text-base font-bold mb-4 flex items-center justify-between">
                    <span>Department Credential Health</span>
                    <span className="text-xs font-normal text-gray-500">Live DB Metrics</span>
                  </h2>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-center">
                      <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                        {stats?.health?.healthy ?? credentials.filter((c) => c.status === "active").length}
                      </p>
                      <p className="text-xs text-emerald-700 dark:text-emerald-300 font-medium mt-1">Healthy</p>
                    </div>

                    <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-center">
                      <p className="text-2xl font-bold text-amber-600 dark:text-amber-400">
                        {stats?.health?.expiring ?? credentials.filter((c) => c.status === "expiring_soon").length}
                      </p>
                      <p className="text-xs text-amber-700 dark:text-amber-300 font-medium mt-1">Expiring Soon</p>
                    </div>

                    <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-center">
                      <p className="text-2xl font-bold text-rose-600 dark:text-rose-400">
                        {stats?.health?.expired ?? credentials.filter((c) => c.status === "expired").length}
                      </p>
                      <p className="text-xs text-rose-700 dark:text-rose-300 font-medium mt-1">Expired</p>
                    </div>

                    <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-center">
                      <p className="text-2xl font-bold text-red-600 dark:text-red-400">
                        {stats?.health?.breached ?? credentials.filter((c) => c.compromised).length}
                      </p>
                      <p className="text-xs text-red-700 dark:text-red-300 font-medium mt-1">Breach Alerts</p>
                    </div>
                  </div>

                  {/* Progress bar visual */}
                  <div className="mt-5 space-y-1.5">
                    <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400 font-medium">
                      <span>Health Distribution</span>
                      <span>Total: {credentials.length} credentials</span>
                    </div>
                    <div className="h-3 w-full bg-gray-100 dark:bg-vault-border rounded-full overflow-hidden flex">
                      {credentials.length > 0 ? (
                        <>
                          <div
                            style={{
                              width: `${(credentials.filter((c) => c.status === "active" && !c.compromised).length / credentials.length) * 100}%`,
                            }}
                            className="bg-emerald-500 transition-all"
                            title="Healthy"
                          />
                          <div
                            style={{
                              width: `${(credentials.filter((c) => c.status === "expiring_soon").length / credentials.length) * 100}%`,
                            }}
                            className="bg-amber-500 transition-all"
                            title="Expiring Soon"
                          />
                          <div
                            style={{
                              width: `${(credentials.filter((c) => c.status === "expired").length / credentials.length) * 100}%`,
                            }}
                            className="bg-rose-500 transition-all"
                            title="Expired"
                          />
                          <div
                            style={{
                              width: `${(credentials.filter((c) => c.compromised).length / credentials.length) * 100}%`,
                            }}
                            className="bg-red-600 transition-all"
                            title="Breached"
                          />
                        </>
                      ) : (
                        <div className="w-full bg-gray-200 dark:bg-vault-border" />
                      )}
                    </div>
                  </div>
                </div>

                {/* Quick Shortcuts */}
                <div className="p-6 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm flex flex-col justify-between">
                  <div>
                    <h2 className="text-base font-bold mb-3">Management Shortcuts</h2>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
                      Fast access to department governance tasks.
                    </p>
                    <div className="space-y-2">
                      <button
                        onClick={handleOpenAdd}
                        disabled={!departmentName}
                        className="w-full py-2.5 px-3 rounded-xl bg-primary-50 dark:bg-primary-950/30 text-primary-600 dark:text-primary-400 font-medium text-xs text-left flex items-center justify-between hover:bg-primary-100 dark:hover:bg-primary-900/40 transition-colors disabled:opacity-50"
                      >
                        <span className="flex items-center gap-2">
                          <span>➕</span> Add New Credential
                        </span>
                        <span>→</span>
                      </button>

                      <button
                        onClick={() => setTab("requests")}
                        className="w-full py-2.5 px-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 font-medium text-xs text-left flex items-center justify-between hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          <span>🛡️</span> Review Requests ({pendingRequestsCount})
                        </span>
                        <span>→</span>
                      </button>

                      <button
                        onClick={() => setTab("sharing")}
                        className="w-full py-2.5 px-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 text-indigo-600 dark:text-indigo-400 font-medium text-xs text-left flex items-center justify-between hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          <span>🔗</span> Manage Password Sharing
                        </span>
                        <span>→</span>
                      </button>

                      <button
                        onClick={() => setTab("security")}
                        className="w-full py-2.5 px-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 font-medium text-xs text-left flex items-center justify-between hover:bg-rose-100 dark:hover:bg-rose-900/40 transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          <span>🔒</span> Security & Expiry Alerts
                        </span>
                        <span>→</span>
                      </button>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-gray-100 dark:border-vault-border/50 text-xs text-gray-400">
                    Scope: <span className="font-semibold text-gray-700 dark:text-gray-300">{departmentName || "No Department"}</span>
                  </div>
                </div>
              </div>

              {/* Recent Activity Timeline */}
              <div className="p-6 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-base font-bold">Recent Department Activity</h2>
                  <button
                    onClick={() => setTab("security")}
                    className="text-xs text-primary-500 hover:text-primary-600 font-medium"
                  >
                    View All Audit Logs →
                  </button>
                </div>

                {stats?.recentActivity?.length > 0 ? (
                  <div className="divide-y divide-gray-100 dark:divide-vault-border/40">
                    {stats.recentActivity.slice(0, 5).map((log) => (
                      <div key={log._id} className="py-3 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <span className="w-8 h-8 rounded-full bg-gray-100 dark:bg-vault-border flex items-center justify-center text-xs">
                            {log.icon === "key" ? "🔑" : log.icon === "eye" ? "👁️" : log.icon === "shield" ? "🛡️" : log.icon === "alert" ? "⚠️" : "📝"}
                          </span>
                          <div>
                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                              {log.description}
                            </p>
                            <p className="text-xs text-gray-400">
                              {new Date(log.timestamp).toLocaleString()}
                            </p>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-gray-100 dark:bg-vault-border text-gray-600 dark:text-gray-400">
                          {log.action}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 py-4 text-center">No recent department activity recorded.</p>
                )}
              </div>
            </div>
          )}

          {/* ─────────────────────────────────────────────────────────────
              MODULE 2: DEPARTMENT CREDENTIAL VAULT TAB
          ───────────────────────────────────────────────────────────── */}
          {currentTab === "vault" && (
            <div className="space-y-4">
              {/* Vault Controls Bar */}
              <div className="p-4 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm space-y-3 min-w-0">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
                  <div className="relative flex-1 min-w-0">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-sm">🔍</span>
                    <input
                      type="text"
                      value={credSearch}
                      onChange={(e) => setCredSearch(e.target.value)}
                      placeholder="Search by credential name, username, or website..."
                      className="w-full pl-10 pr-4 py-2 rounded-xl text-xs bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent transition-all"
                    />
                  </div>

                  <button
                    onClick={handleOpenAdd}
                    disabled={!departmentName}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-primary-600 to-primary-500 text-white text-xs font-semibold shadow-md shadow-primary-500/20 hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                  >
                    <span>+</span>
                    <span>Add Credential</span>
                  </button>
                </div>

                {/* Filters */}
                <div className="flex flex-wrap gap-2 text-xs min-w-0">
                  <select
                    value={credStatusFilter}
                    onChange={(e) => setCredStatusFilter(e.target.value)}
                    className="max-w-full px-3 py-1.5 rounded-lg bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 focus:outline-none"
                  >
                    <option value="all">Status: All</option>
                    <option value="active">Active</option>
                    <option value="expiring_soon">Expiring Soon (≤30d)</option>
                    <option value="expired">Expired</option>
                  </select>

                  <select
                    value={credCategoryFilter}
                    onChange={(e) => setCredCategoryFilter(e.target.value)}
                    className="max-w-full px-3 py-1.5 rounded-lg bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 focus:outline-none"
                  >
                    <option value="all">Category: All</option>
                    <option value="project_management">Project Management</option>
                    <option value="development_tools">Development Tools</option>
                    <option value="testing_staging">Testing / Staging</option>
                    <option value="team_email">Team Email</option>
                    <option value="team_saas">Team SaaS</option>
                    <option value="team_api_keys">Team API Keys</option>
                    <option value="internal_team_apps">Internal Apps</option>
                  </select>

                  <select
                    value={credAccessFilter}
                    onChange={(e) => setCredAccessFilter(e.target.value)}
                    className="max-w-full px-3 py-1.5 rounded-lg bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 focus:outline-none"
                  >
                    <option value="all">Access: All Levels</option>
                    <option value="department">Department</option>
                    <option value="manager_only">Manager Only</option>
                    <option value="team_members">Team Members</option>
                    <option value="selected_employees">Selected Employees</option>
                  </select>

                  {(credSearch || credStatusFilter !== "all" || credCategoryFilter !== "all" || credAccessFilter !== "all") && (
                    <button
                      onClick={() => {
                        setCredSearch("");
                        setCredStatusFilter("all");
                        setCredCategoryFilter("all");
                        setCredAccessFilter("all");
                      }}
                      className="px-3 py-1.5 rounded-lg text-rose-500 hover:text-rose-600 transition-colors whitespace-nowrap"
                    >
                      Clear Filters
                    </button>
                  )}
                </div>
              </div>

              {/* Credentials Table / Responsive Cards */}
              <div className="rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm overflow-hidden min-w-0">
                {filteredCredentials.length > 0 ? (
                  <>
                    {/* Desktop Responsive Table (visible on lg: 1024px and up) */}
                    <div className="hidden lg:block w-full min-w-0">
                      <table className="w-full table-fixed text-left text-xs">
                        <thead className="bg-gray-50/75 dark:bg-vault-border/30 text-gray-500 dark:text-gray-400 font-semibold uppercase tracking-wider border-b border-gray-200 dark:border-vault-border">
                          <tr>
                            <th className="py-3 px-4 w-[28%] min-w-0">Credential</th>
                            <th className="py-3 px-4 w-[18%] min-w-0">Username</th>
                            <th className="py-3 px-4 w-[14%]">Access Level</th>
                            <th className="py-3 px-4 w-[14%]">Expiry Status</th>
                            <th className="py-3 px-4 w-[15%] min-w-0">Password</th>
                            <th className="py-3 px-4 w-[11%] text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 dark:divide-vault-border/30">
                          {filteredCredentials.map((cred) => {
                            const isRevealed = !!revealedPasswords[cred._id];
                            const remainingSeconds = revealCountdowns[cred._id];

                            return (
                              <tr key={cred._id} className="hover:bg-gray-50/50 dark:hover:bg-vault-border/20 transition-colors">
                                {/* Credential Name & Category */}
                                <td className="py-3 px-4 min-w-0">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span className="text-xl shrink-0">{CATEGORY_ICONS[cred.category] || "🔑"}</span>
                                    <div className="min-w-0 flex-1">
                                      <p className="font-semibold text-gray-900 dark:text-gray-100 break-words [overflow-wrap:anywhere]">
                                        {cred.credentialName || cred.siteName}
                                      </p>
                                      <p className="text-[11px] text-gray-400 break-all [overflow-wrap:anywhere]">
                                        {cred.websiteUrl ? (
                                          <a href={cred.websiteUrl} target="_blank" rel="noreferrer" className="hover:underline">
                                            {cred.websiteUrl.replace(/^https?:\/\//, "")}
                                          </a>
                                        ) : (
                                          cred.category
                                        )}
                                      </p>
                                    </div>
                                  </div>
                                </td>

                                {/* Username */}
                                <td className="py-3 px-4 font-mono text-gray-700 dark:text-gray-300 min-w-0 break-all [overflow-wrap:anywhere]">
                                  {cred.username}
                                </td>

                                {/* Access Level */}
                                <td className="py-3 px-4">
                                  <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-medium bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 whitespace-normal">
                                    {ACCESS_LEVEL_LABELS[cred.accessLevel] || cred.accessLevel}
                                  </span>
                                </td>

                                {/* Expiry Status */}
                                <td className="py-3 px-4">
                                  {cred.status === "expired" ? (
                                    <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 whitespace-normal">
                                      Expired ({cred.remainingDays}d)
                                    </span>
                                  ) : cred.status === "expiring_soon" ? (
                                    <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 whitespace-normal">
                                      Expiring in {cred.remainingDays}d
                                    </span>
                                  ) : (
                                    <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 whitespace-normal">
                                      Active {cred.remainingDays ? `(${cred.remainingDays}d)` : ""}
                                    </span>
                                  )}
                                </td>

                                {/* Password Reveal Section */}
                                <td className="py-3 px-4 min-w-0">
                                  {isRevealed ? (
                                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                      <span className="font-mono px-2 py-0.5 rounded bg-gray-100 dark:bg-vault-border text-emerald-600 dark:text-emerald-400 font-bold select-all text-[11px] break-all [overflow-wrap:anywhere]">
                                        {revealedPasswords[cred._id]}
                                      </span>
                                      <div className="inline-flex items-center gap-1 shrink-0">
                                        <button
                                          onClick={() => handleCopy(revealedPasswords[cred._id], cred._id)}
                                          className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                                          title="Copy password"
                                        >
                                          {copiedKey === cred._id ? "✓" : "📋"}
                                        </button>
                                        <span className="text-[10px] text-amber-500 font-mono">
                                          ({remainingSeconds}s)
                                        </span>
                                        <button
                                          onClick={() => handleRevealClick(cred._id)}
                                          className="text-[10px] text-gray-400 hover:underline"
                                        >
                                          Hide
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <button
                                      onClick={() => handleRevealClick(cred._id)}
                                      className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-gray-100 dark:bg-vault-border text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-vault-border/80 transition-colors whitespace-nowrap"
                                    >
                                      👁️ Reveal (OTP)
                                    </button>
                                  )}
                                </td>

                                {/* Actions */}
                                <td className="py-3 px-4 text-right shrink-0">
                                  <div className="inline-flex items-center gap-1.5 justify-end">
                                    <button
                                      onClick={() => handleOpenShare(cred)}
                                      className="p-1.5 rounded-lg text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors"
                                      title="Share with employee"
                                    >
                                      🔗
                                    </button>

                                    <button
                                      onClick={() => handleOpenEdit(cred)}
                                      className="p-1.5 rounded-lg text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                                      title="Edit credential"
                                    >
                                      ✏️
                                    </button>

                                    <button
                                      onClick={() => handleOpenDelete(cred)}
                                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                                      title="Delete credential"
                                    >
                                      🗑️
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile & Tablet Card Layout (visible on screens < 1024px) */}
                    <div className="block lg:hidden divide-y divide-gray-100 dark:divide-vault-border/30 w-full min-w-0">
                      {filteredCredentials.map((cred) => {
                        const isRevealed = !!revealedPasswords[cred._id];
                        const remainingSeconds = revealCountdowns[cred._id];

                        return (
                          <div key={cred._id} className="p-4 space-y-3 min-w-0 hover:bg-gray-50/50 dark:hover:bg-vault-border/10 transition-colors">
                            {/* Card Header: Icon, Name, URL, and Expiry Badge */}
                            <div className="flex items-start justify-between gap-3 min-w-0">
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                <span className="text-2xl shrink-0 mt-0.5">{CATEGORY_ICONS[cred.category] || "🔑"}</span>
                                <div className="min-w-0 flex-1">
                                  <h4 className="font-semibold text-sm text-gray-900 dark:text-gray-100 break-words [overflow-wrap:anywhere]">
                                    {cred.credentialName || cred.siteName}
                                  </h4>
                                  <p className="text-xs text-gray-400 break-all [overflow-wrap:anywhere] mt-0.5">
                                    {cred.websiteUrl ? (
                                      <a href={cred.websiteUrl} target="_blank" rel="noreferrer" className="text-primary-600 dark:text-primary-400 hover:underline">
                                        {cred.websiteUrl.replace(/^https?:\/\//, "")}
                                      </a>
                                    ) : (
                                      cred.category
                                    )}
                                  </p>
                                </div>
                              </div>

                              {/* Expiry Badge */}
                              <div className="shrink-0">
                                {cred.status === "expired" ? (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 whitespace-nowrap">
                                    Expired ({cred.remainingDays}d)
                                  </span>
                                ) : cred.status === "expiring_soon" ? (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 whitespace-nowrap">
                                    Expiring in {cred.remainingDays}d
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 whitespace-nowrap">
                                    Active {cred.remainingDays ? `(${cred.remainingDays}d)` : ""}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Details: Username and Access Level */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs py-2 px-3 rounded-xl bg-gray-50/75 dark:bg-vault-border/20 border border-gray-100 dark:border-vault-border/30">
                              <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0">
                                <span className="text-gray-500 dark:text-gray-400 shrink-0">Username:</span>
                                <span className="font-mono text-gray-800 dark:text-gray-200 break-all [overflow-wrap:anywhere]">{cred.username}</span>
                              </div>
                              <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0">
                                <span className="text-gray-500 dark:text-gray-400 shrink-0">Access:</span>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                                  {ACCESS_LEVEL_LABELS[cred.accessLevel] || cred.accessLevel}
                                </span>
                              </div>
                            </div>

                            {/* Password Section */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 text-xs">
                              <span className="text-gray-500 dark:text-gray-400 shrink-0">Password:</span>
                              {isRevealed ? (
                                <div className="flex flex-wrap items-center gap-2 min-w-0">
                                  <span className="font-mono px-2 py-1 rounded bg-gray-100 dark:bg-vault-border text-emerald-600 dark:text-emerald-400 font-bold select-all break-all [overflow-wrap:anywhere]">
                                    {revealedPasswords[cred._id]}
                                  </span>
                                  <button
                                    onClick={() => handleCopy(revealedPasswords[cred._id], cred._id)}
                                    className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                                    title="Copy password"
                                  >
                                    {copiedKey === cred._id ? "✓" : "📋"}
                                  </button>
                                  <span className="text-[10px] text-amber-500 font-mono">
                                    ({remainingSeconds}s)
                                  </span>
                                  <button
                                    onClick={() => handleRevealClick(cred._id)}
                                    className="text-[10px] text-gray-400 hover:underline"
                                  >
                                    Hide
                                  </button>
                                </div>
                              ) : (
                                <button
                                  onClick={() => handleRevealClick(cred._id)}
                                  className="self-start sm:self-auto px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-100 dark:bg-vault-border text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-vault-border/80 transition-colors"
                                >
                                  👁️ Reveal (OTP)
                                </button>
                              )}
                            </div>

                            {/* Action Buttons */}
                            <div className="flex items-center gap-2 pt-2 border-t border-gray-100 dark:border-vault-border/30">
                              <button
                                onClick={() => handleOpenShare(cred)}
                                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-950/60 transition-colors"
                                title="Share with employee"
                              >
                                <span>🔗</span>
                                <span>Share</span>
                              </button>

                              <button
                                onClick={() => handleOpenEdit(cred)}
                                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-950/60 transition-colors"
                                title="Edit credential"
                              >
                                <span>✏️</span>
                                <span>Edit</span>
                              </button>

                              <button
                                onClick={() => handleOpenDelete(cred)}
                                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/60 transition-colors"
                                title="Delete credential"
                              >
                                <span>🗑️</span>
                                <span>Delete</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div className="py-12 text-center text-gray-400">
                    <p className="text-3xl mb-2">🔑</p>
                    <p className="font-semibold text-sm">No Credentials Found</p>
                    <p className="text-xs mt-1">
                      {credSearch || credStatusFilter !== "all" || credCategoryFilter !== "all"
                        ? "No credentials match your filters."
                        : "No credentials have been created in your department yet."}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ─────────────────────────────────────────────────────────────
              MODULE 3: EMPLOYEE MANAGEMENT TAB
          ───────────────────────────────────────────────────────────── */}
          {currentTab === "employees" && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-sm">🔍</span>
                  <input
                    type="text"
                    value={empSearch}
                    onChange={(e) => setEmpSearch(e.target.value)}
                    placeholder="Search employees by name, email, or username..."
                    className="w-full pl-10 pr-4 py-2 rounded-xl text-xs bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent transition-all"
                  />
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <select
                    value={empStatusFilter}
                    onChange={(e) => setEmpStatusFilter(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 focus:outline-none"
                  >
                    <option value="all">Status: All</option>
                    <option value="active">Active</option>
                    <option value="pending_approval">Pending Approval</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
              </div>

              {/* Employees Table */}
              <div className="rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm overflow-hidden">
                {filteredEmployees.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-gray-50/75 dark:bg-vault-border/30 text-gray-500 dark:text-gray-400 font-semibold uppercase tracking-wider border-b border-gray-200 dark:border-vault-border">
                        <tr>
                          <th className="py-3 px-4">Employee</th>
                          <th className="py-3 px-4">Account Status</th>
                          <th className="py-3 px-4">Role</th>
                          <th className="py-3 px-4">Active Shared Access</th>
                          <th className="py-3 px-4">Joined</th>
                          <th className="py-3 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-vault-border/30">
                        {filteredEmployees.map((emp) => (
                          <tr key={emp._id} className="hover:bg-gray-50/50 dark:hover:bg-vault-border/20 transition-colors">
                            {/* Employee Info */}
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-full bg-primary-500/10 text-primary-600 dark:text-primary-400 font-bold flex items-center justify-center text-xs">
                                  {emp.name?.charAt(0)?.toUpperCase() || "U"}
                                </div>
                                <div>
                                  <p className="font-semibold text-gray-900 dark:text-gray-100">{emp.name}</p>
                                  <p className="text-[11px] text-gray-400">{emp.email}</p>
                                </div>
                              </div>
                            </td>

                            {/* Status */}
                            <td className="py-3 px-4">
                              <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${STATUS_BADGES[emp.status] || STATUS_BADGES.active}`}>
                                {emp.status?.replace("_", " ") || "active"}
                              </span>
                            </td>

                            {/* Role (Read only) */}
                            <td className="py-3 px-4">
                              <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-gray-100 dark:bg-vault-border text-gray-700 dark:text-gray-300">
                                {emp.role}
                              </span>
                            </td>

                            {/* Active Shares Count */}
                            <td className="py-3 px-4">
                              <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                                {emp.activeSharesCount || 0}
                              </span>{" "}
                              <span className="text-gray-400 text-[11px]">credentials</span>
                            </td>

                            {/* Joined */}
                            <td className="py-3 px-4 text-gray-400">
                              {emp.createdAt ? new Date(emp.createdAt).toLocaleDateString() : "—"}
                            </td>

                            {/* Actions */}
                            <td className="py-3 px-4 text-right">
                              <button
                                onClick={() => {
                                  // Open sharing modal with first credential if available
                                  if (credentials.length > 0) {
                                    handleOpenShare(credentials[0]);
                                  } else {
                                    showToast("Please add credentials before sharing.", "error");
                                  }
                                }}
                                className="px-3 py-1 rounded-lg text-xs font-medium bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors"
                              >
                                Share Credential
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="py-12 text-center text-gray-400">
                    <p className="text-3xl mb-2">👥</p>
                    <p className="font-semibold text-sm">No Employees Found</p>
                    <p className="text-xs mt-1">
                      {empSearch || empStatusFilter !== "all"
                        ? "No employees match your search criteria."
                        : `No employees currently assigned to the ${departmentName || "your"} department.`}
                    </p>
                  </div>
                )}

                {/* Manager RBAC Notice */}
                <div className="p-3 bg-gray-50/75 dark:bg-vault-border/20 border-t border-gray-100 dark:border-vault-border/30 text-center text-[11px] text-gray-400">
                  🔒 Note: Managers have department employee read and sharing delegation permissions. Role modifications and user suspensions require an Administrator.
                </div>
              </div>
            </div>
          )}

          {/* ─────────────────────────────────────────────────────────────
              MODULE 4: ACCESS REQUEST CENTER TAB
          ───────────────────────────────────────────────────────────── */}
          {currentTab === "requests" && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold">Department Access Requests</h2>
                  <span className="text-xs text-gray-400">({filteredRequests.length} total)</span>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <select
                    value={reqStatusFilter}
                    onChange={(e) => setReqStatusFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-lg bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 focus:outline-none"
                  >
                    <option value="all">Status: All</option>
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </div>
              </div>

              {/* Requests Table */}
              <div className="rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm overflow-hidden">
                {filteredRequests.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-gray-50/75 dark:bg-vault-border/30 text-gray-500 dark:text-gray-400 font-semibold uppercase tracking-wider border-b border-gray-200 dark:border-vault-border">
                        <tr>
                          <th className="py-3 px-4">Requester</th>
                          <th className="py-3 px-4">Requested Resource</th>
                          <th className="py-3 px-4">Category</th>
                          <th className="py-3 px-4">Reason</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4">Submitted</th>
                          <th className="py-3 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-vault-border/30">
                        {filteredRequests.map((req) => (
                          <tr key={req._id} className="hover:bg-gray-50/50 dark:hover:bg-vault-border/20 transition-colors">
                            {/* Requester */}
                            <td className="py-3 px-4">
                              <p className="font-semibold text-gray-900 dark:text-gray-100">{req.requesterId?.name || "Unknown"}</p>
                              <p className="text-[11px] text-gray-400">{req.requesterId?.email}</p>
                            </td>

                            {/* Resource */}
                            <td className="py-3 px-4 font-mono font-medium text-gray-800 dark:text-gray-200">
                              {req.resourceName}
                            </td>

                            {/* Category */}
                            <td className="py-3 px-4 text-gray-600 dark:text-gray-300">
                              {req.category?.replace("_", " ")}
                            </td>

                            {/* Reason */}
                            <td className="py-3 px-4 max-w-xs truncate text-gray-500 dark:text-gray-400" title={req.reason}>
                              {req.reason}
                            </td>

                            {/* Status */}
                            <td className="py-3 px-4">
                              <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${REQUEST_STATUS_BADGES[req.status] || REQUEST_STATUS_BADGES.pending}`}>
                                {req.status}
                              </span>
                            </td>

                            {/* Submitted */}
                            <td className="py-3 px-4 text-gray-400">
                              {new Date(req.createdAt).toLocaleDateString()}
                            </td>

                            {/* Action */}
                            <td className="py-3 px-4 text-right">
                              {req.status === "pending" ? (
                                <button
                                  onClick={() => handleOpenReview(req)}
                                  className="px-3 py-1 rounded-lg text-xs font-semibold bg-primary-600 text-white hover:bg-primary-700 transition-colors shadow-sm"
                                >
                                  Review
                                </button>
                              ) : (
                                <span className="text-gray-400 text-[11px]">Reviewed</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="py-12 text-center text-gray-400">
                    <p className="text-3xl mb-2">🛡️</p>
                    <p className="font-semibold text-sm">No Access Requests</p>
                    <p className="text-xs mt-1">
                      {reqStatusFilter !== "all"
                        ? `No ${reqStatusFilter} access requests found.`
                        : "No access requests currently submitted by department employees."}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ─────────────────────────────────────────────────────────────
              MODULE 5: PASSWORD SHARING TAB
          ───────────────────────────────────────────────────────────── */}
          {currentTab === "sharing" && (
            <div className="space-y-4">
              {/* Sharing Overview KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                  <p className="text-xs text-gray-500 font-medium">Active Department Shares</p>
                  <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                    {activeSharesCount}
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                  <p className="text-xs text-gray-500 font-medium">Revoked Shares</p>
                  <p className="text-2xl font-bold text-gray-600 dark:text-gray-400 mt-1">
                    {revokedSharesCount}
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                  <p className="text-xs text-gray-500 font-medium">Total Sharing Records</p>
                  <p className="text-2xl font-bold text-primary-600 dark:text-primary-400 mt-1">
                    {totalSharesCount}
                  </p>
                </div>
              </div>

              {/* Controls */}
              <div className="p-4 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-sm">🔍</span>
                  <input
                    type="text"
                    value={shareSearch}
                    onChange={(e) => setShareSearch(e.target.value)}
                    placeholder="Search by credential, employee name, or email..."
                    className="w-full pl-10 pr-4 py-2 rounded-xl text-xs bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent transition-all"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {/* Scope Filter */}
                  <select
                    value={shareScopeFilter}
                    onChange={(e) => setShareScopeFilter(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 focus:outline-none"
                  >
                    <option value="all">Scope: All</option>
                    <option value="direct">Direct Employee</option>
                    <option value="department">Department-wide</option>
                  </select>

                  {/* Status Filter */}
                  <select
                    value={shareStatusFilter}
                    onChange={(e) => setShareStatusFilter(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 focus:outline-none"
                  >
                    <option value="all">Status: All</option>
                    <option value="active">Active</option>
                    <option value="revoked">Revoked</option>
                    <option value="expired">Expired</option>
                  </select>
                </div>
              </div>

              {/* Shares Table (Desktop/Tablet) */}
              <div className="rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm overflow-hidden">
                {filteredShares.length > 0 ? (
                  <>
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-gray-50/75 dark:bg-vault-border/30 text-gray-500 dark:text-gray-400 font-semibold uppercase tracking-wider border-b border-gray-200 dark:border-vault-border">
                          <tr>
                            <th className="py-3 px-4">Credential</th>
                            <th className="py-3 px-4">Employee</th>
                            <th className="py-3 px-4">Sharing Scope</th>
                            <th className="py-3 px-4">Permission</th>
                            <th className="py-3 px-4">Shared By</th>
                            <th className="py-3 px-4">Shared Date</th>
                            <th className="py-3 px-4">Expiry Date</th>
                            <th className="py-3 px-4">Status</th>
                            <th className="py-3 px-4 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 dark:divide-vault-border/30">
                          {filteredShares.map((share) => (
                            <tr key={share._id} className="hover:bg-gray-50/50 dark:hover:bg-vault-border/20 transition-colors">
                              {/* Credential Name */}
                              <td className="py-3 px-4 font-semibold text-gray-900 dark:text-gray-100">
                                <div className="flex items-center gap-2">
                                  <span className="text-base">{CATEGORY_ICONS[share.credentialId?.category] || "🔑"}</span>
                                  <div>
                                    <p className="font-semibold">{share.credentialId?.credentialName || share.credentialId?.siteName || "Unknown Credential"}</p>
                                    {share.credentialId?.siteName && share.credentialId?.credentialName && (
                                      <p className="text-[10px] text-gray-400 font-normal">{share.credentialId.siteName}</p>
                                    )}
                                  </div>
                                </div>
                              </td>

                              {/* Recipient Employee */}
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2">
                                  <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                                    share.isDepartmentWide
                                      ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20"
                                      : "bg-primary-500/10 text-primary-600 dark:text-primary-400 border border-primary-500/20"
                                  }`}>
                                    {share.isDepartmentWide ? "🏢" : (share.sharedWithUserId?.name?.charAt(0)?.toUpperCase() || "U")}
                                  </div>
                                  <div>
                                    <p className="font-semibold text-gray-800 dark:text-gray-200">{share.sharedWithUserId?.name || "Unknown"}</p>
                                    <p className="text-[11px] text-gray-400">{share.sharedWithUserId?.email}</p>
                                  </div>
                                </div>
                              </td>

                              {/* Sharing Scope */}
                              <td className="py-3 px-4 whitespace-nowrap">
                                {share.isDepartmentWide || share.sharingScope === "Department-wide" ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                                    <span>🏢</span> Department-wide
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                                    <span>👤</span> Direct Employee
                                  </span>
                                )}
                              </td>

                              {/* Permission */}
                              <td className="py-3 px-4 whitespace-nowrap">
                                {share.permission === "request_reveal" ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                                    <span>🛡️</span> Can Reveal with OTP
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                                    <span>👁️</span> View Details Only
                                  </span>
                                )}
                              </td>

                              {/* Shared By */}
                              <td className="py-3 px-4 text-gray-600 dark:text-gray-300 whitespace-nowrap">
                                <p className="font-medium text-gray-800 dark:text-gray-200">{share.sharedByUserId?.name || "System"}</p>
                                <p className="text-[10px] text-gray-400 capitalize">{share.sharedByRole || share.sharedByUserId?.role || "Manager"}</p>
                              </td>

                              {/* Shared Date */}
                              <td className="py-3 px-4 text-gray-500 dark:text-gray-400 whitespace-nowrap">
                                {share.createdAt ? new Date(share.createdAt).toLocaleDateString() : "—"}
                              </td>

                              {/* Expiry Date */}
                              <td className="py-3 px-4 text-gray-500 dark:text-gray-400 whitespace-nowrap">
                                {share.credentialId?.passwordExpiresAt ? (
                                  <span className={new Date(share.credentialId.passwordExpiresAt) < new Date() ? "text-rose-500 font-semibold" : ""}>
                                    {new Date(share.credentialId.passwordExpiresAt).toLocaleDateString()}
                                  </span>
                                ) : (
                                  <span className="text-gray-400">No Expiry</span>
                                )}
                              </td>

                              {/* Status */}
                              <td className="py-3 px-4 whitespace-nowrap">
                                {share.status === "active" ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> Active
                                  </span>
                                ) : share.status === "revoked" ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-gray-500/10 text-gray-500 dark:text-gray-400 border border-gray-500/20">
                                    <span className="w-1.5 h-1.5 rounded-full bg-gray-400"></span> Revoked
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span> Expired
                                  </span>
                                )}
                              </td>

                              {/* Actions */}
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                {share.isDepartmentWide ? (
                                  <span className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                                    Dept Access
                                  </span>
                                ) : share.status === "active" ? (
                                  <button
                                    onClick={() => handleOpenRevoke(share)}
                                    className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition-colors border border-rose-500/20 focus:outline-none focus:ring-2 focus:ring-rose-500"
                                    title="Revoke access for this employee"
                                  >
                                    Revoke
                                  </button>
                                ) : share.status === "revoked" ? (
                                  <span className="text-[11px] text-gray-400">Revoked</span>
                                ) : (
                                  <span className="text-[11px] text-amber-500 font-medium">Expired</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Card View (< md) */}
                    <div className="block md:hidden divide-y divide-gray-100 dark:divide-vault-border/30">
                      {filteredShares.map((share) => (
                        <div key={share._id} className="p-4 space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-lg">{CATEGORY_ICONS[share.credentialId?.category] || "🔑"}</span>
                              <div>
                                <h4 className="font-semibold text-sm text-gray-900 dark:text-gray-100">
                                  {share.credentialId?.credentialName || share.credentialId?.siteName || "Unknown Credential"}
                                </h4>
                                <p className="text-[11px] text-gray-400">{share.credentialId?.siteName}</p>
                              </div>
                            </div>
                            <div>
                              {share.status === "active" ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                                  Active
                                </span>
                              ) : share.status === "revoked" ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-gray-500/10 text-gray-500 dark:text-gray-400 border border-gray-500/20">
                                  Revoked
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                                  Expired
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-gray-100 dark:border-vault-border/30">
                            <div>
                              <span className="text-gray-400 text-[10px] block">Shared With</span>
                              <p className="font-medium text-gray-800 dark:text-gray-200">{share.sharedWithUserId?.name || "Unknown"}</p>
                              <p className="text-[10px] text-gray-400 truncate">{share.sharedWithUserId?.email}</p>
                            </div>
                            <div>
                              <span className="text-gray-400 text-[10px] block">Scope</span>
                              {share.isDepartmentWide || share.sharingScope === "Department-wide" ? (
                                <span className="text-purple-600 dark:text-purple-400 font-semibold text-[11px]">🏢 Department-wide</span>
                              ) : (
                                <span className="text-indigo-600 dark:text-indigo-400 font-semibold text-[11px]">👤 Direct Employee</span>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                            <div>
                              <span className="text-gray-400 text-[10px] block">Permission</span>
                              <p className="font-medium text-gray-700 dark:text-gray-300">
                                {share.permission === "request_reveal" ? "Can Reveal (OTP)" : "View Details Only"}
                              </p>
                            </div>
                            <div>
                              <span className="text-gray-400 text-[10px] block">Shared By</span>
                              <p className="font-medium text-gray-700 dark:text-gray-300">
                                {share.sharedByUserId?.name || "System"} ({share.sharedByRole || "manager"})
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-2 border-t border-gray-100 dark:border-vault-border/30 text-xs">
                            <span className="text-[11px] text-gray-400">
                              Shared: {share.createdAt ? new Date(share.createdAt).toLocaleDateString() : "—"}
                            </span>
                            <div>
                              {share.isDepartmentWide ? (
                                <span className="px-2.5 py-1 rounded-lg text-[10px] font-semibold bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                                  Dept Access
                                </span>
                              ) : share.status === "active" ? (
                                <button
                                  onClick={() => handleOpenRevoke(share)}
                                  className="px-3 py-1 rounded-lg text-xs font-semibold bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition-colors border border-rose-500/20"
                                >
                                  Revoke
                                </button>
                              ) : (
                                <span className="text-[11px] text-gray-400 capitalize">{share.status}</span>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="py-12 text-center text-gray-400">
                    <p className="text-3xl mb-2">🔗</p>
                    <p className="font-semibold text-sm">No Sharing Records Found</p>
                    <p className="text-xs mt-1">
                      {shareSearch || shareStatusFilter !== "all" || shareScopeFilter !== "all"
                        ? "No shares match your search criteria."
                        : "No credential sharing records exist for your department yet."}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ─────────────────────────────────────────────────────────────
              MODULE 6: SECURITY MONITORING TAB
          ───────────────────────────────────────────────────────────── */}
          {currentTab === "security" && (
            <div className="space-y-6">
              {/* Expiry Alerts Section */}
              <div className="p-6 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className="text-base font-bold flex items-center gap-2">
                      <span>⏰</span> Password Expiry Alerts
                    </h2>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      Scheduled notifications at 30, 14, 7, and 1 day before expiry, plus expired status.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-500/10 text-rose-500 border border-rose-500/20">
                    {expiryAlerts.length} Active Alerts
                  </span>
                </div>

                {expiryAlerts.length > 0 ? (
                  <div className="space-y-2.5">
                    {expiryAlerts.map((alert) => (
                      <div
                        key={alert._id}
                        className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          alert.isExpired
                            ? "bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300"
                            : "bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300"
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-xl">{alert.isExpired ? "🚨" : "⚠️"}</span>
                          <div>
                            <p className="font-semibold text-sm">
                              {alert.credentialName} —{" "}
                              <span className="font-normal">
                                {alert.isExpired
                                  ? "Password Expired!"
                                  : `Expires in ${alert.remainingDays} days`}
                              </span>
                            </p>
                            <p className="text-xs opacity-75">
                              Scheduled reminder interval: {alert.intervalDays}d before expiry (Expiry date:{" "}
                              {alert.expiryDate ? new Date(alert.expiryDate).toLocaleDateString() : "—"})
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleDismissAlert(alert._id)}
                            className="px-3 py-1 rounded-lg text-xs font-medium bg-white/60 dark:bg-vault-card/60 hover:bg-white dark:hover:bg-vault-card border border-current transition-colors"
                          >
                            Dismiss Alert
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-6 text-center text-gray-400 text-xs">
                    ✓ All department credentials have healthy expiry status. No pending alerts.
                  </div>
                )}
              </div>

              {/* Department Audit Log */}
              <div className="p-6 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                  <div>
                    <h2 className="text-base font-bold flex items-center gap-2">
                      <span>📜</span> Department Security Audit Trail
                    </h2>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      Audit logs scoped to members and credentials within {departmentName || "your department"}.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <select
                      value={auditActionFilter}
                      onChange={(e) => setAuditActionFilter(e.target.value)}
                      className="px-3 py-1.5 rounded-lg bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 focus:outline-none"
                    >
                      <option value="all">All Actions</option>
                      <option value="reveal">Password Reveals</option>
                      <option value="sharing">Credential Sharing / Revoke</option>
                      <option value="requests">Access Requests</option>
                      <option value="unauthorized">Unauthorized Attempts</option>
                    </select>
                  </div>
                </div>

                {filteredAuditLogs.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-gray-50/75 dark:bg-vault-border/30 text-gray-500 dark:text-gray-400 font-semibold uppercase tracking-wider border-b border-gray-200 dark:border-vault-border">
                        <tr>
                          <th className="py-3 px-4">Action</th>
                          <th className="py-3 px-4">User</th>
                          <th className="py-3 px-4">Details</th>
                          <th className="py-3 px-4">Result</th>
                          <th className="py-3 px-4">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-vault-border/30">
                        {filteredAuditLogs.map((log) => (
                          <tr key={log._id} className="hover:bg-gray-50/50 dark:hover:bg-vault-border/20 transition-colors">
                            <td className="py-3 px-4">
                              <span className="font-mono px-2 py-0.5 rounded text-[11px] bg-gray-100 dark:bg-vault-border text-gray-700 dark:text-gray-300">
                                {log.action}
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              <p className="font-medium text-gray-900 dark:text-gray-100">{log.userId?.name || "Unknown"}</p>
                              <p className="text-[10px] text-gray-400">{log.userId?.email}</p>
                            </td>
                            <td className="py-3 px-4 text-gray-600 dark:text-gray-300 max-w-sm truncate" title={log.details}>
                              {log.details || "—"}
                            </td>
                            <td className="py-3 px-4">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                log.result === "success"
                                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                  : "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                              }`}>
                                {log.result?.toUpperCase()}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-gray-400 whitespace-nowrap">
                              {new Date(log.timestamp).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="py-8 text-center text-gray-400 text-xs">
                    No audit records match the selected filter.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ─────────────────────────────────────────────────────────────
              ACTIVE SESSIONS TAB (DEPARTMENT SCOPED)
          ───────────────────────────────────────────────────────────── */}
          {currentTab === "sessions" && (
            <AdminSessionsSection userRole="manager" userDepartment={departmentName} />
          )}

          {/* ─────────────────────────────────────────────────────────────
              MODALS INTEGRATION
          ───────────────────────────────────────────────────────────── */}

          {/* Add / Edit Credential Modal */}
          <AddCredentialModal
            isOpen={showAddModal}
            department={departmentName}
            onClose={() => {
              setShowAddModal(false);
              setEditingCredential(null);
            }}
            editingCredential={editingCredential}
            onSaved={() => {
              showToast(editingCredential ? "Credential updated successfully." : "Credential created successfully.", "success");
              fetchData(true);
            }}
          />

          {/* Share Credential Modal */}
          <ShareCredentialModal
            isOpen={showShareModal}
            onClose={() => {
              setShowShareModal(false);
              setShareTargetCred(null);
            }}
            credential={shareTargetCred}
            onSuccess={() => {
              showToast("Credential shared successfully.", "success");
              fetchData(true);
            }}
          />

          {/* Identity Verification (Reveal OTP) Modal */}
          <IdentityVerificationModal
            isOpen={showVerifyModal}
            onClose={() => {
              setShowVerifyModal(false);
              setPendingRevealCredId(null);
            }}
            credentialId={pendingRevealCredId}
            actionType="reveal"
            onVerificationSuccess={handleVerificationSuccess}
            onSuccess={handleVerificationSuccess}
          />

          {/* Delete Confirm Modal */}
          <DeleteConfirmModal
            isOpen={showDeleteModal}
            onClose={() => {
              setShowDeleteModal(false);
              setDeleteTargetCred(null);
            }}
            credentialName={deleteTargetCred?.credentialName || deleteTargetCred?.siteName}
            onConfirm={handleConfirmDelete}
            deleting={deleting}
          />

          {/* Revoke Share Confirmation Modal */}
          {showRevokeModal && shareToRevoke && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowRevokeModal(false)} />
              <div className="relative w-full max-w-sm rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-2xl p-6 text-center max-h-[90vh] overflow-y-auto">
                <div className="w-12 h-12 mx-auto mb-4 rounded-full bg-rose-500/10 text-rose-500 flex items-center justify-center text-xl">
                  ⚠️
                </div>
                <h3 className="text-base font-bold text-gray-900 dark:text-gray-100 mb-2">
                  Revoke Credential Access?
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-6">
                  Are you sure you want to revoke access to{" "}
                  <span className="font-semibold text-gray-700 dark:text-gray-200">
                    {shareToRevoke.credentialId?.credentialName || shareToRevoke.credentialId?.siteName}
                  </span>{" "}
                  for employee{" "}
                  <span className="font-semibold text-gray-700 dark:text-gray-200">
                    {shareToRevoke.sharedWithUserId?.name}
                  </span>
                  ? They will immediately lose access.
                </p>

                <div className="flex gap-3">
                  <button
                    onClick={() => setShowRevokeModal(false)}
                    className="flex-1 py-2 rounded-xl border border-gray-200 dark:border-vault-border text-xs font-medium text-gray-500 hover:bg-gray-50 dark:hover:bg-vault-dark"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleConfirmRevoke}
                    disabled={revoking}
                    className="flex-1 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 transition-colors disabled:opacity-50"
                  >
                    {revoking ? "Revoking..." : "Revoke Access"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Access Request Review Modal */}
          {showReviewModal && selectedRequest && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowReviewModal(false)} />
              <div className="relative w-full max-w-md rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-2xl p-6 max-h-[90vh] overflow-y-auto">
                <h3 className="text-base font-bold text-gray-900 dark:text-gray-100 mb-1">
                  Review Access Request
                </h3>
                <p className="text-xs text-gray-400 mb-4">
                  Request from {selectedRequest.requesterId?.name} ({selectedRequest.requesterId?.email})
                </p>

                <div className="p-3 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border space-y-1.5 mb-4 text-xs">
                  <p>
                    <span className="text-gray-400">Resource:</span>{" "}
                    <span className="font-semibold text-gray-800 dark:text-gray-200">{selectedRequest.resourceName}</span>
                  </p>
                  <p>
                    <span className="text-gray-400">Category:</span>{" "}
                    <span className="text-gray-800 dark:text-gray-200">{selectedRequest.category}</span>
                  </p>
                  <p>
                    <span className="text-gray-400">Reason:</span>{" "}
                    <span className="text-gray-800 dark:text-gray-200 italic">{selectedRequest.reason}</span>
                  </p>
                </div>

                <form onSubmit={handleSubmitReview} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-2">
                      Decision
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setReviewAction("approved")}
                        className={`py-2 rounded-xl text-xs font-semibold border transition-all ${
                          reviewAction === "approved"
                            ? "bg-emerald-500 text-white border-emerald-600 shadow-sm"
                            : "bg-gray-50 dark:bg-vault-dark border-gray-200 dark:border-vault-border text-gray-600 dark:text-gray-400"
                        }`}
                      >
                        ✓ Approve Request
                      </button>

                      <button
                        type="button"
                        onClick={() => setReviewAction("rejected")}
                        className={`py-2 rounded-xl text-xs font-semibold border transition-all ${
                          reviewAction === "rejected"
                            ? "bg-rose-500 text-white border-rose-600 shadow-sm"
                            : "bg-gray-50 dark:bg-vault-dark border-gray-200 dark:border-vault-border text-gray-600 dark:text-gray-400"
                        }`}
                      >
                        ✕ Reject Request
                      </button>
                    </div>
                  </div>

                  {reviewAction === "approved" && (
                    <div>
                      <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                        Access Expiry Duration
                      </label>
                      <select
                        value={reviewHours}
                        onChange={(e) => setReviewHours(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl text-xs bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 focus:outline-none"
                      >
                        <option value="8">8 Hours (Standard Shift)</option>
                        <option value="24">24 Hours (1 Day)</option>
                        <option value="48">48 Hours (2 Days)</option>
                        <option value="168">7 Days (1 Week)</option>
                        <option value="720">30 Days (1 Month)</option>
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                      Review Note (Optional)
                    </label>
                    <textarea
                      value={reviewNote}
                      onChange={(e) => setReviewNote(e.target.value)}
                      rows={2}
                      placeholder="Add an optional comment for the requester..."
                      className="w-full px-3 py-2 rounded-xl text-xs bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 focus:outline-none resize-none"
                    />
                  </div>

                  <div className="flex gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowReviewModal(false)}
                      className="flex-1 py-2 rounded-xl border border-gray-200 dark:border-vault-border text-xs font-medium text-gray-500 hover:bg-gray-50 dark:hover:bg-vault-dark"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={reviewing}
                      className="flex-1 py-2 rounded-xl bg-primary-600 text-white text-xs font-semibold hover:bg-primary-700 transition-colors disabled:opacity-50"
                    >
                      {reviewing ? "Saving..." : "Submit Decision"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Toast Notification */}
          {toast.show && (
            <div
              className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl shadow-lg border text-xs font-medium flex items-center gap-2 animate-bounce ${
                toast.type === "error"
                  ? "bg-rose-500 text-white border-rose-600"
                  : "bg-emerald-500 text-white border-emerald-600"
              }`}
            >
              <span>{toast.type === "error" ? "⚠️" : "✓"}</span>
              <span>{toast.message}</span>
            </div>
          )}

        </div>
      </div>
    </SidebarLayout>
  );
}
