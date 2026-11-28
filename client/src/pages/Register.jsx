import { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import ROLES, { getRoleByValue } from "../config/roleConfig";
import { EyeIcon } from "../components/EyeIcon";
import { EyeSlashIcon } from "../components/EyeSlashIcon";
import CompanyVaultLogo from "../components/CompanyVaultLogo";
import SecurityArtwork from "../components/SecurityArtwork";
import CyberBackground from "../components/CyberBackground";

// ─── Password Strength Calculator ─────────────────────────────────────────
function getPasswordStrength(password) {
  if (!password) return { score: 0, label: "None", color: "bg-slate-700", textColor: "text-slate-500" };
  let score = 0;
  if (password.length >= 6) score++;
  if (password.length >= 10) score++;
  if (/[A-Z]/.test(password)) score++;
  if (/[0-9]/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;

  const levels = [
    { label: "None", color: "bg-slate-700", textColor: "text-slate-500" },
    { label: "Very Weak", color: "bg-rose-500", textColor: "text-rose-400" },
    { label: "Weak", color: "bg-amber-500", textColor: "text-amber-400" },
    { label: "Fair", color: "bg-yellow-400", textColor: "text-yellow-300" },
    { label: "Strong", color: "bg-emerald-400", textColor: "text-emerald-400" },
    { label: "Very Strong", color: "bg-cyan-400", textColor: "text-cyan-300" },
  ];
  return { score, ...levels[score] };
}

// ─── Input Validation Helpers ─────────────────────────────────────────────
function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validateUsername(username) {
  // 3-30 chars, alphanumeric + underscores/hyphens, must start with letter
  return /^[a-zA-Z][a-zA-Z0-9_-]{2,29}$/.test(username);
}

function Register() {
  // ─── Form State ──────────────────────────────────────────────────────────
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [role, setRole] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [registrationSuccess, setRegistrationSuccess] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");

  // ─── Touch State (show inline errors on blur) ────────────────────────────
  const [touchedEmail, setTouchedEmail] = useState(false);
  const [touchedUsername, setTouchedUsername] = useState(false);
  const [touchedConfirm, setTouchedConfirm] = useState(false);

  const { register } = useAuth();

  // ─── Derived State ───────────────────────────────────────────────────────
  const passwordStrength = useMemo(() => getPasswordStrength(password), [password]);
  const selectedRole = useMemo(() => getRoleByValue(role), [role]);

  const emailError = touchedEmail && email && !validateEmail(email) ? "Please enter a valid work email address" : "";
  const usernameError =
    touchedUsername && username && !validateUsername(username)
      ? "3-30 characters, start with a letter, letters/numbers/_/- only"
      : "";
  const confirmError = touchedConfirm && confirmPassword && password !== confirmPassword ? "Passwords do not match" : "";

  // ─── Submit Handler ──────────────────────────────────────────────────────
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    // Client-side validations
    if (!name.trim()) {
      setError("Full name is required.");
      return;
    }
    if (!validateEmail(email)) {
      setError("Please enter a valid work email address.");
      return;
    }
    if (!validateUsername(username)) {
      setError("Username must start with a letter and be 3-30 characters long.");
      return;
    }
    if (!role) {
      setError("Please select your requested role.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);

    try {
      const data = await register(name, email, password, role, username);
      setRegistrationSuccess(true);
      setSuccessMessage(
        data?.message ||
          "Registration submitted successfully. Your account has been registered and is pending administrator approval."
      );
    } catch (err) {
      setError(err.response?.data?.message || "Registration request failed. Please check your details and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#050B18] text-slate-100 selection:bg-primary-500/30 selection:text-white relative overflow-x-hidden flex flex-col justify-between">
      {/* ── Animated Digital Cybersecurity Background (Floating 3D Cubes, Pulsing Dots & Slashes) ── */}
      <CyberBackground />

      {/* ── Top Header Bar (Branding & Back Navigation) ── */}
      <header className="relative z-20 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-2 flex items-center justify-between">
        <Link
          to="/"
          className="flex items-center gap-3 group focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 rounded-xl"
          aria-label="Company Vault Home"
        >
          <CompanyVaultLogo size="sm" withText={true} />
        </Link>

        {/* Back to Home Link */}
        <Link
          to="/"
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-900/80 hover:bg-slate-800 text-xs font-semibold text-slate-300 hover:text-white border border-white/10 hover:border-cyan-400/40 transition-all duration-200 shadow-sm"
        >
          <svg className="w-4 h-4 text-cyan-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          <span>Back to Home</span>
        </Link>
      </header>

      {/* ── Main Two-Column Split Screen Container ── */}
      <main className="relative z-10 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-10 flex-1 flex items-center">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center w-full">
          {/* ══════════════════════════════════════════════════════════════════
              LEFT PANEL: BRANDING, 3D VAULT SHOWCASE & PROCESS
              ══════════════════════════════════════════════════════════════════ */}
          <div className="lg:col-span-6 space-y-6 text-center lg:text-left flex flex-col justify-center">
            {/* Large Brand Emblem & Pill Badge */}
            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3">
              <CompanyVaultLogo size="md" />
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold tracking-wide shadow-sm backdrop-blur-md">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>Join Our Secure Organization</span>
                <svg className="w-3.5 h-3.5 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>
            </div>

            {/* Headline */}
            <div className="space-y-1">
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white tracking-tight leading-[1.12]">
                Join Your Organization’s<br />
                <span className="bg-gradient-to-r from-cyan-400 via-teal-300 to-primary-400 bg-clip-text text-transparent">
                  Secure Vault.
                </span>
              </h1>
            </div>

            {/* Description */}
            <p className="text-sm sm:text-base text-slate-300 max-w-lg mx-auto lg:mx-0 leading-relaxed font-normal">
              Be a part of our secure ecosystem and help us manage credentials with the highest security standards.
            </p>

            {/* Approved Cybersecurity Shield & Digital Network Visual Panel */}
            <div className="relative flex items-center justify-center py-2 select-none">
              <SecurityArtwork size="panel" showBadges={true} />
            </div>

            {/* Three Concise Benefits Pillars */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div className="flex flex-col items-center sm:items-start text-center sm:text-left gap-1.5 p-3 rounded-2xl bg-slate-900/40 border border-white/5 backdrop-blur-sm">
                <div className="w-8 h-8 rounded-xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-300">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                  </svg>
                </div>
                <div>
                  <div className="text-xs font-bold text-white">Secure Credential</div>
                  <div className="text-[11px] text-slate-400">Management</div>
                </div>
              </div>

              <div className="flex flex-col items-center sm:items-start text-center sm:text-left gap-1.5 p-3 rounded-2xl bg-slate-900/40 border border-white/5 backdrop-blur-sm">
                <div className="w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-300">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                </div>
                <div>
                  <div className="text-xs font-bold text-white">Controlled</div>
                  <div className="text-[11px] text-slate-400">Role-Based Access</div>
                </div>
              </div>

              <div className="flex flex-col items-center sm:items-start text-center sm:text-left gap-1.5 p-3 rounded-2xl bg-slate-900/40 border border-white/5 backdrop-blur-sm">
                <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                  </svg>
                </div>
                <div>
                  <div className="text-xs font-bold text-white">Enterprise Security</div>
                  <div className="text-[11px] text-slate-400">Monitoring</div>
                </div>
              </div>
            </div>

            {/* Registration Process Stepper Card */}
            <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-white/10 backdrop-blur-md shadow-xl">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-300 mb-4">
                <span className="flex items-center gap-1.5">
                  <span className="text-white font-bold">Registration Process</span>
                  <span className="text-slate-400 cursor-help" title="All registrations require administrator review and activation before dashboard access">ⓘ</span>
                </span>
                <span className="text-[11px] text-cyan-400 font-medium">3-Step Onboarding</span>
              </div>

              <div className="relative flex items-center justify-between">
                {/* Background Track Line */}
                <div className="absolute left-6 right-6 top-3 h-[2px] bg-slate-800 -z-0">
                  <div className="h-full bg-gradient-to-r from-primary-500 to-cyan-500 w-1/3" />
                </div>

                {/* Step 1: Active */}
                <div className="relative z-10 flex flex-col items-center gap-1.5 text-center flex-1">
                  <div className="w-6 h-6 rounded-full bg-primary-600 text-white font-bold text-xs flex items-center justify-center shadow-lg shadow-primary-500/40 ring-4 ring-slate-950">
                    1
                  </div>
                  <span className="text-[10px] sm:text-[11px] font-semibold text-white">Submit Application</span>
                </div>

                {/* Step 2: Next */}
                <div className="relative z-10 flex flex-col items-center gap-1.5 text-center flex-1">
                  <div className="w-6 h-6 rounded-full bg-slate-900 border border-slate-700 text-slate-300 font-semibold text-xs flex items-center justify-center ring-4 ring-slate-950">
                    2
                  </div>
                  <span className="text-[10px] sm:text-[11px] text-slate-400">Admin Approval</span>
                </div>

                {/* Step 3: Final */}
                <div className="relative z-10 flex flex-col items-center gap-1.5 text-center flex-1">
                  <div className="w-6 h-6 rounded-full bg-slate-900 border border-slate-700 text-slate-300 font-semibold text-xs flex items-center justify-center ring-4 ring-slate-950">
                    3
                  </div>
                  <span className="text-[10px] sm:text-[11px] text-slate-400">Account Activation</span>
                </div>
              </div>
            </div>
          </div>

          {/* ══════════════════════════════════════════════════════════════════
              RIGHT PANEL: REGISTRATION CARD OR SUCCESS CONFIRMATION
              ══════════════════════════════════════════════════════════════════ */}
          <div className="lg:col-span-6 w-full max-w-xl mx-auto">
            {/* ── Error Banner ── */}
            {error && (
              <div className="mb-5 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs sm:text-sm flex items-center gap-3 shadow-lg shadow-rose-950/30 animate-fadeIn">
                <svg className="w-5 h-5 shrink-0 text-rose-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span className="leading-snug">{error}</span>
              </div>
            )}

            {/* ── Success State ── */}
            {registrationSuccess ? (
              <div className="p-5 sm:p-9 rounded-3xl bg-slate-900/80 border border-emerald-500/30 backdrop-blur-2xl shadow-2xl shadow-emerald-500/10 text-center space-y-6 animate-fadeIn">
                {/* Glowing Checkmark Avatar */}
                <div className="w-18 h-18 mx-auto rounded-2xl bg-gradient-to-br from-emerald-500 via-teal-600 to-cyan-500 p-[2px] shadow-[0_0_35px_rgba(16,185,129,0.5)]">
                  <div className="w-full h-full bg-slate-950 rounded-[14px] flex items-center justify-center text-emerald-400 text-3xl font-bold">
                    ✓
                  </div>
                </div>

                <div>
                  <h2 className="text-2xl font-black text-white tracking-tight">Application Submitted</h2>
                  <p className="mt-2 text-sm text-emerald-400 font-semibold">
                    {successMessage}
                  </p>
                  <p className="mt-2 text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                    An administrator has been notified. You will be able to sign in as soon as your registration is reviewed and activated.
                  </p>
                </div>

                {/* Application Details Summary */}
                <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 text-left text-xs space-y-2 text-slate-300">
                  <div className="flex justify-between items-center py-0.5 border-b border-slate-900 pb-1.5">
                    <span className="text-slate-400">Applicant:</span>
                    <span className="font-semibold text-white">{name} ({username})</span>
                  </div>
                  <div className="flex justify-between items-center py-0.5 border-b border-slate-900 pb-1.5">
                    <span className="text-slate-400">Email:</span>
                    <span className="font-medium text-slate-200">{email}</span>
                  </div>
                  <div className="flex justify-between items-center py-0.5 border-b border-slate-900 pb-1.5">
                    <span className="text-slate-400">Requested Role:</span>
                    <span className="font-semibold text-cyan-300 capitalize">{role}</span>
                  </div>
                  <div className="flex justify-between items-center py-0.5 pt-1">
                    <span className="text-slate-400">Account Status:</span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-400 text-[11px] font-bold uppercase tracking-wider">
                      Pending Approval
                    </span>
                  </div>
                </div>

                {/* Action Link */}
                <div className="pt-2">
                  <Link
                    to="/login"
                    className="w-full py-3.5 rounded-xl bg-gradient-to-r from-primary-600 via-indigo-600 to-cyan-600 hover:from-primary-500 hover:to-cyan-500 text-white font-bold text-sm shadow-xl shadow-primary-500/25 hover:shadow-cyan-500/35 transition-all duration-200 hover:scale-[1.01] flex items-center justify-center gap-2"
                  >
                    <span>Proceed to Sign In</span>
                    <svg className="w-4 h-4 text-cyan-200" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
                    </svg>
                  </Link>
                </div>
              </div>
            ) : (
              /* ── Registration Form Card ── */
              <div className="relative pt-6">
                <form
                  onSubmit={handleSubmit}
                  className="relative p-5 sm:p-8 rounded-3xl bg-slate-900/75 border border-indigo-500/30 sm:border-cyan-500/30 backdrop-blur-2xl shadow-2xl shadow-cyan-500/10"
                >
                  {/* Floating Circular Avatar Badge with Unified Shield + Lock Brand Symbol */}
                  <div className="absolute -top-7 left-1/2 -translate-x-1/2">
                    <div className="w-14 h-14 rounded-full bg-gradient-to-br from-primary-500 via-indigo-600 to-cyan-500 p-[2px] shadow-[0_0_25px_rgba(6,182,212,0.6)] flex items-center justify-center">
                      <div className="w-full h-full bg-slate-950 rounded-full flex items-center justify-center p-2">
                        <CompanyVaultLogo size="sm" />
                      </div>
                    </div>
                  </div>

                  {/* Header */}
                  <div className="text-center pt-3 pb-5">
                    <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">Create Your Account</h2>
                    <p className="text-xs sm:text-sm text-slate-400 mt-1.5 leading-relaxed">
                      Fill in the details below to request access to Company Vault.
                      <br className="hidden sm:inline" />
                      Your account will be available after{" "}
                      <span className="text-primary-400 font-semibold">administrator approval</span>.
                    </p>
                  </div>

                  <div className="space-y-4">
                    {/* ── 1. Full Name ── */}
                    <div>
                      <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Full Name
                      </label>
                      <div className="relative">
                        <div className="pointer-events-none absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400">
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                          </svg>
                        </div>
                        <input
                          id="reg-name"
                          type="text"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          required
                          autoComplete="name"
                          placeholder="Enter your full name"
                          className="w-full pl-10 pr-4 py-2.5 sm:py-3 rounded-xl bg-slate-950/70 border border-slate-700/80 hover:border-slate-600 focus:border-cyan-400 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40 transition-all text-xs sm:text-sm"
                        />
                      </div>
                    </div>

                    {/* ── 2. Email Address ── */}
                    <div>
                      <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Email Address
                      </label>
                      <div className="relative">
                        <div className="pointer-events-none absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400">
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                          </svg>
                        </div>
                        <input
                          id="reg-email"
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          onBlur={() => setTouchedEmail(true)}
                          required
                          autoComplete="email"
                          placeholder="Enter your work email address"
                          className={`w-full pl-10 pr-4 py-2.5 sm:py-3 rounded-xl bg-slate-950/70 border ${
                            emailError ? "border-rose-500 focus:ring-rose-500/40" : "border-slate-700/80 hover:border-slate-600 focus:border-cyan-400"
                          } text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40 transition-all text-xs sm:text-sm`}
                        />
                      </div>
                      {emailError && (
                        <p className="mt-1 text-[11px] text-rose-400 flex items-center gap-1">
                          <svg className="w-3 h-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01" />
                          </svg>
                          <span>{emailError}</span>
                        </p>
                      )}
                    </div>

                    {/* ── 3. Username ── */}
                    <div>
                      <label htmlFor="reg-username" className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Username
                      </label>
                      <div className="relative">
                        <div className="pointer-events-none absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400">
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M16 12a4 4 0 10-8 0 4 4 0 008 0zm0 0v1.5a2.5 2.5 0 005 0V12a9 9 0 10-9 9m4.5-1.206a8.959 8.959 0 01-4.5 1.207" />
                          </svg>
                        </div>
                        <input
                          id="reg-username"
                          type="text"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          onBlur={() => setTouchedUsername(true)}
                          required
                          autoComplete="username"
                          placeholder="Choose a username"
                          className={`w-full pl-10 pr-4 py-2.5 sm:py-3 rounded-xl bg-slate-950/70 border ${
                            usernameError ? "border-rose-500 focus:ring-rose-500/40" : "border-slate-700/80 hover:border-slate-600 focus:border-cyan-400"
                          } text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40 transition-all text-xs sm:text-sm`}
                        />
                      </div>
                      {usernameError && (
                        <p className="mt-1 text-[11px] text-rose-400 flex items-center gap-1">
                          <svg className="w-3 h-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01" />
                          </svg>
                          <span>{usernameError}</span>
                        </p>
                      )}
                    </div>

                    {/* ── 4. Role Selection Dropdown ── */}
                    <div>
                      <label htmlFor="reg-role" className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Role
                      </label>
                      <div className="relative">
                        <div className="pointer-events-none absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400">
                          <svg className="w-4 h-4 text-cyan-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                          </svg>
                        </div>
                        <select
                          id="reg-role"
                          value={role}
                          onChange={(e) => setRole(e.target.value)}
                          className="w-full pl-10 pr-10 py-2.5 sm:py-3 rounded-xl bg-slate-950/70 border border-slate-700/80 hover:border-slate-600 focus:border-cyan-400 text-white focus:outline-none focus:ring-2 focus:ring-cyan-500/40 transition-all text-xs sm:text-sm appearance-none cursor-pointer"
                        >
                          <option value="" disabled className="bg-slate-900 text-slate-400">
                            Select your role...
                          </option>
                          {ROLES.filter((r) => r.allowSelfRegistration !== false).map((r) => (
                            <option key={r.value} value={r.value} className="bg-slate-900 text-white">
                              {r.label} ({r.accessLevelLabel})
                            </option>
                          ))}
                        </select>
                        <div className="pointer-events-none absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400">
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                          </svg>
                        </div>
                      </div>

                      {/* Brief Role Clarification */}
                      {selectedRole && (
                        <div className="mt-2 p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 text-[11px] text-slate-300 flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <span className="text-cyan-400 font-semibold">{selectedRole.label}:</span>
                            <span className="text-slate-400">{selectedRole.responsibility}</span>
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-cyan-300 text-[10px] font-medium shrink-0">
                            {selectedRole.accessLevel}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* ── 5. Password ── */}
                    <div>
                      <label htmlFor="reg-password" className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Password
                      </label>
                      <div className="relative">
                        <div className="pointer-events-none absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400">
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                          </svg>
                        </div>
                        <input
                          id="reg-password"
                          type={showPassword ? "text" : "password"}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          required
                          autoComplete="new-password"
                          placeholder="Create a strong password"
                          className="w-full pl-10 pr-11 py-2.5 sm:py-3 rounded-xl bg-slate-950/70 border border-slate-700/80 hover:border-slate-600 focus:border-cyan-400 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40 transition-all text-xs sm:text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-white transition-colors"
                          tabIndex={-1}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                        >
                          {showPassword ? <EyeSlashIcon /> : <EyeIcon />}
                        </button>
                      </div>

                      {/* Password Strength Indicator */}
                      {password && (
                        <div className="mt-2 space-y-1">
                          <div className="flex gap-1.5">
                            {[1, 2, 3, 4, 5].map((level) => (
                              <div
                                key={level}
                                className={`h-1 flex-1 rounded-full transition-all duration-300 ${
                                  passwordStrength.score >= level ? passwordStrength.color : "bg-slate-800"
                                }`}
                              />
                            ))}
                          </div>
                          <div className="flex justify-between items-center text-[11px]">
                            <span className="text-slate-400">
                              {passwordStrength.score <= 3 && passwordStrength.score > 0
                                ? "Use uppercase, numbers & symbols"
                                : "Secure password"}
                            </span>
                            <span className="font-semibold text-slate-300">
                              Password strength:{" "}
                              <strong className={passwordStrength.textColor}>{passwordStrength.label}</strong>
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* ── 6. Confirm Password ── */}
                    <div>
                      <label htmlFor="reg-confirm" className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Confirm Password
                      </label>
                      <div className="relative">
                        <div className="pointer-events-none absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400">
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                        </div>
                        <input
                          id="reg-confirm"
                          type={showConfirm ? "text" : "password"}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          onBlur={() => setTouchedConfirm(true)}
                          required
                          autoComplete="new-password"
                          placeholder="Confirm your password"
                          className={`w-full pl-10 pr-11 py-2.5 sm:py-3 rounded-xl bg-slate-950/70 border ${
                            confirmError ? "border-rose-500 focus:ring-rose-500/40" : "border-slate-700/80 hover:border-slate-600 focus:border-cyan-400"
                          } text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40 transition-all text-xs sm:text-sm`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirm(!showConfirm)}
                          className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-white transition-colors"
                          tabIndex={-1}
                          aria-label={showConfirm ? "Hide password" : "Show password"}
                        >
                          {showConfirm ? <EyeSlashIcon /> : <EyeIcon />}
                        </button>
                      </div>
                      {confirmError && (
                        <p className="mt-1 text-[11px] text-rose-400 flex items-center gap-1">
                          <svg className="w-3 h-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                          </svg>
                          <span>{confirmError}</span>
                        </p>
                      )}
                      {confirmPassword && password === confirmPassword && (
                        <p className="mt-1 text-[11px] text-emerald-400 flex items-center gap-1">
                          <svg className="w-3 h-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                          </svg>
                          <span>Passwords match</span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* ── Submit Button ── */}
                  <button
                    type="submit"
                    disabled={submitting || registrationSuccess}
                    className="mt-6 w-full py-3.5 px-6 rounded-2xl bg-gradient-to-r from-primary-600 via-indigo-600 to-cyan-600 hover:from-primary-500 hover:to-cyan-500 text-white font-bold text-sm shadow-xl shadow-primary-500/25 hover:shadow-cyan-500/35 transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] flex items-center justify-center gap-2 group disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
                  >
                    {submitting ? (
                      <span className="inline-flex items-center gap-2">
                        <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        Submitting Application…
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2">
                        <svg className="w-4 h-4 -rotate-45 text-cyan-200 group-hover:scale-110 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                        </svg>
                        <span>Submit Application</span>
                        <svg className="w-4 h-4 text-cyan-200 group-hover:translate-x-1 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
                        </svg>
                      </span>
                    )}
                  </button>

                  {/* ── Divider OR ── */}
                  <div className="relative my-4 text-center">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-slate-800" />
                    </div>
                    <span className="relative px-3 bg-slate-900/90 text-[10px] uppercase font-bold tracking-wider text-slate-500">
                      OR
                    </span>
                  </div>

                  {/* ── Security Review Notice Card ── */}
                  <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-950/60 border border-cyan-500/20 text-xs text-slate-300">
                    <svg className="w-4 h-4 text-cyan-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                    </svg>
                    <span className="text-[11px] sm:text-xs text-slate-300 leading-snug">
                      Your registration will be reviewed by an administrator. You will be notified once approved.
                    </span>
                  </div>

                  {/* ── Already registered link ── */}
                  <p className="text-center text-xs text-slate-400 mt-5">
                    Already have an account?{" "}
                    <Link to="/login" className="text-cyan-400 hover:text-cyan-300 font-semibold transition-colors">
                      Sign in
                    </Link>
                  </p>
                </form>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* ── Subtle Enterprise Footer ── */}
      <footer className="relative z-10 py-6 border-t border-slate-900 bg-slate-950/50 text-slate-500 text-xs text-center">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <span>© {new Date().getFullYear()} Company Vault Inc. All rights reserved.</span>
          <div className="flex items-center gap-4 text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <span>TLS 1.3 / AES-256 Encrypted</span>
            </span>
            <Link to="/" className="hover:text-cyan-400 transition-colors">Security Standards</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default Register;
