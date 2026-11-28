import { useState, useEffect, useRef, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../context/AuthContext";
import { EyeIcon } from "../components/EyeIcon";
import { EyeSlashIcon } from "../components/EyeSlashIcon";
import PasswordStrengthMeter from "../components/PasswordStrengthMeter";
import CompanyVaultLogo from "../components/CompanyVaultLogo";
import CyberBackground from "../components/CyberBackground";

/**
 * Mask an email for secure presentation.
 * e.g., "john.doe@example.com" -> "jo****e@example.com"
 */
function maskEmail(email) {
  if (!email || typeof email !== "string") return "";
  const [local, domain] = email.split("@");
  if (!domain) return email;
  if (local.length <= 2) return `${local[0]}***@${domain}`;
  return `${local.slice(0, 2)}${"*".repeat(Math.min(local.length - 3, 5))}${local.slice(-1)}@${domain}`;
}

function ForgotPassword() {
  const navigate = useNavigate();

  // Wizard step: "email" | "otp" | "password" | "success"
  const [step, setStep] = useState("email");

  // Step 1: Email state
  const [email, setEmail] = useState("");
  const [emailLoading, setEmailLoading] = useState(false);

  // Step 2: OTP state
  const [otpDigits, setOtpDigits] = useState(["", "", "", "", "", ""]);
  const [otpLoading, setOtpLoading] = useState(false);
  const [expirySeconds, setExpirySeconds] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [attemptsRemaining, setAttemptsRemaining] = useState(5);
  const [maxAttemptsReached, setMaxAttemptsReached] = useState(false);
  const [isExpired, setIsExpired] = useState(false);
  const [resendSuccessMsg, setResendSuccessMsg] = useState("");
  const inputRefs = useRef([]);
  const countdownRef = useRef(null);
  const resendTimerRef = useRef(null);

  // Step 3: Password reset state
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);

  // General error banner & redirect timer
  const [error, setError] = useState("");
  const [redirectCount, setRedirectCount] = useState(3);
  const redirectTimerRef = useRef(null);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      clearInterval(countdownRef.current);
      clearInterval(resendTimerRef.current);
      clearInterval(redirectTimerRef.current);
    };
  }, []);

  // Format seconds to mm:ss
  const formatTime = (secs) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  // ──────────────────────────────────────────────
  // Step 1: Request Password Reset OTP
  // ──────────────────────────────────────────────
  const handleRequestOTP = async (e) => {
    if (e) e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError("Please enter your registered email address.");
      return;
    }

    setError("");
    setResendSuccessMsg("");
    setEmailLoading(true);

    try {
      await api.post("/auth/forgot-password", { email: cleanEmail });

      // Start 5-minute expiry countdown
      setExpirySeconds(5 * 60);
      setIsExpired(false);
      setMaxAttemptsReached(false);
      setAttemptsRemaining(5);
      clearInterval(countdownRef.current);
      countdownRef.current = setInterval(() => {
        setExpirySeconds((prev) => {
          if (prev <= 1) {
            clearInterval(countdownRef.current);
            setIsExpired(true);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);

      // Start 60-second resend cooldown
      setResendCooldown(60);
      clearInterval(resendTimerRef.current);
      resendTimerRef.current = setInterval(() => {
        setResendCooldown((prev) => {
          if (prev <= 1) {
            clearInterval(resendTimerRef.current);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);

      setStep("otp");
      setOtpDigits(["", "", "", "", "", ""]);
      setTimeout(() => {
        inputRefs.current[0]?.focus();
      }, 150);
    } catch (err) {
      const msg = err.response?.data?.message || "Unable to process request. Please try again.";
      setError(msg);
    } finally {
      setEmailLoading(false);
    }
  };

  // ──────────────────────────────────────────────
  // Step 2: Handle Resend OTP
  // ──────────────────────────────────────────────
  const handleResendOTP = async () => {
    if (resendCooldown > 0 || otpLoading) return;

    setError("");
    setResendSuccessMsg("");
    setOtpLoading(true);

    try {
      await api.post("/auth/forgot-password", { email: email.trim().toLowerCase() });

      setResendSuccessMsg("A new verification code has been dispatched.");
      setExpirySeconds(5 * 60);
      setIsExpired(false);
      setMaxAttemptsReached(false);
      setAttemptsRemaining(5);
      setOtpDigits(["", "", "", "", "", ""]);

      // Reset expiry countdown
      clearInterval(countdownRef.current);
      countdownRef.current = setInterval(() => {
        setExpirySeconds((prev) => {
          if (prev <= 1) {
            clearInterval(countdownRef.current);
            setIsExpired(true);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);

      // Reset resend cooldown
      setResendCooldown(60);
      clearInterval(resendTimerRef.current);
      resendTimerRef.current = setInterval(() => {
        setResendCooldown((prev) => {
          if (prev <= 1) {
            clearInterval(resendTimerRef.current);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);

      setTimeout(() => {
        inputRefs.current[0]?.focus();
      }, 150);
    } catch (err) {
      const msg = err.response?.data?.message || "Failed to resend code. Please try again.";
      setError(msg);
    } finally {
      setOtpLoading(false);
    }
  };

  // ──────────────────────────────────────────────
  // Step 2: OTP Digit inputs logic
  // ──────────────────────────────────────────────
  const handleDigitChange = (index, value) => {
    if (maxAttemptsReached || isExpired) return;

    const digit = value.replace(/\D/g, "").slice(-1);
    const newDigits = [...otpDigits];
    newDigits[index] = digit;
    setOtpDigits(newDigits);
    setError("");

    if (digit && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }

    if (digit && index === 5) {
      const fullCode = newDigits.join("");
      if (fullCode.length === 6) {
        verifyOTP(fullCode);
      }
    }
  };

  const handleKeyDown = (index, e) => {
    if (e.key === "Backspace" && !otpDigits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e) => {
    e.preventDefault();
    if (maxAttemptsReached || isExpired) return;

    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (pasted.length > 0) {
      const newDigits = [...otpDigits];
      for (let i = 0; i < 6; i++) {
        newDigits[i] = pasted[i] || "";
      }
      setOtpDigits(newDigits);
      setError("");

      const nextEmpty = newDigits.findIndex((d) => !d);
      if (nextEmpty >= 0) {
        inputRefs.current[nextEmpty]?.focus();
      } else {
        inputRefs.current[5]?.focus();
        verifyOTP(newDigits.join(""));
      }
    }
  };

  // ──────────────────────────────────────────────
  // Step 2: Verify OTP
  // ──────────────────────────────────────────────
  const verifyOTP = useCallback(
    async (codeToVerify) => {
      const code = codeToVerify || otpDigits.join("");
      if (!code || code.length !== 6) {
        setError("Please enter the complete 6-digit verification code.");
        return;
      }

      setError("");
      setResendSuccessMsg("");
      setOtpLoading(true);

      try {
        const res = await api.post("/auth/verify-password-reset-otp", {
          email: email.trim().toLowerCase(),
          code,
        });

        const token = res.data?.resetToken;
        if (!token) {
          throw new Error("Verification succeeded, but no reset token was received.");
        }

        // OTP verified successfully
        clearInterval(countdownRef.current);
        clearInterval(resendTimerRef.current);
        setResetToken(token);
        setStep("password");
      } catch (err) {
        const data = err.response?.data;
        if (data?.maxAttemptsReached) {
          setMaxAttemptsReached(true);
          setError(data.message || "Maximum verification attempts exceeded. Please request a new code.");
        } else if (data?.expired) {
          setIsExpired(true);
          setError(data.message || "The verification code has expired. Please request a new code.");
        } else {
          setError(data?.message || err.message || "Invalid verification code. Please try again.");
          if (data?.attemptsRemaining !== undefined) {
            setAttemptsRemaining(data.attemptsRemaining);
          }
          // Clear inputs for quick retry
          setOtpDigits(["", "", "", "", "", ""]);
          setTimeout(() => {
            inputRefs.current[0]?.focus();
          }, 150);
        }
      } finally {
        setOtpLoading(false);
      }
    },
    [email, otpDigits]
  );

  // ──────────────────────────────────────────────
  // Step 3: Reset Password
  // ──────────────────────────────────────────────
  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError("");

    if (!newPassword || newPassword.length < 6) {
      setError("New password must be at least 6 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Passwords do not match. Please verify.");
      return;
    }

    setResetLoading(true);

    try {
      await api.post("/auth/reset-password", {
        resetToken,
        newPassword,
      });

      // Clear sensitive state
      setResetToken("");
      setNewPassword("");
      setConfirmPassword("");
      setStep("success");

      // Auto redirect to login after 3 seconds
      let remaining = 3;
      setRedirectCount(remaining);
      redirectTimerRef.current = setInterval(() => {
        remaining -= 1;
        setRedirectCount(remaining);
        if (remaining <= 0) {
          clearInterval(redirectTimerRef.current);
          navigate("/login", { replace: true });
        }
      }, 1000);
    } catch (err) {
      const msg = err.response?.data?.message || "Failed to reset password. Please try again.";
      setError(msg);
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div className="flex items-center justify-center min-h-screen py-8 px-3 sm:px-6 relative overflow-hidden bg-[#050B18]">
      <CyberBackground />
      <div className="w-full max-w-md relative z-10">
        {/* Top header navigation */}
        <div className="text-center mb-8">
          <Link
            to="/login"
            className="inline-flex items-center gap-2 text-primary-500 dark:text-primary-400 hover:text-primary-400 dark:hover:text-primary-300 transition-colors mb-6 text-sm font-medium"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
            Back to sign in
          </Link>

          {/* Company Vault Brand Logo / Success Badge */}
          <div className="flex justify-center mb-5">
            {step === "success" ? (
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 flex items-center justify-center shadow-lg shadow-emerald-500/30">
                <svg className="w-8 h-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>
            ) : (
              <CompanyVaultLogo size="md" />
            )}
          </div>

          <h1 className="text-3xl font-bold mb-2 text-gray-900 dark:text-gray-100">
            {step === "email" && "Reset Password"}
            {step === "otp" && "Verify Security Code"}
            {step === "password" && "Set New Password"}
            {step === "success" && "Password Reset Complete"}
          </h1>
          <p className="text-gray-500 dark:text-gray-400 text-sm max-w-sm mx-auto">
            {step === "email" && "Enter your registered email and we'll send you a 6-digit verification code."}
            {step === "otp" && `Enter the 6-digit code sent to ${maskEmail(email)}.`}
            {step === "password" && "Create a strong new password for your vault account."}
            {step === "success" && "Your vault password has been successfully updated."}
          </p>

          {/* Stepper indicator */}
          {step !== "success" && (
            <div className="flex items-center justify-center gap-2 mt-4">
              <span className={`w-8 h-1.5 rounded-full transition-all duration-300 ${step === "email" ? "bg-primary-500" : "bg-primary-300 dark:bg-primary-700"}`} />
              <span className={`w-8 h-1.5 rounded-full transition-all duration-300 ${step === "otp" ? "bg-primary-500" : step === "password" ? "bg-primary-300 dark:bg-primary-700" : "bg-gray-200 dark:bg-vault-border"}`} />
              <span className={`w-8 h-1.5 rounded-full transition-all duration-300 ${step === "password" ? "bg-primary-500" : "bg-gray-200 dark:bg-vault-border"}`} />
            </div>
          )}
        </div>

        {/* Global Error Banner */}
        {error && (
          <div className="mb-6 p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-sm flex items-start gap-3">
            <svg className="w-5 h-5 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <div className="flex-1">
              <span>{error}</span>
              {(maxAttemptsReached || isExpired) && (
                <div className="mt-2">
                  <button
                    type="button"
                    onClick={handleResendOTP}
                    disabled={resendCooldown > 0 || otpLoading}
                    className="text-xs font-semibold text-primary-500 dark:text-primary-400 underline hover:no-underline disabled:opacity-50"
                  >
                    Request a new code now
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Resend success notice */}
        {resendSuccessMsg && (
          <div className="mb-6 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-sm flex items-center gap-3">
            <svg className="w-5 h-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
            <span>{resendSuccessMsg}</span>
          </div>
        )}

        {/* ────────────────────────────────────────────── */}
        {/* Step 1: Email Input Form                       */}
        {/* ────────────────────────────────────────────── */}
        {step === "email" && (
          <form
            onSubmit={handleRequestOTP}
            className="p-5 sm:p-8 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-xl"
          >
            <div>
              <label htmlFor="reset-email" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Registered Email Address
              </label>
              <input
                id="reset-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoFocus
                autoComplete="email"
                className="w-full px-4 py-3 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent transition-all"
                placeholder="you@company.com"
              />
              <p className="mt-2 text-xs text-gray-400 dark:text-gray-500">
                A 6-digit numeric verification code will be sent to this email address.
              </p>
            </div>

            <button
              type="submit"
              disabled={emailLoading || !email.trim()}
              className="mt-6 w-full py-3 rounded-xl bg-gradient-to-r from-primary-600 to-primary-500 text-white font-semibold shadow-lg shadow-primary-500/25 hover:shadow-primary-500/40 hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
            >
              {emailLoading ? (
                <span className="inline-flex items-center gap-2">
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Sending code…
                </span>
              ) : (
                "Send Verification Code"
              )}
            </button>
          </form>
        )}

        {/* ────────────────────────────────────────────── */}
        {/* Step 2: 6-Digit OTP Form                       */}
        {/* ────────────────────────────────────────────── */}
        {step === "otp" && (
          <div className="p-5 sm:p-8 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-xl">
            {/* Header info */}
            <div className="flex items-center justify-between mb-6 pb-4 border-b border-gray-100 dark:border-vault-border/60">
              <div className="text-left">
                <span className="text-xs uppercase font-semibold text-gray-400 dark:text-gray-500 tracking-wider">
                  Target Account
                </span>
                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{maskEmail(email)}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStep("email");
                  setError("");
                  setResendSuccessMsg("");
                  clearInterval(countdownRef.current);
                  clearInterval(resendTimerRef.current);
                }}
                className="text-xs text-primary-500 dark:text-primary-400 hover:underline font-medium"
              >
                Change email
              </button>
            </div>

            {/* OTP 6-box input */}
            <div className="mb-6">
              <label className="block text-center text-sm font-medium text-gray-700 dark:text-gray-300 mb-4">
                Enter 6-Digit Verification Code
              </label>

              <div className="flex justify-center gap-1.5 sm:gap-3" onPaste={handlePaste}>
                {otpDigits.map((digit, index) => (
                  <input
                    key={index}
                    ref={(el) => (inputRefs.current[index] = el)}
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    value={digit}
                    disabled={otpLoading || maxAttemptsReached || isExpired}
                    onChange={(e) => handleDigitChange(index, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(index, e)}
                    className={`w-9 sm:w-12 h-11 sm:h-14 text-center text-lg sm:text-2xl font-bold font-mono rounded-xl border bg-gray-50 dark:bg-vault-dark text-gray-900 dark:text-gray-100 focus:outline-none transition-all ${
                      error
                        ? "border-red-400 dark:border-red-500 focus:ring-2 focus:ring-red-500"
                        : "border-gray-200 dark:border-vault-border focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                    } disabled:opacity-50`}
                  />
                ))}
              </div>
            </div>

            {/* Timer and Attempts status bar */}
            <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400 mb-6 px-1">
              <span className="flex items-center gap-1.5">
                <svg className="w-3.5 h-3.5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                {isExpired ? (
                  <span className="text-red-500 font-semibold">Code expired</span>
                ) : (
                  <span>
                    Expires in: <strong className="text-gray-700 dark:text-gray-300 font-mono">{formatTime(expirySeconds)}</strong>
                  </span>
                )}
              </span>

              <span>
                Attempts remaining: <strong className={attemptsRemaining <= 2 ? "text-amber-500" : "text-gray-700 dark:text-gray-300"}>{attemptsRemaining}</strong>
              </span>
            </div>

            {/* Verify button */}
            <button
              type="button"
              onClick={() => verifyOTP()}
              disabled={otpLoading || otpDigits.some((d) => !d) || maxAttemptsReached || isExpired}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-primary-600 to-primary-500 text-white font-semibold shadow-lg shadow-primary-500/25 hover:shadow-primary-500/40 hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
            >
              {otpLoading ? (
                <span className="inline-flex items-center gap-2">
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Verifying code…
                </span>
              ) : (
                "Verify Code"
              )}
            </button>

            {/* Resend Cooldown footer */}
            <div className="mt-5 text-center">
              {resendCooldown > 0 ? (
                <p className="text-xs text-gray-400 dark:text-gray-500">
                  Didn't receive the code? Resend in <span className="font-mono font-semibold text-gray-600 dark:text-gray-400">{resendCooldown}s</span>
                </p>
              ) : (
                <button
                  type="button"
                  onClick={handleResendOTP}
                  disabled={otpLoading}
                  className="text-xs font-semibold text-primary-500 dark:text-primary-400 hover:text-primary-400 dark:hover:text-primary-300 transition-colors"
                >
                  Resend verification code
                </button>
              )}
            </div>
          </div>
        )}

        {/* ────────────────────────────────────────────── */}
        {/* Step 3: Set and Confirm New Password Form      */}
        {/* ────────────────────────────────────────────── */}
        {step === "password" && (
          <form
            onSubmit={handleResetPassword}
            className="p-5 sm:p-8 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-xl"
          >
            <div className="space-y-5">
              {/* New Password */}
              <div>
                <label htmlFor="new-password" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  New Password
                </label>
                <div className="relative">
                  <input
                    id="new-password"
                    type={showNewPassword ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    autoFocus
                    autoComplete="new-password"
                    minLength={6}
                    className="w-full px-4 py-3 rounded-xl bg-gray-50 dark:bg-vault-dark border border-gray-200 dark:border-vault-border text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent pr-12 transition-all"
                    placeholder="Enter new password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
                    tabIndex={-1}
                    aria-label={showNewPassword ? "Hide password" : "Show password"}
                  >
                    {showNewPassword ? <EyeSlashIcon /> : <EyeIcon />}
                  </button>
                </div>
                {/* Live Password Strength Meter */}
                <PasswordStrengthMeter password={newPassword} />
              </div>

              {/* Confirm Password */}
              <div>
                <label htmlFor="confirm-password" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Confirm New Password
                </label>
                <div className="relative">
                  <input
                    id="confirm-password"
                    type={showConfirmPassword ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                    autoComplete="new-password"
                    minLength={6}
                    className={`w-full px-4 py-3 rounded-xl bg-gray-50 dark:bg-vault-dark border text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:border-transparent pr-12 transition-all ${
                      confirmPassword && confirmPassword !== newPassword
                        ? "border-red-400 dark:border-red-500 focus:ring-red-500"
                        : "border-gray-200 dark:border-vault-border focus:ring-primary-500"
                    }`}
                    placeholder="Re-enter new password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
                    tabIndex={-1}
                    aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                  >
                    {showConfirmPassword ? <EyeSlashIcon /> : <EyeIcon />}
                  </button>
                </div>
                {confirmPassword && confirmPassword !== newPassword && (
                  <p className="mt-1.5 text-xs text-red-500 dark:text-red-400">Passwords do not match.</p>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={resetLoading || !newPassword || newPassword !== confirmPassword || newPassword.length < 6}
              className="mt-6 w-full py-3 rounded-xl bg-gradient-to-r from-primary-600 to-primary-500 text-white font-semibold shadow-lg shadow-primary-500/25 hover:shadow-primary-500/40 hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
            >
              {resetLoading ? (
                <span className="inline-flex items-center gap-2">
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Updating password…
                </span>
              ) : (
                "Update Password"
              )}
            </button>
          </form>
        )}

        {/* ────────────────────────────────────────────── */}
        {/* Step 4: Success confirmation                   */}
        {/* ────────────────────────────────────────────── */}
        {step === "success" && (
          <div className="p-8 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-xl text-center">
            <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-emerald-500/10 flex items-center justify-center text-emerald-500 dark:text-emerald-400">
              <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-2">Password Updated!</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
              Your password has been securely reset. You can now use your new password to sign into your vault account.
            </p>

            <p className="text-xs text-gray-400 dark:text-gray-500 mb-4">
              Redirecting to sign in page in <strong className="text-primary-500 font-mono">{redirectCount}s</strong>…
            </p>

            <button
              type="button"
              onClick={() => navigate("/login", { replace: true })}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-primary-600 to-primary-500 text-white font-semibold shadow-lg shadow-primary-500/25 hover:shadow-primary-500/40 hover:scale-[1.02] active:scale-[0.98] transition-all duration-200"
            >
              Go to Sign In
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default ForgotPassword;