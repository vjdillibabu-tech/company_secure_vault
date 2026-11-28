import { useEffect, useRef } from "react";

/**
 * ────────────────────────────────────────────────────────────────────────────
 * CyberBackground — Premium Animated Digital Cybersecurity Environment
 * ────────────────────────────────────────────────────────────────────────────
 * Features:
 * 1. Floating 3D Digital Cubes:
 *    - Wireframe & glassmorphic faces in electric cyan, blue & subtle indigo
 *    - 3D Euler rotation (X, Y, Z axes) with perspective depth
 *    - Subtle glowing corner vertex nodes
 *    - Asynchronous fade-in, hold & fade-out lifecycles
 *
 * 2. Glowing Digital Dots:
 *    - Electric cyan, radiant blue and soft violet nodes
 *    - Smooth asynchronous pulsing & breathing glow
 *    - Gentle continuous drift with depth parallax
 *
 * 3. Diagonal Slash / Light Streak Particles:
 *    - Luminous diagonal data slashes with gradient light trails
 *    - Slow directional movement and fading lifecycles
 *
 * 4. Ambient Navy Lighting & Deep Enterprise Aesthetic:
 *    - Deep navy cyber canvas (#050B18 / #070E22)
 *    - Ambient cyan, violet and blue radial glow mesh
 *    - High-DPI canvas scaling (Retina / 4K support)
 *    - Ultra-smooth 60fps requestAnimationFrame with automatic motion reduction
 *    - pointer-events: none (zero obstruction of buttons, inputs, links)
 */
