/* ==========================================================================
   MIDNIGHT TOURIST — LIVING ASCII ATMOSPHERE & KINETIC TYPOGRAPHY ENGINE
   Layer 1: Monochrome procedural ASCII world (15-30fps, dual-speed parallax)
   Layer 2: Stepped micro-pixel focal sprite animation
   Kinetic: Scramble-in text transitions (/ \ # _ * + ~)
   ========================================================================== */

const SCRAMBLE_GLYPHS = '/\\#_*+~';
const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const scrambleTimers = new WeakMap();

/**
 * Scramble-in kinetic typography utility.
 * Cycles characters through / \ # _ * + ~ before locking into the final string.
 */
export function scrambleTo(el, target, durationMs = 220) {
  if (!el || typeof target !== 'string') return;
  const prev = scrambleTimers.get(el);
  if (prev) clearInterval(prev);

  if (prefersReducedMotion() || target.length === 0) {
    el.textContent = target;
    return;
  }

  let frame = 0;
  const total = Math.max(8, Math.round(durationMs / 22));
  const timer = setInterval(() => {
    frame++;
    let out = '';
    const progress = frame / total;
    for (let i = 0; i < target.length; i++) {
      if (target[i] === ' ') {
        out += ' ';
      } else if (i < progress * target.length) {
        out += target[i];
      } else {
        out += SCRAMBLE_GLYPHS[Math.floor(Math.random() * SCRAMBLE_GLYPHS.length)];
      }
    }
    el.textContent = out;
    if (frame >= total) {
      clearInterval(timer);
      scrambleTimers.delete(el);
      el.textContent = target;
    }
  }, 22);

  scrambleTimers.set(el, timer);
}

let targetSpeed = 1.0;
let speedResetTimer = null;

/**
 * Temporarily boosts the ASCII atmosphere drift speed (e.g. during synthesis).
 */
export function boostAsciiAtmosphere(durationMs = 1500, peakSpeed = 2.6) {
  targetSpeed = peakSpeed;
  if (speedResetTimer) clearTimeout(speedResetTimer);
  speedResetTimer = setTimeout(() => {
    targetSpeed = 1.0;
  }, durationMs);
}

