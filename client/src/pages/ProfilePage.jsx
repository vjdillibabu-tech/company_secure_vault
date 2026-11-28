import { useState, useEffect, useRef } from "react";
import { useAuth } from "../context/AuthContext";
import SidebarLayout from "../components/SidebarLayout";
import { EyeIcon } from "../components/EyeIcon";
import { EyeSlashIcon } from "../components/EyeSlashIcon";
import PasswordStrengthMeter from "../components/PasswordStrengthMeter";
import CompanyVaultLogo from "../components/CompanyVaultLogo";
import { getRoleDisplay } from "../config/credentialConfig";

function ProfilePage() {
  const { user, api, updateUser } = useAuth();
  const fileInputRef = useRef(null);

  // Profile form state
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [profilePicture, setProfilePicture] = useState(null);
  const [originalData, setOriginalData] = useState({});

  // Password form state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");

  // UI state
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [profileMessage, setProfileMessage] = useState({ type: "", text: "" });
  const [passwordMessage, setPasswordMessage] = useState({ type: "", text: "" });

  // Password visibility state
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Fetch profile on mount
  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const res = await api.get("/auth/me");
        const u = res.data.user;
        setName(u.name || "");
        setEmail(u.email || "");
        setProfilePicture(u.profilePicture || null);
        setOriginalData({
          name: u.name || "",
          email: u.email || "",
          profilePicture: u.profilePicture || null,
        });
      } catch {
        setProfileMessage({ type: "error", text: "Failed to load profile details." });
      } finally {
        setLoadingProfile(false);
      }
    };
    fetchProfile();
  }, [api]);

  const profileChanged =
    name !== originalData.name ||
    email !== originalData.email ||
    profilePicture !== originalData.profilePicture;

  const passwordFormValid =
    Boolean(currentPassword) &&
    Boolean(newPassword) &&
    Boolean(confirmNewPassword) &&
    newPassword === confirmNewPassword &&
    newPassword.length >= 6;

  const handlePictureUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Limit to 4MB
    if (file.size > 4 * 1024 * 1024) {
      setProfileMessage({ type: "error", text: "Profile image must be smaller than 4MB." });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setProfilePicture(reader.result);
      setProfileMessage({ type: "", text: "" });
    };
    reader.readAsDataURL(file);
  };

  const handleRemovePicture = () => {
    setProfilePicture(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleDiscardProfileChanges = () => {
    setName(originalData.name || "");
    setEmail(originalData.email || "");
    setProfilePicture(originalData.profilePicture || null);
    setProfileMessage({ type: "", text: "" });
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMessage({ type: "", text: "" });

    try {
      const res = await api.put("/auth/profile", { name, email, profilePicture });
      const u = res.data.user;
      setOriginalData({
        name: u.name,
        email: u.email,
        profilePicture: u.profilePicture || null,
      });
      updateUser(u);
      setProfileMessage({ type: "success", text: "Profile details updated successfully." });
    } catch (err) {
      setProfileMessage({
        type: "error",
        text: err.response?.data?.message || "Failed to update profile.",
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (newPassword !== confirmNewPassword) {
      setPasswordMessage({ type: "error", text: "New passwords do not match." });
      return;
    }
    if (newPassword.length < 6) {
      setPasswordMessage({ type: "error", text: "New password must be at least 6 characters." });
      return;
    }

    setSavingPassword(true);
    setPasswordMessage({ type: "", text: "" });

    try {
      await api.put("/auth/change-password", { currentPassword, newPassword });
      setPasswordMessage({ type: "success", text: "Password changed successfully." });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
    } catch (err) {
      setPasswordMessage({
        type: "error",
        text: err.response?.data?.message || "Failed to change password.",
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const roleInfo = getRoleDisplay(user?.role);
  const initials = name
    ? name
        .split(" ")
        .map((n) => n[0])
        .filter(Boolean)
        .slice(0, 2)
        .join("")
        .toUpperCase()
    : user?.email?.charAt(0)?.toUpperCase() || "?";

  if (loadingProfile) {
    return (
      <SidebarLayout>
        <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
          <div className="w-10 h-10 border-4 border-primary-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Loading your profile...</p>
        </div>
      </SidebarLayout>
    );
  }

  return (
    <SidebarLayout>
      <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 py-7 sm:py-9 space-y-6 sm:space-y-7">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-primary-500/10 text-primary-600 dark:text-primary-400 border border-primary-500/20">
                Account Settings
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900 dark:text-gray-100">
              Profile &amp; Security
            </h1>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
              Manage your personal identity information, company role details, and master password.
            </p>
          </div>
        </div>

        {/* ── 1. Profile Hero Card with Circular Avatar ── */}
        <div className="rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-md dark:shadow-xl dark:shadow-black/20 overflow-hidden">
          {/* Top Banner Accent */}
          <div className="h-28 sm:h-32 bg-gradient-to-r from-primary-600/30 via-indigo-600/20 to-purple-600/30 dark:from-primary-950/80 dark:via-vault-card dark:to-indigo-950/60 border-b border-gray-200/80 dark:border-vault-border/60 relative overflow-hidden">
            <div className="absolute inset-0 opacity-15 dark:opacity-25 bg-[radial-gradient(#6366f1_1px,transparent_1px)] [background-size:16px_16px]" />
          </div>

          {/* Profile Header Details */}
          <div className="px-6 sm:px-8 pb-7 pt-0 -mt-14 sm:-mt-16 relative">
            <div className="flex flex-col sm:flex-row items-center sm:items-center justify-between gap-6">
              {/* Left Side: Circular Avatar + Identity Information */}
              <div className="flex flex-col sm:flex-row items-center sm:items-center gap-5 sm:gap-6 text-center sm:text-left">
                {/* Perfectly Circular Avatar with Overlapping Camera Icon */}
                <div className="relative group flex-shrink-0">
                  <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full border-4 border-white dark:border-vault-card shadow-xl overflow-hidden bg-gradient-to-br from-primary-500 to-indigo-600 flex items-center justify-center flex-shrink-0 aspect-square">
                    {profilePicture ? (
                      <img
                        src={profilePicture}
                        alt={name || "Profile"}
                        className="w-full h-full object-cover rounded-full aspect-square"
                      />
                    ) : (
                      <span className="text-3xl sm:text-4xl font-extrabold text-white tracking-wider select-none">
                        {initials}
                      </span>
                    )}
                  </div>

                  {/* Circular Camera Upload Button Overlapping Bottom-Right Edge */}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="absolute bottom-0 right-0 w-9 h-9 rounded-full bg-primary-600 hover:bg-primary-500 text-white shadow-lg ring-4 ring-white dark:ring-vault-card transition-all duration-200 hover:scale-110 focus:outline-none focus:ring-2 focus:ring-primary-400 flex items-center justify-center cursor-pointer"
                    title="Upload new photo"
                    aria-label="Upload profile photo"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"
                      />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                  </button>

                  {/* Hidden File Input */}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handlePictureUpload}
                    className="hidden"
                  />
                </div>

                {/* Identity Information: Name, Role Badge, Email */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 sm:gap-3">
                    <h2 className="text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-gray-100 tracking-tight">
                      {name || "Your Name"}
                    </h2>
                    {/* Clear Role Badge beside the name */}
                    <span
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold uppercase tracking-wider border shadow-sm ${roleInfo.bgColor} ${roleInfo.color} ${roleInfo.borderColor}`}
                    >
                      <span className="text-sm leading-none">{roleInfo.icon}</span>
                      <span>{roleInfo.label}</span>
                    </span>
                  </div>

                  {/* Email below the name */}
                  <p className="text-sm sm:text-base text-gray-700 dark:text-gray-300 font-medium flex items-center justify-center sm:justify-start gap-2">
                    <svg className="w-4 h-4 text-primary-500 dark:text-primary-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                      />
                    </svg>
                    <span>{email || user?.email || "No email available"}</span>
                  </p>
                </div>
              </div>

              {/* Right Side: Photo Management Actions */}
              <div className="flex items-center gap-3 self-stretch sm:self-center justify-center sm:justify-end">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-primary-50 dark:bg-primary-500/10 hover:bg-primary-100 dark:hover:bg-primary-500/20 text-primary-700 dark:text-primary-300 border border-primary-200/80 dark:border-primary-500/30 transition-all duration-150 flex items-center gap-2 shadow-sm"
                >
                  <svg className="w-4 h-4 text-primary-600 dark:text-primary-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                  </svg>
                  <span>{profilePicture ? "Change Photo" : "Upload Photo"}</span>
                </button>
                {profilePicture && (
                  <button
                    type="button"
                    onClick={handleRemovePicture}
                    className="px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 border border-transparent hover:border-red-200 dark:hover:border-red-900/50 transition-colors flex items-center gap-1.5"
                    title="Remove avatar"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                    <span>Remove</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ── 2. Personal Information Card ── */}
        <div className="rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-md dark:shadow-xl dark:shadow-black/20 p-6 sm:p-8">
          <div className="flex items-center gap-3.5 pb-5 mb-6 border-b border-gray-100 dark:border-vault-border/60">
            <div className="w-11 h-11 rounded-xl bg-primary-500/10 dark:bg-primary-500/20 text-primary-600 dark:text-primary-400 flex items-center justify-center flex-shrink-0 shadow-sm">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
            </div>
            <div>
              <h2 className="text-xl font-bold tracking-tight text-gray-900 dark:text-gray-100">
                Personal Information
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                Update your account display name and company email address.
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Full Name */}
              <div>
                <label htmlFor="profile-name" className="block text-xs sm:text-sm font-semibold tracking-wide text-gray-800 dark:text-gray-200 mb-2">
                  Full Name <span className="text-primary-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400 dark:text-gray-500">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                    </svg>
                  </div>
                  <input
                    id="profile-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    placeholder="Enter your full name"
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary-500/30 focus:border-primary-500 focus:bg-white dark:focus:bg-vault-dark transition-all duration-150"
                  />
                </div>
              </div>

              {/* Email Address */}
              <div>
                <label htmlFor="profile-email" className="block text-xs sm:text-sm font-semibold tracking-wide text-gray-800 dark:text-gray-200 mb-2">
                  Email Address <span className="text-primary-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400 dark:text-gray-500">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                      />
                    </svg>
                  </div>
                  <input
                    id="profile-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    placeholder="you@company.com"
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary-500/30 focus:border-primary-500 focus:bg-white dark:focus:bg-vault-dark transition-all duration-150"
                  />
                </div>
              </div>

              {/* Role & Access Level (Read-only) */}
              <div className="md:col-span-2">
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-xs sm:text-sm font-semibold tracking-wide text-gray-800 dark:text-gray-200">
                    Role &amp; Access Level
                  </label>
                  <span className="text-xs text-gray-400 dark:text-gray-500 font-semibold tracking-wide uppercase">Read-Only</span>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-vault-dark/70 border border-slate-200 dark:border-vault-border/80 p-4 sm:p-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      <div className="w-10 h-10 rounded-xl bg-slate-900 border border-cyan-500/30 flex items-center justify-center flex-shrink-0 shadow-sm p-1">
                        <CompanyVaultLogo size="xs" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2.5">
                          <span className="text-base font-bold text-gray-900 dark:text-gray-100 capitalize">
                            {roleInfo.label}
                          </span>
                          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${roleInfo.bgColor} ${roleInfo.color} ${roleInfo.borderColor}`}>
                            {roleInfo.icon} {roleInfo.label}
                          </span>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                          Assigned company vault permissions and role boundaries
                        </p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/25 self-start sm:self-auto shadow-sm">
                      <svg className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                      </svg>
                      Managed by Administrators
                    </span>
                  </div>

                  <div className="flex items-center gap-2 mt-3 pt-3 border-t border-slate-200/80 dark:border-vault-border/50 text-xs text-gray-500 dark:text-gray-400">
                    <svg className="w-4 h-4 text-gray-400 dark:text-gray-500 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span>Role assignments and department scopes are managed strictly by company administrators.</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Profile Message Feedback */}
            {profileMessage.text && (
              <div
                className={`p-4 rounded-xl text-sm flex items-start gap-3 border shadow-sm ${
                  profileMessage.type === "success"
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300"
                    : "bg-red-500/10 border-red-500/30 text-red-800 dark:text-red-300"
                }`}
              >
                {profileMessage.type === "success" ? (
                  <svg className="w-5 h-5 flex-shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                ) : (
                  <svg className="w-5 h-5 flex-shrink-0 text-red-600 dark:text-red-400 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                )}
                <span className="font-semibold">{profileMessage.text}</span>
              </div>
            )}

            {/* Save Button & Actions */}
            <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-3 pt-5 border-t border-gray-100 dark:border-vault-border/60">
              {profileChanged && (
                <button
                  type="button"
                  onClick={handleDiscardProfileChanges}
                  disabled={savingProfile}
                  className="w-full sm:w-auto px-5 py-3 rounded-xl text-sm font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-vault-dark border border-gray-300 dark:border-vault-border transition-all flex items-center justify-center gap-2"
                >
                  <svg className="w-4 h-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                  <span>Discard Changes</span>
                </button>
              )}
              <button
                type="submit"
                disabled={!profileChanged || savingProfile}
                className="w-full sm:w-auto px-7 py-3 rounded-xl bg-gradient-to-r from-primary-600 via-indigo-600 to-primary-500 hover:from-primary-500 hover:to-indigo-500 text-white text-sm font-bold shadow-lg shadow-primary-500/25 hover:shadow-primary-500/35 hover:scale-[1.01] active:scale-[0.99] transition-all duration-150 disabled:opacity-40 disabled:hover:scale-100 disabled:cursor-not-allowed flex items-center justify-center gap-2.5"
              >
                {savingProfile ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Saving Changes...</span>
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                    <span>Save Changes</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>

        {/* ── 3. Change Password Card ── */}
        <div className="rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-md dark:shadow-xl dark:shadow-black/20 p-6 sm:p-8">
          <div className="flex items-center gap-3.5 pb-5 mb-6 border-b border-gray-100 dark:border-vault-border/60">
            <div className="w-11 h-11 rounded-xl bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-shrink-0 shadow-sm">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            <div>
              <h2 className="text-xl font-bold tracking-tight text-gray-900 dark:text-gray-100">
                Change Password
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                Update your account password to keep your company vault credentials secure.
              </p>
            </div>
          </div>

          <form onSubmit={handleChangePassword} className="space-y-6">
            {/* Current Password */}
            <div>
              <label
                htmlFor="current-password"
                className="block text-xs sm:text-sm font-semibold tracking-wide text-gray-800 dark:text-gray-200 mb-2"
              >
                Current Password <span className="text-primary-500">*</span>
              </label>
              <div className="relative">
                <input
                  id="current-password"
                  type={showCurrentPassword ? "text" : "password"}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  placeholder="Enter current password"
                  className="w-full pl-4 pr-12 py-3 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary-500/30 focus:border-primary-500 focus:bg-white dark:focus:bg-vault-dark transition-all duration-150"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                  className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors focus:outline-none"
                  tabIndex={-1}
                  aria-label={showCurrentPassword ? "Hide current password" : "Show current password"}
                >
                  {showCurrentPassword ? <EyeSlashIcon /> : <EyeIcon />}
                </button>
              </div>
            </div>

            {/* New Password & Confirm New Password Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* New Password */}
              <div>
                <label
                  htmlFor="new-password"
                  className="block text-xs sm:text-sm font-semibold tracking-wide text-gray-800 dark:text-gray-200 mb-2"
                >
                  New Password <span className="text-primary-500">*</span>
                </label>
                <div className="relative">
                  <input
                    id="new-password"
                    type={showNewPassword ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    autoComplete="new-password"
                    placeholder="Min. 6 characters"
                    className="w-full pl-4 pr-12 py-3 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary-500/30 focus:border-primary-500 focus:bg-white dark:focus:bg-vault-dark transition-all duration-150"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors focus:outline-none"
                    tabIndex={-1}
                    aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                  >
                    {showNewPassword ? <EyeSlashIcon /> : <EyeIcon />}
                  </button>
                </div>

                {/* Password Strength Indicator */}
                <PasswordStrengthMeter password={newPassword} />
              </div>

              {/* Confirm New Password */}
              <div>
                <label
                  htmlFor="confirm-new-password"
                  className="block text-xs sm:text-sm font-semibold tracking-wide text-gray-800 dark:text-gray-200 mb-2"
                >
                  Confirm New Password <span className="text-primary-500">*</span>
                </label>
                <div className="relative">
                  <input
                    id="confirm-new-password"
                    type={showConfirmPassword ? "text" : "password"}
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    required
                    autoComplete="new-password"
                    placeholder="Re-enter new password"
                    className="w-full pl-4 pr-12 py-3 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary-500/30 focus:border-primary-500 focus:bg-white dark:focus:bg-vault-dark transition-all duration-150"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors focus:outline-none"
                    tabIndex={-1}
                    aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                  >
                    {showConfirmPassword ? <EyeSlashIcon /> : <EyeIcon />}
                  </button>
                </div>

                {/* Password Match Status */}
                {confirmNewPassword && (
                  <div className="mt-2.5">
                    {newPassword === confirmNewPassword ? (
                      <p className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 font-semibold bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20 w-fit">
                        <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                        <span>Passwords match</span>
                      </p>
                    ) : (
                      <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1.5 font-semibold bg-red-500/10 px-2.5 py-1 rounded-lg border border-red-500/20 w-fit">
                        <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                        <span>Passwords do not match</span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Password Policy Hint */}
            <div className="p-4 rounded-xl bg-gray-50 dark:bg-vault-dark/60 border border-gray-200 dark:border-vault-border text-xs text-gray-600 dark:text-gray-400 flex items-center gap-3">
              <svg className="w-4 h-4 text-primary-500 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span>
                Passwords must contain at least 6 characters. For maximum vault protection, combine uppercase and lowercase letters, numbers, and symbols.
              </span>
            </div>

            {/* Password Message Feedback */}
            {passwordMessage.text && (
              <div
                className={`p-4 rounded-xl text-sm flex items-start gap-3 border shadow-sm ${
                  passwordMessage.type === "success"
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300"
                    : "bg-red-500/10 border-red-500/30 text-red-800 dark:text-red-300"
                }`}
              >
                {passwordMessage.type === "success" ? (
                  <svg className="w-5 h-5 flex-shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                ) : (
                  <svg className="w-5 h-5 flex-shrink-0 text-red-600 dark:text-red-400 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                )}
                <span className="font-semibold">{passwordMessage.text}</span>
              </div>
            )}

            {/* Change Password Submit Button */}
            <div className="flex items-center justify-end pt-5 border-t border-gray-100 dark:border-vault-border/60">
              <button
                type="submit"
                disabled={!passwordFormValid || savingPassword}
                className="w-full sm:w-auto px-7 py-3 rounded-xl bg-gradient-to-r from-primary-600 via-indigo-600 to-primary-500 hover:from-primary-500 hover:to-indigo-500 text-white text-sm font-bold shadow-lg shadow-primary-500/25 hover:shadow-primary-500/35 hover:scale-[1.01] active:scale-[0.99] transition-all duration-150 disabled:opacity-40 disabled:hover:scale-100 disabled:cursor-not-allowed flex items-center justify-center gap-2.5"
              >
                {savingPassword ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Changing Password...</span>
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                    </svg>
                    <span>Change Password</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </SidebarLayout>
  );
}

export default ProfilePage;
