import { useState, useEffect, useCallback, useMemo } from "react";
import { useAuth } from "../context/AuthContext";

export default function AdminSessionsSection({ userRole, userDepartment }) {
  const { api } = useAuth();
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState({ show: false, message: "", type: "success" });

  // Filters & Search
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [departmentFilter, setDepartmentFilter] = useState("all");

  // Modal states
  const [revokeModal, setRevokeModal] = useState({
    show: false,
    session: null,
    reason: "Administrative revocation",
  });

  const [revokeAllModal, setRevokeAllModal] = useState({
    show: false,
    user: null,
    reason: "Administrative account security revocation",
  });

  const showToast = (message, type = "success") => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast({ show: false, message: "", type: "success" }), 4000);
  };

  const fetchAdminSessions = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const res = await api.get("/auth/admin/sessions");
      if (res.data?.success || Array.isArray(res.data?.sessions)) {
        setSessions(res.data.sessions || []);
      }
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load company sessions.");
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    fetchAdminSessions();
  }, [fetchAdminSessions]);

  // Derived metrics
  const metrics = useMemo(() => {
    const active = sessions.filter((s) => s.status === "ACTIVE");
    const uniqueUsers = new Set(active.map((s) => s.userId?._id || s.userId)).size;
    const past24h = Date.now() - 24 * 60 * 60 * 1000;
    const newDeviceLogins24h = sessions.filter(
      (s) => s.isNewDevice && new Date(s.loginAt).getTime() > past24h
    ).length;

    return {
      totalActive: active.length,
      uniqueUsersOnline: uniqueUsers,
      newDeviceLogins24h,
    };
  }, [sessions]);

  // Unique departments for filter
  const departmentsList = useMemo(() => {
    const depts = new Set();
    sessions.forEach((s) => {
      const dName = s.userId?.department?.name || s.userId?.department;
      if (dName) depts.add(dName);
    });
    return Array.from(depts);
  }, [sessions]);

  // Filtered sessions
  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      // Status filter
      if (statusFilter !== "all" && s.status !== statusFilter) return false;

      // Role filter
      const uRole = (s.userId?.role || "").toLowerCase();
      if (roleFilter !== "all" && uRole !== roleFilter.toLowerCase()) return false;

      // Department filter
      const dName = s.userId?.department?.name || s.userId?.department || "";
      if (departmentFilter !== "all" && dName !== departmentFilter) return false;

      // Search term
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        const userName = (s.userId?.name || "").toLowerCase();
        const userEmail = (s.userId?.email || "").toLowerCase();
        const ip = (s.ipAddress || "").toLowerCase();
        const browser = (s.browser || "").toLowerCase();
        const os = (s.os || "").toLowerCase();
        const device = (s.device || "").toLowerCase();
        const matches =
          userName.includes(term) ||
          userEmail.includes(term) ||
          ip.includes(term) ||
          browser.includes(term) ||
          os.includes(term) ||
          device.includes(term);
        if (!matches) return false;
      }

      return true;
    });
  }, [sessions, statusFilter, roleFilter, departmentFilter, searchTerm]);

  // Actions
  const handleRevokeSession = async () => {
    if (!revokeModal.session) return;
    try {
      setActionLoading(true);
      const res = await api.post(`/auth/admin/sessions/${revokeModal.session.sessionId}/revoke`, {
        reason: revokeModal.reason || "Administrative revocation",
      });
      if (res.data?.success) {
        showToast("Session successfully revoked.");
        fetchAdminSessions();
      }
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to revoke session.", "error");
    } finally {
      setActionLoading(false);
      setRevokeModal({ show: false, session: null, reason: "Administrative revocation" });
    }
  };

  const handleRevokeAllForUser = async () => {
    if (!revokeAllModal.user) return;
    try {
      setActionLoading(true);
      // Revoke all active sessions for this user one by one
      const targetUserId = revokeAllModal.user._id || revokeAllModal.user;
      const userActiveSessions = sessions.filter(
        (s) =>
          (s.userId?._id === targetUserId || s.userId === targetUserId) &&
          s.status === "ACTIVE"
      );

      for (const s of userActiveSessions) {
        await api.post(`/auth/admin/sessions/${s.sessionId}/revoke`, {
          reason: revokeAllModal.reason || "Administrative account lockdown",
        });
      }

      showToast(`Revoked ${userActiveSessions.length} active sessions for user.`);
      fetchAdminSessions();
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to revoke user sessions.", "error");
    } finally {
      setActionLoading(false);
      setRevokeAllModal({ show: false, user: null, reason: "" });
    }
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

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toast.show && (
        <div
          className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl shadow-lg border text-sm flex items-center gap-2 animate-bounce ${
            toast.type === "error"
              ? "bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400"
              : "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
          }`}
        >
          <span>{toast.type === "error" ? "⚠️" : "✅"}</span>
          <span>{toast.message}</span>
        </div>
      )}

      {/* Role Notice for Manager */}
      {userRole === "manager" && (
        <div className="p-4 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400 text-xs flex items-center gap-2">
          <span>ℹ️</span>
          <span>
            Department Scope: Displaying and managing sessions for employees in your department.
          </span>
        </div>
      )}

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center text-2xl shrink-0">
            🟢
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">Total Active Sessions</p>
            <h3 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mt-0.5">
              {metrics.totalActive}
            </h3>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-primary-500/10 text-primary-500 flex items-center justify-center text-2xl shrink-0">
            👥
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">Unique Users Online</p>
            <h3 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mt-0.5">
              {metrics.uniqueUsersOnline}
            </h3>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center text-2xl shrink-0">
            🛡️
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">New Devices (24h)</p>
            <h3 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mt-0.5">
              {metrics.newDeviceLogins24h}
            </h3>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="p-4 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm flex flex-col md:flex-row items-center gap-4 justify-between">
        <div className="relative w-full md:w-80">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by user, email, IP, browser..."
            className="w-full pl-9 pr-4 py-2 text-xs rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-primary-500"
          />
          <span className="absolute left-3 top-2.5 text-xs text-gray-400">🔍</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          {/* Status filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="ACTIVE">Active Only</option>
            <option value="REVOKED">Revoked Only</option>
            <option value="EXPIRED">Expired Only</option>
          </select>

          {/* Role filter */}
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 focus:outline-none"
          >
            <option value="all">All Roles</option>
            <option value="admin">Admins</option>
            <option value="manager">Managers</option>
            <option value="employee">Employees</option>
          </select>

          {/* Department filter */}
          {departmentsList.length > 0 && (
            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 focus:outline-none"
            >
              <option value="all">All Departments</option>
              {departmentsList.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={fetchAdminSessions}
            disabled={loading}
            className="p-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-vault-dark transition-all disabled:opacity-50"
            title="Refresh session list"
          >
            🔄
          </button>
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-sm">
          {error}
        </div>
      )}

      {/* Sessions Table */}
      <div className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-gray-50 dark:bg-vault-dark/50 border-b border-gray-200 dark:border-vault-border text-gray-500 dark:text-gray-400 font-semibold uppercase tracking-wider">
              <tr>
                <th className="px-5 py-3.5">User</th>
                <th className="px-5 py-3.5">Device & Environment</th>
                <th className="px-5 py-3.5">IP Address</th>
                <th className="px-5 py-3.5">Activity Timing</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-vault-border/50">
              {loading && sessions.length === 0 ? (
                <tr>
                  <td colSpan="6" className="py-12 text-center text-gray-400">
                    <div className="w-6 h-6 border-2 border-primary-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                    Loading session audit records...
                  </td>
                </tr>
              ) : filteredSessions.length === 0 ? (
                <tr>
                  <td colSpan="6" className="py-12 text-center text-gray-400">
                    <p className="text-3xl mb-2">💻</p>
                    <p className="font-semibold text-sm">
                      {sessions.length === 0
                        ? userRole === "manager"
                          ? "No active sessions found for your department."
                          : "No active sessions currently recorded."
                        : "No sessions match the selected filters."}
                    </p>
                    <p className="text-xs text-gray-400 mt-1">
                      {sessions.length === 0
                        ? "Active employee logins and authenticated devices will appear here."
                        : "Try adjusting your search query, status, or role filter."}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredSessions.map((sess) => {
                  const isActive = sess.status === "ACTIVE";
                  const userObj = sess.userId || {};
                  return (
                    <tr
                      key={sess.sessionId}
                      className="hover:bg-gray-50/60 dark:hover:bg-vault-dark/30 transition-colors"
                    >
                      {/* User Info */}
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-primary-500/10 text-primary-600 dark:text-primary-400 font-bold flex items-center justify-center shrink-0 uppercase">
                            {userObj.name ? userObj.name.charAt(0) : "U"}
                          </div>
                          <div>
                            <div className="font-semibold text-gray-900 dark:text-gray-100">
                              {userObj.name || "Unknown User"}
                            </div>
                            <div className="text-[11px] text-gray-500 dark:text-gray-400">
                              {userObj.email || "No email"}
                            </div>
                            <div className="flex items-center gap-1.5 mt-1">
                              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold uppercase tracking-wider bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                                {userObj.role || "employee"}
                              </span>
                              {userObj.department?.name && (
                                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-semibold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                                  {userObj.department.name}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Device & OS */}
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <span className="text-base">{getDeviceIcon(sess.device)}</span>
                          <div>
                            <div className="font-medium text-gray-800 dark:text-gray-200">
                              {sess.browser || "Unknown Browser"}
                            </div>
                            <div className="text-[11px] text-gray-500 dark:text-gray-400">
                              {sess.os || "Unknown OS"} • {sess.device || "Desktop"}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* IP */}
                      <td className="px-5 py-4 font-mono text-gray-600 dark:text-gray-300">
                        {sess.ipAddress || "Unknown"}
                      </td>

                      {/* Activity Timing */}
                      <td className="px-5 py-4">
                        <div className="text-[11px] space-y-0.5 text-gray-500 dark:text-gray-400">
                          <div>
                            Login:{" "}
                            <span className="text-gray-800 dark:text-gray-200">
                              {sess.loginAt
                                ? new Date(sess.loginAt).toLocaleString([], {
                                    month: "short",
                                    day: "numeric",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })
                                : "N/A"}
                            </span>
                          </div>
                          <div>
                            Active:{" "}
                            <span className="text-gray-800 dark:text-gray-200">
                              {sess.lastActiveAt
                                ? new Date(sess.lastActiveAt).toLocaleTimeString([], {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })
                                : "N/A"}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Status Badges */}
                      <td className="px-5 py-4">
                        <div className="flex flex-col gap-1 items-start">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                              sess.status === "ACTIVE"
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                                : sess.status === "REVOKED"
                                ? "bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30"
                                : "bg-gray-500/15 text-gray-500 dark:text-gray-400 border-gray-500/30"
                            }`}
                          >
                            {sess.status}
                          </span>
                          {sess.isNewDevice && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                              New Device
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="px-5 py-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {isActive && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setRevokeModal({
                                    show: true,
                                    session: sess,
                                    reason: "Administrative revocation",
                                  })
                                }
                                disabled={actionLoading}
                                className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20 hover:bg-red-500/20 transition-all"
                              >
                                Revoke
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setRevokeAllModal({
                                    show: true,
                                    user: userObj,
                                    reason: "Administrative account lockdown",
                                  })
                                }
                                disabled={actionLoading}
                                className="px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-gray-200 dark:border-vault-border text-gray-600 dark:text-gray-300 hover:bg-red-500/10 hover:text-red-600 hover:border-red-500/20 transition-all"
                                title="Revoke all active sessions for this user"
                              >
                                Lock User
                              </button>
                            </>
                          )}
                          {!isActive && (
                            <span className="text-[11px] text-gray-400 italic">
                              {sess.revokedReason || "Terminated"}
                            </span>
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

      {/* Revoke Single Session Modal */}
      {revokeModal.show && revokeModal.session && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl p-6 max-w-md w-full shadow-2xl max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">
              Revoke User Session
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
              Are you sure you want to revoke the session on{" "}
              <strong className="text-gray-800 dark:text-gray-200">
                {revokeModal.session.browser} ({revokeModal.session.os})
              </strong>{" "}
              for{" "}
              <strong className="text-gray-800 dark:text-gray-200">
                {revokeModal.session.userId?.name || "this user"}
              </strong>
              ? Their access token will be invalidated immediately.
            </p>

            <div className="mt-4">
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                Revocation Reason (Logged to Audit Trail)
              </label>
              <input
                type="text"
                value={revokeModal.reason}
                onChange={(e) =>
                  setRevokeModal((prev) => ({ ...prev, reason: e.target.value }))
                }
                placeholder="Reason for revocation..."
                className="w-full px-3 py-2 text-xs rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() =>
                  setRevokeModal({ show: false, session: null, reason: "" })
                }
                disabled={actionLoading}
                className="px-4 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-vault-dark transition-all"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRevokeSession}
                disabled={actionLoading}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-red-600 text-white hover:bg-red-500 transition-all shadow-sm flex items-center gap-2"
              >
                {actionLoading && (
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                )}
                Confirm Revocation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Revoke All for User Modal */}
      {revokeAllModal.show && revokeAllModal.user && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border rounded-2xl p-6 max-w-md w-full shadow-2xl max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">
              Lockdown User: Revoke All Sessions
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
              Are you sure you want to terminate <strong>ALL active sessions</strong> for{" "}
              <strong className="text-gray-800 dark:text-gray-200">
                {revokeAllModal.user.name} ({revokeAllModal.user.email})
              </strong>
              ? This user will be immediately logged out across all devices and browsers.
            </p>

            <div className="mt-4">
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                Lockdown Reason (Logged to Audit Trail)
              </label>
              <input
                type="text"
                value={revokeAllModal.reason}
                onChange={(e) =>
                  setRevokeAllModal((prev) => ({ ...prev, reason: e.target.value }))
                }
                placeholder="Reason for lockdown..."
                className="w-full px-3 py-2 text-xs rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() =>
                  setRevokeAllModal({ show: false, user: null, reason: "" })
                }
                disabled={actionLoading}
                className="px-4 py-2 text-xs font-semibold rounded-xl border border-gray-200 dark:border-vault-border text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-vault-dark transition-all"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRevokeAllForUser}
                disabled={actionLoading}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-red-600 text-white hover:bg-red-500 transition-all shadow-sm flex items-center gap-2"
              >
                {actionLoading && (
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                )}
                Lockdown All Sessions
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
