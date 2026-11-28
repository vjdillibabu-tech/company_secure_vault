import { useState, useEffect, useCallback } from "react";
import { useAuth } from "../context/AuthContext";

export default function ActiveSessionsSection() {
  const { api, logout } = useAuth();
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState({ show: false, message: "", type: "success" });

  // Confirmation modals
  const [confirmModal, setConfirmModal] = useState({
    show: false,
    type: "", // "single" | "others" | "all"
    session: null,
    title: "",
    message: "",
  });

  const showToast = (message, type = "success") => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast({ show: false, message: "", type: "success" }), 4000);
  };

  const fetchSessions = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const res = await api.get("/auth/sessions");
      if (res.data?.success) {
        setSessions(res.data.sessions || []);
      }
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load active sessions.");
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  const handleRevokeSingle = async (session) => {
    try {
      setActionLoading(true);
      const res = await api.post(`/auth/sessions/${session.sessionId}/revoke`, {
        reason: "User requested session revocation",
      });
      if (res.data?.success) {
        if (session.isCurrent) {
          showToast("Current session revoked. Logging out...", "info");
          setTimeout(() => logout(), 1200);
        } else {
          showToast("Session successfully revoked.");
          fetchSessions();
        }
      }
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to revoke session.", "error");
    } finally {
      setActionLoading(false);
      setConfirmModal({ show: false, type: "", session: null, title: "", message: "" });
    }
  };

  const handleRevokeOthers = async () => {
    try {
      setActionLoading(true);
      const res = await api.post("/auth/sessions/revoke-others", {
        reason: "User logged out all other devices",
      });
      if (res.data?.success) {
        showToast(res.data.message || "All other sessions have been logged out.");
        fetchSessions();
      }
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to revoke other sessions.", "error");
    } finally {
      setActionLoading(false);
      setConfirmModal({ show: false, type: "", session: null, title: "", message: "" });
    }
  };

  const handleRevokeAll = async () => {
    try {
      setActionLoading(true);
      const res = await api.post("/auth/sessions/revoke-all", {
        reason: "User logged out all devices",
      });
      if (res.data?.success) {
        showToast("All devices logged out. Signing out...", "info");
        setTimeout(() => logout(), 1000);
      }
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to revoke all sessions.", "error");
    } finally {
      setActionLoading(false);
      setConfirmModal({ show: false, type: "", session: null, title: "", message: "" });
    }
  };

  const openSingleConfirm = (session) => {
    setConfirmModal({
      show: true,
      type: "single",
      session,
      title: session.isCurrent ? "Log Out of This Device?" : "Revoke Session?",
      message: session.isCurrent
        ? "This is your current active session. Revoking it will immediately log you out of this browser."
        : `Are you sure you want to log out the session on ${session.browser} (${session.os})? This device will be disconnected immediately.`,
    });
  };

  const openOthersConfirm = () => {
    setConfirmModal({
      show: true,
      type: "others",
      session: null,
      title: "Log Out All Other Devices?",
      message:
        "This will revoke all active sessions across phones, tablets, or other computers except for this browser.",
    });
  };

  const openAllConfirm = () => {
    setConfirmModal({
      show: true,
      type: "all",
      session: null,
      title: "Log Out Everywhere?",
      message:
        "This will immediately invalidate ALL active sessions, including your current device. You will need to log in again.",
    });
  };

  const getDeviceIcon = (device) => {
    switch (device?.toLowerCase()) {
      case "mobile":
        return "📱";
      case "tablet":
        return "📟";
      default:
        return "💻";
    }
  };

  const activeSessions = sessions.filter((s) => s.status === "ACTIVE");
  const otherActiveSessions = activeSessions.filter((s) => !s.isCurrent);

  return (
    <div className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl p-6 shadow-sm mt-8">
      {/* Toast Notification */}
      {toast.show && (
        <div
          className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl shadow-lg border text-sm flex items-center gap-2 animate-bounce ${
            toast.type === "error"
              ? "bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400"
              : toast.type === "info"
              ? "bg-blue-500/10 border-blue-500/30 text-blue-600 dark:text-blue-400"
              : "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
          }`}
        >
          <span>{toast.type === "error" ? "⚠️" : toast.type === "info" ? "ℹ️" : "✅"}</span>
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-gray-100 dark:border-vault-border/60">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">
              Active Sessions & Devices
            </h2>
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-primary-500/10 text-primary-600 dark:text-primary-400 border border-primary-500/20">
              {activeSessions.length} Active
            </span>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            Manage and monitor your currently authenticated devices and active browser sessions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchSessions}
            disabled={loading}
            className="p-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-vault-dark transition-all disabled:opacity-50"
            title="Refresh session list"
          >
            🔄
          </button>
          {otherActiveSessions.length > 0 && (
            <button
              type="button"
              onClick={openOthersConfirm}
              disabled={actionLoading}
              className="px-3 py-2 text-xs font-semibold rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 hover:bg-amber-500/20 transition-all disabled:opacity-50"
            >
              Log Out Other Devices
            </button>
          )}
          {activeSessions.length > 0 && (
            <button
              type="button"
              onClick={openAllConfirm}
              disabled={actionLoading}
              className="px-3 py-2 text-xs font-semibold rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20 hover:bg-red-500/20 transition-all disabled:opacity-50"
            >
              Log Out All Devices
            </button>
          )}
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="mt-4 p-3 rounded-xl text-sm bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400">
          {error}
        </div>
      )}

      {/* Sessions List */}
      <div className="mt-6 space-y-4">
        {loading && sessions.length === 0 ? (
          <div className="flex items-center justify-center py-10">
            <div className="w-6 h-6 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
            <span className="ml-3 text-xs text-gray-400">Loading your sessions...</span>
          </div>
        ) : sessions.length === 0 ? (
          <p className="text-center text-sm text-gray-400 py-8">No active sessions found.</p>
        ) : (
          sessions.map((sess) => {
            const isActive = sess.status === "ACTIVE";
            return (
              <div
                key={sess.sessionId}
                className={`flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl border transition-all gap-4 ${
                  sess.isCurrent
                    ? "bg-primary-500/5 dark:bg-primary-500/10 border-primary-500/30"
                    : isActive
                    ? "bg-gray-50 dark:bg-vault-dark/40 border-gray-200 dark:border-vault-border/50"
                    : "bg-gray-100/50 dark:bg-vault-dark/20 border-gray-200 dark:border-vault-border/30 opacity-60"
                }`}
              >
                <div className="flex items-start sm:items-center gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-gray-200 dark:bg-vault-border/40 flex items-center justify-center text-xl shrink-0">
                    {getDeviceIcon(sess.device)}
                  </div>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                        {sess.browser || "Unknown Browser"} on {sess.os || "Unknown OS"}
                      </span>
                      {sess.isCurrent && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                          Current Device
                        </span>
                      )}
                      {sess.isNewDevice && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                          New Device Login
                        </span>
                      )}
                      {!isActive && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-500/15 text-gray-500 dark:text-gray-400 border border-gray-500/30">
                          {sess.status}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
                      <span>IP: <span className="font-mono">{sess.ipAddress || "Unknown"}</span></span>
                      <span>
                        Signed in: {sess.loginAt ? new Date(sess.loginAt).toLocaleDateString() + " " + new Date(sess.loginAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "N/A"}
                      </span>
                      <span>
                        Last active: {sess.lastActiveAt ? new Date(sess.lastActiveAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "N/A"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end">
                  {isActive && (
                    <button
                      type="button"
                      onClick={() => openSingleConfirm(sess)}
                      disabled={actionLoading}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all ${
                        sess.isCurrent
                          ? "border-red-500/20 text-red-600 dark:text-red-400 hover:bg-red-500/10"
                          : "border-gray-300 dark:border-vault-border text-gray-700 dark:text-gray-300 hover:bg-red-500/10 hover:text-red-600 hover:border-red-500/20"
                      }`}
                    >
                      {sess.isCurrent ? "Log Out" : "Revoke"}
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Confirmation Modal */}
      {confirmModal.show && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl p-6 max-w-md w-full shadow-2xl max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">
              {confirmModal.title}
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-2 leading-relaxed">
              {confirmModal.message}
            </p>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmModal({ show: false, type: "", session: null, title: "", message: "" })}
                disabled={actionLoading}
                className="px-4 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-vault-dark transition-all"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirmModal.type === "single") {
                    handleRevokeSingle(confirmModal.session);
                  } else if (confirmModal.type === "others") {
                    handleRevokeOthers();
                  } else if (confirmModal.type === "all") {
                    handleRevokeAll();
                  }
                }}
                disabled={actionLoading}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-red-600 text-white hover:bg-red-500 transition-all shadow-sm flex items-center gap-2"
              >
                {actionLoading && <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />}
                Confirm Log Out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