export default function CyberBackground({ className = "" }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animationFrameId;
    let width = 0;
    let height = 0;
    let dpr = 1;

    // Detect reduced motion preference
    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    // ── Resize Handler with DPR normalization ──
    const handleResize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      ctx.scale(dpr, dpr);
    };

    handleResize();
    window.addEventListener("resize", handleResize);

    const isMobile = width < 768;

    // ── Palette Definition ──
    const PALETTE = {
      cyan: { r: 0, g: 240, b: 255 },
      cyanLight: { r: 34, g: 211, b: 238 },
      electricBlue: { r: 59, g: 130, b: 246 },
      softViolet: { r: 168, g: 85, b: 247 },
      indigo: { r: 99, g: 102, b: 241 },
    };

    // ── Helper: 3D Point Rotation ──
    const rotate3D = (p, rx, ry, rz) => {
      // Rotate around X
      const cosX = Math.cos(rx);
      const sinX = Math.sin(rx);
      const y1 = p.y * cosX - p.z * sinX;
      const z1 = p.y * sinX + p.z * cosX;

      // Rotate around Y
      const cosY = Math.cos(ry);
      const sinY = Math.sin(ry);
      const x2 = p.x * cosY + z1 * sinY;
      const z2 = -p.x * sinY + z1 * cosY;

      // Rotate around Z
      const cosZ = Math.cos(rz);
      const sinZ = Math.sin(rz);
      const x3 = x2 * cosZ - y1 * sinZ;
      const y3 = x2 * sinZ + y1 * cosZ;

      return { x: x3, y: y3, z: z2 };
    };

    // ── A. 3D Digital Cubes ──
    const cubeCount = isMobile ? 10 : 20;
    const createCube = (initial = false) => {
      const zDepth = 0.5 + Math.random() * 0.9; // 0.5 - 1.4 depth
      const baseSize = 14 + Math.random() * 16;
      const colorKeys = ["cyan", "cyanLight", "electricBlue", "indigo"];
      const col = PALETTE[colorKeys[Math.floor(Math.random() * colorKeys.length)]];

      return {
        x: Math.random() * width,
        y: initial ? Math.random() * height : height + 50 + Math.random() * 100,
        z: zDepth,
        size: baseSize * zDepth,
        vx: (Math.random() - 0.5) * 0.22,
        vy: -0.15 - Math.random() * 0.25, // gentle upward drift
        rx: Math.random() * Math.PI * 2,
        ry: Math.random() * Math.PI * 2,
        rz: Math.random() * Math.PI * 2,
        rotSpeedX: (Math.random() - 0.5) * 0.009,
        rotSpeedY: (Math.random() - 0.5) * 0.012,
        rotSpeedZ: (Math.random() - 0.5) * 0.007,
        color: col,
        alpha: 0,
        targetAlpha: (0.25 + Math.random() * 0.45) * Math.min(zDepth, 1),
        state: "fade_in",
        fadeSpeed: 0.004 + Math.random() * 0.006,
        lifeTimer: 300 + Math.random() * 600,
      };
    };

    const cubes = Array.from({ length: cubeCount }, () => createCube(true));

    // Unit cube 8 vertices: [-1, 1]
    const unitCubeVertices = [
      { x: -1, y: -1, z: -1 },
      { x: 1, y: -1, z: -1 },
      { x: 1, y: 1, z: -1 },
      { x: -1, y: 1, z: -1 },
      { x: -1, y: -1, z: 1 },
      { x: 1, y: -1, z: 1 },
      { x: 1, y: 1, z: 1 },
      { x: -1, y: 1, z: 1 },
    ];

    // 12 edges
    const cubeEdges = [
      [0, 1], [1, 2], [2, 3], [3, 0], // back face
      [4, 5], [5, 6], [6, 7], [7, 4], // front face
      [0, 4], [1, 5], [2, 6], [3, 7], // connecting edges
    ];

    // 6 faces (for subtle holographic fill)
    const cubeFaces = [
      [0, 1, 2, 3],
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [2, 3, 7, 6],
      [0, 3, 7, 4],
      [1, 2, 6, 5],
    ];

    // ── B. Glowing Digital Dots ──
    const dotCount = isMobile ? 22 : 45;
    const createDot = (initial = false) => {
      const colChoices = ["cyan", "cyanLight", "electricBlue", "softViolet"];
      const col = PALETTE[colChoices[Math.floor(Math.random() * colChoices.length)]];
      const z = 0.5 + Math.random() * 0.8;

      return {
        x: Math.random() * width,
        y: initial ? Math.random() * height : height + Math.random() * 50,
        vx: (Math.random() - 0.5) * 0.2,
        vy: -0.1 - Math.random() * 0.22,
        radius: (1.5 + Math.random() * 2) * z,
        color: col,
        baseAlpha: 0.2 + Math.random() * 0.45,
        pulsePhase: Math.random() * Math.PI * 2,
        pulseSpeed: 0.018 + Math.random() * 0.025,
      };
    };

    const dots = Array.from({ length: dotCount }, () => createDot(true));

    // ── C. Diagonal Slash / Light Trail Particles ──
    const slashCount = isMobile ? 8 : 16;
    const createSlash = (initial = false) => {
      const colChoices = ["cyan", "cyanLight", "electricBlue"];
      const col = PALETTE[colChoices[Math.floor(Math.random() * colChoices.length)]];
      const angle = -Math.PI / 4 + (Math.random() - 0.5) * 0.3; // ~ -45 degrees
      const speed = 0.3 + Math.random() * 0.45;

      return {
        x: Math.random() * width,
        y: initial ? Math.random() * height : -50,
        vx: Math.cos(angle) * speed,
        vy: -Math.sin(angle) * speed * -1, // downward/diagonal drift
        length: 18 + Math.random() * 22,
        angle,
        color: col,
        alpha: 0,
        targetAlpha: 0.25 + Math.random() * 0.4,
        state: "fade_in",
        fadeSpeed: 0.006 + Math.random() * 0.008,
        lifeTimer: 200 + Math.random() * 400,
      };
    };

    const slashes = Array.from({ length: slashCount }, () => createSlash(true));

    // ── Animation Loop ──
    let lastTime = performance.now();

    const render = (time) => {
      const dt = Math.min((time - lastTime) / 16.667, 2.5); // normalized frame factor
      lastTime = time;

      ctx.clearRect(0, 0, width, height);

      // ── 1. Draw Slash Particles ──
      slashes.forEach((s) => {
        if (!prefersReducedMotion) {
          s.x += s.vx * dt;
          s.y += s.vy * dt;

          if (s.state === "fade_in") {
            s.alpha += s.fadeSpeed * dt;
            if (s.alpha >= s.targetAlpha) {
              s.alpha = s.targetAlpha;
              s.state = "hold";
            }
          } else if (s.state === "hold") {
            s.lifeTimer -= dt;
            if (s.lifeTimer <= 0) s.state = "fade_out";
          } else if (s.state === "fade_out") {
            s.alpha -= s.fadeSpeed * dt;
            if (s.alpha <= 0) {
              Object.assign(s, createSlash(false));
            }
          }

          // Wrap boundaries
          if (s.x < -100 || s.x > width + 100 || s.y > height + 100) {
            Object.assign(s, createSlash(false));
          }
        } else {
          s.alpha = s.targetAlpha * 0.7;
        }

        // Draw diagonal slash with trailing gradient
        const endX = s.x - Math.cos(s.angle) * s.length;
        const endY = s.y - Math.sin(s.angle) * s.length;

        const grad = ctx.createLinearGradient(s.x, s.y, endX, endY);
        grad.addColorStop(0, `rgba(${s.color.r}, ${s.color.g}, ${s.color.b}, ${s.alpha})`);
        grad.addColorStop(0.3, `rgba(${s.color.r}, ${s.color.g}, ${s.color.b}, ${s.alpha * 0.6})`);
        grad.addColorStop(1, `rgba(${s.color.r}, ${s.color.g}, ${s.color.b}, 0)`);

        ctx.save();
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.4;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        // Tip glow point
        ctx.fillStyle = `rgba(${s.color.r}, ${s.color.g}, ${s.color.b}, ${s.alpha * 0.9})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 1.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      // ── 2. Draw Glowing Digital Dots ──
      dots.forEach((d) => {
        if (!prefersReducedMotion) {
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          d.pulsePhase += d.pulseSpeed * dt;

          if (d.x < -20) d.x = width + 20;
          if (d.x > width + 20) d.x = -20;
          if (d.y < -20) d.y = height + 20;
          if (d.y > height + 20) d.y = -20;
        }

        const pulse = Math.sin(d.pulsePhase);
        const currentAlpha = Math.max(0.1, d.baseAlpha + pulse * 0.25);
        const glowRadius = d.radius * (2.2 + pulse * 0.5);

        ctx.save();
        // Outer glow halo
        const haloGrad = ctx.createRadialGradient(
          d.x,
          d.y,
          0,
          d.x,
          d.y,
          glowRadius
        );
        haloGrad.addColorStop(0, `rgba(${d.color.r}, ${d.color.g}, ${d.color.b}, ${currentAlpha})`);
        haloGrad.addColorStop(0.5, `rgba(${d.color.r}, ${d.color.g}, ${d.color.b}, ${currentAlpha * 0.3})`);
        haloGrad.addColorStop(1, `rgba(${d.color.r}, ${d.color.g}, ${d.color.b}, 0)`);

        ctx.fillStyle = haloGrad;
        ctx.beginPath();
        ctx.arc(d.x, d.y, glowRadius, 0, Math.PI * 2);
        ctx.fill();

        // Bright inner core
        ctx.fillStyle = `rgba(255, 255, 255, ${currentAlpha * 0.9})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.radius * 0.55, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      // ── 3. Draw Floating 3D Cubes ──
      cubes.forEach((cube) => {
        if (!prefersReducedMotion) {
          cube.x += cube.vx * dt;
          cube.y += cube.vy * dt;
          cube.rx += cube.rotSpeedX * dt;
          cube.ry += cube.rotSpeedY * dt;
          cube.rz += cube.rotSpeedZ * dt;

          if (cube.state === "fade_in") {
            cube.alpha += cube.fadeSpeed * dt;
            if (cube.alpha >= cube.targetAlpha) {
              cube.alpha = cube.targetAlpha;
              cube.state = "hold";
            }
          } else if (cube.state === "hold") {
            cube.lifeTimer -= dt;
            if (cube.lifeTimer <= 0) cube.state = "fade_out";
          } else if (cube.state === "fade_out") {
            cube.alpha -= cube.fadeSpeed * dt;
            if (cube.alpha <= 0) {
              Object.assign(cube, createCube(false));
            }
          }

          if (cube.y < -100 || cube.x < -100 || cube.x > width + 100) {
            Object.assign(cube, createCube(false));
          }
        } else {
          cube.alpha = cube.targetAlpha * 0.7;
        }

        const half = cube.size / 2;
        // Transform vertices
        const projectedVertices = unitCubeVertices.map((v) => {
          const pt = { x: v.x * half, y: v.y * half, z: v.z * half };
          const rot = rotate3D(pt, cube.rx, cube.ry, cube.rz);
          return {
            x: cube.x + rot.x,
            y: cube.y + rot.y,
            z: rot.z,
          };
        });

        ctx.save();

        // Draw translucent faces
        ctx.fillStyle = `rgba(${cube.color.r}, ${cube.color.g}, ${cube.color.b}, ${cube.alpha * 0.09})`;
        cubeFaces.forEach((face) => {
          ctx.beginPath();
          ctx.moveTo(projectedVertices[face[0]].x, projectedVertices[face[0]].y);
          for (let i = 1; i < face.length; i++) {
            ctx.lineTo(projectedVertices[face[i]].x, projectedVertices[face[i]].y);
          }
          ctx.closePath();
          ctx.fill();
        });

        // Draw wireframe edges
        ctx.strokeStyle = `rgba(${cube.color.r}, ${cube.color.g}, ${cube.color.b}, ${cube.alpha * 0.75})`;
        ctx.lineWidth = Math.max(0.8, 1.2 * cube.z);
        ctx.lineJoin = "round";

        cubeEdges.forEach(([i, j]) => {
          ctx.beginPath();
          ctx.moveTo(projectedVertices[i].x, projectedVertices[i].y);
          ctx.lineTo(projectedVertices[j].x, projectedVertices[j].y);
          ctx.stroke();
        });

        // Corner glowing nodes
        ctx.fillStyle = `rgba(255, 255, 255, ${cube.alpha * 0.85})`;
        projectedVertices.forEach((pv) => {
          ctx.beginPath();
          ctx.arc(pv.x, pv.y, 1.2 * cube.z, 0, Math.PI * 2);
          ctx.fill();
        });

        ctx.restore();
      });

      if (!prefersReducedMotion) {
        animationFrameId = requestAnimationFrame(render);
      }
    };

    animationFrameId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  return (
    <div
      className={`fixed inset-0 pointer-events-none z-0 overflow-hidden bg-[#050B18] ${className}`}
      aria-hidden="true"
    >
      {/* ── Volumetric Ambient Cyber Lighting Orbs ── */}
      {/* Top Right Cyan Glow */}
      <div className="absolute -top-32 -right-32 w-[650px] h-[650px] bg-gradient-to-br from-cyan-500/18 via-blue-600/12 to-transparent rounded-full blur-[140px] pointer-events-none" />
      {/* Top Left Deep Purple / Indigo Glow */}
      <div className="absolute -top-24 -left-24 w-[600px] h-[600px] bg-gradient-to-br from-purple-600/18 via-indigo-600/12 to-transparent rounded-full blur-[130px] pointer-events-none" />
      {/* Center Ambient Glow */}
      <div className="absolute top-[40%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-[850px] h-[550px] bg-blue-600/8 rounded-full blur-[160px] pointer-events-none" />
      {/* Bottom Horizon Glow */}
      <div className="absolute bottom-0 left-0 w-full h-[450px] bg-gradient-to-t from-cyan-950/20 via-blue-950/10 to-transparent pointer-events-none" />

      {/* Subtle Digital Grid Mesh */}
      <div
        className="absolute inset-0 opacity-[0.035] pointer-events-none"
        style={{
          backgroundImage: `
            linear-gradient(rgba(34, 211, 238, 0.5) 1px, transparent 1px),
            linear-gradient(90deg, rgba(34, 211, 238, 0.5) 1px, transparent 1px)
          `,
          backgroundSize: "44px 44px",
        }}
      />

      {/* High-Performance Canvas for 3D Cubes, Pulsing Dots & Slashes */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 block w-full h-full pointer-events-none"
      />
    </div>
  );
}