export function initMidnightTourist() {
  const canvas = document.getElementById('ascii-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const CELL_W = 10;
  const CELL_H = 15;
  let cols = 0;
  let rows = 0;

  const mouse = { x: -999, y: -999, nx: 0, ny: 0 };
  let speed = 1.0;
  let time = 0;
  let lastFrame = 0;
  const FRAME_INTERVAL = 1000 / 24; // 24fps (within 15-30fps spec)

  function hash(n) {
    const x = Math.sin(n * 127.1) * 43758.5453;
    return x - Math.floor(x);
  }

  function valueNoise(x) {
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * (3 - 2 * f);
    return hash(i) * (1 - u) + hash(i + 1) * u;
  }

  function fbm(x) {
    return (
      valueNoise(x * 0.08) * 0.55 +
      valueNoise(x * 0.19) * 0.30 +
      valueNoise(x * 0.42) * 0.15
    );
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cols = Math.ceil(window.innerWidth / CELL_W);
    rows = Math.ceil(window.innerHeight / CELL_H);
  }

  window.addEventListener('resize', resize);
  resize();

  window.addEventListener('mousemove', (e) => {
    mouse.x = e.clientX / CELL_W;
    mouse.y = e.clientY / CELL_H;
    mouse.nx = (e.clientX / window.innerWidth - 0.5) * 2;
    mouse.ny = (e.clientY / window.innerHeight - 0.5) * 2;
  }, { passive: true });

  const haloChars = ['w', 'm', 'M', 'W', '#', '/', '\\'];
  const peakChars = ['#', 'X', '=', '+', '*', '/', '\\'];

  function drawFrame() {
    speed += (targetSpeed - speed) * 0.08;
    time += 0.04 * speed;

    ctx.fillStyle = '#1B1B1D';
    ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);

    ctx.font = '12px "JetBrains Mono", monospace';
    ctx.textBaseline = 'top';

    const cx = cols * 0.5 - mouse.nx * 3.0;
    const cy = rows * 0.42 - mouse.ny * 1.8;
    const innerR = Math.min(cols * 0.17, rows * 0.30);
    const outerR = innerR * 1.88;
    const rayR = outerR * 1.14;

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const mdx = x - mouse.x;
        const mdy = (y - mouse.y) * 1.5;
        const mDist = Math.hypot(mdx, mdy);
        const ripple = mDist < 7.5 ? 1 - mDist / 7.5 : 0;

        const ridgeHeight =
          rows * 0.58 +
          fbm(x + time * 8) * (rows * 0.22) +
          Math.sin((x + time * 3.5) * 0.05) * 2.2;

        let ch = '';
        let color = '';

        if (y >= ridgeHeight) {
          const depth = y - ridgeHeight;
          const n = hash(Math.floor(x + time * 8) * 19.3 + y * 7.1);

          if (depth < 2.0) {
            ch = peakChars[Math.floor(n * peakChars.length)];
            color = n > 0.45 ? '#A8A8B0' : '#6E6E74';
          } else if (depth < 8) {
            if (n > 0.42) {
              ch = n > 0.82 ? '=' : n > 0.6 ? '/' : '\\';
              color = n > 0.75 ? '#6E6E74' : '#3A3A3E';
            }
          } else {
            const streak = hash(Math.floor(x + y * 0.6 + time * 12) * 13.7);
            if (streak > 0.88) {
              ch = '/';
              color = '#3A3A3E';
            }
          }
        } else {
          const dx = (x - cx) * 0.64;
          const dy = y - cy;
          const dist = Math.hypot(dx, dy);
          const pulse = Math.sin(time * 1.1 + dist * 0.14) * 0.55;

          if (dist > innerR + pulse && dist < outerR + pulse) {
            const weave = (x + y + Math.floor(time * 2)) % 4;
            const noiseBand = hash(x * 3.1 + y * 11.7);
            if (noiseBand > 0.14) {
              ch = haloChars[(weave + Math.floor(noiseBand * 4)) % haloChars.length];
              color = noiseBand > 0.65 ? '#6E6E74' : '#3A3A3E';
            }
          } else if (dist >= outerR && dist < rayR) {
            if ((x + y) % 3 === 0 && hash(x * 1.7 + y * 2.3) > 0.4) {
              ch = '/';
              color = '#3A3A3E';
            }
          } else {
            const star = hash(x * 91.7 + y * 37.3);
            if (star > 0.991) {
              const twinkle = Math.sin(time * 3 + star * 100) > 0;
              ch = twinkle ? '.' : '`';
              color = twinkle ? '#6E6E74' : '#3A3A3E';
            }
          }
        }

        if (ripple > 0.28 && Math.random() < ripple * 0.55) {
          ch = ripple > 0.62 ? '+' : '/';
          color = '#D97B59';
        }

        if (ch) {
          ctx.fillStyle = color;
          ctx.fillText(ch, x * CELL_W, y * CELL_H);
        }
      }
    }
  }

  function loop(now) {
    if (now - lastFrame >= FRAME_INTERVAL) {
      lastFrame = now;
      drawFrame();
    }
    requestAnimationFrame(loop);
  }

  drawFrame();
  if (!prefersReducedMotion()) {
    requestAnimationFrame(loop);
  }

  // Stepped pixel probe propeller/beacon animation
  const beacon = document.getElementById('probe-beacon');
  if (beacon && !prefersReducedMotion()) {
    setInterval(() => {
      const bright = Math.random() > 0.45;
      beacon.setAttribute('fill', bright ? '#F2ECE1' : '#D97B59');
    }, 180);
  }

  // Top-right HUD telemetry / radio pill
  const trackPill = document.getElementById('track-pill');
  const trackText = document.getElementById('track-text');
  if (trackPill && trackText) {
    const channels = [
      'SYS // 118 ONLINE',
      'GIBBS // SIMPLEX READY',
      'VSEPR // THOMSON SOLVER',
      'ASTOR // MIDNIGHT TOURIST',
    ];
    let idx = 0;
    trackPill.addEventListener('click', () => {
      idx = (idx + 1) % channels.length;
      scrambleTo(trackText, channels[idx]);
    });
  }
}
