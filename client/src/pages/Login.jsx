import { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { getDashboardPath } from "../config/credentialConfig";
import { EyeIcon } from "../components/EyeIcon";
import { EyeSlashIcon } from "../components/EyeSlashIcon";
import CompanyVaultLogo from "../components/CompanyVaultLogo";
import SecurityArtwork from "../components/SecurityArtwork";
import CyberBackground from "../components/CyberBackground";

function Login() {
  // ─── Step 1: Credentials State ───────────────────────────────────────────
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [infoMessage, setInfoMessage] = useState("");

  // ─── Step 2: 2FA State ───────────────────────────────────────────────────
  const [is2FA, setIs2FA] = useState(false);
  const [loginSessionToken, setLoginSessionToken] = useState("");
  const [maskedEmail, setMaskedEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [expiresCountdown, setExpiresCountdown] = useState(300); // 5 minutes in seconds
  const [resendCooldown, setResendCooldown] = useState(60);     // 60 seconds
  const [loginSuccess, setLoginSuccess] = useState(false);

  const otpInputRef = useRef(null);
  const { login, verifyLogin2FA, resendLogin2FA } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // ─── Countdown Timer for 2FA Expiry & Resend Cooldown ────────────────────
  useEffect(() => {
    if (!is2FA) return;

    const timer = setInterval(() => {
      setExpiresCountdown((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => clearInterval(timer);
  }, [is2FA]);

  // ─── Auto-focus OTP Input when 2FA View Activates ────────────────────────
  useEffect(() => {
    if (is2FA && otpInputRef.current) {
      otpInputRef.current.focus();
    }
  }, [is2FA]);

  // Format seconds to mm:ss
  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  // ────────────────────────────────────────────────────────────────────────
  // Step 1: Handle Initial Password Submission
  // ────────────────────────────────────────────────────────────────────────
  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setInfoMessage("");
    setSubmitting(true);

    try {
      const data = await login(email, password);

      // Check if 2FA challenge is required
      if (data.require2FA) {
        setIs2FA(true);
        setLoginSessionToken(data.loginSessionToken);
        setMaskedEmail(data.email || email);
        setExpiresCountdown(data.expiresIn || 300);
        setResendCooldown(data.resendCooldown || 60);
        setOtp("");
        setInfoMessage(data.message || "A 6-digit verification code has been sent to your email.");
        return;
      }

      // If token returned directly (fallback)
      if (data.token) {
        setLoginSuccess(true);
        const rolePath = getDashboardPath(data.user?.role || "employee");
        const from = location.state?.from?.pathname || rolePath;
        setTimeout(() => {
          navigate(from, { replace: true });
        }, 600);
      }
    } catch (err) {
      if (err.response) {
        const data = err.response.data;
        const serverMsg = data?.message || data?.error;

        if (err.response.status === 401) {
          setError(serverMsg || "Invalid email or password.");
        } else if (err.response.status === 403) {
          setError(serverMsg || "Your account access has been restricted. Contact an administrator.");
        } else if (err.response.status === 429) {
          setError(serverMsg || "Account verification is temporarily locked due to too many failed attempts. Try again later.");
        } else if (err.response.status === 503) {
          setError(serverMsg || "Two-Factor Authentication email service is not configured. Please contact your system administrator.");
        } else {
          setError(serverMsg || "Login failed. Please check your credentials.");
        }
      } else if (err.request) {
        setError("Cannot reach the server. Please ensure the backend is running.");
      } else {
        setError("An unexpected error occurred. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  // ────────────────────────────────────────────────────────────────────────
  // Step 2: Handle 2FA OTP Submission
  // ────────────────────────────────────────────────────────────────────────
  const handleVerify2FASubmit = async (e) => {
    e.preventDefault();
    setError("");
    setInfoMessage("");

    const cleanCode = otp.trim();
    if (cleanCode.length !== 6 || !/^\d{6}$/.test(cleanCode)) {
      setError("Please enter a valid 6-digit numeric verification code.");
      return;
    }

    if (expiresCountdown === 0) {
      setError("This verification code has expired. Please click 'Resend code' below.");
      return;
    }

    setVerifying(true);

    try {
      const data = await verifyLogin2FA(loginSessionToken, cleanCode);
      setLoginSuccess(true);

      const rolePath = getDashboardPath(data.user?.role || "employee");
      const from = location.state?.from?.pathname || rolePath;
      setTimeout(() => {
        navigate(from, { replace: true });
      }, 600);
    } catch (err) {
      if (err.response) {
        const data = err.response.data;
        const serverMsg = data?.message || data?.error;

        if (err.response.status === 400) {
          setError(serverMsg || "Invalid or expired verification code.");
        } else if (err.response.status === 429) {
          setError(serverMsg || "Maximum attempts reached. Verification is temporarily locked.");
        } else if (err.response.status === 401) {
          setError("Verification session expired. Please sign in again.");
          setTimeout(() => {
            handleBackToLogin();
          }, 2000);
        } else {
          setError(serverMsg || "Failed to verify code. Please try again.");
        }
      } else {
        setError("Unable to reach the server. Please check your network connection.");
      }
    } finally {
      setVerifying(false);
    }
  };

  // ────────────────────────────────────────────────────────────────────────
  // Step 3: Resend 2FA Code
  // ────────────────────────────────────────────────────────────────────────
  const handleResendOTP = async () => {
    if (resendCooldown > 0 || resending) return;

    setError("");
    setInfoMessage("");
    setResending(true);

    try {
      const data = await resendLogin2FA(loginSessionToken);
      setExpiresCountdown(data.expiresIn || 300);
      setResendCooldown(data.resendCooldown || 60);
      setOtp("");
      setInfoMessage(data.message || "A new 6-digit verification code has been sent to your email.");
      if (otpInputRef.current) {
        otpInputRef.current.focus();
      }
    } catch (err) {
      if (err.response) {
        const data = err.response.data;
        setError(data?.message || "Failed to resend verification code.");
        if (data?.retryAfter) {
          setResendCooldown(data.retryAfter);
        }
      } else {
        setError("Unable to reach the server. Please try again later.");
      }
    } finally {
      setResending(false);
    }
  };

  // Reset back to email/password form
  const handleBackToLogin = () => {
    setIs2FA(false);
    setLoginSessionToken("");
    setOtp("");
    setError("");
    setInfoMessage("");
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
              LEFT PANEL: BRANDING, 3D VAULT SHOWCASE & SECURITY PILLARS
              ══════════════════════════════════════════════════════════════════ */}
          <div className="lg:col-span-6 space-y-6 text-center lg:text-left flex flex-col justify-center">
            {/* Pill Badge */}
            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3">
              <CompanyVaultLogo size="md" />
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold tracking-wide shadow-sm backdrop-blur-md">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>Zero-Trust Access Control</span>
                <svg className="w-3.5 h-3.5 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>
            </div>

            {/* Headline */}
            <div className="space-y-1">
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white tracking-tight leading-[1.12]">
                Welcome to Your<br />
                <span className="bg-gradient-to-r from-cyan-400 via-teal-300 to-primary-400 bg-clip-text text-transparent">
                  Secure Workspace.
                </span>
              </h1>
            </div>

            {/* Description */}
            <p className="text-sm sm:text-base text-slate-300 max-w-lg mx-auto lg:mx-0 leading-relaxed font-normal">
              Secure, role-based password management and credential encryption for your organization.
            </p>

            {/* Approved Cybersecurity Shield & Digital Network Visual Panel */}
            <div className="relative flex items-center justify-center py-2 select-none">
              <SecurityArtwork size="panel" showBadges={true} />
            </div>

            {/* Three Security Highlights */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div className="flex flex-col items-center sm:items-start text-center sm:text-left gap-1.5 p-3 rounded-2xl bg-slate-900/40 border border-white/5 backdrop-blur-sm">
                <div className="w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-300">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                </div>
                <div>
                  <div className="text-xs font-bold text-white">Role-Based Access</div>
                  <div className="text-[11px] text-slate-400">Strict Multi-Tenant Control</div>
                </div>
              </div>

              <div className="flex flex-col items-center sm:items-start text-center sm:text-left gap-1.5 p-3 rounded-2xl bg-slate-900/40 border border-white/5 backdrop-blur-sm">
                <div className="w-8 h-8 rounded-xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-300">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                  </svg>
                </div>
                <div>
                  <div className="text-xs font-bold text-white">Encrypted Credentials</div>
                  <div className="text-[11px] text-slate-400">AES-256-GCM Envelope</div>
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
                  <div className="text-[11px] text-slate-400">Real-Time Threat Shield</div>
                </div>
              </div>
            </div>
          </div>

          {/* ══════════════════════════════════════════════════════════════════
              RIGHT PANEL: GLASSMORPHIC LOGIN CARD / 2FA CHALLENGE
              ══════════════════════════════════════════════════════════════════ */}
          <div className="lg:col-span-6 w-full max-w-xl mx-auto">
            {/* Info Banner */}
            {infoMessage && (
              <div className="mb-5 p-4 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-xs sm:text-sm flex items-start gap-3 shadow-lg shadow-cyan-950/30 animate-fadeIn">
                <svg className="w-5 h-5 shrink-0 mt-0.5 text-cyan-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <div className="flex-1 leading-snug">{infoMessage}</div>
              </div>
            )}

            {/* Error Banner */}
            {error && (
              <div className="mb-5 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs sm:text-sm flex items-start gap-3 shadow-lg shadow-rose-950/30 animate-fadeIn">
                <svg className="w-5 h-5 shrink-0 mt-0.5 text-rose-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <div className="flex-1 leading-snug">{error}</div>
              </div>
            )}

            {/* Form Card Container */}
            <div className="relative pt-6">
              <div
                className={`relative p-5 sm:p-8 rounded-3xl bg-slate-900/75 border border-indigo-500/30 sm:border-cyan-500/30 backdrop-blur-2xl shadow-2xl shadow-cyan-500/10 ${
                  loginSuccess ? "success-flash" : ""
                }`}
              >
                {/* Floating Circular Avatar Badge with Unified Shield + Lock Logo */}
                <div className="absolute -top-7 left-1/2 -translate-x-1/2">
                  <div className="w-14 h-14 rounded-full bg-gradient-to-br from-primary-500 via-indigo-600 to-cyan-500 p-[2px] shadow-[0_0_25px_rgba(6,182,212,0.6)] flex items-center justify-center">
                    <div className="w-full h-full bg-slate-950 rounded-full flex items-center justify-center p-2">
                      <CompanyVaultLogo size="sm" />
                    </div>
                  </div>
                </div>

                {/* Form Card Header */}
                <div className="text-center pt-3 pb-6">
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                    {is2FA ? "Two-Factor Authentication" : "Welcome Back"}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-400 mt-1.5 leading-relaxed">
                    {is2FA
                      ? `Enter the 6-digit verification code sent to ${maskedEmail || "your email"}`
                      : "Enter your credentials to access your secure company vault workspace."}
                  </p>
                </div>

                {is2FA ? (
                  /* ────────────────────────────────────────────────────────
                     2FA OTP VERIFICATION VIEW
                  ──────────────────────────────────────────────────────── */
                  <form onSubmit={handleVerify2FASubmit} className="space-y-6">
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label htmlFor="otp-code" className="block text-xs font-semibold text-slate-300">
                          6-Digit Security Code
                        </label>
                        <span
                          className={`text-xs font-mono font-medium ${
                            expiresCountdown === 0
                              ? "text-rose-400"
                              : expiresCountdown < 60
                              ? "text-amber-400 animate-pulse"
                              : "text-cyan-400"
                          }`}
                        >
                          {expiresCountdown === 0 ? "Expired" : `Expires in ${formatTime(expiresCountdown)}`}
                        </span>
                      </div>

                      <div className="relative">
                        <input
                          ref={otpInputRef}
                          id="otp-code"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          value={otp}
                          onChange={(e) => {
                            const val = e.target.value.replace(/\D/g, "");
                            if (val.length <= 6) setOtp(val);
                          }}
                          placeholder="••••••"
                          className="w-full px-4 py-3.5 rounded-xl bg-slate-950/70 border border-slate-700/80 focus:border-cyan-400 text-center text-2xl font-mono tracking-[0.4em] font-bold text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-cyan-500/40 transition-all"
                        />
                      </div>
                      <p className="mt-2 text-[11px] text-slate-400 text-center">
                        Check your inbox and spam folder for the code. Max 5 attempts allowed.
                      </p>
                    </div>

                    {/* Verify Button */}
                    <button
                      type="submit"
                      disabled={verifying || otp.length !== 6 || loginSuccess}
                      className="w-full py-3.5 px-6 rounded-2xl bg-gradient-to-r from-primary-600 via-indigo-600 to-cyan-600 hover:from-primary-500 hover:to-cyan-500 text-white font-bold text-sm shadow-xl shadow-primary-500/25 hover:shadow-cyan-500/35 transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] flex items-center justify-center gap-2 group disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
                    >
                      {loginSuccess ? (
                        <span className="inline-flex items-center gap-2">
                          <svg className="w-5 h-5 text-emerald-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                          </svg>
                          Identity Verified! Redirecting…
                        </span>
                      ) : verifying ? (
                        <span className="inline-flex items-center gap-2">
                          <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          Verifying security code…
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-2">
                          <span>Verify &amp; Authorize Login</span>
                          <svg className="w-4 h-4 text-cyan-200 group-hover:translate-x-1 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
                          </svg>
                        </span>
                      )}
                    </button>

                    {/* Secondary Actions: Resend & Back */}
                    <div className="pt-3 border-t border-slate-800 flex items-center justify-between text-xs">
                      <button
                        type="button"
                        onClick={handleResendOTP}
                        disabled={resendCooldown > 0 || resending}
                        className={`font-semibold transition-colors ${
                          resendCooldown > 0 || resending
                            ? "text-slate-500 cursor-not-allowed"
                            : "text-cyan-400 hover:text-cyan-300 underline"
                        }`}
                      >
                        {resending
                          ? "Sending code…"
                          : resendCooldown > 0
                          ? `Resend code in ${resendCooldown}s`
                          : "Resend verification code"}
                      </button>

                      <button
                        type="button"
                        onClick={handleBackToLogin}
                        className="text-slate-400 hover:text-white transition-colors"
                      >
                        Back to login
                      </button>
                    </div>
                  </form>
                ) : (
                  /* ────────────────────────────────────────────────────────
                     PASSWORD LOGIN VIEW
                  ──────────────────────────────────────────────────────── */
                  <form onSubmit={handlePasswordSubmit} className="space-y-4">
                    {/* Email Terminal Field */}
                    <div>
                      <label htmlFor="login-email" className="block text-xs font-semibold text-slate-300 mb-1.5 uppercase tracking-wider">
                        Email Address
                      </label>
                      <div className="relative">
                        <div className="pointer-events-none absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400">
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                          </svg>
                        </div>
                        <input
                          id="login-email"
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          required
                          autoComplete="email"
                          placeholder="name@company.com"
                          className="w-full pl-10 pr-4 py-2.5 sm:py-3 rounded-xl bg-slate-950/70 border border-slate-700/80 hover:border-slate-600 focus:border-cyan-400 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40 transition-all text-xs sm:text-sm"
                        />
                      </div>
                    </div>

                    {/* Password Key Field */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label htmlFor="login-password" className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
                          Password
                        </label>
                        <Link
                          to="/forgot-password"
                          className="text-xs font-medium text-cyan-400 hover:text-cyan-300 transition-colors"
                        >
                          Forgot password?
                        </Link>
                      </div>
                      <div className="relative">
                        <div className="pointer-events-none absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400">
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                          </svg>
                        </div>
                        <input
                          id="login-password"
                          type={showPassword ? "text" : "password"}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          required
                          autoComplete="current-password"
                          placeholder="••••••••••••"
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
                    </div>

                    {/* Authorize Login Primary Button */}
                    <button
                      type="submit"
                      disabled={submitting}
                      className="mt-6 w-full py-3.5 px-6 rounded-2xl bg-gradient-to-r from-primary-600 via-indigo-600 to-cyan-600 hover:from-primary-500 hover:to-cyan-500 text-white font-bold text-sm shadow-xl shadow-primary-500/25 hover:shadow-cyan-500/35 transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] flex items-center justify-center gap-2 group disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
                    >
                      {submitting ? (
                        <span className="inline-flex items-center gap-2">
                          <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          Verifying credentials…
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-2">
                          <span>Continue with 2FA</span>
                          <svg className="w-4 h-4 text-cyan-200 group-hover:translate-x-1 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
                          </svg>
                        </span>
                      )}
                    </button>

                    {/* Divider OR */}
                    <div className="relative my-4 text-center">
                      <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-slate-800" />
                      </div>
                      <span className="relative px-3 bg-slate-900/90 text-[10px] uppercase font-bold tracking-wider text-slate-500">
                        Zero-Trust Security
                      </span>
                    </div>

                    {/* Security Notice */}
                    <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-950/60 border border-cyan-500/20 text-xs text-slate-300">
                      <svg className="w-4 h-4 text-cyan-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                      </svg>
                      <span className="text-[11px] sm:text-xs text-slate-300 leading-snug">
                        Multi-Factor Authentication (2FA) is enforced on all authorized accounts.
                      </span>
                    </div>

                    {/* Create Account Link */}
                    <p className="text-center text-xs text-slate-400 mt-5">
                      Don't have an account?{" "}
                      <Link to="/register" className="text-cyan-400 hover:text-cyan-300 font-semibold transition-colors">
                        Create one
                      </Link>
                    </p>
                  </form>
                )}
              </div>
            </div>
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

export default Login;
