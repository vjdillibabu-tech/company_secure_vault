import { useId } from "react";

/**
 * ────────────────────────────────────────────────────────────────────────────
 * CompanyVaultLogo — Approved Shield + Padlock Brand Symbol
 * ────────────────────────────────────────────────────────────────────────────
 * Recreated with exact visual fidelity from the approved reference design:
 * - Premium metallic silver / brushed titanium shield
 * - Brilliant electric cyan glowing shield outline
 * - Strong metallic padlock centered with chrome shackle and rivets
 * - Dark 3D keyhole
 * - Subtle ambient cyan glow backlight & gentle breathing pulse
 * - Respects prefers-reduced-motion
 */
export default function CompanyVaultLogo({
  size = "md",
  className = "",
  withText = false,
  showSubtitle = false,
  textClassName = "",
  animated = true,
}) {
  const uniqueId = useId().replace(/:/g, "");

  // Size mapping for the shield emblem (maintaining crisp aspect ratio)
  const sizeMap = {
    xs: "w-6 h-7",
    sm: "w-8 h-9",
    md: "w-10 h-12",
    lg: "w-14 h-16",
    xl: "w-20 h-24",
    "2xl": "w-28 h-32",
  };

  const emblemClass = sizeMap[size] || size;

  const logoMark = (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 ${emblemClass} ${className} ${
        animated ? "group" : ""
      }`}
    >
      <style>{`
        @keyframes cvLogoCyanPulse-${uniqueId} {
          0%, 100% {
            opacity: 0.6;
            filter: drop-shadow(0 0 8px rgba(0, 240, 255, 0.45));
          }
          50% {
            opacity: 0.95;
            filter: drop-shadow(0 0 16px rgba(0, 240, 255, 0.8));
          }
        }
        @keyframes cvShackleGlint-${uniqueId} {
          0%, 100% { opacity: 0.7; }
          50% { opacity: 1; }
        }
        .cv-cyan-pulse-${uniqueId} {
          animation: cvLogoCyanPulse-${uniqueId} 4s ease-in-out infinite;
        }
        .cv-glint-${uniqueId} {
          animation: cvShackleGlint-${uniqueId} 3s ease-in-out infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .cv-cyan-pulse-${uniqueId}, .cv-glint-${uniqueId} {
            animation: none !important;
          }
        }
      `}</style>

      {/* Volumetric Cyan Ambient Aura behind the shield */}
      <div
        className={`absolute -inset-1 rounded-full bg-cyan-500/20 blur-md pointer-events-none transition-all duration-300 ${
          animated
            ? "cv-cyan-pulse-" + uniqueId + " group-hover:bg-cyan-400/35 group-hover:scale-105"
            : "opacity-50"
        }`}
      />

      <svg
        viewBox="0 0 100 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full relative z-10 transition-transform duration-300 group-hover:scale-105"
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          {/* Outer Shield Metallic Rim Gradient (Titanium/Silver Steel) */}
          <linearGradient
            id={`shieldRimGrad-${uniqueId}`}
            x1="15"
            y1="11"
            x2="85"
            y2="113"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#f8fafc" />
            <stop offset="18%" stopColor="#cbd5e1" />
            <stop offset="42%" stopColor="#64748b" />
            <stop offset="70%" stopColor="#334155" />
            <stop offset="88%" stopColor="#94a3b8" />
            <stop offset="100%" stopColor="#1e293b" />
          </linearGradient>

          {/* Outer Shield Specular Bevel Highlight */}
          <linearGradient
            id={`bevelLight-${uniqueId}`}
            x1="12"
            y1="12"
            x2="88"
            y2="40"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
            <stop offset="50%" stopColor="#94a3b8" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#1e293b" stopOpacity="0.8" />
          </linearGradient>

          {/* Inner Shield Titanium Plate Gradient */}
          <radialGradient
            id={`shieldPlateGrad-${uniqueId}`}
            cx="50"
            cy="45"
            r="45"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#1e293b" />
            <stop offset="45%" stopColor="#0f172a" />
            <stop offset="80%" stopColor="#090d16" />
            <stop offset="100%" stopColor="#020617" />
          </radialGradient>

          {/* Electric Cyan Neon Glow Filter */}
          <filter id={`neonCyanGlow-${uniqueId}`} x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="2.4" result="blur1" />
            <feGaussianBlur stdDeviation="4.8" result="blur2" />
            <feMerge>
              <feMergeNode in="blur2" />
              <feMergeNode in="blur1" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          {/* Padlock Cyan Ambient Backlight Filter */}
          <filter id={`padlockBacklight-${uniqueId}`} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3.8" result="blur" />
            <feComponentTransfer in="blur" result="boost">
              <feFuncA type="linear" slope="1.8" />
            </feComponentTransfer>
            <feMerge>
              <feMergeNode in="boost" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          {/* Chrome Shackle Multi-Stop Metallic Gradient */}
          <linearGradient
            id={`chromeShackle-${uniqueId}`}
            x1="38"
            y1="24"
            x2="62"
            y2="52"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#475569" />
            <stop offset="20%" stopColor="#e2e8f0" />
            <stop offset="35%" stopColor="#ffffff" />
            <stop offset="55%" stopColor="#94a3b8" />
            <stop offset="75%" stopColor="#334155" />
            <stop offset="90%" stopColor="#64748b" />
            <stop offset="100%" stopColor="#1e293b" />
          </linearGradient>

          {/* Padlock Outer Metallic Body Gradient */}
          <linearGradient
            id={`padlockBodyGrad-${uniqueId}`}
            x1="32"
            y1="46"
            x2="68"
            y2="80"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#f8fafc" />
            <stop offset="15%" stopColor="#cbd5e1" />
            <stop offset="40%" stopColor="#64748b" />
            <stop offset="70%" stopColor="#334155" />
            <stop offset="90%" stopColor="#64748b" />
            <stop offset="100%" stopColor="#0f172a" />
          </linearGradient>

          {/* Padlock Recessed Faceplate */}
          <linearGradient
            id={`padlockFaceplate-${uniqueId}`}
            x1="36"
            y1="50"
            x2="64"
            y2="76"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#1e293b" />
            <stop offset="30%" stopColor="#334155" />
            <stop offset="60%" stopColor="#475569" />
            <stop offset="85%" stopColor="#1e293b" />
            <stop offset="100%" stopColor="#0f172a" />
          </linearGradient>

          {/* Silver Rivet Radial Gradient */}
          <radialGradient id={`rivetGrad-${uniqueId}`} cx="35%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="40%" stopColor="#cbd5e1" />
            <stop offset="80%" stopColor="#475569" />
            <stop offset="100%" stopColor="#0f172a" />
          </radialGradient>
        </defs>

        {/* ════════ 1. OUTER METALLIC SHIELD RIM ════════ */}
        <path
          d="M 50 11 C 66 11 82 13 89 17 C 91 22 92 48 90 58 C 87 79 71 100 50 113 C 29 100 13 79 10 58 C 8 48 9 22 11 17 C 18 13 34 11 50 11 Z"
          fill={`url(#shieldRimGrad-${uniqueId})`}
          stroke={`url(#bevelLight-${uniqueId})`}
          strokeWidth="1.2"
          strokeLinejoin="round"
        />

        {/* Left Specular Glint on Outer Rim */}
        <path
          d="M 50 11 C 34 11 18 13 11 17 C 9 22 8 48 10 58 C 13 79 29 100 50 113 L 50 11 Z"
          fill="#ffffff"
          opacity="0.08"
        />

        {/* Outer Rim Steel Rivets */}
        <circle cx="28" cy="14" r="1.5" fill={`url(#rivetGrad-${uniqueId})`} />
        <circle cx="72" cy="14" r="1.5" fill={`url(#rivetGrad-${uniqueId})`} />
        <circle cx="13" cy="22" r="1.5" fill={`url(#rivetGrad-${uniqueId})`} />
        <circle cx="87" cy="22" r="1.5" fill={`url(#rivetGrad-${uniqueId})`} />
        <circle cx="10.5" cy="50" r="1.5" fill={`url(#rivetGrad-${uniqueId})`} />
        <circle cx="89.5" cy="50" r="1.5" fill={`url(#rivetGrad-${uniqueId})`} />
        <circle cx="23" cy="84" r="1.5" fill={`url(#rivetGrad-${uniqueId})`} />
        <circle cx="77" cy="84" r="1.5" fill={`url(#rivetGrad-${uniqueId})`} />
        <circle cx="41" cy="104" r="1.5" fill={`url(#rivetGrad-${uniqueId})`} />
        <circle cx="59" cy="104" r="1.5" fill={`url(#rivetGrad-${uniqueId})`} />

        {/* ════════ 2. BRIGHT ELECTRIC CYAN GLOWING OUTLINE ════════ */}
        {/* Soft Neon Glow Core */}
        <path
          d="M 50 18 C 63 18 76 20 81 23 C 83 27 84 48 82 55 C 79 73 66 91 50 103 C 34 91 21 73 18 55 C 16 48 17 27 19 23 C 24 20 37 18 50 18 Z"
          stroke="#00f0ff"
          strokeWidth="3.2"
          fill="none"
          filter={`url(#neonCyanGlow-${uniqueId})`}
          className={animated ? `cv-cyan-pulse-${uniqueId}` : ""}
          opacity="0.95"
        />
        {/* Sharp High-Intensity Electric Core */}
        <path
          d="M 50 18 C 63 18 76 20 81 23 C 83 27 84 48 82 55 C 79 73 66 91 50 103 C 34 91 21 73 18 55 C 16 48 17 27 19 23 C 24 20 37 18 50 18 Z"
          stroke="#e0ffff"
          strokeWidth="1.2"
          fill="none"
          opacity="0.95"
        />

        {/* ════════ 3. INNER SHIELD TITANIUM PLATE ════════ */}
        <path
          d="M 50 20.5 C 62 20.5 74 22 78.5 24.5 C 80.5 28 81 48 79.5 54 C 76.5 70.5 64.5 87.5 50 99 C 35.5 87.5 23.5 70.5 20.5 54 C 19 48 19.5 28 21.5 24.5 C 26 22 38 20.5 50 20.5 Z"
          fill={`url(#shieldPlateGrad-${uniqueId})`}
          stroke="#0e7490"
          strokeWidth="0.8"
        />

        {/* Center Division Seam */}
        <line x1="50" y1="21" x2="50" y2="98" stroke="#000000" strokeWidth="1.2" opacity="0.6" />
        <line x1="50.6" y1="21" x2="50.6" y2="98" stroke="#38bdf8" strokeWidth="0.4" opacity="0.4" />

        {/* Subtle Cyber Circuit Traces on Plate */}
        <path d="M 26 36 H 36 L 41 41 H 46" stroke="#0891b2" strokeWidth="0.6" opacity="0.35" fill="none" />
        <path d="M 74 36 H 64 L 59 41 H 54" stroke="#0891b2" strokeWidth="0.6" opacity="0.35" fill="none" />
        <path d="M 28 68 H 36 L 42 74" stroke="#0891b2" strokeWidth="0.6" opacity="0.3" fill="none" />
        <path d="M 72 68 H 64 L 58 74" stroke="#0891b2" strokeWidth="0.6" opacity="0.3" fill="none" />

        {/* ════════ 4. CENTRAL METALLIC PADLOCK ════════ */}
        {/* Cyan Ambient Backlight behind lock */}
        <ellipse
          cx="50"
          cy="56"
          rx="22"
          ry="20"
          fill="#00f0ff"
          opacity="0.35"
          filter={`url(#padlockBacklight-${uniqueId})`}
        />

        {/* Shackle Under-Shadow */}
        <path
          d="M 40.5 50 V 38 C 40.5 29.5 44.5 24 50 24 C 55.5 24 59.5 29.5 59.5 38 V 50"
          stroke="#020617"
          strokeWidth="6.5"
          strokeLinecap="round"
          fill="none"
        />

        {/* Chrome Shackle */}
        <path
          d="M 40.5 50 V 38 C 40.5 29.5 44.5 24 50 24 C 55.5 24 59.5 29.5 59.5 38 V 50"
          stroke={`url(#chromeShackle-${uniqueId})`}
          strokeWidth="5.2"
          strokeLinecap="round"
          fill="none"
        />

        {/* Shackle Specular Glint */}
        <path
          d="M 47 25 C 48.5 24.5 51.5 24.5 53 25"
          stroke="#ffffff"
          strokeWidth="1.6"
          strokeLinecap="round"
          fill="none"
          className={animated ? `cv-glint-${uniqueId}` : ""}
        />

        {/* Shackle Cyan Rim Light Reflection */}
        <path
          d="M 42 46 V 38 C 42 32 44.5 27 48 26"
          stroke="#22d3ee"
          strokeWidth="0.9"
          strokeLinecap="round"
          fill="none"
          opacity="0.8"
        />

        {/* Padlock Body Drop Shadow */}
        <polygon
          points="34,51 66,51 70,55 70,75 66,79 34,79 30,75 30,55"
          fill="#020617"
          opacity="0.85"
        />

        {/* Padlock Chamfered Outer Body (Silver Steel) */}
        <polygon
          points="35,50 65,50 69,54 69,74 65,78 35,78 31,74 31,54"
          fill={`url(#padlockBodyGrad-${uniqueId})`}
          stroke="#f1f5f9"
          strokeWidth="0.9"
        />

        {/* Padlock Inner Recessed Plate */}
        <polygon
          points="38,53 62,53 65.5,56.5 65.5,71.5 62,75 38,75 34.5,71.5 34.5,56.5"
          fill={`url(#padlockFaceplate-${uniqueId})`}
          stroke="#0e7490"
          strokeWidth="0.7"
        />

        {/* Padlock Corner Rivets / Bolts */}
        <circle cx="37" cy="55.5" r="1.4" fill={`url(#rivetGrad-${uniqueId})`} />
        <circle cx="63" cy="55.5" r="1.4" fill={`url(#rivetGrad-${uniqueId})`} />
        <circle cx="37" cy="72.5" r="1.4" fill={`url(#rivetGrad-${uniqueId})`} />
        <circle cx="63" cy="72.5" r="1.4" fill={`url(#rivetGrad-${uniqueId})`} />

        {/* Padlock Bevel Edge Highlights */}
        <line x1="37" y1="51" x2="63" y2="51" stroke="#ffffff" strokeWidth="0.8" opacity="0.7" />
        <line x1="37" y1="77" x2="63" y2="77" stroke="#090d16" strokeWidth="0.8" opacity="0.9" />

        {/* ════════ 5. KEYHOLE ════════ */}
        {/* Keyhole Inset Shadow */}
        <ellipse cx="50" cy="62" rx="4.5" ry="4.5" fill="#020617" />
        <polygon points="46.5,63 53.5,63 55,71.5 45,71.5" fill="#020617" />

        {/* Keyhole Beveled Rim */}
        <circle cx="50" cy="61.5" r="3.4" stroke="#475569" strokeWidth="0.7" fill="#000000" />
        <path d="M 48 62 L 52 62 L 53.2 70 L 46.8 70 Z" fill="#000000" stroke="#475569" strokeWidth="0.7" />

        {/* Keyhole Deep Dark Core */}
        <circle cx="50" cy="61.5" r="2.8" fill="#020408" />
        <path d="M 48.5 62 L 51.5 62 L 52.6 69.5 L 47.4 69.5 Z" fill="#020408" />

        {/* Subtle Cyan Bottom Glow in Keyhole */}
        <line x1="48" y1="69.8" x2="52" y2="69.8" stroke="#00f0ff" strokeWidth="0.8" opacity="0.6" />
      </svg>
    </div>
  );

  if (!withText && !showSubtitle) {
    return logoMark;
  }

  return (
    <div className="flex items-center gap-3">
      {logoMark}
      <div className="text-left select-none">
        <span className={`font-extrabold tracking-tight text-white ${textClassName || "text-lg"}`}>
          Company{" "}
          <span className="bg-gradient-to-r from-primary-400 via-cyan-400 to-cyan-300 bg-clip-text text-transparent">
            Vault
          </span>
        </span>
        {showSubtitle && (
          <p className="text-[10px] text-gray-400 font-medium tracking-wide">ORGANIZATION SECURITY</p>
        )}
      </div>
    </div>
  );
}
