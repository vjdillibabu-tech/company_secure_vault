/**
 * ────────────────────────────────────────────────────────────────────────────
 * SecurityArtwork — Premium Cybersecurity Visual Component (Borderless)
 * ────────────────────────────────────────────────────────────────────────────
 * Displays the approved metallic shield, glowing padlock, and cybersecurity
 * digital network artwork cleanly and borderlessly, naturally blending into
 * the dark navy background without any rectangular frame, border stroke,
 * or corner decorations.
 */
export default function SecurityArtwork({
  size = "hero", // "hero" | "panel" | "compact"
  className = "",
  showBadges = true,
}) {
  // Size constraints for different sections
  const dimensions = {
    hero: "max-w-[360px] sm:max-w-[440px] lg:max-w-[500px]",
    panel: "max-w-[320px] sm:max-w-[380px] lg:max-w-[420px]",
    compact: "max-w-[260px] sm:max-w-[300px]",
  }[size] || size;

  return (
    <div className={`relative flex items-center justify-center select-none ${className}`}>
      {/* ── Volumetric Radial Backdrop Glow ── */}
      <div className="absolute w-[95%] h-[95%] bg-gradient-to-tr from-cyan-500/30 via-blue-600/25 to-purple-600/25 rounded-full blur-[90px] pointer-events-none animate-pulse-slow" />

      {/* ── Outer Artwork Assembly Container ── */}
      <div className={`relative w-full ${dimensions} aspect-square flex items-center justify-center`}>
        {/* Luminous Cyber Pedestal Glow beneath the artwork */}
        <div className="absolute -bottom-6 w-4/5 h-10 bg-gradient-to-r from-transparent via-cyan-400/35 to-transparent blur-lg rounded-full pointer-events-none" />

        {/* ── Borderless Artwork Display (No Frame, No Border Stroke, No Corner Accents) ── */}
        <div className="relative w-full h-full flex items-center justify-center group">
          {/* Inner Image Container with Soft Feathering to blend seamlessly into Dark Navy */}
          <div
            className="relative w-full h-full overflow-hidden flex items-center justify-center"
            style={{
              WebkitMaskImage:
                "radial-gradient(ellipse 92% 92% at 50% 50%, black 58%, rgba(0, 0, 0, 0.85) 76%, transparent 100%)",
              maskImage:
                "radial-gradient(ellipse 92% 92% at 50% 50%, black 58%, rgba(0, 0, 0, 0.85) 76%, transparent 100%)",
            }}
          >
            <img
              src="/security-shield-network.jpg"
              alt="Company Vault Metallic Shield and Digital Cybersecurity Network"
              className="w-full h-full object-cover object-center transform transition-transform duration-700 ease-out group-hover:scale-105"
              loading="eager"
            />
          </div>
        </div>

        {/* ── Floating Holographic Pills / Badges ── */}
        {showBadges && (
          <>
            {/* Top-Left: Role-Based Access */}
            <div className="absolute -top-3 left-1 sm:-top-4 sm:-left-3 z-20 animate-float-slow scale-90 sm:scale-100 origin-top-left pointer-events-none">
              <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-slate-900/85 border border-cyan-400/35 backdrop-blur-xl shadow-xl shadow-cyan-500/15">
                <div className="w-6 h-6 rounded-lg bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0">
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                  </svg>
                </div>
                <div>
                  <div className="text-[11px] font-bold text-white tracking-wide">Shield Architecture</div>
                  <div className="text-[9px] text-cyan-300 font-medium">Military-Grade Defense</div>
                </div>
              </div>
            </div>

            {/* Bottom-Right: AES-256-GCM Envelope */}
            <div className="absolute -bottom-3 right-1 sm:-bottom-4 sm:-right-3 z-20 animate-float-delayed scale-90 sm:scale-100 origin-bottom-right pointer-events-none">
              <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-slate-900/85 border border-indigo-400/35 backdrop-blur-xl shadow-xl shadow-indigo-500/15">
                <div className="w-6 h-6 rounded-lg bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center text-indigo-300 shrink-0">
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                  </svg>
                </div>
                <div>
                  <div className="text-[11px] font-bold text-white tracking-wide">AES-256-GCM Vault</div>
                  <div className="text-[9px] text-emerald-400 font-medium">Zero-Trust Protected</div>
                </div>
              </div>
            </div>
          </>
        )}

        {/* ── Floating Cyber Particle Cubes ── */}
        <div className="absolute -top-1 right-8 w-3 h-3 bg-cyan-400/50 border border-cyan-300 rounded-[2px] rotate-45 pointer-events-none animate-particle-drift" />
        <div className="absolute bottom-6 -left-2 w-2.5 h-2.5 bg-blue-400/50 border border-blue-300 rounded-[2px] -rotate-12 pointer-events-none animate-particle-drift-reverse" style={{ animationDelay: "2s" }} />
        <div className="absolute top-1/2 -right-3 w-2 h-2 bg-purple-400/60 rounded-full blur-[0.5px] pointer-events-none animate-particle-drift" style={{ animationDelay: "3.5s" }} />
      </div>
    </div>
  );
}
