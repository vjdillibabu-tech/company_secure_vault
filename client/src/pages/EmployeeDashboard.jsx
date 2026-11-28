import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import SidebarLayout from "../components/SidebarLayout";
import IdentityVerificationModal from "../components/IdentityVerificationModal";
import AddCredentialModal from "../components/AddCredentialModal";
import DeleteConfirmModal from "../components/DeleteConfirmModal";
import { getCategoryIcon, getCategoryColor } from "../config/credentialConfig";

// Status badge styling
const STATUS_BADGES = {
  active: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
  pending_approval: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 animate-pulse",
  suspended: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20",
  rejected: "bg-gray-500/10 text-gray-500 dark:text-gray-400 border-gray-500/20",
};

// Access request status badge styling
const REQUEST_STATUS_BADGES = {
  pending: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 animate-pulse",
  approved: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
  rejected: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
  expired: "bg-gray-500/10 text-gray-500 dark:text-gray-400 border-gray-500/20",
};

// Available categories for access requests
const REQUEST_CATEGORIES = [
  { value: "cloud_aws", label: "Cloud & AWS" },
  { value: "database", label: "Databases" },
  { value: "server_infrastructure", label: "Server Infrastructure" },
  { value: "production", label: "Production Systems" },
  { value: "development", label: "Development Tools" },
  { value: "saas_company_tools", label: "SaaS & Company Tools" },
  { value: "api_keys", label: "API Keys & Integrations" },
  { value: "payment_billing", label: "Payment & Billing" },
  { value: "security_tools", label: "Security Tools" },
  { value: "productivity_tools", label: "Productivity Tools" },
  { value: "other", label: "Other Systems" },
];

