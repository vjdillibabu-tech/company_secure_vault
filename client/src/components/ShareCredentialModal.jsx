import { useState, useEffect } from "react";
import { useAuth } from "../context/AuthContext";
import { getCategoryIcon } from "../config/credentialConfig";

export default function ShareCredentialModal({ isOpen, onClose, credential, onSuccess }) {
  const { api, user } = useAuth();

  const [employees, setEmployees] = useState([]);
  const [existingShares, setExistingShares] = useState([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [permission, setPermission] = useState("request_reveal");
  const [confirmed, setConfirmed] = useState(false);

  const [loadingData, setLoadingData] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  useEffect(() => {
    if (!isOpen || !credential?._id) return;

    let isMounted = true;
    setError("");
    setSuccessMsg("");
    setSelectedEmployeeId("");
    setPermission("request_reveal");
    setConfirmed(false);
    setLoadingData(true);

    const loadData = async () => {
      try {
        const [empRes, sharesRes] = await Promise.allSettled([
          api.get("/credentials/shareable-employees"),
          api.get(`/credentials/${credential._id}/shares`),
        ]);

        if (!isMounted) return;

        if (empRes.status === "fulfilled") {
          setEmployees(empRes.value.data.employees || []);
        } else {
          setError(empRes.reason?.response?.data?.message || "Failed to load shareable employees.");
        }

        if (sharesRes.status === "fulfilled") {
          setExistingShares(sharesRes.value.data.shares || []);
        }
      } catch (err) {
        if (isMounted) {
          setError("Failed to load sharing options.");
        }
      } finally {
        if (isMounted) setLoadingData(false);
      }
    };

    loadData();

    return () => {
      isMounted = false;
    };
  }, [isOpen, credential?._id, api]);

  if (!isOpen || !credential) return null;

  const credentialName = credential.credentialName || credential.siteName || "Credential";
  const selectedEmployee = employees.find((e) => e._id === selectedEmployeeId);

  // Check if selected employee already has an active share
  const activeShareForSelected = existingShares.find(
    (s) => (s.sharedWithUserId?._id || s.sharedWithUserId) === selectedEmployeeId && s.status === "active"
  );

  const handleShareSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");

    if (!selectedEmployeeId) {
      setError("Please select an employee to share with.");
      return;
    }

    if (!confirmed) {
      setError("Please review and confirm access before granting sharing permissions.");
      return;
    }

    if (activeShareForSelected) {
      setError(`This credential is already actively shared with ${selectedEmployee?.name}.`);
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.post(`/credentials/${credential._id}/share`, {
        employeeId: selectedEmployeeId,
        permission,
      });

      setSuccessMsg(res.data.message || `Successfully shared with ${selectedEmployee?.name}!`);

      // Refresh shares
      const sharesRes = await api.get(`/credentials/${credential._id}/shares`);
      setExistingShares(sharesRes.data.shares || []);

      setSelectedEmployeeId("");
      setConfirmed(false);

      if (onSuccess) {
        onSuccess();
      }
    } catch (err) {
      setError(err.response?.data?.message || "Failed to share credential.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
      <div className="relative w-full max-w-2xl bg-white dark:bg-vault-card rounded-2xl border border-gray-200 dark:border-vault-border shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-gray-200 dark:border-vault-border bg-gray-50/50 dark:bg-vault-dark/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary-500/10 border border-primary-500/20 text-primary-500 flex items-center justify-center text-lg">
              {getCategoryIcon(credential.category)}
            </div>
            <div>
              <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
                Share Credential
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Grant secure, password-less access to an employee
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-vault-border/50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
            aria-label="Close share dialog"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {/* Credential Summary Banner */}
          <div className="p-4 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <span className="text-gray-400 block font-medium">Target Credential</span>
              <span className="font-bold text-sm text-gray-900 dark:text-gray-100">{credentialName}</span>
            </div>
            <div>
              <span className="text-gray-400 block font-medium">Username</span>
              <span className="font-mono text-gray-700 dark:text-gray-300">{credential.username}</span>
            </div>
            <div>
              <span className="text-gray-400 block font-medium">Department</span>
              <span className="font-semibold text-primary-600 dark:text-primary-400">
                {credential.department || "Company-wide"}
              </span>
            </div>
            <div>
              <span className="text-gray-400 block font-medium">Security</span>
              <span className="font-semibold text-emerald-500">AES-256-GCM</span>
            </div>
          </div>

          {/* Feedback Messages */}
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-medium flex items-center gap-2">
              <span>⚠️</span>
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-medium flex items-center gap-2">
              <span>✓</span>
              <span>{successMsg}</span>
            </div>
          )}

          {/* Sharing Form */}
          <form onSubmit={handleShareSubmit} className="space-y-5">
            {/* 1. Employee Selection */}
            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-2">
                1. Select Active Employee *
              </label>

              {loadingData ? (
                <div className="py-4 text-center text-xs text-gray-400 animate-pulse">
                  Loading permitted employees...
                </div>
              ) : employees.length === 0 ? (
                <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 text-xs">
                  No active employees found {user?.role === "manager" ? `in your assigned department (${user?.department || "Unassigned"})` : "in the system"}.
                </div>
              ) : (
                <select
                  value={selectedEmployeeId}
                  onChange={(e) => {
                    setSelectedEmployeeId(e.target.value);
                    setError("");
                  }}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-primary-500 focus:outline-none"
                >
                  <option value="">-- Choose an active employee --</option>
                  {employees.map((emp) => {
                    const isAlreadyActive = existingShares.some(
                      (s) => (s.sharedWithUserId?._id || s.sharedWithUserId) === emp._id && s.status === "active"
                    );
                    return (
                      <option key={emp._id} value={emp._id} disabled={isAlreadyActive}>
                        {emp.name} ({emp.email}) — Dept: {emp.department || "General"} {isAlreadyActive ? "• [Already Shared]" : ""}
                      </option>
                    );
                  })}
                </select>
              )}
            </div>

            {/* Selected Employee Preview Pill */}
            {selectedEmployee && (
              <div className="p-3 rounded-xl bg-primary-500/5 border border-primary-500/15 flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold text-gray-900 dark:text-gray-100">{selectedEmployee.name}</span>
                  <span className="text-gray-500 ml-2">({selectedEmployee.email})</span>
                </div>
                <span className="px-2 py-0.5 rounded-md bg-primary-500/10 text-primary-600 dark:text-primary-400 font-semibold text-[11px]">
                  Dept: {selectedEmployee.department || "General"}
                </span>
              </div>
            )}

            {/* 2. Sharing Permission Selection */}
            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-2">
                2. Sharing Permission *
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Option 1: Request Password Reveal (OTP) */}
                <label
                  className={`p-3.5 rounded-xl border cursor-pointer transition-all flex flex-col justify-between ${
                    permission === "request_reveal"
                      ? "border-primary-500 bg-primary-500/5 ring-1 ring-primary-500"
                      : "border-gray-200 dark:border-vault-border hover:bg-gray-50 dark:hover:bg-vault-dark"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="radio"
                      name="permission"
                      value="request_reveal"
                      checked={permission === "request_reveal"}
                      onChange={(e) => setPermission(e.target.value)}
                      className="mt-0.5 text-primary-600 focus:ring-primary-500"
                    />
                    <div>
                      <span className="font-bold text-xs text-gray-900 dark:text-gray-100 block">
                        Request Reveal (OTP)
                      </span>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1 leading-relaxed">
                        Employee can view details and request password reveal through the standard approval + 2FA OTP workflow.
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold mt-2 pl-6">
                    🔐 Standard Workflow
                  </span>
                </label>

                {/* Option 2: View Details Only */}
                <label
                  className={`p-3.5 rounded-xl border cursor-pointer transition-all flex flex-col justify-between ${
                    permission === "view_details"
                      ? "border-primary-500 bg-primary-500/5 ring-1 ring-primary-500"
                      : "border-gray-200 dark:border-vault-border hover:bg-gray-50 dark:hover:bg-vault-dark"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="radio"
                      name="permission"
                      value="view_details"
                      checked={permission === "view_details"}
                      onChange={(e) => setPermission(e.target.value)}
                      className="mt-0.5 text-primary-600 focus:ring-primary-500"
                    />
                    <div>
                      <span className="font-bold text-xs text-gray-900 dark:text-gray-100 block">
                        View Details Only
                      </span>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1 leading-relaxed">
                        Employee can view metadata, username, and site URL, but is strictly blocked from revealing or copying the password.
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold mt-2 pl-6">
                    👁️ View-Only Mode
                  </span>
                </label>
              </div>
            </div>

            {/* 3. Confirmation Step */}
            <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border space-y-2">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  className="mt-0.5 rounded text-primary-600 focus:ring-primary-500"
                />
                <span className="text-xs text-gray-700 dark:text-gray-300 font-medium leading-relaxed">
                  I confirm granting credential access to{" "}
                  <strong>{selectedEmployee ? selectedEmployee.name : "the selected employee"}</strong>. The actual password is never transmitted or copied directly.
                </span>
              </label>
              <p className="text-[11px] text-gray-400 pl-6">
                All sharing events are permanently recorded in the immutable company audit log.
              </p>
            </div>

            {/* Submit Button */}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-vault-dark border border-gray-200 dark:border-vault-border transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !selectedEmployeeId || !confirmed}
                className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-primary-600 hover:bg-primary-500 text-white shadow-md shadow-primary-600/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {submitting ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Sharing...</span>
                  </>
                ) : (
                  <>
                    <span>🤝</span>
                    <span>Grant Credential Access</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Existing Shares History Section */}
          <div className="pt-4 border-t border-gray-200 dark:border-vault-border space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                Current Access & Shares ({existingShares.length})
              </h4>
              <span className="text-[11px] text-gray-400">
                {existingShares.filter((s) => s.status === "active").length} active
              </span>
            </div>

            {existingShares.length === 0 ? (
              <p className="text-xs text-gray-400 py-2 italic">
                This credential has not yet been shared with any specific employee.
              </p>
            ) : (
              <div className="rounded-xl border border-gray-200 dark:border-vault-border overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-gray-50 dark:bg-vault-dark border-b border-gray-200 dark:border-vault-border text-gray-500 font-semibold">
                    <tr>
                      <th className="py-2.5 px-3">Employee</th>
                      <th className="py-2.5 px-3">Department</th>
                      <th className="py-2.5 px-3">Permission</th>
                      <th className="py-2.5 px-3">Shared By</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-vault-border/50">
                    {existingShares.map((s) => (
                      <tr key={s._id} className="hover:bg-gray-50/50 dark:hover:bg-vault-border/20">
                        <td className="py-2.5 px-3 font-medium text-gray-900 dark:text-gray-100">
                          {s.sharedWithUserId?.name || "Employee"}
                          <span className="text-[11px] text-gray-400 block font-normal">
                            {s.sharedWithUserId?.email}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-gray-500">
                          {s.sharedWithUserId?.department || s.department || "General"}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              s.permission === "request_reveal"
                                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                            }`}
                          >
                            {s.permission === "request_reveal" ? "Can Reveal (OTP)" : "View Details"}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-gray-400 text-[11px]">
                          {s.sharedByUserId?.name || "Admin"} • {new Date(s.createdAt).toLocaleDateString()}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              s.status === "active"
                                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                                : "bg-gray-500/10 text-gray-400 border border-gray-500/20"
                            }`}
                          >
                            {s.status === "active" ? "Active" : "Revoked"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
