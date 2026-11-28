import { useState, useEffect, useCallback, useMemo } from "react";
import {
  generatePassword,
  calculatePasswordStrength,
} from "../utils/passwordGenerator";

function PasswordGenerator({ onGenerate }) {
  const [length, setLength] = useState(20);
  const [options, setOptions] = useState({
    uppercase: true,
    lowercase: true,
    numbers: true,
    symbols: true,
  });
  const [excludeConfusing, setExcludeConfusing] = useState(false);
  const [generated, setGenerated] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  const hasSelectedCategory = useMemo(() => {
    return options.uppercase || options.lowercase || options.numbers || options.symbols;
  }, [options]);

  const toggleOption = (key) => {
    setOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const generate = useCallback(() => {
    if (!hasSelectedCategory) {
      setError("Select at least one character category.");
      setGenerated("");
      return;
    }

    try {
      setError("");
      const pwd = generatePassword({
        length,
        uppercase: options.uppercase,
        lowercase: options.lowercase,
        numbers: options.numbers,
        symbols: options.symbols,
        excludeConfusing,
      });
      setGenerated(pwd);
      setCopied(false);
    } catch (err) {
      setError(err.message || "Failed to generate password.");
    }
  }, [length, options, excludeConfusing, hasSelectedCategory]);

  // Initial generation on mount
  useEffect(() => {
    generate();
  }, [generate]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      setGenerated("");
    };
  }, []);

  const handleUse = () => {
    if (generated && onGenerate) {
      onGenerate(generated);
    }
  };

  const handleCopy = async () => {
    if (!generated) return;
    try {
      await navigator.clipboard.writeText(generated);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
      const textarea = document.createElement("textarea");
      textarea.value = generated;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand("copy");
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  };

  const strength = useMemo(() => {
    return calculatePasswordStrength(generated);
  }, [generated]);

  return (
    <div className="rounded-xl bg-gray-50/50 dark:bg-vault-dark/50 border border-gray-200 dark:border-vault-border p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
          </svg>
          Password Generator
        </h4>
        <span className="text-[10px] font-mono text-gray-400">Web Crypto API</span>
      </div>

      {/* Length slider */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-xs text-gray-500">Length</span>
          <span className="text-xs font-mono text-primary-600 dark:text-primary-400 bg-primary-500/10 px-1.5 py-0.5 rounded font-bold">
            {length}
          </span>
        </div>
        <input
          type="range"
          min="8"
          max="64"
          value={length}
          onChange={(e) => setLength(parseInt(e.target.value, 10))}
          className="w-full h-1.5 rounded-full appearance-none cursor-pointer accent-primary-500 bg-gray-200 dark:bg-vault-border"
        />
        <div className="flex justify-between text-[10px] text-gray-400 font-mono mt-0.5">
          <span>8</span>
          <span>16</span>
          <span>32</span>
          <span>64</span>
        </div>
      </div>

      {/* Character options */}
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {[
            { key: "uppercase", label: "A-Z (Uppercase)" },
            { key: "lowercase", label: "a-z (Lowercase)" },
            { key: "numbers", label: "0-9 (Numbers)" },
            { key: "symbols", label: "!@#$%^&* (Special)" },
          ].map(({ key, label }) => (
            <button
              key={key}
              type="button"
              onClick={() => toggleOption(key)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-all ${
                options[key]
                  ? "bg-primary-500/10 text-primary-600 dark:text-primary-400 border-primary-500/20"
                  : "bg-white dark:bg-vault-dark text-gray-500 dark:text-gray-600 border-gray-200 dark:border-vault-border hover:text-gray-600 dark:hover:text-gray-400"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Confusing characters toggle */}
        <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-gray-600 dark:text-gray-400 pt-1">
          <input
            type="checkbox"
            checked={excludeConfusing}
            onChange={(e) => setExcludeConfusing(e.target.checked)}
            className="w-3.5 h-3.5 text-primary-600 rounded border-gray-300 dark:border-vault-border focus:ring-primary-500 dark:bg-vault-dark"
          />
          <span>Exclude confusing characters (<code className="font-mono text-gray-500">O, 0, I, l</code>)</span>
        </label>
      </div>

      {/* Validation alert */}
      {error && (
        <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 text-xs">
          ⚠️ {error}
        </div>
      )}

      {/* Strength meter */}
      {generated && (
        <div className="space-y-1 pt-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-gray-400">Strength:</span>
            <span className={`font-semibold ${strength.textClass}`}>
              {strength.label}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1 h-1.5 w-full bg-gray-200 dark:bg-vault-border/50 rounded-full overflow-hidden p-0.5">
            {[1, 2, 3, 4].map((step) => (
              <div
                key={step}
                className={`h-full rounded-full transition-all duration-300 ${
                  strength.bars >= step ? strength.bgClass : "bg-transparent"
                }`}
              />
            ))}
          </div>
        </div>
      )}

      {/* Generate & Regenerate button */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={generate}
          disabled={!hasSelectedCategory}
          className="flex-1 py-2 rounded-lg bg-primary-600 hover:bg-primary-500 text-white text-xs font-semibold shadow-sm transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          {generated ? "Regenerate Password" : "Generate Password"}
        </button>
      </div>

      {/* Generated password display */}
      {generated && (
        <div className="space-y-2 pt-1">
          <div className="flex items-center gap-2 p-2.5 rounded-lg bg-white dark:bg-vault-dark border border-gray-200 dark:border-vault-border">
            <code className="flex-1 text-xs sm:text-sm text-emerald-600 dark:text-emerald-400 font-mono break-all select-all">
              {generated}
            </code>
            <button
              type="button"
              onClick={handleCopy}
              className="shrink-0 p-1.5 rounded-lg text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-vault-border/50 transition-all flex items-center gap-1 text-xs"
              title="Copy to clipboard"
            >
              {copied ? (
                <>
                  <svg className="w-3.5 h-3.5 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  <span className="text-emerald-500 font-medium">Copied!</span>
                </>
              ) : (
                <>
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>

          {onGenerate && (
            <button
              type="button"
              onClick={handleUse}
              className="w-full py-1.5 rounded-lg bg-primary-500/10 text-primary-600 dark:text-primary-400 text-xs font-semibold border border-primary-500/20 hover:bg-primary-500/20 transition-all"
            >
              Use This Password
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default PasswordGenerator;
