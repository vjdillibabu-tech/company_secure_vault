import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { getDashboardPath } from "../config/credentialConfig";
import CompanyVaultLogo from "../components/CompanyVaultLogo";
import SecurityArtwork from "../components/SecurityArtwork";
import CyberBackground from "../components/CyberBackground";

function Home() {
  const { user, api } = useAuth();
  const [health, setHealth] = useState(null);
  const [activeSection, setActiveSection] = useState("home");
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Fetch real API & Database status
  useEffect(() => {
    api
      .get("/health")
      .then((res) => setHealth(res.data))
      .catch(() => setHealth({ status: "unreachable", database: "disconnected" }));
  }, [api]);

  // Track active section and navbar blur on scroll
  useEffect(() => {
    const sections = ["home", "features", "security", "about"];
    const handleScroll = () => {
      const scrollPos = window.scrollY + 160;
      for (const sectionId of sections) {
        const el = document.getElementById(sectionId);
        if (el) {
          const top = el.offsetTop;
          const height = el.offsetHeight;
          if (scrollPos >= top && scrollPos < top + height) {
            setActiveSection(sectionId);
            break;
          }
        }
      }
      setIsScrolled(window.scrollY > 20);
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Smooth scroll handler
  const scrollToSection = (id) => {
    const el = document.getElementById(id);
    if (el) {
      const navOffset = 80;
      const elTop = el.getBoundingClientRect().top + window.pageYOffset - navOffset;
      window.scrollTo({ top: elTop, behavior: "smooth" });
    }
    setMobileMenuOpen(false);
  };

  // Determine Dashboard destination
  const dashboardHref = user ? getDashboardPath(user.role) : "/dashboard";

  return (
    <div className="min-h-screen bg-[#050B18] text-slate-100 selection:bg-primary-500/30 selection:text-white relative overflow-x-hidden">
      {/* ── Animated Digital Cybersecurity Background (Floating 3D Cubes, Pulsing Dots & Slashes) ── */}
      <CyberBackground />

      {/* ══════════════════════════════════════════════════════════════════
          2. TOP NAVIGATION BAR (STICKY & FUNCTIONAL)
          ══════════════════════════════════════════════════════════════════ */}
      <header
        className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
          isScrolled
            ? "bg-slate-950/80 backdrop-blur-xl border-b border-white/10 shadow-2xl shadow-black/40 py-3"
            : "bg-transparent border-b border-transparent py-5"
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative flex items-center justify-between">
          {/* Brand Logo with New Unified Shield + Lock Identity */}
          <button
            onClick={() => scrollToSection("home")}
            className="flex items-center gap-3 group focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 rounded-xl"
            aria-label="Company Vault Home"
          >
            <CompanyVaultLogo size="sm" withText={true} />
          </button>

          {/* Desktop Center Pill Navigation */}
          <nav
            aria-label="Main Navigation"
            className="hidden md:flex md:absolute md:left-1/2 md:-translate-x-1/2 items-center gap-1 p-1 rounded-full bg-slate-900/70 border border-white/10 backdrop-blur-md shadow-inner"
          >
            {[
              { id: "home", label: "Home", icon: "M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" },
              { id: "features", label: "Features", icon: "M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" },
              { id: "security", label: "Security", icon: "M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" },
              { id: "about", label: "About", icon: "M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" },
            ].map((tab) => {
              const active = activeSection === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => scrollToSection(tab.id)}
                  className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all duration-200 flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 ${
                    active
                      ? "bg-gradient-to-r from-primary-600 to-indigo-600 text-white shadow-md shadow-primary-500/30 scale-[1.02]"
                      : "text-slate-300 hover:text-white hover:bg-white/5"
                  }`}
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d={tab.icon} />
                  </svg>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Mobile Hamburger Toggle */}
          <div className="flex md:hidden items-center gap-2">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 rounded-xl bg-slate-900/80 border border-white/10 text-slate-300 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
            >
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                {mobileMenuOpen ? (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
                )}
              </svg>
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden px-4 pt-3 pb-5 bg-slate-950/95 backdrop-blur-2xl border-b border-white/10 animate-fadeIn">
            <div className="flex flex-col gap-2">
              {[
                { id: "home", label: "Home" },
                { id: "features", label: "Features" },
                { id: "security", label: "Security" },
                { id: "about", label: "About" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => scrollToSection(tab.id)}
                  className={`text-left px-4 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                    activeSection === tab.id
                      ? "bg-primary-600/20 text-cyan-400 border border-primary-500/30"
                      : "text-slate-300 hover:text-white hover:bg-white/5"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      {/* ══════════════════════════════════════════════════════════════════
          3. HERO SECTION – GRAND 3D CYBERSECURITY EXPERIENCE
          ══════════════════════════════════════════════════════════════════ */}
      <section id="home" className="relative z-10 pt-32 sm:pt-40 pb-16 lg:pb-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center min-h-[580px]">
            {/* Left Content (Cols 1-7) */}
            <div className="lg:col-span-7 space-y-7 text-center lg:text-left">
              {/* Enterprise Security Pill Badge */}
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs sm:text-sm font-semibold tracking-wide shadow-sm backdrop-blur-md">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>Enterprise-Grade Security</span>
                <svg className="w-4 h-4 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>

              {/* Main Heading */}
              <div className="space-y-2">
                <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black text-white tracking-tight leading-[1.12]">
                  Company{" "}
                  <span className="bg-gradient-to-r from-primary-400 via-indigo-300 to-cyan-400 bg-clip-text text-transparent">
                    Vault
                  </span>
                  <br />
                  Your Company’s Security,{" "}
                  <span className="bg-gradient-to-r from-cyan-400 via-teal-300 to-primary-400 bg-clip-text text-transparent">
                    Simplified.
                  </span>
                </h1>
              </div>

              {/* Supporting Text */}
              <p className="text-base sm:text-lg text-slate-300 max-w-2xl mx-auto lg:mx-0 leading-relaxed font-normal">
                Secure, organize, and manage your organization’s credentials with confidence.
                Give the right people access to the right information with cryptographic assurance.
              </p>

              {/* Action Buttons: 3 Horizontally Aligned Buttons */}
              <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center lg:justify-start gap-3.5 pt-2">
                {/* 1. Get Started Button */}
                <Link
                  to="/login"
                  className="w-full sm:w-auto min-h-[48px] px-6 sm:px-7 py-3 rounded-2xl bg-gradient-to-r from-primary-600 via-indigo-600 to-cyan-600 hover:from-primary-500 hover:to-cyan-500 text-white font-bold text-sm shadow-xl shadow-primary-500/25 hover:shadow-cyan-500/35 transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] flex items-center justify-center gap-2 group"
                >
                  <span className="text-base group-hover:scale-110 transition-transform">🚀</span>
                  <span>Get Started</span>
                  <svg className="w-4 h-4 text-cyan-200 group-hover:translate-x-1 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
                  </svg>
                </Link>

                {/* 2. Register Button (Placed exactly between Get Started & Dashboard) */}
                <Link
                  to="/register"
                  className="w-full sm:w-auto min-h-[48px] px-6 sm:px-7 py-3 rounded-2xl bg-gradient-to-r from-cyan-600/90 via-teal-600/90 to-blue-600/90 hover:from-cyan-500 hover:to-blue-500 text-white font-bold text-sm border border-cyan-400/40 shadow-xl shadow-cyan-500/20 hover:shadow-cyan-500/35 transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] flex items-center justify-center gap-2 group"
                >
                  <svg className="w-4 h-4 text-cyan-200 group-hover:scale-110 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
                  </svg>
                  <span>Register</span>
                  <svg className="w-3.5 h-3.5 text-cyan-200 group-hover:translate-x-0.5 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </Link>

                {/* 3. Dashboard Button */}
                <Link
                  to={dashboardHref}
                  className="w-full sm:w-auto min-h-[48px] px-6 sm:px-7 py-3 rounded-2xl bg-slate-900/90 hover:bg-slate-800 text-slate-200 hover:text-white font-semibold text-sm border border-slate-700/80 hover:border-primary-500/50 shadow-lg shadow-black/40 transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] flex items-center justify-center gap-2 group"
                >
                  <svg className="w-4 h-4 text-cyan-400 group-hover:rotate-12 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
                  </svg>
                  <span>Dashboard</span>
                  <svg className="w-3.5 h-3.5 text-slate-400 group-hover:translate-x-0.5 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </Link>
              </div>
            </div>

            {/* Right Showcase: Approved Cybersecurity Shield & Digital Network (Cols 8-12) */}
            <div className="lg:col-span-5 relative flex items-center justify-center select-none py-4 sm:py-0">
              <SecurityArtwork size="hero" showBadges={true} />
            </div>
          </div>

          {/* ── Bottom Feature Ribbon (4 Key Pillars) ── */}
          <div className="mt-14 sm:mt-20 pt-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 p-4 sm:p-5 rounded-3xl bg-slate-900/60 border border-white/10 backdrop-blur-xl shadow-2xl shadow-black/40">
              {[
                {
                  icon: "🛡️",
                  title: "Advanced Encryption",
                  subtitle: "Your data stays private",
                  gradient: "from-purple-500/20 to-indigo-500/20",
                  border: "border-purple-500/30",
                },
                {
                  icon: "👥",
                  title: "Role-Based Access",
                  subtitle: "Right access for right people",
                  gradient: "from-blue-500/20 to-cyan-500/20",
                  border: "border-blue-500/30",
                },
                {
                  icon: "⚡",
                  title: "Real-Time Monitoring",
                  subtitle: "Stay informed always",
                  gradient: "from-indigo-500/20 to-violet-500/20",
                  border: "border-indigo-500/30",
                },
                {
                  icon: "☁️",
                  title: "Secure & Reliable",
                  subtitle: "Built for your organization",
                  gradient: "from-cyan-500/20 to-teal-500/20",
                  border: "border-cyan-500/30",
                },
              ].map((item, i) => (
                <div
                  key={i}
                  className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-white/[0.02] hover:bg-white/[0.05] transition-all duration-200"
                >
                  <div className={`w-11 h-11 rounded-xl bg-gradient-to-br ${item.gradient} border ${item.border} flex items-center justify-center text-lg flex-shrink-0 shadow-md`}>
                    {item.icon}
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-white tracking-tight">{item.title}</h2>
                    <p className="text-xs text-slate-400 mt-0.5">{item.subtitle}</p>
                  </div>
                </div>
              ))}
            </div>

            {/* Scroll Indicator */}
            <div className="flex justify-center mt-6">
              <button
                onClick={() => scrollToSection("features")}
                className="text-xs text-slate-400 hover:text-cyan-400 flex items-center gap-1.5 transition-colors focus:outline-none"
              >
                <span>Scroll to explore</span>
                <svg className="w-3.5 h-3.5 animate-bounce" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════════════════════
          4. FEATURES SECTION – "Powerful Features. Complete Control."
          ══════════════════════════════════════════════════════════════════ */}
      <section id="features" className="relative z-10 py-20 sm:py-28 border-t border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Section Header */}
          <div className="text-center max-w-3xl mx-auto space-y-4 mb-16">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-500/10 border border-primary-500/25 text-primary-400 text-xs font-semibold uppercase tracking-wider">
              <span>Platform Capabilities</span>
            </div>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white tracking-tight">
              Powerful Features.{" "}
              <span className="bg-gradient-to-r from-primary-400 to-cyan-400 bg-clip-text text-transparent">
                Complete Control.
              </span>
            </h2>
            <p className="text-base sm:text-lg text-slate-300">
              Designed from the ground up for modern enterprise teams. Every tool you need
              to secure, organize, share, and audit organizational secrets in one place.
            </p>
          </div>

          {/* Features Grid (Actual Implemented Features) */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-7">
            {[
              {
                icon: "🔐",
                title: "Secure Credential Vault",
                description: "Store passwords, API keys, certificates, and infrastructure credentials encrypted with AES-256-GCM authenticated cipher.",
                tag: "Core Vault",
              },
              {
                icon: "🛡️",
                title: "Role-Based Access Control",
                description: "Fine-grained permissions for Super Admins, Admins, Managers, and Employees. Strict least-privilege boundary enforcement.",
                tag: "Multi-Role RBAC",
              },
              {
                icon: "🏢",
                title: "Department & Team Isolation",
                description: "Organize credentials by department (Engineering, Finance, Operations). Cross-department reveals are cryptographically blocked.",
                tag: "Zero Spill",
              },
              {
                icon: "🤝",
                title: "Controlled Credential Sharing",
                description: "Share individual credentials securely with teammates with explicit permission gates and revocation controls.",
                tag: "Safe Sharing",
              },
              {
                icon: "📝",
                title: "Access Requests & Approval Flow",
                description: "Employees request access to restricted production credentials. Managers and Admins review and approve with audit logging.",
                tag: "Self-Service",
              },
              {
                icon: "✅",
                title: "Registration Approval Workflow",
                description: "New user registrations are vetted by administrators before granting vault access, assigning roles, and placing in departments.",
                tag: "User Vetting",
              },
              {
                icon: "🔍",
                title: "Access Review & Recertification",
                description: "Periodic campaigns allowing compliance officers and admins to certify active permissions and automatically revoke stale access.",
                tag: "Governance",
              },
              {
                icon: "📱",
                title: "Active Session Management",
                description: "Track all logged-in devices with IP, OS, browser detection. Instant remote session kill, token rotation, and reuse attack detection.",
                tag: "Device Defense",
              },
              {
                icon: "⚙️",
                title: "Cryptographic Password Generator",
                description: "Configurable entropy generator for high-strength enterprise passwords with custom character sets, symbols, and length controls.",
                tag: "Built-In Utility",
              },
              {
                icon: "🔔",
                title: "Password Expiry & Alerting",
                description: "Automated age tracking flags stale passwords, upcoming expirations, and security reminders before credentials lapse.",
                tag: "Proactive Security",
              },
              {
                icon: "📜",
                title: "Tamper-Evident Audit Trails",
                description: "Immutable security audit logs capturing every reveal, update, deletion, share, and login event with actor metadata.",
                tag: "Compliance Ready",
              },
              {
                icon: "🔑",
                title: "Two-Factor Identity Verification",
                description: "OTP challenge and verification required before password reveal operations to protect sensitive credentials from session hijacking.",
                tag: "Step-Up 2FA",
              },
            ].map((feature, idx) => (
              <div
                key={idx}
                className="group relative p-7 rounded-3xl bg-slate-900/60 hover:bg-slate-900/90 border border-slate-800/80 hover:border-primary-500/40 backdrop-blur-xl shadow-xl hover:shadow-2xl hover:shadow-primary-500/10 transition-all duration-300 flex flex-col justify-between"
              >
                {/* Glow on hover */}
                <div className="absolute top-0 right-0 w-32 h-32 bg-primary-500/5 group-hover:bg-primary-500/10 rounded-full blur-2xl transition-all pointer-events-none" />

                <div className="space-y-4 relative z-10">
                  <div className="flex items-center justify-between">
                    <span className="text-3xl p-2.5 rounded-2xl bg-white/[0.04] border border-white/5 inline-block group-hover:scale-110 transition-transform">
                      {feature.icon}
                    </span>
                    <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-slate-800 text-cyan-300 border border-slate-700/60">
                      {feature.tag}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-white group-hover:text-cyan-300 transition-colors">
                    {feature.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed font-normal">
                    {feature.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════════════════════
          5. SECURITY SECTION – "Security Is Built Into Every Layer."
          ══════════════════════════════════════════════════════════════════ */}
      <section id="security" className="relative z-10 py-20 sm:py-28 border-t border-slate-800/80 bg-slate-950/40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Section Header */}
          <div className="text-center max-w-3xl mx-auto space-y-4 mb-16">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/25 text-cyan-400 text-xs font-semibold uppercase tracking-wider">
              <span>Defense in Depth</span>
            </div>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white tracking-tight">
              Security Is Built Into{" "}
              <span className="bg-gradient-to-r from-cyan-400 to-indigo-400 bg-clip-text text-transparent">
                Every Layer.
              </span>
            </h2>
            <p className="text-base sm:text-lg text-slate-300">
              Enterprise cybersecurity architecture engineered to protect your organizational credentials
              across data-at-rest, data-in-transit, and data-in-use.
            </p>
          </div>

          {/* Defense-in-Depth Visual Stack */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* Left 5 Security Layers */}
            <div className="lg:col-span-7 space-y-4">
              {[
                {
                  layer: "Layer 1: Cryptographic Vault Engine",
                  title: "AES-256-GCM Authenticated Encryption",
                  detail: "Every secret is encrypted with a unique 96-bit initialization vector (IV) and verified with an authentication tag to detect any unauthorized data tampering.",
                  badge: "Data-At-Rest",
                  color: "border-cyan-500/40 text-cyan-400",
                },
                {
                  layer: "Layer 2: Identity & Session Protection",
                  title: "2FA Verification & Token Family Rotation",
                  detail: "Sensitive actions require step-up identity confirmation. Refresh tokens rotate on every exchange, and reuse immediately revokes the entire session family.",
                  badge: "Session Defense",
                  color: "border-indigo-500/40 text-indigo-400",
                },
                {
                  layer: "Layer 3: Role & Boundary Authorization",
                  title: "Multi-Tier Role-Based Access Control",
                  detail: "Strict boundary separation between Admins, Managers, and Employees. Cross-department queries are rejected by server-side authorization middleware.",
                  badge: "Least Privilege",
                  color: "border-purple-500/40 text-purple-400",
                },
                {
                  layer: "Layer 4: Access Governance & Recertification",
                  title: "Registration Approval & Access Review",
                  detail: "New user registrations are gated by administrators. Periodic review campaigns recertify and prune stale permissions to prevent privilege creep.",
                  badge: "Governance",
                  color: "border-blue-500/40 text-blue-400",
                },
                {
                  layer: "Layer 5: Complete Observability & Traceability",
                  title: "Immutable Security Audit Trails",
                  detail: "All credential reveals, shares, modifications, and administrative actions are logged with timestamps, IP addresses, and user-agent metadata.",
                  badge: "Forensics",
                  color: "border-emerald-500/40 text-emerald-400",
                },
              ].map((layer, idx) => (
                <div
                  key={idx}
                  className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800/90 hover:border-slate-700 transition-all duration-200 flex flex-col sm:flex-row items-start justify-between gap-3.5 shadow-md"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className={`text-xs font-semibold ${layer.color}`}>{layer.layer}</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700/60">
                        {layer.badge}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-white">{layer.title}</h3>
                    <p className="text-xs sm:text-sm text-slate-300 leading-relaxed font-normal">{layer.detail}</p>
                  </div>
                </div>
              ))}
            </div>

            {/* Right Security Visualization Box */}
            <div className="lg:col-span-5 p-8 rounded-3xl bg-gradient-to-b from-slate-900/90 via-slate-950 to-slate-900/90 border border-white/10 shadow-2xl relative overflow-hidden text-center space-y-6">
              <div className="w-20 h-20 mx-auto rounded-3xl bg-gradient-to-br from-cyan-500/20 via-primary-500/20 to-purple-500/20 border border-cyan-400/40 flex items-center justify-center text-4xl shadow-xl shadow-cyan-500/20">
                🛡️
              </div>
              <div className="space-y-2">
                <h3 className="text-2xl font-extrabold text-white">Zero Plaintext Policy</h3>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed font-normal">
                  Master secrets and raw tokens are never logged or stored in plaintext. Passwords are decrypted
                  in-memory only when an authorized user successfully completes identity verification.
                </p>
              </div>

              <div className="pt-4 border-t border-slate-800/80 grid grid-cols-2 gap-4 text-left">
                <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800">
                  <div className="text-xs text-slate-400">Cipher</div>
                  <div className="text-sm font-bold text-cyan-300">AES-256-GCM</div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800">
                  <div className="text-xs text-slate-400">Hashing</div>
                  <div className="text-sm font-bold text-primary-300">Bcrypt + SHA-256</div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800">
                  <div className="text-xs text-slate-400">Verification</div>
                  <div className="text-sm font-bold text-emerald-300">Step-Up 2FA OTP</div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800">
                  <div className="text-xs text-slate-400">Sessions</div>
                  <div className="text-sm font-bold text-purple-300">Web Locks Sync</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════════════════════
          6. ABOUT SECTION – "One Secure Space for Your Organization."
          ══════════════════════════════════════════════════════════════════ */}
      <section id="about" className="relative z-10 py-20 sm:py-28 border-t border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Section Header */}
          <div className="text-center max-w-3xl mx-auto space-y-4 mb-16">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/25 text-indigo-400 text-xs font-semibold uppercase tracking-wider">
              <span>Our Purpose</span>
            </div>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white tracking-tight">
              One Secure Space for{" "}
              <span className="bg-gradient-to-r from-primary-400 via-indigo-300 to-cyan-400 bg-clip-text text-transparent">
                Your Organization.
              </span>
            </h2>
            <p className="text-base sm:text-lg text-slate-300">
              Company Vault is a role-based credential management platform designed to help organizations
              securely store, organize, and control access to sensitive digital assets without sacrificing productivity.
            </p>
          </div>

          {/* 4 Pillars of Company Vault */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-16">
            {[
              {
                icon: "🗄️",
                title: "Centralized Management",
                desc: "Eliminate spreadsheet sprawl, sticky notes, and insecure messaging channels with a single, controlled company repository.",
              },
              {
                icon: "👤",
                title: "Controlled Employee Access",
                desc: "Provide employees exactly the credentials they need for their duties, keeping administrative root keys protected.",
              },
              {
                icon: "🏢",
                title: "Department Organization",
                desc: "Structure your credentials by functional departments so teams operate autonomously within their security perimeter.",
              },
              {
                icon: "👁️",
                title: "Complete Audit Visibility",
                desc: "Gain comprehensive real-time visibility into who revealed, updated, or shared credentials across your organization.",
              },
            ].map((pillar, i) => (
              <div
                key={i}
                className="p-6 rounded-3xl bg-slate-900/50 border border-slate-800/80 backdrop-blur-xl space-y-3 shadow-lg"
              >
                <div className="text-3xl">{pillar.icon}</div>
                <h3 className="text-lg font-bold text-white">{pillar.title}</h3>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed font-normal">{pillar.desc}</p>
              </div>
            ))}
          </div>

          {/* Architecture Trust Highlights */}
          <div className="p-8 rounded-3xl bg-gradient-to-r from-slate-900/80 via-primary-950/40 to-slate-900/80 border border-white/10 shadow-xl grid grid-cols-2 lg:grid-cols-4 gap-6 text-center">
            <div>
              <div className="text-3xl sm:text-4xl font-extrabold text-cyan-400 tracking-tight">AES-256</div>
              <div className="text-xs sm:text-sm text-slate-400 mt-1">Authenticated Encryption</div>
            </div>
            <div>
              <div className="text-3xl sm:text-4xl font-extrabold text-primary-400 tracking-tight">3-Tier</div>
              <div className="text-xs sm:text-sm text-slate-400 mt-1">Role Hierarchy</div>
            </div>
            <div>
              <div className="text-3xl sm:text-4xl font-extrabold text-indigo-400 tracking-tight">Zero</div>
              <div className="text-xs sm:text-sm text-slate-400 mt-1">Plaintext Storage</div>
            </div>
            <div>
              <div className="text-3xl sm:text-4xl font-extrabold text-emerald-400 tracking-tight">100%</div>
              <div className="text-xs sm:text-sm text-slate-400 mt-1">Auditable Trail</div>
            </div>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════════════════════
          7. REAL API & DATABASE STATUS BAR
          ══════════════════════════════════════════════════════════════════ */}
      <section className="relative z-10 py-10 border-t border-slate-800/80 bg-slate-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 sm:p-5 rounded-2xl bg-slate-900/80 border border-slate-800 shadow-lg">
            <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm">
              <span className="font-semibold text-slate-300">Live System Status:</span>

              {/* API Status */}
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    health?.status === "ok"
                      ? "bg-emerald-400 shadow-md shadow-emerald-400/50"
                      : "bg-amber-400 shadow-md shadow-amber-400/50 animate-pulse"
                  }`}
                />
                <span className="text-slate-400">
                  API:{" "}
                  <strong className={health?.status === "ok" ? "text-emerald-400" : "text-amber-400"}>
                    {health ? (health.status === "ok" ? "Connected (200 OK)" : health.status) : "Checking..."}
                  </strong>
                </span>
              </div>

              {/* Database Status */}
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    health?.database === "connected"
                      ? "bg-emerald-400 shadow-md shadow-emerald-400/50"
                      : "bg-rose-400 shadow-md shadow-rose-400/50"
                  }`}
                />
                <span className="text-slate-400">
                  Database:{" "}
                  <strong className={health?.database === "connected" ? "text-emerald-400" : "text-rose-400"}>
                    {health?.database || "Checking..."}
                  </strong>
                </span>
              </div>
            </div>

            {/* Server Timestamp or Uptime */}
            {health?.uptime !== undefined && (
              <div className="text-xs text-slate-500">
                Server Uptime: {Math.floor(health.uptime)}s • Live Health Monitor
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════════════════════
          8. FOOTER
          ══════════════════════════════════════════════════════════════════ */}
      <footer className="relative z-10 py-12 border-t border-slate-900 bg-slate-950 text-slate-400 text-xs sm:text-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <CompanyVaultLogo size="sm" withText={true} />
          </div>

          <div className="flex flex-wrap items-center justify-center gap-6">
            <button onClick={() => scrollToSection("home")} className="hover:text-cyan-400 transition-colors">Home</button>
            <button onClick={() => scrollToSection("features")} className="hover:text-cyan-400 transition-colors">Features</button>
            <button onClick={() => scrollToSection("security")} className="hover:text-cyan-400 transition-colors">Security</button>
            <button onClick={() => scrollToSection("about")} className="hover:text-cyan-400 transition-colors">About</button>
            <Link to={dashboardHref} className="hover:text-cyan-400 transition-colors">Dashboard</Link>
            <Link to="/login" className="hover:text-cyan-400 transition-colors">Sign In</Link>
            <Link to="/register" className="hover:text-cyan-400 transition-colors">Register</Link>
          </div>

          <div className="text-slate-500 text-xs text-center md:text-right">
            © {new Date().getFullYear()} Company Vault Inc. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
}

export default Home;
