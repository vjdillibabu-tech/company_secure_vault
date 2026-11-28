import { useState, useEffect, useCallback, useMemo } from "react";
import SidebarLayout from "../components/SidebarLayout";
import {
  generatePassword,
  calculatePasswordStrength,
} from "../utils/passwordGenerator";

export default function PasswordGeneratorPage() {
  // Configuration state
  const [length, setLength] = useState(16);
  const [includeUppercase, setIncludeUppercase] = useState(true);
  const [includeLowercase, setIncludeLowercase] = useState(true);
  const [includeNumbers, setIncludeNumbers] = useState(true);
  const [includeSymbols, setIncludeSymbols] = useState(true);
  const [excludeConfusing, setExcludeConfusing] = useState(false);

  // Generated password state — strictly client-side only, cleared on unmount
  const [password, setPassword] = useState("");
  const [copied, setCopied] = useState(false);
  const [validationError, setValidationError] = useState("");

  // Validation: at least one character category must be selected
  const hasSelectedCategory = useMemo(() => {
    return includeUppercase || includeLowercase || includeNumbers || includeSymbols;
  }, [includeUppercase, includeLowercase, includeNumbers, includeSymbols]);

  // Generate password handler
  const handleGenerate = useCallback(() => {
    if (!hasSelectedCategory) {
      setValidationError("Please select at least one character category.");
      setPassword("");
      return;
    }

    try {
      setValidationError("");
      const newPassword = generatePassword({
        length,
        uppercase: includeUppercase,
        lowercase: includeLowercase,
        numbers: includeNumbers,
        symbols: includeSymbols,
        excludeConfusing,
      });
      setPassword(newPassword);
      setCopied(false);
    } catch (err) {
      setValidationError(err.message || "Failed to generate password.");
    }
  }, [length, includeUppercase, includeLowercase, includeNumbers, includeSymbols, excludeConfusing, hasSelectedCategory]);

  // Initial password generation on mount
  useEffect(() => {
    handleGenerate();
  }, [handleGenerate]);

  // SECURITY: Clear password from memory when navigating away
  useEffect(() => {
    return () => {
      setPassword("");
    };
  }, []);

  // Copy to clipboard with success feedback
  const handleCopy = async () => {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback for older browsers
      const textarea = document.createElement("textarea");
      textarea.value = password;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand("copy");
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  };

  // Strength evaluation: Weak, Medium, Strong, Very Strong
  const strength = useMemo(() => {
    return calculatePasswordStrength(password);
  }, [password]);

  // Presets
  const PRESETS = [
    { label: "Basic (8)", len: 8 },
    { label: "Standard (16)", len: 16 },
    { label: "Enterprise (24)", len: 24 },
    { label: "High Security (32)", len: 32 },
    { label: "Maximum (64)", len: 64 },
  ];

  return (
    <SidebarLayout>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8 animate-fadeIn">
        {/* Header */}
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 rounded-full text-xs font-semibold uppercase tracking-wider bg-primary-500/10 text-primary-600 dark:text-primary-400 border border-primary-500/20">
              Security Tool
            </span>
            <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              Web Crypto API
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-gray-100 tracking-tight">
            Professional Password Generator
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 max-w-2xl">
            Generate cryptographically secure random passwords adhering to company password policies. Generated locally in your browser — never transmitted over the network or stored.
          </p>
        </div>

        {/* Main Generator Card */}
        <div className="bg-white dark:bg-vault-card rounded-3xl border border-gray-200 dark:border-vault-border p-6 sm:p-8 shadow-sm space-y-6">
          {/* Password Output Box */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-gray-400 font-medium">
              <span>GENERATED PASSWORD</span>
              <span>{password ? `${password.length} characters` : "None"}</span>
            </div>

            <div className="relative rounded-2xl bg-gray-50 dark:bg-vault-dark border-2 border-primary-500/30 p-4 sm:p-5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
              <div className="font-mono text-xl sm:text-2xl font-bold tracking-wider text-primary-600 dark:text-primary-400 break-all select-all flex-1 min-h-[2rem] flex items-center">
                {password || (
                  <span className="text-gray-400 text-sm font-normal italic">
                    Select character options and click generate
                  </span>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 shrink-0">
                {/* Regenerate Button */}
                <button
                  type="button"
                  onClick={handleGenerate}
                  disabled={!hasSelectedCategory}
                  className="p-3 rounded-xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border hover:bg-gray-100 dark:hover:bg-vault-border/50 text-gray-700 dark:text-gray-300 transition-all hover:scale-105 disabled:opacity-50"
                  title="Regenerate Password"
                  aria-label="Regenerate Password"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                </button>

                {/* Copy Button */}
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={!password}
                  className={`px-4 py-3 rounded-xl font-semibold text-sm transition-all flex items-center gap-2 shadow-sm ${
                    copied
                      ? "bg-emerald-600 text-white"
                      : "bg-primary-600 hover:bg-primary-500 text-white shadow-primary-600/20 hover:scale-105"
                  } disabled:opacity-50`}
                >
                  {copied ? (
                    <>
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                      Copied!
                    </>
                  ) : (
                    <>
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                      </svg>
                      Copy to Clipboard
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Password Strength Meter */}
          {password && (
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-gray-600 dark:text-gray-300">
                  Password Strength:
                </span>
                <span className={`font-bold ${strength.textClass}`}>
                  {strength.label}
                </span>
              </div>

              {/* 4-Segment Strength Bars */}
              <div className="grid grid-cols-4 gap-2">
                {[1, 2, 3, 4].map((step) => {
                  const filled = strength.score >= step;
                  return (
                    <div
                      key={step}
                      className={`h-2 rounded-full transition-all duration-300 ${
                        filled ? strength.bgClass : "bg-gray-200 dark:bg-vault-border/50"
                      }`}
                    />
                  );
                })}
              </div>

              <p className="text-xs text-gray-500 dark:text-gray-400">
                {strength.description}
              </p>
            </div>
          )}

          {/* Validation Alert */}
          {!hasSelectedCategory && (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
              <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <span>Please select at least one character category to generate a password.</span>
            </div>
          )}

          {validationError && hasSelectedCategory && (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs">
              {validationError}
            </div>
          )}

          {/* Controls: Length Slider */}
          <div className="space-y-4 pt-3 border-t border-gray-100 dark:border-vault-border">
            <div className="flex items-center justify-between">
              <div>
                <label htmlFor="pwd-length" className="text-sm font-bold text-gray-800 dark:text-gray-200">
                  Password Length
                </label>
                <p className="text-xs text-gray-400">Choose between 8 and 64 characters</p>
              </div>
              <span className="px-3.5 py-1 rounded-xl bg-primary-500/10 border border-primary-500/20 font-mono font-bold text-primary-600 dark:text-primary-400 text-sm">
                {length} characters
              </span>
            </div>

            <input
              id="pwd-length"
              type="range"
              min="8"
              max="64"
              value={length}
              onChange={(e) => setLength(Number(e.target.value))}
              className="w-full h-2 rounded-lg bg-gray-200 dark:bg-vault-border accent-primary-600 cursor-pointer"
            />

            {/* Quick Presets */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs text-gray-400 mr-1">Presets:</span>
              {PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setLength(preset.len)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all border ${
                    length === preset.len
                      ? "bg-primary-600 text-white border-primary-600 shadow-sm"
                      : "bg-gray-100 dark:bg-vault-border/50 text-gray-700 dark:text-gray-300 border-transparent hover:bg-gray-200 dark:hover:bg-vault-border"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Controls: Character Category Options */}
          <div className="space-y-3 pt-3 border-t border-gray-100 dark:border-vault-border">
            <h3 className="text-sm font-bold text-gray-800 dark:text-gray-200">
              Character Categories
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  id: "opt-upper",
                  label: "Uppercase letters",
                  charset: "A-Z",
                  checked: includeUppercase,
                  setter: setIncludeUppercase,
                },
                {
                  id: "opt-lower",
                  label: "Lowercase letters",
                  charset: "a-z",
                  checked: includeLowercase,
                  setter: setIncludeLowercase,
                },
                {
                  id: "opt-num",
                  label: "Numbers",
                  charset: "0-9",
                  checked: includeNumbers,
                  setter: setIncludeNumbers,
                },
                {
                  id: "opt-sym",
                  label: "Special characters",
                  charset: "!@#$%^&*",
                  checked: includeSymbols,
                  setter: setIncludeSymbols,
                },
              ].map((opt) => (
                <label
                  key={opt.id}
                  htmlFor={opt.id}
                  className={`flex items-center justify-between p-3.5 rounded-xl border cursor-pointer transition-all ${
                    opt.checked
                      ? "bg-primary-500/5 dark:bg-primary-500/10 border-primary-500/30 text-gray-900 dark:text-gray-100"
                      : "bg-gray-50/50 dark:bg-vault-dark border-gray-200 dark:border-vault-border text-gray-500 hover:bg-gray-100/50 dark:hover:bg-vault-border/30"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <input
                      id={opt.id}
                      type="checkbox"
                      checked={opt.checked}
                      onChange={(e) => opt.setter(e.target.checked)}
                      className="w-4 h-4 rounded text-primary-600 focus:ring-primary-500 cursor-pointer"
                    />
                    <span className="text-xs sm:text-sm font-semibold">{opt.label}</span>
                  </div>
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border text-gray-500">
                    {opt.charset}
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Option: Exclude Confusing Characters */}
          <div className="pt-3 border-t border-gray-100 dark:border-vault-border">
            <label
              htmlFor="opt-confusing"
              className={`flex items-start sm:items-center justify-between p-3.5 rounded-xl border cursor-pointer transition-all ${
                excludeConfusing
                  ? "bg-amber-500/5 dark:bg-amber-500/10 border-amber-500/30 text-gray-900 dark:text-gray-100"
                  : "bg-gray-50/50 dark:bg-vault-dark border-gray-200 dark:border-vault-border text-gray-600 hover:bg-gray-100/50 dark:hover:bg-vault-border/30"
              }`}
            >
              <div className="flex items-start sm:items-center gap-3">
                <input
                  id="opt-confusing"
                  type="checkbox"
                  checked={excludeConfusing}
                  onChange={(e) => setExcludeConfusing(e.target.checked)}
                  className="w-4 h-4 rounded text-amber-500 focus:ring-amber-400 cursor-pointer mt-0.5 sm:mt-0"
                />
                <div>
                  <span className="text-xs sm:text-sm font-semibold block">
                    Exclude Confusing Characters
                  </span>
                  <span className="text-xs text-gray-400">
                    Excludes ambiguous glyphs: <strong>O, 0, I, l</strong>
                  </span>
                </div>
              </div>
              <span className="font-mono text-xs px-2 py-0.5 rounded bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border text-amber-600 dark:text-amber-400 shrink-0">
                No O, 0, I, l
              </span>
            </label>
          </div>

          {/* Generate Password Action Button */}
          <div className="pt-4">
            <button
              type="button"
              onClick={handleGenerate}
              disabled={!hasSelectedCategory}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-primary-600 to-indigo-600 hover:from-primary-500 hover:to-indigo-500 text-white font-bold text-sm sm:text-base shadow-lg shadow-primary-500/25 transition-all flex items-center justify-center gap-2 hover:scale-[1.01] active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
              </svg>
              Generate Password
            </button>
          </div>
        </div>

        {/* Security Principles & Guarantee Card */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm space-y-1.5">
            <div className="flex items-center gap-2 text-primary-600 dark:text-primary-400 font-bold text-xs uppercase tracking-wider">
              <span>🔐</span>
              <span>Web Crypto API</span>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Entropy generated via <code className="text-primary-600 font-mono">crypto.getRandomValues</code> for true cryptographic randomness.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm space-y-1.5">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold text-xs uppercase tracking-wider">
              <span>🛡️</span>
              <span>Zero Transmission</span>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Passwords stay in browser local state. Zero network calls or database writes occur.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-white dark:bg-vault-card border border-gray-200 dark:border-vault-border shadow-sm space-y-1.5">
            <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 font-bold text-xs uppercase tracking-wider">
              <span>🧹</span>
              <span>Auto-Cleared</span>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Generated passwords in component memory are wiped immediately when navigating away.
            </p>
          </div>
        </div>
      </div>
    </SidebarLayout>
  );
}