export default function EmployeeDashboard() {
  const { user, api, updateUser, refreshUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  // Active tab (overview | vault | requests | generator | alerts | activity | profile)
  const currentTab = searchParams.get("tab") || "overview";
  const setTab = (tabName) => {
    setSearchParams({ tab: tabName });
  };

  // ── Data States ──
  const [stats, setStats] = useState(null);
  const [credentials, setCredentials] = useState([]);
  const [accessRequests, setAccessRequests] = useState([]);
  const [activityLogs, setActivityLogs] = useState([]);

  // ── UI States ──
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState({ show: false, message: "", type: "success" });
  const [copiedKey, setCopiedKey] = useState(null);

  // ── Search & Filter States ──
  const [credSearch, setCredSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [envFilter, setEnvFilter] = useState("all");
  const [requestFilter, setRequestFilter] = useState("all");
  const [activityActionFilter, setActivityActionFilter] = useState("all");

  // ── Password Reveal States ──
  const [showVerificationModal, setShowVerificationModal] = useState(false);
  const [pendingCredentialId, setPendingCredentialId] = useState(null);
  const [revealedPasswords, setRevealedPasswords] = useState({});
  const [revealingId, setRevealingId] = useState(null);
  const [revealCountdowns, setRevealCountdowns] = useState({});
  const autoHideTimers = useRef({});
  const countdownIntervals = useRef({});

  // ── Access Request Modal States ──
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [requestForm, setRequestForm] = useState({
    requestType: "production_credential",
    category: "production",
    resourceName: "",
    reason: "",
  });
  const [submittingRequest, setSubmittingRequest] = useState(false);

  // ── Add / Edit / Delete Credential States ──
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingCredential, setEditingCredential] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [ownershipFilter, setOwnershipFilter] = useState("all");

  // ── Password Generator States ──
  const [genLength, setGenLength] = useState(16);
  const [includeUpper, setIncludeUpper] = useState(true);
  const [includeLower, setIncludeLower] = useState(true);
  const [includeNumbers, setIncludeNumbers] = useState(true);
  const [includeSymbols, setIncludeSymbols] = useState(true);
  const [generatedPassword, setGeneratedPassword] = useState("");

  // ── Profile Management States ──
  const [profileName, setProfileName] = useState(user?.name || "");
  const [profileEmail, setProfileEmail] = useState(user?.email || "");
  const [profilePic, setProfilePic] = useState(user?.profilePicture || null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassToggles, setShowPassToggles] = useState({ current: false, new: false, confirm: false });
  const [savingPassword, setSavingPassword] = useState(false);
  const fileInputRef = useRef(null);

  // Toast notification helper
  const showToast = (message, type = "success") => {
    setToast({ show: true, message, type });
    setTimeout(() => {
      setToast({ show: false, message: "", type: "success" });
    }, 4000);
  };

  // Copy to clipboard helper
  const copyToClipboard = (text, key) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    showToast("Copied to clipboard!", "success");
    setTimeout(() => {
      setCopiedKey(null);
    }, 2500);
  };

  // ──────────────────────────────────────────────
  // Fetch All Employee Data (Graceful Promise.allSettled)
  // ──────────────────────────────────────────────
  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const [statsRes, credsRes, requestsRes, activityRes] = await Promise.allSettled([
        api.get("/dashboard/stats"),
        api.get("/credentials"),
        api.get("/credentials/access-requests"),
        api.get("/audit-logs/my-activity?limit=50"),
      ]);

      if (statsRes.status === "fulfilled") {
        setStats(statsRes.value.data);
      }
      if (credsRes.status === "fulfilled") {
        setCredentials(credsRes.value.data.credentials || []);
      }
      if (requestsRes.status === "fulfilled") {
        setAccessRequests(requestsRes.value.data.accessRequests || []);
      }
      if (activityRes.status === "fulfilled") {
        setActivityLogs(activityRes.value.data.logs || []);
      }
      if (typeof refreshUser === "function") {
        await refreshUser().catch(() => {});
      }
    } catch (err) {
      console.error("Employee dashboard data fetch error:", err);
      setError("Failed to load some dashboard data. Please refresh.");
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Sync profile form when user updates
  useEffect(() => {
    if (user) {
      setProfileName(user.name || "");
      setProfileEmail(user.email || "");
      setProfilePic(user.profilePicture || null);
    }
  }, [user]);

  // Cleanup auto-hide timers on unmount
  useEffect(() => {
    return () => {
      Object.values(autoHideTimers.current).forEach(clearTimeout);
      Object.values(countdownIntervals.current).forEach(clearInterval);
    };
  }, []);

  // ──────────────────────────────────────────────
  // Password Reveal & OTP Verification Handlers
  // ──────────────────────────────────────────────
  const clearAutoHideTimer = (id) => {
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

  const handleReveal = (id) => {
    if (revealedPasswords[id]) {
      // Toggle off / hide immediately
      clearAutoHideTimer(id);
      setRevealedPasswords((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }

    // Open OTP verification modal
    setPendingCredentialId(id);
    setShowVerificationModal(true);
  };

  const handleVerificationSuccess = async (revealToken) => {
    if (!pendingCredentialId) return;
    const credId = pendingCredentialId;
    setRevealingId(credId);

    try {
      const res = await api.get(`/auth/password-reveal/${credId}/reveal`, {
        headers: { "x-reveal-token": revealToken },
      });

      const decryptedPass = res.data.password;
      setRevealedPasswords((prev) => ({ ...prev, [credId]: decryptedPass }));
      setShowVerificationModal(false);
      setPendingCredentialId(null);
      showToast("Password revealed. Auto-hiding in 30 seconds.", "success");

      // Start 30-second auto-hide countdown
      clearAutoHideTimer(credId);
      const AUTO_HIDE_SECONDS = 30;
      setRevealCountdowns((prev) => ({ ...prev, [credId]: AUTO_HIDE_SECONDS }));

      countdownIntervals.current[credId] = setInterval(() => {
        setRevealCountdowns((prev) => {
          const current = prev[credId];
          if (current <= 1) {
            clearInterval(countdownIntervals.current[credId]);
            delete countdownIntervals.current[credId];
            return { ...prev, [credId]: 0 };
          }
          return { ...prev, [credId]: current - 1 };
        });
      }, 1000);

      autoHideTimers.current[credId] = setTimeout(() => {
        setRevealedPasswords((prev) => {
          const next = { ...prev };
          delete next[credId];
          return next;
        });
        clearAutoHideTimer(credId);
      }, AUTO_HIDE_SECONDS * 1000);

      // Refresh activity log to show the reveal event
      const actRes = await api.get("/audit-logs/my-activity?limit=10");
      if (actRes.data?.logs) {
        setActivityLogs(actRes.data.logs);
      }
    } catch (err) {
      console.error("Reveal password error:", err);
      showToast(err.response?.data?.message || "Failed to reveal password.", "error");
    } finally {
      setRevealingId(null);
    }
  };

  // ──────────────────────────────────────────────
  // Submit Access Request
  // ──────────────────────────────────────────────
  const handleCreateAccessRequest = async (e) => {
    e.preventDefault();
    if (!requestForm.resourceName.trim() || !requestForm.reason.trim()) {
      showToast("Resource name and business justification are required.", "error");
      return;
    }

    try {
      setSubmittingRequest(true);
      const res = await api.post("/credentials/access-request", requestForm);
      showToast(res.data.message || "Access request submitted successfully!", "success");
      setShowRequestModal(false);
      setRequestForm({
        requestType: "production_credential",
        category: "production",
        resourceName: "",
        reason: "",
      });

      // Refresh requests and activity
      const [reqRes, actRes] = await Promise.all([
        api.get("/credentials/access-requests"),
        api.get("/audit-logs/my-activity?limit=50"),
      ]);
      setAccessRequests(reqRes.data.accessRequests || []);
      setActivityLogs(actRes.data.logs || []);
    } catch (err) {
      console.error("Create access request error:", err);
      showToast(err.response?.data?.message || "Failed to submit request.", "error");
    } finally {
      setSubmittingRequest(false);
    }
  };

  // ──────────────────────────────────────────────
  // Delete Personal Credential
  // ──────────────────────────────────────────────
  const handleDeleteCredential = async () => {
    if (!deleteTarget) return;
    try {
      setDeleting(true);
      await api.delete(`/credentials/${deleteTarget._id}`);
      showToast("Credential deleted successfully.", "success");
      setDeleteTarget(null);
      fetchData();
    } catch (err) {
      console.error("Delete credential error:", err);
      showToast(err.response?.data?.message || "Failed to delete credential.", "error");
    } finally {
      setDeleting(false);
    }
  };

  // ──────────────────────────────────────────────
  // Password Generator Logic
  // ──────────────────────────────────────────────
  const generatePassword = useCallback(() => {
    const uppercase = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const lowercase = "abcdefghijklmnopqrstuvwxyz";
    const numbers = "0123456789";
    const symbols = "!@#$%^&*()_+-=[]{}|;:,.<>?";

    let charset = "";
    if (includeUpper) charset += uppercase;
    if (includeLower) charset += lowercase;
    if (includeNumbers) charset += numbers;
    if (includeSymbols) charset += symbols;

    if (!charset) {
      charset = lowercase + numbers;
      setIncludeLower(true);
      setIncludeNumbers(true);
    }

    const randomValues = new Uint32Array(genLength);
    window.crypto.getRandomValues(randomValues);

    let password = "";
    for (let i = 0; i < genLength; i++) {
      password += charset[randomValues[i] % charset.length];
    }

    setGeneratedPassword(password);
  }, [genLength, includeUpper, includeLower, includeNumbers, includeSymbols]);

  // Generate initial password on first render
  useEffect(() => {
    generatePassword();
  }, [generatePassword]);

  // Calculate password strength score (0 to 4)
  const passwordStrengthScore = useMemo(() => {
    if (!generatedPassword) return 0;
    let score = 0;
    if (generatedPassword.length >= 12) score++;
    if (generatedPassword.length >= 18) score++;
    if (/[A-Z]/.test(generatedPassword) && /[a-z]/.test(generatedPassword)) score++;
    if (/[0-9]/.test(generatedPassword) && /[^A-Za-z0-9]/.test(generatedPassword)) score++;
    return Math.min(score, 4);
  }, [generatedPassword]);

  const strengthLabels = ["Very Weak", "Weak", "Fair", "Strong", "Enterprise Grade"];
  const strengthColors = [
    "bg-red-500 text-red-500",
    "bg-orange-500 text-orange-500",
    "bg-amber-500 text-amber-500",
    "bg-blue-500 text-blue-500",
    "bg-emerald-500 text-emerald-500",
  ];

  // ──────────────────────────────────────────────
  // Profile Management Handlers
  // ──────────────────────────────────────────────
  const handleProfilePictureUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      showToast("Please upload an image file (PNG, JPG, WEBP).", "error");
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      showToast("Profile image must be less than 2MB.", "error");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setProfilePic(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!profileName.trim() || !profileEmail.trim()) {
      showToast("Name and email are required.", "error");
      return;
    }

    try {
      setSavingProfile(true);
      const res = await api.put("/auth/profile", {
        name: profileName,
        email: profileEmail,
        profilePicture: profilePic,
      });

      updateUser(res.data.user);
      showToast("Profile updated successfully!", "success");
    } catch (err) {
      console.error("Update profile error:", err);
      showToast(err.response?.data?.message || "Failed to update profile.", "error");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (!currentPassword || !newPassword || !confirmPassword) {
      showToast("All password fields are required.", "error");
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast("New passwords do not match.", "error");
      return;
    }
    if (newPassword.length < 6) {
      showToast("New password must be at least 6 characters.", "error");
      return;
    }

    try {
      setSavingPassword(true);
      await api.put("/auth/change-password", {
        currentPassword,
        newPassword,
      });
      showToast("Password changed successfully!", "success");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      console.error("Change password error:", err);
      showToast(err.response?.data?.message || "Failed to change password.", "error");
    } finally {
      setSavingPassword(false);
    }
  };

  // ──────────────────────────────────────────────
  // Filtered Data Computations
  // ──────────────────────────────────────────────
  const filteredCredentials = useMemo(() => {
    return credentials.filter((cred) => {
      const matchSearch =
        !credSearch ||
        cred.credentialName?.toLowerCase().includes(credSearch.toLowerCase()) ||
        cred.siteName?.toLowerCase().includes(credSearch.toLowerCase()) ||
        cred.username?.toLowerCase().includes(credSearch.toLowerCase()) ||
        cred.websiteUrl?.toLowerCase().includes(credSearch.toLowerCase()) ||
        cred.description?.toLowerCase().includes(credSearch.toLowerCase());

      const matchCategory = categoryFilter === "all" || cred.category === categoryFilter;
      const matchEnv = envFilter === "all" || cred.environment === envFilter;
      const matchStatus = statusFilter === "all" || cred.status === statusFilter;
      const matchOwnership =
        ownershipFilter === "all" ||
        (ownershipFilter === "shared" && cred.isSharedWithMe) ||
        (ownershipFilter === "direct" && !cred.isSharedWithMe);

      return matchSearch && matchCategory && matchEnv && matchStatus && matchOwnership;
    });
  }, [credentials, credSearch, categoryFilter, envFilter, statusFilter, ownershipFilter]);

  // Expiry alerts: credentials expiring/expired, or rotated >90 days ago, or weak, or breached
  const alertingCredentials = useMemo(() => {
    const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    return credentials.filter((cred) => {
      const isBreached = cred.compromised === true;
      const isWeak = cred.passwordStrength !== undefined && cred.passwordStrength <= 1;
      const hasExpiryAlert = cred.status === "expired" || cred.status === "expiring_soon";
      const dateToCheck = cred.lastRotated ? new Date(cred.lastRotated) : new Date(cred.updatedAt || cred.createdAt);
      const isOld = dateToCheck < ninetyDaysAgo;
      return isBreached || isWeak || hasExpiryAlert || isOld;
    });
  }, [credentials]);

  const filteredRequests = useMemo(() => {
    return accessRequests.filter((req) => {
      if (requestFilter === "all") return true;
      return req.status === requestFilter;
    });
  }, [accessRequests, requestFilter]);

  const filteredActivity = useMemo(() => {
    return activityLogs.filter((log) => {
      if (activityActionFilter === "all") return true;
      return log.action === activityActionFilter;
    });
  }, [activityLogs, activityActionFilter]);

  // Helper for formatting time
  const formatDateTime = (dateStr) => {
    if (!dateStr) return "N/A";
    const date = new Date(dateStr);
    return date.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  // Helper for relative time
  const getRelativeTime = (dateStr) => {
    if (!dateStr) return "";
    const now = new Date();
    const date = new Date(dateStr);
    const diffSec = Math.floor((now - date) / 1000);
    if (diffSec < 60) return "Just now";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return `${Math.floor(diffSec / 86400)}d ago`;
  };

  return (
    <SidebarLayout>
      {/* Toast Notification Banner */}
      {toast.show && (
        <div className="fixed top-5 right-5 z-50 animate-bounce">
          <div
            className={`px-4 py-3 rounded-xl shadow-xl flex items-center gap-3 border ${
              toast.type === "success"
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 bg-white/90 dark:bg-vault-card/90 backdrop-blur-md"
                : "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30 bg-white/90 dark:bg-vault-card/90 backdrop-blur-md"
            }`}
          >
            {toast.type === "success" ? (
              <svg className="w-5 h-5 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            ) : (
              <svg className="w-5 h-5 text-rose-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            )}
            <span className="text-sm font-medium">{toast.message}</span>
          </div>
        </div>
      )}

      {/* Main Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {/* Top Header / Welcome Banner */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-primary-950 to-slate-900 text-white p-6 sm:p-8 shadow-2xl border border-primary-500/20">
          <div className="absolute top-0 right-0 -mt-12 -mr-12 w-96 h-96 bg-primary-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-1/3 -mb-12 w-64 h-64 bg-cyan-500/10 rounded-full blur-2xl pointer-events-none" />

          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="px-3 py-1 rounded-full text-xs font-semibold uppercase tracking-wider bg-primary-500/20 text-primary-300 border border-primary-500/30 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  Employee Vault
                </span>

                {user?.department ? (
                  <span className="px-3 py-1 rounded-full text-xs font-medium bg-blue-500/10 text-blue-300 border border-blue-500/20 flex items-center gap-1.5">
                    🏢 Dept: <strong className="text-white">{user.department}</strong>
                  </span>
                ) : (
                  <span className="px-3 py-1 rounded-full text-xs font-medium bg-amber-500/10 text-amber-300 border border-amber-500/20">
                    ⚠️ Unassigned Department
                  </span>
                )}

                <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                  🔐 2FA Protected
                </span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                Welcome back, {user?.name || "Employee"} 👋
              </h1>
              <p className="text-sm text-slate-300 max-w-2xl">
                Access your authorized credentials securely. All password reveals require two-factor identity verification.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => setShowRequestModal(true)}
                className="px-4 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-500 text-white font-semibold text-sm shadow-lg shadow-primary-600/30 transition-all flex items-center gap-2 hover:scale-[1.02] active:scale-[0.98]"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                </svg>
                Request Access
              </button>

              <button
                onClick={fetchData}
                disabled={loading}
                className="px-3.5 py-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-200 font-medium text-sm border border-slate-700/60 transition-all flex items-center gap-2"
                title="Refresh dashboard data"
              >
                <svg className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                Refresh
              </button>
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="mt-8 pt-5 border-t border-slate-800/80">
            <nav
              aria-label="Dashboard Navigation Tabs"
              className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5 sm:gap-2 p-1.5 bg-slate-950/60 rounded-2xl border border-slate-800/60 shadow-inner"
            >
              {[
                { id: "overview", label: "Overview", fullLabel: "Overview", icon: "📊" },
                { id: "vault", label: "Credentials", fullLabel: "My Credentials", icon: "🔑", badge: credentials.length },
                { id: "shared", label: "Shared", fullLabel: "Shared with Me", icon: "🤝", badge: credentials.filter((c) => c.isSharedWithMe).length, badgeColor: "bg-indigo-600 text-white" },
                { id: "requests", label: "Requests", fullLabel: "Access Requests", icon: "📝", badge: accessRequests.filter((r) => r.status === "pending").length },
                { id: "generator", label: "Generator", fullLabel: "Password Generator", icon: "⚙️" },
                { id: "alerts", label: "Alerts", fullLabel: "Expiry Alerts", icon: "🔔", badge: alertingCredentials.length, badgeColor: "bg-rose-500 text-white" },
                { id: "activity", label: "Activity", fullLabel: "My Activity", icon: "📜" },
                { id: "profile", label: "Profile", fullLabel: "Profile", icon: "👤" },
              ].map((tab) => {
                const active = currentTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setTab(tab.id)}
                    title={tab.fullLabel}
                    className={`w-full py-2 px-1.5 sm:px-2 min-h-[44px] rounded-xl text-xs xl:text-sm font-semibold transition-all duration-150 flex items-center justify-center gap-1.5 min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${
                      active
                        ? "bg-white text-slate-900 shadow-md font-bold"
                        : "text-slate-300 hover:text-white hover:bg-white/10"
                    }`}
                  >
                    <span className="text-sm sm:text-base leading-none flex-shrink-0" aria-hidden="true">
                      {tab.icon}
                    </span>
                    <span className="truncate">{tab.label}</span>
                    {tab.badge !== undefined && tab.badge > 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none flex-shrink-0 ${
                          tab.badgeColor || (active ? "bg-primary-600 text-white" : "bg-primary-500/30 text-primary-200")
                        }`}
                      >
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>

        {/* Global Loading / Error State */}
        {loading && !stats && (
          <div className="py-20 text-center space-y-3">
            <div className="inline-block w-8 h-8 border-4 border-primary-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-sm text-gray-500 dark:text-gray-400">Loading your vault and permissions...</p>
          </div>
        )}

        {error && (
          <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-sm flex items-center justify-between">
            <span>{error}</span>
            <button onClick={fetchData} className="underline font-semibold hover:text-rose-700">
              Retry
            </button>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            TAB 1: OVERVIEW
           ══════════════════════════════════════════════════════════════════ */}
        {currentTab === "overview" && (
          <div className="space-y-8 animate-fadeIn">
            {/* Account Summary Card */}
            <div className="bg-white dark:bg-vault-card rounded-2xl border border-gray-200 dark:border-vault-border p-6 shadow-sm">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="flex items-center gap-4">
                  {user?.profilePicture ? (
                    <img
                      src={user.profilePicture}
                      alt={user.name}
                      className="w-16 h-16 rounded-2xl object-cover border-2 border-primary-500/20 shadow-md"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-primary-500 to-indigo-600 flex items-center justify-center text-white text-2xl font-bold shadow-md shadow-primary-500/20">
                      {user?.name?.charAt(0)?.toUpperCase() || "E"}
                    </div>
                  )}
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">{user?.name}</h2>
                      <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-slate-500/10 text-slate-600 dark:text-slate-400 border border-slate-500/20">
                        Employee
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 dark:text-gray-400">{user?.email}</p>
                    <div className="flex items-center gap-3 pt-1 text-xs text-gray-500">
                      <span>Username: <strong className="text-gray-700 dark:text-gray-300">@{user?.username}</strong></span>
                      <span>•</span>
                      <span>Department: <strong className="text-gray-700 dark:text-gray-300">{user?.department || "None"}</strong></span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 border-t md:border-t-0 pt-4 md:pt-0 border-gray-100 dark:border-vault-border">
                  <button
                    onClick={() => setTab("vault")}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-gray-100 dark:bg-vault-border/40 hover:bg-gray-200 dark:hover:bg-vault-border text-gray-700 dark:text-gray-200 transition-all flex items-center gap-1.5"
                  >
                    🔍 Browse Vault
                  </button>
                  <button
                    onClick={() => setShowRequestModal(true)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-primary-500/10 hover:bg-primary-500/20 text-primary-600 dark:text-primary-400 border border-primary-500/20 transition-all flex items-center gap-1.5"
                  >
                    📝 Request Access
                  </button>
                  <button
                    onClick={() => setTab("generator")}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20 transition-all flex items-center gap-1.5"
                  >
                    ⚙️ Generator
                  </button>
                </div>
              </div>
            </div>

            {/* KPI Metrics Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {/* Card 1: Accessible Credentials */}
              <div
                onClick={() => setTab("vault")}
                className="bg-white dark:bg-vault-card rounded-2xl p-5 border border-gray-200 dark:border-vault-border shadow-sm hover:border-primary-500/40 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Accessible Vault</span>
                  <div className="w-10 h-10 rounded-xl bg-primary-500/10 text-primary-600 dark:text-primary-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                    </svg>
                  </div>
                </div>
                <div className="mt-4">
                  <h3 className="text-3xl font-extrabold text-gray-900 dark:text-gray-100">{credentials.length}</h3>
                  <p className="text-xs text-gray-500 mt-1">Assigned or shared credentials</p>
                </div>
              </div>

              {/* Card 2: Security Health */}
              <div
                onClick={() => setTab("vault")}
                className="bg-white dark:bg-vault-card rounded-2xl p-5 border border-gray-200 dark:border-vault-border shadow-sm hover:border-emerald-500/40 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Vault Health</span>
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                    </svg>
                  </div>
                </div>
                <div className="mt-4">
                  <h3 className="text-3xl font-extrabold text-emerald-600 dark:text-emerald-400">
                    {stats?.securityHealth ? `${stats.securityHealth}%` : credentials.length > 0 ? "100%" : "—"}
                  </h3>
                  <p className="text-xs text-gray-500 mt-1">{stats?.healthyCount ?? credentials.length} safe credentials</p>
                </div>
              </div>

              {/* Card 3: Pending Access Requests */}
              <div
                onClick={() => setTab("requests")}
                className="bg-white dark:bg-vault-card rounded-2xl p-5 border border-gray-200 dark:border-vault-border shadow-sm hover:border-blue-500/40 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Access Requests</span>
                  <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                  </div>
                </div>
                <div className="mt-4">
                  <h3 className="text-3xl font-extrabold text-gray-900 dark:text-gray-100">
                    {accessRequests.filter((r) => r.status === "pending").length}
                  </h3>
                  <p className="text-xs text-gray-500 mt-1">Pending admin approval</p>
                </div>
              </div>

              {/* Card 4: Expiry Alerts */}
              <div
                onClick={() => setTab("alerts")}
                className="bg-white dark:bg-vault-card rounded-2xl p-5 border border-gray-200 dark:border-vault-border shadow-sm hover:border-amber-500/40 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Expiry & Alerts</span>
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center group-hover:scale-110 transition-transform ${
                    alertingCredentials.length > 0 ? "bg-amber-500/10 text-amber-500" : "bg-gray-100 text-gray-400"
                  }`}>
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                    </svg>
                  </div>
                </div>
                <div className="mt-4">
                  <h3 className={`text-3xl font-extrabold ${alertingCredentials.length > 0 ? "text-amber-500" : "text-gray-900 dark:text-gray-100"}`}>
                    {alertingCredentials.length}
                  </h3>
                  <p className="text-xs text-gray-500 mt-1">
                    {alertingCredentials.length > 0 ? "Require password rotation" : "All passwords up to date"}
                  </p>
                </div>
              </div>
            </div>

            {/* Recent Personal Activity Section */}
            <div className="bg-white dark:bg-vault-card rounded-2xl border border-gray-200 dark:border-vault-border p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-gray-900 dark:text-gray-100">Recent Personal Activity</h3>
                  <p className="text-xs text-gray-500">Your recent vault and account actions</p>
                </div>
                <button
                  onClick={() => setTab("activity")}
                  className="text-xs font-semibold text-primary-600 dark:text-primary-400 hover:underline"
                >
                  View Full History →
                </button>
              </div>

              {activityLogs.length === 0 ? (
                <div className="py-8 text-center text-sm text-gray-400">
                  No activity recorded yet for your account.
                </div>
              ) : (
                <div className="divide-y divide-gray-100 dark:divide-vault-border">
                  {activityLogs.slice(0, 6).map((log) => (
                    <div key={log._id} className="py-3 flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-vault-border/40 flex items-center justify-center text-sm">
                          {log.action?.includes("VIEW") || log.action?.includes("REVEAL")
                            ? "👁️"
                            : log.action?.includes("LOGIN")
                            ? "🚪"
                            : log.action?.includes("REQUEST")
                            ? "📝"
                            : "🔑"}
                        </div>
                        <div>
                          <p className="text-xs sm:text-sm font-semibold text-gray-800 dark:text-gray-200">
                            {log.action?.replace(/_/g, " ")}
                          </p>
                          <p className="text-[11px] text-gray-400">
                            {log.details || log.credentialId?.credentialName || log.credentialId?.siteName || "Vault action"}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="text-[11px] text-gray-400 block">{getRelativeTime(log.timestamp)}</span>
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                          log.result === "denied"
                            ? "bg-rose-500/10 text-rose-500"
                            : "bg-emerald-500/10 text-emerald-500"
                        }`}>
                          {log.result || "success"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Security Best Practices Guidance Banner */}
            <div className="p-5 rounded-2xl bg-gradient-to-r from-blue-500/10 via-indigo-500/10 to-purple-500/10 border border-blue-500/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="text-2xl">🛡️</span>
                <div>
                  <h4 className="text-sm font-bold text-gray-900 dark:text-gray-100">Enterprise Security Policies in Effect</h4>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Never write down credentials. Use the built-in Password Generator for secure work passwords.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setTab("generator")}
                className="px-3.5 py-1.5 rounded-xl bg-white dark:bg-vault-card border border-blue-500/30 text-xs font-semibold text-primary-600 dark:text-primary-400 hover:bg-blue-50 dark:hover:bg-vault-border/40 transition-all shrink-0"
              >
                Open Password Generator
              </button>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            TAB 2: CREDENTIAL VAULT
           ══════════════════════════════════════════════════════════════════ */}
        {currentTab === "vault" && (
          <div className="space-y-6 animate-fadeIn">
            {/* Search and Filters Bar */}
            <div className="bg-white dark:bg-vault-card rounded-2xl border border-gray-200 dark:border-vault-border p-4 shadow-sm space-y-4">
              <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
                {/* Search Input */}
                <div className="relative flex-1">
                  <svg className="w-5 h-5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                  <input
                    type="text"
                    value={credSearch}
                    onChange={(e) => setCredSearch(e.target.value)}
                    placeholder="Search credentials by name, website, username..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border focus:ring-2 focus:ring-primary-500 focus:outline-none text-gray-900 dark:text-gray-100"
                  />
                  {credSearch && (
                    <button
                      onClick={() => setCredSearch("")}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-gray-600"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {/* Filter Dropdowns */}
                <div className="flex items-center gap-2">
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="px-3 py-2.5 rounded-xl text-xs sm:text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 focus:ring-2 focus:ring-primary-500 focus:outline-none"
                  >
                    <option value="all">All Categories</option>
                    {REQUEST_CATEGORIES.map((cat) => (
                      <option key={cat.value} value={cat.value}>
                        {cat.label}
                      </option>
                    ))}
                  </select>

                  <select
                    value={envFilter}
                    onChange={(e) => setEnvFilter(e.target.value)}
                    className="px-3 py-2.5 rounded-xl text-xs sm:text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 focus:ring-2 focus:ring-primary-500 focus:outline-none"
                  >
                    <option value="all">All Environments</option>
                    <option value="development">Development</option>
                    <option value="staging">Staging</option>
                    <option value="testing">Testing</option>
                    <option value="production">Production</option>
                  </select>

                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="px-3 py-2.5 rounded-xl text-xs sm:text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 focus:ring-2 focus:ring-primary-500 focus:outline-none"
                  >
                    <option value="all">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="expiring_soon">Expiring Soon</option>
                    <option value="expired">Expired</option>
                  </select>

                  <select
                    value={ownershipFilter}
                    onChange={(e) => setOwnershipFilter(e.target.value)}
                    className="px-3 py-2.5 rounded-xl text-xs sm:text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 focus:ring-2 focus:ring-primary-500 focus:outline-none"
                  >
                    <option value="all">All Sources</option>
                    <option value="shared">Shared with Me</option>
                    <option value="direct">Direct / Owned</option>
                  </select>

                  <button
                    onClick={() => {
                      setEditingCredential(null);
                      setShowAddModal(true);
                    }}
                    className="px-3 py-2.5 rounded-xl bg-gray-100 dark:bg-vault-border/50 hover:bg-gray-200 dark:hover:bg-vault-border text-gray-700 dark:text-gray-300 font-semibold text-xs sm:text-sm flex items-center gap-1.5 shrink-0 transition-all border border-gray-200 dark:border-vault-border"
                    title="Add permitted work credential"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    Add
                  </button>

                  <button
                    onClick={() => setShowRequestModal(true)}
                    className="px-3.5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-500 text-white font-semibold text-xs sm:text-sm flex items-center gap-1.5 shrink-0 transition-all shadow-md shadow-primary-600/20"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    Request
                  </button>
                </div>
              </div>

              {/* Filter Counts Pill */}
              <div className="flex items-center justify-between text-xs text-gray-400 pt-1">
                <span>
                  Showing <strong>{filteredCredentials.length}</strong> of {credentials.length} authorized credentials
                </span>
                {(categoryFilter !== "all" || envFilter !== "all" || credSearch) && (
                  <button
                    onClick={() => {
                      setCategoryFilter("all");
                      setEnvFilter("all");
                      setCredSearch("");
                    }}
                    className="text-primary-600 dark:text-primary-400 hover:underline font-medium"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            </div>

            {/* Credentials Grid */}
            {filteredCredentials.length === 0 ? (
              <div className="bg-white dark:bg-vault-card rounded-2xl border border-gray-200 dark:border-vault-border p-12 text-center space-y-4">
                <div className="w-16 h-16 rounded-full bg-gray-100 dark:bg-vault-border/50 text-2xl flex items-center justify-center mx-auto text-gray-400">
                  🔐
                </div>
                <h3 className="text-base font-bold text-gray-900 dark:text-gray-100">No credentials found</h3>
                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                  {credSearch || categoryFilter !== "all"
                    ? "Try adjusting your search criteria or category filters."
                    : "You do not currently have any credentials assigned. Submit an access request to gain access."}
                </p>
                <button
                  onClick={() => setShowRequestModal(true)}
                  className="px-4 py-2 rounded-xl bg-primary-600 text-white text-xs font-semibold hover:bg-primary-500 shadow-md transition-all inline-flex items-center gap-2"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                  </svg>
                  Request Credential Access
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {filteredCredentials.map((cred) => {
                  const isRevealed = !!revealedPasswords[cred._id];
                  const countdown = revealCountdowns[cred._id];
                  const isRevealing = revealingId === cred._id;
                  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
                  const lastRot = cred.lastRotated ? new Date(cred.lastRotated) : new Date(cred.updatedAt || cred.createdAt);
                  const isOld = lastRot < ninetyDaysAgo;

                  return (
                    <div
                      key={cred._id}
                      className="bg-white dark:bg-vault-card rounded-2xl border border-gray-200 dark:border-vault-border p-5 shadow-sm hover:shadow-md transition-all space-y-4 flex flex-col justify-between"
                    >
                      {/* Top Row: Icon, Names, Badges */}
                      <div className="space-y-3">
                        {cred.isSharedWithMe && (
                          <div className="flex items-center justify-between p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-xs">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span>🤝</span>
                              <span className="truncate text-indigo-700 dark:text-indigo-300 text-[11px] font-medium">
                                Shared by <strong>{cred.sharedBy?.name || "Manager"}</strong> ({cred.sharedBy?.department || "Dept"})
                              </span>
                            </div>
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                              Active
                            </span>
                          </div>
                        )}

                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-primary-500/10 to-indigo-500/10 border border-primary-500/20 flex items-center justify-center text-xl shrink-0">
                              {getCategoryIcon(cred.category)}
                            </div>
                            <div>
                              <h4 className="font-bold text-sm text-gray-900 dark:text-gray-100 truncate max-w-[180px]">
                                {cred.credentialName || cred.siteName}
                              </h4>
                              {cred.siteName && cred.siteName !== cred.credentialName && (
                                <p className="text-xs text-gray-400 truncate max-w-[180px]">{cred.siteName}</p>
                              )}
                            </div>
                          </div>

                          {/* Environment Badge */}
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                            cred.environment === "production"
                              ? "bg-rose-500/10 text-rose-500 border-rose-500/20"
                              : cred.environment === "staging"
                              ? "bg-amber-500/10 text-amber-500 border-amber-500/20"
                              : "bg-blue-500/10 text-blue-500 border-blue-500/20"
                          }`}>
                            {cred.environment || "dev"}
                          </span>
                        </div>

                        {/* Badges: Category & Rotation status */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-gray-100 dark:bg-vault-border/50 text-gray-600 dark:text-gray-300">
                            {cred.category?.replace(/_/g, " ")}
                          </span>

                          {cred.accessLevel && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                              {cred.accessLevel}
                            </span>
                          )}

                          {isOld && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                              ⚠️ Rotate (&gt;90d)
                            </span>
                          )}
                        </div>

                        {/* Description if present */}
                        {cred.description && (
                          <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-2">
                            {cred.description}
                          </p>
                        )}
                      </div>

                      {/* Middle: Username and Password Fields */}
                      <div className="space-y-2 pt-2 border-t border-gray-100 dark:border-vault-border">
                        {/* Username row */}
                        <div className="flex items-center justify-between bg-gray-50 dark:bg-vault-dark rounded-xl px-3 py-2 text-xs">
                          <span className="text-gray-400 font-medium">Username:</span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-gray-800 dark:text-gray-200 font-semibold truncate max-w-[140px]">
                              {cred.username}
                            </span>
                            <button
                              onClick={() => copyToClipboard(cred.username, `user-${cred._id}`)}
                              className="text-gray-400 hover:text-primary-500 transition-colors"
                              title="Copy username"
                            >
                              {copiedKey === `user-${cred._id}` ? (
                                <span className="text-emerald-500 text-[10px] font-bold">✓</span>
                              ) : (
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                </svg>
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Password row with Reveal button */}
                        <div className="flex items-center justify-between bg-gray-50 dark:bg-vault-dark rounded-xl px-3 py-2 text-xs">
                          <span className="text-gray-400 font-medium">Password:</span>
                          <div className="flex items-center gap-2">
                            {isRevealed ? (
                              <span className="font-mono text-primary-600 dark:text-primary-400 font-bold truncate max-w-[140px]">
                                {revealedPasswords[cred._id]}
                              </span>
                            ) : (
                              <span className="font-mono text-gray-400 tracking-wider">••••••••••••</span>
                            )}

                            {isRevealed && (
                              <button
                                onClick={() => copyToClipboard(revealedPasswords[cred._id], `pass-${cred._id}`)}
                                className="text-gray-400 hover:text-emerald-500 transition-colors"
                                title="Copy password"
                              >
                                {copiedKey === `pass-${cred._id}` ? (
                                  <span className="text-emerald-500 text-[10px] font-bold">✓</span>
                                ) : (
                                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                  </svg>
                                )}
                              </button>
                            )}

                            {cred.isSharedWithMe && cred.sharePermission === "view_details" ? (
                              <span
                                className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
                                title="You have view-only access for this credential. Password reveal is not permitted."
                              >
                                👁️ View Only
                              </span>
                            ) : (
                              <button
                                onClick={() => handleReveal(cred._id)}
                                disabled={isRevealing}
                                className={`p-1 rounded-md transition-colors ${
                                  isRevealed
                                    ? "text-primary-600 dark:text-primary-400 bg-primary-500/10"
                                    : "text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                                }`}
                                title={isRevealed ? "Hide password" : "Reveal password (requires OTP)"}
                              >
                                {isRevealing ? (
                                  <div className="w-3.5 h-3.5 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
                                ) : isRevealed ? (
                                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" />
                                  </svg>
                                ) : (
                                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                  </svg>
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Countdown Pill if revealed */}
                        {isRevealed && countdown !== undefined && countdown > 0 && (
                          <div className="flex items-center justify-between px-2 pt-1">
                            <span className="text-[10px] text-amber-500 font-semibold flex items-center gap-1">
                              ⏱️ Auto-hiding in {countdown}s
                            </span>
                            <button
                              onClick={() => handleReveal(cred._id)}
                              className="text-[10px] text-gray-400 hover:text-gray-600 underline"
                            >
                              Hide now
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Bottom Footer: External Link & Owner Controls */}
                      <div className="pt-2 border-t border-gray-100 dark:border-vault-border flex items-center justify-between text-xs">
                        <div>
                          {cred.websiteUrl ? (
                            <a
                              href={cred.websiteUrl.startsWith("http") ? cred.websiteUrl : `https://${cred.websiteUrl}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] font-semibold text-primary-600 dark:text-primary-400 hover:underline inline-flex items-center gap-1"
                            >
                              Open Site ↗
                            </a>
                          ) : (
                            <span className="text-[10px] text-gray-400">
                              {cred.addedBy?.name ? `By ${cred.addedBy.name}` : "Company Vault"}
                            </span>
                          )}
                        </div>

                        {/* Owner actions (if created by this employee) */}
                        {(cred.addedBy?._id === user?.id || cred.addedBy === user?.id || cred.addedBy?._id === user?._id || cred.addedBy === user?._id) && (
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => {
                                setEditingCredential(cred);
                                setShowAddModal(true);
                              }}
                              className="text-gray-400 hover:text-primary-500 text-[11px] font-medium transition-colors"
                              title="Edit credential"
                            >
                              Edit
                            </button>
                            <span className="text-gray-300 dark:text-vault-border">•</span>
                            <button
                              onClick={() => setDeleteTarget(cred)}
                              className="text-gray-400 hover:text-red-500 text-[11px] font-medium transition-colors"
                              title="Delete credential"
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            TAB: SHARED WITH ME
           ══════════════════════════════════════════════════════════════════ */}
        {currentTab === "shared" && (
          <div className="space-y-6 animate-fadeIn">
            <div className="bg-white dark:bg-vault-card rounded-2xl border border-gray-200 dark:border-vault-border p-6 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
                    <span>🤝</span> Shared with Me
                  </h3>
                  <p className="text-xs text-gray-500">
                    Credentials explicitly shared with you by Managers or Administrators. Passwords remain encrypted and access adheres to assigned permissions.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-3 py-1 rounded-full text-xs font-semibold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                    {credentials.filter((c) => c.isSharedWithMe).length} Shared Credentials
                  </span>
                </div>
              </div>
            </div>

            {/* Shared Credentials List */}
            {credentials.filter((c) => c.isSharedWithMe).length === 0 ? (
              <div className="bg-white dark:bg-vault-card rounded-2xl border border-gray-200 dark:border-vault-border p-12 text-center space-y-4">
                <div className="w-16 h-16 rounded-full bg-indigo-500/10 text-2xl flex items-center justify-center mx-auto text-indigo-500">
                  🤝
                </div>
                <h3 className="text-base font-bold text-gray-900 dark:text-gray-100">No credentials shared with you yet</h3>
                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                  When a manager or administrator grants you access to a company credential, it will appear here with your assigned permissions.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {credentials
                  .filter((c) => c.isSharedWithMe)
                  .map((cred) => {
                    const isRevealed = !!revealedPasswords[cred._id];
                    const countdown = revealCountdowns[cred._id];
                    const isRevealing = revealingId === cred._id;

                    return (
                      <div
                        key={cred._id}
                        className="bg-white dark:bg-vault-card rounded-2xl border border-gray-200 dark:border-vault-border p-5 shadow-sm hover:shadow-md transition-all space-y-4 flex flex-col justify-between"
                      >
                        <div className="space-y-3">
                          {/* Top Row: Sharing Details Banner */}
                          <div className="flex items-center justify-between p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-xs">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span>🤝</span>
                              <span className="truncate text-indigo-700 dark:text-indigo-300 text-[11px] font-medium">
                                Shared by <strong>{cred.sharedBy?.name || "Manager"}</strong> ({cred.sharedBy?.department || "Dept"})
                              </span>
                            </div>
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                              Active
                            </span>
                          </div>

                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500/10 to-primary-500/10 border border-indigo-500/20 flex items-center justify-center text-xl shrink-0">
                                {getCategoryIcon(cred.category)}
                              </div>
                              <div>
                                <h4 className="font-bold text-sm text-gray-900 dark:text-gray-100 truncate max-w-[180px]">
                                  {cred.credentialName || cred.siteName}
                                </h4>
                                {cred.siteName && cred.siteName !== cred.credentialName && (
                                  <p className="text-xs text-gray-400 truncate max-w-[180px]">{cred.siteName}</p>
                                )}
                              </div>
                            </div>

                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                              cred.environment === "production"
                                ? "bg-rose-500/10 text-rose-500 border-rose-500/20"
                                : cred.environment === "staging"
                                ? "bg-amber-500/10 text-amber-500 border-amber-500/20"
                                : "bg-blue-500/10 text-blue-500 border-blue-500/20"
                            }`}>
                              {cred.environment || "dev"}
                            </span>
                          </div>

                          {/* Badges: Category & Permission */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-gray-100 dark:bg-vault-border/50 text-gray-600 dark:text-gray-300">
                              {cred.category?.replace(/_/g, " ")}
                            </span>

                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                cred.sharePermission === "request_reveal"
                                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                                  : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
                              }`}
                            >
                              {cred.sharePermission === "request_reveal" ? "Can Reveal (OTP)" : "View Details Only"}
                            </span>
                          </div>

                          {cred.description && (
                            <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-2">
                              {cred.description}
                            </p>
                          )}
                        </div>

                        {/* Middle: Username and Password Fields */}
                        <div className="space-y-2 pt-2 border-t border-gray-100 dark:border-vault-border">
                          <div className="flex items-center justify-between bg-gray-50 dark:bg-vault-dark rounded-xl px-3 py-2 text-xs">
                            <span className="text-gray-400 font-medium">Username:</span>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-gray-800 dark:text-gray-200 font-semibold truncate max-w-[140px]">
                                {cred.username}
                              </span>
                              <button
                                onClick={() => copyToClipboard(cred.username, `user-s-${cred._id}`)}
                                className="text-gray-400 hover:text-primary-500 transition-colors"
                                title="Copy username"
                              >
                                {copiedKey === `user-s-${cred._id}` ? (
                                  <span className="text-emerald-500 text-[10px] font-bold">✓</span>
                                ) : (
                                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                  </svg>
                                )}
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center justify-between bg-gray-50 dark:bg-vault-dark rounded-xl px-3 py-2 text-xs">
                            <span className="text-gray-400 font-medium">Password:</span>
                            <div className="flex items-center gap-2">
                              {isRevealed ? (
                                <span className="font-mono text-primary-600 dark:text-primary-400 font-bold truncate max-w-[140px]">
                                  {revealedPasswords[cred._id]}
                                </span>
                              ) : (
                                <span className="font-mono text-gray-400 tracking-wider">••••••••••••</span>
                              )}

                              {isRevealed && (
                                <button
                                  onClick={() => copyToClipboard(revealedPasswords[cred._id], `pass-s-${cred._id}`)}
                                  className="text-gray-400 hover:text-emerald-500 transition-colors"
                                  title="Copy password"
                                >
                                  {copiedKey === `pass-s-${cred._id}` ? (
                                    <span className="text-emerald-500 text-[10px] font-bold">✓</span>
                                  ) : (
                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                    </svg>
                                  )}
                                </button>
                              )}

                              {cred.sharePermission === "view_details" ? (
                                <span
                                  className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
                                  title="View-only permission. Password reveal is not permitted."
                                >
                                  👁️ View Only
                                </span>
                              ) : (
                                <button
                                  onClick={() => handleReveal(cred._id)}
                                  disabled={isRevealing}
                                  className={`p-1 rounded-md transition-colors ${
                                    isRevealed
                                      ? "text-primary-600 dark:text-primary-400 bg-primary-500/10"
                                      : "text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                                  }`}
                                  title={isRevealed ? "Hide password" : "Reveal password (requires OTP)"}
                                >
                                  {isRevealing ? (
                                    <div className="w-3.5 h-3.5 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
                                  ) : isRevealed ? (
                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" />
                                    </svg>
                                  ) : (
                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                    </svg>
                                  )}
                                </button>
                              )}
                            </div>
                          </div>

                          {isRevealed && countdown !== undefined && countdown > 0 && (
                            <div className="flex items-center justify-between px-2 pt-1">
                              <span className="text-[10px] text-amber-500 font-semibold flex items-center gap-1">
                                ⏱️ Auto-hiding in {countdown}s
                              </span>
                              <button
                                onClick={() => handleReveal(cred._id)}
                                className="text-[10px] text-gray-400 hover:text-gray-600 underline"
                              >
                                Hide now
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Bottom Footer */}
                        <div className="pt-2 border-t border-gray-100 dark:border-vault-border flex items-center justify-between text-xs">
                          <div>
                            {cred.websiteUrl ? (
                              <a
                                href={cred.websiteUrl.startsWith("http") ? cred.websiteUrl : `https://${cred.websiteUrl}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11px] font-semibold text-primary-600 dark:text-primary-400 hover:underline inline-flex items-center gap-1"
                              >
                                Open Site ↗
                              </a>
                            ) : (
                              <span className="text-[10px] text-gray-400">
                                Dept: {cred.department || "Company"}
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-gray-400">
                            {cred.sharedAt ? `Shared ${new Date(cred.sharedAt).toLocaleDateString()}` : "Active Share"}
                          </span>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            TAB 3: ACCESS REQUESTS
           ══════════════════════════════════════════════════════════════════ */}
        {currentTab === "requests" && (
          <div className="space-y-6 animate-fadeIn">
            <div className="bg-white dark:bg-vault-card rounded-2xl border border-gray-200 dark:border-vault-border p-6 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">Credential Access Requests</h3>
                  <p className="text-xs text-gray-500">
                    Request access to production or restricted resources. Submissions are reviewed by administrators.
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <select
                    value={requestFilter}
                    onChange={(e) => setRequestFilter(e.target.value)}
                    className="px-3 py-2 rounded-xl text-xs sm:text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 focus:outline-none"
                  >
                    <option value="all">All Statuses</option>
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                  </select>
                  <button
                    onClick={() => setShowRequestModal(true)}
                    className="px-4 py-2 rounded-xl bg-primary-600 hover:bg-primary-500 text-white font-semibold text-xs sm:text-sm shadow-md transition-all flex items-center gap-1.5"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    New Request
                  </button>
                </div>
              </div>

              {/* Requests List */}
              {filteredRequests.length === 0 ? (
                <div className="py-12 text-center text-sm text-gray-400 space-y-2">
                  <p>No access requests found.</p>
                  <button
                    onClick={() => setShowRequestModal(true)}
                    className="text-xs text-primary-600 dark:text-primary-400 font-semibold hover:underline"
                  >
                    Create your first access request →
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-gray-200 dark:border-vault-border text-[11px] font-semibold text-gray-400 uppercase tracking-wider">
                        <th className="py-3 px-3">Resource & Category</th>
                        <th className="py-3 px-3">Request Type</th>
                        <th className="py-3 px-3">Reason</th>
                        <th className="py-3 px-3">Date Requested</th>
                        <th className="py-3 px-3">Status</th>
                        <th className="py-3 px-3">Review Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-vault-border">
                      {filteredRequests.map((req) => (
                        <tr key={req._id} className="hover:bg-gray-50/50 dark:hover:bg-vault-border/20 transition-colors">
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-2">
                              <span className="text-base">{getCategoryIcon(req.category)}</span>
                              <div>
                                <span className="font-semibold text-gray-900 dark:text-gray-100 block">{req.resourceName}</span>
                                <span className="text-[11px] text-gray-400">{req.category?.replace(/_/g, " ")}</span>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-gray-100 dark:bg-vault-border/60 text-gray-700 dark:text-gray-300">
                              {req.requestType?.replace(/_/g, " ")}
                            </span>
                          </td>
                          <td className="py-3 px-3 max-w-xs truncate text-xs text-gray-600 dark:text-gray-400">
                            {req.reason}
                          </td>
                          <td className="py-3 px-3 text-xs text-gray-400">
                            {formatDateTime(req.createdAt)}
                          </td>
                          <td className="py-3 px-3">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${REQUEST_STATUS_BADGES[req.status] || "bg-gray-100 text-gray-500"}`}>
                              {req.status}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-xs text-gray-500">
                            {req.reviewedBy ? (
                              <div>
                                <span className="font-semibold text-gray-700 dark:text-gray-300">{req.reviewedBy.name}</span>
                                {req.reviewNote && <p className="text-[11px] text-gray-400 italic">"{req.reviewNote}"</p>}
                              </div>
                            ) : (
                              <span className="text-gray-400 italic text-[11px]">Awaiting review</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            TAB 4: PASSWORD GENERATOR
           ══════════════════════════════════════════════════════════════════ */}
        {currentTab === "generator" && (
          <div className="space-y-6 max-w-3xl mx-auto animate-fadeIn">
            <div className="bg-white dark:bg-vault-card rounded-2xl border border-gray-200 dark:border-vault-border p-6 sm:p-8 shadow-sm space-y-6">
              <div>
                <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100">Enterprise Password Generator</h3>
                <p className="text-xs text-gray-500 mt-1">
                  Generate cryptographically random passwords adhering to company security complexity guidelines.
                </p>
              </div>

              {/* Password Display Box */}
              <div className="relative rounded-2xl bg-gray-50 dark:bg-vault-dark border-2 border-primary-500/30 p-5 flex items-center justify-between gap-4">
                <span className="font-mono text-lg sm:text-2xl font-extrabold text-primary-600 dark:text-primary-400 tracking-wider break-all select-all">
                  {generatedPassword}
                </span>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={generatePassword}
                    className="p-2.5 rounded-xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border hover:bg-gray-100 text-gray-600 dark:text-gray-300 transition-all hover:scale-105"
                    title="Generate new password"
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                  </button>

                  <button
                    onClick={() => copyToClipboard(generatedPassword, "generator")}
                    className="px-4 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-500 text-white font-semibold text-sm shadow-md transition-all flex items-center gap-2 hover:scale-105"
                  >
                    {copiedKey === "generator" ? (
                      <>
                        <svg className="w-4 h-4 text-emerald-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                        Copied!
                      </>
                    ) : (
                      <>
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                        </svg>
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Strength Meter Bar */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-500">Security Strength:</span>
                  <span className={`font-bold ${strengthColors[passwordStrengthScore]?.split(" ")[1]}`}>
                    {strengthLabels[passwordStrengthScore]}
                  </span>
                </div>
                <div className="w-full bg-gray-200 dark:bg-vault-border h-2 rounded-full overflow-hidden flex gap-1">
                  {[0, 1, 2, 3].map((step) => (
                    <div
                      key={step}
                      className={`h-full flex-1 transition-all duration-300 ${
                        passwordStrengthScore > step
                          ? strengthColors[passwordStrengthScore]?.split(" ")[0]
                          : "bg-transparent"
                      }`}
                    />
                  ))}
                </div>
              </div>

              {/* Length Slider Controls */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between text-sm">
                  <label className="font-semibold text-gray-800 dark:text-gray-200">Password Length</label>
                  <span className="px-3 py-1 rounded-lg bg-gray-100 dark:bg-vault-border font-mono font-bold text-primary-600 dark:text-primary-400 text-sm">
                    {genLength} characters
                  </span>
                </div>
                <input
                  type="range"
                  min="8"
                  max="64"
                  value={genLength}
                  onChange={(e) => setGenLength(Number(e.target.value))}
                  className="w-full accent-primary-600 cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-gray-400 font-mono">
                  <span>8 min</span>
                  <span>16 standard</span>
                  <span>32 strong</span>
                  <span>64 max</span>
                </div>
              </div>

              {/* Character Options Checkboxes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                {[
                  { label: "Uppercase (A-Z)", state: includeUpper, setter: setIncludeUpper },
                  { label: "Lowercase (a-z)", state: includeLower, setter: setIncludeLower },
                  { label: "Numbers (0-9)", state: includeNumbers, setter: setIncludeNumbers },
                  { label: "Symbols (!@#$%)", state: includeSymbols, setter: setIncludeSymbols },
                ].map((opt) => (
                  <label
                    key={opt.label}
                    className="flex items-center gap-3 p-3 rounded-xl border border-gray-200 dark:border-vault-border hover:bg-gray-50 dark:hover:bg-vault-border/30 cursor-pointer transition-all"
                  >
                    <input
                      type="checkbox"
                      checked={opt.state}
                      onChange={(e) => opt.setter(e.target.checked)}
                      className="w-4 h-4 rounded text-primary-600 focus:ring-primary-500 cursor-pointer"
                    />
                    <span className="text-xs sm:text-sm font-medium text-gray-700 dark:text-gray-300">{opt.label}</span>
                  </label>
                ))}
              </div>

              {/* Quick Presets */}
              <div className="flex items-center gap-2 pt-2 border-t border-gray-100 dark:border-vault-border">
                <span className="text-xs text-gray-400 mr-2">Presets:</span>
                {[
                  { label: "Standard (16)", len: 16 },
                  { label: "Strong (24)", len: 24 },
                  { label: "High Security (32)", len: 32 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    onClick={() => {
                      setGenLength(preset.len);
                      setIncludeUpper(true);
                      setIncludeLower(true);
                      setIncludeNumbers(true);
                      setIncludeSymbols(true);
                    }}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-vault-border text-gray-700 dark:text-gray-300 hover:bg-primary-500 hover:text-white transition-all"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            TAB 5: EXPIRY ALERTS
           ══════════════════════════════════════════════════════════════════ */}
        {currentTab === "alerts" && (
          <div className="space-y-6 animate-fadeIn">
            <div className="bg-white dark:bg-vault-card rounded-2xl border border-gray-200 dark:border-vault-border p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">Password Expiry & Security Alerts</h3>
                  <p className="text-xs text-gray-500">
                    Credentials requiring password rotation (&gt;90 days old), weak credentials, or compromised records.
                  </p>
                </div>
                <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                  alertingCredentials.length > 0
                    ? "bg-amber-500/10 text-amber-500 border border-amber-500/20"
                    : "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"
                }`}>
                  {alertingCredentials.length} Alerts Active
                </span>
              </div>

              {alertingCredentials.length === 0 ? (
                <div className="py-12 text-center text-sm text-gray-400 space-y-2">
                  <div className="text-3xl">✅</div>
                  <h4 className="font-bold text-gray-800 dark:text-gray-200">All accessible passwords are secure</h4>
                  <p className="text-xs text-gray-400">
                    None of your accessible credentials have expired or flagged security risks.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  {alertingCredentials.map((cred) => {
                    const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
                    const lastRot = cred.lastRotated ? new Date(cred.lastRotated) : new Date(cred.updatedAt || cred.createdAt);
                    const isOld = lastRot < ninetyDaysAgo;
                    const daysAgo = Math.floor((Date.now() - lastRot.getTime()) / (1000 * 60 * 60 * 24));

                    return (
                      <div
                        key={cred._id}
                        className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/5 dark:bg-amber-500/10 space-y-3"
                      >
                        <div className="flex items-start justify-between">
                          <div className="flex items-center gap-2.5">
                            <span className="text-xl">{getCategoryIcon(cred.category)}</span>
                            <div>
                              <h4 className="font-bold text-sm text-gray-900 dark:text-gray-100">{cred.credentialName || cred.siteName}</h4>
                              <p className="text-xs text-gray-500 font-mono">@{cred.username}</p>
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500 text-white">
                            Alert
                          </span>
                        </div>

                        <div className="space-y-1 text-xs">
                          {cred.status === "expired" && (
                            <p className="text-rose-600 dark:text-rose-400 flex items-center gap-1.5 font-bold">
                              <span>🚨</span> Password expired {cred.remainingDays !== null ? `(${Math.abs(cred.remainingDays)} days ago)` : ""}
                            </p>
                          )}
                          {cred.status === "expiring_soon" && (
                            <p className="text-amber-600 dark:text-amber-400 flex items-center gap-1.5 font-bold">
                              <span>⚠️</span> Expires in <strong>{cred.remainingDays} days</strong> ({new Date(cred.passwordExpiresAt).toLocaleDateString()})
                            </p>
                          )}
                          {isOld && !cred.passwordExpiresAt && (
                            <p className="text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                              <span>⚠️</span> Unchanged for <strong>{daysAgo} days</strong> (policy: 90 days max)
                            </p>
                          )}
                          {cred.compromised && (
                            <p className="text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                              <span>🚨</span> Flagged in public breach database
                            </p>
                          )}
                          {cred.passwordStrength !== undefined && cred.passwordStrength <= 1 && (
                            <p className="text-orange-600 dark:text-orange-400 flex items-center gap-1.5">
                              <span>🔒</span> Weak password complexity score
                            </p>
                          )}
                        </div>

                        <div className="pt-2 border-t border-amber-500/20 flex items-center justify-between">
                          <span className="text-[11px] text-gray-400">
                            Last changed: {formatDateTime(lastRot)}
                          </span>
                          <button
                            onClick={() => {
                              setTab("vault");
                              setCredSearch(cred.credentialName || cred.siteName);
                            }}
                            className="text-xs font-semibold text-primary-600 dark:text-primary-400 hover:underline"
                          >
                            View in Vault →
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            TAB 6: MY ACTIVITY LOG
           ══════════════════════════════════════════════════════════════════ */}
        {currentTab === "activity" && (
          <div className="space-y-6 animate-fadeIn">
            <div className="bg-white dark:bg-vault-card rounded-2xl border border-gray-200 dark:border-vault-border p-6 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">Personal Audit History</h3>
                  <p className="text-xs text-gray-500">
                    Immutable log of all your logins, credential views, and access requests.
                  </p>
                </div>
                <select
                  value={activityActionFilter}
                  onChange={(e) => setActivityActionFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl text-xs sm:text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 focus:outline-none"
                >
                  <option value="all">All Actions</option>
                  <option value="LOGIN">Sign In</option>
                  <option value="VIEW_CREDENTIAL">View Credential</option>
                  <option value="ACCESS_REQUESTED">Access Requests</option>
                  <option value="PROFILE_UPDATE">Profile Updates</option>
                  <option value="PASSWORD_CHANGE">Password Changes</option>
                </select>
              </div>

              {filteredActivity.length === 0 ? (
                <div className="py-12 text-center text-sm text-gray-400">
                  No activity found matching the selected action filter.
                </div>
              ) : (
                <div className="divide-y divide-gray-100 dark:divide-vault-border">
                  {filteredActivity.map((log) => (
                    <div key={log._id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-start sm:items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-gray-100 dark:bg-vault-border/50 flex items-center justify-center text-base shrink-0 mt-0.5 sm:mt-0">
                          {log.action?.includes("VIEW") || log.action?.includes("REVEAL")
                            ? "👁️"
                            : log.action?.includes("LOGIN")
                            ? "🚪"
                            : log.action?.includes("REQUEST")
                            ? "📝"
                            : "🔑"}
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                            {log.action?.replace(/_/g, " ")}
                          </p>
                          <p className="text-xs text-gray-500">
                            {log.details || log.credentialId?.credentialName || log.credentialId?.siteName || "Authorized account operation"}
                          </p>
                          {log.ipAddress && (
                            <span className="text-[10px] text-gray-400 font-mono">IP: {log.ipAddress}</span>
                          )}
                        </div>
                      </div>

                      <div className="sm:text-right flex sm:flex-col items-center sm:items-end justify-between gap-1 pl-12 sm:pl-0">
                        <span className="text-xs text-gray-400">{formatDateTime(log.timestamp)}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          log.result === "denied"
                            ? "bg-rose-500/10 text-rose-500 border border-rose-500/20"
                            : "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"
                        }`}>
                          {log.result || "success"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            TAB 7: PROFILE MANAGEMENT
           ══════════════════════════════════════════════════════════════════ */}
        {currentTab === "profile" && (
          <div className="space-y-6 max-w-4xl mx-auto animate-fadeIn">
            {/* Personal Details Form */}
            <div className="bg-white dark:bg-vault-card rounded-2xl border border-gray-200 dark:border-vault-border p-6 sm:p-8 shadow-sm space-y-6">
              <div>
                <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100">Personal Profile Management</h3>
                <p className="text-xs text-gray-500 mt-1">
                  Update your contact information and profile picture. Role and department changes require administrative action.
                </p>
              </div>

              <form onSubmit={handleSaveProfile} className="space-y-5">
                {/* Profile Picture Upload Section */}
                <div className="flex items-center gap-5">
                  {profilePic ? (
                    <img
                      src={profilePic}
                      alt="Profile preview"
                      className="w-20 h-20 rounded-2xl object-cover border-2 border-primary-500/30 shadow-md"
                    />
                  ) : (
                    <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-primary-500 to-indigo-600 flex items-center justify-center text-white text-3xl font-bold shadow-md">
                      {profileName?.charAt(0)?.toUpperCase() || "E"}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleProfilePictureUpload}
                      accept="image/*"
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-gray-100 dark:bg-vault-border hover:bg-gray-200 text-gray-700 dark:text-gray-300 transition-all"
                    >
                      Upload New Photo
                    </button>
                    {profilePic && (
                      <button
                        type="button"
                        onClick={() => setProfilePic(null)}
                        className="ml-2 text-xs text-rose-500 hover:underline"
                      >
                        Remove
                      </button>
                    )}
                    <p className="text-[11px] text-gray-400">PNG, JPG, or WEBP up to 2MB</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Name Input */}
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">Full Name</label>
                    <input
                      type="text"
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      required
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border focus:ring-2 focus:ring-primary-500 focus:outline-none"
                    />
                  </div>

                  {/* Email Input */}
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">Email Address</label>
                    <input
                      type="email"
                      value={profileEmail}
                      onChange={(e) => setProfileEmail(e.target.value)}
                      required
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border focus:ring-2 focus:ring-primary-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Restricted Fields: Role & Department (Read-Only) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-gray-500">Assigned Role</span>
                      <span className="text-[10px] font-bold text-gray-400 uppercase">🔒 Read-Only</span>
                    </div>
                    <p className="text-sm font-bold text-gray-800 dark:text-gray-200">Employee</p>
                    <p className="text-[10px] text-gray-400">Role changes must be approved by an administrator.</p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-gray-500">Assigned Department</span>
                      <span className="text-[10px] font-bold text-gray-400 uppercase">🔒 Read-Only</span>
                    </div>
                    <p className="text-sm font-bold text-gray-800 dark:text-gray-200">{user?.department || "Unassigned"}</p>
                    <p className="text-[10px] text-gray-400">Department assignment is managed by your manager.</p>
                  </div>
                </div>

                <div className="text-right pt-2">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="px-5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-500 text-white font-semibold text-sm shadow-md transition-all disabled:opacity-50"
                  >
                    {savingProfile ? "Saving Profile..." : "Save Profile Changes"}
                  </button>
                </div>
              </form>
            </div>

            {/* Change Password Subsection */}
            <div className="bg-white dark:bg-vault-card rounded-2xl border border-gray-200 dark:border-vault-border p-6 sm:p-8 shadow-sm space-y-6">
              <div>
                <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100">Change Account Password</h3>
                <p className="text-xs text-gray-500 mt-1">
                  Ensure your account password is strong and unique. Minimum 6 characters required.
                </p>
              </div>

              <form onSubmit={handleChangePassword} className="space-y-4">
                {/* Current Password */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">Current Password</label>
                  <div className="relative">
                    <input
                      type={showPassToggles.current ? "text" : "password"}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      required
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border focus:ring-2 focus:ring-primary-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassToggles((p) => ({ ...p, current: !p.current }))}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs"
                    >
                      {showPassToggles.current ? "Hide" : "Show"}
                    </button>
                  </div>
                </div>

                {/* New Password */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">New Password</label>
                  <div className="relative">
                    <input
                      type={showPassToggles.new ? "text" : "password"}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      minLength={6}
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border focus:ring-2 focus:ring-primary-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassToggles((p) => ({ ...p, new: !p.new }))}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs"
                    >
                      {showPassToggles.new ? "Hide" : "Show"}
                    </button>
                  </div>
                </div>

                {/* Confirm Password */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">Confirm New Password</label>
                  <div className="relative">
                    <input
                      type={showPassToggles.confirm ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      minLength={6}
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border focus:ring-2 focus:ring-primary-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassToggles((p) => ({ ...p, confirm: !p.confirm }))}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs"
                    >
                      {showPassToggles.confirm ? "Hide" : "Show"}
                    </button>
                  </div>
                </div>

                <div className="text-right pt-2">
                  <button
                    type="submit"
                    disabled={savingPassword}
                    className="px-5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-500 text-white font-semibold text-sm shadow-md transition-all disabled:opacity-50"
                  >
                    {savingPassword ? "Updating Password..." : "Update Password"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>

      {/* ══════════════════════════════════════════════════════════════════
          MODAL 1: SUBMIT ACCESS REQUEST
         ══════════════════════════════════════════════════════════════════ */}
      {showRequestModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white dark:bg-vault-card rounded-3xl max-w-lg w-full border border-gray-200 dark:border-vault-border shadow-2xl p-6 sm:p-8 space-y-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">Request Credential Access</h3>
                <p className="text-xs text-gray-500">Provide details for administrator review</p>
              </div>
              <button
                onClick={() => setShowRequestModal(false)}
                className="text-gray-400 hover:text-gray-600 text-xl font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateAccessRequest} className="space-y-4">
              {/* Request Type */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">Request Type</label>
                <select
                  value={requestForm.requestType}
                  onChange={(e) => setRequestForm({ ...requestForm, requestType: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border focus:ring-2 focus:ring-primary-500 focus:outline-none"
                >
                  <option value="production_credential">Production Credential</option>
                  <option value="restricted_resource">Restricted Resource</option>
                  <option value="temporary_access">Temporary Elevated Access</option>
                </select>
              </div>

              {/* Category */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">Category</label>
                <select
                  value={requestForm.category}
                  onChange={(e) => setRequestForm({ ...requestForm, category: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border focus:ring-2 focus:ring-primary-500 focus:outline-none"
                >
                  {REQUEST_CATEGORIES.map((cat) => (
                    <option key={cat.value} value={cat.value}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Resource Name */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">Resource / System Name</label>
                <input
                  type="text"
                  placeholder="e.g. AWS Production S3 Bucket, Postgres Read Replica"
                  value={requestForm.resourceName}
                  onChange={(e) => setRequestForm({ ...requestForm, resourceName: e.target.value })}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border focus:ring-2 focus:ring-primary-500 focus:outline-none"
                />
              </div>

              {/* Reason */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">Business Justification</label>
                <textarea
                  placeholder="Explain why you need access to this resource and estimated duration..."
                  value={requestForm.reason}
                  onChange={(e) => setRequestForm({ ...requestForm, reason: e.target.value })}
                  rows={3}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border focus:ring-2 focus:ring-primary-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setShowRequestModal(false)}
                  className="px-4 py-2.5 rounded-xl text-sm font-semibold text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-vault-border transition-all"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingRequest}
                  className="px-5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-500 text-white font-semibold text-sm shadow-md transition-all disabled:opacity-50"
                >
                  {submittingRequest ? "Submitting..." : "Submit Access Request"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════
          MODAL 2: PASSWORD REVEAL OTP VERIFICATION MODAL
         ══════════════════════════════════════════════════════════════════ */}
      {showVerificationModal && pendingCredentialId && (
        <IdentityVerificationModal
          isOpen={showVerificationModal}
          onClose={() => {
            setShowVerificationModal(false);
            setPendingCredentialId(null);
          }}
          onVerificationSuccess={handleVerificationSuccess}
          credentialId={pendingCredentialId}
        />
      )}

      {/* ══════════════════════════════════════════════════════════════════
          MODAL 3: ADD / EDIT CREDENTIAL MODAL
         ══════════════════════════════════════════════════════════════════ */}
      {showAddModal && (
        <AddCredentialModal
          isOpen={showAddModal}
          onClose={() => {
            setShowAddModal(false);
            setEditingCredential(null);
          }}
          editingCredential={editingCredential}
          onSaved={() => {
            setShowAddModal(false);
            setEditingCredential(null);
            fetchData();
            showToast(editingCredential ? "Credential updated!" : "Credential added to vault!", "success");
          }}
        />
      )}

      {/* ══════════════════════════════════════════════════════════════════
          MODAL 4: DELETE CONFIRMATION MODAL
         ══════════════════════════════════════════════════════════════════ */}
      {deleteTarget && (
        <DeleteConfirmModal
          isOpen={!!deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onConfirm={handleDeleteCredential}
          credentialName={deleteTarget.credentialName || deleteTarget.siteName}
          deleting={deleting}
        />
      )}
    </SidebarLayout>
  );
}
